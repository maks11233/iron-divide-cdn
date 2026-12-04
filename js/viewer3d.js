/* RZ: New Era — 3D-обзор бойца на экранах «Рюкзак» / «Отряд».
   Блок <div class="v3d" data-src="модель.glb"> с картинкой внутри: модель грузится, встаёт на место картинки
   (по высоте блока), дышит анимацией idle; тянуть мышью/пальцем — повернуть, двойной щелчок — вернуть лицом.
   Один WebGL-рендерер на всю страницу: при перерисовке экрана холст просто переносится в новый блок. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const cache = {};
let V = null;   // { renderer, scene, camera, host, model, mixer, yaw, yawT, raf, last, src }

function load(src) {
  return cache[src] || (cache[src] = new GLTFLoader().loadAsync(src).then(g => {
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    return g;
  }));
}

function init() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.45;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 0.6, 0.1, 50);
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x3a3430, 1.8));
  const fill = new THREE.DirectionalLight(0xffffff, 1.2); fill.position.set(-2, 1.5, 3.5); scene.add(fill);   // заполняющий спереди — лицо не в тени
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(2.2, 4, 3); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.5, bottom: -0.5, near: 0.5, far: 12 }); scene.add(key);
  const rim = new THREE.DirectionalLight(0x5aa8ff, 2.2); rim.position.set(-3, 2.5, -3); scene.add(rim);   // синяя контровая подсветка (цвет ZENITH)
  // круг-подиум с мягкой тенью
  const ground = new THREE.Mesh(new THREE.CircleGeometry(0.75, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 }));
  ground.receiveShadow = true; scene.add(ground);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.68, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a8cff, transparent: true, opacity: 0.55 }));
  ring.position.y = 0.003; scene.add(ring);
  const cv = renderer.domElement;
  V = { renderer, scene, camera, cv, host: null, model: null, mixer: null, yaw: 0, yawT: 0, raf: 0, last: 0, src: null, drag: null, idleAt: 0 };
  cv.addEventListener('pointerdown', e => { V.drag = { x: e.clientX, yaw: V.yawT }; cv.setPointerCapture(e.pointerId); V.idleAt = performance.now(); });
  cv.addEventListener('pointermove', e => { if (!V.drag) return; V.yawT = V.drag.yaw + (e.clientX - V.drag.x) * 0.012; V.idleAt = performance.now(); });
  const up = () => { V.drag = null; V.idleAt = performance.now(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('dblclick', () => { V.yawT = Math.round(V.yawT / (Math.PI * 2)) * Math.PI * 2; });
}

async function setModel(src) {
  if (V.src === src && V.model) return;
  V.src = src;
  const g = await load(src); if (V.src !== src) return;
  if (V.model) V.scene.remove(V.model);
  const o = SkeletonUtils.clone(g.scene);
  // масштаб: рост модели = 1.8, ступни на подиуме
  o.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(o), h = box.max.y - box.min.y || 1, k = 1.8 / h;
  // центр фигуры — на оси вращения (иначе модель «гуляет» по кругу при повороте)
  const c = box.getCenter(new THREE.Vector3()), pivot = new THREE.Group();
  o.scale.setScalar(k); o.position.set(-c.x * k, -box.min.y * k, -c.z * k); pivot.add(o); V.scene.add(pivot); V.model = pivot;
  V.mixer = new THREE.AnimationMixer(o);
  const idle = g.animations.find(c => /^idle/i.test(c.name)) || g.animations[0];
  if (idle) V.mixer.clipAction(idle).play();
}

function fit() {
  const w = V.host.clientWidth || 1, h = V.host.clientHeight || 1;
  if (V.w !== w || V.h !== h) { V.w = w; V.h = h; V.renderer.setSize(w, h, false); V.camera.aspect = w / h; V.camera.updateProjectionMatrix(); }
  // кадр по высоте: фигура целиком, как на картинке
  const fov = V.camera.fov * Math.PI / 180, need = 2.05 / (2 * Math.tan(fov / 2)), needW = 1.3 / (2 * Math.tan(fov / 2) * V.camera.aspect);
  const d = Math.max(need, needW); V.camera.position.set(0, 1.0, d); V.camera.lookAt(0, 0.92, 0);
}

function loop(t) {
  if (!V.host || !V.host.isConnected) { V.raf = 0; V.host = null; return; }   // экран сменился — цикл засыпает
  const dt = Math.min(0.05, (t - (V.last || t)) / 1000); V.last = t;
  if (!V.drag && performance.now() - V.idleAt > 4000) V.yawT += dt * 0.25;   // без касаний — медленно поворачивается
  V.yaw += (V.yawT - V.yaw) * Math.min(1, dt * 10);
  if (V.model) V.model.rotation.y = V.yaw;
  if (V.mixer) V.mixer.update(dt);
  fit(); V.renderer.render(V.scene, V.camera);
  V.raf = requestAnimationFrame(loop);
}

export async function mountAll() {
  const el = document.querySelector('.v3d'); if (!el) return;
  if (!V) { try { init(); } catch (e) { console.warn('[3D-обзор] WebGL недоступен', e); return; } }
  if (V.host !== el) { V.host = el; el.appendChild(V.cv); V.idleAt = performance.now(); }
  try { await setModel(el.dataset.src); } catch (e) { console.warn('[3D-обзор] модель не загрузилась', e); V.cv.remove(); return; }
  if (V.host === el) el.classList.add('ready');
  if (!V.raf) { V.last = 0; V.raf = requestAnimationFrame(loop); }
}
