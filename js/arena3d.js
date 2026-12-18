/* RZ: New Era — 3D-арена боя на Three.js.
   Единственный вид боя в игре. Позиции и направления берёт из battle.mo (их двигает motionLoop),
   события (выстрел, взрыв, попадание, кровь) получает через G3.shot / boom / hit / blood. Правила боя не трогает.
   Бойцы с 3D-моделью (MODELS) — настоящие модели с анимациями; остальные — спрайты из листов на плоскостях. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWorld, fadeOccluders, atmosphere, ENV_IDS } from './mapview.js';
/* модели окружения грузятся один раз за сессию; не загрузилась — на её месте останется самодельная */
let ENV_P = null;
const loadEnv = () => ENV_P || (ENV_P = Promise.all(ENV_IDS.map(id => new GLTFLoader().loadAsync('assets/models/env/' + id + '.glb').then(g => [id, g.scene]).catch(() => null)))
  .then(a => Object.fromEntries(a.filter(Boolean))));
import { materialTextures, groundSet, patchObjects, patchGround, patchRoad, makePost, gradeOf } from './gfx3d.js';
import { createLighting, lightProfile, lightDefault, lightQ } from './lighting.js';

/* герой -> модель (assets/models/<имя>.glb + .json с таблицей анимаций); k — рост относительно HERO_PX */
export const MODELS = {
  penka: { src: 'assets/models/hero-beerman', k: 1 },
  glyba: { src: 'assets/models/hero-glyba', k: 1.08 },
  muha:  { src: 'assets/models/hero-muha', k: 0.98 },
  pikmi: { src: 'assets/models/hero-pikmi', k: 1.02 },
  miu:   { src: 'assets/models/hero-miu', k: 0.94 }
};

const VIEW_W = 36;          // ширина кадра в метрах (колесо мыши меняет)
const PX_M = 1.8 / 132;     // метров на «пиксель» старой 2D-сцены: размеры эффектов и спрайтов
const HERO_PX = 132;        // рост 3D-героя в пикселях 2D-сцены (чтобы масштаб совпадал со спрайтами)
const EL = 36 * Math.PI / 180, FOV = 38;
const PI4 = Math.PI / 4;

/* ---------- утилиты ---------- */
const rng = n => { let r = n | 0; return () => { r = (r + 0x6D2B79F5) | 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3) * 0.15;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const col = c => new THREE.Color(c);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; };
function softTex(r, g, b) {
  const c = canvas(64), x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.4, `rgba(${r},${g},${b},.45)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* «родная» скорость ходьбы анимации (единиц модели в секунду): стопа на опоре уходит назад на длину шага за полцикла.
   В бою темп анимации = реальная скорость / родная — шаги совпадают с перемещением, ноги не скользят. */
function walkSpeed(scene, clip, rz) {
  try {
    const o = SkeletonUtils.clone(scene), mx = new THREE.AnimationMixer(o), a = mx.clipAction(clip); a.play();
    const feet = []; o.traverse(n => { if (n.isBone && /foot/i.test(n.name) && !/toe|end/i.test(n.name)) feet.push(n); });
    if (!feet.length) return 0;
    const N = 48, T = clip.duration, inv = new THREE.Matrix4(), v = new THREE.Vector3(), rng2 = feet.map(() => [1e9, -1e9]);
    for (let i = 0; i < N; i++) {
      mx.setTime(T * i / N); o.updateMatrixWorld(true); inv.copy(o.matrixWorld).invert();
      feet.forEach((f, k) => { v.setFromMatrixPosition(f.matrixWorld).applyMatrix4(inv); rng2[k][0] = Math.min(rng2[k][0], v.z); rng2[k][1] = Math.max(rng2[k][1], v.z); });
    }
    const range = rng2.reduce((s, r) => s + (r[1] - r[0]), 0) / feet.length;
    return 2 * range / (T / (rz || 1));
  } catch (e) { return 0; }
}

/* ---------- загрузка моделей (кэш на всю сессию) ---------- */
const modelCache = {};
// версия пересозданной модели: браузер кэширует assets на час, новый адрес загрузит её сразу
const MODEL_V = { 'assets/models/ai-merc-heavy': 2 };
/* лишнее, «приклеенное» к модели: дрон над плечом инженера (он теперь отдельный и летает вокруг). Зоны — доли габарита в позе привязки
   [x0, x1, y0, y1, z0, z1]; подобраны по видам модели (scratchpad/reel/media/mcut.html) */
const MODEL_TRIM = { 'assets/models/ai-merc-engineer': [[0.6, 1, 0.84, 1, 0, 1]] };
/* автоскелет Meshy в A-позе: кисть касалась бедра, и сетка «срослась» — есть треугольники, у которых одна вершина живёт на руке,
   а другая на ноге/тазе. В стойке с оружием рука уходит вперёд, и такие треугольники тянутся в длинные чёрные «шипы» (командир Scarlet).
   Убираем именно эти треугольники-перемычки; веса не трогаем */
// 2026-11-24: раньше резались все треугольники с заметным (>15%) весом и руки, и таза — у широких бойцов в броне это бока корпуса (до 11% сетки, «дыры»).
// Теперь — только настоящие перемычки: в треугольнике есть вершина, где рука главная (>50%), и вершина, где главная нога (таз не считается)
const ARM_B = /^(Left|Right)(Arm|ForeArm|Hand)/i, LEG_B = /^(Left|Right)(UpLeg|Leg|Foot|ToeBase)$/i;
function fixArmWeights(scene) {
  scene.traverse(n => { if (!n.isSkinnedMesh) return;
    const geo = n.geometry, B = n.skeleton.bones, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, idx = geo.index; if (!SI || !SW) return;
    const arm = B.map(b => ARM_B.test(b.name)), leg = B.map(b => LEG_B.test(b.name));
    const side = new Int8Array(SW.count);   // 1 — заметный вес руки, 2 — заметный вес ноги/таза
    for (let i = 0; i < SW.count; i++) { let wa = 0, wl = 0; for (let j = 0; j < 4; j++) { const w = SW.getComponent(i, j), b = SI.getComponent(i, j); if (arm[b]) wa += w; else if (leg[b]) wl += w; } side[i] = (wa > 0.5 ? 1 : 0) | (wl > 0.5 ? 2 : 0); }   // смешанная вершина (и рука, и нога) — тоже перемычка
    const tri = idx ? idx.count / 3 : SW.count / 3, keep = []; let cut = 0;
    for (let t = 0; t < tri; t++) { const a = idx ? idx.getX(t * 3) : t * 3, b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2, s = side[a] | side[b] | side[c];
      if (s === 3) { cut++; continue; } keep.push(a, b, c); }
    if (cut) geo.setIndex(keep);
  });
}function trimModel(scene, C) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  scene.traverse(n => { if (n.isMesh) { const P = n.geometry.attributes.position; for (let i = 0; i < P.count; i++) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(n.matrixWorld)); } });
  const sz = box.getSize(new THREE.Vector3());
  scene.traverse(n => { if (!n.isMesh) return;
    const geo = n.geometry, P = geo.attributes.position, idx = geo.index, tri = idx ? idx.count / 3 : P.count / 3, keep = [], c = new THREE.Vector3();
    for (let t = 0; t < tri; t++) { c.set(0, 0, 0); for (let j = 0; j < 3; j++) c.add(v.fromBufferAttribute(P, idx ? idx.getX(t * 3 + j) : t * 3 + j).applyMatrix4(n.matrixWorld)); c.divideScalar(3);
      const u = (c.x - box.min.x) / sz.x, h = (c.y - box.min.y) / sz.y, w = (c.z - box.min.z) / sz.z;
      if (!C.some(k => u >= k[0] && u <= k[1] && h >= k[2] && h <= k[3] && w >= k[4] && w <= k[5])) for (let j = 0; j < 3; j++) keep.push(idx ? idx.getX(t * 3 + j) : t * 3 + j); }
    geo.setIndex(keep); });
}
// облегчённые модели (tools/ai3d/make_lo.js → ai-*-lo.glb): «Низкое», «Среднее», телефоны; нет файла — полная модель
let LO = false;
const glbOf = (base, lo) => base + (lo ? '-lo' : '') + '.glb' + (MODEL_V[base] ? '?v=' + MODEL_V[base] : '');
// оружие в руках моделей Meshy: на облегчённой графике — weapons/<w>-lo.glb (нет — полное)
// щит — тонкая модель без задней стенки: рисуем обе стороны, иначе сзади видна «дыра» (жалоба игроков 2026-11-24)
const twoSided = g => { g.scene.traverse(o => { if (o.isMesh && o.material) for (const m of [].concat(o.material)) { m.side = THREE.DoubleSide; m.shadowSide = THREE.FrontSide; } }); return g; };
const loadWeapon = w => { const b = 'assets/models/weapons/' + w, P = LO ? new GLTFLoader().loadAsync(b + '-lo.glb').catch(() => new GLTFLoader().loadAsync(b + '.glb')) : new GLTFLoader().loadAsync(b + '.glb'); return w === 'shield' ? P.then(twoSided) : P; };
function loadModel(base, quiet) {
  const lo = LO && /\/ai-/.test(base), key = base + (lo ? '|lo' : '');
  return modelCache[key] || (modelCache[key] = Promise.all([
    lo ? new GLTFLoader().loadAsync(glbOf(base, true)).catch(() => new GLTFLoader().loadAsync(glbOf(base, false))) : new GLTFLoader().loadAsync(glbOf(base, false)),
    quiet ? null : fetch(base + '.json').then(r => r.ok ? r.json() : null).catch(() => null)
  ]).then(([g, meta]) => {
    g.scene.updateMatrixWorld(true);
    if (MODEL_TRIM[base]) trimModel(g.scene, MODEL_TRIM[base]);
    fixArmWeights(g.scene);
    const box = new THREE.Box3().setFromObject(g.scene);
    if (!meta) {   // модель Meshy: анимации уже по отдельности и с именами (idle, walk, hit, death)
      const clips = {};
      for (const c of g.animations) { c.rzSpeed = 1; c.rzLoop = /^(idle|walk|run)/.test(c.name); clips[c.name] = c; }
      // рукопашный монстр (снеговик, 2026-12-11): анимации из библиотеки могут сдвигать корпус — двигает сама игра, клипы «на месте»
      if (clips.attack) for (const c of [clips.walk, clips.attack, clips.idle]) if (c) for (const t of c.tracks) if (/^Hips\.position$/i.test(t.name)) { const v = t.values, x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } }
      // стойка с оружием: кадр «ходьбы со стрельбой», где ноги стоят как в стрелковой стойке (оружие у плеча, двумя руками)
      if (clips.walk && !clips.attack) {
        const t0 = Math.min(0.6, clips.walk.duration * 0.2);
        const tracks = clips.walk.tracks.map(t => {
          const v = t.createInterpolant().evaluate(t0).slice();
          return new t.constructor(t.name, [0, 1], [...v, ...v]);
        });
        const aim = new THREE.AnimationClip('aim', 1, tracks); aim.rzSpeed = 1; aim.rzLoop = true; clips.aim = aim;
        // передвижение: ноги — обычная ходьба (march), корпус и руки — стойка с оружием наизготовку
        if (clips.march) {
          const legs = n => /^(Hips|LeftUpLeg|RightUpLeg|LeftLeg|RightLeg|LeftFoot|RightFoot|LeftToeBase|RightToeBase)\./i.test(n);
          const T = clips.march.duration, up = aim.tracks.filter(t => !legs(t.name)).map(t => { const v = t.values.slice(0, t.values.length / 2); return new t.constructor(t.name, [0, T], [...v, ...v]); });
          const lower = clips.march.tracks.filter(t => legs(t.name)).map(t => {
            if (!/^Hips\.position$/i.test(t.name)) return t;
            const c = t.clone(), v = c.values, x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } return c;   // ходьба на месте: перемещает сама игра
          });
          const wk = new THREE.AnimationClip('walk', T, [...lower, ...up]); wk.rzSpeed = 1; wk.rzLoop = true; clips.walk = wk;
        }
      }
      // ИИ-модели (Meshy) не замкнуты: при одной лицевой стороне сквозь них видно «дыры» (жалобы игроков 2026-11-24) — рисуем обе стороны, как помечено в самих файлах
      g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; for (const m of [].concat(o.material || [])) { m.side = THREE.DoubleSide; m.shadowSide = THREE.FrontSide; } } });
      return { scene: g.scene, clips, h: box.max.y - box.min.y, y0: box.min.y, ai: true, walkNat: clips.walk ? walkSpeed(g.scene, clips.walk, 1) : 0 };
    }
    const fps = meta.fps || 24, clips = {};
    for (const [k, a] of Object.entries(meta.anims)) {
      // ±0.5 кадра: время ключей в glTF дробное (19.9999 вместо 20), иначе первый кадр анимации теряется
      const c = THREE.AnimationUtils.subclip(g.animations[0], k, a.start - 0.5, a.start + a.frames - (a.loop ? 0 : 1) + 0.5, fps);
      c.rzSpeed = a.fps / fps; c.rzLoop = a.loop; clips[k] = c;
    }
    const wk = clips.walk || Object.values(clips).find(c => /walk$/.test(c.name));
    return { scene: g.scene, clips, h: box.max.y - box.min.y, y0: box.min.y, walkNat: wk ? walkSpeed(g.scene, wk, wk.rzSpeed) : 0 };
  }).catch(e => { if (!quiet) console.warn('[3D] модель не загрузилась:', base, e); return null; }));
}

/* ---------- окружение: земля, укрытия, небо ---------- */
function groundTexture(B, seed, maxAniso, hi) {
  const N = 1024, P = hi ? 2 : 1, c = canvas(N * P), x = c.getContext('2d'), R = rng(seed);
  x.scale(P, P);   // рисуем в координатах 1024, на холсте 2048 — вдвое чётче
  x.fillStyle = B.a; x.fillRect(0, 0, N, N);
  const blot = (px, py, r, color, a) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { const gr = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r); gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.globalAlpha = a; x.fillStyle = gr; x.fillRect(px + ox - r, py + oy - r, r * 2, r * 2); } };
  for (let i = 0; i < 220; i++) blot(R() * N, R() * N, 30 + R() * 140, B.p[i % B.p.length], 0.12 + R() * 0.18);
  for (let i = 0; i < 60; i++) blot(R() * N, R() * N, 20 + R() * 60, B.b, 0.15 + R() * 0.15);
  x.globalAlpha = 1;
  for (let i = 0; i < 9000; i++) { x.globalAlpha = 0.18 + R() * 0.35; x.fillStyle = R() < 0.5 ? B.b : B.p[(R() * B.p.length) | 0]; const s = 1 + R() * 2.6; x.fillRect(R() * N, R() * N, s, s); }
  for (let i = 0; i < 700; i++) { // камешки со светлой гранью
    const px = R() * N, py = R() * N, s = 2 + R() * 4; x.globalAlpha = 0.5; x.fillStyle = '#00000055'; x.beginPath(); x.ellipse(px + 1, py + 1.4, s, s * 0.7, 0, 0, 7); x.fill();
    x.globalAlpha = 0.7; x.fillStyle = B.p[(R() * B.p.length) | 0]; x.beginPath(); x.ellipse(px, py, s, s * 0.7, 0, 0, 7); x.fill();
  }
  x.lineCap = 'round';
  for (let i = 0; i < 1600; i++) { // травинки
    const px = R() * N, py = R() * N, h = 4 + R() * 9, l = (R() - 0.5) * 6; x.globalAlpha = 0.35 + R() * 0.4; x.strokeStyle = R() < 0.6 ? B.t : B.b; x.lineWidth = 1 + R();
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + l, py - h); x.stroke();
  }
  for (let i = 0; i < 14; i++) { // трещины
    let px = R() * N, py = R() * N, a = R() * 6.28; x.globalAlpha = 0.18; x.strokeStyle = '#2a2016'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 18; k++) { a += (R() - 0.5) * 1.1; px += Math.cos(a) * 9; py += Math.sin(a) * 9; x.lineTo(px, py); } x.stroke();
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; return t;
}

function grassTex(B) {
  const c = canvas(64), x = c.getContext('2d'), base = col(B.t);
  x.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const k = 0.7 + Math.random() * 0.6, cc = base.clone().multiplyScalar(k), bx = 32 + (Math.random() - 0.5) * 22, h = 30 + Math.random() * 30, l = (Math.random() - 0.5) * 26;
    x.strokeStyle = '#' + cc.getHexString(); x.lineWidth = 2 + Math.random() * 2; x.beginPath(); x.moveTo(bx, 64); x.quadraticCurveTo(bx + l * 0.2, 64 - h * 0.6, bx + l, 64 - h); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function roadTex(B, dirt) {   // dirt — протоптанная грунтовка без разметки («Битва сильнейших»)
  const c = canvas(512, 64), x = c.getContext('2d'), R = rng(7);
  x.fillStyle = col(B.b).multiplyScalar(0.82).getStyle(); x.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 900; i++) { x.globalAlpha = 0.25; x.fillStyle = R() < 0.5 ? B.a : '#2a2218'; x.fillRect(R() * 512, R() * 64, 2, 2); }
  x.globalAlpha = 0.35; x.fillStyle = '#3a3022'; x.fillRect(0, 14, 512, 7); x.fillRect(0, 43, 512, 7);   // колеи
  if (dirt) { x.globalAlpha = 0.3; x.fillStyle = '#2e2416'; for (let i = 0; i < 260; i++) x.fillRect(R() * 512, 10 + R() * 44, 3 + R() * 6, 1 + R() * 2); x.globalAlpha = 0.18; x.fillStyle = '#b89a6a'; for (let i = 0; i < 120; i++) x.fillRect(R() * 512, 22 + R() * 20, 4 + R() * 10, 2); }   // следы, камешки
  else { x.globalAlpha = 0.5; x.fillStyle = '#e8dcc0'; for (let i = 0; i < 4; i++) x.fillRect(i * 128 + 20, 30, 70, 4); }  // разметка
  const g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.12, 'rgba(0,0,0,0)'); g.addColorStop(0.88, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalAlpha = 1; x.globalCompositeOperation = 'destination-out'; x.fillStyle = g; x.fillRect(0, 0, 512, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function plankTex() {
  const c = canvas(128), x = c.getContext('2d'); x.fillStyle = '#8a6a3e'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) { x.fillStyle = i % 2 ? '#7c5e35' : '#946f42'; x.fillRect(0, i * 32 + 2, 128, 28); x.fillStyle = '#4a3820'; x.fillRect(0, i * 32, 128, 2); }
  for (let i = 0; i < 60; i++) { x.globalAlpha = 0.25; x.fillStyle = '#5a4428'; x.fillRect(Math.random() * 128, Math.random() * 128, 10 + Math.random() * 30, 1); }
  x.globalAlpha = 1; x.strokeStyle = '#3d2d18'; x.lineWidth = 6; x.strokeRect(3, 3, 122, 122); x.lineWidth = 5; x.beginPath(); x.moveTo(6, 6); x.lineTo(122, 122); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeProps(B) {
  const M = {
    wood: new THREE.MeshStandardMaterial({ map: plankTex(), roughness: 0.85 }),
    metal: k => new THREE.MeshStandardMaterial({ color: k, roughness: 0.55, metalness: 0.35 }),
    paint: k => new THREE.MeshStandardMaterial({ color: k, roughness: 0.75 }),
    rock: new THREE.MeshStandardMaterial({ color: col(B.b).lerp(col('#8a8478'), 0.5), roughness: 0.95, flatShading: true }),
    green: new THREE.MeshStandardMaterial({ color: col(B.t).multiplyScalar(0.9), roughness: 0.9, flatShading: true }),
    green2: new THREE.MeshStandardMaterial({ color: col(B.t).multiplyScalar(0.7), roughness: 0.9, flatShading: true }),
    bark: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.9 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x9a978e, roughness: 0.95 }),
    brick: new THREE.MeshStandardMaterial({ color: 0xa0806a, roughness: 0.95, flatShading: true }),
    sand: new THREE.MeshStandardMaterial({ color: 0xb59d6c, roughness: 1 }),
    canvasM: new THREE.MeshStandardMaterial({ color: 0x5f6a3c, roughness: 0.95, flatShading: true }),
    burnt: new THREE.MeshStandardMaterial({ color: 0x5a4a3c, roughness: 0.85, metalness: 0.25 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x5b6236, roughness: 0.7, metalness: 0.15 }),
    cactus: new THREE.MeshStandardMaterial({ color: 0x5d7a3a, roughness: 0.8 }),
    fire: new THREE.SpriteMaterial({ map: softTex(255, 150, 40), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })
  };
  const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };
  const grp = (...a) => { const g = new THREE.Group(); a.forEach(o => g.add(o)); return g; };
  const rock = (R, s) => { const g = new THREE.IcosahedronGeometry(s, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.75 + R() * 0.5; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k); } g.computeVertexNormals(); const o = mesh(g, M.rock, 0, s * 0.35, 0); o.rotation.y = R() * 6; return o; };
  const barrel = (k, x = 0, z = 0) => { const b = mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.9, 18), M.metal(k), x, 0.45, z); for (const y of [0.2, 0.7]) b.add(mesh(new THREE.TorusGeometry(0.345, 0.025, 6, 20), M.metal(0x222222), 0, y - 0.45, 0)).children.at(-1).rotation.x = Math.PI / 2; return b; };
  const wheel = (x, z) => { const w = mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.28, 16), M.rubber, x, 0.38, z); w.rotation.x = Math.PI / 2; return w; };
  const B2 = {
    crates: R => { const g = grp(), n = 1 + (R() * 3 | 0); for (let i = 0; i < n; i++) { const s = 0.8 + R() * 0.35, c = mesh(new THREE.BoxGeometry(s, s, s), M.wood, i === 2 ? 0.2 : i * 0.95 - 0.45, i === 2 ? s / 2 + 0.95 : s / 2, (R() - 0.5) * 0.3); c.rotation.y = (R() - 0.5) * 0.4; g.add(c); } return g; },
    barrels: R => grp(barrel([0x3d5a3a, 0x8a3a2a, 0x2f4f6f][(R() * 3) | 0], 0, 0), barrel(0x3d5a3a, 0.72, 0.15), ...(R() < 0.5 ? [barrel(0x6a6a5a, 0.3, -0.62)] : [])),
    firebarrel: R => { const g = grp(barrel(0x3a2c22)), f = new THREE.Sprite(M.fire); f.scale.set(1.1, 1.4, 1); f.position.y = 1.15; f.userData.flicker = R() * 10; g.add(f); g.userData.fire = f; return g; },
    cactus: R => { const h = 1.6 + R() * 1.2, g = grp(mesh(new THREE.CapsuleGeometry(0.2, h, 4, 10), M.cactus, 0, h / 2 + 0.2, 0)); for (const s of [-1, 1]) if (R() < 0.8) { const a = mesh(new THREE.CapsuleGeometry(0.13, 0.6, 4, 8), M.cactus, s * 0.38, h * 0.55 + 0.3, 0); g.add(a, mesh(new THREE.CapsuleGeometry(0.12, 0.25, 4, 8), M.cactus, s * 0.22, h * 0.45, 0)).children.at(-1).rotation.z = Math.PI / 2; } return g; },
    tires: R => { const g = grp(), n = 1 + (R() * 3 | 0); for (let i = 0; i < n; i++) { const t = mesh(new THREE.TorusGeometry(0.38, 0.16, 8, 18), M.rubber, (R() - 0.5) * 0.15, 0.16 + i * 0.3, (R() - 0.5) * 0.15); t.rotation.x = Math.PI / 2; g.add(t); } return g; },
    rocks: R => { const g = grp(rock(R, 0.6 + R() * 0.8)); for (let i = 0; i < 3; i++) g.add(rock(R, 0.2 + R() * 0.3)).children.at(-1).position.set((R() - 0.5) * 2, 0.08, (R() - 0.5) * 1.5); return g; },
    logs: R => { const g = grp(); for (let i = 0; i < 3; i++) { const l = mesh(new THREE.CylinderGeometry(0.2, 0.22, 2.4, 10), M.bark, 0, 0.2 + (i === 2 ? 0.34 : 0), i === 2 ? 0 : (i - 0.5) * 0.42); l.rotation.z = Math.PI / 2; g.add(l); } return g; },
    tree: R => { const h = 3 + R() * 2.5, g = grp(mesh(new THREE.CylinderGeometry(0.12, 0.2, h * 0.45, 8), M.bark, 0, h * 0.22, 0)); for (let k = 0; k < 3; k++) g.add(mesh(new THREE.ConeGeometry(h * (0.3 - k * 0.06), h * 0.42, 8), k % 2 ? M.green : M.green2, 0, h * (0.42 + k * 0.17), 0)); return g; },
    bush: R => { const g = grp(); for (let i = 0; i < 4; i++) g.add(mesh(new THREE.IcosahedronGeometry(0.4 + R() * 0.35, 0), i % 2 ? M.green : M.green2, (R() - 0.5) * 1.1, 0.35, (R() - 0.5) * 0.8)); return g; },
    wreck: R => { const g = grp(mesh(new THREE.BoxGeometry(3.4, 0.8, 1.6), M.burnt, 0, 0.75, 0), mesh(new THREE.BoxGeometry(1.7, 0.7, 1.45), M.burnt, -0.3, 1.45, 0), wheel(-1.1, 0.8), wheel(1.1, 0.8), wheel(-1.1, -0.8)); g.rotation.z = (R() - 0.5) * 0.15; return g; },
    ruin: R => { const g = grp(); for (let i = 0; i < 5; i++) { const h = 0.6 + R() * 2.2; g.add(mesh(new THREE.BoxGeometry(0.75, h, 0.4), M.brick, i * 0.74 - 1.5, h / 2, 0)); } for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.4, 0.2, 0.25), M.brick, (R() - 0.5) * 3, 0.1, 0.6 + R() * 0.6)).children.at(-1).rotation.y = R() * 3; return g; },
    fence: R => { const g = grp(); for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), M.bark, i * 1.1 - 1.65, 0.6, 0)); for (const y of [0.45, 0.95]) g.add(mesh(new THREE.BoxGeometry(3.5, 0.08, 0.05), M.bark, 0, y, 0)); g.rotation.z = (R() - 0.5) * 0.1; return g; },
    tent: R => { const t = mesh(new THREE.ConeGeometry(1.7, 1.8, 4), M.canvasM, 0, 0.9, 0); t.rotation.y = Math.PI / 4; return grp(t); },
    wire: R => { const g = grp(); for (let i = 0; i < 6; i++) g.add(mesh(new THREE.TorusGeometry(0.42, 0.02, 4, 18), M.metal(0x55524a), i * 0.5 - 1.25, 0.42, 0)).children.at(-1).rotation.y = Math.PI / 2 + (R() - 0.5) * 0.4; for (const x of [-1.6, 1.6]) g.add(mesh(new THREE.BoxGeometry(0.07, 1, 0.07), M.bark, x, 0.5, 0)); return g; },
    barrier: R => { const s = new THREE.Shape(); s.moveTo(-0.35, 0); s.lineTo(0.35, 0); s.lineTo(0.12, 0.35); s.lineTo(0.1, 0.9); s.lineTo(-0.1, 0.9); s.lineTo(-0.12, 0.35); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: false }); g.translate(0, 0, -1.1); const o = mesh(g, M.concrete); o.rotation.y = Math.PI / 2; return grp(o); },
    sandbags: R => { const g = grp(); for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) { const b = mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 8), M.sand, (i - (3 - r) / 2) * 0.62, 0.17 + r * 0.3, (R() - 0.5) * 0.05); b.rotation.z = Math.PI / 2; b.scale.set(1, 1, 1.35); g.add(b); } return g; },
    jeep: R => grp(mesh(new THREE.BoxGeometry(3, 0.7, 1.6), M.olive, 0, 0.8, 0), mesh(new THREE.BoxGeometry(1.2, 0.5, 1.5), M.olive, 0.6, 1.4, 0), mesh(new THREE.BoxGeometry(0.06, 0.5, 1.4), M.metal(0x8899aa), 0.05, 1.45, 0), wheel(-1, 0.8), wheel(1, 0.8), wheel(-1, -0.8), wheel(1, -0.8))
  };
  return { build: (k, R) => (B2[k] || B2.rocks)(R), M };
}

/* препятствия карты-серпантина по типу из симуляции: высокие — скалы, контейнеры, ели, свалка; низкие — блоки, мешки, ящики */
function obstacleKit(B) {
  const std = (c, r = 0.85, m = 0, flat = false) => new THREE.MeshStandardMaterial({ color: col(c), roughness: r, metalness: m, flatShading: flat });
  const M = {
    rock: std(col(B.b).lerp(col('#7d786e'), 0.55).getStyle(), 0.95, 0, true), rock2: std(col(B.b).lerp(col('#5d5a54'), 0.6).getStyle(), 0.95, 0, true),
    cont: ['#8c2f24', '#4f5d36', '#5b6066', '#2f4f6f', '#7a5a2a'].map(c => std(c, 0.6, 0.35)), rib: std('#2b2b2b', 0.6, 0.4),
    bark: std('#4a3524', 0.95), pine: std(col(B.t).multiplyScalar(0.55).getStyle(), 0.9, 0, true), pine2: std(col(B.t).multiplyScalar(0.42).getStyle(), 0.9, 0, true),
    rust: std('#6b4a32', 0.7, 0.4), tire: std('#1c1c1c', 0.9), wood: std('#8a6a3e', 0.85), concrete: std('#9a978e', 0.95), sand: std('#b59d6c', 1),
    stripe: std('#d6a82a', 0.6), olive: std('#4f5734', 0.7), red: std('#9c1f1f', 0.8), dark: std('#2a2c30', 0.7, 0.3), white: std('#e8e4da', 0.8)
  };
  const G = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 16), cone: new THREE.ConeGeometry(0.5, 1, 9), tor: new THREE.TorusGeometry(0.38, 0.15, 8, 16) };
  const mk = (g, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = o.receiveShadow = true; return o; };
  const rockGeo = R => { const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.78 + R() * 0.4; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); return g; };
  const build = (o, R) => {
    const g = new THREE.Group(), r = o.r, v = o.v || 0;
    if (o.t === 'rock') {   // скала: 2–3 глыбы, выше роста
      const h = r * (1.4 + (v % 10) / 10);
      g.add(mk(rockGeo(R), v % 2 ? M.rock : M.rock2, 0, h * 0.45, 0, r * 0.95, h * 0.55, r * 0.9));
      g.add(mk(rockGeo(R), M.rock, r * 0.35, h * 0.2, r * 0.3, r * 0.55, h * 0.3, r * 0.5));
    } else if (o.t === 'cont') {   // морской контейнер, иногда в два яруса
      const a = r * 1.76, b = r * 0.88, mat = M.cont[v % M.cont.length], two = v % 3 === 0;
      for (let k = 0; k < (two ? 2 : 1); k++) {
        g.add(mk(G.box, two && k ? M.cont[(v + 2) % M.cont.length] : mat, 0, 1.3 + k * 2.6, 0, a, 2.6, b));
        for (let i = -3; i <= 3; i++) g.add(mk(G.box, M.rib, i * a / 7.2, 1.3 + k * 2.6, b / 2 + 0.01, 0.05, 2.4, 0.03));
      }
      g.rotation.y = (v % 4) * Math.PI / 2 + ((v % 7) - 3) * 0.04;
    } else if (o.t === 'tree') {   // ель
      const h = 4.5 + (v % 30) / 10;
      g.add(mk(G.cyl, M.bark, 0, h * 0.2, 0, 0.32, h * 0.4, 0.32));
      for (let k = 0; k < 3; k++) g.add(mk(G.cone, k % 2 ? M.pine : M.pine2, 0, h * (0.35 + k * 0.2), 0, r * 2 * (0.95 - k * 0.22), h * 0.42, r * 2 * (0.95 - k * 0.22)));
    } else if (o.t === 'junk') {   // свалка: бочки, покрышки, ящики, ржавый лист
      g.add(mk(G.box, M.rust, 0, 0.9, 0, r * 1.2, 1.8, r * 0.8));
      for (let k = 0; k < 3; k++) g.add(mk(G.cyl, k % 2 ? M.olive : M.red, (k - 1) * r * 0.5, 0.45, r * 0.5, 0.6, 0.9, 0.6));
      for (let k = 0; k < 3; k++) { const t = mk(G.tor, M.tire, -r * 0.5, 0.15 + k * 0.3, -r * 0.4, 1, 1, 1); t.rotation.x = Math.PI / 2; g.add(t); }
      g.add(mk(G.box, M.wood, r * 0.45, 1.9, -r * 0.2, 0.9, 0.9, 0.9));
      g.rotation.y = (v % 628) / 100;
    } else if (o.t === 'block' || (!o.h && !o.t)) {   // бетонный блок со жёлтой полосой
      const L = r * 1.9;
      g.add(mk(G.box, M.concrete, 0, 0.45, 0, L, 0.9, 0.5)); g.add(mk(G.box, M.concrete, 0, 0.12, 0, L, 0.24, 0.8));
      g.add(mk(G.box, M.stripe, 0, 0.62, 0.252, L * 0.9, 0.1, 0.01));
      g.rotation.y = (v % 314) / 100;
    } else if (o.t === 'bags') {   // мешки с песком
      for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) g.add(mk(G.box, M.sand, (i - (3 - row) / 2) * r * 0.5, 0.17 + row * 0.3, 0, r * 0.46, 0.3, 0.55));
      g.rotation.y = (v % 314) / 100;
    } else if (o.t === 'crates') {   // ящики
      g.add(mk(G.box, M.wood, -r * 0.35, 0.45, 0, 0.9, 0.9, 0.9)); g.add(mk(G.box, M.wood, r * 0.4, 0.4, 0.1, 0.8, 0.8, 0.8)); g.add(mk(G.box, M.olive, 0, 1.1, 0, 0.6, 0.5, 0.6));
      g.rotation.y = (v % 628) / 100;
    } else return null;
    return g;
  };
  const deco = d => {
    const g = new THREE.Group();
    if (d.k === 'pad') {   // вертолётная площадка
      const c = canvas(256), x = c.getContext('2d'); x.fillStyle = '#3a3c40'; x.fillRect(0, 0, 256, 256); x.strokeStyle = '#d8d4c8'; x.lineWidth = 10; x.strokeRect(24, 24, 208, 208);
      x.fillStyle = '#d8d4c8'; x.fillRect(84, 70, 22, 116); x.fillRect(150, 70, 22, 116); x.fillRect(84, 117, 88, 22);
      x.fillStyle = '#d6a82a'; for (let i = 0; i < 8; i++) x.fillRect(i * 32, 0, 16, 10);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.BoxGeometry(10, 0.15, 10), [M.dark, M.dark, new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }), M.dark, M.dark, M.dark]); m.receiveShadow = true; m.position.y = 0.07; g.add(m);
    } else if (d.k === 'gate') {   // ворота базы с красными знамёнами
      for (const s of [-1, 1]) {
        g.add(mk(G.box, M.dark, 0, 2.8, s * 4.2, 1.6, 5.6, 1.6));
        g.add(mk(G.box, M.red, (d.dir || 1) * -0.85, 3.2, s * 4.2, 0.05, 3, 1.1));
        g.add(mk(G.box, M.white, (d.dir || 1) * -0.87, 3.6, s * 4.2, 0.02, 0.4, 0.4));
      }
      g.add(mk(G.box, M.dark, 0, 5.4, 0, 1.2, 0.8, 10));
      g.position.x += (d.dir || 1) * 2;
    }
    return g;
  };
  return { build, deco };
}

/* ---------- главное ---------- */
let R = null;   // состояние текущей арены

export async function start(G3, ctx) {
  stop();
  // качество графики (Профиль → «Графика боя»): low — как на телефоне, med — без мягких теней и с обычной чёткостью,
  // high — максимум без автоснижения, auto — максимум и само снижает при тормозах
  const GQ = ctx.gfx || 'auto', st = ctx.stage, mob = ctx.mob || GQ === 'low' || GQ === 'vlow';
  LO = !!ctx.lo;   // облегчённые модели бойцов
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: !mob, powerPreference: 'high-performance' }); } catch (e) { console.warn('[3D] WebGL недоступен', e); return false; }
  const b0 = ctx.battle(); if (!b0) { renderer.dispose(); return false; }
  // фото-текстуры материалов и земли региона грузятся параллельно с моделями (кэш на всю сессию)
  /* полоса загрузки на экране боя: шаг — и пауза, чтобы страница успела её отрисовать */
  const prog = p => { try { if (globalThis.bloadProg) globalThis.bloadProg(p); } catch (e) {} return new Promise(r => { let d = 0; const go = () => { if (!d) { d = 1; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 60); }); };
  const tk0 = G3.token;   // номер запуска (startArena); сменился — этот запуск больше не нужен
  await prog(8);
  if (G3.token !== tk0) { try { renderer.dispose(); } catch (e) {} return null; }   // запуск устарел (бой перезапущен) — не перезаписывать новую сцену
  const texP = Promise.all([materialTextures(renderer, mob), b0.b.map ? groundSet(b0.b.map.region, renderer, mob, !!b0.b.map.dirt) : null]).catch(() => [null, null]);

  // модели героев этого боя (ждём не дольше 6 с, иначе — спрайты)
  const need = [...new Set(b0.b.f.map(f => modelOf(f).src))].filter(Boolean);   // крысы собираются из примитивов, файл не нужен
  const loaded = {}; let mDone = 0;
  // нет реалистичной модели — грузим запасную стилизованную
  const alts = {}; for (const f of b0.b.f) { const s = modelOf(f); if (s.alt) alts[s.src] = s.alt; }
  await Promise.race([Promise.all(need.map(src => loadModel(src, true).then(m => m || (alts[src] ? loadModel(alts[src]) : null)).then(m => { if (m) loaded[src] = m; mDone++; try { if (globalThis.bloadProg) globalThis.bloadProg(10 + 50 * mDone / Math.max(1, need.length)); } catch (e) {} }))), new Promise(r => setTimeout(r, 120000))]);   // 2026-12-03: ждём настоящие 3D-модели (до 2 мин), не 2D-заглушки
  if (G3.token !== tk0) { try { renderer.dispose(); } catch (e) {} return null; }   // запуск устарел (бой перезапущен) — не перезаписывать новую сцену
  // оружие для моделей Meshy (assets/models/weapons/<оружие>.glb; нет файла — автомат)
  const weapons = {}, aiW = new Set(['rifle']);
  for (const f of b0.b.f) { const s = modelOf(f); if (loaded[s.src] && loaded[s.src].ai && s.weapon && s.weapon !== 'none') { aiW.add(s.weapon); if (s.shield) aiW.add('shield'); } }
  if (Object.values(loaded).some(m => m.ai))
    await Promise.all([...aiW].map(w => loadWeapon(w).then(g => { weapons[w] = trimWeapon(w, g); }).catch(() => {})));
  if (G3.token !== tk0) { try { renderer.dispose(); } catch (e) {} return null; }   // запуск устарел (бой перезапущен) — не перезаписывать новую сцену
  // листы спрайтов остальных (как в 2D: ждём до 3,5 с)
  const t0w = performance.now();
  while (performance.now() - t0w < 3500 && !b0.b.f.every(q => { const mq = modelOf(q); if (mq.kind === 'rat' || loaded[mq.src]) return true; const h = ctx.hsOf(q.look); if (h) ctx.hsLoad(h); return !h || h.ready || h.bad; })) await new Promise(r => setTimeout(r, 60));
  await prog(62);
  if (G3.token !== tk0) { try { renderer.dispose(); } catch (e) {} return null; }   // запуск устарел (бой перезапущен) — не перезаписывать новую сцену
  const [TEX, GTEX] = await Promise.race([texP, new Promise(r => setTimeout(() => r([null, null]), 12000))]);
  if (G3.token !== tk0) { try { renderer.dispose(); } catch (e) {} return null; }   // запуск устарел (бой перезапущен) — не перезаписывать новую сцену
  if (ctx.battle() !== b0) { renderer.dispose(); return false; }

  // палитра, свет и погода — из профиля региона карты (js/mapgen.js), если он есть
  // свет и погода — единая система освещения (js/lighting.js): профиль карты (время суток, погода, миссия) + уровень качества «Освещение»
  const MAPL = b0.b.map && b0.b.map.look, LQ = lightQ(ctx.light || lightDefault(GQ, ctx.mob)), LP = lightProfile(b0.b.map || {}, LQ), ATM = b0.b.map && b0.b.map.weather ? LP : null;
  const B = MAPL ? { a: MAPL.ground[0], b: MAPL.ground[1], p: MAPL.ground, t: MAPL.grass, pool: [] } : ctx.biome;
  const FX = ATM ? { l: '#' + LP.sunC.getHexString(), w: ATM.particles } : ctx.fx, seed = (b0.b.map && b0.b.map.seed) || ctx.idx * 131 + 7;
  // чёткость: не ниже 1.25 на ПК (иначе «пиксели»), до 2 на экранах высокой плотности
  // «Очень низкое» (vlow, 2026-11-22): всё как «Низкое» + чёткость 0,6 (телефон 0,5), меньше частиц, без погоды и декора, земля проще
  const vlow = GQ === 'vlow', low = GQ === 'low' || vlow, dpr0 = vlow ? (ctx.mob ? 0.5 : 0.6) : low ? (ctx.mob ? 0.8 : 1) : mob ? Math.min(window.devicePixelRatio || 1, 1.25) : GQ === 'med' ? Math.min(window.devicePixelRatio || 1, 1.25) : Math.max(1.25, Math.min(window.devicePixelRatio || 1, 2));
  renderer.setPixelRatio(dpr0);
  const cv = renderer.domElement; cv.className = 'gfx g3'; cv.setAttribute('aria-hidden', 'true');
  st.insertBefore(cv, st.firstChild);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 260);

  /* --- состояние --- */
  R = {
    G3, ctx, st, renderer, scene, camera, sun: null, L: null, cv, mob, GQ, B, FX, loaded, dpr0, weapons, storm: !!(ATM && ATM.storm),
    exp0: LP.exp, W: 0, H: 0, S: 0.03, asp: 0.7, units: {}, labels: {}, t0: performance.now(), last: 0,
    yaw: 0, yawT: 0, zoom: 1, camX: 0, camZ: 0, shake: 0, flash: 0, ft: [], q: 0,
    parts: [], streaks: [], rockets: [], rings: [], lights: [], decals: [], fires: [], dead: false, raf: 0,
    prof: { n: 0, units: 0, fx: 0, occ: 0, draw: 0, labels: 0 }
  };
  // пост-обработка (HDR, сглаживание, свечение, цветокоррекция); на «Низкой» графике — без неё
  R.objTex = window.RZ_OBJTEX !== false;   // фото-текстуры объектов (отладка: RZ_OBJTEX = false — без них)
  layout();
  // карта боя из симуляции (метры): длина, тропа, препятствия
  // мир карты (js/mapview.js): рельеф, дороги, крупные сооружения, ориентир, декор
  const MAP = b0.b.map;
  R.map = MAP;
  const gTex = groundTexture(B, seed, renderer.capabilities.getMaxAnisotropy(), !mob);
  const avgTint = img => { try { const c = canvas(16), x = c.getContext('2d'); x.drawImage(img, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4 * 255; return new THREE.Color().setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace).lerp(new THREE.Color(1, 1, 1), 0.35); } catch (e) { return null; } };   // на треть светлее прежнего: фактура видна и ночью
  const decorate = (kind, mat, look) => { if (kind === 'ground' && GTEX && TEX) { patchGround(mat, TEX, GTEX, look, avgTint(gTex.image)); gTex.dispose(); } else if (kind === 'obj' && R.objTex) patchObjects(mat, TEX, look); else if (kind === 'road') patchRoad(mat, GTEX); };
  const env = await Promise.race([loadEnv(), new Promise(r => setTimeout(() => r(null), 25000))]);   // фотомодели окружения (Poly Haven, CC0) — вместо самодельных укрытий и скал
  await prog(74);   // дать странице отрисовать кадр между тяжёлыми шагами
  if (G3.token !== tk0) { try { renderer.dispose(); } catch (e) {} return null; }   // запуск устарел (бой перезапущен) — не перезаписывать новую сцену
  if (!R || R.scene !== scene || ctx.battle() !== b0) return false;
  const world = buildWorld(scene, MAP, { light: LP, mob, lite: low, vlow, med: GQ === 'med', groundTex: gTex, roadTex: roadTex(B, !!(MAP.sb || MAP.dirt)), decorate, env });
  R.world = world; R.gh = world.H;
  /* Битвы 2.0, этап 3: «Захват точки» — кольцо на земле у каждой точки (радиус захвата 6 м); цвет — чья точка */
  if (MAP.cap) R.capM = MAP.cap.pts.map(p => { const g = new THREE.RingGeometry(5.3, 6, 96, 2); g.rotateX(-Math.PI / 2); g.userData.b = Float32Array.from(g.attributes.position.array);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x7d8794, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
    const g0 = R.gh ? R.gh(p.x, p.z) : 0; m.position.set(p.x, g0, p.z); if (R.gh) drape(m, p.x, p.z, g0); m.renderOrder = 2; scene.add(m); return m; });   /* кольцо высоты — по рельефу холма */
  { const g = new THREE.RingGeometry(0.7, 1.05, 32, 1); g.rotateX(-Math.PI / 2); g.userData.b = Float32Array.from(g.attributes.position.array); R.goM = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false })); R.goM.visible = false; R.goM.renderOrder = 3; scene.add(R.goM); }   /* метка приказа «сюда» */
  // освещение сцены: небо, солнце/луна с тенями, отражённый свет, окружение, карта света фонарей и костров, туман, контактные тени
  const LT = createLighting(renderer, scene, MAP, LP, { mob, world }); R.L = LT; R.sun = LT.sun; R.exp0 = LP.exp;
  // пост-обработка (HDR, ACES, сглаживание, мягкое свечение, цветокоррекция профиля, затенение SSAO на «Ультра»); «Низкое» — без неё
  R.post = low || !LT.q.post ? null : makePost(renderer, { msaa: mob ? 0 : GQ === 'med' ? 2 : 4, levels: mob ? 3 : LT.post.lv, grade: LT.grade(gradeOf(b0.b.map && b0.b.map.region)), bloom: LT.post.bloom, lift: LT.post.lift, ssao: LT.post.ssao && !mob && GQ !== 'med' });
  if (R.post) R.post.thr = LT.post.thr;
  /* --- погода --- */
  R.wx = makeWeather(vlow ? null : FX.w);   // «Очень низкое» — без осадков
  scene.add(R.wx.obj || new THREE.Group());

  /* --- пулы эффектов --- */
  R.tex = { w: softTex(255, 255, 255), o: softTex(255, 160, 50), s: softTex(96, 90, 84), r: softTex(110, 10, 10), b: softTex(110, 220, 255), y: softTex(255, 207, 74), d: softTex(28, 18, 10), t: softTex(210, 190, 140) };
  R.cap = vlow ? 50 : low ? 110 : mob ? 180 : 480;   // частиц эффектов одновременно
  R.fpsCap = low ? 33 : 0;   // «Низкое» — 30 кадров/с: меньше нагрев и разряд батареи
  R.pool = [];
  R.tex.k = softTex(60, 56, 50); R.tex.g = softTex(255, 120, 30); R.tex.v = softTex(170, 90, 255); R.tex.p = softTex(235, 170, 255);   // v, p — плазма   // k — копоть, g — раскалённые осколки
  R.bombs = []; R.jets = []; R.nades = []; R.debris = [];
  for (let i = 0; i < R.cap; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false })); s.visible = false; scene.add(s); R.pool.push(s); }
  const strGeo = new THREE.BoxGeometry(1, 1, 1); strGeo.translate(0, 0, 0.5);
  for (let i = 0; i < 28; i++) { const m = new THREE.Mesh(strGeo, new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.visible = false; scene.add(m); R.streaks.push({ m, t: 1, life: 0 }); }
  for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffb060, 0, 9, 2); scene.add(l); R.lights.push({ l, t: 1, life: 0, i0: 0 }); }
  R.ringGeo = new THREE.RingGeometry(0.84, 1, 48); R.ringGeo.rotateX(-Math.PI / 2);
  R.discGeo = new THREE.RingGeometry(0, 1, 40, 5); R.discGeo.rotateX(-Math.PI / 2);   /* 2026-12-06: с кольцами по радиусу — ложится на рельеф целиком */
  R.planeGeo = new THREE.PlaneGeometry(1, 1); R.planeGeo.translate(0, 0.5, 0);

  /* --- бойцы --- */
  await prog(84); if (!R || R.scene !== scene || ctx.battle() !== b0) return false;
  for (const f of b0.b.f) makeUnit(f);

  /* --- управление камерой: тянуть — повернуть, колесо — приблизить, двойной щелчок — сброс --- */
  let drag = null, pinch = null;
  const ptrs = new Map();   // касания на экране: два пальца — щипок (масштаб), один — перетаскивание
  const pdist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const startDrag = (x, y, rot) => { drag = { x, y, yaw: R.yawT, px: R.panX, pz: R.panZ, rot }; };
  /* боец под точкой нажатия (на экране, по корпусу модели) — для приказа «бить его» */
  const unitAt = (sx, sy, rc) => { let best = null, bd = 46; const v = new THREE.Vector3();
    for (const U of Object.values(R.units)) { if (!U.root || !U.root.visible || U.gate) continue;
      for (const hy of [0.4, 1.1, 1.8]) { v.copy(U.root.position); v.y += hy; v.project(R.camera); if (v.z > 1) continue;
        const d = Math.hypot((v.x + 1) / 2 * rc.width - sx, (1 - v.y) / 2 * rc.height - sy); if (d < bd) { bd = d; best = U.id; } } }
    return best; };
  R.on = {
    // левая кнопка / палец — перетаскивание обзора по карте; правая — поворот; два пальца — приблизить/отдалить; через 3 с без касаний камера возвращается к бою
    down: e => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { cv.setPointerCapture(e.pointerId); } catch (er) {}
      R.tap = ptrs.size === 1 && !e.button && !e.shiftKey ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;   /* короткое нажатие без сдвига — приказ «сюда» (ctx.onGround) */
      if (ptrs.size === 2) { drag = null; pinch = { d: Math.max(20, pdist()), z: R.zoom }; }
      else if (ptrs.size === 1) startDrag(e.clientX, e.clientY, e.button === 2 || e.shiftKey);
      cv.style.cursor = 'grabbing'; R.panAt = performance.now();
    },
    move: e => {
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (R.tap && Math.hypot(e.clientX - R.tap.x, e.clientY - R.tap.y) > 8) R.tap = null;
      if (pinch && ptrs.size >= 2) { R.zoom = clamp(pinch.z * pinch.d / Math.max(20, pdist()), 0.4, 2.2); R.panAt = performance.now(); return; }   // пальцы врозь — ближе
      if (!drag) return;
      if (drag.rot) { R.yawT = clamp(drag.yaw - (e.clientX - drag.x) * 0.006, -0.75, 0.75); return; }
      const mpp = (R.camW || VIEW_W) * R.zoom / R.W, dx = (e.clientX - drag.x) * mpp, dy = (e.clientY - drag.y) * mpp / Math.sin(EL), c = Math.cos(R.yaw), s = Math.sin(R.yaw);
      R.panX = drag.px - (dx * c + dy * s); R.panZ = drag.pz - (-dx * s + dy * c); R.panAt = performance.now();
    },
    up: e => {
      const tp = R.tap; R.tap = null;
      if (tp && e && e.type === 'pointerup' && ptrs.size === 1 && performance.now() - tp.t < 350 && R.ctx.onGround) { const rc = cv.getBoundingClientRect(), v = new THREE.Vector3((e.clientX - rc.left) / rc.width * 2 - 1, -(e.clientY - rc.top) / rc.height * 2 + 1, 0.5).unproject(R.camera), o = R.camera.position, d = v.sub(o).normalize();
        if (d.y < -0.05) { let y = 0, px = 0, pz = 0; for (let k = 0; k < 3; k++) { const s = (y - o.y) / d.y; px = o.x + d.x * s; pz = o.z + d.z * s; y = R.gh ? R.gh(px, pz) : 0; } R.ctx.onGround(px, pz, unitAt(e.clientX - rc.left, e.clientY - rc.top, rc)); } }
      ptrs.delete(e && e.pointerId); R.panAt = performance.now();
      if (ptrs.size < 2) pinch = null;
      // убрали один палец из двух — продолжаем перетаскивание оставшимся, без рывка
      if (ptrs.size === 1) { const p = [...ptrs.values()][0]; startDrag(p.x, p.y, false); } else { drag = null; cv.style.cursor = ''; }
    },
    ctx: e => e.preventDefault(),
    wheel: e => { e.preventDefault(); R.zoom = clamp(R.zoom * (e.deltaY > 0 ? 1.08 : 0.93), 0.4, 2.2); },
    dbl: () => { R.yawT = 0; R.zoom = 1; R.panAt = 0; }
  };
  cv.addEventListener('contextmenu', R.on.ctx); cv.addEventListener('pointerdown', R.on.down); cv.addEventListener('pointermove', R.on.move); cv.addEventListener('pointerup', R.on.up); cv.addEventListener('pointercancel', R.on.up);
  cv.addEventListener('wheel', R.on.wheel, { passive: false }); cv.addEventListener('dblclick', R.on.dbl);

  Object.assign(G3, { on: true, stop, rebattle, shot, boom, hit, blood, quake, dbg, bite, grenade, airstrike,
    peek: (id, w) => { R.peekU = id || null; R.peekP = null; R.peekW = w || 6; },
    peekAt: (x, z, w) => { R.peekU = null; R.peekP = x == null ? null : { x, z }; R.peekW = w || 14; },   // отладка: камера на точке карты
    obs: t => (R && R.map ? R.map.obs.filter(o => !t || o.t === t).map(o => ({ t: o.t, x: o.x, z: o.z, w: o.w, d: o.d, r: o.r })) : []),
    zoom: () => (R ? +R.zoom.toFixed(3) : null),   // отладка: масштаб камеры (меньше — ближе)
    scr: id => { const U = R && R.units[id]; if (!U) return null; const rc = R.renderer.domElement.getBoundingClientRect(), v = U.root.position.clone(); v.y += 1.1; v.project(R.camera); return [Math.round(rc.left + (v.x + 1) / 2 * rc.width), Math.round(rc.top + (1 - v.y) / 2 * rc.height)]; },   // отладка: где боец на экране (проверка «бить его»)
    // отладка/замер: нагрузка сцены и время по частям кадра (среднее с прошлого вызова)
    stats: () => { if (!R) return null; const P = R.prof, n = Math.max(1, P.n), i = R.renderer.info, f = v => +(v / n).toFixed(2);
      let objs = 0, meshes = 0, shadowCasters = 0; R.scene.traverse(o => { objs++; if (o.isMesh) { meshes++; if (o.castShadow && o.visible) shadowCasters++; } });
      const out = { gq: R.GQ, q: R.q, pr: R.renderer.getPixelRatio(), shadow: R.renderer.shadowMap.enabled, post: !!R.post, cap: R.fpsCap || 0, calls: i.render.calls, tris: i.render.triangles, geo: i.memory.geometries, tex: i.memory.textures, prog: (i.programs || []).length, objs, meshes, shadowCasters,
        ms: { units: f(P.units), fx: f(P.fx), occ: f(P.occ), draw: f(P.draw), labels: f(P.labels) }, frames: P.n };
      R.prof = { n: 0, units: 0, fx: 0, occ: 0, draw: 0, labels: 0 }; return out; },
    // отладка: откуда треугольники — по геометриям (видимые сетки, с учётом инстансов), самые тяжёлые
    tris: (top = 15) => { if (!R) return null; const m = new Map();
      R.scene.traverse(o => { if (!o.isMesh || !o.visible) return; let v = true; for (let p = o.parent; p; p = p.parent) if (!p.visible) { v = false; break; } if (!v) return;
        const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
        let k = o.name || g.name || ''; for (let p = o.parent; !k && p; p = p.parent) k = p.name || ''; k = (k || g.type + '/' + ((Array.isArray(o.material) ? o.material[0] : o.material) || {}).type + (o.isInstancedMesh ? '/' + (g.attributes.position.count) + 'v' : '')) + (o.isInstancedMesh ? ' [inst ' + o.count + ']' : '') + (o.isSkinnedMesh ? ' [skin]' : '');
        const e = m.get(k) || { tris: 0, n: 0 }; e.tris += t; e.n++; m.set(k, e); });
      return [...m.entries()].sort((a, b) => b[1].tris - a[1].tris).slice(0, top).map(([k, e]) => k.slice(0, 40) + ': ' + Math.round(e.tris) + ' (' + e.n + ')'); },
    cam: o => { if (!R || !o) return; if (o.yaw != null) R.yawT = o.yaw; if (o.zoom != null) R.zoom = o.zoom; if (o.fog != null && R.scene.fog) { R.fog0 = R.fog0 || [R.scene.fog.near, R.scene.fog.far]; R.scene.fog.near = R.fog0[0] * o.fog; R.scene.fog.far = R.fog0[1] * o.fog; } if (o.panX != null) { R.panX = o.panX; R.panZ = o.panZ || 0; R.panAt = performance.now() + 1e9; } },   // отладка: съёмка роликов   // отладка: камера держится на бойце id, ширина кадра w м
    // отладка: насколько кости корпуса/головы бойца id отклонены от исходной позы (радианы) — проверка накопления наклона
    lean: id => { const U = R.units[id]; return U && U.rest ? U.rest.map(([b, q]) => +(2 * Math.acos(Math.min(1, Math.abs(b.quaternion.dot(q))))).toFixed(3)) : null; } });
  /* шейдеры — заранее и без зависания (KHR_parallel_shader_compile): иначе первый кадр замораживает страницу на секунды, кружок загрузки стоит и дёргается (2026-11-27) */
  await prog(92);
  if (R.L) { for (const U of Object.values(R.units)) R.L.sweep(U.root, true); R.L.sweep(scene); }   // свет карты — и на бойцах (с подсветкой силуэта), оружии, технике
  try { camera.aspect = Math.max(0.3, (st.clientWidth || 16) / (st.clientHeight || 9)); camera.updateProjectionMatrix(); if (renderer.compileAsync) await Promise.race([renderer.compileAsync(scene, camera), new Promise(r => setTimeout(r, 8000))]); } catch (e) {}
  if (!R || R.scene !== scene || ctx.battle() !== b0) return false;
  await prog(100);
  st.classList.add('px', 'p3');
  { const fc = camFocus(); R.camX = fc.x; R.camZ = fc.z; } R.raf = requestAnimationFrame(loop);
  return true;
}

/* «Море волн»: следующая волна на той же карте — сцена остаётся, меняются только бойцы (без экрана загрузки).
   Догружает модели новых врагов, убирает старых бойцов и создаёт новых из текущего боя. */
export async function rebattle() {
  if (!R) return false;
  const r = R, b0 = r.ctx.battle(); if (!b0) return false;
  const need = [...new Set(b0.b.f.map(f => modelOf(f).src))].filter(s => s && !r.loaded[s]);
  const alts = {}; for (const f of b0.b.f) { const s = modelOf(f); if (s.alt) alts[s.src] = s.alt; }
  await Promise.race([Promise.all(need.map(src => loadModel(src, true).then(m => m || (alts[src] ? loadModel(alts[src]) : null)).then(m => { if (m) r.loaded[src] = m; }))), new Promise(res => setTimeout(res, 15000))]);
  const wl = new Set(); for (const f of b0.b.f) { const s = modelOf(f); if (r.loaded[s.src] && r.loaded[s.src].ai) { if (s.weapon && s.weapon !== 'none' && !r.weapons[s.weapon]) wl.add(s.weapon); if (s.shield && !r.weapons.shield) wl.add('shield'); } }
  await Promise.all([...wl].map(w => loadWeapon(w).then(g => { r.weapons[w] = trimWeapon(w, g); }).catch(() => {})));
  if (R !== r || r.ctx.battle() !== b0) return false;
  for (const id in r.units) { const U = r.units[id]; r.scene.remove(U.root); if (U.wpn) r.scene.remove(U.wpn); if (U.shield) r.scene.remove(U.shield); if (U.mug) r.scene.remove(U.mug); (U.drones || []).forEach(d => r.scene.remove(d)); if (U.mixer) U.mixer.stopAllAction(); }
  r.units = {}; r.labels = {};
  for (const f of b0.b.f) makeUnit(f);
  if (r.L) { for (const U of Object.values(r.units)) r.L.sweep(U.root, true); r.L.sweep(r.scene); }
  return true;
}
export function stop() {
  if (!R) return;
  const r = R; R = null; r.dead = true; cancelAnimationFrame(r.raf);
  r.G3.on = false;
  if (r.st) r.st.classList.remove('px', 'p3');
  r.cv.remove();
  // освобождение ресурсов при смене карты: геометрия, все текстуры материалов, окружение и сам WebGL-контекст
  // (браузер держит ограниченное число контекстов — без forceContextLoss после серии боёв старые начинают теряться)
  r.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { for (const k of ['map', 'normalMap', 'emissiveMap', 'alphaMap']) if (x[k]) x[k].dispose(); x.dispose(); }); });
  if (r.world && r.world.FADE) r.world.FADE.dispose();
  if (r.scene.environment) r.scene.environment.dispose();
  if (r.post) r.post.dispose();
  if (r.L) r.L.dispose();
  r.renderer.dispose(); r.renderer.forceContextLoss();
}

/* отладка: G3.dbg() в консоли браузера — состояние бойцов */
function dbg() {
  if (!R) return null; const b = R.ctx.battle();
  return Object.values(R.units).map(U => ({ id: U.id, model: !!U.model, anim: U.anim, t: U.anim && U.acts ? +U.acts[U.anim].time.toFixed(2) : null,
    yaw: +U.yaw.toFixed(2), rotY: U.model ? +U.model.rotation.y.toFixed(2) : null, walkNat: U.M ? +(U.M.walkNat || 0).toFixed(3) : null, walkTS: U.acts && U.acts.walk ? +U.acts.walk.timeScale.toFixed(2) : null, d: b && b.mo[U.id] ? b.mo[U.id].d : null, moving: b && b.mo[U.id] ? b.mo[U.id].moving : null, q: R.q }));
}

/* ---------- раскладка и камера ---------- */
function layout() {
  const W = R.st.clientWidth, H = R.st.clientHeight; if (!W || !H) return false;
  R.W = W; R.H = H; R.asp = H / W; R.S = PX_M;   // мир в метрах: 1 «пиксель» старой 2D-сцены = PX_M м (рост героя 1.8 м)
  R.renderer.setSize(W, H, false); R.camera.aspect = W / H; R.camera.updateProjectionMatrix();
  return true;
}
/* куда смотрит камера: центр живого отряда, со сдвигом к врагам, с которыми идёт бой */
/* что держать в кадре: живой отряд (+ немного вперёд на марше) и поднятых по тревоге врагов рядом с ним */
function camFocus() {
  const b = R.ctx.battle(); if (!b || !b.mo) return { x: 10, z: 0, w: VIEW_W };
  /* 2026-12-18: стычка — отряды на разных полосах; камера держит свой отряд и его противника, а не всю сторону (иначе отъезжала за край прорисовки) */
  const LN = b.b.pvl && b.b.f.some(f => f.side === 'A' && (b.live && !b.live.watch ? f.own === b.live.me : f.pk === 'Ame'));
  const MY = f => !LN || (b.live && !b.live.watch ? f.own === b.live.me : f.pk === 'Ame');
  const P = []; for (const f of b.b.f) if (f.side === 'A' && MY(f) && (f.alive || !b.b.f.some(o => o.side === 'A' && MY(o) && o.alive)) && b.mo[f.id]) P.push(b.mo[f.id]);
  const ax = P.reduce((s, m) => s + m.wx, 0) / (P.length || 1), az = P.reduce((s, m) => s + m.wz, 0) / (P.length || 1);
  let x0 = Math.min(...P.map(m => m.wx)), x1 = Math.max(...P.map(m => m.wx)), z0 = Math.min(...P.map(m => m.wz)), z1 = Math.max(...P.map(m => m.wz)), eng = false;
  for (const f of b.b.f) { const m = b.mo[f.id]; if (f.alive && f.side === 'E' && f.active && m && Math.abs(m.wx - ax) < 60 && (!LN || Math.abs(m.wz - az) < 30)) { x0 = Math.min(x0, m.wx); x1 = Math.max(x1, m.wx); z0 = Math.min(z0, m.wz); z1 = Math.max(z1, m.wz); eng = true; } }
  if (!eng) {   // на марше — видно, куда идём (по направлению движения)
    let vx = 0, vz = 0; for (const f of b.b.f) if (f.alive && f.side === 'A' && MY(f)) { vx += f.vx || 0; vz += f.vz || 0; }
    const l = Math.hypot(vx, vz); if (l > 0.01) { const tx = ax + vx / l * 12, tz = P.reduce((s, m) => s + m.wz, 0) / (P.length || 1) + vz / l * 12; x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); z0 = Math.min(z0, tz); z1 = Math.max(z1, tz); }
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.max(VIEW_W, (x1 - x0) * 1.3 + 8, (z1 - z0) * 2 + 8) };
}
function placeCamera(dt) {
  R.yaw += (R.yawT - R.yaw) * Math.min(1, dt * 6);
  const fc = camFocus(), kk = Math.min(1, dt * 1.6); R.camX += (fc.x - R.camX) * kk; R.camZ += (fc.z - R.camZ) * kk; R.camW = (R.camW || fc.w) + (fc.w - (R.camW || fc.w)) * kk;
  // сдвиг обзора игроком: держится, пока тянут, и плавно возвращается к бою через 3 с без касаний
  if (!R.panX) R.panX = 0; if (!R.panZ) R.panZ = 0;
  if (performance.now() - (R.panAt || 0) > 15000) {   /* 2026-12-06: было 3 с — игрок не успевал рассмотреть (жалоба тестировщика); двойной щелчок возвращает сразу */ const k2 = Math.min(1, dt * 2.2); R.panX -= R.panX * k2; R.panZ -= R.panZ * k2; }
  const B2 = R.map && R.map.bounds; if (B2) { R.panX = clamp(R.panX, B2.x0 - 10 - R.camX, B2.x1 + 10 - R.camX); R.panZ = clamp(R.panZ, B2.z0 - 10 - R.camZ, B2.z1 + 10 - R.camZ); }
  const t = Math.tan(FOV * Math.PI / 360), hf = Math.atan(t * R.camera.aspect), PU = R.peekU && R.units[R.peekU], PP = R.peekP, vw = PU || PP ? R.peekW : R.camW * R.zoom;
  const D = (vw / 2) / Math.tan(hf);
  // левую четверть экрана закрывают карточки отряда: центр кадра левее центра группы — бойцы оказываются в открытой части
  // (отладка G3.peek(id, ширина): камера держится на бойце)
  const tx = PU ? PU.root.position.x : PP ? PP.x : R.camX - vw * 0.1 + R.panX, tz = PU ? PU.root.position.z : PP ? PP.z : R.camZ + R.panZ;
  const tgt = new THREE.Vector3(tx, 0.8 + (R.gh ? R.gh(tx, tz) : 0), tz);
  let sx = 0, sy = 0; if (R.shake > 0.1) { sx = (Math.random() - 0.5) * R.shake * R.S * 0.7; sy = (Math.random() - 0.5) * R.shake * R.S * 0.7; R.shake *= Math.pow(0.02, dt); }
  R.camera.position.set(tgt.x + Math.sin(R.yaw) * Math.cos(EL) * D + sx, tgt.y + Math.sin(EL) * D + sy, tgt.z + Math.cos(R.yaw) * Math.cos(EL) * D);
  R.camera.lookAt(tgt.x + sx, tgt.y + sy, tgt.z);
  // тени на весь кадр: размер области теней следует за шириной обзора
  const shh = clamp(vw * 0.72, 18, 52); if (Math.abs(shh - (R.shh || 0)) > 1.5) { R.shh = shh; Object.assign(R.sun.shadow.camera, { left: -shh, right: shh, top: shh, bottom: -shh }); R.sun.shadow.camera.updateProjectionMatrix(); }
  if (R.L) R.L.update(dt, tgt, R.camera);   // солнце за полем боя (тени без мерцания), туман, молнии
}
function groundY(g, x, z, S, seg, cxg = 0, czg = 0) {
  const p = g.attributes.position, n = seg + 1, fx = ((x - cxg) / S + 0.5) * seg, fz = ((z - czg) / S + 0.5) * seg;
  const ix = clamp(Math.round(fx), 0, seg), iz = clamp(Math.round(fz), 0, seg); return p.getY(iz * n + ix);
}

/* ---------- бойцы ---------- */
/* у моделей оружия убираем то, что в руках бойца свисает вниз: сошки снайперки и ремень пулемёта. Зоны — доли габарита модели:
   [u0, u1, v0, v1], u — вдоль ствола (0 — приклад, 1 — дуло), v — по высоте (0 — низ). Подобраны по силуэту (scratchpad wcut.html) */
const WTRIM = { sniper: [[0.52, 0.66, 0, 0.47], [0.18, 0.235, 0, 0.2]], lmg: [[0.06, 0.27, 0, 0.12], [0.065, 0.105, 0.1, 0.38], [0.68, 0.8, 0.505, 0.605]] };
function trimWeapon(w, g) {
  const C = WTRIM[w]; if (!C) return g; g.scene.updateMatrixWorld(true);
  g.scene.traverse(n => { if (!n.isMesh) return;
    const geo = n.geometry, P = geo.attributes.position, idx = geo.index, v = new THREE.Vector3(), W = [], box = new THREE.Box3();
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(n.matrixWorld); W.push(v.clone()); box.expandByPoint(v); }
    const sz = box.getSize(new THREE.Vector3()), L = sz.z >= sz.x ? 'z' : 'x', tri = idx ? idx.count / 3 : P.count / 3, keep = [];
    for (let t = 0; t < tri; t++) { let u = 0, h = 0; for (let j = 0; j < 3; j++) { const p = W[idx ? idx.getX(t * 3 + j) : t * 3 + j]; u += (p[L] - box.min[L]) / sz[L]; h += (p.y - box.min.y) / sz.y; } u /= 3; h /= 3;
      if (!C.some(([u0, u1, v0, v1]) => u >= u0 && u <= u1 && h >= v0 && h <= v1)) for (let j = 0; j < 3; j++) keep.push(idx ? idx.getX(t * 3 + j) : t * 3 + j); }
    const g2 = geo.clone(); g2.setIndex(keep); n.geometry = g2; });
  return g;
}
const WSTYLE = { pistol: 'shield', smg: 'rifle', rifle: 'rifle', lmg: 'rifle', sniper: 'rifle', rpg: 'rifle' };   // гранатомёт — в руках, как тяжёлый пулемёт (не на плече)
const WLEN = { pistol: 0.15, smg: 0.38, rifle: 0.5, lmg: 0.58, sniper: 0.64, rpg: 0.6, rail: 0.6 };   // длина оружия в долях роста
const CLS_WT = { assault: 'rifle', sniper: 'sniper', medic: 'smg', heavy: 'pistol', engineer: 'smg', scout: 'rifle' };   // как MERC_WT в правилах: бронник (танк) — пистолет и щит
/* наёмницы: на портрете женщина — женская модель командира, перекрашенная в цвет редкости (решение игрока 2026-11-14) */
const MERC_FEM = { sniper: [3], medic: [2, 3, 4], engineer: [1, 4], scout: [1, 3] };
/* дроны вокруг бойца — как на портрете (инженеры и медик-дроновод): сколько штук */
const MERC_DRONES = { engineer: [0, 0, 1, 1, 2], medic: [0, 0, 0, 1, 0] };
/* какая модель у бойца: герой — своя, командир — по фракции и полу, остальные (наёмники, враги) — солдат */
/* src — реалистичная модель по картинке (Meshy, assets/models/ai-*.glb), alt — запасная стилизованная */
const HERO_WT = { penka: 'pistol', glyba: 'lmg', muha: 'sniper', pikmi: 'pistol', miu: 'smg', kap: 'rail' };   // Капельница — рельсотрон (weapons/rail.glb, Meshy)
/* щит в левой руке — только у тех, у кого он на картинке: Пикми и враг-щитовик */
function modelOf(f) {
  const L = f.look || {};
  if (L.etype === 'rat') return { kind: 'rat', src: null };
  if (L.etype === 'dog') return { kind: 'beast', src: 'assets/models/beast-dog', k: L.k || 1 };   // мутопёс: статичная модель Meshy, бег и укус анимирует игра
  // нежить и мутанты: своя модель (Meshy), пока её нет — перекрашенный солдат; k — рост (у боссов больше)
  if (L.mon) return { kind: 'enemy', src: 'assets/models/ai-enemy-' + L.etype, alt: 'assets/models/soldier', altK: L.k || 1, k: L.k || 1, weapon: L.weapon === 'acid' ? 'pistol' : 'none', tint: L.tint || MON_TINT[L.etype] || null, mon: L.mon, noWeapon: L.weapon !== 'acid' };
  if (L.hero) { const weapon = L.hero === 'kap' ? 'rail' : L.weapon || HERO_WT[L.hero] || 'rifle', H = MODELS[L.hero];
    return { kind: 'hero', src: 'assets/models/ai-hero-' + L.hero, alt: H ? H.src : 'assets/models/soldier', altK: H ? H.k : 1, k: 1, weapon, shield: L.hero === 'pikmi' || L.hero === 'glyba', mug: L.hero === 'penka' }; }   // щит — у кого он на картинке; у Пенки во второй руке бокал пива
  const weapon = L.weapon || CLS_WT[f.cls] || 'rifle';
  if (L.cimg) return { kind: 'cmd', src: 'assets/models/ai-cmd-' + L.cimg, alt: 'assets/models/cmd-' + L.cimg, altK: 1, k: 1, weapon };
  if (L.etype) return { kind: 'enemy', src: 'assets/models/ai-enemy-' + L.etype, alt: 'assets/models/soldier', altK: f.boss ? 1.2 : 1, k: (L.etype === 'general' ? 1.08 : L.etype === 'santa' ? 2.1 : 1) * (f.boss ? 1.15 : 1), weapon, shield: L.etype === 'shield' };
  // наёмник с цветом: своя модель класса (Meshy, tools/ai3d), пока её нет — стилизованный солдат
  if (L.q != null && L.cls) { const fem = (MERC_FEM[L.cls] || []).includes(L.q), fm = L.q >= 3 ? 'scarlet_f' : 'crown_f';   /* красная и фиолетовая — алая модель, зелёная и синяя — синяя */
    return { kind: 'merc', src: fem ? 'assets/models/ai-cmd-' + fm : 'assets/models/ai-merc-' + L.cls, alt: fem ? 'assets/models/cmd-' + fm : 'assets/models/soldier', altK: 1, k: L.cls === 'heavy' ? 1.06 : fem ? 0.97 : 1, weapon, q: L.q, fem,
      shield: L.cls === 'heavy' && weapon === 'pistol', drones: (MERC_DRONES[L.cls] || [])[L.q] || 0 }; }   // бронник — щит в левой руке, пистолет в правой
  return { kind: 'soldier', src: 'assets/models/soldier', k: f.boss ? 1.2 : 1, weapon };
}
const MON_TINT = { zombie: '#7f9a6a', spitter: '#9fb44e', brute: '#a07a62' };   // оттенок кожи/формы монстров на запасной модели
const QCOL3 = ['#a3a39a', '#62b84c', '#4b93e6', '#b067ea', '#ea4a3b'];   // цвета качества наёмника (как QCOL в игре)
/* яркая форма по классу; у врагов — приглушённая, с красными нашивками */
const PAL = {
  A: { assault: ['#4f8a3a', '#356428'], sniper: ['#9a8656', '#6e5e3a'], medic: ['#e9ecef', '#9fb4c4'], heavy: ['#56677c', '#3a4656'],
       engineer: ['#e08a2a', '#7a5228'], scout: ['#2fa0a0', '#1f6c70'] },
  E: { assault: ['#5c5a48', '#3e3d32'], sniper: ['#6f6248', '#4d4433'], medic: ['#8d8c84', '#5d5c56'], heavy: ['#45474d', '#2e3034'],
       engineer: ['#7c5a34', '#523b22'], scout: ['#4a5650', '#333d38'] }
};
function tintSoldier(f, mats) {
  const L = f.look || {}, side = f.side === 'E' ? 'E' : 'A', p = PAL[side][f.cls] || PAL[side].assault, T = R.ctx.tierCol || [];
  const acc = side === 'E' ? '#c0392b' : R.ctx.facCol();
  const set = { tint_cloth: p[0], tint_cloth2: p[1], tint_helmet: T[L.head] || p[1], tint_body: T[L.body] || p[1], tint_legs: T[L.legs] || p[0], tint_accent: acc, tint_glow: acc };
  // обычный наёмник: свой облик (кожа, волосы, оттенок формы) — по номеру облика L.v (js/core.js mercPick, docs/MERCS.md)
  const mp = side === 'A' && L.v != null && R.ctx.mercPick ? R.ctx.mercPick(L.v) : null;
  if (mp) { set.skin = mp.skin; set.hair = mp.hair; set.lips = new THREE.Color(mp.skin).offsetHSL(0, 0.05, -0.12).getStyle(); }
  for (const m of mats.values()) {
    const c = set[m.name]; if (c) m.color.set(c);
    if (mp && mp.shade && /^tint_cloth/.test(m.name)) m.color.offsetHSL(0, 0, mp.shade);
    if (m.name === 'tint_glow') m.emissive.set(acc);
  }
  return mp;
}
function makeUnit(f) {
  const U = { f, id: f.id, plasma: !!(f.look && (f.look.plasma || f.look.hero === 'kap')), root: new THREE.Group(), yaw: f.side === 'E' ? -Math.PI / 2 : Math.PI / 2, rot: 0, shootEnd: 0, hitUntil: 0, aim: null, aimUntil: 0, anim: null, last: null };
  const ringC = col(f.side === 'E' ? '#c0392b' : R.ctx.facCol());
  const own = g => { const k = g.clone(); k.userData.b = Float32Array.from(k.attributes.position.array); return k; };   /* своя копия + исходные вершины */
  U.ring = new THREE.Mesh(own(R.ringGeo), new THREE.MeshBasicMaterial({ color: ringC, transparent: true, opacity: 0.8, depthWrite: false }));
  U.ringFill = new THREE.Mesh(own(R.discGeo), new THREE.MeshBasicMaterial({ color: ringC, transparent: true, opacity: 0.22, depthWrite: false }));
  U.aura = new THREE.Mesh(own(R.discGeo), new THREE.MeshBasicMaterial({ map: R.tex.w, color: 0x6ee0ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  // кольцо команды: чуть над землёй и с приоритетом глубины, чтобы не тонуло в земле и траве
  for (const o of [U.ring, U.ringFill, U.aura]) {
    o.position.y = 0.06; o.renderOrder = 4;   // после земли, дорог (2) и воды
    o.material.polygonOffset = true; o.material.polygonOffsetFactor = -8; o.material.polygonOffsetUnits = -8;
    U.root.add(o);
  }
  if (f.fx === 'gate') { U.gate = true; for (const o of [U.ring, U.ringFill, U.aura]) o.visible = false; R.scene.add(U.root); R.units[f.id] = U; return; }   // ворота двора: вид — створки на карте (mapview buildGate)
  const spec = modelOf(f), src = R.loaded[spec.src], M = src && Object.assign({}, src, { k: src.ai ? spec.k : (spec.altK || spec.k) });
  if (spec.kind === 'rat' || (spec.kind === 'beast' && !src)) { U.rat = buildRat(f); U.root.add(U.rat.g); }   // нет модели пса — запасной зверь из примитивов
  else if (spec.kind === 'beast') {
    const g = new THREE.Group(), body = new THREE.Group(), o = src.scene.clone(true), mats = [];
    o.traverse(n => { if (n.isMesh) { n.castShadow = true; n.material = n.material.clone(); mats.push(n.material); } });
    const h = 0.95 * (spec.k || 1); o.scale.setScalar(h / (src.h || 1)); o.position.y = -(src.y0 || 0) * h / (src.h || 1);
    if (f.boss) for (const m of mats) m.color.lerp(new THREE.Color('#ff8a6a'), 0.25);   // вожак — рыжее
    body.add(o); g.add(body); U.root.add(g);
    U.beast = { g, body, mats, h, sz: spec.k || 1 };
  }
  else if (M) {
    const o = SkeletonUtils.clone(M.scene), mats = new Map(), wt = spec.weapon, cls = f.cls;
    o.traverse(n => {
      if (n.isMesh) { n.castShadow = true; n.frustumCulled = false; const m = n.material; if (!mats.has(m)) mats.set(m, m.clone()); n.material = mats.get(m); }
      const nm = n.name || '';
      if (/^w_/.test(nm)) n.visible = nm.startsWith('w_' + wt + '_');            // оружие в руках
      if (/^c_/.test(nm)) n.visible = nm.startsWith('c_' + cls + '_');           // снаряжение класса
      if (spec.kind === 'soldier' && cls === 'scout' && /^(helmet|goggle)/.test(nm)) n.visible = false;
      if (/^flash/i.test(nm)) (U.flashes = U.flashes || []).push(n);
    });
    if (U.flashes) {   // все вспышки скрыты; стреляют только стволы текущего оружия (у героев — все)
      U.flashes.forEach(n => { n.visible = false; });
      const own = U.flashes.filter(n => n.name.endsWith('_' + wt)); if (own.length) U.flashes = own;
      U.flash = U.flashes[0]; U.fi = 0;
    }
    for (const m of mats.values()) if (m.name === 'flash') { m.color.set(0xffc060); m.emissive.set(0xff9a30); m.emissiveIntensity = 2.2; m.toneMapped = false; }
    if (spec.tint) {   // монстры: оттенок поверх текстуры (у модели Meshy) или вся форма (у запасного солдата)
      if (!M.ai) tintSoldier(f, mats);
      for (const m of mats.values()) if (M.ai || /^(tint_|skin)/.test(m.name)) m.color.lerp(new THREE.Color(spec.tint), M.ai ? 0.35 : 0.85);
    }
    if (spec.kind === 'merc' && !M.ai) {   // запасная модель: форма с оттенком цвета наёмника
      tintSoldier(f, mats); const qc = QCOL3[spec.q];
      for (const m of mats.values()) if (/^tint_(accent|glow)/.test(m.name)) { m.color.set(qc); if (m.emissive) m.emissive.set(qc); }
    }
    if (spec.fem && M.ai) for (const m of mats.values()) if (m.color) m.color.lerp(new THREE.Color(QCOL3[spec.q]), 0.45);   // наёмница: модель командира в цвет редкости
    if (spec.kind === 'merc') { U.ring.material.color.set(QCOL3[spec.q]); U.ringFill.material.color.set(QCOL3[spec.q]); }   // наёмник — круг цвета редкости; прозрачность у всех кругов одна
    if (spec.kind === 'soldier') {
      const mp = tintSoldier(f, mats);
      if (mp && cls !== 'scout') o.traverse(n => {   // головной убор по облику; у разведчика шлема и очков нет всегда
        const nm = n.name || '';
        if (/^helmet/.test(nm)) n.visible = mp.head.includes('helmet');
        if (/^goggle/.test(nm)) n.visible = mp.head.includes('goggles');
      });
    }
    U.mats = [...mats.values()].filter(m => m.emissive && !/^(flash|outline)/.test(m.name));
    U.model = o; U.M = M; U.root.add(o);
    U.mixer = new THREE.AnimationMixer(o); U.acts = {};
    // кости, которые качаем поверх анимации (отдача, вздрагивание): исходный поворот, к нему возвращаемся каждый кадр —
    // иначе у клипов без дорожки этой кости (поза прицеливания наёмников) наклон накапливается с каждым выстрелом
    U.rest = []; o.traverse(n => { if (n.isBone && /^(Spine01|Spine02|Head|neck)$/i.test(n.name)) U.rest.push([n, n.quaternion.clone()]); });
    // набор анимаций под оружие: rifle_idle / shield_idle / rpg_idle, у героев — просто idle
    const st = WSTYLE[wt] || 'rifle';
    for (const k of ['idle', 'walk', 'shoot', 'hit', 'death']) {
      const mel = M.ai && M.clips.attack;   /* рукопашный монстр (снеговик): своя стойка с опущенными руками, ходьба и удары кулаками вместо позы с оружием */
      const c = mel ? (k === 'shoot' ? M.clips.attack : M.clips[k]) : (M.ai && (k === 'idle' || k === 'shoot') && M.clips.aim) || M.clips[st + '_' + k] || M.clips['rifle_' + k] || M.clips[k] || (M.ai && k === 'shoot' ? M.clips.idle : null); if (!c) continue;
      const a = U.mixer.clipAction(c); a.setLoop(c.rzLoop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !c.rzLoop; U.acts[k] = a;
    }
    if (M.ai) {   // модель Meshy: оружие отдельной моделью, держится между кистями
      o.traverse(n => { if (!n.isBone) return; const nm = n.name;
        if (/^RightHand$/i.test(nm)) U.rh = n; if (/^LeftHand$/i.test(nm)) U.lh = n; if (/^Spine02$/i.test(nm)) U.spine = n; if (/^RightForeArm$/i.test(nm)) U.rfa = n;
        if (/^LeftForeArm$/i.test(nm)) U.lf = n; if (/^LeftArm$/i.test(nm)) U.lu = n; if (/^RightArm$/i.test(nm)) U.ru = n; });   // плечи — для разворота корпуса к цели, левая рука — к цевью
      if (spec.mug) { U.mug = makeMug(); R.scene.add(U.mug); }
      for (let i = 0; i < (spec.drones || 0); i++) { const d = makeDrone(); d.userData.ph = i * Math.PI; (U.drones = U.drones || []).push(d); R.scene.add(d); }
      const W = wt === 'none' ? null : R.weapons[wt] || R.weapons.rifle;   // монстры дерутся без оружия
      if (W && U.rh) { U.wpn = W.scene.clone(true); U.wpn.traverse(n => { if (n.isMesh) n.castShadow = true; });
        if (U.plasma) { U.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.tex.v, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); U.glow.position.set(0, 0.04, 0.32); U.glow.scale.setScalar(0.22); U.wpn.add(U.glow); }   /* плазменное ядро на оружии */ U.wlen = WLEN[wt] || 0.5; U.wt = wt; R.scene.add(U.wpn); }
      if (spec.shield && R.weapons.shield && U.lh) { U.shield = R.weapons.shield.scene.clone(true); U.shield.traverse(n => { if (n.isMesh) n.castShadow = true; }); R.scene.add(U.shield); }
    }
    play(U, 'idle');
  } else {
    U.bb = new THREE.Mesh(R.planeGeo, new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.06, side: THREE.DoubleSide }));
    U.bb.rotation.order = 'YXZ'; U.root.add(U.bb);
    U.blob = new THREE.Mesh(R.discGeo, new THREE.MeshBasicMaterial({ map: R.tex.d, transparent: true, opacity: 0.55, depthWrite: false })); U.blob.position.y = 0.02; U.root.add(U.blob);
    U.svg = !R.ctx.hsOf(f.look);   // запасная SVG-фигурка: кольцо команды уже нарисовано в картинке
  }
  R.scene.add(U.root); R.units[f.id] = U;
}
function play(U, k, restart) {
  const a = U.acts && U.acts[k]; if (!a) return;
  if (U.anim === k && !restart) return;
  const prev = U.acts[U.anim];
  a.reset(); a.timeScale = a.getClip().rzSpeed; a.setEffectiveWeight(1); a.play();
  if (prev && prev !== a) a.crossFadeFrom(prev, k === 'death' ? 0.2 : 0.12, false);
  U.anim = k;
}
const texCache = new WeakMap();
// картинка ещё качается (медленная сеть) — текстура обновится по её загрузке; раньше оставалась пустой навсегда (белый прямоугольник)
const imgReady = im => !!im && (im.tagName === 'IMG' ? im.complete && im.naturalWidth > 0 : (im.width || 0) > 0);
function texOf(img) { let t = texCache.get(img); if (!t) { t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (imgReady(img)) t.needsUpdate = true; else if (img.addEventListener) img.addEventListener('load', () => { t.needsUpdate = true; }, { once: true }); texCache.set(img, t); } return t; }
function unitPos(U, out) { const b = R.ctx.battle(), m = b && b.mo[U.id], x = m ? m.wx : 0, z = m ? m.wz : 0; return out.set(x, R.gh ? R.gh(x, z) : 0, z); }
/* крыса-мутант (~0.75 м с хвостом): тело, голова-клин, уши, светящиеся глаза, 4 лапы на шарнирах, хвост из звеньев.
   Смотрит вдоль +z. Материалы общие на всех крыс (кроме вспышки попадания — у каждой свой) */
let RATM = null;
function buildRat(f) {
  if (!RATM) RATM = { fur: new THREE.MeshStandardMaterial({ color: 0x4f453c, roughness: 0.95, flatShading: true }), belly: new THREE.MeshStandardMaterial({ color: 0x6e6256, roughness: 0.95, flatShading: true }),
    skin: new THREE.MeshStandardMaterial({ color: 0xb08478, roughness: 0.8 }), eye: new THREE.MeshBasicMaterial({ color: 0xff3a1a }), tooth: new THREE.MeshStandardMaterial({ color: 0xe8dcb0, roughness: 0.5 }) };
  const v = 0.9 + ((f.id.charCodeAt(1) * 7 + (+f.id.slice(1) || 0) * 13) % 20) / 100;   // небольшой разброс размера
  const fur = RATM.fur.clone(), g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const mk = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; return m; };
  body.add(mk(new THREE.SphereGeometry(0.15, 9, 7).scale(0.95, 0.85, 1.75), fur, 0, 0.2, 0));                 // туловище
  body.add(mk(new THREE.SphereGeometry(0.11, 8, 6).scale(1, 0.7, 1.4), RATM.belly, 0, 0.15, 0.04));
  body.add(mk(new THREE.SphereGeometry(0.13, 8, 6).scale(1, 0.95, 1), fur, 0, 0.24, -0.15));                     // круп
  const head = new THREE.Group(); head.position.set(0, 0.24, 0.25); body.add(head);
  head.add(mk(new THREE.ConeGeometry(0.095, 0.22, 8).rotateX(Math.PI / 2), fur, 0, 0, 0.08));                   // морда
  head.add(mk(new THREE.SphereGeometry(0.025, 6, 5), RATM.skin, 0, 0.0, 0.19));                                  // нос
  for (const s of [-1, 1]) {
    head.add(mk(new THREE.SphereGeometry(0.045, 7, 5).scale(1, 1, 0.35), RATM.skin, s * 0.07, 0.07, -0.01, 0, s * 0.5, 0));   // уши
    head.add(mk(new THREE.SphereGeometry(0.018, 6, 4), RATM.eye, s * 0.05, 0.035, 0.07));                                       // глаза
    head.add(mk(new THREE.BoxGeometry(0.012, 0.03, 0.01), RATM.tooth, s * 0.008, -0.04, 0.17));                                 // резцы
  }
  const legs = [];
  for (const [x, z, fr] of [[-0.09, 0.12, 1], [0.09, 0.12, 1], [-0.1, -0.15, 0], [0.1, -0.15, 0]]) {
    const L = new THREE.Group(); L.position.set(x, 0.15, z); body.add(L);
    L.add(mk(new THREE.CylinderGeometry(0.022, 0.016, 0.15, 5), fur, 0, -0.07, 0));
    L.add(mk(new THREE.BoxGeometry(0.04, 0.015, 0.06), RATM.skin, 0, -0.145, 0.015));
    legs.push({ L, ph: (x < 0 ? 0 : Math.PI) + (fr ? 0 : Math.PI / 2) });
  }
  const tail = new THREE.Group(); tail.position.set(0, 0.2, -0.27); body.add(tail); const segs = [];
  let host = tail; for (let i = 0; i < 6; i++) { const s = new THREE.Group(); s.position.z = i ? -0.065 : 0; host.add(s); s.add(mk(new THREE.CylinderGeometry(0.016 - i * 0.002, 0.018 - i * 0.002, 0.07, 5).rotateX(Math.PI / 2), RATM.skin, 0, 0, -0.035)); segs.push(s); host = s; }
  g.scale.setScalar(1.55 * v);   // мутант крупнее обычной крысы — читается с изометрической камеры
  const L = f.look || {}, dog = L.etype === 'dog', sz = dog ? 2.3 * (L.k || 1) : 1;   // мутопёс (и Вожак стаи): та же звериная модель, крупнее, шерсть темнее
  if (dog) { g.scale.multiplyScalar(sz); fur.color.set(f.boss ? '#5a2620' : '#3a2f28'); for (const s of segs) s.scale.setScalar(0.6); }
  return { g, body, head, legs, segs, fur, born: 0, sz };
}
function updateRat(U, f, m, now, dt, x, gh) {
  const r = U.rat, b = R.ctx.battle();
  U.root.visible = !f.dorm;
  if (f.dorm) return;
  if (!r.born) r.born = now;
  const grow = clamp((now - r.born) / 260, 0, 1);   // выскакивает из норы
  if (!r.gs) r.gs = r.g.scale.x;
  r.g.scale.setScalar(r.gs * (0.35 + 0.65 * grow));
  let ty = U.yaw;
  if (U.fa && m.moving) ty = Math.atan2(m.vx || 0, m.vy || 0);
  else if (U.fa && f.tgt) { const t = b.b.f.find(o => o.id === f.tgt); if (t) ty = Math.atan2(t.x - f.x, t.z - f.z); }
  let df = ty - U.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); U.yaw += df * Math.min(1, dt * 14); r.g.rotation.y = U.yaw;
  const ph = (m.step || 0) * Math.PI * 1.6, run = U.fa && m.moving ? 1 : 0;
  for (const l of r.legs) l.L.rotation.x = Math.sin(ph + l.ph) * 0.9 * run;
  r.body.position.y = run * Math.abs(Math.sin(ph)) * 0.03;
  r.body.rotation.x = run * Math.sin(ph * 2) * 0.06;
  r.segs.forEach((s, i) => { s.rotation.y = Math.sin(now / 160 - i * 0.6) * (0.18 + 0.1 * run); s.rotation.x = 0.06 + (run ? -0.05 : 0.03); });
  r.head.rotation.x = now < (U.biteUntil || 0) ? -0.5 * Math.sin((U.biteUntil - now) / 220 * Math.PI) : Math.sin(now / 300) * 0.06;
  r.body.position.z = now < (U.biteUntil || 0) ? Math.sin((U.biteUntil - now) / 220 * Math.PI) * 0.12 : 0;
  const rt = U.fa ? 0 : Math.PI; U.rot += (rt - U.rot) * Math.min(1, dt * 8); r.body.rotation.z = U.rot; r.body.position.y += U.fa ? 0 : 0.18 * Math.min(1, U.rot / Math.PI);
  r.fur.emissive.setScalar(U.fa && now < U.hitUntil ? 0.6 : 0);
  const rr = 0.32 * Math.sqrt(r.sz || 1); U.ring.scale.setScalar(rr); U.ringFill.scale.setScalar(rr); U.aura.scale.setScalar(rr * 1.5);
}
function bite(sid, did) {
  if (!R) return; const U = R.units[sid]; if (!U) return; const now = performance.now();
  U.biteUntil = now + 220;
  const atk = U.model && U.M && U.M.ai && U.M.clips.attack;   /* снеговик: серия ударов руками целиком */
  if (atk) { U.shootEnd = now + Math.min(2200, atk.duration * 1000); play(U, 'shoot', true); }
  if (U.model) { if (!atk) U.shootEnd = now + 380; const T = did && R.units[did]; if (T) { U.aim = T.root.position.clone(); U.aimUntil = now + 500; } }   // нежить/мутант: удар когтями — рывок корпусом к цели
}
/* зверь со статичной моделью (мутопёс): разворот к цели, бег — галоп корпусом, укус — рывок, гибель — набок */
function updateBeast(U, f, m, now, dt) {
  const r = U.beast, b = R.ctx.battle();
  let ty = U.yaw;
  if (U.fa && m.moving) ty = Math.atan2(m.vx || 0, m.vy || 0);
  else if (U.fa && f.tgt) { const t = b.b.f.find(o => o.id === f.tgt); if (t) ty = Math.atan2(t.x - f.x, t.z - f.z); }
  let df = ty - U.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); U.yaw += df * Math.min(1, dt * 10); r.g.rotation.y = U.yaw;
  const run = U.fa && m.moving ? 1 : 0, ph = (m.step || 0) * Math.PI * 1.25, h = r.h;
  const bt = now < (U.biteUntil || 0) ? Math.sin((U.biteUntil - now) / 260 * Math.PI) : 0;
  r.body.position.set(0, run * Math.abs(Math.sin(ph)) * 0.09 * h, bt * 0.28 * h);
  r.body.rotation.x = run * Math.sin(ph) * 0.12 + bt * 0.22 + (U.fa ? Math.sin(now / 420) * 0.015 : 0);   // галоп: нос вверх-вниз; укус — бросок вниз
  r.body.scale.set(1, 1 + (U.fa ? Math.sin(now / 380) * 0.015 : 0), 1 + run * Math.sin(ph * 2) * 0.04);   // дыхание и растяжка в беге
  const rt = U.fa ? 0 : Math.PI / 2; U.rot += (rt - U.rot) * Math.min(1, dt * 6); r.g.rotation.z = U.rot;   // павший — на боку
  r.g.position.y = U.fa ? 0 : -0.25 * h * Math.min(1, U.rot / (Math.PI / 2));
  const hit = U.fa && now < U.hitUntil ? 0.45 : 0; for (const mt of r.mats) if (mt.emissive) mt.emissive.setScalar(hit);
  const rr = 0.55 * (r.sz || 1); U.ring.scale.setScalar(rr); U.ringFill.scale.setScalar(rr); U.aura.scale.setScalar(rr * 1.5);
}
function figH(U) { if (U.gate) return 3.3; if (U.rat) return 0.55 * (U.rat.sz || 1); if (U.beast) return U.beast.h * 1.1; return U.model ? HERO_PX * U.M.k * R.S : (U.last ? U.last.dh * R.S * 0.78 : 2); }

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
/* кружок под бойцом лежит на земле: каждая вершина кольца и диска — на высоте земли/дороги/настила под ней (+5 см),
   как наклейка по рельефу; на склоне, кочке и краю холма не висит и не тонет. Пересчёт — только когда боец сдвинулся (2026-12-06) */
const RING_LIFT = 0.05;
function drape(o, x, z, gh) {
  const g = o.geometry, B = g.userData.b; if (!B) return; const P = g.attributes.position.array, s = o.scale.x || 1;
  for (let i = 0; i < B.length; i += 3) { const wx = x + B[i] * s, wz = z + B[i + 2] * s; P[i + 1] = (R.gh(wx, wz) - gh + RING_LIFT) / s; }
  g.attributes.position.needsUpdate = true; g.computeBoundingSphere();
}
function liftRing(U, x, z, gh) {
  if (!R.gh) return;
  const r = Math.max(0.3, U.ring.scale.x || 0.5);
  if (U.rc && Math.abs(U.rc.x - x) < 0.02 && Math.abs(U.rc.z - z) < 0.02 && Math.abs(U.rc.r - r) < 0.01) return;
  for (const o of [U.ring, U.ringFill, U.aura]) { o.position.y = 0; o.rotation.set(0, 0, 0); drape(o, x, z, gh); }
  U.rc = { x, z, r };
}
function updateUnits(now, dt) {
  const b = R.ctx.battle(); if (!b || !b.mo) return;
  const over = b.b.over && b.b.winner === 'A', S = R.S, camDirIdx = Math.round(R.yaw / PI4);
  for (const f of b.b.f) {
    const U = R.units[f.id], m = b.mo[f.id]; if (!U || !m) continue;
    // «видимо жив»: урон от гранаты/авиаудара уже посчитан, но боец падает в момент взрыва (battle.deadHold)
    U.fa = f.alive || !!(b.deadHold && b.deadHold[f.id] > performance.now());
    const age = (now - R.t0) / 1000 - (+f.id.slice(1) + (f.side === 'E' ? 4 : 0)) * 0.09, p = clamp(age / 0.5, 0, 1);
    let x = m.wx, z = m.wz, y = (1 - p) * (1 - p) * 46 * S; const gh = R.gh ? R.gh(x, z) : 0;
    if (U.gate) { U.root.position.set(x, gh, z); if (!f.alive && !U.broke) gateBreak(U); continue; }
    if (p >= 1 && !U.puffed) { U.puffed = true; for (let k = 0; k < 4; k++) fxP('t', _v.set(x + (Math.random() - 0.5) * 30 * S, 0.1 + gh, z + (Math.random() - 0.5) * 0.4), (Math.random() - 0.5) * 50, -8, (Math.random() - 0.5) * 30, 0.6, 14, 40, 0.4, 0, false, 0, 1.5); }
    if (over && f.side === 'A' && U.fa) y += Math.abs(Math.sin(now / 190 + (m.ph || 0))) * 11 * S;
    const spd = Math.hypot(m.vx || 0, m.vy || 0);
    if (m.moving && U.fa && spd > 40) { const fs2 = Math.floor((m.step || 0) / 2); if (fs2 !== U.fs) { U.fs = fs2; fxP('t', _v.set(x, 0.05 + gh, z), -(m.vx || 0) * 0.12, -4, 0, 0.45, 9, 22, 0.32, 0, false, 0, 2.2); } }
    /* 2026-12-18 БС 4.0: выход следующей группы — не появление из воздуха: дымовая завеса, бойцы выбегают из-за неё (6 м от тыла) на позицию */
    if (f.dorm) U.wasD = 1;
    else if (U.wasD) { U.wasD = 0; U.enT = now; let ex = 0, ez = 0, best = 1e9;
      for (const o of b.b.f) { if (o.side === f.side || !o.alive || o.dorm) continue; const mo = b.mo[o.id]; if (!mo) continue; const d = Math.hypot(mo.wx - x, mo.wz - z); if (d < best) { best = d; ex = mo.wx; ez = mo.wz; } }
      let dx = x - ex, dz = z - ez, l = Math.hypot(dx, dz); if (best > 1e8 || l < 0.01) { dx = 0; dz = 1; l = 1; } U.enD = [dx / l, dz / l];
      for (let k = 0; k < 14; k++) { const r = Math.random() * 1.6, a = Math.random() * 6.283; fxP('t', _v.set(x + U.enD[0] * 2.5 + Math.cos(a) * r, 0.15 + gh, z + U.enD[1] * 2.5 + Math.sin(a) * r), (Math.random() - 0.5) * 30, 6 + Math.random() * 10, (Math.random() - 0.5) * 30, 2.2 + Math.random(), 30, 110, 0.55, 0, false, 0, 1.2); } }
    if (U.enT) { const k = clamp((now - U.enT) / 1300, 0, 1); if (k >= 1) U.enT = 0; else { const e = 1 - k, ee = e * e * (3 - 2 * e), off = 6 * ee; x += U.enD[0] * off; z += U.enD[1] * off; U.enRun = 1;
        if (Math.floor(now / 140) !== U.enFs) { U.enFs = Math.floor(now / 140); fxP('t', _v.set(x, 0.05 + gh, z), 0, -4, 0, 0.5, 9, 24, 0.35, 0, false, 0, 2.2); } } }
    if (!U.enT) U.enRun = 0;
    U.root.position.set(x, y + gh, z);
    liftRing(U, x, z, gh);
    U.root.visible = p > 0 || age > -0.5;
    if (f.wv && typeof FEST_WAVE !== 'undefined' && b.b.tick < f.wv * FEST_WAVE) { U.root.visible = false; for (const o of [U.wpn, U.shield, U.mug]) if (o) o.visible = false; continue; }   /* 2026-12-11: волна ещё не вышла — не видна (стояли за ёлкой и у камня) */
    if (f.dorm && !U.rat) {   // резерв («Битва сильнейших»): ждёт в очереди — не виден вместе с оружием
      U.root.visible = false; for (const o of [U.wpn, U.shield, U.mug]) if (o) o.visible = false; if (U.drones) for (const d of U.drones) d.visible = false; continue; }
    if (U.wpn) U.wpn.visible = true;
    // аура стимулятора/патронов
    const stim = U.fa && f.stimUntil > b.b.tick, ammo = U.fa && f.ammoUntil > b.b.tick, stun = U.fa && f.stunUntil > b.b.tick;   // аура: стимулятор / патроны / оглушение
    U.aura.material.opacity = stim || ammo || stun ? 0.45 + 0.15 * Math.sin(now / (stun ? 90 : 220)) : 0; if (stim || ammo || stun) U.aura.material.color.set(stun ? 0xf4f4ff : stim ? 0x6ee0ff : 0xffcf4a);
    U.ring.visible = U.ringFill.visible = U.fa && !U.svg;
    if (U.rat) { updateRat(U, f, m, now, dt, x, gh); continue; }
    if (U.beast) { updateBeast(U, f, m, now, dt); continue; }
    const rt = U.fa ? 0 : (f.side === 'A' ? 1.5 : -1.5); U.rot += (rt - U.rot) * Math.min(1, dt * 9);

    if (U.model) {
      const s = HERO_PX * U.M.k * S / U.M.h; U.model.scale.setScalar(s); U.model.position.set(0, -U.M.y0 * s, 0);
      const rr = 44 * S * U.M.k; U.ring.scale.setScalar(rr); U.ringFill.scale.setScalar(rr); U.aura.scale.setScalar(rr * 1.5);
      // куда смотреть
      let ty = U.yaw;
      if (U.aim && now < U.aimUntil) ty = Math.atan2(U.aim.x - x, U.aim.z - z);
      else if (U.enRun && U.enD) ty = Math.atan2(-U.enD[0], -U.enD[1]);   // выбегает к позиции — лицом вперёд
      else if (m.d >= 0) { const a = m.d * PI4; ty = Math.atan2(Math.cos(a), Math.sin(a)); }
      let df = ty - U.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); U.yaw += df * Math.min(1, dt * 10); U.model.rotation.y = U.yaw;
      // реакция на попадание — не клип (у моделей Meshy он крутит корпус), а вздрагивание поверх текущей позы (см. ниже)
      const want = !U.fa ? 'death' : now < U.shootEnd ? 'shoot' : m.moving || U.enRun ? 'walk' : U.M.ai || !U.acts.hit ? 'idle' : now < U.hitUntil ? 'hit' : 'idle';
      if (want !== U.anim) play(U, want);
      if (U.anim === 'walk') {   // темп шагов = реальная скорость / родная скорость анимации (в метрах с учётом масштаба модели)
        const nat = (U.M.walkNat || 0) * s, real = (U.enRun ? 115 : spd) / 25;   // m.vx/vy — «пиксели» = м/с × 25
        U.acts.walk.timeScale = U.acts.walk.getClip().rzSpeed * (nat > 0.05 ? clamp(real / nat, 0.3, U.M.clips.attack ? 9 : 3) :   /* снеговик: медленная «тяжёлая» ходьба (цикл 5,5 с) — ноги ускоряются сильнее, иначе скользит */ clamp(spd / 55, 0.6, 1.6));
      }
      for (const [b, q] of U.rest) b.quaternion.copy(q);
      U.mixer.update(dt);
      if (U.M.ai && U.lu && U.ru && U.fa) faceFix(U);   // корпус — к цели: поправка на поворот плеч в клипе
      if (U.fa && now < U.hitUntil && U.hitDur) flinch(U, 1 - (U.hitUntil - now) / U.hitDur);
      if (U.wpn || U.shield || U.mug || U.drones) holdWeapon(U, f, now);
      // вспышка попадания: доля по своей длительности (раньше делилось на 160 мс при длительности 380 — подсветка уходила за 1 и боец становился белым)
      const hk = U.fa && now < U.hitUntil ? clamp(1 - (U.hitUntil - now) / (U.hitDur || 160), 0, 1) : 1;
      for (const mt of U.mats) mt.emissive.setScalar(hk < 1 ? 0.32 * (1 - hk) * (1 - hk) : 0);
      if (U.flash && U.flashUntil && now > U.flashUntil) { U.flash.visible = false; U.flashUntil = 0; }
    } else {
      const d0 = m.d < 0 ? (f.side === 'E' ? 4 : 0) : m.d, d = (((d0 + camDirIdx) % 8) + 8) % 8;
      const t = R.ctx.tex(f, d, m.moving ? ((m.step / 1.5) | 0) % 2 : 0, now, m.moving ? 2 + m.step : 0, now < U.shootEnd ? U.shootEnd : 0);
      if (t && t.img && imgReady(t.img)) U.last = t; const tx = U.last;
      U.bb.visible = !!tx;   // пока картинки нет — не рисуем пустой белый прямоугольник
      if (tx) {
        const w = (tx.dw || 92) * S, h = (tx.dh || 138) * S;
        const mat = U.bb.material, tex = texOf(tx.img); if (mat.map !== tex) { mat.map = tex; mat.needsUpdate = true; }
        U.bb.scale.set(w, h, 1); U.bb.position.y = -(tx.fy || 0) * S * Math.cos(EL);
        U.bb.rotation.set(-EL * 0.85, R.yaw, -U.rot);
        let bx = 0; if (m.moving && U.fa) { const k = Math.min(1, spd / 55); U.bb.position.y += Math.abs(Math.sin((m.step || 0) * Math.PI / 2)) * 4.4 * k * S; bx = Math.sin((m.step || 0) * Math.PI / 2) * 1.4 * k * S; } else if (U.fa) U.bb.position.y += (Math.sin(now / 520 + (m.ph || 0)) + 1) * 0.8 * S;
        if (now < U.shootEnd && U.aim) { _w.copy(U.aim).sub(U.root.position).setY(0).normalize(); bx -= _w.x * 4 * S; }
        U.bb.position.x = bx;
        mat.color.setScalar(U.fa && now < U.hitUntil ? 2.6 : 1);
        mat.opacity = (U.fa ? 1 : 0.42) * p;
        const rr = Math.max(26, w / S * 0.42) * S; U.ring.scale.setScalar(rr); U.ringFill.scale.setScalar(rr); U.aura.scale.setScalar(rr * 1.5); U.blob.scale.set(rr * 0.9, 1, rr * 0.45);
      }
    }
  }
}

/* корпус к цели (2026-11-14): у клипов Meshy плечи бывают развёрнуты вбок, и боец «смотрит» не туда, куда стреляет.
   Меряем, куда смотрит грудь (перпендикуляр к линии плеч), и плавно доворачиваем модель: грудь — по направлению бойца (U.yaw) */
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3();
function faceFix(U) {
  U.model.updateMatrixWorld(true);
  const l = U.lu.getWorldPosition(_fa), r = U.ru.getWorldPosition(_fb), vx = l.x - r.x, vz = l.z - r.z;
  if (vx * vx + vz * vz < 1e-6) return;
  const meas = Math.atan2(-vz, vx), want = Math.atan2(Math.sin(U.yaw - meas), Math.cos(U.yaw - meas));   // грудь = (линия плеч) × вверх
  U.corr = clamp((U.corr || 0) + (want - (U.corr || 0)) * 0.2, -0.9, 0.9);
  U.model.rotation.y = U.yaw + U.corr;
}
/* двухзвенная IK: кисть руки (плечо → локоть → кисть) — в точку T; локоть остаётся с той стороны, где был в клипе */
const _iq = new THREE.Quaternion(), _iq2 = new THREE.Quaternion(), _iq3 = new THREE.Quaternion(), _i1 = new THREE.Vector3(), _i2 = new THREE.Vector3(), _i3 = new THREE.Vector3(), _i4 = new THREE.Vector3(), _i5 = new THREE.Vector3(), _i6 = new THREE.Vector3();
function boneTurn(bone, from, to) {   // повернуть кость так, чтобы мировое направление from стало to
  _iq.setFromUnitVectors(from, to); bone.getWorldQuaternion(_iq2); _iq2.premultiply(_iq);
  bone.parent.getWorldQuaternion(_iq3); bone.quaternion.copy(_iq3.invert().multiply(_iq2)); bone.updateMatrixWorld(true);
}
function armIK(up, fore, hand, T, pole) {   // pole — куда смотрит локоть (мир); без него — как в клипе
  const S = up.getWorldPosition(_i1), E = fore.getWorldPosition(_i2), H = hand.getWorldPosition(_i3);
  const a = S.distanceTo(E), b = E.distanceTo(H); if (a < 1e-4 || b < 1e-4) return;
  const st = _i4.subVectors(T, S); let d = st.length(); if (d < 1e-4) return; st.divideScalar(d);
  d = clamp(d, Math.abs(a - b) * 1.01 + 1e-4, (a + b) * 0.999);
  const along = (a * a + d * d - b * b) / (2 * d), h = Math.sqrt(Math.max(0, a * a - along * along));
  const pe = pole ? _i5.copy(pole) : _i5.subVectors(E, S); pe.addScaledVector(st, -pe.dot(st)); if (pe.lengthSq() < 1e-8) pe.set(0, -1, 0).addScaledVector(st, st.y); pe.normalize();
  const E2 = _i6.copy(S).addScaledVector(st, along).addScaledVector(pe, h);
  boneTurn(up, _i5.subVectors(E, S).normalize(), _i4.subVectors(E2, S).normalize());
  const E3 = fore.getWorldPosition(_i2), H3 = hand.getWorldPosition(_i3);
  boneTurn(fore, _i5.subVectors(H3, E3).normalize(), _i4.subVectors(T, E3).normalize());
}
/* бокал пива Пенки: стекло, пиво, пена, ручка (≈ 1 м до масштаба; масштаб — от роста бойца) */
function makeMug() {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.45, 1.25, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xdfeff5, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide }));
  const beer = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 1.0, 16), new THREE.MeshStandardMaterial({ color: 0xe8a020, emissive: 0x6a3a00, emissiveIntensity: 0.35, roughness: 0.3 })); beer.position.y = -0.1;
  const foam = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.9 })); foam.position.y = 0.48;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.08, 8, 16, Math.PI * 1.2).rotateZ(-Math.PI * 0.6), glass.material); handle.position.x = 0.55;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.1, 16), glass.material); base.position.y = -0.62;
  g.add(glass, beer, foam, handle, base); g.traverse(n => { if (n.isMesh) n.castShadow = true; });
  return g;
}
/* дрон: корпус, 4 луча с винтами, синий огонёк; летает вокруг бойца (см. holdWeapon) */
function makeDrone() {
  const g = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.5, metalness: 0.4 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), dark));
  const rot = new THREE.MeshBasicMaterial({ color: 0xc8d0d8, transparent: true, opacity: 0.45, depthWrite: false }); g.userData.rotors = [];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.62), dark); arm.position.set(x * 0.22, 0, z * 0.22); arm.rotation.y = Math.atan2(x, z); g.add(arm);
    const r = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12).rotateX(-Math.PI / 2), rot); r.position.set(x * 0.42, 0.08, z * 0.42); g.add(r); g.userData.rotors.push(r);
  }
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0x5ad8ff })); led.position.set(0, -0.06, 0.26); g.add(led);
  g.traverse(n => { if (n.isMesh) n.castShadow = true; });
  return g;
}
/* оружие модели Meshy: рукоять в правой кисти; ствол — на цель (при выстреле) или вперёд по корпусу; левая кисть — на цевьё (IK).
   Щит и бокал — в левой руке; дроны летают вокруг */
const _ha = new THREE.Vector3(), _hb = new THREE.Vector3(), _hc = new THREE.Vector3(), _hd = new THREE.Vector3(), _ht = new THREE.Vector3();
function holdWeapon(U, f, now) {
  if (U.spine && now < U.shootEnd) { const k = Math.max(0, (U.shootEnd - now) / 300); U.spine.rotateX(-0.12 * Math.min(1, k)); }
  U.model.updateMatrixWorld(true);
  const fh = figH(U), ry = U.model.rotation.y, fwd = _hd.set(Math.sin(ry), 0, Math.cos(ry)), left = _hb.set(fwd.z, 0, -fwd.x);
  const two = U.wt !== 'pistol', free = !U.shield && !U.mug;   // свободная левая рука — держит оружие
  if (U.wpn) {
    const a = U.rh.getWorldPosition(_ha);
    if (U.rfa) { const e = U.rfa.getWorldPosition(_hc); _hc.subVectors(a, e).normalize(); a.addScaledVector(_hc, fh * 0.045); }   // рукоять — в ладони
    // ствол: при выстреле — точно на цель, иначе — вперёд по корпусу, чуть вниз
    let dir = null;
    if (U.aim && now < U.aimUntil) { dir = _hc.subVectors(U.aim, a); if (dir.lengthSq() < 1e-6) dir = null; }
    if (!dir) dir = _hc.copy(fwd).setY(-0.12);
    dir.normalize();
    U.wpn.position.copy(a); U.wpn.lookAt(a.x + dir.x, a.y + dir.y, a.z + dir.z); U.wpn.scale.setScalar(fh * U.wlen);
    // левая кисть: на цевьё длинного оружия; у пистолета — под рукоять (хват двумя руками)
    if (free && U.fa && U.lu && U.lf && U.lh) {
      const T = _ht.copy(a);
      if (two) T.addScaledVector(dir, fh * U.wlen * 0.33).addScaledVector(left, fh * 0.012).y += fh * 0.004;
      else T.addScaledVector(dir, fh * 0.01).addScaledVector(left, fh * 0.035).y -= fh * 0.02;
      armIK(U.lu, U.lf, U.lh, T);
    }
  }
  if (U.glow) { const k = 0.5 + 0.35 * Math.sin(now / 180) + (now < U.shootEnd ? 0.4 : 0); U.glow.material.opacity = Math.min(1, k); U.glow.scale.setScalar(0.18 + 0.06 * k); }
  if (U.shield && U.lh) {   // щит в левой руке: стоит вертикально перед корпусом, лицом вперёд
    const p = U.lh.getWorldPosition(_hc); p.y -= fh * 0.12; p.addScaledVector(fwd, fh * 0.06);
    U.shield.position.copy(p); U.shield.lookAt(p.x + fwd.x, p.y, p.z + fwd.z); U.shield.scale.setScalar(fh * 0.62);
    U.shield.visible = U.fa;
  }
  if (U.mug && U.lh) {   // бокал: левая рука поднята перед грудью, бокал стоит прямо
    if (U.fa && U.lu && U.lf) { const T = U.lu.getWorldPosition(_ht); T.addScaledVector(fwd, fh * 0.11).addScaledVector(left, fh * 0.07).y += fh * 0.01;   // кисть у плеча, локоть вниз — «за здоровье!»
      armIK(U.lu, U.lf, U.lh, T, _hc.set(0, -1, 0).addScaledVector(left, 0.6).addScaledVector(fwd, 0.2)); }
    const p = U.lh.getWorldPosition(_hc); p.y += fh * 0.04; p.addScaledVector(fwd, fh * 0.02);
    U.mug.position.copy(p); U.mug.rotation.set(0, ry + Math.PI / 2, 0); U.mug.scale.setScalar(fh * 0.075); U.mug.visible = U.fa;
  }
  if (U.drones) {   // дроны кружат вокруг бойца на уровне головы, покачиваются, винты крутятся
    const c = U.root.position;
    U.drones.forEach((d, i) => { const ph = d.userData.ph, t = now / 1400 + ph, r = fh * (0.55 + 0.08 * Math.sin(now / 900 + ph));
      d.position.set(c.x + Math.cos(t) * r, c.y + fh * (1.05 + 0.06 * Math.sin(now / 330 + ph)), c.z + Math.sin(t) * r);
      d.rotation.set(0.12 * Math.sin(now / 400 + ph), -t, 0.15); d.scale.setScalar(fh * 0.12); d.visible = U.fa;
      for (const rt of d.userData.rotors) rt.rotation.y += 0.9; });
  }
}

/* подписи (имя, полоска здоровья, всплывающие числа) над головами */
function updateLabels() {
  const b = R.ctx.battle(); if (!b) return;
  for (const f of b.b.f) {
    const U = R.units[f.id]; if (!U) continue;
    let el = R.labels[f.id]; if (!el || !el.isConnected) el = R.labels[f.id] = R.st.querySelector('#u-' + f.id); if (!el) continue;
    _v.copy(U.root.position); _v.y += figH(U) * (U.model ? 1.06 : 1.0) + 0.1;
    _v.project(R.camera);
    const sx = (_v.x + 1) / 2 * R.W, sy = (1 - _v.y) / 2 * R.H;
    // пока грузилась 3D-сцена, 2D-режим мог спрятать дальних бойцов (display:none) — в 3D подписи видны всегда (кроме тех, кто за кадром)
    const off = _v.z > 1 || sx < -60 || sx > R.W + 60 || sy < -60 || sy > R.H + 60 || f.dorm || (f.rat && !f.alive) || (f.wv && typeof FEST_WAVE !== 'undefined' && b.b.tick < f.wv * FEST_WAVE); el.style.display = off ? 'none' : '';   /* 2026-12-16: ждущая волна — без подписи (висели ники невидимых врагов)
    */ el.classList.toggle('nohp', b.b.fest === 'santa' && f.side === 'A' && f.fx !== 'vip');   /* «Охрана Деда Мороза»: над игроками только ники, без полоски здоровья (просьба владельца) */
    el.style.left = sx.toFixed(1) + 'px'; el.style.top = sy.toFixed(1) + 'px';
    el.style.zIndex = String(Math.round(500 + U.root.position.z * 10));
    // для подсказки по бойцу (наведение мышью/касание): голова и ступни на экране, в пикселях сцены
    el._hx = sx; el._hy = sy; _v.copy(U.root.position); _v.project(R.camera); el._fy = (1 - _v.y) / 2 * R.H; el._off = off;
  }
}

/* ---------- эффекты ---------- */
/* частица: размеры, скорости и гравитация — в пикселях 2D-сцены (как в GX), vy < 0 — вверх */
function fxP(c, p, vx, vy, vz, life, s0, s1, a0, a1, add, g, drag) {
  const s = R.pool.find(q => !q.visible); if (!s) return;
  const S = R.S, mt = s.material;
  mt.map = R.tex[c]; mt.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending; mt.needsUpdate = true;
  s.position.copy(p); s.visible = true;
  s.userData = { vx: vx * S, vy: -vy * S, vz: vz * S, t: 0, life, s0: s0 * S, s1: s1 * S, a0, a1, g: -(g || 0) * S, drag: drag || 0 };
  s.scale.setScalar(s0 * S); mt.opacity = a0; R.parts.push(s); return s;
}
const bnc = (s, b) => { if (s) s.userData.bounce = b; return s; };   // упругость частицы при ударе о землю
function flashLight(p, i0, life, color) {
  const L = R.lights.find(q => q.t >= q.life) || R.lights.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
  L.l.position.copy(p); L.l.color.set(color || 0xffb060); L.t = 0; L.life = life; L.i0 = i0; L.l.intensity = i0;
}
function addDecal(c, x, z, w, h, a, abs) {
  const S = R.S || PX_M; void abs;
  const m = new THREE.Mesh(R.discGeo || new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: (R.tex || {})[c] || softTex(28, 18, 10), transparent: true, opacity: a, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(x, (R.gh ? R.gh(x, z) : 0) + 0.025, z); m.scale.set(w * S / 2, 1, h * S / 2); m.rotation.y = (Math.random() - 0.5) * 0.6; m.renderOrder = 0;
  R.scene.add(m); R.decals.push(m);
  if (R.decals.length > 70) { const o = R.decals.shift(); R.scene.remove(o); o.material.dispose(); }
}
function chest(U, out, k = 0.55) { const p = unitPos(U, out); p.y += figH(U) * k; return p; }

function shot(sid, did, crit, miss, rocket, dur) {
  if (!R) return; const A = R.units[sid], D = R.units[did]; if (!A || !D) return;
  const now = performance.now(), tp = chest(D, new THREE.Vector3());
  A.aim = tp.clone(); A.aimUntil = now + 700; A.shootEnd = now + (dur || 300);
  if (A.model) {
    play(A, 'shoot', true);
    // сразу развернуть к цели, чтобы вспышка была со стороны ствола
    const ap = unitPos(A, new THREE.Vector3()); A.yaw = Math.atan2(tp.x - ap.x, tp.z - ap.z); A.model.rotation.y = A.yaw + (A.corr || 0);
    if (A.wpn && A.rh) holdWeapon(A, null, now);   // ствол — сразу на цель: вспышка и трассер из дула
  }
  const mz = muzzle(A, tp);
  const dir = tp.clone().sub(mz); dir.normalize();
  if (miss) {   // промах: пуля проходит мимо цели и уходит в землю за ней
    const off = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar((Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6));
    tp.add(off).addScaledVector(dir, 2 + Math.random() * 4); tp.y = (R.gh ? R.gh(tp.x, tp.z) : 0) + 0.02;
  }
  if (rocket) { setTimeout(() => R && launchRocket(mz, tp, crit, miss, A.plasma), 85); return; }
  muzzleFx(mz, dir, A.wt, A.plasma);
  // трассер летит с конечной скоростью (~170 м/с): попадание и брызги — в момент прилёта
  const s = R.streaks.find(q => q.t >= q.life && !q.onEnd) || R.streaks[0], d = mz.distanceTo(tp);
  if (s.onEnd) { const f = s.onEnd; s.onEnd = null; f(); }
  s.p1 = mz.clone(); s.p2 = tp.clone(); s.t = 0; s.life = clamp(d / (A.plasma ? 120 : 170), 0.05, 0.34) + 0.04; s.crit = crit; s.plasma = A.plasma;
  s.m.material.color.set(A.plasma ? (crit ? 0xf2d0ff : 0xb070ff) : crit ? 0xffd25a : 0xffe9b0); s.m.visible = true;
  const hitP = tp.clone(), hd = dir.clone();
  s.onEnd = () => { if (R) A.plasma ? plasmaHit(hitP, hd, crit, miss) : (miss ? missFx : hitFx)(hitP, hd, crit); };
}
/* пуля в землю: фонтанчик грунта, рикошет искрами, след */
function missFx(p, dir) {
  for (let i = 0; i < 4; i++) bnc(fxP('t', p, dir.x * 30 + (Math.random() - 0.5) * 40, -60 - Math.random() * 60, dir.z * 30 + (Math.random() - 0.5) * 40, 0.7, 6, 22, 0.5, 0, false, 300, 1.5), 0.15);
  if (Math.random() < 0.6) for (let i = 0; i < 3; i++) { const v = 120 + Math.random() * 120; bnc(fxP('y', p, dir.x * v + (Math.random() - 0.5) * 60, -70 - Math.random() * 60, dir.z * v + (Math.random() - 0.5) * 60, 0.22, 4, 1, 1, 0, true, 500, 0.5), 0.4); }
  addDecal('d', p.x, p.z, 10, 7, 0.45);
}
/* попадание: вспышка удара, брызги крови по направлению выстрела (падают и остаются на земле), на крите — сильнее */
function hitFx(p, dir, crit) {
  fxP('w', p, 0, 0, 0, 0.08, crit ? 38 : 26, 8, 0.85, 0, true);
  const n = crit ? 12 : 7;
  for (let i = 0; i < n; i++) { const v = 40 + Math.random() * (crit ? 170 : 110); bnc(fxP('r', p, dir.x * v + (Math.random() - 0.5) * 50, -20 - Math.random() * 70, dir.z * v + (Math.random() - 0.5) * 50, 0.45 + Math.random() * 0.3, 5 + Math.random() * 4, 3, 0.95, 0.3, false, 420, 0.6), 0); }
  fxP('r', p, dir.x * 20, -10, dir.z * 20, 0.45, 12, crit ? 36 : 24, 0.45, 0, false, 0, 1.4);
  if (Math.random() < (crit ? 0.8 : 0.35)) { const q = _w.copy(p).addScaledVector(dir, 0.6 + Math.random() * 0.8); addDecal('r', q.x, q.z, crit ? 30 : 18, crit ? 20 : 12, 0.6); }
  if (crit) { for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28, v = 80 + Math.random() * 120; fxP('y', p, Math.cos(a) * v, -40 - Math.random() * 60, Math.sin(a) * v, 0.3, 6, 1, 1, 0, true, 300, 1.2); } R.shake = Math.max(R.shake, 3); }
}
/* плазма: фиолетовый разряд и искры; при попадании — немного крови, при промахе — выжженное пятно */
function plasmaHit(p, dir, crit, miss) {
  fxP('w', p, 0, 0, 0, 0.1, crit ? 42 : 28, 10, 1, 0, true); fxP('v', p, 0, 0, 0, 0.3, crit ? 70 : 46, crit ? 110 : 80, 0.85, 0, true);
  for (let i = 0; i < (crit ? 14 : 9); i++) { const a = Math.random() * 6.283, v = 70 + Math.random() * (crit ? 200 : 130); bnc(fxP(i % 3 ? 'v' : 'p', p, Math.cos(a) * v + dir.x * 60, -40 - Math.random() * 90, Math.sin(a) * v + dir.z * 60, 0.35 + Math.random() * 0.25, 5, 1, 1, 0, true, 380, 0.8), 0.3); }
  if (miss) { addDecal('d', p.x, p.z, 14, 10, 0.6); fxP('s', p, 0, -20, 0, 0.8, 10, 30, 0.35, 0, false, -6, 1.2); }
  else { for (let i = 0; i < (crit ? 6 : 3); i++) { const v = 40 + Math.random() * 90; bnc(fxP('r', p, dir.x * v + (Math.random() - 0.5) * 40, -20 - Math.random() * 50, dir.z * v + (Math.random() - 0.5) * 40, 0.4, 5, 3, 0.9, 0.3, false, 420, 0.6), 0); } }
  flashLight(p, crit ? 60 : 36, 0.16, 0xa060ff); if (crit) R.shake = Math.max(R.shake, 3);
}
function muzzle(A, tp) {
  if (A.wpn) return A.wpn.localToWorld(new THREE.Vector3(0, 0.03, 0.66));   // дуло: 0.67 длины от рукояти вперёд
  if (A.flashes) {   // несколько стволов (Миу) — по очереди
    if (A.flash) A.flash.visible = false; A.flash = A.flashes[A.fi++ % A.flashes.length];
    A.model.updateMatrixWorld(true); const p = A.flash.getWorldPosition(new THREE.Vector3()); A.flash.visible = true; A.flashUntil = performance.now() + 70; return p;
  }
  const p = chest(A, new THREE.Vector3(), 0.56), d = tp.clone().sub(p).setY(0).normalize();
  return p.addScaledVector(d, (A.last ? A.last.dw : 90) * R.S * 0.32);
}
function muzzleFx(p, dir, wt, plasma) {
  if (plasma) {   // плазма: белое ядро, фиолетовая вспышка, кольцо искр, без гильз и дыма
    const big = wt === 'lmg' || wt === 'sniper' ? 1.3 : wt === 'pistol' ? 0.8 : 1;
    fxP('w', p, 0, 0, 0, 0.08, 30 * big, 10, 1, 0, true); fxP('v', p, 0, 0, 0, 0.16, 60 * big, 26, 0.9, 0, true); fxP('p', p, 0, 0, 0, 0.1, 36 * big, 60 * big, 0.6, 0, true);
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, v = 90 * big; fxP(i % 2 ? 'v' : 'p', p, -dir.z * Math.cos(a) * v + dir.x * 40, -Math.sin(a) * v, dir.x * Math.cos(a) * v + dir.z * 40, 0.16, 5, 1, 1, 0, true, 0, 2.5); }
    flashLight(p, 30, 0.1, 0xa060ff); return;
  }
  const S = R.S, big = wt === 'lmg' || wt === 'sniper' ? 1.35 : wt === 'pistol' || wt === 'smg' ? 0.75 : 1;
  fxP('w', p, 0, 0, 0, 0.07, 34 * big, 12, 0.95, 0, true); fxP('o', p, 0, 0, 0, 0.12, 52 * big, 20, 0.6, 0, true);
  for (let i = 1; i <= 3; i++) fxP(i === 1 ? 'y' : 'o', _v.copy(p).addScaledVector(dir, i * 9 * S * big), dir.x * 40, -dir.y * 40, dir.z * 40, 0.06 + i * 0.015, (30 - i * 7) * big, 8, 0.95, 0, true);
  // боковые языки пламени (дульный тормоз) у пулемёта и снайперки
  if (big > 1) for (const sd of [-1, 1]) fxP('o', p, -dir.z * sd * 90, -10, dir.x * sd * 90, 0.06, 16, 4, 0.9, 0, true);
  // гильза: вылетает вправо-вверх, падает, отскакивает от земли и катится
  bnc(fxP('y', p, -dir.z * 70 * (0.6 + Math.random()), -110 - Math.random() * 50, dir.x * 70 * (0.6 + Math.random()), 1.4, 3.5, 3, 1, 0.6, false, 520, 0.4), 0.45);
  for (let i = 0; i < 4; i++) { const v = 60 + Math.random() * 110; fxP('o', p, dir.x * v + (Math.random() - 0.5) * 40, -dir.y * v + (Math.random() - 0.5) * 40, dir.z * v + (Math.random() - 0.5) * 40, 0.14 + Math.random() * 0.1, 6, 1, 0.95, 0, true, 0, 2); }
  fxP('t', _v.copy(p).addScaledVector(dir, 14 * S), dir.x * 14, -16, dir.z * 14, 0.7, 10, 30, 0.32, 0, false, -8, 1.2);
  flashLight(p, 25, 0.08);
}
function launchRocket(p1, p2, crit, miss, plasma) {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 8), new THREE.MeshStandardMaterial({ color: 0x3a3d34, roughness: 0.6 }));
  body.rotation.x = Math.PI / 2; const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0xb8a24a, metalness: 0.5, roughness: 0.4 })); tip.rotation.x = Math.PI / 2; tip.position.z = 0.29;
  if (plasma) { body.material.color.set(0xe8e4dc); body.material.emissive = new THREE.Color(0x7a2cff); body.material.emissiveIntensity = 0.6; tip.material.color.set(0xc090ff); }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: plasma ? R.tex.v : R.tex.y, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); glow.scale.setScalar(0.6); glow.position.z = -0.3;
  g.add(body, tip, glow); g.position.copy(p1); R.scene.add(g);
  const dist = p1.distanceTo(p2);
  fxP('w', p1, 0, 0, 0, 0.1, 46, 18, 1, 0, true); fxP('o', p1, 0, 0, 0, 0.18, 52, 24, 0.8, 0, true); flashLight(p1, 40, 0.12);
  R.shake = Math.max(R.shake, 2);
  if (plasma) glow.scale.setScalar(1.1);
  R.rockets.push({ g, p1: p1.clone(), p2: p2.clone(), t: 0, life: clamp(dist / (760 * R.S), 0.2, 0.52), arc: Math.min(26 * R.S * 3, dist * 0.12), crit, miss, plasma });
}
/* ворота сломаны: створки исчезают, на их месте обломки; взрыв щепы и пыли, тряска камеры */
function gateBreak(U) {
  U.broke = true; const G = R.world && R.world.gate; if (!G) return;
  if (G.leaves) G.leaves.visible = false; if (G.broken) G.broken.visible = true;
  const p = new THREE.Vector3(G.x, G.y + 1.4, G.z); explode(p, 1.6, true, false);
  for (let i = 0; i < 14; i++) fxP(i % 2 ? 't' : 'd', _v.set(G.x + (Math.random() - 0.5) * 4, G.y + 0.4 + Math.random() * 2, G.z + (Math.random() - 0.5) * 1.5), (Math.random() - 0.5) * 160, -60 - Math.random() * 90, (Math.random() - 0.5) * 160, 0.9 + Math.random() * 0.6, 10, 34, 0.6, 0, false, 260, 1.2);
  R.shake = Math.max(R.shake || 0, 6);
}
function explode(p, k, crit, miss, plasma) {
  const S = R.S, Y = plasma ? 'p' : 'y', O = plasma ? 'v' : 'o', G = plasma ? 'p' : 'g';
  fxP('w', p, 0, 0, 0, 0.14, 120 * k, 40, 1, 0, true); fxP(Y, p, 0, 0, 0, 0.3, 90 * k, 150 * k, 0.95, 0, true); fxP(O, p, 0, -10, 0, 0.55, 80 * k, 190 * k, 0.9, 0, true);
  fxP('r', _v.copy(p).setY(p.y + 10 * S), 0, -22, 0, 0.8, 70 * k, 150 * k, 0.55, 0, false, -12, 1.2);
  for (let i = 0; i < 9; i++) { const a = Math.random() * 6.283, v = 30 + Math.random() * 70; fxP('s', _v.set(p.x + Math.cos(a) * 14 * S, p.y, p.z + Math.sin(a) * 14 * S), Math.cos(a) * v * 0.5, -30 - Math.random() * 40, Math.sin(a) * v * 0.5, 1.1 + Math.random() * 0.8, 30 * k, 90 * k, 0.55, 0, false, -14, 1.3); }
  for (let i = 0; i < 16; i++) { const a = Math.random() * 6.283, v = 90 + Math.random() * 230; fxP(i % 3 ? O : Y, p, Math.cos(a) * v, -60 - Math.random() * v * 0.7, Math.sin(a) * v, 0.4 + Math.random() * 0.45, 8, 1, 1, 0, true, 380, 1); }
  for (let i = 0; i < 7; i++) { const a = Math.random() * 6.283, v = 50 + Math.random() * 110; fxP('t', p, Math.cos(a) * v, -20, Math.sin(a) * v * 0.6, 0.7, 20, 40, 0.55, 0, false, 80, 2); }
  for (const [d, life, r1] of [[0, 0.5, 130 * k], [-0.06, 0.42, 84 * k]]) {
    const m = new THREE.Mesh(R.ringGeo, new THREE.MeshBasicMaterial({ color: plasma ? 0xc89aff : 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.position.set(p.x, 0.06, p.z); m.visible = false; R.scene.add(m); R.rings.push({ m, t: d, life, r0: 10 * S, r1: r1 * S });
  }
  // огненный шар поднимается и превращается в столб копоти; раскалённые осколки и куски грунта летят по баллистике
  for (let i = 0; i < 5; i++) fxP(G, _v.set(p.x + (Math.random() - 0.5) * 0.6 * k, p.y + 0.2, p.z + (Math.random() - 0.5) * 0.6 * k), (Math.random() - 0.5) * 30, -70 - Math.random() * 60, (Math.random() - 0.5) * 30, 0.5 + Math.random() * 0.3, 50 * k, 110 * k, 0.9, 0, true, -30, 2);
  for (let i = 0; i < 6; i++) fxP('k', _v.set(p.x + (Math.random() - 0.5) * 0.8 * k, p.y + 0.6 + i * 0.25, p.z + (Math.random() - 0.5) * 0.8 * k), (Math.random() - 0.5) * 20, -50 - i * 12, (Math.random() - 0.5) * 20, 2.2 + Math.random() * 1.2, 50 * k, 160 * k, 0.6, 0, false, -10, 0.8);
  for (let i = 0; i < Math.round(10 * k); i++) { const a = Math.random() * 6.283, v = 140 + Math.random() * 260; bnc(fxP(G, p, Math.cos(a) * v, -160 - Math.random() * 240, Math.sin(a) * v, 0.9 + Math.random() * 0.6, 5, 3, 1, 0.2, true, 620, 0.4), 0.3); }
  debris(p, Math.round(9 * k), k);
  flashLight(p, 160 * k, 0.35, plasma ? 0xa060ff : undefined);
  addDecal('d', p.x, p.z, 88 * k * 1.3, 60 * k, 0.55); addDecal('d', p.x, p.z, 50 * k, 40 * k, 0.75);
  R.shake = Math.max(R.shake, miss ? 4 : crit ? 9 : 7); R.flash = Math.max(R.flash, miss ? 0.12 : 0.28);
}
/* обломки взрыва: настоящие кусочки (грунт, камень, металл) с баллистикой, вращением, отскоком от рельефа; полежат и исчезнут */
const DEB_COL = [0x3a3028, 0x544a3e, 0x6a6258, 0x2a2622];
function debris(p, n, k) {
  if (!R.debGeo) { R.debGeo = new THREE.DodecahedronGeometry(0.07, 0); R.debMat = DEB_COL.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true })); }
  for (let i = 0; i < n; i++) {
    if (R.debris.length > 90) { const o = R.debris.shift(); R.scene.remove(o.m); }
    const m = new THREE.Mesh(R.debGeo, R.debMat[(Math.random() * R.debMat.length) | 0]); m.castShadow = !R.mob;
    const sc = 0.6 + Math.random() * 1.6 * k; m.scale.set(sc, sc * (0.5 + Math.random() * 0.6), sc);
    m.position.set(p.x, p.y + 0.1, p.z); R.scene.add(m);
    const a = Math.random() * 6.283, h = 2 + Math.random() * 5 * k;
    R.debris.push({ m, v: new THREE.Vector3(Math.cos(a) * h, 4 + Math.random() * 7 * k, Math.sin(a) * h), w: new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14), t: 0, rest: 0 });
  }
}
/* граната из расходников: летит по дуге от ближайшего бойца к цели, подпрыгивает, через миг — взрыв */
function grenade(fromId, toId, delay) {
  if (!R) return; const A = R.units[fromId], D = R.units[toId]; if (!D) return;
  const p2 = unitPos(D, new THREE.Vector3()), p1 = A ? chest(A, new THREE.Vector3(), 0.8) : p2.clone().add(new THREE.Vector3(-8, 3, 0));
  p2.x += (Math.random() - 0.5) * 1.2; p2.z += (Math.random() - 0.5) * 1.2;
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0x4a5a32, roughness: 0.6 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 8), new THREE.MeshStandardMaterial({ color: 0x8a8a80, metalness: 0.6, roughness: 0.4 })); cap.position.y = 0.1;
  g.add(body, cap); body.scale.y = 1.25; g.visible = false; g.castShadow = true; R.scene.add(g);
  if (A && A.model) { play(A, 'shoot', true); A.aim = p2.clone(); A.aimUntil = performance.now() + 700; }
  const life = clamp(p1.distanceTo(p2) / 22, 0.35, 0.7), fuse = 0.2;
  R.nades.push({ g, p1, p2, t: -(delay || 0), life, arc: 1.8 + p1.distanceTo(p2) * 0.1, fuse });
  return Math.round(((delay || 0) + life + fuse) * 1000);   // через сколько мс взрыв — по нему игра снимает здоровье
}
/* авиаудар: пара штурмовиков проходит над полем, бомбы с визгом падают на цели по очереди */
function airstrike(ids) {
  if (!R || !ids.length) return {};
  const tg = ids.filter(id => R.units[id]).map(id => ({ id, p: unitPos(R.units[id], new THREE.Vector3()) })), pts = tg.map(t => t.p);
  if (!pts.length) return {};
  const hits = {};   // id цели -> через сколько мс упадёт её бомба
  const c = pts.reduce((a, q) => a.add(q), new THREE.Vector3()).divideScalar(pts.length), dir = new THREE.Vector3(1, 0, -0.35).normalize();
  for (let j = 0; j < 2; j++) {
    const jet = makeJet(), off = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(j ? 3.5 : -3.5);
    const from = c.clone().addScaledVector(dir, -70).add(off).setY(c.y + 12 + j * 1.5), to = c.clone().addScaledVector(dir, 70).add(off).setY(c.y + 14 + j * 1.5);
    jet.position.copy(from); jet.lookAt(to); R.scene.add(jet);
    R.jets.push({ g: jet, from, to, t: -j * 0.15, life: 1.5 });
  }
  pts.forEach((q, i) => {   // бомба отрывается над целью
    const t0 = 0.3 + i * 0.12, start = q.clone().addScaledVector(dir, -6).setY(q.y + 12);
    const b = new THREE.Group(), body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 0.7, 8), new THREE.MeshStandardMaterial({ color: 0x3a3d34, roughness: 0.6 }));
    const fins = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.3), new THREE.MeshStandardMaterial({ color: 0x2a2c26 })); fins.position.y = 0.38;
    b.add(body, fins); b.visible = false; R.scene.add(b);
    R.bombs.push({ g: b, p1: start, p2: q.clone(), t: -t0, life: 0.55 }); hits[tg[i].id] = Math.round((t0 + 0.55) * 1000);
  });
  return hits;
}
function makeJet() {
  const g = new THREE.Group(), M = new THREE.MeshStandardMaterial({ color: 0x5a6258, roughness: 0.5, metalness: 0.4, flatShading: true }), D = new THREE.MeshStandardMaterial({ color: 0x2a2e2c, roughness: 0.4 });
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); };
  add(new THREE.CylinderGeometry(0.35, 0.22, 5.2, 10), M, 0, 0, 0, Math.PI / 2);          // фюзеляж (нос к +z)
  add(new THREE.ConeGeometry(0.35, 1.3, 10), M, 0, 0, 3.2, Math.PI / 2);
  add(new THREE.SphereGeometry(0.3, 8, 6).scale(0.8, 0.7, 1.8), new THREE.MeshStandardMaterial({ color: 0x9fd0e6, metalness: 0.6, roughness: 0.15 }), 0, 0.3, 1.4);   // фонарь кабины
  add(new THREE.BoxGeometry(5.6, 0.08, 1.6), M, 0, -0.05, -0.2);                          // крыло
  add(new THREE.BoxGeometry(2.2, 0.06, 0.8), M, 0, 0, -2.3);                              // стабилизатор
  add(new THREE.BoxGeometry(0.06, 1.1, 0.9), M, 0, 0.55, -2.3);                           // киль
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.09, 0.09, 0.8, 8), D, s * 1.6, -0.2, 0.1, Math.PI / 2);   // подвесы
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: R.tex.o, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })); fl.scale.setScalar(1.4); fl.position.z = -2.9; g.add(fl);
  return g;
}
function updateOrdnance(dt) {
  for (let i = R.nades.length - 1; i >= 0; i--) {
    const n = R.nades[i]; n.t += dt; if (n.t < 0) continue; n.g.visible = true;
    const k = Math.min(1, n.t / n.life), p = _v.copy(n.p1).lerp(n.p2, k); p.y = n.p1.y + (n.p2.y - n.p1.y) * k + Math.sin(k * Math.PI) * n.arc;
    if (k >= 1) { const b = Math.min(1, (n.t - n.life) / n.fuse); p.copy(n.p2); p.x += (n.p2.x - n.p1.x) * 0.04 * b; p.z += (n.p2.z - n.p1.z) * 0.04 * b; p.y = n.p2.y + 0.1 + Math.sin(b * Math.PI) * 0.35 * (1 - b); }   // отскок и откат
    n.g.position.copy(p); n.g.rotation.x += dt * 14; n.g.rotation.z += dt * 9;
    if (k < 1 && Math.random() < 0.5) fxP('s', p, 0, -4, 0, 0.4, 3, 9, 0.3, 0, false, 0, 1);
    if (n.t >= n.life + n.fuse) { R.scene.remove(n.g); n.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); R.nades.splice(i, 1); explode(n.p2.clone().setY(n.p2.y + 0.25), 0.85, false, false); }
  }
  for (let i = R.jets.length - 1; i >= 0; i--) {
    const j = R.jets[i]; j.t += dt; if (j.t < 0) continue;
    const k = j.t / j.life; j.g.position.copy(j.from).lerp(j.to, k); j.g.rotation.z = Math.sin(k * 3) * 0.15;
    if (Math.random() < 0.6) fxP('w', _v.copy(j.g.position).addScaledVector(_w.copy(j.to).sub(j.from).normalize(), -3), 0, 0, 0, 0.9, 6, 16, 0.25, 0, false, 0, 0);   // инверсионный след
    if (k >= 1) { R.scene.remove(j.g); j.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); R.jets.splice(i, 1); }
  }
  for (let i = R.bombs.length - 1; i >= 0; i--) {
    const b = R.bombs[i]; b.t += dt; if (b.t < 0) continue; b.g.visible = true;
    const k = Math.min(1, b.t / b.life), p = _v.copy(b.p1).lerp(b.p2, k); p.y = b.p1.y + (b.p2.y - b.p1.y) * k * k;   // разгон к земле
    b.g.position.copy(p); b.g.rotation.set(0, 0, 0); b.g.rotation.x = -0.3 - k * 1.1;
    if (k >= 1) { R.scene.remove(b.g); b.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); R.bombs.splice(i, 1); explode(b.p2.clone().setY(b.p2.y + 0.3), 1.35, false, false); R.shake = Math.max(R.shake, 12); R.flash = Math.max(R.flash, 0.4); }
  }
  for (let i = R.debris.length - 1; i >= 0; i--) {
    const d = R.debris[i], m = d.m; d.t += dt;
    if (d.rest > 0) { d.rest += dt; if (d.rest > 6) { m.scale.multiplyScalar(0.92); if (d.rest > 7) { R.scene.remove(m); R.debris.splice(i, 1); } } continue; }
    d.v.y -= 18 * dt; m.position.addScaledVector(d.v, dt); m.rotation.x += d.w.x * dt; m.rotation.y += d.w.y * dt; m.rotation.z += d.w.z * dt;
    const gy = (R.gh ? R.gh(m.position.x, m.position.z) : 0) + 0.04;
    if (m.position.y < gy) { m.position.y = gy; d.v.y = -d.v.y * 0.32; d.v.x *= 0.5; d.v.z *= 0.5; d.w.multiplyScalar(0.5); if (Math.abs(d.v.y) < 0.6) d.rest = 0.01; }
  }
}
function boom(id, small) { if (!R) return; const U = R.units[id]; if (!U) return; const p = unitPos(U, new THREE.Vector3()); p.y += 0.35; explode(p, small ? 0.55 : 1, false, false); }
function hit(id) { if (!R) return; const U = R.units[id]; if (!U) return; U.hitDur = U.M && U.M.ai ? 380 : 160; U.hitUntil = performance.now() + U.hitDur; U.hitDir = Math.random() < 0.5 ? -1 : 1; }
/* вздрагивание от попадания: корпус резко откидывается назад и чуть вбок, голова дёргается, фигура на шаг сдаёт назад,
   затем плавно возвращается — поверх текущей анимации (стойка, ходьба, стрельба), без разворота корпуса */
function flinch(U, k) {
  const a = k < 0.18 ? k / 0.18 : Math.pow(1 - (k - 0.18) / 0.82, 1.6);   // быстро туда, плавно обратно
  if (!U.bones) { U.bones = {}; U.model.traverse(n => { if (n.isBone) { if (/^Spine01$/i.test(n.name)) U.bones.sp1 = n; if (/^Spine02$/i.test(n.name)) U.bones.sp2 = n; if (/^(Head|neck)$/i.test(n.name)) U.bones.head = U.bones.head || n; } }); }
  const B = U.bones;
  if (B.sp1) { B.sp1.rotateX(-0.16 * a); B.sp1.rotateZ(0.06 * a * U.hitDir); }
  if (B.sp2) { B.sp2.rotateX(-0.2 * a); }
  if (B.head) { B.head.rotateX(-0.25 * a); B.head.rotateY(0.12 * a * U.hitDir); }
  const back = 0.05 * a * figH(U); U.model.position.x -= Math.sin(U.yaw) * back; U.model.position.z -= Math.cos(U.yaw) * back;
}
function blood(id) { if (!R) return; const U = R.units[id]; if (!U || U.gate) return; const p = unitPos(U, new THREE.Vector3()); addDecal('r', p.x, p.z, 78, 40, 0.75); }
function quake(shake, flash) { if (!R) return; R.shake = Math.max(R.shake, shake || 0); R.flash = Math.max(R.flash, flash || 0); }

function updateFx(dt, now) {
  const S = R.S;
  for (let i = R.parts.length - 1; i >= 0; i--) {
    const s = R.parts[i], u = s.userData; u.t += dt; if (u.t >= u.life) { s.visible = false; R.parts.splice(i, 1); continue; }
    u.vy += u.g * dt; const d = Math.max(0, 1 - u.drag * dt); u.vx *= d; u.vy *= d; u.vz *= d;
    s.position.x += u.vx * dt; s.position.y += u.vy * dt; s.position.z += u.vz * dt;
    // земля по рельефу: тяжёлые частицы (гильзы, осколки, искры) отскакивают и катятся, остальные просто не уходят под землю
    const gy = (R.gh ? R.gh(s.position.x, s.position.z) : 0) + 0.03;
    if (s.position.y < gy) { s.position.y = gy; if (u.g < 0 && u.vy < 0) { u.vy = -u.vy * (u.bounce == null ? 0.35 : u.bounce); u.vx *= 0.55; u.vz *= 0.55; if (Math.abs(u.vy) < 0.4) u.vy = 0; } else if (u.vy < 0) u.vy = 0; }
    const k = u.t / u.life; s.scale.setScalar(u.s0 + (u.s1 - u.s0) * k); s.material.opacity = Math.max(0, u.a0 + (u.a1 - u.a0) * k);
  }
  for (const s of R.streaks) {
    if (s.t >= s.life) { s.m.visible = false; if (s.onEnd) { const f = s.onEnd; s.onEnd = null; f(); } continue; }
    s.t += dt; const k = s.t / s.life, hk = Math.min(1, k * 1.25), tk = Math.max(0, k * 1.25 - 0.3);
    if (hk >= 1 && s.onEnd) { const f = s.onEnd; s.onEnd = null; f(); }   // пуля долетела
    const head = _v.copy(s.p1).lerp(s.p2, hk), tail = _w.copy(s.p1).lerp(s.p2, tk), len = head.distanceTo(tail);
    if (s.plasma) { fxP('v', head, 0, 0, 0, 0.14, s.crit ? 26 : 18, 6, 0.9, 0, true); fxP('w', head, 0, 0, 0, 0.05, s.crit ? 9 : 6, 3, 1, 0, true); }   // плазменный шар с тающим шлейфом
    s.m.position.copy(tail); s.m.lookAt(head); const th = (s.crit ? 3 : 1.8) * S * 1.4 * (s.plasma ? 1.5 : 1); s.m.scale.set(th, th, Math.max(0.01, len)); s.m.material.opacity = 1 - k;
  }
  for (let i = R.rockets.length - 1; i >= 0; i--) {
    const r = R.rockets[i]; r.t += dt; const k = Math.min(1, r.t / r.life), kk = Math.min(1, (r.t + 0.02) / r.life);
    const p = _v.copy(r.p1).lerp(r.p2, k); p.y += Math.sin(k * Math.PI) * r.arc; const n = _w.copy(r.p1).lerp(r.p2, kk); n.y += Math.sin(kk * Math.PI) * r.arc;
    r.g.position.copy(p); r.g.lookAt(n);
    if (r.plasma) { fxP('v', p, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.35, 16, 4, 0.8, 0, true); fxP('p', p, 0, 0, 0, 0.12, 22, 6, 0.9, 0, true); }   // плазменный шлейф
    else { fxP('s', p, (Math.random() - 0.5) * 14, -8 - Math.random() * 10, (Math.random() - 0.5) * 14, 0.6 + Math.random() * 0.3, 8, 26, 0.42, 0, false, -6, 1.6);
    fxP('o', p, 0, 0, 0, 0.1, 18, 4, 0.9, 0, true); }
    if (k >= 1) { R.scene.remove(r.g); r.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); R.rockets.splice(i, 1); explode(r.p2.clone().setY(Math.max(0.3, r.p2.y)), r.miss ? 0.7 : 1, r.crit, r.miss, r.plasma); }
  }
  for (let i = R.rings.length - 1; i >= 0; i--) {
    const g = R.rings[i]; g.t += dt; if (g.t >= g.life) { R.scene.remove(g.m); g.m.material.dispose(); R.rings.splice(i, 1); continue; } if (g.t < 0) continue;
    const k = g.t / g.life, e = 1 - Math.pow(1 - k, 2.2), r = g.r0 + (g.r1 - g.r0) * e; g.m.visible = true; g.m.scale.setScalar(r); g.m.material.opacity = (1 - k) * 0.75;
  }
  updateOrdnance(dt);
  for (const L of R.lights) { if (L.t >= L.life) { L.l.intensity = 0; continue; } L.t += dt; L.l.intensity = L.i0 * Math.max(0, 1 - L.t / L.life); }
  for (const f of R.fires) { const t = now / 90 + f.userData.flicker; f.scale.set(1 + Math.sin(t) * 0.12, 1.4 + Math.sin(t * 1.7) * 0.2, 1); f.material.opacity = 0.75 + Math.sin(t * 2.3) * 0.2; }
}

/* ---------- погода ---------- */
function makeWeather(w) {
  if (!w) return {}; if (w === 'fog') return {};   /* клубы тумана (большие полупрозрачные плашки) сверху ложились на землю мутными пятнами — дымку даёт туман сцены */
  const mob = R.mob, n = Math.round(({ rain: 900, snow: 700, dust: 160, wind: 120, fog: 24, ash: 300, ember: 220 }[w] || 0) * (R.GQ === 'low' ? 0.35 : mob ? 0.5 : R.GQ === 'med' ? 0.7 : 1));
  const box = { x: 46, y: 16, z: 34 }, pos = new Float32Array(n * (w === 'rain' ? 6 : 3)), vel = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * box.x, y = Math.random() * box.y, z = (Math.random() - 0.5) * box.z; vel[i] = 0.6 + Math.random() * 0.8; if (w === 'rain') pos.set([x, y, z, x + 0.06, y + 0.55, z], i * 6); else pos.set([x, y, z], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  let obj;
  if (w === 'rain') obj = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xc8d8ea, transparent: true, opacity: 0.45, fog: false }));
  else {
    const t = { snow: R.tex ? R.tex.w : softTex(255, 255, 255), ember: softTex(255, 160, 50), ash: softTex(96, 90, 84), dust: softTex(210, 190, 140), wind: softTex(210, 190, 140), fog: softTex(255, 255, 255) }[w];
    obj = new THREE.Points(g, new THREE.PointsMaterial({ map: t, size: { snow: 0.16, ember: 0.14, ash: 0.12, dust: 0.9, wind: 0.7, fog: 22 }[w], transparent: true, depthWrite: false, opacity: { snow: 0.9, ember: 0.9, ash: 0.7, dust: 0.35, wind: 0.25, fog: 0.08 }[w], blending: w === 'ember' ? THREE.AdditiveBlending : THREE.NormalBlending, fog: w !== 'ember' }));
  }
  obj.frustumCulled = false;
  return { w, obj, n, vel, box };
}
function updateWeather(dt, now) {
  const X = R.wx; if (!X || !X.obj) return;
  const p = X.obj.geometry.attributes.position, a = p.array, n = X.n, bx = X.box, cx = R.camX, cz = R.camZ;
  X.obj.position.set(cx, 0, cz);
  for (let i = 0; i < n; i++) {
    const v = X.vel[i];
    if (X.w === 'rain') { const j = i * 6; let dy = 22 * v * dt; a[j + 1] -= dy; a[j + 4] -= dy; a[j] -= 3 * v * dt; a[j + 3] -= 3 * v * dt; if (a[j + 1] < 0) { const x = (Math.random() - 0.5) * bx.x, z = (Math.random() - 0.5) * bx.z; a.set([x, bx.y, z, x + 0.06, bx.y + 0.55, z], j); } continue; }
    const j = i * 3;
    if (X.w === 'snow') { a[j + 1] -= 1.3 * v * dt; a[j] += Math.sin(now / 900 + i) * 0.4 * dt - 0.25 * dt; }
    else if (X.w === 'ash') { a[j + 1] -= 0.6 * v * dt; a[j] += Math.sin(now / 700 + i) * 0.5 * dt; }
    else if (X.w === 'ember') { a[j + 1] += 1.8 * v * dt; a[j] += Math.sin(now / 600 + i) * 0.6 * dt; }
    else if (X.w === 'fog') { a[j] += 0.45 * v * dt; a[j + 1] = 1.5 + (i % 3); }
    else { a[j] += 5 * v * dt; a[j + 1] = Math.max(0.1, a[j + 1] + Math.sin(now / 700 + i) * 0.4 * dt); if (a[j + 1] > 3) a[j + 1] = Math.random() * 2; }
    if (a[j + 1] < 0) { a[j + 1] = bx.y; a[j] = (Math.random() - 0.5) * bx.x; }
    if (a[j + 1] > bx.y) { a[j + 1] = 0; a[j] = (Math.random() - 0.5) * bx.x; }
    if (a[j] > bx.x / 2) a[j] -= bx.x; if (a[j] < -bx.x / 2) a[j] += bx.x;
  }
  p.needsUpdate = true;
}

/* ---------- кадр ---------- */
function loop(ts) {
  if (!R || R.dead) return;
  R.raf = requestAnimationFrame(loop);
  if (!R.ctx.battle()) { stop(); return; }
  if (R.fpsCap && R.last && ts - R.last < R.fpsCap - 2) return;   // «Низкое» / слабое устройство — 30 кадров/с
  const el = R.last ? ts - R.last : 16; R.last = ts;
  const dt = Math.min(0.05, el / 1000), now = performance.now();
  // если тормозит — снижаем чёткость
  // если стабильно тормозит (<22 кадров/с) — сначала упрощаем тени, потом чуть снижаем чёткость, но не ниже 1.
  // Первые 3 с не считаем: там загрузка текстур и шейдеров даёт ложные провалы.
  if (R.GQ === 'auto' && now - R.t0 > 3000) {   // автоснижение — только в режиме «Авто»
    R.ft.push(el);
    if (R.ft.length > 120) {
      const avg = R.ft.reduce((a, b) => a + b, 0) / R.ft.length; R.ft.length = 0;
      if (avg > (R.mob ? 36 : 45) && R.q < 5) {   // меньше ~28 кадров/с (на ПК — 22): шаг вниз
        R.q++;
        if (R.q === 1) { R.renderer.shadowMap.type = THREE.PCFShadowMap; R.sun.shadow.mapSize.set(R.mob ? 512 : 1024, R.mob ? 512 : 1024); if (R.sun.shadow.map) { R.sun.shadow.map.dispose(); R.sun.shadow.map = null; } }
        else if (R.q === 2) { R.renderer.setPixelRatio(Math.max(1, R.dpr0 * 0.8)); layout(); if (R.post) { R.post.dispose(); R.post = null; } }   // без пост-обработки
        else if (R.q === 3) { R.renderer.shadowMap.enabled = false; R.sun.castShadow = false; R.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }   // без теней
        else if (R.q === 4) { R.renderer.setPixelRatio(R.mob ? 0.8 : 1); layout(); R.fpsCap = 33; }   // ещё ниже чёткость, 30 кадров/с
        else { R.renderer.setPixelRatio(0.65); layout(); R.cap = Math.min(R.cap, 110); }
      }
    }
  }
  if (R.st.clientWidth !== R.W || R.st.clientHeight !== R.H) layout();
  { const gm = R.goM && R.ctx.goMark && R.ctx.goMark(); if (R.goM) { R.goM.visible = !!gm; if (gm) { const g0 = R.gh ? R.gh(gm.x, gm.z) : 0; R.goM.position.set(gm.x, g0, gm.z); if (R.gh && (R.goM.userData.x !== gm.x || R.goM.userData.z !== gm.z)) { R.goM.scale.setScalar(1); drape(R.goM, gm.x, gm.z, g0); R.goM.userData.x = gm.x; R.goM.userData.z = gm.z; } R.goM.material.opacity = 0.65 + 0.3 * Math.sin(now / 180);   /* мигает яркостью: размер не меняем — метка лежит по рельефу */ } } }   /* метка приказа «сюда» */
  if (R.capM) { const bt = R.ctx.battle(), c = bt && bt.b && bt.b.cap;   /* «Три высоты»: синие — ваши, красные — соперника, мигают — идёт захват */
    if (c) R.capM.forEach((m, i) => { const p = c.pts[i]; if (!p) return; m.material.color.setHex(p.own === 'A' ? 0x4aa3ff : p.own === 'E' ? 0xff5a4a : 0x7d8794); m.material.opacity = p.by ? 0.45 + 0.4 * Math.abs(Math.sin(now / 220)) : 0.8; }); }
  const P = R.prof, t1 = performance.now();
  placeCamera(dt);
  updateUnits(now, dt);
  const t2 = performance.now();
  updateFx(dt, now);
  updateWeather(dt, now);
  const t3 = performance.now();
  R.renderer.toneMappingExposure = R.exp0 + R.flash * 1.6; R.flash *= Math.pow(0.004, dt);
  if (R.world && R.world.tall.length) {   // высокие объекты, закрывающие бойцов, — полупрозрачные
    const b = R.ctx.battle(), pts = []; for (const U of Object.values(R.units)) if (U.f.alive && (U.f.side === 'A' || U.f.active)) pts.push(U.root.position.clone().setY(U.root.position.y + 1.2));
    fadeOccluders(R.world, R.camera, pts); void b;
  }
  if (R.world && R.world.update) R.world.update(dt);   // течение реки
  const t4 = performance.now();
  if (R.post) R.post.render(R.scene, R.camera, R.renderer.toneMappingExposure); else R.renderer.render(R.scene, R.camera);
  const t5 = performance.now();
  updateLabels();
  // замер нагрузки (G3.stats()): время процессора по частям кадра, мс — копится, сбрасывается при чтении
  P.n++; P.units += t2 - t1; P.fx += t3 - t2; P.occ += t4 - t3; P.draw += t5 - t4; P.labels += performance.now() - t5;
}
