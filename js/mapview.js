/* RZ: New Era — 3D-вид карты из js/mapgen.js: рельеф, дорога, крупные сооружения, ориентиры, погода.
   Каждый объект — ОДНА сетка с цветами вершин (общий материал) → мало вызовов отрисовки.
   Высокие объекты, закрывающие бойцов от камеры, становятся полупрозрачными. */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const C = c => new THREE.Color(c);
const rng = n => { let r = n | 0; return () => { r = (r + 0x6D2B79F5) | 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
/* плавный 3D-шум (value noise) — для формы скал: одинаковая точка всегда смещается одинаково, поэтому поверхность цельная */
const h3 = (x, y, z, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi, u = smooth(xf), v = smooth(yf), w = smooth(zf);
  const L = (a, b, t) => a + (b - a) * t, c = (i, j, k) => h3(xi + i, yi + j, zi + k, s);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
const fbm3 = (x, y, z, s) => noise3(x, y, z, s) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1, s + 7) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3, s + 13) * 0.15;

/* ---------- материал детали по её цвету (слой фото-текстуры, js/gfx3d.js MATS: номер слоя + 1, 0 — без текстуры) ---------- */
const MT = { rock: 1, concrete: 2, metal: 3, rust: 4, wood: 5, canvas: 6, bark: 7, foliage: 8, plaster: 9, brick: 10, rubber: 11, snow: 12, lit: 20 };
// тёплые «светящиеся» цвета (окна, лампы, жар) — получают материал lit: вечером и ночью горят
const LIT_HEX = { '#e8b060': 1, '#ffc870': 1, '#e8b868': 1, '#ffd27a': 1, '#fff0b8': 1, '#ffe8b0': 1, '#ffd890': 1, '#e0a050': 1, '#fff2c8': 1, '#ff9a40': 1, '#ff8a3a': 1, '#f0c870': 1, '#ffc871': 1, '#ff6a1a': 1, '#ffb040': 1, '#ff4a3a': 1, '#ffd84a': 1, '#5aff7a': 1, '#6ab8ff': 1, '#ff6ad8': 1 };   // + расплав металла
const MT_HEX = {};
for (const [m, list] of Object.entries({
  concrete: '#9a978e #8a867e #6a665e #7d7d72 #a8a296 #9a988f #b8b6ae #c4c0b6 #a8a69e #6a6460 #5a5650 #55575c #7a7a7e #6a6e74 #7a766e #b9b3a6 #d8d2c4 #b0a890 #9a968e #6a6458 #7a786f #3a3c40 #d8d4c8 #a39a8a #8a8070 #5a5048 #8a8478',
  plaster: '#a8a294 #9a8f80 #8d9196 #b0a48c #c8c0b0 #7f8a92 #7a7f84 #6a7078 #e8e4da #c99a62 #b88a52 #a07a4a',
  metal: '#2b2b2b #2a2c30 #5a5a5a #6a6a6a #4a4a4a #5b5550 #d6a82a #4b4f55 #2a3036 #1f2428 #3a3f44 #5a5f66 #7a8088 #8a9098 #6a7058 #5a6048 #d8dce0 #2a3238 #6f7a80 #8c2f24 #4f5d36 #5b6066 #2f4f6f #7a5a2a #9a6a1e #6a3a2a #4a5560 #5d6a3a #7a6a4a #6a2a22 #3a4a5a #5a5a4a #7a6a3a #3d5a3a #8a3a2a #6a6a5a #4f5734 #9c1f1f #5a4a3a',
  rust: '#6b4a32 #8a5a4a #8a7a6a #9a4a2a #8a6a3a',
  wood: '#7a5a36 #8a6a3e #5a4026 #6a5236 #5a4630 #4a3a2a #7a5236 #6a5a4a',
  bark: '#4a3524',
  canvas: '#b59d6c #a8916a #8a7d5c',
  rubber: '#1c1c1c #1a1a1a #222 #222222 #1d1d1d',
  brick: '#7a3a2a #5a3a2a',
  snow: '#eef3f7 #f4f8fb #dfe7ee #e8eef2'
})) for (const h of list.split(' ')) MT_HEX[h] = MT[m];
const _hsl = {};
function matOf(color) {
  if (typeof color === 'string' && MT_HEX[color.toLowerCase()]) return MT_HEX[color.toLowerCase()];
  C(color).getHSL(_hsl, THREE.SRGBColorSpace);
  if (_hsl.l > 0.86 && _hsl.s < 0.3) return MT.snow;
  if (_hsl.l < 0.12) return MT.rubber;
  if (_hsl.s < 0.13) return _hsl.l > 0.4 ? MT.concrete : MT.metal;
  return MT.metal;   // крашеные детали
}

/* ---------- реалистичные модели окружения: Poly Haven (CC0), облегчены tools/polyhaven/prep_env.py → assets/models/env ----------
   Ставятся ВМЕСТО самодельных укрытий (бочки, ящики, покрышки, бетонные блоки, машины, брёвна, камни) и скал — только вид:
   размеры и столкновения задают правила (mapgen), модели вписываются в тот же габарит. Одинаковые — одним InstancedMesh. */
export const ENV_IDS = ['Barrel_01', 'barrel_03', 'old_military_crate', 'wooden_crate_02', 'old_tyre', 'concrete_road_barrier_02', 'covered_car', 'dead_tree_trunk_02', 'namaqualand_boulder_05', 'namaqualand_boulder_02', 'namaqualand_cliff_01',
  'Barrel_02', 'street_lamp_01', 'portable_generator', 'propane_tank', 'utility_box_01', 'metal_jerrycan', 'large_iron_gate', 'quiver_tree_01', 'namaqualand_cliff_02', 'security_light',
  'fence_panel', 'fence_post', 'wood_barrel', 'moss_rock_a', 'moss_rock_b',
  'veg_bush', 'veg_reeds', 'veg_maple', 'veg_maple_lo', 'veg_shrub2', 'veg_shrub2_lo', 'veg_oak', 'veg_oak_lo', 'veg_fir', 'veg_fir_lo', 'veg_dry', 'veg_dry_lo'];   // 2026-12-18: осенний клён и куст (Meshy, сразу лёгкие: 4,3k/1,5k и 2,5k треугольников — без упрощения, не «треугольники»)   // деревья Meshy (veg_pine/birch/deadtree + _lo) отключены 2026-12-02: после упрощения кроны «в треугольниках»   // _lo — дальние/телефон   // растительность: Meshy по картинкам ChatGPT (2026-12-02)
/* регионы mapgen: 1 пригород/деревни, 2 промзона/порт, 3 пустыня, 4 лес/джунгли, 6 горы/дамба, 7 снег, 8 мегаполис, 9 «Омега», 10 укреплённая база, 12 столица */
/* 2026-12-18: ручная карта выбирает дерево и куст — look.tree ('maple'|'oak'|'fir'|'dry') и look.shrub ('shrub2'|'shrubg'); look.maple — прежний ключ (клён) */
const vegTree = (look, E) => { const k = look.tree ? 'veg_' + look.tree : look.maple ? 'veg_maple' : null; return k && E && E[k] ? k : null; };
const vegShrub = (look, E) => { const k = 'veg_' + (look.shrub || 'shrub2'); return E && E[k] ? k : null; };
const ENV_FENCE = { 2: 1, 9: 1, 10: 1, 12: 1 }, ENV_FENCE_LM = { checkpoint: 1, fort: 1, citadel: 1, fortress: 1, bunker: 1, tankfarm: 1, reactor: 1, radar: 1, hangar: 1, crane: 1 };
const ENV_LAMPS = { 1: 1, 2: 1, 8: 1, 9: 1, 12: 1 };
const ENV_CLUTTER = {   // мелочи у стен зданий по месту действия
  1: ['wood_barrel', 'metal_jerrycan', 'Barrel_02'], 2: ['utility_box_01', 'propane_tank', 'Barrel_01', 'metal_jerrycan'], 3: ['wood_barrel', 'metal_jerrycan', 'propane_tank'],
  4: ['wood_barrel', 'metal_jerrycan'], 5: ['Barrel_02', 'metal_jerrycan', 'old_tyre'], 6: ['utility_box_01', 'portable_generator', 'Barrel_01'], 7: ['portable_generator', 'metal_jerrycan'],
  8: ['utility_box_01', 'Barrel_02', 'metal_jerrycan'], 9: ['propane_tank', 'utility_box_01', 'Barrel_01', 'portable_generator'], 10: ['portable_generator', 'metal_jerrycan', 'Barrel_01', 'propane_tank'],
  11: ['Barrel_02', 'metal_jerrycan'], 12: ['utility_box_01', 'Barrel_02', 'portable_generator'] };
const ENV_CLUTTER_MIL = ['old_military_crate', 'metal_jerrycan', 'portable_generator', 'Barrel_01', 'wooden_crate_02'];
const ENV_BUILD = { storeshed: 1, hayshed: 1, mill: 1, tent: 1, cabin: 1, hq: 1, shed: 1, camo: 1, booth: 1, warehouse: 1, bunker: 1, hangar: 1, building: 1, gov: 1, house: 1, garage: 1, tower: 1, substation: 1, hut: 1, ruin: 1, landmark: 1 };
const _em = new THREE.Matrix4(), _eq = new THREE.Quaternion(), _ev = new THREE.Vector3(), _es = new THREE.Vector3(), _eY = new THREE.Vector3(0, 1, 0), _eX = new THREE.Vector3(1, 0, 0);
function envPrep(env) {   // gltf.scene → части (геометрия, материал, своя матрица) и габарит
  if (env._p) return env._p;
  const p = {};
  for (const [k, sc] of Object.entries(env)) {
    if (!sc || !sc.traverse) continue; sc.updateMatrixWorld(true); const parts = [];
    // сканы скал и камней (Poly Haven) не замкнуты — с одной стороны «дыра»: рисуем обе стороны (2026-11-27, жалоба игрока)
    const open = /namaqualand|rock|veg_/i.test(k);   // листва Meshy — тонкие листья: тоже обе стороны
    sc.traverse(n => { if (n.isMesh) { if (open) for (const m of [].concat(n.material || [])) { m.side = THREE.DoubleSide; m.shadowSide = THREE.FrontSide; } parts.push({ g: n.geometry, m: n.material, mw: n.matrixWorld.clone() }); } });
    p[k] = { parts, size: new THREE.Box3().setFromObject(sc).getSize(new THREE.Vector3()) };
  }
  return (env._p = p);
}
const ENV_CELL = 32;   // участок карты (м): повторяющиеся модели собираются по участкам — то, что за кадром, не рисуется
class EnvBatch {
  constructor(E) { this.E = E; this.L = {}; this.decor = false; this.noShadow = new Set(); }
  has(k) { return !!this.E[k]; }
  /* base — матрица объекта на карте; далее локальный сдвиг, поворот вокруг Y, (лёжа — поворот вокруг X) и масштаб */
  add(k, base, lx, ly, lz, ry, s, rx) {
    const m = new THREE.Matrix4().compose(_ev.set(lx, ly, lz), _eq.setFromAxisAngle(_eY, ry || 0), _es.set(1, 1, 1));
    if (rx) m.multiply(new THREE.Matrix4().makeRotationAxis(_eX, rx));
    m.multiply(new THREE.Matrix4().makeScale(s.x ?? s, s.y ?? s, s.z ?? s));
    const key = this.decor ? k + '#d' : k;   // декор (заборы, мелочи у стен) — без теней: второй проход отрисовки ради почти незаметного
    if (this.decor) this.noShadow.add(key);
    (this.L[key] = this.L[key] || []).push(base.clone().multiply(m));
  }
  flush(scene) {
    for (const [key, all] of Object.entries(this.L)) {
      const k = key.replace(/#d$/, ''), cells = new Map();
      for (const M of all) { const c = Math.floor(M.elements[12] / ENV_CELL) + ':' + Math.floor(M.elements[14] / ENV_CELL); (cells.get(c) || cells.set(c, []).get(c)).push(M); }
      for (const list of cells.values()) for (const p of this.E[k].parts) {
        const im = new THREE.InstancedMesh(p.g, p.m, list.length); im.name = 'env:' + k;
        list.forEach((M, i) => im.setMatrixAt(i, _em.multiplyMatrices(M, p.mw)));
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();   // границы участка — для отсечения за кадром
        im.castShadow = !this.noShadow.has(key); im.receiveShadow = true; scene.add(im);
      }
    }
  }
}
/* низкое укрытие → модели в том же габарите. true — поставлено (самодельное не строить) */
function envCover(B, o, y, ang, R, reg) {
  const base = new THREE.Matrix4().compose(_ev.set(o.x, y, o.z), _eq.setFromAxisAngle(_eY, ang), _es.set(1, 1, 1)), w = o.w || 0, d = o.d || 0, r = o.r || 0, jr = () => (R() - 0.5) * 0.5;
  switch (o.t) {
    case 'barrels': { if (!B.has('Barrel_01') && !B.has('barrel_03')) return false;
      const BK = (reg === 1 || reg === 3 || reg === 4 ? ['wood_barrel', 'Barrel_02'] : ['Barrel_01', 'barrel_03', 'Barrel_02']).filter(k => B.has(k));   // в деревне и пустыне — деревянные бочки
      for (let i = 0; i < 4; i++) { const k = BK[(i + ((R() * 3) | 0)) % BK.length] || 'Barrel_01'; if (i === 3 && R() < 0.4) continue; B.add(k, base, ((i % 2) - 0.5) * r * 0.72, 0, ((i >> 1) - 0.5) * r * 0.72, R() * 6.28, 1.05); } return true; }
    case 'crates': { if (!B.has('wooden_crate_02')) return false;   // штабель деревянных ящиков: два внизу вдоль укрытия, один сверху (1.17 × 0.46 × 0.53 м, ×1.6)
      const s = 1.6, hh = 0.464 * s;
      for (const sx of [-1, 1]) B.add('wooden_crate_02', base, sx * w * 0.24, 0, jr() * 0.1, Math.PI / 2 + jr() * 0.15, s);
      if (R() < 0.8) B.add('wooden_crate_02', base, (R() - 0.5) * w * 0.3, hh, jr() * 0.1, Math.PI / 2 + jr() * 0.5, s);
      if (B.has('old_military_crate') && R() < 0.35) B.add('old_military_crate', base, 0, 0, d * 0.75, jr() * 0.4, 0.8);   // рядом — раскрытый военный ящик
      return true; }
    case 'tires': { if (!B.has('old_tyre')) return false;
      const n = 3 + ((R() * 2) | 0); for (let i = 0; i < n; i++) B.add('old_tyre', base, jr() * 0.15, 0.083 * 1.25 + i * 0.166 * 1.25, -0.302 * 1.25, R() * 6.28, 1.25, Math.PI / 2);
      return true; }
    case 'block': { if (!B.has('concrete_road_barrier_02')) return false;
      const s = Math.min(0.85, w / 3.2); for (const sx of [-1, 1]) B.add('concrete_road_barrier_02', base, sx * 0.8 * s * 1.0, 0, 0, jr() * 0.15, s); return true; }
    case 'car': case 'carwreck': { if (!B.has('covered_car') || o.h) return false;
      B.add('covered_car', base, 0, 0, 0, Math.PI / 2, w / 4.37); return true; }
    case 'logs': { if (!B.has('dead_tree_trunk_02')) return false;
      B.add('dead_tree_trunk_02', base, 0, 0, 0, jr() * 0.2, w / 4.05); if (R() < 0.6) B.add('dead_tree_trunk_02', base, 0, 0, d * 0.35, Math.PI + jr() * 0.3, w / 4.05 * 0.8); return true; }
    case 'rocks': { if ((reg === 4 || reg === 6) && B.has('moss_rock_b')) { B.add(R() < 0.5 ? 'moss_rock_b' : 'moss_rock_a', base, 0, -0.15, 0, R() * 6.28, r * 0.62); return true; }   // лес и горы — мшистые камни
      const k = R() < 0.5 && B.has('namaqualand_boulder_02') ? 'namaqualand_boulder_02' : 'namaqualand_boulder_05'; if (!B.has(k)) return false;
      B.add(k, base, 0, -0.08, 0, R() * 6.28, k === 'namaqualand_boulder_02' ? r * 0.85 : r * 1.45); return true; }
  }
  return false;
}
/* декор по сюжету места (только вид, вне правил): заборы по краю карты, фонари у дорог, мелочи у стен, ворота базы, окраины */
function envDecor(B, M, H, R, lite) {   // lite — графика «Низкое»: без забора по краю карты, мелочей вдвое меньше
  B.decor = true;
  const reg = M.region, lmk = M.landmark && M.landmark.k, Bd = M.bounds, routes = M.routes || [M.path];
  const at = (x, z, ry, s) => new THREE.Matrix4().compose(_ev.set(x, H(x, z) - 0.03, z), _eq.setFromAxisAngle(_eY, ry || 0), _es.set(s || 1, s || 1, s || 1));
  const nearRoute = (x, z, d) => routes.some(rt => { for (let i = 0; i < rt.length; i += 2) if (Math.hypot(rt[i].x - x, rt[i].z - z) < d) return true; return false; });
  const nearObs = (x, z, d) => M.obs.some(o => o.h >= 0 && (o.w != null ? Math.hypot(o.x - x, o.z - z) < Math.hypot(o.w, o.d) / 2 + d : Math.hypot(o.x - x, o.z - z) < o.r + d));
  const wet = (x, z) => M.river && M.river.line.some(p => Math.hypot(p.x - x, p.z - z) < M.river.w / 2 + 1.5);
  // 1) забор из сетки-рабицы по длинным краям карты: военные базы, заводы, порты, «Омега», столица, блокпосты
  if (!lite && !M.noFence && B.has('fence_panel') && (ENV_FENCE[reg] || ENV_FENCE_LM[lmk])) {
    for (const zEdge of [Bd.z0 - 1.2, Bd.z1 + 1.2]) for (let x = Bd.x0 + 2; x < Bd.x1 - 1; x += 1.95) {
      if (wet(x, zEdge) || nearRoute(x, zEdge, 3)) continue;
      B.add('fence_panel', at(x + 0.97, zEdge, 0), 0, 0, 0, 0, 1);
      if (B.has('fence_post')) B.add('fence_post', at(x, zEdge, 0), 0, 0, 0, 0, 1);
    }
  }
  // 2) уличные фонари вдоль главной дороги (деревни, промзона, город): через ~16 м, по очереди с двух сторон
  if (B.has('street_lamp_01') && ENV_LAMPS[reg] && !M.sb && !M.softRoads) {   // у грунтовок (ручные сельские карты) уличных фонарей нет   // на поле «Битвы сильнейших» фонарей нет
    const P = M.path; let side = 1;
    for (let i = 12; i < P.length - 8; i += 16) {
      const a = P[i - 2], c = P[i + 2], dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l; side = -side;
      const x = P[i].x + nx * 4.2 * side, z = P[i].z + nz * 4.2 * side;
      if (nearObs(x, z, 0.8) || wet(x, z) || nearRoute(x, z, 3.4)) continue;
      B.add('street_lamp_01', at(x, z, Math.atan2(nx * side, nz * side)), 0, 0, 0, 0, 1); LCTX.list.push({ kind: 'street', x: x - nx * side * 1.2, z: z - nz * side * 1.2 });
    }
  }
  // 3) мелочи у стен зданий и ориентира — свои для каждого места действия
  const CL = ((M.dirt ? ENV_CLUTTER_MIL : ENV_CLUTTER[reg]) || []).filter(k => B.has(k)); let nCl = 0;
  if (CL.length) for (const o of M.obs) {
    if (nCl > (lite ? 20 : 46) || o.h !== 1 || o.w == null || !ENV_BUILD[o.t]) continue;
    const n = 1 + ((R() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const side = (R() * 4) | 0, u = (R() - 0.5) * 0.8, lx = side < 2 ? u * o.w : (side === 2 ? -1 : 1) * (o.w / 2 + 0.55), lz = side < 2 ? (side ? -1 : 1) * (o.d / 2 + 0.55) : u * o.d;
      const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), x = o.x + lx * c - lz * s, z = o.z + lx * s + lz * c;
      if (nearRoute(x, z, 2.2) || wet(x, z)) continue;
      const key = CL[(R() * CL.length) | 0];
      B.add(key, at(x, z, R() * 6.28), 0, 0, 0, 0, key === 'portable_generator' ? 1.15 : 1); nCl++;
      if (key === 'metal_jerrycan' && R() < 0.6) B.add('metal_jerrycan', at(x + 0.4, z + 0.15, R() * 6.28), 0, 0, 0, 0, 1);
    }
  }
  B.decor = false;   // дальше — крупное (ворота, деревья и камни по краю): с тенями
  // 4) ворота базы на финише — распахнутые чугунные створки у столбов
  const gate = (M.deco || []).find(d => d.k === 'gate');
  if (gate && B.has('large_iron_gate')) for (const s of [-1, 1]) {
    const ca = Math.cos(gate.a || 0), sa = Math.sin(gate.a || 0), lz = s * 3.2, x = gate.x - lz * sa, z = gate.z + lz * ca;
    B.add('large_iron_gate', at(x, z, -(gate.a || 0) + s * 0.9), 0, 0, 0, 0, 1);
  }
  // 5) окраины: колчанные деревья в пустыне, мшистые камни в лесу и в горах
  const edgeK = reg === 3 || reg === 5 ? ['quiver_tree_01'] : reg === 4 || reg === 6 ? ['moss_rock_a', 'moss_rock_b'] : [];
  const EK = edgeK.filter(k => B.has(k));
  if (EK.length) for (let i = 0; i < (lite ? 12 : 26); i++) {
    const side = (R() * 4) | 0, t = R(), x = side < 2 ? Bd.x0 + t * (Bd.x1 - Bd.x0) : side === 2 ? Bd.x0 - 2 - R() * 10 : Bd.x1 + 2 + R() * 10, z = side === 0 ? Bd.z0 - 2 - R() * 10 : side === 1 ? Bd.z1 + 2 + R() * 10 : Bd.z0 + t * (Bd.z1 - Bd.z0);
    if (wet(x, z) || nearRoute(x, z, 3)) continue;
    const k = EK[(R() * EK.length) | 0]; B.add(k, at(x, z, R() * 6.28), 0, -0.1, 0, 0, k === 'quiver_tree_01' ? 1.6 + R() * 1.2 : 0.9 + R() * 0.8);
  }
}
/* скальный массив (высокий, закрывает обзор) → фотоскала; отдельной сеткой, чтобы её можно было делать полупрозрачной */
const SNOWM = new Map();   // материал скана со снегом на верхних гранях (кэш по исходному материалу)
function snowify(m) { let s = SNOWM.get(m); if (s) return s; s = m.clone(); s.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 wn =inverseTransformDirection(normal, viewMatrix); float sn = smoothstep(0.3, 0.62, wn.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.94), sn); }'); }; s.customProgramCacheKey = () => 'snowify'; SNOWM.set(m, s); return s; }
function envCliff(E, o, y, R, snow) {
  /* 2026-11-27: сканы утёсов (namaqualand_cliff_*) — открытые «листы», в бою выглядели дырявыми. Скальный массив — груда цельных валунов */
  const A = E.namaqualand_boulder_02, Bq = E.namaqualand_boulder_05; if (!A || !A.parts.length) return null;
  const g = new THREE.Group(), r = o.r || 3;
  const put = (M, x, z, w, ry, tilt) => { const s = w / Math.max(0.3, M.size.x), h = new THREE.Group();
    for (const p of M.parts) { const m = new THREE.Mesh(p.g, snow ? snowify(p.m) : p.m); m.applyMatrix4(p.mw); m.castShadow = true; m.receiveShadow = true; h.add(m); }
    h.position.set(x, -0.15 * s, z); h.rotation.set(tilt, ry, tilt * 0.6); h.scale.setScalar(s); g.add(h); };
  put(A, 0, 0, 2 * r * 1.05, R() * 6.28, 0);   // главный валун — на весь размер скалы
  const n = 2 + Math.floor(R() * 3);
  for (let i = 0; i < n; i++) { const a = R() * 6.28, d = r * (0.55 + R() * 0.35), M = Bq && R() < 0.6 ? Bq : A;
    put(M, Math.cos(a) * d, Math.sin(a) * d, r * (0.7 + R() * 0.6), R() * 6.28, (R() - 0.5) * 0.5); }
  g.position.set(o.x, y, o.z); g.updateMatrixWorld(true);
  // для полупрозрачности (fadeOccluders) нужны прямые меши группы
  const flat = new THREE.Group(); flat.position.copy(g.position); flat.updateMatrixWorld(true);
  g.traverse(m => { if (m.isMesh) { m.updateMatrixWorld(true); const c = new THREE.Mesh(m.geometry, m.material); c.castShadow = c.receiveShadow = true; c.matrixAutoUpdate = false; c.matrix.copy(flat.matrixWorld.clone().invert().multiply(m.matrixWorld)); flat.add(c); } });
  flat.updateMatrixWorld(true);
  return flat;
}
/* роща (высокая, закрывает обзор) → модели деревьев Meshy: сосны / берёзы / сухие + кусты подлеска.
   Одна сетка на вид модели в роще (слитые копии) — чтобы роща могла становиться полупрозрачной. null — моделей нет */
const _vm = new THREE.Matrix4();
function envForest(E, o, y, R, look, mob) {
  const MAP = vegTree(look, E);   // ручные карты: рощи из своего дерева (клён, дуб, ель, сухое)
  if (!E.veg_pine && !MAP) return null;
  const r = o.r || 3, n = Math.max(3, Math.round(r * (mob ? 0.9 : 1.2))), acc = new Map();
  const put = (k, x, z, h, ry) => { if (mob && E[k + '_lo']) k += '_lo'; const M = E[k]; if (!M) return; const s = h / Math.max(0.2, M.size.y);
    _vm.compose(_ev.set(x, -0.05, z), _eq.setFromAxisAngle(_eY, ry), _es.set(s * (0.9 + R() * 0.2), s, s * (0.9 + R() * 0.2)));
    M.parts.forEach((p, i) => { const g = p.g.clone(); g.applyMatrix4(_vm.clone().multiply(p.mw)); const key = k + ':' + i; (acc.get(key) || acc.set(key, { m: p.m, g: [] }).get(key)).g.push(g); }); };
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, dd = Math.sqrt(R()) * r * 0.7, x = Math.cos(a) * dd, z = Math.sin(a) * dd, u = R();
    if (MAP) put(MAP, x, z, (look.treeH || 7.5) + R() * 4, R() * 6.28);
    else if (look.decid && u < look.decid && E.veg_birch) put('veg_birch', x, z, 7 + R() * 3, R() * 6.28);
    else if (u > 0.93 && E.veg_deadtree) put('veg_deadtree', x, z, 6 + R() * 2, R() * 6.28);
    else put('veg_pine', x, z, 8.5 + R() * 5, R() * 6.28);
  }
  const BK = MAP && vegShrub(look, E) ? vegShrub(look, E) : 'veg_bush';
  if (E[BK] && !(look.weather === 'snow' && !look.shrub)) for (let i = 0; i < (mob ? 2 : 4); i++) { const a = R() * 6.28, dd = r * (0.3 + R() * 0.45); put(BK, Math.cos(a) * dd, Math.sin(a) * dd, 1.3 + R() * 0.7, R() * 6.28); }   // подлесок — закрывает обзор
  const out = [];
  for (const [key, { m, g }] of acc) { const mm = new THREE.Mesh(mergeGeometries(g), m); mm.name = 'forest:' + key; g.forEach(x => x.dispose()); mm.position.set(o.x, y, o.z); mm.castShadow = mm.receiveShadow = true; mm.updateMatrixWorld(true); out.push(mm); }
  return out;
}

/* ---------- сборщик одного объекта из примитивов (вершинные цвета, мягкое затенение у земли) ---------- */
class Parts {
  constructor(flat) { this.g = []; this.flat = flat; this.mt = null; }   // flat: без затенения у «земли» (части не стоят на y=0); mt — материал всех следующих деталей
  use(m) { this.mt = m ? MT[m] : null; return this; }
  add(geo, color, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const own = geo.attributes.color;   // свои цвета вершин (скалы) — умножаются на основной цвет
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z));
    const c = C(color), n = g.attributes.position.count, a = new Float32Array(n * 3), p = g.attributes.position, oc = own ? g.attributes.color : null;
    for (let i = 0; i < n; i++) {
      // затенение у земли (как «запечённый» ambient occlusion) + лёгкий разброс тона
      const ao = this.flat ? 0.92 : 0.62 + 0.38 * smooth(p.getY(i) / 1.6), k = ao * (0.95 + ((i * 7919) % 11) / 100);
      a[i * 3] = c.r * k * (oc ? oc.getX(i) : 1); a[i * 3 + 1] = c.g * k * (oc ? oc.getY(i) : 1); a[i * 3 + 2] = c.b * k * (oc ? oc.getZ(i) : 1);
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.setAttribute('mt', new THREE.BufferAttribute(new Float32Array(n).fill(typeof color === 'string' && LIT_HEX[color] ? MT.lit : this.mt != null ? this.mt : matOf(color)), 1));
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'mt'].includes(key)) g.deleteAttribute(key);
    this.g.push(g); return this;
  }
  box(w, h, d, x, y, z, col, ry = 0) { return this.add(new THREE.BoxGeometry(w, h, d), col, x, y + h / 2, z, ry); }
  cyl(r, h, x, y, z, col, seg = 12, r2) { return this.add(new THREE.CylinderGeometry(r2 == null ? r : r2, r, h, seg), col, x, y + h / 2, z); }
  cone(r, h, x, y, z, col, seg = 8) { return this.add(new THREE.ConeGeometry(r, h, seg), col, x, y + h / 2, z); }
  /* балка (уголок/трос) из точки a в точку b, толщина t: для решётчатых мачт, кранов, растяжек */
  beam(a, b, t, col) {
    const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(); if (L < 1e-3) return this;
    const g = new THREE.BoxGeometry(t, t, L); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.normalize()));
    return this.add(g, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  }
  /* решётчатая стальная мачта (антенна, ЛЭП, вышка): 4 сужающиеся ноги, пояса и X-раскосы на каждой грани.
     b0/b1 — полуширина у основания/верха, n — секций, cols(k) — цвет секции k (красно-белая разметка) */
  lattice(h, b0, b1, n, t, cols) {
    const lv = k => { const y = h * k / n, s = b0 + (b1 - b0) * k / n; return [[-s, y, -s], [s, y, -s], [s, y, s], [-s, y, s]]; };
    for (let k = 0; k < n; k++) {
      const A = lv(k), B = lv(k + 1), col = cols(k);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4;
        this.beam(A[i], B[i], t * 1.6, col);                        // нога
        this.beam(B[i], B[j], t, col);                              // пояс
        this.beam(A[i], B[j], t * 0.7, col); this.beam(A[j], B[i], t * 0.7, col);   // раскосы крест-накрест
      }
    }
    return this;
  }
  /* скала: гладкая сфера, смещённая плавным шумом (слоистые уступы), основание вдавлено в землю;
     цвет — светлее на верхних гранях, темнее в расщелинах и у подножия */
  rock(R, sx, sy, sz, x, y, z, col, mesa, det = 3) {
    let g = new THREE.IcosahedronGeometry(1, det); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
    const p = g.attributes.position, s = (R() * 1e6) | 0, cl = new Float32Array(p.count * 3), top = 0.5 + R() * 0.25;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i), n = fbm3(vx * 1.4 + 5, vy * 1.4 + 5, vz * 1.4 + 5, s);
      const ridge = 1 - Math.abs(2 * fbm3(vx * 2.6 + 9, vy * 2.6, vz * 2.6 + 3, s + 3) - 1);   // острые гребни
      let k = 0.62 + n * 0.5 + ridge * 0.22 + Math.round(Math.sin(vy * 6 + n * 4) * 2) * 0.025;   // уступы-пласты
      let px = vx * k, py = vy * k, pz = vz * k;
      if (py > top) py = top + (py - top) * (mesa ? 0.12 : 0.35);   // срезанная вершина
      if (py < -0.3) py = -0.3 + (py + 0.3) * 0.2;                 // основание в земле
      p.setXYZ(i, px * sx, py * sy, pz * sz);
      const shade = 0.62 + 0.5 * smooth((vy + 0.25) / 1.2) + (n - 0.5) * 0.4 - (1 - ridge) * 0.12;
      cl[i * 3] = cl[i * 3 + 1] = cl[i * 3 + 2] = Math.max(0.32, Math.min(1.25, shade));
    }
    g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
    g = g.toNonIndexed(); g.computeVertexNormals();   // чёткие грани без разрывов: форма цельная, нормали — по граням
    const prev = this.mt; if (prev == null) this.mt = matOf(col) === MT.snow ? MT.snow : MT.rock;
    this.add(g, col, x, y, z, R() * 6); this.mt = prev; return this;
  }
  /* ель: 5–6 ярусов «лап» (рваный край, концы веток провисают), ствол сужается кверху */
  pine(R, x, y, z, h, rad, c1, c2, snow) {
    const prev = this.mt; this.mt = MT.bark;
    this.cyl(0.13 + h * 0.012, h * 0.5, x, y, z, '#4a3524', 6, 0.05);
    const tiers = 5 + (R() < 0.5 ? 1 : 0);
    for (let k = 0; k < tiers; k++) {
      const f = 1 - k / (tiers + 0.4), th = h * 0.3 * (1 - k * 0.06), yb = y + h * 0.15 + k * h * 0.72 / tiers, top = snow && k === tiers - 1;
      const px = x + (R() - 0.5) * 0.12, pz = z + (R() - 0.5) * 0.12, ry = R() * 6, tx = (R() - 0.5) * 0.06, tz = (R() - 0.5) * 0.06;
      this.mt = top ? MT.snow : MT.foliage;
      const tg = pineTier(R, rad * f, th, snow ? 4 : 2); this.add(tg, top ? '#eef3f7' : (k % 2 ? c1 : c2), px, yb + th / 2, pz, ry, tx, tz);
      // снег лежит на лапах: копия того же яруса, обрезанная по кольцу ¾ и чуть приподнятая — видимая полоса яруса белая, концы лап зелёные
      if (snow && !top) {
        const cg = tg.clone(), cp = cg.attributes.position, S1 = PINE_SEG + 1;
        for (let j = 0; j < S1; j++) cp.setXYZ(4 * S1 + j, cp.getX(3 * S1 + j), cp.getY(3 * S1 + j), cp.getZ(3 * S1 + j));
        for (let i = 0; i < cp.count; i++) cp.setXYZ(i, cp.getX(i) * 1.07, cp.getY(i) + 0.05, cp.getZ(i) * 1.07);
        cg.computeVertexNormals(); this.mt = MT.snow; this.add(cg, '#e8eef2', px, yb + th / 2, pz, ry, tx, tz);
      }
    }
    this.mt = prev; return this;
  }
  /* вложенная сборка (машина, ящик…): детали другого Parts со сдвигом, поворотом и сплющиванием по высоте */
  put(sub, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sy = 1) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z).multiply(new THREE.Matrix4().makeScale(1, sy, 1));
    for (const g of sub.g) { g.applyMatrix4(m); this.g.push(g); } return this;
  }
  /* наклонная планка в плоскости XY от (x1,y1) до (x2,y2): стойки кузова, раскосы */
  mesh(mat) { if (!this.g.length) return null; const g = mergeGeometries(this.g); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m; }
  strut(x1, y1, x2, y2, t, wz, col, z = 0) { const dx = x2 - x1, dy = y2 - y1; return this.add(new THREE.BoxGeometry(t, Math.hypot(dx, dy), wz), col, (x1 + x2) / 2, (y1 + y2) / 2, z, 0, 0, Math.atan2(-dx, dy)); }
}

/* ярус ели: конус с лопастями-лапами по краю, концы провисают; тон светлее на кончиках, темнее у ствола */
const PINE_SEG = 11;
function pineTier(R, rad, hh, rows = 2) {
  let g = new THREE.ConeGeometry(rad, hh, PINE_SEG, rows, true); g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const p = g.attributes.position, cl = new Float32Array(p.count * 3), ph = R() * 6.28, lobes = 5 + ((R() * 3) | 0);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z), t = (hh / 2 - y) / hh;   // t: 0 — верх, 1 — нижний край
    let s = 1.05;
    if (r > 1e-4) {
      const a = Math.atan2(z, x), sp = 0.5 + 0.5 * Math.cos(a * lobes + ph + Math.sin(a * 3 + ph) * 0.8), k = 1 + (sp - 0.4) * 0.7 * t;
      p.setXYZ(i, x * k, y - (t > 0.99 ? sp * hh * 0.24 : 0), z * k);
      s = 0.6 + 0.45 * sp * t + (1 - t) * 0.32;
    }
    cl[i * 3] = cl[i * 3 + 1] = cl[i * 3 + 2] = s;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); g.computeVertexNormals(); return g;
}

/* ---------- детальные постройки и техника (всё из примитивов, размеры — по следу из генератора) ---------- */
// точка на стене коробки w×d: сторона 0 — перед (+z), 1 — зад, 2 — право (+x), 3 — лево; u — вдоль стены, out — наружу. → [x, z, ry]
function wallPos(w, d, side, u, out) {
  switch (side) { case 0: return [u, d / 2 + out, 0]; case 1: return [-u, -d / 2 - out, Math.PI]; case 2: return [w / 2 + out, -u, Math.PI / 2]; default: return [-w / 2 - out, u, -Math.PI / 2]; }
}
// окно: стекло, наличник, переплёт, подоконник. kind: 0 — целое, 1 — выбито (чёрный проём), 2 — заколочено досками. fine=false — упрощённо (высотки)
function windowAt(P, w, d, side, u, y, ww, wh, kind, fine = true, fc = '#e8e4da') {
  const B = (du, out) => wallPos(w, d, side, u + du, out);
  let p = B(0, 0.01); const lit = kind === 0 && (Math.abs(Math.sin(p[0] * 12.99 + p[1] * 78.23 + y * 3.71)) * 43.7) % 1 < 0.45;
  P.use('metal'); P.box(ww, wh, 0.06, p[0], y, p[1], kind === 1 ? '#0c0d0e' : lit ? '#e8b060' : '#3c4a56', p[2]);
  if (fine) {
    P.use('plaster');
    for (const s of [-1, 1]) { p = B(s * (ww / 2 + 0.05), 0.05); P.box(0.1, wh + 0.1, 0.1, p[0], y - 0.05, p[1], fc, p[2]); }
    p = B(0, 0.05); P.box(ww + 0.2, 0.1, 0.1, p[0], y + wh, p[1], fc, p[2]);
    if (kind === 0) { P.use('wood'); p = B(0, 0.04); P.box(0.05, wh, 0.05, p[0], y, p[1], fc, p[2]); P.box(ww, 0.05, 0.05, p[0], y + wh * 0.62, p[1], fc, p[2]); }
  }
  if (kind === 2) { P.use('wood'); p = B(0, 0.08); for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(ww + 0.3, 0.2, 0.04), k % 2 ? '#6a5236' : '#5a4630', p[0], y + wh * (0.2 + k * 0.3), p[1], p[2], 0, (k - 1) * 0.12); }
  P.use('concrete'); p = B(0, 0.1); P.box(ww + 0.3, 0.08, 0.2, p[0], y - 0.08, p[1], '#9a988f', p[2]);
}
const winKind = R => { const v = R(); return v < 0.12 ? 1 : v < 0.2 ? 2 : 0; };
// двускатная крыша над коробкой w×d на высоте h: фронтоны цвета стен, скаты с выносом, конёк
function gableRoof(P, w, d, h, rh, wallC, wallMt, roofC, roofMt, over = 0.45) {
  const tri = new THREE.Shape(); tri.moveTo(-d / 2, 0); tri.lineTo(d / 2, 0); tri.lineTo(0, rh); tri.closePath();
  const g = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false }); g.deleteAttribute('uv'); g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2);
  P.use(wallMt); P.add(g, wallC, 0, h, 0);
  const ang = Math.atan2(rh, d / 2), L = Math.hypot(rh, d / 2) + over, sn = Math.sin(ang), cs = Math.cos(ang);
  P.use(roofMt);
  for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w + over * 2, 0.14, L), roofC, 0, h + rh / 2 - over / 2 * sn + 0.07 * cs, s * (d / 4 + over / 2 * cs + 0.07 * sn), 0, s * ang);
  P.add(new THREE.BoxGeometry(w + over * 2, 0.12, 0.3), C(roofC).multiplyScalar(0.8), 0, h + rh + 0.12, 0);
}
/* легковушка (вдоль x, перёд к +x): кузов-профиль с арками колёс, стёкла, стойки, бамперы, фары, колёса с дисками.
   wreck — брошенная (часть сгоревших, без колёс, без стёкол); noWheels — для штабелей на свалке */
const CAR_COL = ['#6a2a22', '#3a4a5a', '#5a5a4a', '#7a6a3a', '#4a5560', '#6a6a6a', '#2a3238', '#5d6a3a', '#8a8a86'];
function carModel(R, L, Wd, o = {}) {
  const P = new Parts(), a = L / 2, wr = 0.33, y0 = 0.3, ar = 0.41, xr = -a * 0.6, xf = a * 0.62;
  const burnt = !o.col && o.wreck && R() < 0.35, col = o.col ? o.col : burnt ? ['#4a3a30', '#3a3029', '#5a4030'][(R() * 3) | 0] : CAR_COL[(R() * CAR_COL.length) | 0];
  const noWheels = o.noWheels || (o.wreck && R() < 0.3), glass = burnt || (o.wreck && R() < 0.3) ? '#101112' : '#243038';
  const ext = (s, tot, bev) => { const g = new THREE.ExtrudeGeometry(s, { depth: tot - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 7 }); g.deleteAttribute('uv'); g.translate(0, 0, -(tot - bev * 2) / 2); return g; };
  const sh = new THREE.Shape();
  sh.moveTo(-a + 0.06, y0); sh.lineTo(xr - ar, y0); sh.absarc(xr, y0, ar, Math.PI, 0, true); sh.lineTo(xf - ar, y0); sh.absarc(xf, y0, ar, Math.PI, 0, true);
  sh.lineTo(a - 0.08, y0); sh.lineTo(a, y0 + 0.14); sh.lineTo(a, 0.7); sh.lineTo(a - 0.24, 0.84); sh.lineTo(a * 0.3, 0.92); sh.lineTo(-a * 0.66, 0.95); sh.lineTo(-a + 0.06, 0.9); sh.lineTo(-a, 0.74); sh.lineTo(-a, y0 + 0.12); sh.closePath();
  P.use(burnt ? 'rust' : 'metal'); P.add(ext(sh, Wd, 0.06), col);
  const gh = new THREE.Shape(); gh.moveTo(a * 0.3, 0.9); gh.lineTo(a * 0.02, 1.36); gh.lineTo(-a * 0.48, 1.38); gh.lineTo(-a * 0.7, 0.93); gh.closePath();
  P.use('metal'); P.add(ext(gh, Wd * 0.8, 0.04), glass);
  P.use(burnt ? 'rust' : 'metal');
  P.box(a * 0.56, 0.06, Wd * 0.84, -a * 0.22, 1.34, 0, col);   // крыша
  P.strut(a * 0.32, 0.9, a * 0.03, 1.37, 0.09, Wd * 0.84, col); P.strut(-a * 0.72, 0.92, -a * 0.5, 1.38, 0.18, Wd * 0.84, col); P.strut(-a * 0.2, 0.92, -a * 0.2, 1.37, 0.1, Wd * 0.84, col);
  for (const x of [a * 0.28, -a * 0.2, -a * 0.62]) P.box(0.025, 0.5, Wd + 0.012, x, 0.38, 0, '#151515');   // швы дверей
  P.box(a * 0.6, 0.015, Wd * 0.5, a * 0.62, 0.85, 0, C(col).multiplyScalar(0.8));   // кромка капота
  P.use('rubber');
  P.box(0.14, 0.2, Wd * 0.98, a + 0.02, y0 + 0.05, 0, '#1d1d1d'); P.box(0.14, 0.2, Wd * 0.98, -a - 0.02, y0 + 0.08, 0, '#1d1d1d');
  P.box(0.04, 0.16, Wd * 0.38, a + 0.01, 0.5, 0, '#1a1a1a');   // решётка радиатора
  P.use('metal');
  for (const s of [-1, 1]) {
    P.box(0.05, 0.12, 0.34, a + 0.005, 0.56, s * Wd * 0.33, burnt ? '#2a2a2a' : '#d8dce0');   // фары
    P.box(0.05, 0.12, 0.3, -a - 0.005, 0.64, s * Wd * 0.34, burnt ? '#2a2a2a' : '#9c1f1f');   // задние фонари
    P.box(0.12, 0.1, 0.14, a * 0.27, 0.98, s * (Wd / 2 + 0.05), col);   // зеркала
  }
  if (!noWheels) for (const x of [xr, xf]) for (const s of [-1, 1]) {
    const z = s * (Wd / 2 - 0.14), flat = o.wreck && R() < 0.3 ? 0.08 : 0;
    P.use('rubber'); P.add(new THREE.CylinderGeometry(wr, wr, 0.22, 16), '#1c1c1c', x, wr - flat, z, 0, Math.PI / 2);
    P.use('metal'); P.add(new THREE.CylinderGeometry(wr * 0.56, wr * 0.56, 0.235, 10), burnt ? '#3a302a' : '#6a6a6a', x, wr - flat, z, 0, Math.PI / 2);
  }
  return { P, lift: noWheels ? -0.25 : 0 };
}
// деревянный ящик с рейками по рёбрам
/* вальмовая кровля L×D высотой H (конёк вдоль x); грани в обе стороны — без пропусков при любом обходе */
function hipRoofGeo(L, D, H) {
  const a = L / 2, b = D / 2, r = Math.max(0, a - b), A = [-a, 0, -b], B = [a, 0, -b], Cq = [a, 0, b], Dq = [-a, 0, b], R1 = [-r, H, 0], R2 = [r, H, 0], v = [];
  const tri = (p, q, s) => { v.push(...p, ...q, ...s, ...p, ...s, ...q); };
  tri(Dq, Cq, R2); tri(Dq, R2, R1); tri(B, A, R1); tri(B, R1, R2); tri(Cq, B, R2); tri(A, Dq, R1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
}
function crate(P, sx, sy, sz, x, y, z, col, ry = 0) {
  const dk = C(col).multiplyScalar(0.7).getStyle(), t = 0.08, c = Math.cos(ry), s = Math.sin(ry);
  P.use('wood'); P.box(sx, sy, sz, x, y, z, col, ry);
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const px = a * (sx / 2 - t / 2 + 0.015), pz = b * (sz / 2 - t / 2 + 0.015); P.box(t, sy, t, x + px * c + pz * s, y, z - px * s + pz * c, dk, ry); }
  for (const yy of [0, sy - t]) P.box(sx + 0.03, t, sz + 0.03, x, y + yy, z, dk, ry);
  P.box(sx * 0.96, t, 0.03, x + (sz / 2 + 0.01) * s, y + sy / 2 - t / 2, z + (sz / 2 + 0.01) * c, dk, ry);   // доска по центру передней грани
}

/* лиственное дерево: ствол с ветвями и пышная крона из «облаков» листвы (осенние тона на ручных картах) */
const LEAF_C = ['#8a6a2e', '#9a7a34', '#6e7432', '#7e5a2c', '#5e6c2e', '#8e8238', '#566a2c'];
function leafTree(P, R, x, y, z, h, cols) {
  const C2 = cols || LEAF_C, tr = 0.13 + h * 0.013, bark = '#4a3a2c';
  P.use('bark'); P.cyl(tr, h * 0.58, x, y, z, bark, 7, tr * 0.55);
  for (let k = 0; k < 3; k++) { const a = R() * 6.28, L = 0.9 + R() * 0.7; P.beam([x, y + h * 0.36, z], [x + Math.cos(a) * L, y + h * (0.56 + R() * 0.1), z + Math.sin(a) * L], 0.09, bark); }
  P.use('foliage'); const base = C2[(R() * C2.length) | 0];
  const nb = 8 + ((R() * 4) | 0);
  for (let k = 0; k < nb; k++) {
    const a = R() * 6.28, d = k ? 0.6 + R() * 1.1 : 0, sz = (k ? 0.6 : 1.3) + R() * 0.45, c = R() < 0.7 ? base : C2[(R() * C2.length) | 0];
    P.rock(R, sz * 1.05, sz * 0.82, sz, x + Math.cos(a) * d, y + h * 0.66 + (k ? (R() - 0.3) * h * 0.22 : h * 0.08), z + Math.sin(a) * d, c, false, 1);
  }
}
/* куст: 2–4 облака листвы у земли */
function bush(P, R, x, y, z, s, cols) {
  P.use('foliage'); const C2 = cols || LEAF_C, c = C2[(R() * C2.length) | 0], n = 2 + ((R() * 3) | 0);
  for (let k = 0; k < n; k++) { const a = R() * 6.28, d = k ? s * 0.5 : 0, q = s * (0.55 + R() * 0.35); P.rock(R, q * 1.1, q * 0.7, q, x + Math.cos(a) * d, y + q * 0.35, z + Math.sin(a) * d, k && R() < 0.4 ? C2[(R() * C2.length) | 0] : c, false, 1); }
}
/* трава пучками: одна сетка с повторами (InstancedMesh), покачивается на ветру в шейдере */
function grassClump(R) {
  const pos = [], col = [], nor = [], dark = C('#56682e'), mid = C('#6c8836'), tipL = C('#a4b45c'), tipD = C('#c2b06a');
  for (let b = 0; b < 9; b++) {
    const a = R() * 6.28, r0 = R() * 0.14, bx = Math.cos(a) * r0, bz = Math.sin(a) * r0, h = 0.22 + R() * 0.34, w = 0.035 + R() * 0.035;
    const la = R() * 6.28, lean = 0.15 + R() * 0.45, tx = Math.cos(la) * lean * h, tz = Math.sin(la) * lean * h, ry = R() * 6.28, ux = Math.cos(ry) * w, uz = Math.sin(ry) * w;
    const tip = R() < 0.3 ? tipD : tipL;
    const P0 = [bx - ux, 0, bz - uz], P1 = [bx + ux, 0, bz + uz], M0 = [bx - ux * 0.7 + tx * 0.3, h * 0.5, bz - uz * 0.7 + tz * 0.3], M1 = [bx + ux * 0.7 + tx * 0.3, h * 0.5, bz + uz * 0.7 + tz * 0.3], T = [bx + tx, h, bz + tz];
    const cm = mid.clone().lerp(tip, 0.25);
    for (const [v, c] of [[P0, dark], [P1, dark], [M1, cm], [P0, dark], [M1, cm], [M0, cm], [M0, cm], [M1, cm], [T, tip]]) { pos.push(...v); col.push(c.r, c.g, c.b); nor.push(tx * 0.3, 1, tz * 0.3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
function buildGrass(scene, cnt, place, R) {
  if (cnt <= 0) return null;
  const geo = grassClump(R), mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
  const uT = { value: 0 };
  mat.onBeforeCompile = sh => { sh.uniforms.uT = uT;
    sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
      vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
      vec3 ip = vec3(0.0);
#endif
      float sw = sin(uT * 1.5 + ip.x * 0.31 + ip.z * 0.23) * 0.6 + sin(uT * 2.9 + ip.x * 0.8 - ip.z * 0.5) * 0.25, hh = position.y * position.y;
      transformed.x += sw * 0.32 * hh; transformed.z += sw * 0.2 * hh;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');   // обе стороны травинки освещены одинаково
  };
  mat.customProgramCacheKey = () => 'rz-grass';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), tint = new THREE.Color(), CH = 16, buck = new Map();
  let k = 0;
  for (let t = 0; t < cnt * 4 && k < cnt; t++) {
    const p = place(); if (!p) continue;
    const s0 = 0.75 + R() * 0.7; q.setFromAxisAngle(Y, R() * 6.28); sc.set(s0 * (0.9 + R() * 0.3), s0 * p.k, s0 * (0.9 + R() * 0.3)); ps.set(p.x, p.y, p.z);
    tint.setRGB(0.85 + R() * 0.3, 0.85 + R() * 0.3, 0.8 + R() * 0.2); if (p.dry) tint.lerp(C('#e0c890'), 0.45);
    const key = Math.floor(p.x / CH) + ':' + Math.floor(p.z / CH); let b = buck.get(key); if (!b) buck.set(key, b = { m: [], c: [] });
    b.m.push(m4.compose(ps, q, sc).clone()); b.c.push(tint.clone()); k++;
  }
  for (const b of buck.values()) {
    const im = new THREE.InstancedMesh(geo, mat, b.m.length);
    b.m.forEach((m, i) => im.setMatrixAt(i, m)); b.c.forEach((c, i) => im.setColorAt(i, c));
    im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
  }
  return dt => { uT.value += dt; };
}

/* ---------- библиотека объектов: размеры строго по следу из генератора (w×d или круг r) ---------- */
const PAL = { cont: ['#8c2f24', '#4f5d36', '#5b6066', '#2f4f6f', '#7a5a2a', '#9a6a1e'], concrete: '#9a978e', dark: '#2a2c30', rust: '#6b4a32', wood: '#7a5a36', roof: '#4b4f55' };
/* растения джунглей: перистая вайя папоротника и цельный «весловидный» лист банана — полосы треугольников (обе стороны) */
function jFrond(P, P0, az, l, e0, droop, NS, lw, col) {
  const cx = Math.cos(az), cz = Math.sin(az), sx = -cz, sz = cx, at = u => { const hd = l * u * Math.cos(e0 * (1 - u * 0.5)); return [P0[0] + cx * hd, P0[1] + Math.sin(e0) * l * u - droop * l * u * u, P0[2] + cz * hd]; };
  const pos = [], tri = (A, B, C2) => pos.push(...A, ...B, ...C2, ...A, ...C2, ...B);
  for (let i = 0; i < NS; i++) { const u0 = i / NS, u1 = (i + 1) / NS, A = at(u0), Bq = at(u1); tri([A[0] + sx * 0.03, A[1], A[2] + sz * 0.03], [A[0] - sx * 0.03, A[1], A[2] - sz * 0.03], Bq);
    if (i === 0) continue; const ln = lw * Math.sin(Math.PI * Math.min(1, u0 * 1.05 + 0.08));
    for (const sd of [-1, 1]) tri([A[0], A[1] + 0.02, A[2]], [Bq[0], Bq[1] + 0.02, Bq[2]], [A[0] + sd * sx * ln + cx * ln * 0.35, A[1] - ln * 0.3, A[2] + sd * sz * ln + cz * ln * 0.35]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); P.add(g, col);
}
function jLeaf(P, P0, az, l, e0, droop, wid, col, tear) {
  const cx = Math.cos(az), cz = Math.sin(az), sx = -cz, sz = cx, NS = 9, at = u => { const hd = l * u * Math.cos(e0 * (1 - u * 0.6)); return [P0[0] + cx * hd, P0[1] + Math.sin(e0) * l * u - droop * l * u * u, P0[2] + cz * hd]; };
  const pos = [], tri = (A, B, C2) => pos.push(...A, ...B, ...C2, ...A, ...C2, ...B);
  for (let i = 0; i < NS; i++) { const u0 = i / NS, u1 = (i + 1) / NS, A = at(u0), Bq = at(u1), w0 = wid * Math.pow(Math.sin(Math.PI * Math.min(0.98, u0 * 0.92 + 0.06)), 0.7), w1 = wid * Math.pow(Math.sin(Math.PI * Math.min(0.98, u1 * 0.92 + 0.06)), 0.7);
    for (const sd of [-1, 1]) { if (tear && (i * 3 + (sd > 0 ? 1 : 0)) % 5 === 0) continue; const a = [A[0] + sd * sx * w0, A[1] - w0 * 0.25, A[2] + sd * sz * w0], b = [Bq[0] + sd * sx * w1, Bq[1] - w1 * 0.25, Bq[2] + sd * sz * w1];
      tri(A, Bq, a); tri(Bq, b, a); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); P.add(g, col);
}
function jTube(P, a, b, r0, r1, col, seg = 8) { const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(); if (L < 1e-3) return; const g = new THREE.CylinderGeometry(r1, r0, L, seg, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize())); P.add(g, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); }
function jBam(P, a, b, r, col) { jTube(P, a, b, r, r * 0.92, col || '#b09a5a', 6); const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz); if (L < 0.9 || Math.abs(dy) < L * 0.9) return;   // бамбук: ствол + кольца-узлы (у вертикальных)
  const nn = Math.floor(L / 0.75); for (let k = 1; k < nn; k++) { const t = k / nn; P.add(new THREE.TorusGeometry(r * 1.0, r * 0.2, 4, 8), '#7e6e38', a[0] + dx * t, a[1] + dy * t, a[2] + dz * t, Math.PI / 2, 0, 0); } }
// полупрозрачная светящаяся жидкость колбы с существом внутри (силуэт — в центре колбы, виден сквозь неё)
function vatLiquid(o) { const r = Math.min(o.w, o.d) / 2, Hv = o.huge ? 7.6 : o.big ? 5.4 : 3.6, lv = Hv - 0.7, gl = o.pink ? '#ff3a8a' : o.blue ? '#46d8ff' : '#3cff7a', g = new THREE.Group();
  const m1 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, lv, 24, 1, true), new THREE.MeshStandardMaterial({ color: gl, emissive: gl, emissiveIntensity: 0.55, transparent: true, opacity: 0.42, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }));
  m1.position.y = 0.5 + lv / 2; m1.renderOrder = 2; g.add(m1);
  const m2 = new THREE.Mesh(new THREE.CircleGeometry(r * 0.9, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: gl, transparent: true, opacity: 0.55, depthWrite: false })); m2.position.y = 0.5 + lv; g.add(m2); return g; }
/* новогодние мелочи: лампочки гирлянд, подарки, горки снежков */
const XBULB = ['#ff4a3a', '#ffd84a', '#5aff7a', '#6ab8ff', '#ff6ad8'];
function xGifts(P, R, x0, z0, rad, n) { const GC = [['#b8262a', '#e8d070'], ['#2a6a3a', '#e8e0d0'], ['#d8a83a', '#b8262a'], ['#2a4a9a', '#e8d070'], ['#e8e0d0', '#b8262a']];
  for (let i = 0; i < n; i++) { const a = i / n * 6.283 + R() * 0.5, q = rad * (0.7 + R() * 0.4), s = 0.4 + R() * 0.35, h = s * (0.7 + R() * 0.5), x = x0 + Math.cos(a) * q, z = z0 + Math.sin(a) * q, ry = R() * 1.5, [c, rb] = GC[i % 5];
    P.use('canvas'); P.box(s, h, s, x, 0, z, c, ry); P.box(s + 0.02, h + 0.02, 0.07, x, 0, z, rb, ry); P.box(0.07, h + 0.02, s + 0.02, x, 0, z, rb, ry);
    P.add(new THREE.TorusGeometry(0.09, 0.03, 5, 8), rb, x - 0.06, h + 0.06, z, ry, 0, 0.5); P.add(new THREE.TorusGeometry(0.09, 0.03, 5, 8), rb, x + 0.06, h + 0.06, z, ry, 0, -0.5); } P.use(null); }
function xBalls(P, x, z, lv) { P.use('snow'); const r = 0.15; for (let l = 0; l < lv; l++) { const m = lv - l; for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) P.add(new THREE.SphereGeometry(r, 7, 5), '#f2f6fa', x + (i - (m - 1) / 2) * r * 2, r + l * r * 1.5, z + (j - (m - 1) / 2) * r * 2); } P.use(null); }
function buildObstacle(o, R, look) {
  const P = new Parts(), w = o.w, d = o.d, r = o.r, rand = a => a[(R() * a.length) | 0];
  let height = 2;
  switch (o.t) {
    case 'cont': {   // ряды и штабели морских контейнеров
      const nx = Math.max(1, Math.round(w / 6.1)), nz = Math.max(1, Math.round(d / 2.44)), cw = w / nx, cd = d / nz, s = o.s || 1;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const lv = Math.max(1, s - ((i + j) % 2)); for (let l = 0; l < lv; l++) {
        const x = -w / 2 + cw * (i + 0.5), z = -d / 2 + cd * (j + 0.5), col = o.col || rand(PAL.cont);
        // контейнер: гофра по обоим бортам, рамы сверху и снизу, угловые стойки, торец-ворота с запорными штангами
        const y = l * 2.6, dk = C(col).multiplyScalar(0.72), fr = C(col).multiplyScalar(0.6), cl = cw - 0.08, cz = cd - 0.08, rust = R() < 0.3;
        P.use(rust ? 'rust' : 'metal'); P.box(cl, 2.55, cz, x, y, z, col); if (o.green && (i + l) % 2 === 0) for (const s of [-1, 1]) P.box(cl * 0.96, 0.42, 0.04, x, y + 1.05, z + s * (cz / 2 + 0.03), '#22a046'); if (o.bio) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.03, 16).rotateX(Math.PI / 2), '#e0b020', x, y + 1.3, z + s * (cz / 2 + 0.05));
        const nr = Math.max(6, Math.round(cl / 0.45));
        for (let q = 0; q < nr; q++) for (const s of [-1, 1]) P.box(0.07, 2.25, 0.05, x - cl / 2 + (q + 0.5) * cl / nr, y + 0.15, z + s * (cz / 2 + 0.01), dk);
        for (const yy of [0, 2.43]) P.box(cl + 0.04, 0.15, cz + 0.04, x, y + yy, z, fr);
        for (const a of [-1, 1]) for (const b of [-1, 1]) P.box(0.14, 2.6, 0.14, x + a * (cl / 2 - 0.05), y, z + b * (cz / 2 - 0.05), fr);
        P.box(0.04, 2.25, cz - 0.3, x + cl / 2 + 0.01, y + 0.15, z, dk); P.box(0.05, 2.25, 0.04, x + cl / 2 + 0.03, y + 0.15, z, fr);
        P.use('metal'); for (const s of [-0.3, -0.12, 0.12, 0.3]) P.box(0.05, 2.3, 0.05, x + cl / 2 + 0.05, y + 0.12, z + s * cz, '#3a3f44');
      } }
      height = s * 2.6; break;
    }
    case 'warehouse': {   // склад: бетонный цоколь, стены из профлиста (рёбра), откатные ворота, ленточные окна, двускатная крыша
      const h = 6.5, wc = o.brick ? rand(['#7a402e', '#6e3a2a', '#824634']) : rand(['#7f8a92', '#8a9098', '#6f7a80']), rib = C(wc).multiplyScalar(0.8).getStyle();   // brick — кирпичный (2026-12-19)
      P.use('concrete'); P.box(w + 0.2, 0.8, d + 0.2, 0, 0, 0, '#8a867e');
      P.use(o.brick ? 'brick' : 'metal'); P.box(w, h - 0.8, d, 0, 0.8, 0, wc);
      for (let x = -w / 2 + 0.4; x < w / 2; x += 0.8) for (const s of [-1, 1]) P.box(0.08, h - 0.8, 0.06, x, 0.8, s * (d / 2 + 0.03), rib);
      for (let z = -d / 2 + 0.4; z < d / 2; z += 0.8) for (const s of [-1, 1]) P.box(0.06, h - 0.8, 0.08, s * (w / 2 + 0.03), 0.8, z, rib);
      P.box(w * 0.3, 4.4, 0.14, -w * 0.15, 0, d / 2 + 0.08, '#3a3f44');
      for (let k = 0; k < 8; k++) P.box(w * 0.3, 0.05, 0.18, -w * 0.15, 0.3 + k * 0.52, d / 2 + 0.09, '#2a2c30');
      P.box(w * 0.32, 0.18, 0.2, -w * 0.15, 4.4, d / 2 + 0.1, '#5a5f66');   // направляющая ворот
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) P.box(1.6, 0.7, 0.1, -w / 2 + 1.6 + i * (w - 3.2) / 5, h - 1.5, s * (d / 2 + 0.07), '#2a3238');
      gableRoof(P, w, d, h, d * 0.2, wc, 'metal', PAL.roof, 'metal', 0.4);
      height = h + d * 0.2; break;
    }
    case 'wagons': {   // железнодорожные вагоны на рельсах
      const n = Math.max(1, Math.round(w / 13.5)), cw = w / n;
      P.box(w + 10, 0.12, 0.12, 0, 0.05, -0.75, '#5b5550'); P.box(w + 10, 0.12, 0.12, 0, 0.05, 0.75, '#5b5550');
      for (let q = -w / 2 - 5; q < w / 2 + 5; q += 0.9) P.box(0.25, 0.08, 2.4, q, 0, 0, '#4a3a2a');
      for (let i = 0; i < n; i++) { const x = -w / 2 + cw * (i + 0.5), col = rand(['#6a3a2a', '#4a5560', '#5d6a3a', '#7a6a4a']);
        P.box(cw - 0.8, 3.1, d - 0.2, x, 0.9, 0, col); P.box(cw - 0.6, 0.2, d, x, 4.0, 0, C(col).multiplyScalar(0.7));
        for (const s of [-1, 1]) for (const q of [-0.35, 0.35]) P.cyl(0.45, 0.25, x + q * cw, 0.2, s * 1.05, '#222', 10); }
      height = 4.2; break;
    }
    case 'tank': {   // резервуар
      const h = 5 + (o.v % 30) / 10; if (o.rust) P.use('rust'); P.cyl(r * 0.95, h, 0, 0, 0, o.rust ? '#7a4a32' : '#b8b6ae', 20); P.cyl(r * 0.95, 0.7, 0, h, 0, '#9a9890', 20, r * 0.4);
      for (let q = 0; q < 3; q++) P.cyl(r * 0.97, 0.12, 0, 1 + q * h / 3, 0, '#7a786f', 20);
      P.box(0.5, h, 0.15, r * 0.9, 0, 0, '#5a5a5a'); height = h + 0.7; break;
    }
    case 'pipes': {   // эстакада с трубами
      for (let i = -2; i <= 2; i++) { P.box(0.3, 3.2, 0.3, i * w / 5, 0, -d / 3, '#5a5a5a'); P.box(0.3, 3.2, 0.3, i * w / 5, 0, d / 3, '#5a5a5a'); P.box(0.3, 0.3, d * 0.8, i * w / 5, 3.2, 0, '#5a5a5a'); }
      for (const [z, rr, col] of [[-0.6, 0.45, '#8a6a3a'], [0.2, 0.55, '#6f7a80'], [0.9, 0.35, '#9a4a2a']]) P.add(new THREE.CylinderGeometry(rr, rr, w, 12), col, 0, 3.6 + rr, z * d / 3, 0, 0, Math.PI / 2);
      P.box(w, 1.6, d * 0.6, 0, 0, 0, '#6a6460');   // нижний ряд — сплошной (закрывает обзор, как в правилах)
      height = 4.4; break;
    }
    case 'house': {   // частный дом в два этажа: цоколь, кирпич или штукатурка, окна с наличниками, крыльцо, двускатная крыша, труба
      const h = 5.8, brick = R() < 0.45, snow = look.weather === 'snow';
      const wall = brick ? rand(['#7a3a2a', '#8a4a32', '#6e3a2c']) : rand(['#a8a294', '#9a8f80', '#b0a48c', '#c8c0b0']);
      const roofC = snow ? '#eef3f7' : rand(['#7a3a2a', '#4b4f55', '#5a3a2a', '#5a5f66']), rh = d * 0.36;
      P.use('concrete'); P.box(w + 0.2, 0.7, d + 0.2, 0, 0, 0, '#7a766e');
      P.use(brick ? 'brick' : 'plaster'); P.box(w, h - 0.7, d, 0, 0.7, 0, wall);
      P.box(w + 0.14, 0.16, d + 0.14, 0, 3.15, 0, C(wall).multiplyScalar(0.82));   // междуэтажный пояс
      gableRoof(P, w, d, h, rh, wall, brick ? 'brick' : 'plaster', roofC, snow ? 'snow' : roofC === '#7a3a2a' || roofC === '#5a3a2a' ? 'brick' : 'metal', 0.5);
      const cols = Math.max(2, Math.floor(w / 2.8)), sc = Math.max(1, Math.floor(d / 3.2)), door = (cols / 2) | 0;
      for (const [side, n, len] of [[0, cols, w], [1, cols, w], [2, sc, d], [3, sc, d]]) for (let c = 0; c < n; c++) for (const y of [1.3, 4.0]) {
        const u = -len / 2 + (c + 0.5) * len / n;
        if (side === 0 && c === door && y < 2) continue;
        windowAt(P, w, d, side, u, y, 1.1, 1.35, winKind(R));
      }
      { const u = -w / 2 + (door + 0.5) * w / cols; P.use('wood'); P.box(1.1, 2.2, 0.12, u, 0.7, d / 2 + 0.03, '#5a4026'); P.use('plaster'); P.box(1.4, 0.12, 0.14, u, 2.9, d / 2 + 0.05, '#e8e4da');
        P.use('concrete'); P.box(1.9, 0.5, 1.1, u, 0, d / 2 + 0.55, '#8a867e'); P.box(1.9, 0.12, 1.2, u, 3.1, d / 2 + 0.6, '#6a665e'); }   // дверь, крыльцо, козырёк
      P.use('brick'); P.box(0.7, rh * 0.7 + 1, 0.7, w * 0.27, h + rh * 0.3, -d * 0.15, '#6e3a2c'); P.box(0.85, 0.15, 0.85, w * 0.27, h + rh + 1, -d * 0.15, '#4a3a2a');   // труба
      height = h + rh; break;
    }
    case 'hut': {   // бревенчатая изба: венцы с выпусками на углах, маленькие окна, крыша под снегом, каменная труба
      const h = 3.0, lr = 0.16, nL = Math.round(h / (lr * 2)), snow = look.weather === 'snow', rh = d * 0.42;
      P.use('wood'); P.box(w - 0.3, h, d - 0.3, 0, 0, 0, '#5a4630');
      for (let k = 0; k < nL; k++) { const c = k % 2 ? '#6a5236' : '#5a4630';
        for (const s of [-1, 1]) { P.add(new THREE.CylinderGeometry(lr, lr, w + 0.5, 7), c, 0, lr + k * lr * 2, s * (d / 2 - lr), 0, 0, Math.PI / 2); P.add(new THREE.CylinderGeometry(lr, lr, d + 0.5, 7), c, s * (w / 2 - lr), lr * 2 + k * lr * 2, 0, 0, Math.PI / 2, 0); } }
      gableRoof(P, w, d, h + lr, rh, '#5a4630', 'wood', snow ? '#eef3f7' : '#4a3a2a', snow ? 'snow' : 'wood', 0.6);
      if (o.long) { const nW = Math.max(1, Math.round(w / 2.8)); for (let k = 0; k < nW; k++) { const u = -w / 2 + (k + 0.5) * w / nW; if (Math.abs(u) > 0.9 || w < 5) windowAt(P, w, d, 0, Math.abs(u) <= 0.9 ? u + 1.1 : u, 1.1, 0.8, 0.8, 0, true, '#d8d2c4'); } if (w > 9) { P.use('rock'); P.box(0.6, rh * 0.6 + 1, 0.6, w * 0.25, h + rh * 0.4, -d * 0.12, '#6d6a62'); } }   // длинная казарма: ряд окон (часть горит), вторая труба
      else for (const u of [-w * 0.28, w * 0.28]) windowAt(P, w, d, 0, u, 1.1, 0.8, 0.8, 0, true, '#d8d2c4');
      windowAt(P, w, d, 2, 0, 1.1, 0.8, 0.8, 0, true, '#d8d2c4'); windowAt(P, w, d, 3, 0, 1.1, 0.8, 0.8, R() < 0.5 ? 2 : 0, true, '#d8d2c4');
      P.use('wood'); P.box(0.9, 1.9, 0.1, 0, 0, d / 2 + 0.02, '#4a3a2a'); P.box(1.6, 0.25, 0.9, 0, 0, d / 2 + 0.45, '#6a5236');
      P.use('rock'); P.box(0.6, rh * 0.6 + 1, 0.6, -w * 0.25, h + rh * 0.4, -d * 0.12, '#6d6a62');
      height = h + rh; break;
    }
    case 'garage': {   // ряд гаражей: кирпич/бетон, металлические ворота (часть открыта), плоская кровля с рубероидом
      const h = 3.0, n = Math.max(2, Math.round(w / 3.3)), bw = w / n, wallC = rand(['#7a3a2a', '#8a867e', '#9a8f80']);
      P.use(wallC === '#7a3a2a' ? 'brick' : 'concrete'); P.box(w, h, d, 0, 0, 0, wallC);
      P.use('rubber'); P.box(w + 0.4, 0.22, d + 0.5, 0, h, 0.1, '#2a2c30');
      for (let i = 0; i <= n; i++) { P.use('concrete'); P.box(0.3, h, 0.14, -w / 2 + i * bw, 0, d / 2 + 0.06, '#8a867e'); }
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * bw, dc = rand(['#4f5d36', '#5a4a3a', '#2f4f6f', '#6a3a2a', '#5a5f66']), dw = bw - 0.6;
        P.use('concrete'); P.box(bw - 0.3, 0.3, 0.14, x, 2.45, d / 2 + 0.06, '#8a867e');
        if (R() < 0.22) { P.use('metal'); P.box(dw, 2.4, 0.04, x, 0, d / 2 + 0.01, '#0e0f10'); P.use('rust'); P.box(dw / 2, 2.35, 0.06, x - dw / 2 - 0.02, 0, d / 2 + dw / 4, dc, Math.PI / 2 - 0.25); }
        else { P.use(R() < 0.5 ? 'rust' : 'metal'); P.box(dw, 2.4, 0.08, x, 0, d / 2 + 0.04, dc); P.box(0.04, 2.4, 0.1, x, 0, d / 2 + 0.05, '#1a1a1a'); P.box(0.18, 0.06, 0.12, x + 0.2, 1.2, d / 2 + 0.1, '#2a2a2a'); }
      }
      height = h + 0.3; break;
    }
    case 'building': {   // панельная трёхэтажка: межэтажные швы, окна, балконы, подъезд с козырьком, парапет и надстройка на кровле
      const fl = 3, fh = 3, h = fl * fh, wall = rand(['#a8a294', '#9a978e', '#8d9196', '#b0a48c']), seam = C(wall).multiplyScalar(0.78).getStyle();
      P.use('concrete'); P.box(w + 0.2, 0.6, d + 0.2, 0, 0, 0, '#6a665e'); P.box(w, h - 0.6, d, 0, 0.6, 0, wall);
      for (let f = 1; f < fl; f++) P.box(w + 0.08, 0.14, d + 0.08, 0, f * fh - 0.07, 0, seam);
      for (const s of [-1, 1]) { P.box(w + 0.2, 0.6, 0.25, 0, h, s * (d / 2 - 0.02), wall); P.box(0.25, 0.6, d, s * (w / 2 - 0.02), h, 0, wall); }
      P.use('rubber'); P.box(w - 0.3, 0.05, d - 0.3, 0, h, 0, '#2a2c30');
      const cols = Math.max(2, Math.floor(w / 2.8)), door = (cols / 2) | 0;
      for (const [side, len] of [[0, w], [1, w], [2, d], [3, d]]) { const n = Math.max(1, Math.floor(len / 2.8));
        for (let c = 0; c < n; c++) for (let f = 0; f < fl; f++) {
          const u = -len / 2 + (c + 0.5) * len / n;
          if (side === 1 && c === door && f === 0) { P.use('metal'); P.box(1.4, 2.2, 0.1, -u, 0.6, -d / 2 - 0.03, '#3a3f44'); P.use('concrete'); P.box(2.4, 0.15, 1.4, -u, 2.9, -d / 2 - 0.7, '#7a786f'); continue; }   // подъезд
          windowAt(P, w, d, side, u, f * fh + 1.0, 1.3, 1.4, winKind(R));
          if (side === 0 && f > 0 && c % 2 === 1) {   // балкон: плита, ограждение
            P.use('concrete'); P.box(2.0, 0.14, 1.0, u, f * fh + 0.62, d / 2 + 0.5, '#8a867e');
            const rc = R() < 0.5 ? '#5a5f66' : wall; P.use(rc === wall ? 'concrete' : 'metal');
            P.box(2.0, 0.9, 0.06, u, f * fh + 0.76, d / 2 + 0.98, rc); for (const s of [-1, 1]) P.box(0.06, 0.9, 1.0, u + s * 0.97, f * fh + 0.76, d / 2 + 0.5, rc);
          }
        } }
      if (R() < 0.6) { P.use('concrete'); P.box(w * 0.22, 2.2, d * 0.28, w * 0.2, h, 0, wall); P.use('metal'); P.box(0.9, 1.8, 0.06, w * 0.2, h, d * 0.14 + 0.02, '#3a3f44'); }   // машинное отделение лифта
      height = h + 1; break;
    }
    case 'gov': {   // административное здание: цоколь, высокие окна, карниз, портик с колоннами и фронтоном, лестница
      const h = 11, wall = '#b9b3a6', light = '#d8d2c4', pw = Math.min(w * 0.55, 12), hc = h - 1.5;
      P.use('concrete'); P.box(w + 0.4, 1.2, d + 0.4, 0, 0, 0, '#9a968e');
      P.use('plaster'); P.box(w, h - 1.2, d, 0, 1.2, 0, wall);
      P.use('concrete'); P.box(w + 0.6, 0.7, d + 0.6, 0, h - 0.7, 0, light); P.box(w + 0.2, 0.22, d + 0.2, 0, 5.6, 0, light);
      for (const [side, len] of [[0, w], [1, w], [2, d], [3, d]]) { const n = Math.max(2, Math.floor(len / 2.6));
        for (let c = 0; c < n; c++) { const u = -len / 2 + (c + 0.5) * len / n; if (side === 0 && Math.abs(u) < pw / 2 + 0.5) continue; for (const y of [2.0, 6.5]) windowAt(P, w, d, side, u, y, 1.2, 2.4, winKind(R) === 1 ? 1 : 0, true, light); } }
      P.use('concrete'); P.box(pw + 1, 0.6, 2.0, 0, 0, d / 2 + 1.0, '#a8a296'); P.box(pw + 1.6, 0.3, 0.8, 0, 0, d / 2 + 2.2, '#9a968e');   // стилобат, ступень
      P.use('metal'); P.box(2.2, 4, 0.1, 0, 1.2, d / 2 + 0.03, '#3a3028');
      P.use('plaster'); for (let c = 0; c < 6; c++) { const x = -pw / 2 + 0.5 + c * (pw - 1) / 5; P.cyl(0.42, hc - 0.6, x, 0.6, d / 2 + 1.3, light, 14, 0.36); P.box(0.95, 0.25, 0.95, x, 0.6, d / 2 + 1.3, '#c4c0b6'); P.box(0.95, 0.3, 0.95, x, hc - 0.3, d / 2 + 1.3, '#c4c0b6'); }
      P.use('concrete'); P.box(pw + 0.8, 0.9, 2.4, 0, hc, d / 2 + 1.0, light);   // антаблемент
      { const tri = new THREE.Shape(); tri.moveTo(-pw / 2 - 0.4, 0); tri.lineTo(pw / 2 + 0.4, 0); tri.lineTo(0, 2.4); tri.closePath();
        const g = new THREE.ExtrudeGeometry(tri, { depth: 2.4, bevelEnabled: false }); g.deleteAttribute('uv'); P.add(g, light, 0, h - 0.6, d / 2 - 0.2); }   // фронтон
      height = h + 1.8; break;
    }
    case 'tower': {   // разрушенная высотка: этажные пояса, сетка окон (часть выбита, копоть), балконы, обломанный верх с арматурой
      const h = 14 + (o.v % 12), fh = 3, wall = rand(['#7a7a7e', '#8a8478', '#6a6e74']), band = C(wall).multiplyScalar(0.72).getStyle(), hb = h - 3, nf = Math.floor(hb / fh);
      P.use('concrete'); P.box(w, hb, d, 0, 0, 0, wall);
      for (let f = 1; f <= nf; f++) P.box(w + 0.12, 0.22, d + 0.12, 0, f * fh - 0.11, 0, band);
      for (const [side, len] of [[0, w], [1, w], [2, d], [3, d]]) { const n = Math.max(2, Math.floor(len / 2.6));
        for (let c = 0; c < n; c++) for (let f = 0; f < nf; f++) {
          const u = -len / 2 + (c + 0.5) * len / n, broken = R() < 0.3;
          windowAt(P, w, d, side, u, f * fh + 0.9, 1.25, 1.45, broken ? 1 : 0, false);
          if (side === 0 && c % 2 === 0 && f > 0 && R() < 0.5) { P.use('concrete'); P.box(1.9, 0.14, 0.9, u, f * fh + 0.6, d / 2 + 0.45, band); P.box(1.9, 0.8, 0.06, u, f * fh + 0.74, d / 2 + 0.88, band); }
        } }
      // обломанный верх: куски последнего этажа разной высоты, перекос плиты, арматура, щебень
      P.use('concrete');
      P.box(w * 0.45, fh * (0.5 + R() * 0.5), d * 0.5, -w * 0.27, hb, -d * 0.25, wall); P.box(w * 0.3, 1 + R() * 2, d * 0.45, w * 0.32, hb, d * 0.22, wall); P.box(w * 0.25, 0.6 + R(), d * 0.3, -w * 0.3, hb, d * 0.3, wall);
      P.add(new THREE.BoxGeometry(w * 0.42, 0.25, d * 0.38), band, w * 0.18, hb + 0.5, -d * 0.24, 0.2, 0.18, -0.12);
      P.use('rust'); for (let i = 0; i < 10; i++) { const L = 0.6 + R() * 1.4; P.add(new THREE.CylinderGeometry(0.03, 0.03, L, 4), '#6b4a32', (R() - 0.5) * w * 0.9, hb + L / 2, (R() - 0.5) * d * 0.9, 0, (R() - 0.5) * 0.6, (R() - 0.5) * 0.6); }
      P.use('concrete'); P.rock(R, w * 0.25, 1.1, d * 0.25, w * 0.1, hb, 0.1 * d, '#6a6a6a');
      height = h; break;
    }
    case 'ruin': {   // руины: стены с рваным верхом и проёмами окон, обрушенная плита, груда обломков, кирпичи
      const brick = R() < 0.5, col = brick ? rand(['#7a3a2a', '#6e3a2c', '#8a4a32']) : rand(['#9a8f80', '#a39a8a', '#8a8070']);
      P.use(brick ? 'brick' : 'plaster');
      for (const [L, cx, cz, ry] of [[w, 0, -d / 2 + 0.25, 0], [d, -w / 2 + 0.25, 0, Math.PI / 2], [w * 0.7, w * 0.15, d / 2 - 0.25, 0], [d * 0.75, w / 2 - 0.25, -d * 0.12, Math.PI / 2]]) {
        // цельная стена с рваным верхом (плавный профиль: пик и спад к краям + выщербины) и вырезанными оконными проёмами
        const n = Math.max(4, Math.round(L / 0.55)), top = 2.6 + R() * 3.2, peak = R() * n, fall = 0.9 + R() * 0.8, hs = [];
        for (let i = 0; i <= n; i++) hs.push(Math.max(0.4, top * Math.max(0.12, 1 - Math.pow(Math.abs(i - peak) / n * fall, 1.3)) + (R() - 0.5) * 0.45));
        const sh = new THREE.Shape(); sh.moveTo(-L / 2, 0); sh.lineTo(L / 2, 0);
        for (let i = n; i >= 0; i--) sh.lineTo(-L / 2 + i * L / n, hs[i]);
        sh.closePath();
        const hAt = u => hs[Math.max(0, Math.min(n, Math.round((u + L / 2) / L * n)))];
        for (let uc = -L / 2 + 1.6; uc < L / 2 - 1.2; uc += 2.6) if (Math.min(hAt(uc - 0.6), hAt(uc), hAt(uc + 0.6)) > 2.8) {
          const hole = new THREE.Path(); hole.moveTo(uc - 0.5, 0.95); hole.lineTo(uc - 0.5, 2.3); hole.lineTo(uc + 0.5, 2.3); hole.lineTo(uc + 0.5, 0.95); hole.closePath(); sh.holes.push(hole); }
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.45, bevelEnabled: false, curveSegments: 1 }); g.deleteAttribute('uv'); g.translate(0, 0, -0.225);
        P.add(g, col, cx, 0, cz, ry);
      }
      P.rock(R, w * 0.3, 1.3, d * 0.26, 0, 0.25, 0, C(col).multiplyScalar(0.85).getStyle());   // груда обломков — закрывает обзор
      P.use('concrete'); P.add(new THREE.BoxGeometry(w * 0.4, 0.3, d * 0.36), '#6a665e', -w * 0.15, 1.1, -d * 0.12, R(), 0.35, 0.1);   // рухнувшее перекрытие
      P.use(brick ? 'brick' : 'concrete'); for (let i = 0; i < 14; i++) P.add(new THREE.BoxGeometry(0.4, 0.14, 0.2), brick ? col : '#8a8070', (R() - 0.5) * w * 0.9, 0.07, (R() - 0.5) * d * 0.9, R() * 6, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4);
      for (let i = 0; i < 5; i++) P.rock(R, 0.7, 0.45, 0.7, (R() - 0.5) * w * 0.7, 0.15, (R() - 0.5) * d * 0.7, col);
      height = 5; break;
    }
    case 'bunker': { P.box(w, 2.6, d, 0, 0, 0, '#7d7d72'); P.box(w * 0.6, 0.3, 0.2, 0, 1.6, d / 2 + 0.05, '#1a1a1a'); P.rock(R, w * 0.55, 1.4, d * 0.55, 0, 2.4, 0, '#5d6a3a'); height = 3.6; break; }
    case 'wall': { P.box(w, 4, d, 0, 0, 0, '#8a867e'); for (let i = -2; i <= 2; i++) P.box(0.4, 4.6, d + 0.3, i * w / 5, 0, 0, '#6a665e'); height = 4.6; break; }
    case 'carwreck': case 'car': {   // легковушка: брошенная на дороге (часть сгоревших, на дисках, без стёкол)
      const c = carModel(R, w, d, { wreck: o.t === 'carwreck' || R() < 0.6, col: o.col });
      P.put(c.P, 0, c.lift, 0, 0, c.lift ? (R() - 0.5) * 0.05 : 0, c.lift ? (R() - 0.5) * 0.04 : 0); height = 1.45; break;
    }
    case 'carstack': {   // штабель сплющенных машин на свалке
      const cw = w / 2 - 0.15, nz = Math.max(1, Math.round(d / 2.1)), cd = d / nz;
      for (let l = 0; l < 3; l++) for (let i = 0; i < 2; i++) for (let j = 0; j < nz; j++) { if (l === 2 && R() < 0.35) continue;
        const c = carModel(R, cw, cd - 0.15, { wreck: true, noWheels: true });
        P.put(c.P, -w / 4 + i * w / 2 + (R() - 0.5) * 0.3, l * 0.86 - 0.17, -d / 2 + (j + 0.5) * cd, (R() < 0.5 ? 0 : Math.PI) + (R() - 0.5) * 0.12, (R() - 0.5) * 0.06, (R() - 0.5) * 0.05, 0.62); }
      height = 2.6; break;
    }
    case 'forest': case 'snowforest': {   // роща елей
      const n = Math.max(3, Math.round(r * 1.6)), snow = o.t === 'snowforest';
      const c1 = snow ? '#3f5a4a' : C(look.grass).multiplyScalar(0.62).getStyle(), c2 = snow ? '#355042' : C(look.grass).multiplyScalar(0.5).lerp(C('#2f4a2a'), 0.3).getStyle();
      for (let i = 0; i < n; i++) { const a = R() * 6.28, dd = Math.sqrt(R()) * r * 0.7, x = Math.cos(a) * dd, z = Math.sin(a) * dd, h = 5.5 + R() * 4.5, cr = Math.min(r - dd, 1.5 + R() * 0.8);
        if (!snow && look.decid && R() < look.decid) leafTree(P, R, x, 0, z, h * 0.85); else P.pine(R, x, 0, z, h, cr, c1, c2, snow); }
      P.use(snow ? 'snow' : 'foliage');
      for (let i = 0; i < 7; i++) { const a = R() * 6.28, dd = r * (0.3 + R() * 0.45); P.rock(R, 0.9 + R() * 0.6, 0.7 + R() * 0.4, 0.9 + R() * 0.6, Math.cos(a) * dd, 0.35, Math.sin(a) * dd, snow ? '#dfe7ee' : C(look.grass).multiplyScalar(0.55).getStyle()); }   // кусты подлеска — закрывают обзор
      height = 8; break;
    }
    case 'cliff': case 'icecliff': case 'lavarock': {   // скальный массив
      const col = o.red ? rand(['#9a4a30', '#a4573a', '#8c4430']) : o.t === 'icecliff' ? '#cfdbe4' : o.t === 'lavarock' ? '#3a302c' : look.granite ? rand(['#8e8b80', '#83806f', '#97948a']) : C(look.ground[1]).lerp(C('#8a7d6c'), 0.45).getStyle(), h = r * (1.1 + R() * 0.7), mesa = look.lift === 'mesas';
      // скальная гряда: основной массив + 2 глыбы помельче
      P.rock(R, r * 0.85, h, r * 0.8, 0, h * 0.42, 0, col, mesa);
      P.rock(R, r * 0.5, h * 0.62, r * 0.48, r * 0.42, h * 0.24, r * 0.32, C(col).multiplyScalar(0.9), mesa);
      P.rock(R, r * 0.42, h * 0.45, r * 0.4, -r * 0.45, h * 0.16, -r * 0.25, C(col).multiplyScalar(1.05), mesa);
      if (o.t === 'icecliff') P.rock(R, r * 0.7, h * 0.18, r * 0.65, 0, h * 0.95, 0, '#f4f8fb');   // снежная шапка
      if (o.t === 'lavarock') P.box(r * 0.8, 0.15, 0.3, 0, 0.1, r * 0.6, '#ff5a1a');
      height = h; break;
    }
    case 'scrap': { P.use('rust'); for (let i = 0; i < 9; i++) { const a = R() * 6.28, dd = R() * r * 0.6, rr = r * (0.3 + R() * 0.3); if (R() < 0.5) P.rock(R, rr, rr * 0.9, rr, Math.cos(a) * dd, rr * 0.6, Math.sin(a) * dd, rand(['#6b4a32', '#5a5048', '#7a5a3a', '#4a4440'])); else P.box(rr * 1.6, rr, rr * 1.2, Math.cos(a) * dd, 0, Math.sin(a) * dd, rand(['#6b4a32', '#8a6a3a', '#4a5560']), R() * 3); } height = r * 1.2; break; }
    case 'hangar': { const g = new THREE.CylinderGeometry(d / 2, d / 2, w, 20, 1, false, 0, Math.PI); P.add(g, '#7a8088', 0, 0, 0, 0, 0, Math.PI / 2); P.box(0.2, d * 0.35, d * 0.7, w / 2, 0, 0, '#3a3f44'); height = d / 2; break; }
    case 'plane': { P.add(new THREE.CylinderGeometry(1, 0.6, w * 0.9, 12), '#6a7058', 0, 1.6, 0, 0, 0, Math.PI / 2); P.box(w * 0.25, 0.25, d, 0, 1.4, 0, '#5a6048'); P.box(1.5, 2.2, 0.2, -w * 0.42, 2, 0, '#5a6048'); height = 3.5; break; }
    case 'derrick': case 'pylon': {   // решётчатая мачта: у антенны — красно-белые секции, площадка, штыри и тарелки, растяжки; у буровой — блок и трос
      const pyl = o.t === 'pylon', h = pyl ? (o.big ? 22 : 16) : 11, b0 = r * 0.42, b1 = pyl ? r * 0.12 : r * 0.16;
      P.use('metal').lattice(h, b0, b1, pyl ? 6 : 4, 0.07, k => pyl ? (k % 2 ? '#b4ada0' : '#8a3a2e') : '#5c5a55');
      P.use('concrete'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.6, 0.35, 0.6, a * b0, 0, b * b0, '#7a776f');   // фундаменты ног
      P.use('metal');
      if (pyl) {
        P.box(b1 * 2 + 0.6, 0.08, b1 * 2 + 0.6, 0, h, 0, '#4a4a48');                                 // площадка
        P.cyl(0.05, 3.2, 0, h, 0, '#3e3e3c', 6); P.cyl(0.12, 0.16, 0, h + 3.2, 0, '#ff2a1a', 8);      // штырь и огонь
        for (let i = 0; i < 3; i++) { const a = i * 2.1; P.beam([Math.cos(a) * 0.2, h + 1 + i * 0.6, Math.sin(a) * 0.2], [Math.cos(a) * 0.9, h + 1 + i * 0.6, Math.sin(a) * 0.9], 0.04, '#3e3e3c'); }   // диполи
        for (let i = 0; i < 2; i++) { const a = 0.6 + i * 2.6, dg = new THREE.SphereGeometry(0.55, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.4);
          P.add(dg, '#c8ccd0', Math.cos(a) * (b1 + 0.45), h * (0.72 + i * 0.12), Math.sin(a) * (b1 + 0.45), -a, Math.PI / 2); }   // тарелки
        for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; P.beam([0, h * 0.8, 0], [Math.cos(a) * r * 1.6, 0.05, Math.sin(a) * r * 1.6], 0.025, '#2a2a28'); }   // растяжки
        if (o.big) {   // ретранслятор: большие тарелки на кронштейнах, площадка обслуживания с перилами, лестница
          for (const [a, k, rr] of [[0.3, 0.7, 1.4], [2.2, 0.62, 1.2], [4.0, 0.78, 1.1], [1.2, 0.5, 1.0]]) { const y = h * k, rb = b0 + (b1 - b0) * k, cx = Math.cos(a) * (rb + 0.9), cz = Math.sin(a) * (rb + 0.9);
            P.beam([Math.cos(a) * rb, y, Math.sin(a) * rb], [cx, y, cz], 0.08, '#3e3e3c'); P.add(new THREE.CylinderGeometry(rr, 0.25, 0.4, 20), '#dcdedc', cx + Math.cos(a) * 0.25, y, cz + Math.sin(a) * 0.25, -a + Math.PI / 2, Math.PI / 2 - 0.15);
            P.beam([cx + Math.cos(a) * 0.3, y, cz + Math.sin(a) * 0.3], [cx + Math.cos(a) * 1.1, y, cz + Math.sin(a) * 1.1], 0.03, '#6a6a66'); }
          const yp = h * 0.42, bp = b0 + (b1 - b0) * 0.42 + 0.6; P.box(bp * 2, 0.08, bp * 2, 0, yp, 0, '#4a4a48');
          for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) P.box(sx ? 0.05 : bp * 2, 0.9, sz ? 0.05 : bp * 2, sx * bp, yp, sz * bp, '#8a2e24');
          for (let k = 0; k < 14; k++) P.box(0.5, 0.04, 0.14, b0 + 0.3, k * yp / 14, -0.4, '#3e3e3c');   // ступени лестницы
        }
      } else {
        P.box(b1 * 2 + 0.4, 0.4, b1 * 2 + 0.4, 0, h, 0, '#4a4844'); P.cyl(0.3, 0.2, 0, h + 0.4, 0, '#2e2c2a', 10); P.beam([0, h + 0.4, 0], [0, 1.2, 0], 0.03, '#1e1e1e');
      }
      P.use(null); height = h + (pyl ? 3.4 : 0.6); break;
    }
    case 'substation': { for (let i = 0; i < 4; i++) P.box(2, 2.6, 2, -w / 3 + (i % 2) * w / 1.6, 0, -d / 4 + (i >> 1) * d / 2, '#7a7f84'); P.box(w, 2.2, 0.08, 0, 0, d / 2, '#5a5a5a'); P.box(w, 2.2, 0.08, 0, 0, -d / 2, '#5a5a5a'); P.box(w * 0.9, 1.2, d * 0.5, 0, 0, 0, '#6a6e72'); height = 3; break; }
    case 'monument': { P.box(r * 1.5, 1.5, r * 1.5, 0, 0, 0, '#8a8478'); P.cyl(r * 0.25, 8, 0, 1.5, 0, '#b0a890', 8, r * 0.08); height = 9.5; break; }
    case 'landmark': height = landmark(P, o, R, look); break;
    /* ---- новогодние арены (2026-12-10, «Снеговик-громила» и «Охрана Деда Мороза», по картинкам tools/art/maps/ny_*.png) ---- */
    case 'xtree': {   // нарядная ёлка: ель в снегу, шары, гирлянда по спирали, звезда; низкая оградка и подарки
      const h = o.hh || 11, rad = r * 0.95, rr = y => Math.max(0.25, rad * (1 - (y - h * 0.12) / (h * 0.9)));
      P.pine(R, 0, 0, 0, h, rad, '#2f5a3c', '#284e34', false);   /* без снежных шапок: игрушки и гирлянда видны */
      const BC = ['#c8262a', '#d8a83a', '#c8262a', '#2a5ac8', '#e0e0e0'];
      for (let i = 0; i < 48; i++) { const y = h * 0.18 + R() * h * 0.66, a = R() * 6.28, q = rr(y) * 0.86; P.add(new THREE.SphereGeometry(0.16 + R() * 0.09, 8, 6), BC[i % 5], Math.cos(a) * q, y, Math.sin(a) * q); }
      for (let i = 0; i < 130; i++) { const t = i / 130, y = h * 0.16 + t * h * 0.7, a = t * 6.283 * 5.5, q = rr(y) * 0.9; P.box(0.13, 0.13, 0.13, Math.cos(a) * q, y, Math.sin(a) * q, XBULB[i % 5]); }
      const sh = new THREE.Shape(); for (let k = 0; k < 10; k++) { const a = k / 10 * 6.2832 + Math.PI / 2, q = k % 2 ? 0.34 : 0.85; if (k) sh.lineTo(Math.cos(a) * q, Math.sin(a) * q); else sh.moveTo(Math.cos(a) * q, Math.sin(a) * q); } sh.closePath();
      const sg = new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: false }); sg.deleteAttribute('uv'); sg.translate(0, 0, -0.1);
      P.add(sg, '#ffd27a', 0, h * 0.93, 0); P.add(sg.clone(), '#ffd27a', 0, h * 0.93, 0, Math.PI / 2);
      if (o.fence) { P.use('wood'); const fr = r + 1.3, n = 20; for (let k = 0; k < n; k++) { if (k % 10 === 7) continue; const a = k / n * 6.2832, a2 = (k + 1) / n * 6.2832;
        P.box(0.12, 0.85, 0.12, Math.cos(a) * fr, 0, Math.sin(a) * fr, '#5a4430'); P.beam([Math.cos(a) * fr, 0.62, Math.sin(a) * fr], [Math.cos(a2) * fr, 0.62, Math.sin(a2) * fr], 0.08, '#6a5236'); P.beam([Math.cos(a) * fr, 0.3, Math.sin(a) * fr], [Math.cos(a2) * fr, 0.3, Math.sin(a2) * fr], 0.07, '#5a4430'); } P.use(null); }
      xGifts(P, R, 0, 0, rad * 0.95, 8);
      height = h + 1.4; break;
    }
    case 'xstall': {   // ярмарочный ларёк: прилавок, стойки, полосатый навес под снегом, лампа и гирлянда по краю, товар
      const h = 2.5; P.use('wood');
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.14, h + (b < 0 ? 0.5 : 0), 0.14, a * (w / 2 - 0.1), 0, b * (d / 2 - 0.1), '#4a3826');
      P.box(w - 0.1, 1.0, 0.5, 0, 0, d / 2 - 0.3, '#6a5236'); P.box(w + 0.1, 0.07, 0.7, 0, 1.0, d / 2 - 0.3, '#7a6040');   // прилавок
      P.box(w - 0.2, h, 0.08, 0, 0, -d / 2 + 0.1, '#5a4430');   // задняя стенка
      for (const sx of [-1, 1]) P.box(0.06, 1.2, d - 0.3, sx * (w / 2 - 0.1), 0, 0, '#5a4430');
      P.use('canvas'); const n = Math.max(4, Math.round(w / 0.5)), L = d + 0.6, ang = 0.32, ye = h + 0.28 - Math.sin(ang) * L / 2, ze = 0.1 + L / 2 * Math.cos(ang);
      for (let k = 0; k < n; k++) P.add(new THREE.BoxGeometry(w / n + 0.01, 0.05, L), k % 2 ? '#e8e0d0' : (o.col || '#b8262a'), -w / 2 + (k + 0.5) * w / n, h + 0.28, 0.1, 0, ang);
      for (let k = 0; k < n; k++) P.add(new THREE.BoxGeometry(w / n + 0.01, 0.32, 0.04), k % 2 ? '#e8e0d0' : (o.col || '#b8262a'), -w / 2 + (k + 0.5) * w / n, ye - 0.14, ze);   // фестон
      P.use('snow'); P.add(new THREE.BoxGeometry(w + 0.1, 0.12, L * 0.9), '#eef3f7', 0, h + 0.38, 0.05, 0, ang);
      P.use(null); P.box(0.3, 0.3, 0.3, 0, h - 0.55, d / 2 - 0.6, '#ffc870');   // лампа под навесом
      for (let k = 0; k < Math.round(w / 0.4); k++) P.box(0.1, 0.1, 0.1, -w / 2 + 0.2 + k * 0.4, ye - 0.36 - 0.06 * Math.abs(Math.sin(k * 0.8)), ze + 0.05, XBULB[k % 5]);
      for (let k = 0; k < 4; k++) crate(P, 0.42, 0.28, 0.32, -w / 2 + 0.5 + k * (w - 1) / 3, 1.07, d / 2 - 0.35, ['#9a3a2a', '#c89a3a', '#5a7a3a', '#8a5a3a'][k], (R() - 0.5) * 0.3);
      height = h + 0.9; break;
    }
    case 'snowwall': {   // снежный вал-укрытие: слежавшиеся комья, за ним — ящики и горки снежков
      P.use('snow'); const n = Math.max(2, Math.round(w / 1.4));
      for (let k = 0; k < n; k++) { const x = -w / 2 + (k + 0.5) * w / n; P.rock(R, w / n * 0.95, 1.15 + R() * 0.25, d * 0.85, x, 0.4, (R() - 0.5) * 0.15, '#e8eef3'); }
      P.use(null); crate(P, 0.8, 0.5, 0.6, -w * 0.25, 0, -d / 2 - 0.6, '#6a5a3a', 0.2);
      xBalls(P, w * 0.2, -d / 2 - 0.7, 3); xBalls(P, -w * 0.42, -d / 2 - 0.5, 2);
      height = 1.2; break;
    }
    /* ---- объекты ручных карт (2026-12-01, гл. 1 м. 1 «Блокпост у моста») ---- */
    case 'tent': {   // армейская палатка: брезент одним профилем (стенки + скаты), вынос крыши по скату, полог входа, окна, печная труба, растяжки
      const hw = 1.35, hr = 3.0, c = o.col || rand(['#5d6a3a', '#56633a', '#626b40']), dk = C(c).multiplyScalar(0.7).getStyle(), rf = C(c).multiplyScalar(0.92).getStyle();
      const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(d / 2, hw); sh.lineTo(0, hr); sh.lineTo(-d / 2, hw); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }); g.deleteAttribute('uv'); g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2);
      P.use('canvas'); P.add(g, c);
      // скаты крыши: лежат прямо на профиле, вынос 0.3 м за стенки и 0.2 м за торцы
      const ang = Math.atan2(hr - hw, d / 2), L = Math.hypot(hr - hw, d / 2), ov = 0.32, sn = Math.sin(ang), cs = Math.cos(ang);
      for (const sg of [-1, 1]) {
        const mz = sg * (d / 4 + ov * cs / 2), my = (hw + hr) / 2 - ov * sn / 2;   // середина ската с выносом
        P.add(new THREE.BoxGeometry(w + 0.4, 0.05, L + ov), rf, 0, my + 0.03 * cs, mz + sg * 0.03 * sn, 0, sg * ang);
        for (let k = 1; k < 5; k++) P.add(new THREE.BoxGeometry(0.05, 0.02, L + ov), dk, -w / 2 + k * w / 5, my + 0.06 * cs, mz + sg * 0.06 * sn, 0, sg * ang);   // швы полотнищ
      }
      P.add(new THREE.BoxGeometry(w + 0.42, 0.08, 0.16), dk, 0, hr + 0.04, 0);   // конёк
      P.use('metal'); for (const sg of [-1, 1]) P.box(0.9, 0.5, 0.02, -w * 0.2, 0.75, sg * (d / 2 + 0.01), sg > 0 ? '#ffc871' : '#6f7a78');   // окна из плёнки (одно светится изнутри)
      P.use('canvas'); P.box(0.04, 1.95, 1.2, w / 2 + 0.015, 0, 0, '#1e2018');   // вход
      P.add(new THREE.CylinderGeometry(0.13, 0.13, 1.25, 8), dk, w / 2 + 0.06, 2.05, 0, 0, Math.PI / 2);   // свёрнутый полог над входом
      P.use('rust'); P.cyl(0.07, 1.1, -w * 0.28, hr - 0.55, d * 0.12, '#4a3a30', 8); P.cyl(0.11, 0.07, -w * 0.28, hr + 0.52, d * 0.12, '#3a2e26', 8);   // печная труба
      for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) for (const sg of [-1, 1]) {   // растяжки от края ската к колышкам
        const ey = hw - ov * sn, ez = sg * (d / 2 + ov * cs);
        P.beam([x, ey, ez], [x, 0.04, sg * (d / 2 + 1.05)], 0.02, '#b8ae8c'); P.use('wood'); P.box(0.05, 0.22, 0.05, x, 0, sg * (d / 2 + 1.05), '#3a2a1a'); P.use('canvas'); }
      crate(P, 0.9, 0.7, 0.8, w / 2 + 0.8, 0, -1.4, '#6a5a3a', 0.2); crate(P, 0.8, 0.6, 0.7, w / 2 + 0.8, 0.7, -1.4, '#5d4f34', -0.1);
      height = hr + 0.5; break;
    }
    case 'cabin': {   // дощатый домик с гербовым полотнищем, железной крышей и ящиками у стены
      const h = 2.8, wc = '#6a5236';
      P.use('wood'); P.box(w, h, d, 0, 0, 0, wc);
      for (let x = -w / 2 + 0.3; x < w / 2; x += 0.34) for (const s of [-1, 1]) P.box(0.035, h, 0.02, x, 0, s * (d / 2 + 0.01), '#4a3a26');
      gableRoof(P, w, d, h, 0.9, wc, 'wood', '#6a4030', 'rust', 0.45);
      windowAt(P, w, d, 0, -w * 0.32, 1.1, 0.9, 0.8, 0, true, '#c8b898'); windowAt(P, w, d, 1, 0, 1.1, 0.9, 0.8, 2, true, '#c8b898');
      P.use('wood'); P.box(0.9, 2.0, 0.1, -w * 0.05, 0, d / 2 + 0.04, '#3a2a1a');
      P.use('canvas'); P.box(2.3, 1.7, 0.04, w * 0.28, 0.85, d / 2 + 0.06, '#3c2c48');   // полотнище со знаком
      P.use('plaster'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.75, 0.13, 0.02), '#e8dcc0', w * 0.28 + s * 0.42, 1.9, d / 2 + 0.09, 0, 0, s * 0.35);
      P.box(0.16, 0.8, 0.02, w * 0.28, 1.25, d / 2 + 0.09, '#e8dcc0'); P.add(new THREE.BoxGeometry(0.3, 0.3, 0.02), '#e8dcc0', w * 0.28, 2.1, d / 2 + 0.09, 0, 0, Math.PI / 4);
      for (let k = 0; k < 3; k++) crate(P, 0.8, 0.6, 0.7, w / 2 + 0.6, k === 2 ? 0.6 : 0, -0.9 + (k % 2) * 0.9, k % 2 ? '#5d4f34' : '#6a5a3a', (R() - 0.5) * 0.3);
      height = h + 0.9; break;
    }
    case 'mast': {   // решётчатая мачта связи: тарелки, панельные антенны, будка у основания
      P.use('metal'); P.lattice(13, 0.9, 0.28, 6, 0.06, k => (k % 2 ? '#b8b8b0' : '#8e8e88'));
      for (const [y, a, s] of [[9.2, 0.4, 0.8], [7.4, 2.6, 0.62]]) { const cx = Math.cos(a) * 0.75, cz = Math.sin(a) * 0.75;
        P.add(new THREE.SphereGeometry(s, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), '#dcdcd4', cx, y, cz, -a + Math.PI / 2, Math.PI / 2, 0); P.beam([cx * 0.4, y, cz * 0.4], [cx, y, cz], 0.06, '#6a6a66'); }
      for (let i = 0; i < 3; i++) { const a = i * 2.09; P.box(0.32, 1.3, 0.12, Math.cos(a) * 0.4, 11.2, Math.sin(a) * 0.4, '#d0d0c8', -a); }
      P.cyl(0.04, 1.6, 0, 13, 0, '#5a5a56', 6); P.box(0.18, 0.18, 0.18, 0, 14.5, 0, '#c83a2a');
      P.box(1.6, 1.8, 1.2, 1.5, 0, 0.9, '#6a6e5a');
      height = 14.6; break;
    }
    case 'wtower': {   // деревянная сторожевая вышка: ноги с раскосами, площадка, будка с крышей, прожектор, лестница
      const hp = 6, s0 = Math.min(w, d) / 2 - 0.15, s1 = 1.1, L = [[-1, -1], [1, -1], [1, 1], [-1, 1]], wd = '#5a4430', dk = '#463524';
      P.use('wood');
      for (const [a, b] of L) P.beam([a * s0, 0, b * s0], [a * s1, hp, b * s1], 0.22, wd);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, A = L[i], B = L[j];
        for (const y of [1.8, 3.9]) { const sa = s0 + (s1 - s0) * y / hp; P.beam([A[0] * sa, y, A[1] * sa], [B[0] * sa, y, B[1] * sa], 0.1, dk); }
        const sm = s0 + (s1 - s0) * 0.5; P.beam([A[0] * s0, 0.2, A[1] * s0], [B[0] * sm, hp * 0.5, B[1] * sm], 0.08, dk); P.beam([B[0] * s0, 0.2, B[1] * s0], [A[0] * sm, hp * 0.5, A[1] * sm], 0.08, dk); }
      P.box(2.9, 0.2, 2.9, 0, hp, 0, wd);
      for (const s of [-1, 1]) { P.box(2.7, 1.0, 0.08, 0, hp + 0.2, s * 1.32, '#6a5236'); P.box(0.08, 1.0, 2.7, s * 1.32, hp + 0.2, 0, '#6a5236'); }
      for (const [a, b] of L) P.box(0.12, 2.3, 0.12, a * 1.28, hp + 0.2, b * 1.28, dk);
      P.use('metal'); P.add(new THREE.ConeGeometry(2.3, 1.0, 4), '#4a4e52', 0, hp + 3.0, 0, Math.PI / 4);
      P.box(0.34, 0.28, 0.34, 1.0, hp + 1.9, 1.0, '#fff0b8');   // прожектор
      P.use('wood'); for (const s of [-0.3, 0.3]) P.beam([s, 0, s0 + 0.6], [s, hp, s1 + 0.05], 0.07, dk);
      for (let k = 1; k < 12; k++) { const t = k / 12; P.box(0.62, 0.05, 0.06, 0, hp * t, s0 + 0.6 + (s1 + 0.05 - s0 - 0.6) * t, dk); }
      height = hp + 3.5; break;
    }
    case 'truck': {   // армейский грузовик (тип «Урал»): рама, капот с решёткой, крылья, кабина со стёклами, бак, запаска, кузов с бортами под тентом на дугах, три оси
      const L = w, Wd = d, col = o.burnt ? rand(['#3e342a', '#46372a', '#352d26']) : o.sand ? rand(['#a68e60', '#ae9868', '#9c8456']) : rand(['#55603a', '#5a6340', '#4e5834']), dk = C(col).multiplyScalar(0.72).getStyle(), lt = C(col).multiplyScalar(1.12).getStyle(), xf = L / 2, Rw = 0.56;
      const AX = [xf - 1.25, -L * 0.13, -L * 0.13 - 1.3];
      P.use('metal'); P.box(L * 0.92, 0.26, Wd * 0.56, -0.15, 0.78, 0, '#24241f');                                   // рама
      P.box(0.22, 0.32, Wd * 0.98, xf - 0.1, 0.72, 0, '#2a2a24'); for (const s2 of [-1, 1]) P.box(0.16, 0.12, 0.12, xf + 0.06, 0.82, s2 * Wd * 0.3, '#7a2a20');   // бампер, крюки
      // капот: низ шире, верх уже; решётка из планок; фары на крыльях
      P.box(1.35, 0.72, Wd * 0.62, xf - 0.85, 1.06, 0, col); P.box(1.3, 0.14, Wd * 0.54, xf - 0.86, 1.78, 0, lt);
      P.box(0.06, 0.66, Wd * 0.5, xf - 0.16, 1.1, 0, '#1c1d18'); for (let k = 0; k < 6; k++) P.box(0.05, 0.6, 0.05, xf - 0.12, 1.12, -Wd * 0.22 + k * Wd * 0.088, dk);
      for (const s2 of [-1, 1]) {
        P.add(new THREE.CylinderGeometry(Rw + 0.14, Rw + 0.14, 0.5, 14, 1, false, Math.PI / 2, Math.PI), col, AX[0], 0.98, s2 * (Wd / 2 - 0.2), 0, Math.PI / 2, 0);   // переднее крыло дугой
        P.box(0.9, 0.08, 0.5, AX[0] - 0.95, 1.0, s2 * (Wd / 2 - 0.2), col);
        P.add(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 12), '#2a2a24', xf - 0.3, 1.38, s2 * (Wd / 2 - 0.22), 0, 0, Math.PI / 2);
        P.add(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), '#f2e8c0', xf - 0.23, 1.38, s2 * (Wd / 2 - 0.22), 0, 0, Math.PI / 2);
      }
      // кабина: корпус, скруглённая крыша, стёкла, двери, зеркала
      const cx = xf - 2.3; P.box(1.5, 1.28, Wd * 0.92, cx, 1.02, 0, col); P.box(1.4, 0.12, Wd * 0.86, cx, 2.3, 0, lt); P.box(1.2, 0.06, Wd * 0.78, cx - 0.04, 2.42, 0, lt);
      for (const s2 of [-1, 1]) P.box(0.05, 0.58, Wd * 0.38, cx + 0.76, 1.66, s2 * Wd * 0.21, '#25303a');      // лобовое — два стекла
      for (const s2 of [-1, 1]) { P.box(0.6, 0.5, 0.04, cx + 0.2, 1.7, s2 * Wd * 0.465, '#25303a'); P.box(0.04, 1.0, 0.05, cx - 0.2, 1.2, s2 * Wd * 0.465, dk); P.box(0.12, 0.05, 0.05, cx + 0.1, 1.5, s2 * Wd * 0.47, '#1c1c18');
        P.beam([cx + 0.75, 1.9, s2 * Wd * 0.46], [cx + 0.95, 1.95, s2 * (Wd * 0.46 + 0.35)], 0.04, '#1c1c18'); P.box(0.06, 0.3, 0.18, cx + 0.95, 1.82, s2 * (Wd * 0.46 + 0.38), '#1c1c18');
        P.box(0.5, 0.08, 0.3, cx + 0.2, 0.86, s2 * (Wd / 2 + 0.05), '#2a2a24'); }                               // подножка
      P.add(new THREE.CylinderGeometry(0.28, 0.28, 1.0, 12), dk, cx - 0.1, 0.95, -(Wd / 2 - 0.1), 0, 0, Math.PI / 2);   // топливный бак
      P.add(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 6), '#2a2622', cx - 0.85, 2.0, Wd * 0.4, 0);            // выхлопная труба
      // запаска за кабиной
      P.use('rubber'); P.add(new THREE.CylinderGeometry(Rw, Rw, 0.36, 18), '#1d1d1b', cx - 0.98, 1.65, 0, 0, 0, Math.PI / 2); P.use('metal'); P.add(new THREE.CylinderGeometry(0.28, 0.28, 0.38, 10), dk, cx - 0.98, 1.65, 0, 0, 0, Math.PI / 2);
      // кузов: пол, борта досками, тент на дугах, задний полог
      const bx = -L * 0.2, bl = L * 0.56; P.use('wood'); P.box(bl, 0.12, Wd, bx, 1.0, 0, '#3a3a2c');
      for (let k = 0; k < 3; k++) for (const s2 of [-1, 1]) P.box(bl, 0.17, 0.06, bx, 1.12 + k * 0.19, s2 * (Wd / 2 - 0.03), k % 2 ? col : dk);
      for (let k = 0; k < 3; k++) P.box(0.06, 0.17, Wd, bx - bl / 2 + 0.03, 1.12 + k * 0.19, 0, k % 2 ? col : dk);
      if (o.logs) {   /* 2026-12-19 «Снабжение»: лесовоз — коники-стойки и штабель брёвен вместо тента */
        P.use('metal'); for (let k = 0; k < 3; k++) for (const s2 of [-1, 1]) P.box(0.12, 1.9, 0.12, bx - bl / 2 + 0.3 + k * (bl - 0.6) / 2, 1.05, s2 * (Wd / 2 - 0.05), '#2a2a24');
        P.use('bark'); const lr = 0.26, rows = [[4, 0], [3, 1], [3, 2], [2, 3]];
        for (const [n, r] of rows) for (let k = 0; k < n; k++) { const z = (k - (n - 1) / 2) * lr * 2.05, y = 1.36 + r * lr * 1.75, x0 = bx - 0.2 + (R() - 0.5) * 0.3, g = new THREE.CylinderGeometry(lr * (0.9 + R() * 0.2), lr, bl + 0.9, 9); g.rotateZ(Math.PI / 2); P.add(g, rand(['#6a5236', '#5e482e', '#735a3c']), x0, y, z);
          for (const e of [-1, 1]) P.add(new THREE.CircleGeometry(lr * 0.92, 9), '#c49a62', x0 + e * ((bl + 0.9) / 2 + 0.01), y, z, e * Math.PI / 2); }
      } else {
      P.use(o.burnt ? 'rust' : 'canvas'); const tc = o.burnt ? '#2e2822' : o.sand ? rand(['#b8a070', '#c0a878', '#ae9466']) : rand(['#6a7044', '#626a3e', '#707450']);
      P.box(bl - 0.05, 0.95, Wd * 0.99, bx, 1.66, 0, tc);
      P.add(new THREE.CylinderGeometry(Wd * 0.495, Wd * 0.495, bl - 0.05, 18, 1, false, 0, Math.PI).scale(0.45, 1, 1), tc, bx, 2.6, 0, 0, 0, Math.PI / 2);   // полукруг сверху (не сбоку), приплюснутый
      for (const e of [-1, 1]) P.add(new THREE.CircleGeometry(Wd * 0.495, 18, 0, Math.PI).scale(1, 0.45, 1), C(tc).multiplyScalar(e < 0 ? 0.82 : 1).getStyle(), bx + e * (bl / 2 - 0.03), 2.6, 0, e * Math.PI / 2);   // торцы тента
      for (let k = 0; k < 5; k++) { const x = bx - bl / 2 + 0.25 + k * (bl - 0.5) / 4;                                 // дуги проступают через тент
        P.add(new THREE.TorusGeometry(Wd * 0.5, 0.035, 4, 14, Math.PI).scale(1, 0.45, 1), C(tc).multiplyScalar(0.8).getStyle(), x, 2.6, 0, Math.PI / 2, 0, 0);
        for (const s2 of [-1, 1]) P.box(0.05, 0.95, 0.02, x, 1.66, s2 * Wd * 0.497, C(tc).multiplyScalar(0.8).getStyle()); }
      P.box(0.03, 1.4, Wd * 0.9, bx - bl / 2 - 0.02, 1.5, 0, C(tc).multiplyScalar(0.82).getStyle());          // задний полог
      }
      for (const s2 of [-1, 1]) { P.use('rubber'); P.box(0.04, 0.4, 0.45, bx - bl / 2 - 0.1, 0.6, s2 * (Wd / 2 - 0.2), '#1a1a18'); P.use('metal'); P.box(0.08, 0.1, 0.16, bx - bl / 2 - 0.02, 1.0, s2 * Wd * 0.4, '#8a2a20'); }   // брызговики, фонари
      // колёса: шина с протектором, диск, ступица
      for (const x of AX) for (const s2 of [-1, 1]) { const z = s2 * (Wd / 2 - 0.2);
        P.use('rubber'); P.add(new THREE.CylinderGeometry(Rw, Rw, 0.42, 20), '#1c1c1a', x, Rw, z, 0, Math.PI / 2);
        for (let k = 0; k < 12; k++) { const t = k * Math.PI / 6; P.add(new THREE.BoxGeometry(0.1, 0.06, 0.44), '#151514', x + Math.cos(t) * (Rw + 0.01), Rw + Math.sin(t) * (Rw + 0.01), z, 0, 0, t + Math.PI / 2); }
        P.use('metal'); P.add(new THREE.CylinderGeometry(0.3, 0.3, 0.44, 12), dk, x, Rw, z, 0, Math.PI / 2); P.add(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 8), '#2a2a24', x, Rw, z, 0, Math.PI / 2); }
      height = 3.2; break;
    }
    case 'booth': {   // будка охраны: бетонный низ, ленточное остекление, плоская крыша с красной полосой
      P.use('plaster'); P.box(w, 1.0, d, 0, 0, 0, '#b0a894');
      P.use('metal'); P.box(w - 0.08, 0.95, d - 0.08, 0, 1.0, 0, '#3a4854');
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.12, 1.0, 0.12, a * (w / 2 - 0.06), 1.0, b * (d / 2 - 0.06), '#8a867e');
      P.use('concrete'); P.box(w + 0.4, 0.2, d + 0.4, 0, 1.95, 0, '#6a665e'); P.box(w + 0.42, 0.12, d + 0.42, 0, 2.15, 0, '#a83a2a');
      P.box(0.3, 0.2, 0.25, w / 2 - 0.3, 2.27, d / 2 - 0.2, '#fff0b8');
      height = 2.4; break;
    }
    case 'platetruck': {   // тягач-плитовоз (тип КамАЗ): плоская кабина, длинная платформа со стойками, штабель бронеплит, две плиты прислонены; burnt — обгоревший
      const L = w, Wd = d, B2 = !!o.burnt, col = B2 ? rand(['#4a3a2e', '#3e3228', '#55402e']) : '#5a6340', dk = C(col).multiplyScalar(0.7).getStyle(), xf = L / 2, Rw = 0.58, gl = B2 ? '#0e0d0c' : '#25303a';
      P.use(B2 ? 'rust' : 'metal'); P.box(L * 0.95, 0.3, Wd * 0.56, -0.2, 0.8, 0, '#22201c');
      const cx = xf - 1.15; P.box(2.1, 1.75, Wd * 0.96, cx, 1.05, 0, col); P.box(2.0, 0.1, Wd * 0.9, cx, 2.8, 0, dk);   // кабина
      P.box(0.05, 0.75, Wd * 0.84, xf - 0.08, 1.95, 0, gl); for (const s2 of [-1, 1]) { P.box(0.9, 0.6, 0.04, cx + 0.1, 2.0, s2 * Wd * 0.485, gl); P.box(0.12, 0.3, 0.06, xf + 0.02, 2.4, s2 * (Wd * 0.5 + 0.12), '#1c1c18'); }
      P.box(0.16, 0.45, Wd, xf + 0.02, 0.7, 0, '#1e1c18'); P.box(0.05, 0.4, Wd * 0.7, xf + 0.06, 1.15, 0, '#151412');   // бампер, решётка
      for (const s2 of [-1, 1]) P.box(0.06, 0.16, 0.3, xf + 0.06, 0.95, s2 * Wd * 0.38, B2 ? '#2a2a28' : '#e8e4c8');
      const bx = -L * 0.2, bl = L * 0.6; P.use(B2 ? 'rust' : 'wood'); P.box(bl, 0.16, Wd, bx, 1.15, 0, B2 ? '#3a2e26' : '#4a3c2c');
      for (let k = 0; k <= 4; k++) for (const s2 of [-1, 1]) P.box(0.1, 0.9, 0.1, bx - bl / 2 + 0.1 + k * (bl - 0.2) / 4, 1.3, s2 * (Wd / 2 - 0.05), '#2e2620');   // стойки
      P.use('rust'); const pc = ['#5c5248', '#4e463e', '#6a5a4a'];
      for (let k = 0; k < 7; k++) P.box(bl * 0.62, 0.11, Wd * 0.86, bx - bl * 0.17 + (R() - 0.5) * 0.08, 1.31 + k * 0.12, (R() - 0.5) * 0.06, pc[k % 3], (R() - 0.5) * 0.04);   // штабель плит
      for (let k = 0; k < 2; k++) { const px = bx + bl * 0.28 + k * 0.32; P.add(new THREE.BoxGeometry(0.09, 2.3, Wd * 0.9), pc[k + 1], px, 2.3, 0, 0, 0, 0.32 + k * 0.08);   // прислонённые плиты
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) P.add(new THREE.BoxGeometry(0.03, 0.06, 0.06), '#2e2a26', px + 0.06, 1.55 + i * 0.5, -Wd * 0.33 + j * Wd * 0.33, 0, 0, 0.32 + k * 0.08); }
      for (const x of [xf - 1.3, -L * 0.12, -L * 0.12 - 1.3, -L * 0.12 - 2.6]) for (const s2 of [-1, 1]) { const z = s2 * (Wd / 2 - 0.22);
        P.use('rubber'); P.add(new THREE.CylinderGeometry(Rw, Rw, 0.44, 18), B2 ? '#141312' : '#1c1c1a', x, Rw, z, 0, Math.PI / 2);
        P.use('metal'); P.add(new THREE.CylinderGeometry(0.3, 0.3, 0.46, 10), B2 ? '#3a2a22' : dk, x, Rw, z, 0, Math.PI / 2); }
      if (B2) for (let k = 0; k < 6; k++) P.box(0.3 + R() * 0.5, 0.06, 0.3 + R() * 0.4, (R() - 0.5) * L, 0.02, (R() - 0.5) * (Wd + 3), '#1c1a18', R() * 3);   // гарь и обломки вокруг
      height = 3.6; break; }
    case 'plates': {   // бронеплиты, сброшенные в кювет: две клёпаные плиты, одна прислонена к другой
      P.use('rust'); const pc = rand(['#5c5248', '#544a40', '#665646']);
      P.add(new THREE.BoxGeometry(w, 0.1, d), pc, 0, 0.12, 0, 0, 0, 0.08);
      P.add(new THREE.BoxGeometry(w * 0.9, 0.1, d * 0.95), C(pc).multiplyScalar(0.9).getStyle(), w * 0.12, 0.55, 0.15, 0.2, 0.42, 0);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) P.box(0.07, 0.04, 0.07, -w / 2 + 0.3 + i * (w - 0.6) / 3, 0.17, -d / 2 + 0.3 + j * (d - 0.6) / 2, '#2e2a26');
      height = 1.2; break; }
    case 'woodfence': {   // изгородь поля: столбы и две жерди (немного вкривь)
      P.use('wood'); const nP = Math.max(2, Math.round(w / 2.2));
      for (let k = 0; k <= nP; k++) { const x = -w / 2 + k * w / nP; P.add(new THREE.BoxGeometry(0.12, 1.25, 0.12), k % 2 ? '#6e5c44' : '#625238', x, 0.6, 0, 0, (R() - 0.5) * 0.08, (R() - 0.5) * 0.08); }
      for (const y of [0.5, 1.0]) P.add(new THREE.BoxGeometry(w, 0.08, 0.06), '#7a6648', 0, y + (R() - 0.5) * 0.06, 0.07, 0, 0, (R() - 0.5) * 0.03);
      height = 1.25; break; }
    case 'gstation': {   // здание АЗС: цоколь, штукатурка с грязью и потёками, витрины в рамах (часть выбита/заколочена), гаражный бокс, карниз, мох, лоза, кондиционеры
      const H2 = 3.7, wc = '#c4baa8', grime = '#9e9482', W2 = w / 2, D2 = d / 2, glassL = '#e8b868', glassD = '#262a2c';
      P.use('concrete'); P.box(w + 0.16, 0.45, d + 0.16, 0, 0, 0, '#7a766c');
      P.use('plaster'); P.box(w, H2 - 0.45, d, 0, 0.45, 0, wc); P.box(w + 0.04, 0.75, d + 0.04, 0, 0.45, 0, grime);   // стены, грязь по низу
      for (let x = -W2 + 3; x < W2 - 0.5; x += 3) for (const s2 of [-1, 1]) P.box(0.06, H2 - 0.5, 0.03, x, 0.45, s2 * (D2 + 0.02), '#8e8676');   // швы панелей
      for (let k = 0; k < 14; k++) { const s2 = R() < 0.6 ? 1 : -1, x = (R() - 0.5) * (w - 0.6), hh = 0.6 + R() * 1.8; P.box(0.08 + R() * 0.12, hh, 0.02, x, H2 - hh, s2 * (D2 + 0.025), R() < 0.5 ? '#8a7e6a' : '#7a6a58'); }   // потёки из-под карниза
      // фасад (+z): гаражный бокс слева, витрины, дверь
      const gx = -W2 + 1.9; P.use('metal');
      P.box(3.0, 0.5, 0.25, gx, 2.75, D2 + 0.1, '#8a8478'); for (let k = 0; k < 4; k++) P.box(2.9, 0.1, 0.12, gx, 2.8 + k * 0.11, D2 + 0.2, '#9a968c');   // поднятая штора
      P.box(2.8, 2.7, 0.05, gx, 0.05, D2 - 0.6, '#3a3024'); P.box(2.4, 0.8, 0.05, gx, 1.8, D2 - 0.55, '#e0a050');   // глубина бокса и свет
      P.use('wood'); for (let k = 0; k < 3; k++) { P.box(0.9, 0.08, 0.5, gx - 0.8, 0.4 + k * 0.6, D2 - 0.35, '#5a4430'); P.box(0.35, 0.3, 0.3, gx - 0.8 + (k - 1) * 0.25, 0.48 + k * 0.6, D2 - 0.35, '#6a5a3a'); }
      P.use('metal'); P.cyl(0.3, 0.9, gx + 0.8, 0.05, D2 - 0.3, '#4a5a3a', 10); P.cyl(0.3, 0.9, gx + 0.8, 0.95, D2 - 0.3, '#7a3a26', 10);
      const wx0 = gx + 2.0, nWin = Math.max(2, Math.floor((W2 - 0.6 - wx0) / 1.7));
      for (let i = 0; i < nWin; i++) { const x = wx0 + 0.85 + i * 1.7, door = i === 1, broken = !door && R() < 0.3, board = !door && !broken && R() < 0.25, y0 = door ? 0.45 : 0.95, hh = door ? 2.35 : 1.85;
        P.use('metal'); P.box(1.6, 0.1, 0.14, x, y0 - 0.1, D2 + 0.05, '#4a4a46'); P.box(1.6, 0.1, 0.14, x, y0 + hh, D2 + 0.05, '#4a4a46'); for (const sx of [-1, 1]) P.box(0.08, hh, 0.14, x + sx * 0.78, y0, D2 + 0.05, '#4a4a46');
        P.box(0.05, hh, 0.1, x, y0, D2 + 0.05, '#4a4a46');
        if (board) { P.use('wood'); P.box(1.5, hh, 0.04, x, y0, D2 + 0.02, '#3a3026'); for (let k = 0; k < 4; k++) P.add(new THREE.BoxGeometry(1.7, 0.2, 0.05), ['#7a6248', '#6a5440', '#846a4e'][k % 3], x, y0 + 0.3 + k * 0.42, D2 + 0.12, 0, 0, (R() - 0.5) * 0.12); }
        else { P.use('metal'); P.box(1.5, hh, 0.03, x, y0, D2 + 0.02, broken ? '#141414' : (R() < 0.55 || door) ? glassL : glassD);
          if (broken) for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(0.3 + R() * 0.3, 0.4 + R() * 0.4, 0.02), '#5a6468', x + (R() - 0.5) * 1.1, y0 + 0.2 + R() * 1.2, D2 + 0.04, 0, 0, R() * 3); } }   // осколки
      P.use('metal'); P.box(2.0, 0.6, 0.2, wx0 + 3.4, H2 - 0.9, D2 + 0.12, '#9a2a24'); P.box(1.7, 0.36, 0.21, wx0 + 3.4, H2 - 0.78, D2 + 0.13, '#efe4c8');   // световой короб
      // бок и тыл: маленькие окна с решётками, трубы, электрощит
      for (const sx of [-1, 1]) { P.box(0.05, 0.9, 1.2, sx * (W2 + 0.02), 1.6, 0, glassD); for (let k = 0; k < 4; k++) P.box(0.08, 0.95, 0.04, sx * (W2 + 0.06), 1.58, -0.45 + k * 0.3, '#3a3a38'); }
      for (let i = 0; i < 3; i++) { const x = -W2 + 2 + i * (w - 4) / 2; P.box(1.0, 0.7, 0.05, x, 1.8, -D2 - 0.02, glassD); for (let k = 0; k < 4; k++) P.box(0.04, 0.75, 0.08, x - 0.38 + k * 0.25, 1.78, -D2 - 0.06, '#3a3a38'); }
      P.cyl(0.07, H2 + 0.6, W2 - 0.3, 0, -D2 - 0.12, '#5a5a56', 8); P.box(0.6, 0.8, 0.2, W2 - 1.2, 1.2, -D2 - 0.1, '#6a6e66');
      // карниз: глубокий, белый с красной полосой, ржавые потёки
      P.use('plaster'); for (const s2 of [-1, 1]) { P.box(w + 0.6, 0.75, 0.3, 0, H2, s2 * (D2 + 0.15), '#ddd6c6'); P.box(w + 0.62, 0.2, 0.31, 0, H2 + 0.25, s2 * (D2 + 0.15), '#a02c24'); }
      for (const sx of [-1, 1]) { P.box(0.3, 0.75, d + 0.6, sx * (W2 + 0.15), H2, 0, '#ddd6c6'); P.box(0.31, 0.2, d + 0.62, sx * (W2 + 0.15), H2 + 0.25, 0, '#a02c24'); }
      for (let k = 0; k < 10; k++) P.box(0.12, 0.3 + R() * 0.4, 0.02, (R() - 0.5) * w, H2 + 0.05, D2 + 0.31, '#8a5a3a');
      P.use('concrete'); P.box(w, 0.15, d, 0, H2 + 0.55, 0, '#8e887c');   // крыша
      P.use('foliage'); for (let k = 0; k < 16; k++) P.rock(R, 0.4 + R() * 0.9, 0.06 + R() * 0.06, 0.4 + R() * 0.7, (R() - 0.5) * (w - 1), H2 + 0.72, (R() - 0.5) * (d - 1), R() < 0.5 ? '#56682c' : '#6a7a34', false, 1);   // мох пятнами
      P.use('metal'); for (const [x, z] of [[-w * 0.28, -d * 0.12], [w * 0.12, -d * 0.18]]) { P.box(1.3, 0.95, 1.0, x, H2 + 0.7, z, '#b0b2ac'); P.add(new THREE.CylinderGeometry(0.4, 0.4, 0.06, 16), '#2e3032', x, H2 + 1.66, z);
        for (let k = 0; k < 5; k++) P.box(0.8, 0.02, 0.03, x, H2 + 1.7, z - 0.32 + k * 0.16, '#5a5c5a'); P.box(0.25, 0.25, 1.4, x + 0.75, H2 + 0.75, z, '#8a8c88'); }
      P.cyl(0.12, 1.1, w * 0.35, H2 + 0.7, d * 0.2, '#6a6a66', 8); P.cyl(0.03, 2.4, -w * 0.4, H2 + 0.7, d * 0.25, '#3a3a38', 5);   // вентиляция, антенна
      // лоза: снизу вверх по фасаду и свисая с карниза — облачка листвы вдоль извилистых плетей
      P.use('foliage'); const LV = ['#3e5a24', '#4e6a2a', '#5a7430', '#46622a'];
      for (let v = 0; v < 9; v++) { const s2 = v < 6 ? 1 : -1, sx2 = v === 8 ? 1 : 0; let x = (R() - 0.5) * (w - 1), y = v % 2 ? H2 + 0.3 : 0.2; const up = v % 2 ? -1 : 1, len = 1.4 + R() * 2.2;
        for (let k = 0; k < 14; k++) { x += (R() - 0.5) * 0.35; y += up * len / 14; const sz = 0.16 + R() * 0.16;
          if (sx2) P.rock(R, 0.1, sz, sz * 1.2, W2 + 0.12, y, (R() - 0.5) * d * 0.7, LV[(R() * 4) | 0], false, 1);
          else P.rock(R, sz * 1.2, sz, 0.12, x, y, s2 * (D2 + 0.1), LV[(R() * 4) | 0], false, 1); } }
      P.use('metal'); for (let k = 0; k < 3; k++) P.box(0.55, 0.9 + R() * 0.3, 0.55, W2 - 1 - k * 0.7, 0, D2 + 0.6, k % 2 ? '#3a5a34' : '#46603a');
      height = H2 + 1; break; }
    case 'rustshed': {   // ржавая пристройка: стены из штукатурки, открытый фасад, гофрированная крыша скатом, внутри ящики и бочки, лампа
      const H2 = 2.8, W2 = w / 2, D2 = d / 2;
      P.use('plaster'); P.box(w, H2, 0.2, 0, 0, -D2, '#b0a690'); for (const sx of [-1, 1]) P.box(0.2, H2, d, sx * W2, 0, 0, '#a89e88'); P.box(w, 0.6, 0.22, 0, 0, -D2, '#8a8070');
      P.use('metal'); for (const sx of [-1, 1]) P.box(0.14, H2 + 0.3, 0.14, sx * (W2 - 0.1), 0, D2, '#4a3a30');
      const tilt = 0.18, rl = d + 0.8, ry2 = H2 + 0.25;
      P.use('rust'); P.add(new THREE.BoxGeometry(w + 0.6, 0.04, rl), '#8a4a2c', 0, ry2, 0.2, 0, tilt, 0);
      for (let k = 0; k <= Math.round((w + 0.5) / 0.2); k++) P.add(new THREE.CylinderGeometry(0.03, 0.03, rl, 5), k % 4 ? '#7a4226' : '#a0603a', -W2 - 0.25 + k * 0.2, ry2 + 0.03, 0.2, 0, Math.PI / 2 + tilt, 0);
      for (let k = 0; k < 6; k++) P.add(new THREE.BoxGeometry(0.5 + R() * 0.6, 0.05, 0.6 + R() * 0.8), R() < 0.5 ? '#5a2e1a' : '#b06a40', (R() - 0.5) * w, ry2 + 0.06, (R() - 0.5) * d * 0.8, 0, tilt, 0);   // пятна ржавчины
      P.use('wood'); for (let k = 0; k < 4; k++) P.box(0.8, 0.6, 0.6, -W2 + 0.8 + (k % 2) * 0.9, (k > 1 ? 0.6 : 0), -D2 + 0.6, k % 2 ? '#4e5a3a' : '#6a5236');
      P.use('metal'); P.cyl(0.3, 0.9, W2 - 0.7, 0, -D2 + 0.6, '#3e5a34', 10); P.cyl(0.3, 0.9, W2 - 1.4, 0, -D2 + 0.6, '#7a3a26', 10); P.box(0.3, 0.2, 0.3, 0, H2 - 0.3, -D2 + 0.4, '#ffd890');
      height = H2 + 0.4; break; }
    case 'pumps': {   // островок с двумя колонками: бордюр в жёлто-чёрную полосу, корпус с табло, шланги петлёй, пистолеты в держателях, отбойные столбики
      P.use('concrete'); P.box(w, 0.22, d, 0, 0, 0, '#9a968c'); for (let x = -w / 2; x < w / 2 - 0.01; x += 0.5) for (const s2 of [-1, 1]) P.box(0.25, 0.2, 0.04, x + 0.125, 0.02, s2 * (d / 2 + 0.01), Math.round((x + w) * 2) % 2 ? '#d8c040' : '#2a2a28');
      P.use('metal'); for (const sx of [-1, 1]) { P.cyl(0.08, 1.0, sx * (w / 2 - 0.2), 0.22, 0, '#d8c040', 8); P.box(0.17, 0.12, 0.17, sx * (w / 2 - 0.2), 0.7, 0, '#2a2a28'); }
      for (const x of [-w * 0.22, w * 0.22]) { P.box(0.8, 1.6, 0.56, x, 0.22, 0, '#a8302a'); P.box(0.82, 0.25, 0.58, x, 0.22, 0, '#5a5650');
        for (const s2 of [-1, 1]) { P.box(0.6, 0.42, 0.03, x, 1.2, s2 * 0.29, '#1e2224'); P.box(0.5, 0.16, 0.035, x, 1.38, s2 * 0.29, '#f0c870'); P.box(0.14, 0.24, 0.05, x - 0.24, 0.9, s2 * 0.3, '#2a2a28'); }
        P.box(0.9, 0.28, 0.6, x, 1.82, 0, '#e8e2d4'); P.box(0.92, 0.08, 0.62, x, 1.82, 0, '#a02c24');
        for (const s2 of [-1, 1]) { P.add(new THREE.TorusGeometry(0.32, 0.025, 5, 14, Math.PI * 1.3), '#141414', x + 0.42, 0.95, s2 * 0.22, Math.PI / 2, 0, -0.3); P.box(0.08, 0.2, 0.06, x - 0.24, 0.8, s2 * 0.33, '#333'); }
        for (let k = 0; k < 3; k++) P.box(0.1 + R() * 0.15, 0.4 + R() * 0.5, 0.02, x + (R() - 0.5) * 0.6, 0.3, 0.29, '#6a3a26'); }   // ржавые потёки
      height = 2.2; break; }
    case 'tankpen': {   // ржавая цистерна на опорах в загородке из прутьев
      P.use('rust'); const L = w * 0.62, r = Math.min(d * 0.3, 1.5);
      P.add(new THREE.CylinderGeometry(r, r, L, 18), '#7a4a2c', 0, r + 0.6, 0, 0, 0, Math.PI / 2); for (const s2 of [-1, 1]) P.add(new THREE.SphereGeometry(r, 14, 8, 0, 6.28, 0, Math.PI / 2), '#6e4228', s2 * L / 2, r + 0.6, 0, 0, 0, -s2 * Math.PI / 2);
      for (const x of [-L * 0.3, L * 0.3]) P.box(0.4, r + 0.6, r * 1.6, x, 0, 0, '#4a3a30'); P.cyl(0.35, 0.4, 0, r * 2 + 0.55, 0, '#5a3a24', 10);
      for (let k = 0; k < 3; k++) P.add(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.1, 18), '#5a3622', -L / 3 + k * L / 3, r + 0.6, 0, 0, 0, Math.PI / 2);
      P.use('metal'); for (const s2 of [-1, 1]) { for (let x = -w / 2; x <= w / 2 + 0.01; x += 0.35) { P.box(0.04, 1.6, 0.04, x, 0, s2 * d / 2, '#2e2e2c'); } P.box(w, 0.06, 0.06, 0, 1.55, s2 * d / 2, '#2e2e2c'); }
      for (const s2 of [-1, 1]) { for (let z = -d / 2; z <= d / 2 + 0.01; z += 0.35) P.box(0.04, 1.6, 0.04, s2 * w / 2, 0, z, '#2e2e2c'); P.box(0.06, 0.06, d, s2 * w / 2, 1.55, 0, '#2e2e2c'); }
      P.box(1.4, 0.9, 1.0, w * 0.32, 0, d * 0.25, '#5a5448'); height = r * 2 + 0.9; break; }
    case 'dugout': {   // блиндаж: земляной холм с травой, бревенчатая стенка и накат, тёмный вход со светом, ящики у входа
      P.use('foliage'); P.rock(R, w * 0.62, 1.6, d * 0.62, 0, 0.1, -0.5, '#566234', false, 1); P.rock(R, w * 0.5, 1.2, d * 0.4, w * 0.15, 0.6, -1.0, '#5e6a38', false, 1);
      P.use('wood'); for (let k = 0; k < 5; k++) P.add(new THREE.CylinderGeometry(0.17, 0.17, w * 0.78, 8), ['#6a5236', '#5e4a30', '#735a3c'][k % 3], 0, 0.22 + k * 0.33, d / 2 - 0.45, 0, 0, Math.PI / 2);
      for (let k = 0; k < 9; k++) P.add(new THREE.CylinderGeometry(0.16, 0.16, d * 0.55, 8), ['#5e4a30', '#6a5236', '#54422c'][k % 3], -w * 0.4 + k * w * 0.8 / 8, 1.55, d * 0.18, 0, Math.PI / 2, 0);
      P.add(new THREE.BoxGeometry(1.5, 1.6, 0.12), '#14100c', 0, 0.8, d / 2 - 0.25); P.box(1.0, 0.7, 0.05, 0, 0.5, d / 2 - 0.3, '#ffc870');
      for (const sx of [-1, 1]) P.box(0.2, 1.75, 0.2, sx * 0.85, 0, d / 2 - 0.2, '#4a3826'); P.box(2.0, 0.2, 0.24, 0, 1.7, d / 2 - 0.2, '#4a3826');
      P.box(0.9, 0.6, 0.6, w * 0.3, 0, d / 2 + 0.3, '#4e5a3a'); P.box(0.8, 0.5, 0.55, w * 0.3, 0.6, d / 2 + 0.3, '#5a6a3a'); P.use('canvas'); P.box(1.2, 0.4, 0.8, -w * 0.3, 0, d / 2 + 0.3, '#5a6040');
      height = 2.4; break; }
    case 'mgnest': {   // пулемётное гнездо: кольцо мешков в два ряда (проход сзади), пулемёт на треноге, коробки с лентой
      P.use('canvas'); const rr = Math.min(w, d) / 2 - 0.3, BC = ['#b0a07a', '#a69672', '#bba985', '#9e8e68'];
      for (let row = 0; row < 3; row++) for (let k = 0; k < 16; k++) { if (k >= 6 && k <= 9) continue; const a = (k + (row % 2) * 0.5) / 16 * 6.28; P.add(new THREE.SphereGeometry(0.44, 8, 5).scale(1.15, 0.5, 0.75), BC[(k + row) % 4], Math.sin(a) * rr, 0.22 + row * 0.33, Math.cos(a) * rr, a); }
      P.use('metal'); for (let k = 0; k < 3; k++) { const a = k / 3 * 6.28; P.beam([0, 0.9, 0.2], [Math.cos(a) * 0.45, 0, 0.2 + Math.sin(a) * 0.45], 0.035, '#2a2a28'); }
      P.box(0.22, 0.22, 0.7, 0, 0.88, 0.25, '#30302c'); P.add(new THREE.CylinderGeometry(0.045, 0.045, 1.3, 8), '#222220', 0, 1.0, 1.1, 0, Math.PI / 2, 0); P.add(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 8), '#3a3a36', 0, 1.0, 0.7, 0, Math.PI / 2, 0);
      P.box(0.4, 0.3, 0.25, 0.6, 0, -0.3, '#4e5a3a'); P.box(0.4, 0.3, 0.25, -0.6, 0, -0.4, '#4e5a3a');
      height = 1.3; break; }
    case 'pillbox': {   // дот: бетон со скосами, амбразура, сколы и выбоины, мох и плющ, земляная обсыпка сзади
      P.use('concrete'); P.box(w, 2.2, d, 0, 0, 0, '#8e8a80'); P.add(new THREE.BoxGeometry(w + 0.3, 0.35, d + 0.3), '#7e7a70', 0, 2.3, 0);
      P.add(new THREE.BoxGeometry(w * 0.7, 0.32, 0.4), '#121212', 0, 1.35, d / 2 + 0.02); P.add(new THREE.BoxGeometry(w * 0.82, 0.12, 0.5), '#7a766c', 0, 1.12, d / 2 + 0.12);
      for (let k = 0; k < 14; k++) { const sx = R() < 0.5 ? -1 : 1, face = R() < 0.6; P.box(0.2 + R() * 0.35, 0.15 + R() * 0.25, 0.05, face ? (R() - 0.5) * w * 0.9 : sx * (w / 2 + 0.01), 0.3 + R() * 1.7, face ? d / 2 + 0.02 : (R() - 0.5) * d * 0.8, '#5e5a52'); }
      P.use('foliage'); for (let k = 0; k < 10; k++) P.rock(R, 0.4 + R() * 0.5, 0.15, 0.4 + R() * 0.4, (R() - 0.5) * w, 2.5, (R() - 0.5) * d, R() < 0.5 ? '#56682c' : '#6a6a34', false, 1);
      for (let k = 0; k < 14; k++) P.rock(R, 0.18, 0.22, 0.1, (R() - 0.5) * w * 0.9, 0.3 + R() * 1.9, d / 2 + 0.08, ['#4e6228', '#5e6e2e', '#6a5a2a'][k % 3], false, 1);
      P.use('rock'); P.rock(R, w * 0.62, 1.3, d * 0.5, 0, 0, -d * 0.55, '#6a6044', false, 1);
      height = 2.7; break; }
    case 'apcwreck': {   // подбитый 8-колёсный БТР: корпус со скосами, башенка, обгорелая ржавчина, колёса (часть сорвана), обломки вокруг
      P.use('rust'); P.box(w * 0.9, 1.1, d * 0.85, 0, 0.75, 0, '#5a4030'); P.add(new THREE.BoxGeometry(w * 0.9, 0.5, d * 0.7), '#4e3828', 0, 2.05, 0); P.add(new THREE.BoxGeometry(w * 0.25, 0.9, d * 0.8), '#6a4a34', w * 0.42, 1.25, 0, 0, 0, 0.5);
      P.add(new THREE.CylinderGeometry(0.55, 0.65, 0.5, 10), '#3e2e22', -w * 0.05, 2.5, 0); P.add(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), '#2a2420', -w * 0.05 + 0.8, 2.6, 0, 0, 0, Math.PI / 2 - 0.2);
      for (let k = 0; k < 12; k++) P.box(0.3 + R() * 0.6, 0.2 + R() * 0.4, 0.05, (R() - 0.5) * w * 0.8, 0.9 + R() * 1.2, (R() < 0.5 ? -1 : 1) * (d * 0.425 + 0.01), R() < 0.5 ? '#2a201a' : '#7a5236');
      P.use('rubber'); for (let k = 0; k < 4; k++) for (const s2 of [-1, 1]) { if (k === 1 && s2 > 0) continue; P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12), '#1c1c1c', -w * 0.36 + k * w * 0.24, 0.55, s2 * d * 0.45, 0, Math.PI / 2, 0); }
      P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12), '#1c1c1c', w * 0.1, 0.2, d * 0.9, 0, 0, 0.1);   // сорванное колесо
      P.use('rust'); for (let k = 0; k < 8; k++) P.add(new THREE.BoxGeometry(0.4 + R() * 0.8, 0.05, 0.3 + R() * 0.6), R() < 0.5 ? '#4a3626' : '#6a4a32', (R() - 0.5) * w * 1.6, 0.04, (R() - 0.5) * d * 2.2, R() * 6);
      height = 2.8; break; }
    case 'basewall': {   // стена базы: бетонные секции с контрфорсами, пятна, спираль колючки поверху
      const H2 = 3.4; P.use('concrete'); P.box(w, H2, d * 0.6, 0, 0, 0, '#8a867c'); for (let x = -w / 2; x <= w / 2 + 0.01; x += 3) P.box(0.5, H2 + 0.2, d * 0.6 + 0.5, x, 0, -0.1, '#7a766e');
      for (let k = 0; k < Math.round(w); k++) P.box(0.4 + R() * 1.2, 0.3 + R() * 1.3, 0.04, (R() - 0.5) * w, R() * 2.6, d * 0.3 + 0.01, R() < 0.5 ? '#6e6a60' : '#5e5a52');
      const pts = []; for (let t = 0; t <= w * 5; t++) { const a = t / 5 * Math.PI * 2 * 0.55; pts.push(new THREE.Vector3(-w / 2 + t / 5, H2 + 0.35 + Math.sin(a) * 0.3, Math.cos(a) * 0.3)); }
      P.use('metal'); P.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.014, 3, false), '#5a5650');
      height = H2 + 0.6; break; }
    case 'qhangar': {   // арочный ангар-склад (полукруглая крыша из гофролиста): рёбра, торцы, открытые раздвижные ворота (+z), внутри свет и штабели ящиков, вытяжки на крыше
      const r = w / 2, L = d, MG = '#6a7078', MD = '#4e545c';
      P.use('metal'); const roof = new THREE.CylinderGeometry(r, r, L, 30, 1, true, -Math.PI / 2, Math.PI);
      P.add(roof, MG, 0, 0, 0, 0, -Math.PI / 2, 0); P.add(roof.clone().scale(-0.985, 1, 0.985), '#3a3e42', 0, 0, 0, 0, -Math.PI / 2, 0);   // снаружи и изнутри
      for (let z = -L / 2 + 0.3; z <= L / 2 - 0.2; z += 0.55) P.add(new THREE.TorusGeometry(r + 0.02, z % 2.2 < 0.6 ? 0.07 : 0.025, 4, 26, Math.PI), z % 2.2 < 0.6 ? MD : '#5c626a', 0, 0, z);   // рёбра и гофра
      for (let k = 0; k < 3; k++) { const z = -L / 2 + L * (k + 0.5) / 3; P.cyl(0.32, 0.7, 0, r - 0.1, z, MD, 10); P.cyl(0.42, 0.08, 0, r + 0.6, z, '#3a3e42', 10); }   // вытяжки
      const dw = w * 0.56, dh = Math.min(r * 0.82, 5.2), sh = new THREE.Shape(); sh.absarc(0, 0, r, 0, Math.PI, false); sh.lineTo(-r, 0);
      const hole = new THREE.Path(); hole.moveTo(-dw / 2, 0); hole.lineTo(dw / 2, 0); hole.lineTo(dw / 2, dh); hole.lineTo(-dw / 2, dh); hole.lineTo(-dw / 2, 0); sh.holes.push(hole);
      P.add(new THREE.ShapeGeometry(sh, 16), '#5a6068', 0, 0, L / 2);   // фасад с проёмом
      const back = new THREE.Shape(); back.absarc(0, 0, r, 0, Math.PI, false); back.lineTo(-r, 0); P.add(new THREE.ShapeGeometry(back, 16), '#5a6068', 0, 0, -L / 2, Math.PI); P.add(new THREE.ShapeGeometry(back, 16), '#3a3e42', 0, 0, -L / 2 + 0.05);
      for (const s2 of [-1, 1]) { P.box(dw * 0.5, dh + 0.1, 0.12, s2 * (dw * 0.5 + dw * 0.26), 0, L / 2 + 0.2, '#5e646c');   // створки откатаны в стороны
        for (let k = 0; k < 4; k++) P.box(0.05, dh, 0.14, s2 * (dw * 0.32 + k * dw * 0.12), 0, L / 2 + 0.2, MD); P.box(dw * 0.5, 0.12, 0.16, s2 * (dw * 0.5 + dw * 0.26), dh * 0.5, L / 2 + 0.22, MD); }
      P.box(dw + 1.4, 0.18, 0.3, 0, dh + 0.05, L / 2 + 0.2, MD);   // направляющая ворот
      P.use('concrete'); P.box(w - 0.2, 0.06, L - 0.2, 0, 0, 0, '#3e3c38');
      P.use('wood'); const CC = ['#4e5a34', '#5a6a3a', '#465230', '#6a5a3a'];   // штабели ящиков внутри
      for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { const x = (i - 2.5) * 1.75, z = L / 2 - 2.6 - j * 2.4, hh = 1 + ((i * 3 + j) % 3) * 0.6;
        if (Math.abs(x) < 1.1 && j === 0) continue; P.box(1.45, hh, 1.9, x, 0.06, z, CC[(i + j) % 4]); P.box(1.4, 0.12, 1.85, x, 0.06 + hh - 0.15, z, '#3a4228'); }
      P.use(null); for (let k = 0; k < 3; k++) P.box(0.9, 0.12, 0.3, 0, r * 0.82 - 0.4, L / 2 - 2 - k * 5, '#ffd27a');   // светильники под сводом
      P.box(0.5, 0.25, 0.3, 0, dh + 0.5, L / 2 + 0.3, '#ffd27a'); P.use('metal'); P.box(0.6, 0.1, 0.45, 0, dh + 0.72, L / 2 + 0.3, '#2a2c30');   // фонарь над воротами
      height = r; break; }
    case 'igloo': {   // обвалованное хранилище: земляной вал с травой, бетонный портал со стенками-крыльями, стальные двери, фонарь, вытяжки
      P.use('foliage'); P.add(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(w * 0.75, 3.4, d * 0.62), '#4a5430', 0, -0.2, -d * 0.12);
      P.use('concrete'); P.box(w, 3.2, 0.5, 0, 0, d / 2 - 0.4, '#8a8a80'); P.box(w + 0.3, 0.35, 0.8, 0, 3.2, d / 2 - 0.3, '#7a7a72');
      for (const s2 of [-1, 1]) P.add(new THREE.BoxGeometry(0.45, 2.6, 3.2), '#808076', s2 * (w / 2 + 0.6), 1.2, d / 2 - 1.3, s2 * 0.5);   // стенки-крылья
      P.use('metal'); for (const s2 of [-1, 1]) { P.box(w * 0.27, 2.4, 0.08, s2 * w * 0.14, 0, d / 2 - 0.12, '#4a5048'); P.box(0.04, 2.3, 0.1, s2 * w * 0.04, 0.05, d / 2 - 0.1, '#2a2e2a'); P.box(0.08, 0.3, 0.12, s2 * 0.25, 1.1, d / 2 - 0.06, '#202420'); }
      P.box(w * 0.58, 0.12, 0.12, 0, 2.4, d / 2 - 0.1, '#3a3e3a');
      P.box(0.35, 0.22, 0.25, w * 0.3, 2.6, d / 2 - 0.05, '#ffd27a'); P.box(0.45, 0.08, 0.35, w * 0.3, 2.84, d / 2 - 0.05, '#2a2c30');
      P.use('concrete'); for (const z of [-d * 0.1, -d * 0.35]) { P.box(0.7, 0.6, 0.7, 0, 2.9, z, '#8a8a80'); P.box(0.9, 0.12, 0.9, 0, 3.5, z, '#6e6e66'); }
      height = 3.4; break; }
    case 'workshop': {   // заводской цех (местная +z — фасад): кирпич с пилястрами, высокие окна с переплётом, ворота посередине (створки распахнуты),
      // внутри станки и жёлтая кран-балка, двускатная крыша с фонарём; над въездом стальная рама с площадкой и застеклённой будкой охраны
      const H = 9.5, gw = 7.5, gh = 7.2, BR = '#8a4a36', BRd = '#6e3a2a', fz = d / 2;
      P.use('brick'); for (const s of [-1, 1]) P.box(w / 2 - gw / 2, H, 0.6, s * (w / 4 + gw / 4), 0, fz - 0.3, BR);
      P.box(gw + 0.1, H - gh, 0.6, 0, gh, fz - 0.3, BR); P.box(w, H, 0.6, 0, 0, -fz + 0.3, BR); for (const s of [-1, 1]) P.box(0.6, H, d, s * (w / 2 - 0.3), 0, 0, BR);
      for (let x = -w / 2; x <= w / 2 + 0.01; x += 5.75) if (Math.abs(x) > gw / 2 + 0.4) P.box(0.7, H + 0.3, 0.4, x, 0, fz + 0.1, BRd);
      P.box(w + 0.2, 0.5, 0.75, 0, H - 0.5, fz - 0.2, BRd); P.use('concrete'); P.box(w + 0.2, 0.7, d + 0.2, 0, 0, 0, '#6e6a62');
      P.use('metal'); for (let x = -w / 2 + 2.9; x < w / 2; x += 5.75) { if (Math.abs(x) < gw / 2 + 1.5) continue; P.box(2.6, 5.2, 0.08, x, 2.4, fz + 0.01, '#34444c');
        for (let k = 1; k < 4; k++) P.box(0.06, 5.2, 0.06, x - 1.3 + k * 0.65, 2.4, fz + 0.05, '#2a2c2a'); for (let k = 1; k < 6; k++) P.box(2.6, 0.06, 0.06, x, 2.4 + k * 0.87, fz + 0.05, '#2a2c2a');
        P.box(2.6, 5.2, 0.08, x, 2.4, -fz - 0.01, '#34444c'); }
      const rs = 0.32, rh = Math.tan(rs) * d / 2;
      P.use('rust'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w + 0.6, 0.14, d / 2 / Math.cos(rs) + 0.5), '#5e5048', 0, H + rh / 2 + 0.05, s * d / 4, 0, s * rs, 0);
      P.use('brick'); { const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, rh); sh.lineTo(-d / 2, 0); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.4, bevelEnabled: false }); P.add(g, BR, w / 2 - 0.4, H, 0, Math.PI / 2); P.add(g.clone(), BR, -w / 2, H, 0, Math.PI / 2); }
      P.use('metal'); P.box(w * 0.8, 1.3, 3.2, 0, H + rh - 0.1, 0, '#4e4a46'); for (const s of [-1, 1]) P.box(w * 0.8, 0.9, 0.06, 0, H + rh + 0.1, s * 1.62, '#3a4a54'); P.box(w * 0.8 + 0.3, 0.12, 3.8, 0, H + rh + 1.2, 0, '#5a4e46');
      for (const x of [-w * 0.35, -w * 0.12, w * 0.2, w * 0.4]) P.box(0.7, 1.2, 0.7, x, H + rh * 0.4, -d * 0.2, '#5a5048');
      P.add(new THREE.CylinderGeometry(0.22, 0.22, w * 0.9, 10), '#7a6656', 0, H - 2.4, fz + 0.55, 0, 0, Math.PI / 2);
      // внутри: тёмный пол, станки, кран-балка, лампы
      P.use('concrete'); P.box(gw, 0.05, d - 1.5, 0, 0.7, 0, '#3e3c38'); P.box(w - 1.4, H - 0.4, 0.1, 0, 0.7, -fz + 0.7, '#2e2c2a');
      P.use('metal'); for (const [x, z, sw, sh2] of [[-2, fz - 4, 2.2, 1.6], [2.2, fz - 5.5, 2.6, 1.3], [-1.6, fz - 9, 2.0, 2.0], [2, fz - 11, 1.8, 1.5]]) { P.box(sw, sh2, 1.4, x, 0.75, z, '#5a6068'); P.box(sw * 0.5, 0.5, 0.8, x, 0.75 + sh2, z, '#4a4e54'); }
      P.box(gw + 4, 0.6, 0.5, 0, 7.4, fz - 5, '#d8b02a'); P.box(1.2, 0.8, 1.2, 1, 6.8, fz - 5, '#c8a020'); P.cyl(0.02, 3, 1, 3.8, fz - 5, '#222', 4);
      for (const z of [fz - 3, fz - 8]) P.box(0.4, 0.15, 0.4, 0, 8.6, z, '#ffe6a0');
      // створки ворот распахнуты наружу, жёлто-чёрные полосы на откосах
      for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(gw / 2, gh - 0.4, 0.14), '#6a6e72', s * (gw / 2 - gw / 4 * Math.cos(1.2)), 0.7 + (gh - 0.4) / 2, fz + gw / 4 * Math.sin(1.2), s * 1.2);
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) P.box(0.22, 0.35, 0.66, s * (gw / 2 + 0.1), 0.9 + k * 0.7, fz - 0.3, k % 2 ? '#1a1a18' : '#e0b020');
      // стальная рама над въездом, площадка с перилами, будка охраны
      const fx = gw / 2 + 1.6, PY = 7.6; for (const s of [-1, 1]) for (const z of [fz + 0.5, fz + 4.2]) { P.box(0.35, PY, 0.35, s * fx, 0, z, '#5e6266'); }
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) P.beam([s * fx, k * 2.5, fz + 0.5], [s * fx, k * 2.5 + 2.5, fz + 4.2], 0.06, '#4e5256');
      P.box(fx * 2 + 4, 0.3, 4.6, 0, PY, fz + 2.3, '#4e5256');
      for (const z of [fz + 0.1, fz + 4.55]) { P.box(fx * 2 + 4, 0.06, 0.06, 0, PY + 1.1, z, '#e0b020'); for (let x = -fx - 2; x <= fx + 2.01; x += 1.2) P.box(0.05, 1.1, 0.05, x, PY + 0.3, z, '#e0b020'); }
      P.use('plaster'); P.box(6.2, 1.0, 3.6, 0, PY + 0.3, fz + 2.4, '#b8b4a8');
      P.use('metal'); P.box(6.2, 1.9, 3.6, 0, PY + 1.3, fz + 2.4, '#5a6064'); P.box(6.0, 1.5, 0.05, 0, PY + 1.5, fz + 4.23, '#e8d49a'); for (const s of [-1, 1]) P.box(0.05, 1.5, 3.3, s * 3.11, PY + 1.5, fz + 2.4, '#e8d49a');
      P.add(new THREE.ConeGeometry(4.9, 1.0, 4), '#6a6e70', 0, PY + 3.7, fz + 2.4, Math.PI / 4); P.box(0.3, 0.2, 0.3, fx + 0.5, PY - 0.6, fz + 4.4, '#ffe6a0');
      height = H + rh + 1.3; break; }
    case 'gleg': {   // нога козлового крана: А-образная рама (жёлтая), нижняя балка с колёсными тележками, лестница
      const Y = '#d8b02a', Hh = 9; P.use('metal');
      for (const s of [-1, 1]) P.beam([0, 0.9, s * (d / 2 - 0.3)], [0, Hh, s * 0.6], 0.32, Y); P.beam([0, 3.6, -d * 0.36], [0, 3.6, d * 0.36], 0.14, Y); P.beam([0, 6.2, -d * 0.2], [0, 6.2, d * 0.2], 0.12, Y);
      P.box(1.2, 0.8, d, 0, 0.3, 0, '#c8a020'); for (const s of [-1, 1]) for (const k of [-0.3, 0.3]) P.add(new THREE.CylinderGeometry(0.32, 0.32, 0.3, 12), '#2a2a28', 0.65, 0.35, s * (d / 2 - 0.7) + k, 0, 0, Math.PI / 2);
      for (let k = 0; k < 14; k++) P.box(0.5, 0.04, 0.05, 0.75, 0.9 + k * 0.6, d / 2 - 1.2, '#2a2a28');
      height = Hh; break; }
    case 'steelstack': {   // штабель стального листа на брусьях: листы с ржавчиной, жёлтая маркировка торцов
      P.use('wood'); for (const x of [-w * 0.35, 0, w * 0.35]) P.box(0.25, 0.2, d + 0.2, x, 0, 0, '#5a4430');
      P.use('rust'); let y = 0.2; for (let k = 0; k < 7; k++) { const jw = (R() - 0.5) * 0.3, jd = (R() - 0.5) * 0.2, th = 0.1 + R() * 0.06; P.box(w - 0.2 - R() * 0.4, th, d - 0.15 - R() * 0.3, jw, y, jd, R() < 0.5 ? '#6a4632' : '#5a4a3e', (R() - 0.5) * 0.04); y += th + 0.01; if (k === 3) { P.use('wood'); for (const x of [-w * 0.35, w * 0.35]) P.box(0.2, 0.14, d, x, y, 0, '#5a4430'); y += 0.15; P.use('rust'); } }
      P.use('metal'); for (const x of [-w / 2 + 0.6, w / 2 - 0.6]) P.box(0.4, y - 0.2, 0.04, x, 0.2, d / 2 - 0.05, '#e0b020');
      height = y; break; }
    case 'pipestack': {   // штабель стальных труб: пирамида рядов на брусьях с упорами, тёмные торцы
      P.use('wood'); for (const x of [-w * 0.35, w * 0.35]) P.box(0.3, 0.25, d + 0.4, x, 0, 0, '#5a4430');
      P.use('rust'); const r = 0.42, nb = Math.max(2, Math.floor(d / (2 * r + 0.04))); for (let row = 0; row < nb; row++) { const nr = nb - row; for (let k = 0; k < nr; k++) {
        const z = -((nr - 1) * (2 * r + 0.04)) / 2 + k * (2 * r + 0.04), y = 0.25 + r + row * (2 * r) * 0.87; P.add(new THREE.CylinderGeometry(r, r, w, 14, 1, true), R() < 0.5 ? '#5e4a3c' : '#4e4a46', 0, y, z, 0, 0, Math.PI / 2);
        P.add(new THREE.CylinderGeometry(r * 0.85, r * 0.85, w - 0.05, 12, 1, true), '#1e1c1a', 0, y, z, 0, 0, Math.PI / 2); } }
      P.use('wood'); for (const s of [-1, 1]) for (const x of [-w * 0.35, w * 0.35]) P.box(0.3, 0.6, 0.3, x, 0.25, s * (d / 2 + 0.1), '#4a3a28');
      height = 0.25 + nb * 2 * r * 0.87; break; }
    case 'dumpcars': {   // думпкары с рудой на рельсах: рама, тележки, кузов-короб с откидными бортами, куча руды
      const nC = Math.max(1, Math.round(w / 7.2)), cw = w / nC;
      for (let i = 0; i < nC; i++) { const x = -w / 2 + cw * (i + 0.5);
        P.use('metal'); for (const s of [-1, 1]) { P.box(2.0, 0.5, 1.9, x + s * (cw / 2 - 1.6), 0.35, 0, '#2e2a26'); for (const k of [-0.6, 0.6]) for (const z of [-0.72, 0.72]) P.add(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12), '#222', x + s * (cw / 2 - 1.6) + k, 0.42, z, 0, 0, Math.PI / 2); }
        P.box(cw - 0.5, 0.35, 2.4, x, 0.85, 0, '#3a2e26'); P.box(0.4, 0.3, 0.4, x + cw / 2 - 0.2, 0.9, 0, '#2a2a28');
        P.use('rust'); P.box(cw - 0.9, 1.6, d - 0.3, x, 1.2, 0, '#6a3a26'); for (let k = 0; k < 5; k++) P.box(0.12, 1.6, d - 0.2, x - (cw - 0.9) / 2 + 0.3 + k * (cw - 1.5) / 4, 1.2, 0, '#5a3020');
        P.use('rock'); { const g = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale((cw - 1.1) / 2, 0.75, (d - 0.5) / 2); P.add(g, '#4a3e36', x, 2.75, 0); } }
      height = 3.6; break; }
    case 'kpp': {   // проходная: кирпичный цоколь, светлая плитка, окна, дверь к фасаду (+z), плоская крыша с парапетом и вентиляцией, камера, фонарь
      const h = 3.4; P.use('brick'); P.box(w, 1.0, d, 0, 0, 0, '#8a4a36'); P.use('plaster'); P.box(w, h - 1.0, d, 0, 1.0, 0, '#cfcabd');
      P.use('concrete'); P.box(w + 0.4, 0.3, d + 0.4, 0, h, 0, '#8a867c'); for (const s of [-1, 1]) { P.box(w + 0.4, 0.4, 0.2, 0, h + 0.3, s * (d / 2 + 0.1), '#8a867c'); P.box(0.2, 0.4, d + 0.4, s * (w / 2 + 0.1), h + 0.3, 0, '#8a867c'); }
      for (const [side, n2, len] of [[0, 3, w], [1, 3, w], [2, 2, d], [3, 2, d]]) for (let c = 0; c < n2; c++) { const u = -len / 2 + (c + 0.5) * len / n2; if (side === 0 && Math.abs(u) < 1) continue; windowAt(P, w, d, side, u, 1.5, 1.3, 1.2, winKind(R)); }
      P.use('metal'); P.box(1.0, 2.2, 0.1, 0, 0.2, d / 2 + 0.03, '#4a5058'); P.box(1.6, 0.1, 1.0, 0, 2.6, d / 2 + 0.5, '#5a5e62');
      for (const [x, z] of [[-w * 0.25, 0], [w * 0.2, -d * 0.2]]) P.box(0.9, 0.6, 0.9, x, h + 0.3, z, '#7a7c7e'); P.box(0.3, 0.2, 0.45, w / 2 - 0.3, h - 0.4, d / 2 + 0.2, '#e8e8e4');
      height = h + 0.9; break; }
    case 'pfence': {   // забор из бетонных плит (ромбовый рельеф), столбы, колючка поверху
      P.use('concrete'); P.box(w - 0.08, 2.6, 0.18, 0, 0, 0, '#9a968c'); P.box(0.34, 2.9, 0.34, w / 2, 0, 0, '#8a867c');
      for (let i = 0; i < Math.round(w / 1.2); i++) for (let j = 0; j < 2; j++) for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.7, 0.7, 0.05), '#8e8a80', -w / 2 + (i + 0.5) * w / Math.round(w / 1.2), 0.7 + j * 1.2, s * 0.1, 0, 0, Math.PI / 4);
      P.use('metal'); for (const s of [-1, 1]) P.box(w, 0.03, 0.03, 0, 2.85 + (s + 1) * 0.12, s * 0.15, '#4a4640'); P.box(0.04, 0.4, 0.04, w / 2, 2.6, 0, '#4a4640');
      height = 3; break; }
    case 'armloco': {   // бронепаровоз (передом к +x): обшивка со скосами и заклёпками, рубка, труба, катки, щит-путеочиститель, пулемётные башенки, фонари
      const G = '#4e5a32', Gd = '#3e4828', Gm = '#2e3226'; P.use('metal');
      for (let k = 0; k < 6; k++) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 14), '#2a2a26', -w / 2 + 2 + k * 1.9, 0.62, s * 0.75, 0, Math.PI / 2, 0);
      P.box(w - 0.4, 1.0, d - 0.5, 0, 0.35, 0, Gm); P.box(w - 1.2, 2.1, d, -0.3, 1.2, 0, G); P.add(new THREE.BoxGeometry(w - 1.6, 0.7, d - 0.4), Gd, -0.3, 3.55, 0);
      for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w - 1.2, 0.8, 0.3), G, -0.3, 2.95, s * (d / 2 - 0.25), 0, -s * 0.5);
      P.box(4, 1.6, d - 0.1, -w / 2 + 2.6, 3.3, 0, G); for (const s of [-1, 1]) P.box(1.6, 0.5, 0.05, -w / 2 + 2.6, 4.2, s * (d / 2 - 0.02), '#1e2a30');
      P.add(new THREE.BoxGeometry(2.4, 2.2, d), G, w / 2 - 1.4, 1.75, 0, 0, 0, -0.45); P.add(new THREE.BoxGeometry(1.4, 1.2, d - 0.3), '#2a2c26', w / 2 - 0.2, 0.5, 0, 0, 0, 0.5);
      P.cyl(0.38, 1.1, w / 2 - 3.6, 3.9, 0, '#2a2c26', 10); for (const z of [-0.8, 0.8]) P.box(0.2, 0.2, 0.2, w / 2 - 0.4, 2.4, z, '#ffe8b0');
      P.cyl(0.55, 0.5, w / 2 - 5.5, 3.9, 0, G, 10); P.add(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6), '#1e1e1c', w / 2 - 4.9, 4.15, 0, 0, 0, Math.PI / 2);
      for (let k = 0; k < Math.round(w / 0.8); k++) for (const s of [-1, 1]) P.box(0.08, 0.08, 0.04, -w / 2 + 0.6 + k * 0.8, 2.9, s * (d / 2 + 0.01), '#363c28');
      height = 4.6; break; }
    case 'armplat': {   // бронеплощадка: бронекороб со скосами, башня с орудием (ствол к +x), пулемётные амбразуры, тележки
      const G = '#4e5a32', Gd = '#3e4828'; P.use('metal');
      for (const s of [-1, 1]) { P.box(2.4, 0.5, 2.0, s * (w / 2 - 1.8), 0.35, 0, '#2a2a26'); for (const k of [-0.6, 0.6]) for (const z of [-0.75, 0.75]) P.add(new THREE.CylinderGeometry(0.45, 0.45, 0.14, 12), '#222', s * (w / 2 - 1.8) + k, 0.45, z, 0, 0, Math.PI / 2); }
      P.box(w - 0.4, 1.9, d, 0, 0.85, 0, G); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w - 0.6, 0.7, 0.3), Gd, 0, 2.9, s * (d / 2 - 0.3), 0, -s * 0.45);
      P.box(w - 1.2, 0.3, d - 0.8, 0, 2.75, 0, Gd); for (const x of [-w * 0.3, w * 0.05]) for (const s of [-1, 1]) P.box(0.6, 0.2, 0.05, x, 1.9, s * (d / 2 + 0.01), '#141412');
      P.cyl(1.35, 0.4, w * 0.15, 3.0, 0, Gd, 16); P.add(new THREE.SphereGeometry(1.25, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), G, w * 0.15, 3.4, 0);
      P.add(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 10), '#2e3226', w * 0.15 + 2.6, 3.85, 0, 0, 0, Math.PI / 2); P.add(new THREE.CylinderGeometry(0.16, 0.16, 0.4, 10), '#2e3226', w * 0.15 + 4.4, 3.85, 0, 0, 0, Math.PI / 2);
      P.box(0.8, 0.4, 0.8, w * 0.15 - 0.4, 4.55, 0, Gd);
      height = 4.8; break; }
    case 'flatcar': {   // платформа со стальным листом: рама, борта-стойки, штабель листов, тележки
      P.use('metal'); for (const s of [-1, 1]) { P.box(2.2, 0.5, 1.9, s * (w / 2 - 1.7), 0.35, 0, '#2e2a26'); for (const k of [-0.6, 0.6]) for (const z of [-0.72, 0.72]) P.add(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12), '#222', s * (w / 2 - 1.7) + k, 0.42, z, 0, 0, Math.PI / 2); }
      P.box(w - 0.3, 0.35, d - 0.2, 0, 0.85, 0, '#3a3630'); for (let x = -w / 2 + 0.8; x < w / 2; x += 2.2) for (const s of [-1, 1]) P.box(0.14, 1.3, 0.14, x, 1.2, s * (d / 2 - 0.15), '#2e2a26');
      P.use('rust'); let y = 1.2; for (let k = 0; k < 6; k++) { const th = 0.14; P.box(w - 1.6 - R() * 0.5, th, d - 0.7, (R() - 0.5) * 0.3, y, 0, k % 2 ? '#6a4a38' : '#5a5048'); y += th + 0.03; if (k === 2) { P.use('wood'); for (const x of [-w * 0.3, 0, w * 0.3]) P.box(0.2, 0.12, d - 0.6, x, y, 0, '#5a4430'); y += 0.13; P.use('rust'); } }
      height = y + 0.2; break; }
    case 'sleepers': {   // штабель шпал клеткой: ряды поперёк и вдоль
      P.use('wood'); const nL = 6; for (let l = 0; l < nL; l++) { const along = l % 2 === 0, nb = along ? Math.round(d / 0.32) : Math.round(w / 0.32);
        for (let k = 0; k < nb; k++) { const c = R() < 0.5 ? '#4a3a2a' : '#3e3024'; if (along) P.box(w, 0.2, 0.26, 0, l * 0.21, -d / 2 + (k + 0.5) * d / nb, c); else P.box(0.26, 0.2, d, -w / 2 + (k + 0.5) * w / nb, l * 0.21, 0, c); } }
      height = nL * 0.21; break; }
    case 'cblocks': {   // бетонные блоки ФБС с петлями: два ряда, часть сдвинута
      P.use('concrete'); const nb = Math.max(2, Math.round(w / 2.5)); for (let row = 0; row < 2; row++) for (let k = 0; k < nb - row; k++) { const x = -w / 2 + (k + 0.5 + row * 0.5) * w / nb, z = (R() - 0.5) * (d - 2.2), a = (R() - 0.5) * 0.3;
        P.box(2.3, 1.1, 1.2, x, row * 1.1, z, R() < 0.5 ? '#a8a49a' : '#9a968c', a); P.use('metal'); for (const s of [-1, 1]) P.add(new THREE.TorusGeometry(0.12, 0.025, 4, 8, Math.PI), '#4a4640', x + s * 0.7, row * 1.1 + 1.1, z, a); P.use('concrete'); }
      height = 2.2; break; }
    case 'wgate': {   // ворота в стальной стене: проём под пути, рама с жёлто-чёрными полосами, створки распахнуты внутрь (−z), прожектор
      const H = 14, gw = w - 3, gh = 8; P.use('metal'); for (const s of [-1, 1]) P.box(1.5, H, d, s * (w / 2 - 0.75), 0, 0, '#62645f'); P.box(w, H - gh, d, 0, gh, 0, '#6c6e6a');
      for (const s of [-1, 1]) for (let k = 0; k < 8; k++) P.box(0.25, 0.45, d + 0.1, s * (gw / 2 + 0.15), 0.4 + k * 0.9, 0, k % 2 ? '#1a1a18' : '#e0b020');
      P.box(gw, 0.5, d + 0.1, 0, gh - 0.5, 0, '#e0b020'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(gw / 2, gh - 0.6, 0.3), '#585a56', s * (gw / 2 - gw / 4 * Math.cos(1.3)), (gh - 0.6) / 2, -d / 2 - gw / 4 * Math.sin(1.3), s * 1.3);
      P.box(0.5, 0.4, 0.6, 0, gh + 0.4, d / 2 + 0.3, '#ffe2a0'); P.box(w, 0.2, d + 1.0, 0, H, 0, '#4e504c');
      height = H + 1; break; }
    case 'hallwall': {   // стена цеха (без крыши): кирпич, пилястра на стыке, высокие окна с переплётом (win), стальная колонна и подкрановая балка (rail)
      const hh = o.hh || 6; P.use('brick'); P.box(w, hh, d, 0, 0, 0, '#7a3e2e'); P.box(w + 0.05, 0.4, d + 0.25, 0, hh - 0.4, 0, '#5e3226'); P.box(0.8, hh + 0.2, d + 0.3, w / 2, 0, 0, '#6a3628');
      if (o.win && w > 4) { P.use('metal'); for (const s of [-1, 1]) { P.box(2.6, hh * 0.42, 0.06, 0, hh * 0.3, s * (d / 2 + 0.01), '#2e3a42'); for (let k = 1; k < 4; k++) P.box(0.05, hh * 0.42, 0.06, -1.3 + k * 0.65, hh * 0.3, s * (d / 2 + 0.03), '#1e2226'); for (let k = 1; k < 5; k++) P.box(2.6, 0.05, 0.06, 0, hh * 0.3 + k * hh * 0.084, s * (d / 2 + 0.03), '#1e2226'); } }
      if (o.rail) { P.use('metal'); P.box(0.6, hh + 0.6, 0.6, w / 2, 0, d / 2 + 0.6, '#4e5256'); P.box(w + 0.1, 0.7, 0.5, 0, hh - 1.2, d / 2 + 0.6, '#c8a020'); P.box(w + 0.1, 0.12, 0.12, 0, hh - 0.5, d / 2 + 0.6, '#3a3a38'); }
      height = hh; break; }
    case 'furnace': {   // плавильная печь (+z — летка к зрителю): кирпичное основание, стальной кожух, светящаяся летка и край, зонт с трубой, площадка с перилами
      const r = Math.min(w, d) / 2 * 0.85; P.use('brick'); P.box(w, 1.6, d, 0, 0, 0, '#6a3628'); P.use('rust'); P.cyl(r, 6.5, 0, 1.6, 0, '#5a4034', 18); P.cyl(r + 0.15, 0.35, 0, 4.0, 0, '#4a3428', 18); P.cyl(r + 0.15, 0.35, 0, 6.2, 0, '#4a3428', 18);
      P.box(2.2, 1.6, 0.4, 0, 2.2, r - 0.05, '#ff6a1a'); P.box(2.8, 0.3, 0.6, 0, 3.9, r, '#3a2a22'); P.box(0.9, 0.2, 2.2, 0, 1.7, r + 1.0, '#ff6a1a');
      P.add(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.12, 18), '#ffb040', 0, 8.15, 0); P.add(new THREE.ConeGeometry(r + 0.4, 2.2, 18, 1, true), '#4a3a30', 0, 9.6, 0); P.use('metal'); P.cyl(0.7, 6, 0, 10.6, -0.5, '#4e4a46', 12);
      P.box(w + 1.6, 0.18, d + 1.6, 0, 5.0, 0, '#4e5256'); for (const s of [-1, 1]) { P.box(w + 1.6, 0.05, 0.05, 0, 6.0, s * (d / 2 + 0.8), '#e0b020'); P.box(0.05, 0.05, d + 1.6, s * (w / 2 + 0.8), 6.0, 0, '#e0b020'); }
      for (const [x, z] of [[-w / 2 - 0.7, -d / 2 - 0.7], [w / 2 + 0.7, -d / 2 - 0.7], [-w / 2 - 0.7, d / 2 + 0.7], [w / 2 + 0.7, d / 2 + 0.7]]) P.box(0.25, 5.0, 0.25, x, 0, z, '#4e5256');
      height = 12; break; }
    case 'molds': {   // ряд литейных форм на стальной плите: короба с рёбрами, в горячих — светящийся металл сверху
      P.use('metal'); P.box(w, 0.4, d, 0, 0, 0, '#3a3634'); const nx = Math.max(2, Math.round(w / 1.7));
      P.use('rust'); for (let k = 0; k < nx; k++) { const x = -w / 2 + (k + 0.5) * w / nx; P.box(w / nx - 0.25, 0.9, d - 0.5, x, 0.4, 0, R() < 0.5 ? '#5a4436' : '#4e3c30'); P.box(w / nx - 0.15, 0.12, 0.12, x, 1.3, d / 2 - 0.2, '#3a2a22'); P.box(w / nx - 0.15, 0.12, 0.12, x, 1.3, -d / 2 + 0.2, '#3a2a22');
        if (o.hot && R() < 0.8) P.box(w / nx - 0.6, 0.06, d - 0.9, x, 1.31, 0, R() < 0.5 ? '#ff6a1a' : '#ffb040'); }
      height = 1.4; break; }
    case 'ingots': {   // слитки на поддонах: штабели брусков клеткой, верхние ряды горячие (свечение)
      const nx = Math.max(1, Math.round(w / 2.6)), nz = Math.max(1, Math.round(d / 2.6));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = -w / 2 + (i + 0.5) * w / nx, z = -d / 2 + (j + 0.5) * d / nz; P.use('wood'); P.box(2.2, 0.15, 2.2, x, 0, z, '#5a4430');
        P.use('metal'); const lv = 3 + ((i + j) % 3); for (let l = 0; l < lv; l++) for (let k = 0; k < 4; k++) { const hot = o.hot && l >= lv - 2, c = hot ? (l === lv - 1 ? '#ffb040' : '#ff6a1a') : (R() < 0.5 ? '#6a6c6e' : '#5a5c5e');
          if (l % 2) P.box(0.45, 0.28, 2.0, x - 0.75 + k * 0.5, 0.15 + l * 0.3, z, c); else P.box(2.0, 0.28, 0.45, x, 0.15 + l * 0.3, z - 0.75 + k * 0.5, c); } }
      height = 1.9; break; }
    case 'moldrack': {   // стеллаж с формами: стальные стойки, три полки, круглые формы и ящики
      P.use('metal'); for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) P.box(0.1, 3.4, 0.1, x, 0, z, '#3e4246');
      for (const y of [0.3, 1.4, 2.5]) { P.box(w, 0.08, d, 0, y, 0, '#4e5256'); P.use('rust'); for (let x = -w / 2 + 0.7; x < w / 2 - 0.4; x += 1.1) { if (R() < 0.6) P.cyl(0.45, 0.75, x, y + 0.08, (R() - 0.5) * 0.6, R() < 0.5 ? '#5a4436' : '#6a5040', 14); else P.box(0.8, 0.6, 0.8, x, y + 0.08, 0, '#5a6a4a'); } P.use('metal'); }
      height = 3.4; break; }
    case 'office2': {   // контора цеха на втором этаже (+z — фасад): стальные ноги, пол, освещённое остекление с переплётом, крыша, перила, лестница вдоль фасада
      const F = 3.4, H2 = 3.0; P.use('metal'); for (const x of [-w / 2 + 0.3, 0, w / 2 - 0.3]) for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) P.box(0.3, F, 0.3, x, 0, z, '#4e5256');
      P.box(w + 0.6, 0.3, d + 1.4, 0, F, 0.4, '#4e5256'); P.box(w, H2, d, 0, F + 0.3, -0.2, '#5a6064');
      P.box(w - 0.4, H2 - 0.6, 0.05, 0, F + 0.6, d / 2 - 0.15, '#ffd27a'); for (let k = 0; k <= Math.round(w / 1.4); k++) P.box(0.08, H2 - 0.5, 0.08, -w / 2 + 0.2 + k * (w - 0.4) / Math.round(w / 1.4), F + 0.55, d / 2 - 0.1, '#2a2e30');
      for (const s of [-1, 1]) P.box(0.05, H2 - 0.6, d - 0.6, s * (w / 2 + 0.01), F + 0.6, -0.2, '#ffd27a');
      P.box(w + 0.6, 0.25, d + 0.4, 0, F + H2 + 0.3, -0.2, '#3e4246'); P.box(w + 0.6, 0.06, 0.06, 0, F + 1.4, d / 2 + 1.05, '#e0b020'); for (let x = -w / 2; x <= w / 2 + 0.01; x += 1.2) P.box(0.05, 1.1, 0.05, x, F + 0.3, d / 2 + 1.05, '#e0b020');
      for (let k = 0; k < 12; k++) P.box(1.0, 0.06, 0.3, -w / 2 - 0.7 - (11 - k) * 0.33, k * 0.29, d / 2 + 0.6, '#3e4246'); P.beam([-w / 2 - 4.6, 0, d / 2 + 0.1], [-w / 2 - 0.4, F, d / 2 + 0.1], 0.08, '#e0b020'); P.beam([-w / 2 - 4.6, 0, d / 2 + 1.1], [-w / 2 - 0.4, F, d / 2 + 1.1], 0.08, '#e0b020');
      P.box(0.3, 0.2, 0.3, w * 0.3, F - 0.3, d / 2 + 0.3, '#ffe8b0');
      height = F + H2 + 0.6; break; }
    case 'damwall': {   // секция плотины (+z — низовая грань к зрителю): бетон с контрфорсами, гребень-дорога с перилами и фонарём; spill — водосброс
      // с открытым затвором и падающей водой; crane — козловой кран над затворами; booth — будка пульта на гребне
      const H = 12; P.use('concrete'); P.box(w, H + 6, d * 0.55, 0, -6, -d * 0.2, '#8a8880'); P.box(w, 6, d, 0, -6, 0, '#7a7870');
      if (o.spill) { P.add(new THREE.BoxGeometry(w * 0.7, 0.5, d * 0.7), '#7a7870', 0, 3, d * 0.2); P.box(w * 0.18, H, d, -w / 2 + w * 0.09, 0, 0, '#86847c'); P.box(w * 0.18, H, d, w / 2 - w * 0.09, 0, 0, '#86847c');
        P.use('metal'); P.box(w * 0.62, 3.6, 0.3, 0, H - 4.6, -d * 0.2 + d * 0.28, '#4e5a62'); for (let k = 0; k < 4; k++) P.box(w * 0.62, 0.1, 0.35, 0, H - 4.4 + k * 0.9, -d * 0.2 + d * 0.28, '#3a444a');
        P.add(new THREE.BoxGeometry(w * 0.64, 0.4, d * 0.6), '#5e5c56', 0, 6.9, d * 0.1); }   /* порог под затвором; вода — buildSpill */
      else { P.add(new THREE.BoxGeometry(w, H * 0.8, d * 0.5), '#828078', 0, H * 0.4, d * 0.18, 0, -0.38, 0); P.box(1.2, H - 0.5, d * 0.6, w / 2 - 0.6, 0, d * 0.15, '#7a7870'); }
      P.use('concrete'); P.box(w, 0.5, d * 0.8, 0, H, -d * 0.1, '#7e7c74'); P.box(w, 0.12, d * 0.5, 0, H + 0.5, -d * 0.1, '#4a4844');
      P.use('metal'); for (const z of [-d * 0.48, d * 0.28]) { P.box(w, 0.06, 0.06, 0, H + 1.5, z, '#9a9a96'); for (let x = -w / 2; x < w / 2; x += 1.6) P.box(0.06, 1.0, 0.06, x, H + 0.5, z, '#9a9a96'); }
      P.cyl(0.07, 3.4, w / 2 - 0.5, H + 0.5, d * 0.25, '#3a3c40', 6); P.box(0.6, 0.15, 0.3, w / 2 - 0.8, H + 3.8, d * 0.25, '#ffe8b0');
      if (o.crane) { const Y = '#d8b02a', ch = 7; for (const s of [-1, 1]) for (const z of [-d * 0.4, d * 0.2]) P.beam([s * w * 0.62, H + 0.5, z], [s * w * 0.55, H + ch, -d * 0.1], 0.3, Y);
        P.box(w * 1.4, 1.0, 1.4, 0, H + ch, -d * 0.1, Y); P.box(2.2, 1.2, 2.0, 0.8, H + ch + 1.0, -d * 0.1, '#c8a020'); P.cyl(0.03, ch - 2.5, -0.6, H + 2.5, -d * 0.1, '#222', 4); P.box(0.5, 0.4, 0.4, -0.6, H + 2.3, -d * 0.1, '#c8a020'); }
      if (o.booth) { P.use('plaster'); P.box(4, 2.8, 3, 0, H + 0.5, -d * 0.1, '#c8c4b8'); P.use('metal'); P.box(3.6, 1.0, 0.05, 0, H + 1.7, -d * 0.1 + 1.52, '#9ad0e8'); P.box(4.3, 0.2, 3.3, 0, H + 3.3, -d * 0.1, '#5a5e62'); P.cyl(0.05, 1.2, 1.4, H + 3.5, -d * 0.1, '#2a2a28', 5); P.box(0.18, 0.18, 0.18, 1.4, H + 4.7, -d * 0.1, '#ff3a2a'); }
      height = H + 1.5; break; }
    case 'powerhouse': {   // машинный зал ГЭС (+z — фасад к зрителю, −x — к реке): бетонный корпус, высокие горящие окна, кровля с вентиляцией, площадка, двери
      const h = 10; P.use('concrete'); P.box(w + 2, 1.2, d + 3, 0, 0, 1.2, '#6e6c66'); P.use('plaster'); P.box(w, h, d, 0, 1.2, 0, '#a8a498'); P.box(w + 0.3, 0.6, d + 0.3, 0, h + 1.2, 0, '#8a867c');
      P.use('metal'); for (let k = 0; k < 4; k++) { const x = -w / 2 + 3 + k * (w - 6) / 3; P.box(2.4, 5.2, 0.06, x, 3.2, d / 2 + 0.01, '#ffd27a'); for (let j = 1; j < 4; j++) P.box(2.4, 0.07, 0.08, x, 3.2 + j * 1.3, d / 2 + 0.04, '#3a3a36'); P.box(0.07, 5.2, 0.08, x, 3.2, d / 2 + 0.04, '#3a3a36'); }
      for (let k = 0; k < 3; k++) { const z = -d / 2 + 2.5 + k * (d - 5) / 2; P.box(0.06, 5.2, 2.2, -w / 2 - 0.01, 3.2, z, '#ffd27a'); P.box(0.08, 0.07, 2.2, -w / 2 - 0.04, 5.8, z, '#3a3a36'); }
      P.box(2.4, 3.0, 0.1, w * 0.38, 1.2, d / 2 + 0.03, '#4a5058'); P.box(0.3, 0.2, 0.3, w * 0.38, 4.5, d / 2 + 0.2, '#ffe8b0'); P.box(0.3, 0.2, 0.3, -w * 0.3, 2.6, d / 2 + 2.2, '#ffe8b0');
      for (const [x, z] of [[-w * 0.25, -d * 0.2], [w * 0.1, 0], [w * 0.3, -d * 0.25]]) P.box(1.4, 1.0, 1.4, x, h + 1.8, z, '#5a5e60');
      for (const s of [-1, 1]) P.box(w + 2, 0.06, 0.06, 0, 2.3, d / 2 + 2.6, '#9a9a96');
      height = h + 2.6; break; }
    case 'tyard': {   // трансформаторная площадка: щебень, сетка по периметру, три трансформатора с радиаторами и вводами-изоляторами, портал с проводами
      P.use('rock'); P.box(w, 0.15, d, 0, 0, 0, '#5a5852'); P.use('metal');
      for (let x = -w / 2; x <= w / 2 + 0.01; x += 2) for (const s of [-1, 1]) { P.box(0.06, 2.2, 0.06, x, 0, s * d / 2, '#7a7c7e'); } for (let z = -d / 2; z <= d / 2 + 0.01; z += 2) for (const s of [-1, 1]) P.box(0.06, 2.2, 0.06, s * w / 2, 0, z, '#7a7c7e');
      for (const s of [-1, 1]) { P.box(w, 2.0, 0.02, 0, 0.15, s * d / 2, '#6a6c6e'); P.box(0.02, 2.0, d, s * w / 2, 0.15, 0, '#6a6c6e'); }
      for (let k = 0; k < 3; k++) { const x = -w / 2 + 2.5 + k * (w - 5) / 2; P.box(2.2, 2.4, 1.8, x, 0.15, 0, '#7a8070'); for (let f = 0; f < 6; f++) P.box(0.06, 1.8, 0.7, x - 1.0 + f * 0.4, 0.4, 1.25, '#6a7060');
        for (const dx of [-0.6, 0, 0.6]) { P.cyl(0.12, 1.4, x + dx, 2.55, -0.3, '#c8784a', 8); for (let r = 0; r < 4; r++) P.cyl(0.22, 0.08, x + dx, 2.7 + r * 0.3, -0.3, '#b06a40', 10); } }
      for (const s of [-1, 1]) P.box(0.3, 7, 0.3, s * (w / 2 - 1), 0, -d / 2 + 1, '#6a6c6e'); P.box(w - 1.6, 0.4, 0.4, 0, 6.6, -d / 2 + 1, '#6a6c6e'); for (const x of [-3, 0, 3]) P.beam([x, 6.6, -d / 2 + 1], [x * 0.8, 4.2, 0], 0.03, '#2a2a28');
      height = 7; break; }
    case 'bportal': {   // портал бункера (+z — к зрителю): бетонная рама со скосами, ниша, двустворчатая гермодверь с колёсами и полосами, лампы, земляная обсыпка сзади
      const H = 6.2, dw = w * 0.5; P.use('concrete'); P.box(w, H, d, 0, 0, -0.5, '#8e8a80'); P.box(w + 0.6, 0.7, d + 0.6, 0, H, -0.5, '#7a766e');
      for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(1.4, H, 4), '#86827a', s * (w / 2 + 0.3), H / 2, d / 2 + 1.2, -s * 0.5);
      P.box(dw + 1.4, H - 1.6, 0.4, 0, 0, d / 2 - 0.9, '#5e5a54'); P.use('metal'); for (const s of [-1, 1]) { P.box(dw / 2 - 0.05, H - 2.2, 0.3, s * dw / 4, 0.1, d / 2 - 0.55, '#6a6e62'); P.add(new THREE.TorusGeometry(0.35, 0.06, 6, 14), '#3a3c36', s * dw / 4, 2.2, d / 2 - 0.35);
        for (let k = 0; k < 5; k++) P.box(0.3, 0.45, 0.05, s * (dw / 2 + 0.35), 0.4 + k * 0.8, d / 2 - 0.68, k % 2 ? '#1a1a18' : '#e0b020'); }
      P.box(2.4, 0.18, 0.3, 0, H - 1.3, d / 2 - 0.3, '#ffe8b0'); P.box(0.3, 0.3, 0.3, w * 0.36, H - 2.4, d / 2, '#ff3a2a'); P.box(0.8, 1.0, 0.3, w * 0.38, 1.4, d / 2 - 0.4, '#5a5e54');
      height = H + 0.7; break; }
    case 'rwall': {   // подпорная стена пандуса (+z — к пандусу): бетон, высота hh, отбойник с полосами, лампа на высоких секциях, грунт сзади
      const hh = o.hh || 3; P.use('concrete'); P.box(w, hh, d, 0, 0, 0, '#8a867c'); P.box(w + 0.05, 0.25, d + 0.2, 0, hh, 0, '#76726a');
      P.box(w, 0.5, 0.25, 0, 0, d / 2 + 0.12, '#e0b020'); if (hh > 2.5) P.box(0.3, 0.2, 0.25, 0, hh - 0.8, d / 2 + 0.15, '#ffe8b0');
      height = hh; break; }
    case 'citadel': {   // главный корпус (+z — фасад): тёмный кирпич, бетонные пилоны у ворот, ниша с воротами, ряды окон (часть горит), башня управления со стеклянной кабиной и прожекторами
      const H = 18, BR = '#5a3a2e'; P.use('brick'); P.box(w, H, d, 0, 0, 0, BR); P.box(w + 0.3, 0.6, d + 0.3, 0, H, 0, '#4a2e24');
      for (let c = 0; c < 4; c++) for (let f = 0; f < 4; f++) for (const s of [-1, 1]) { const u = s * (w / 2 - 1.8 - c * 2.4); windowAt(P, w, d, 0, u, 2.6 + f * 3.9, 1.5, 2.2, R() < 0.3 ? 1 : winKind(R)); }
      for (let c = 0; c < 4; c++) for (let f = 0; f < 4; f++) for (const side of [2, 3]) windowAt(P, w, d, side, -d / 2 + 2 + c * 3.2, 2.6 + f * 3.9, 1.5, 2.2, winKind(R));
      P.use('concrete'); for (const s of [-1, 1]) { P.box(3.6, H + 3, 3.2, s * 6.6, 0, d / 2 + 1.4, '#8a867c'); P.add(new THREE.BoxGeometry(3.6, 3, 2.4), '#86827a', s * 6.6, 1.5, d / 2 + 3.6, 0, 0.6, 0); P.box(0.6, 0.4, 0.8, s * 6.6, H + 3, d / 2 + 2.6, '#fff2c8'); }
      P.box(9.6, H - 3, 0.8, 0, 0, d / 2 + 0.3, '#7a766e'); P.box(9.6, 0.5, 2.4, 0, 7.6, d / 2 + 1.2, '#6e6a62');
      P.use('metal'); for (const s of [-1, 1]) { P.box(3.6, 6.8, 0.25, s * 1.85, 0.4, d / 2 + 0.8, '#5a4a3a'); for (let k = 0; k < 4; k++) P.box(3.4, 0.08, 0.3, s * 1.85, 1.2 + k * 1.6, d / 2 + 0.85, '#3a3028'); P.beam([s * 3.5, 0.6, d / 2 + 0.95], [s * 0.2, 6.9, d / 2 + 0.95], 0.08, '#3a3028'); }
      for (const s of [-1, 1]) P.box(0.4, 0.3, 0.3, s * 4.2, 6.2, d / 2 + 1.0, '#ffe8b0');
      for (let f = 0; f < 3; f++) P.box(2.6, 2.2, 0.05, 0, 9.4 + f * 2.9, d / 2 + 0.72, f === 1 ? '#ffd27a' : '#2a3036');
      P.use('concrete'); P.box(10, 8, 8, 0, H, -1, '#7e7a72'); P.box(13, 0.4, 11, 0, H + 8, -1, '#5a5650'); P.box(12, 3, 10, 0, H + 8.4, -1, '#3a3e42');
      P.use('metal'); for (const [x, z, a] of [[0, 4.02, 0], [0, -6.02, 0], [6.02, -1, Math.PI / 2], [-6.02, -1, Math.PI / 2]]) P.box(a ? 9 : 11, 1.8, 0.05, x, H + 9, z, '#ffd27a', a);
      P.box(13, 0.4, 11, 0, H + 11.4, -1, '#4a4844'); for (const x of [-4, 0, 3, 5]) P.beam([x, H + 11.8, -2], [x, H + 15 + (x % 2), -2], 0.08, '#2a2a28');
      for (const s of [-1, 1]) P.box(0.7, 0.5, 0.7, s * 5.8, H + 11.8, 3.6, '#fff2c8');
      for (const [u, f] of [[-9.6, 1], [8.4, 2], [-12, 0]]) P.box(1.3, 1.6, 0.08, u, 2.8 + f * 3.9, d / 2 + 0.06, '#ff8a3a');
      height = H + 15; break; }
    case 'wing': {   // крыло корпуса (+z — фасад): три этажа тёмного кирпича, окна рядами (часть горит), плоская крыша с парапетом и трубами, дверь с лампой и стальной лестницей
      const H = 12; P.use('brick'); P.box(w, H, d, 0, 0, 0, '#5e3c2e'); P.box(w + 0.3, 0.5, d + 0.3, 0, H, 0, '#4a2e24'); for (const s of [-1, 1]) P.box(w + 0.3, 0.6, 0.3, 0, H + 0.4, s * (d / 2 + 0.05), '#4a2e24');
      const cols = Math.max(3, Math.floor(w / 2.6)); for (let c = 0; c < cols; c++) for (let f = 0; f < 3; f++) { const u = -w / 2 + (c + 0.5) * w / cols; if (f === 0 && Math.abs(u) < 1.8) continue;
        for (const side of [0, 1]) windowAt(P, w, d, side, u, 1.8 + f * 3.6, 1.7, 2.0, R() < 0.3 ? 1 : winKind(R)); }
      for (let c = 0; c < 3; c++) for (let f = 0; f < 3; f++) for (const side of [2, 3]) windowAt(P, w, d, side, -d / 2 + 2 + c * (d - 4) / 2, 1.8 + f * 3.6, 1.5, 2.0, winKind(R));
      if (R() < 0.7) P.box(1.5, 1.8, 0.08, -w * 0.3, 5.6, d / 2 + 0.06, '#ff8a3a');
      P.use('metal'); P.box(1.6, 2.4, 0.1, 0, 0.9, d / 2 + 0.03, '#4a4e52'); P.box(2.8, 0.15, 1.6, 0, 0.8, d / 2 + 0.8, '#4e5256'); P.box(0.3, 0.2, 0.3, 0, 3.6, d / 2 + 0.2, '#ffe8b0');
      for (let k = 0; k < 4; k++) P.box(1.2, 0.1, 0.3, 2.2 + k * 0.32, 0.6 - k * 0.2, d / 2 + 0.8, '#4e5256');
      P.add(new THREE.CylinderGeometry(0.4, 0.4, w * 0.9, 10), '#6a5a4a', 0, H + 1.2, -d * 0.2, 0, 0, Math.PI / 2); P.box(1.4, 1.2, 1.4, w * 0.3, H + 0.4, d * 0.1, '#5a5e60');
      height = H + 1; break; }
    case 'jbarr': {   // бетонные блоки-«джерси» в ряд, со сдвигами
      P.use('concrete'); const nb = Math.max(1, Math.round(w / 2)); for (let k = 0; k < nb; k++) { const x = -w / 2 + (k + 0.5) * w / nb, a = (R() - 0.5) * 0.25, c = R() < 0.5 ? '#a8a49a' : '#9a968c';
        P.box(1.9, 0.35, 0.8, x, 0, (R() - 0.5) * 0.3, c, a); P.box(1.9, 0.6, 0.35, x, 0.35, (R() - 0.5) * 0.1, c, a); }
      height = 0.95; break; }
    case 'tanker': {   // бензовоз (перед — +x): рама, 3 оси, кабина со стеклом, цистерна с красным поясом, люки, лестница сзади
      const L = w, Wd = d, xf = L / 2, col = rand(['#a68e60', '#9c8456']), tk = rand(['#9a8a6a', '#a89470']);
      P.use('metal'); P.box(L * 0.92, 0.3, Wd * 0.56, -0.1, 0.75, 0, '#24241f');
      for (const x of [xf - 1.25, -L * 0.15, -L * 0.15 - 1.3]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.42, 14), '#1c1c1a', x, 0.55, s * (Wd / 2 - 0.25), 0, Math.PI / 2, 0);
      P.box(2.0, 1.75, Wd * 0.92, xf - 1.05, 0.95, 0, col); P.box(0.06, 0.75, Wd * 0.78, xf - 0.04, 1.85, 0, '#2a3036'); for (const s of [-1, 1]) P.box(1.0, 0.6, 0.05, xf - 1.0, 1.9, s * Wd * 0.46, '#2a3036');
      P.box(0.3, 0.5, Wd * 0.8, xf + 0.05, 0.85, 0, '#3a3a32'); P.box(0.4, 0.06, Wd * 0.92, xf - 1.05, 2.72, 0, '#7a6a4a');
      const tl = L - 2.7, tc = -L / 2 + 0.15 + tl / 2; P.add(new THREE.CylinderGeometry(1.05, 1.05, tl, 18), tk, tc, 2.05, 0, 0, 0, Math.PI / 2);
      P.add(new THREE.CylinderGeometry(1.07, 1.07, 0.6, 18), '#9a3a2a', tc, 2.05, 0, 0, 0, Math.PI / 2); for (const x of [tc - tl * 0.3, tc + tl * 0.3]) P.cyl(0.32, 0.25, x, 3.0, 0, '#6a6450', 10);
      P.box(tl * 0.9, 0.08, 0.5, tc, 3.12, 0, '#5a5444'); P.box(0.08, 2.2, 0.5, -L / 2 + 0.08, 0.9, 0, '#4a4438');
      height = 3.2; break; }
    case 'buswreck': {   // остов автобуса, полузасыпанный песком: ржавый кузов с наклоном, пустые окна, крыша, песчаный нанос с одного боку
      const L = w, Wd = d; P.use('rust'); P.add(new THREE.BoxGeometry(L, 2.7, Wd), '#a07a4a', 0, 0.75, 0, 0, 0.05, 0.06);
      for (const s of [-1, 1]) { P.add(new THREE.BoxGeometry(L * 0.86, 1.0, 0.06), '#1e1a14', -0.2, 1.45, s * (Wd / 2 + 0.01), 0, 0.05, 0.06); for (let k = 0; k < 8; k++) P.add(new THREE.BoxGeometry(0.12, 1.0, 0.08), '#7a5a36', -L * 0.43 + k * L * 0.123, 1.45, s * (Wd / 2 + 0.02), 0, 0.05, 0.06); }
      P.add(new THREE.BoxGeometry(L + 0.1, 0.25, Wd - 0.3), '#8a6a40', 0, 2.15, 0, 0, 0.05, 0.06); P.add(new THREE.BoxGeometry(0.06, 1.1, Wd * 0.8), '#1e1a14', L / 2 + 0.01, 1.4, 0, 0, 0.05, 0.06);
      for (let k = 0; k < 5; k++) P.box(0.8 + R(), 0.6, 0.05, -L / 2 + 1 + R() * (L - 2), 0.2 + R() * 1.2, (R() < 0.5 ? -1 : 1) * (Wd / 2 + 0.03), '#6a4224');
      P.use('rock'); { const g = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(L * 0.45, 1.5, 2.6); P.add(g, '#d2ae76', 0.8, -0.1, Wd / 2 + 0.6); const g2 = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); g2.scale(3, 1.2, 2); P.add(g2, '#d8b47c', -L / 2 + 1, -0.1, -Wd / 2 - 0.4); }
      height = 2.6; break; }
    case 'lhouse': {   // маяк: каменная башня на сужение с бело-красными поясами, облупленная, дверь, окна, галерея с перилами, стеклянный фонарь (горит), ржавый купол, антенна
      const YB = o.base ? 3.4 : 0; if (YB) { P.use('rock'); P.add(new THREE.CylinderGeometry(4.2, 4.4, YB, 24), '#5e5c56', 0, YB / 2, 0); for (let y = 0.6; y < YB; y += 0.6) P.add(new THREE.CylinderGeometry(4.43 - y * 0.06, 4.43 - y * 0.06, 0.05, 24), '#3e3c38', 0, y, 0);
        P.use('wood'); P.box(1.3, 2.3, 0.2, 0, 0, 4.3, '#4a3424'); P.use('metal'); for (const a of [0.9, -0.9, 2.4, -2.4]) P.box(0.6, 0.8, 0.1, Math.sin(a) * 4.32, 1.6, Math.cos(a) * 4.32, '#ffc870', a);
        for (let k = 0; k < 24; k++) { const a = k / 24 * 6.28; P.beam([Math.sin(a) * 4.0, YB, Math.cos(a) * 4.0], [Math.sin(a) * 4.0, YB + 1.0, Math.cos(a) * 4.0], 0.04, '#2a2622'); } P.add(new THREE.TorusGeometry(4.0, 0.05, 4, 32).rotateX(Math.PI / 2), '#2a2622', 0, YB + 1.0, 0); }
      const PL = YB ? { use: m => P.use(m), box: (a, b, c, x, y, z, ...r) => P.box(a, b, c, x, y + YB, z, ...r), add: (g, col, x, y, z, ...r) => P.add(g, col, x, y + YB, z, ...r), cyl: (a, h, x, y, z, ...r) => P.cyl(a, h, x, y + YB, z, ...r), beam: (a, b, ...r) => P.beam([a[0], a[1] + YB, a[2]], [b[0], b[1] + YB, b[2]], ...r) } : P;
      const H = 15, r0 = 2.5, r1 = 1.8; PL.use('plaster'); PL.add(new THREE.CylinderGeometry(r0 + 0.5, r0 + 0.7, 1.2, 16), '#a89a82', 0, 0.6, 0);
      for (let k = 0; k < 5; k++) { const y0 = 1.2 + k * H / 5, ra = r0 - (r0 - r1) * k / 5, rb = r0 - (r0 - r1) * (k + 1) / 5; PL.add(new THREE.CylinderGeometry(rb, ra, H / 5, 16), k % 2 ? '#a8442e' : '#e4dccc', 0, y0 + H / 10, 0); }
      PL.use('rock'); for (let k = 0; k < 9; k++) { const a = R() * 6.28, y = 2 + R() * (H - 3), rr = r0 - (r0 - r1) * (y - 1.2) / H; PL.box(0.5 + R() * 0.7, 0.4 + R() * 0.5, 0.06, Math.sin(a) * rr, y, Math.cos(a) * rr, '#9a8a70', a); }
      PL.use('wood'); PL.box(1.0, 2.0, 0.2, 0, 1.2, r0 - 0.05, '#5a3a22'); for (const y of [6, 10.5]) PL.box(0.5, 0.8, 0.1, 0, y, r0 - (r0 - r1) * (y - 1.2) / H, '#2a2622');
      PL.use('metal'); PL.cyl(r1 + 0.7, 0.3, 0, H + 1.2, 0, '#5a4a3c', 16); for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28; PL.beam([Math.sin(a) * (r1 + 0.65), H + 1.5, Math.cos(a) * (r1 + 0.65)], [Math.sin(a) * (r1 + 0.65), H + 2.4, Math.cos(a) * (r1 + 0.65)], 0.04, '#3a322a'); }
      PL.add(new THREE.TorusGeometry(r1 + 0.65, 0.05, 4, 24), '#3a322a', 0, H + 2.4, 0, 0, Math.PI / 2, 0);
      PL.cyl(1.2, 0.4, 0, H + 1.5, 0, '#4a3e34', 12); PL.cyl(1.05, 2.0, 0, H + 1.9, 0, '#ffe8b0', 12); for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28; PL.box(0.1, 2.0, 0.1, Math.sin(a) * 1.08, H + 1.9, Math.cos(a) * 1.08, '#3a322a'); }
      PL.use('rust'); PL.add(new THREE.SphereGeometry(1.25, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#8a4a2a', 0, H + 3.9, 0); PL.beam([0, H + 5, 0], [0, H + 7.5, 0], 0.06, '#3a322a'); PL.beam([0.6, H + 3.9, 0], [0.9, H + 6.4, 0.3], 0.04, '#3a322a');
      height = H + 5 + YB; break; }
    case 'shipwreck': {   // ржавое судно, завалившееся на борт (крен ρ): корпус со скулой, нос-клин, корма, палуба, надстройка, труба, мачты с вантами, иллюминаторы, соль вокруг
      const L = w, Wd = d, rh = 0.55, cs = Math.cos(rh), sn = Math.sin(rh), A = (g, col, x, y, z, rx2) => P.add(g, col, x, y * cs - z * sn, y * sn + z * cs, 0, rh + (rx2 || 0), 0);
      const HH = Wd * 0.75; P.use('rust');
      A(new THREE.BoxGeometry(L * 0.72, HH, Wd), '#8a5232', -L * 0.06, HH / 2 - 0.4, 0); A(new THREE.BoxGeometry(L * 0.72 + 0.05, HH * 0.4, Wd + 0.05), '#6a2a1a', -L * 0.06, HH * 0.2 - 0.4, 0); A(new THREE.BoxGeometry(L * 0.72, 0.6, Wd * 0.7), '#3a2016', -L * 0.06, -0.55, 0);
      { const g = new THREE.CylinderGeometry(Wd / 2, Wd / 2, HH, 3); g.rotateY(-Math.PI / 2); g.scale(L * 0.24 / (Wd * 0.43), 1, 1); A(g, '#7a4a2e', L * 0.3 + L * 0.02, HH / 2 - 0.4, 0); }
      A(new THREE.BoxGeometry(1.2, HH + 0.6, Wd * 0.92), '#6a3e26', -L * 0.43, HH / 2 - 0.1, 0); A(new THREE.BoxGeometry(L * 0.7, 0.2, Wd * 0.86), '#8a7458', -L * 0.06, HH - 0.38, 0); for (let k = 0; k < 6; k++) A(new THREE.BoxGeometry(L * 0.7, 0.05, 0.06), '#5a4a38', -L * 0.06, HH - 0.27, -Wd * 0.38 + k * Wd * 0.15); for (const s of [-1, 1]) A(new THREE.BoxGeometry(L * 0.72, 0.5, 0.15), '#9a3a22', -L * 0.06, HH - 0.1, s * Wd * 0.48);
      for (let k = 0; k < 7; k++) A(new THREE.BoxGeometry(0.9 + (k % 3) * 0.5, 0.8, 0.06), k % 2 ? '#a0603a' : '#5a3220', -L * 0.38 + k * L * 0.1, 0.4 + (k % 2) * 0.6, Wd / 2 + 0.02);   // ржавые потёки
      for (let k = 0; k < 9; k++) A(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 8), '#1a1410', -L * 0.34 + k * L * 0.07, HH - 1.3, Wd / 2 + 0.03, Math.PI / 2);
      P.use('metal'); A(new THREE.BoxGeometry(L * 0.2, 3.0, Wd * 0.7), '#8a6a4a', -L * 0.25, HH + 1.1, 0); A(new THREE.BoxGeometry(L * 0.13, 1.6, Wd * 0.62), '#7a5a3e', -L * 0.25, HH + 3.4, 0);
      for (let k = 0; k < 4; k++) A(new THREE.BoxGeometry(0.7, 0.55, 0.05), '#1e1a16', -L * 0.32 + k * 0.95, HH + 1.5, Wd * 0.35 + 0.02);
      P.use('rust'); A(new THREE.CylinderGeometry(0.8, 0.95, 3.4, 12), '#5a2e1c', -L * 0.37, HH + 2.0, 0); A(new THREE.CylinderGeometry(0.85, 0.85, 0.5, 12), '#2a1a12', -L * 0.37, HH + 3.5, 0);
      for (const x of [L * 0.02, L * 0.24]) { A(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), '#4a3226', x, HH + 3.1, 0); A(new THREE.CylinderGeometry(0.07, 0.07, 3.6, 5), '#4a3226', x, HH + 4.8, 0, Math.PI / 2); }
      P.use('rock'); { const g = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(L * 0.5, 1.6, Wd * 1.3); P.add(g, '#eadfc6', 0, -0.3, -Wd * 0.3); }
      height = 6; break; }
    case 'boat': {   // деревянная рыбацкая лодка в соли: днище, борта с развалом, шпангоуты, банки; flip — перевёрнута кверху дном
      const L = w, Wd = d; P.use('wood'); if (o.flip) { P.add(new THREE.BoxGeometry(L, 0.9, Wd), '#6a7a86', 0, 0.45, 0, 0, 0, 0.05); P.add(new THREE.CylinderGeometry(Wd / 2, Wd / 2, 0.9, 3), '#6a7a86', L / 2 + 0.3, 0.45, 0, 0, 0, Math.PI / 2); P.box(L, 0.12, 0.2, 0, 0.9, 0, '#4a3a2a'); for (let k = 0; k < 5; k++) P.box(0.12, 0.6, Wd + 0.1, -L / 2 + 0.6 + k * L / 5, 0.1, 0, '#4a3a2a'); height = 1; break; }
      P.box(L * 0.9, 0.12, Wd * 0.6, 0, 0.08, 0, '#5a4630'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(L, 0.7, 0.1), s < 0 ? '#9a8064' : '#8a3a2a', 0, 0.45, s * Wd * 0.42, s * 0.0, s * 0.35, 0);
      for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.1, 0.7, Wd * 0.85), '#7a6448', s * L / 2, 0.45, 0, 0, 0, s * 0.3); for (let k = 0; k < 3; k++) P.box(0.25, 0.08, Wd * 0.8, -L * 0.3 + k * L * 0.3, 0.5, 0, '#6a5438');
      for (let k = 0; k < 6; k++) P.box(0.06, 0.6, Wd * 0.8, -L * 0.4 + k * L * 0.16, 0.1, 0, '#4a3a28'); height = 0.9; break; }
    case 'pumpjack': {   // станок-качалка (голова — +x): рама-салазки, А-стойка, балансир с «головой», кривошипы с противовесами, редуктор, шатуны, шток и устьевая арматура, перила
      P.use('metal'); P.box(w, 0.4, d, 0, 0, 0, '#3a3a36'); for (const s of [-1, 1]) P.box(w, 0.12, 0.06, 0, 1.0, s * (d / 2 - 0.05), '#d8b020');
      for (const s of [-1, 1]) { P.beam([-0.6, 0.4, s * 0.9], [0.4, 4.4, 0], 0.16, '#4a4a44'); P.beam([1.4, 0.4, s * 0.9], [0.4, 4.4, 0], 0.16, '#4a4a44'); }
      P.add(new THREE.BoxGeometry(w * 0.82, 0.55, 0.4), '#9a3a24', 0.5, 4.7, 0, 0, 0, 0.08); P.box(0.5, 0.5, 0.8, 0.4, 4.25, 0, '#3a3a36');
      { const g = new THREE.CylinderGeometry(1.3, 1.3, 0.45, 14, 1, false, 0, Math.PI); g.rotateX(Math.PI / 2); P.add(g, '#9a3a24', w * 0.42, 4.6, 0, 0, 0, Math.PI / 2 + 0.08); }
      P.beam([w * 0.42 + 1.3, 4.7, 0], [w * 0.42 + 1.3, 0.9, 0], 0.03, '#2a2a28'); P.cyl(0.08, 1.4, w * 0.42 + 1.3, 0.4, 0, '#8a8a80', 6); P.box(0.5, 0.5, 0.5, w * 0.42 + 1.3, 0.4, 0, '#5a5a52'); P.box(0.9, 0.12, 0.12, w * 0.42 + 1.3, 0.75, 0, '#d8b020');
      P.box(1.4, 1.2, 1.3, -w * 0.3, 0.4, 0, '#4a4a44'); for (const s of [-1, 1]) { P.add(new THREE.CylinderGeometry(1.1, 1.1, 0.25, 14), '#5a3a28', -w * 0.33, 1.6, s * 0.85, 0, Math.PI / 2, 0); P.box(0.9, 1.4, 0.3, -w * 0.33 - 0.6, 0.9, s * 0.85, '#3a3a36'); P.beam([-w * 0.33 + 0.4, 2.0, s * 0.85], [-w * 0.32, 4.6, s * 0.3], 0.07, '#4a4a44'); }
      height = 5.2; break; }
    case 'mineadit': {   // вход в шахту (+z — к зрителю): деревянная крепь-портал, тёмный зев, лебёдка с колесом, бочка, фонарь; скальный навал вокруг
      P.use('rock'); P.rock(R, w * 0.7, 4.2, d * 0.6, 0, 1.6, -d * 0.25, '#7a4232', false, 1); P.box(w * 0.42, 3.0, 0.3, 0, 0, d * 0.05, '#0c0a08');
      P.use('wood'); for (const s of [-1, 1]) { P.box(0.4, 3.4, 0.4, s * w * 0.24, 0, d * 0.12, '#5a4230'); P.add(new THREE.BoxGeometry(0.3, 3.2, 0.3), '#4a3626', s * w * 0.3, 1.5, d * 0.3, 0, 0, s * 0.25); }
      P.box(w * 0.6, 0.45, 0.5, 0, 3.4, d * 0.12, '#5a4230'); P.box(w * 0.66, 0.3, 0.4, 0, 3.85, d * 0.12, '#4a3626');
      for (const s of [-1, 1]) P.box(0.25, 2.6, 0.25, w * 0.42 + s * 0.6, 0, d * 0.3, '#5a4230'); P.box(1.6, 0.25, 0.3, w * 0.42, 2.6, d * 0.3, '#5a4230');
      P.use('metal'); P.add(new THREE.TorusGeometry(0.55, 0.06, 6, 14), '#3a3430', w * 0.42, 2.6, d * 0.3 + 0.2); P.beam([w * 0.42, 2.0, d * 0.3 + 0.2], [w * 0.42, 0.6, d * 0.3 + 0.2], 0.02, '#2a2622');
      P.box(0.3, 0.4, 0.2, -w * 0.24, 2.8, d * 0.2, '#ffd27a'); P.use('wood'); P.cyl(0.4, 0.9, -w * 0.4, 0, d * 0.4, '#6a4a30', 10);
      height = 4; break; }
    case 'adobe': {   // глинобитный дом: плоская крыша с парапетом, торчащие балки, маленькие окна и дверь, ковёр на стене, лестница на крышу; fl — этажей, arch — арка-проход
      const fl = o.fl || 1, H = 3.2 * fl, col = rand(['#c8a070', '#c09868', '#d0a878']), dk = C(col).multiplyScalar(0.8).getStyle(); P.use('plaster'); P.box(w, H, d, 0, 0, 0, col); for (const s of [-1, 1]) P.box(w + 0.1, 0.6, 0.35, 0, H, s * (d / 2 - 0.12), col); for (const s of [-1, 1]) P.box(0.35, 0.6, d, s * (w / 2 - 0.12), H, 0, col);
      if (fl > 1) { P.box(w * 0.55, 3.0, d * 0.6, -w * 0.18, H, -d * 0.12, col); P.box(w * 0.55 + 0.1, 0.5, 0.3, -w * 0.18, H + 3.0, d * 0.18, col); }
      P.use('wood'); for (let k = 0; k < Math.floor(w / 1.4); k++) P.box(0.18, 0.18, 0.7, -w / 2 + 0.8 + k * 1.4, H - 0.5, d / 2 + 0.2, '#5a4030');
      P.box(1.1, 2.0, 0.1, w * 0.18, 0, d / 2 + 0.02, '#4a3020'); for (let f = 0; f < fl; f++) for (const x of [-w * 0.3, w * 0.38]) P.box(0.7, 0.7, 0.08, x, 1.3 + f * 3.2, d / 2 + 0.02, f === 0 && R() < 0.4 ? '#ffd27a' : '#2a221a');
      if (R() < 0.7) { P.use('canvas'); P.box(1.4, 1.8, 0.05, -w * 0.05, 1.0 + (fl - 1) * 3.2, d / 2 + 0.05, rand(['#a8302a', '#8a2a4a', '#2a4a8a'])); P.box(1.2, 1.5, 0.06, -w * 0.05, 1.15 + (fl - 1) * 3.2, d / 2 + 0.06, rand(['#d8a040', '#c8b070'])); }
      P.use('wood'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.1, H + 0.6, 0.1), '#6a4a30', w / 2 + 0.4, H / 2, s * 0.35, 0, 0, -0.18); for (let k = 0; k < Math.round(H / 0.5); k++) P.box(0.08, 0.06, 0.8, w / 2 + 0.4 - (k * 0.5 - H / 2) * 0.18 - 0.05, k * 0.5 + 0.3, 0, '#6a4a30');
      if (o.arch) { P.use('plaster'); P.box(2, 3.2, 1.2, -w / 2 - 1.6, 0, d * 0.2, dk); P.box(2, 3.2, 1.2, -w / 2 - 5.2, 0, d * 0.2, dk); P.box(5.6, 1.2, 1.2, -w / 2 - 3.4, 3.2, d * 0.2, dk); }
      P.use('metal'); if (R() < 0.5) { P.add(new THREE.SphereGeometry(0.5, 10, 6, 0, 6.28, 0, 1.2), '#c8c4b8', w * 0.3, H + 0.9, -d * 0.2, 0.6, 0, 0); }
      height = H + 0.6 + (fl > 1 ? 3 : 0); break; }
    case 'pavilion': {   // шатёр: круглые стенки, конус крыши с полосами, навершие с флажком, откинутый полог
      const r = w / 2, c1 = o.col || '#a8302a', c2 = o.col2 || '#d8b060'; P.use('canvas'); P.add(new THREE.CylinderGeometry(r, r, 2.2, 16, 1, true), c1, 0, 1.1, 0);
      for (let k = 0; k < 8; k++) { const g = new THREE.ConeGeometry(r + 0.5, 2.6, 16, 1, true, k * Math.PI / 4, Math.PI / 8); P.add(g, c2, 0, 3.5, 0); } P.add(new THREE.ConeGeometry(r + 0.45, 2.58, 16, 1, true), c1, 0, 3.5, 0);
      P.box(1.4, 2.0, 0.05, 0, 0, r + 0.02, '#2a1a12'); P.add(new THREE.BoxGeometry(1.0, 2.0, 0.05), c2, 1.0, 1.0, r + 0.3, 0, -0.6, 0);
      P.use('wood'); P.cyl(0.06, 1.6, 0, 4.6, 0, '#5a4030', 5); P.use('canvas'); P.box(0.7, 0.4, 0.03, 0.35, 5.8, 0, c1); height = 4.8; break; }
    case 'jeep': {   // джип/пикап (перед — +x): кузов, капот, рама лобового стекла, дуги, колёса, запаска; mg — пулемёт на турели
      const col = rand(['#b09a6a', '#a08a5a', '#c0aa78']); P.use('metal'); for (const x of [w * 0.32, -w * 0.3]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.42, 0.42, 0.32, 12), '#1c1c1a', x, 0.42, s * (d / 2 - 0.1), 0, Math.PI / 2, 0);
      P.box(w, 0.7, d - 0.2, 0, 0.55, 0, col); P.box(w * 0.32, 0.25, d - 0.3, w * 0.33, 1.25, 0, C(col).multiplyScalar(0.9).getStyle()); P.box(0.06, 0.8, d - 0.3, w * 0.15, 1.25, 0, '#2a2a28'); P.box(0.03, 0.6, d - 0.5, w * 0.16, 1.35, 0, '#6a8090');
      for (const s of [-1, 1]) P.beam([w * 0.1, 1.25, s * (d / 2 - 0.2)], [-w * 0.1, 2.2, s * (d / 2 - 0.2)], 0.05, '#2a2a28'); P.beam([-w * 0.1, 2.2, -(d / 2 - 0.2)], [-w * 0.1, 2.2, d / 2 - 0.2], 0.05, '#2a2a28');
      P.add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12), '#1c1c1a', -w / 2 - 0.15, 1.0, 0, 0, 0, Math.PI / 2); P.box(0.5, 0.3, 0.6, w / 2 + 0.05, 0.55, 0, '#3a3a36');
      if (o.mg) { P.cyl(0.08, 1.0, -w * 0.22, 1.25, 0, '#2a2a28', 6); P.box(0.9, 0.22, 0.2, -w * 0.18, 2.2, 0, '#1e1e1c'); P.beam([-w * 0.1, 2.25, 0], [w * 0.25, 2.3, 0], 0.04, '#1e1e1c'); P.box(0.05, 0.5, 0.6, -w * 0.05, 2.1, 0, '#4a4a44'); }
      else { P.box(w * 0.42, 0.5, 0.06, -w * 0.25, 1.1, d / 2 - 0.13, col); P.box(w * 0.42, 0.5, 0.06, -w * 0.25, 1.1, -d / 2 + 0.13, col); P.use('canvas'); P.box(w * 0.3, 0.4, d * 0.6, -w * 0.25, 1.0, 0, '#6a6a4a'); }
      height = 2.3; break; }
    case 'fwall': {   // стена крепости: наклонная кладка (широкий цоколь из камня, глина выше), боевой ход, зубцы с обеих сторон, бойницы
      const H = 7, c = '#c8a46c', cs = '#a88a5a'; P.use('rock'); P.box(w, 2.2, d + 1.0, 0, 0, 0, cs); P.use('plaster'); P.box(w, H - 2.2, d, 0, 2.2, 0, c); P.box(w, 0.25, d + 0.1, 0, 2.2, 0, '#b8945e');
      for (const s of [-1, 1]) { const nM = Math.max(2, Math.round(w / 1.6)); for (let k = 0; k < nM; k++) P.box(w / nM * 0.55, 1.0, 0.6, -w / 2 + (k + 0.5) * w / nM, H, s * (d / 2 - 0.3), c); for (let k = 0; k < Math.floor(w / 3); k++) P.box(0.3, 0.9, 0.05, -w / 2 + 1.5 + k * 3, 4.2, s * (d / 2 + 0.01), '#3a2a1a'); }
      P.box(w, 0.1, d - 1.2, 0, H - 0.05, 0, '#b8945e'); for (let k = 0; k < Math.floor(w / 2.5); k++) P.box(0.5 + R() * 0.8, 0.4, 0.06, -w / 2 + 1 + R() * (w - 2), 2.6 + R() * 3.5, (R() < 0.5 ? -1 : 1) * (d / 2 + 0.02), '#b08a58');
      height = H + 1; break; }
    case 'ftower': {   // угловая башня: наклонный ствол из камня и глины, зубцы, беседка с четырёхскатной крышей, прожекторы, бойницы
      const H = 11, c = '#c4a068'; P.use('rock'); P.box(w + 1.2, 3, d + 1.2, 0, 0, 0, '#a88a5a'); P.use('plaster'); P.box(w, H - 3, d, 0, 3, 0, c); P.box(w + 0.4, 0.4, d + 0.4, 0, H, 0, '#b8945e');
      for (const [x, z, a] of [[0, d / 2 + 0.1, 0], [0, -d / 2 - 0.1, 0], [w / 2 + 0.1, 0, Math.PI / 2], [-w / 2 - 0.1, 0, Math.PI / 2]]) { for (let k = 0; k < 4; k++) { const off = -w / 2 + 1.1 + k * (w - 2.2) / 3; P.box(1.0, 1.1, 0.6, a ? x : off, H + 0.4, a ? off : z, c, a); } P.box(0.35, 1.0, 0.06, x, 6, z, '#2a1a10', a); P.box(0.35, 1.0, 0.06, x, 8.6, z, '#2a1a10', a); }
      P.use('wood'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.25, 2.4, 0.25, a * (w / 2 - 1.4), H + 0.4, b * (d / 2 - 1.4), '#5a4030'); P.box(w - 1.8, 0.6, d - 1.8, 0, H + 1.4, 0, '#6a4a30');
      P.use('rust'); P.add(new THREE.ConeGeometry((w - 1) * 0.75, 1.8, 4), '#7a4a30', 0, H + 3.7, 0, Math.PI / 4); P.use('metal'); for (const s of [-1, 1]) { P.box(0.5, 0.4, 0.4, s * 1.2, H + 2.9, d / 2 - 1.2, '#fff2c8'); }
      height = H + 4.6; break; }
    case 'quay': {   // набережная (река — −z): бетонная стенка до дна, кордон, тумбы, покрышки-отбойники, лестница
      P.use('concrete'); P.box(w, 3.4, d, 0, -3.1, 0, '#8a8a84'); P.box(w + 0.02, 0.3, d + 0.2, 0, 0.3, -0.1, '#9a9a92'); P.box(w, 0.2, 0.15, 0, 0.3, -d / 2 - 0.12, '#d0b030');
      P.use('metal'); P.cyl(0.25, 0.5, 0, 0.6, -d / 2 + 0.4, '#2a2a28', 8); P.cyl(0.35, 0.1, 0, 1.05, -d / 2 + 0.4, '#2a2a28', 8);
      P.use('rubber'); for (const x of [-w / 4, w / 4]) P.add(new THREE.TorusGeometry(0.45, 0.17, 6, 12), '#1a1a18', x, -0.6, -d / 2 - 0.2, 0, 0, 0);
      height = 1; break; }
    case 'barge': {   // ржавая баржа на воде (нос — +x): корпус с фальшбортом, трюм, рубка на корме с окнами и мачтой; load — бочки в трюме
      const L = w, Wd = d; P.use('rust'); P.box(L, 2.2, Wd, 0, 0, 0, '#6a3a26'); P.box(L, 0.8, Wd + 0.05, 0, 0, 0, '#3a2a20');
      { const g = new THREE.CylinderGeometry(Wd / 2, Wd / 2, 2.2, 3); g.rotateY(-Math.PI / 2); g.scale(1.8 / (Wd * 0.43), 1, 1); P.add(g, '#6a3a26', L / 2 + 0.7, 1.1, 0); }
      for (const s of [-1, 1]) P.box(L, 0.8, 0.2, 0, 2.2, s * (Wd / 2 - 0.1), '#7a4a30'); P.box(L - 1, 0.1, Wd - 0.6, 0, 1.8, 0, '#3a3430');
      P.use('metal'); P.box(5, 3.2, Wd - 1.4, -L / 2 + 3, 2.2, 0, '#c8c0b0'); P.box(3.6, 1.8, Wd - 2.2, -L / 2 + 3.2, 5.4, 0, '#d8d0c0'); for (let k = 0; k < 4; k++) P.box(0.6, 0.5, 0.05, -L / 2 + 1.8 + k * 0.85, 6.3, (Wd - 2.2) / 2 + 0.01, '#ffd27a');
      P.cyl(0.08, 3, -L / 2 + 3, 7.2, 0, '#3a3a38', 5); P.use('rubber'); for (let k = 0; k < 6; k++) P.add(new THREE.TorusGeometry(0.4, 0.15, 6, 10), '#1a1a18', -L / 2 + 6 + k * (L - 8) / 5, 1.4, Wd / 2 + 0.15, 0, 0, 0);
      if (o.load === 'cont') { P.use('metal'); const CC = ['#2e4a7a', '#8a2e24', '#3a6a44', '#b8862a', '#6a6e72', '#7a3a5a']; for (let x = -L / 2 + 6.4; x + 6.1 < L / 2 - 0.6; x += 6.3) for (const z of [-1.4, 1.4]) { const lv = 1 + ((x * 7 + z * 3) & 1); for (let l = 0; l < lv; l++) { const c = CC[((x * 3 + z * 5 + l * 7) & 255) % CC.length], y = 1.85 + l * 2.6;   /* контейнеры в трюме: 2 ряда, штабель 1–2 */
        P.box(6.0, 2.55, 2.4, x + 3.05, y, z, c); for (let k = 0; k < 14; k++) for (const sz of [-1, 1]) P.box(0.08, 2.3, 0.04, x + 0.4 + k * 0.4, y + 0.12, z + sz * 1.22, C(c).multiplyScalar(0.75).getStyle()); P.box(0.06, 2.5, 2.42, x + 6.04, y + 0.02, z, C(c).multiplyScalar(0.6).getStyle()); } } }
      else if (o.load) { P.use('metal'); for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) P.cyl(0.32, 0.95, -L / 2 + 7 + i * 1.2, 1.85, -1.8 + j * 1.2, ['#3a5a8a', '#8a3a2a', '#4a6a3a', '#6a6a6a'][(i + j) % 4], 8); }
      height = 3; break; }
    case 'pboat': {   // патрульный катер: корпус, рубка, пулемёт
      P.use('metal'); P.box(w, 1.0, d, 0, 0, 0, '#5a6068'); { const g = new THREE.CylinderGeometry(d / 2, d / 2, 1.0, 3); g.rotateY(-Math.PI / 2); g.scale(1.2 / (d * 0.43), 1, 1); P.add(g, '#5a6068', w / 2 + 0.5, 0.5, 0); }
      P.box(2.2, 1.4, d * 0.7, -0.4, 1.0, 0, '#6a7078'); P.box(0.05, 0.4, d * 0.6, 0.72, 1.9, 0, '#8aa0b0'); P.cyl(0.05, 0.6, 1.8, 1.0, 0, '#2a2a28', 5); P.box(0.8, 0.12, 0.12, 2.1, 1.6, 0, '#1a1a18'); height = 2.6; break; }
    case 'pcrane': {   // портальный кран на рельсах: портал на тележках, поворотная платформа с кабиной, стрела к реке (−z) с гаком и поддоном бочек
      const Y = '#b8962a', G = o.yel ? '#c8a228' : '#5a6a4a'; P.use('metal'); for (const s of [-1, 1]) { P.box(w + 1, 0.8, 1.0, 0, 0, s * d / 2, '#2a2a28'); P.box(0.5, 0.4, 1.2, s * (w / 2 + 0.6), 0.2, s * d / 2, '#d0b030'); }
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.beam([a * w / 2, 0.8, b * d / 2], [a * 1.6, 8, b * 1.4], 0.35, G); P.box(4.4, 0.8, 4.0, 0, 8, 0, G);
      P.box(4.6, 3.2, 4.2, 0.2, 8.8, 0.4, G); P.box(4.62, 0.9, 1.0, 0.2, 10.4, 2.4, '#ffd27a'); P.box(2.2, 1.6, 2.2, -2.2, 8.8, 1.6, '#4a5a40');
      P.beam([0, 10.5, -1.4], [0, 20, -12], 0.4, Y); P.beam([0.9, 10.5, -1.4], [0.5, 20, -12], 0.25, Y); P.beam([0, 12, 2.0], [0, 15.5, 0.2], 0.3, Y); P.beam([0, 15.5, 0.2], [0, 20, -12], 0.06, '#2a2a28');
      P.beam([0.2, 20, -12], [0.2, 8, -12], 0.04, '#2a2a28'); P.add(new THREE.TorusGeometry(0.3, 0.07, 6, 10, 4.5), '#2a2a28', 0.2, 7.6, -12); for (const s of [-1, 1]) P.beam([0.2, 7.4, -12], [s * 1.0, 5.6, -12], 0.03, '#2a2a28');
      P.box(2.2, 0.15, 2.2, 0.2, 5.4, -12, '#6a4a30'); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) P.cyl(0.32, 0.95, -0.3 + i * 1.0, 5.55, -12.5 + j * 1.0, ['#3a5a8a', '#8a3a2a'][(i + j) % 2], 8);
      height = 13; break; }
    case 'ftank': {   // вертикальный резервуар в бетонной обваловке: обечайка с поясами и потёками ржавчины, винтовая лестница, перила по крыше, дыхательные клапаны, фонарь
      const S = Math.min(w, d), Rt = S * 0.37, H = o.th || 11, sh = o.grey ? '#8e8c86' : '#d6d2c6', rr = rng(((o.x * 7 + o.z * 13) | 0) + 5), Y = '#d0a828';
      P.use('concrete'); for (const s of [-1, 1]) { P.box(w, 1.3, 0.5, 0, 0, s * (d / 2 - 0.25), '#8a8880'); P.box(0.5, 1.3, d - 1, s * (w / 2 - 0.25), 0, 0, '#8a8880'); } P.box(w - 1, 0.05, d - 1, 0, 0, 0, '#5e5e58');
      P.use('metal'); P.cyl(Rt + 0.3, 0.5, 0, 0, 0, '#6a6a64', 28); P.cyl(Rt, H, 0, 0.3, 0, sh, 32); for (let y = 2; y < H; y += 1.8) P.cyl(Rt + 0.03, 0.07, 0, y, 0, o.grey ? '#7a7872' : '#b4b0a4', 32);
      for (let k = 0; k < 22; k++) { const a = rr() * 6.283, L = 0.6 + rr() * 2.2, wd = 0.06 + rr() * 0.12; P.box(wd, L, 0.03, Math.cos(a) * (Rt + 0.01), H - L - rr() * 4, Math.sin(a) * (Rt + 0.01), o.grey ? (rr() < 0.5 ? '#7a6a58' : '#6e6252') : (rr() < 0.5 ? '#b89a78' : '#a88a6a'), Math.PI / 2 - a); }
      P.add(new THREE.ConeGeometry(Rt + 0.1, 1.1, 32), o.grey ? '#7e7c76' : '#c4c0b4', 0, H + 0.85, 0);
      for (let k = 0; k < 28; k++) { const a = k / 28 * 6.283; P.box(0.07, 1.0, 0.07, Math.cos(a) * (Rt - 0.15), H + 0.3, Math.sin(a) * (Rt - 0.15), Y); }
      P.add(new THREE.TorusGeometry(Rt - 0.15, 0.05, 4, 48), Y, 0, H + 1.3, 0, 0, Math.PI / 2, 0); P.add(new THREE.TorusGeometry(Rt - 0.15, 0.04, 4, 48), Y, 0, H + 0.8, 0, 0, Math.PI / 2, 0);
      { const a0 = rr() * 6.283, N = 30; let pv = null, pr2 = null; for (let i = 0; i <= N; i++) { const t = i / N, a = a0 + t * 2.4, y = 0.3 + t * H, c = [Math.cos(a) * (Rt + 0.6), y, Math.sin(a) * (Rt + 0.6)], r2v = [Math.cos(a) * (Rt + 1.05), y + 1.0, Math.sin(a) * (Rt + 1.05)];   // винтовая лестница: косоур, ступени, перила
        P.box(0.9, 0.06, 0.32, c[0], c[1], c[2], '#6a6a66', -a); if (pv) { P.beam(pv, c, 0.1, Y); P.beam(pr2, r2v, 0.06, Y); } if (i % 3 === 0) P.beam([Math.cos(a) * (Rt + 1.05), y, Math.sin(a) * (Rt + 1.05)], r2v, 0.05, Y); pv = c; pr2 = r2v; } }
      for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.4; P.cyl(0.25, 0.6, Math.cos(a) * Rt * 0.5, H + 0.6, Math.sin(a) * Rt * 0.5, '#5a5a56', 8); }
      P.box(0.35, 0.3, 0.35, 0, H + 1.4, 0, '#ffd27a'); for (const s of [-1, 1]) { P.cyl(0.35, 1.5, s * (Rt + 1.2), 0, -Rt * 0.6, '#a8aaa8', 10); P.add(new THREE.TorusGeometry(0.28, 0.06, 6, 12), '#c8241e', s * (Rt + 1.2), 1.7, -Rt * 0.6, 0, Math.PI / 2, 0); }
      height = H + 1.5; break; }
    case 'pumpshed': {   // насосная под навесом: колонны, двускатная крыша из профлиста, три насоса с моторами, коллектор труб, задвижки с красными штурвалами, шкаф, фонари
      P.use('metal'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) P.box(0.3, 4.6, 0.3, a * (w / 2 - 0.3), 0, b * (d / 2 - 0.3), '#4a4e52');
      for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w + 0.6, 0.12, d / 2 + 0.5), '#3e4448', 0, 5.0, s * d / 4, 0, s * 0.18, 0);
      for (let k = 0; k < 3; k++) { const x = -w / 3 + k * w / 3; P.use('concrete'); P.box(2.2, 0.4, 1.4, x, 0, 0.4, '#7a7a74'); P.use('metal'); P.add(new THREE.CylinderGeometry(0.45, 0.45, 1.4, 14), '#2a5aa0', x - 0.3, 0.95, 0.4, 0, 0, Math.PI / 2); P.cyl(0.5, 0.9, x + 0.6, 0.4, 0.4, '#3a6ab0', 14);
        P.cyl(0.18, 1.6, x + 0.6, 1.3, 0.4, '#b8bcc0', 10); P.add(new THREE.TorusGeometry(0.28, 0.05, 6, 12), '#c8241e', x + 0.6, 2.2, 0.75, 0, 0, 0); }
      P.add(new THREE.CylinderGeometry(0.32, 0.32, w - 0.6, 12), '#b8bcc0', 0, 2.9, 0.4, 0, 0, Math.PI / 2); P.add(new THREE.CylinderGeometry(0.4, 0.4, w + 4, 12), '#a8a8a2', 0, 1.0, -d / 2 + 0.8, 0, 0, Math.PI / 2);
      P.box(1.4, 2.0, 0.6, w / 2 - 1.2, 0, -d / 2 + 1.6, '#8a9094'); P.box(0.4, 0.2, 0.3, -w / 4, 4.7, 0, '#ffd27a'); P.box(0.4, 0.2, 0.3, w / 4, 4.7, 0, '#ffd27a'); height = 5.2; break; }
    case 'loadrack': {   // наливная эстакада: рельсы, три ж/д-цистерны, навес на колоннах, площадка обслуживания с перилами, наливные стояки
      P.use('metal'); for (const s of [-0.75, 0.75]) P.box(w + 4, 0.14, 0.12, 0, 0.05, s, '#5b5550'); P.use('wood'); for (let x = -w / 2 - 2; x < w / 2 + 2; x += 0.9) P.box(0.25, 0.08, 2.4, x, 0, 0, '#3a2e24');
      P.use('rust'); for (let k = 0; k < 3; k++) { const x = -w / 3 + k * w / 3, L = w / 3 - 1.4; P.box(L, 0.4, 2.4, x, 0.9, 0, '#2a2624'); for (const e of [-1, 1]) { P.box(2.2, 0.7, 2.2, x + e * (L / 2 - 1.4), 0.2, 0, '#2a2624'); }
        P.add(new THREE.CylinderGeometry(1.45, 1.45, L - 0.6, 18), k === 1 ? '#5a4a3a' : '#6a5038', x, 2.75, 0, 0, 0, Math.PI / 2); for (const e of [-1, 1]) P.add(new THREE.SphereGeometry(1.45, 14, 8).scale(0.25, 1, 1), '#5a4632', x + e * (L / 2 - 0.3), 2.75, 0);
        P.cyl(0.4, 0.5, x, 4.1, 0, '#4a3a2a', 10); P.box(L - 1, 0.05, 0.6, x, 4.2, 0, '#3a3430'); }
      P.use('metal'); for (let x = -w / 2; x <= w / 2 + 0.1; x += w / 6) { P.box(0.35, 7.2, 0.35, x, 0, -d / 2 + 0.4, '#4a4e52'); P.box(0.3, 7.2, 0.3, x, 0, d / 2 - 0.4, '#4a4e52'); P.beam([x, 5.4, -d / 2 + 0.4], [x, 5.4, -2.2], 0.15, '#4a4e52'); P.beam([x, 5.4, -2.2], [x, 3.6, -0.4], 0.1, '#b8bcc0'); }
      P.add(new THREE.BoxGeometry(w + 1, 0.14, d + 1), '#3a4044', 0, 7.4, 0, 0, 0.08, 0); P.box(w, 0.1, 1.8, 0, 5.2, -d / 2 + 1.4, '#5a5e60'); P.box(w, 0.06, 0.06, 0, 6.2, -d / 2 + 2.3, '#d0a828'); for (let x = -w / 2; x < w / 2; x += 1.5) P.box(0.05, 1.0, 0.05, x, 5.2, -d / 2 + 2.3, '#d0a828');
      for (let x = -w / 2 + 2; x < w / 2; x += 6) P.box(0.5, 0.25, 0.4, x, 7.1, 0, '#ffd27a'); height = 7.6; break; }
    case 'brickwt': {   // старая кирпичная водонапорная башня: ствол с арочными окнами и тягами, расширенный бак-фонарь, шатровая крыша, дверь
      const Rb = Math.min(w, d) * 0.4, rr = rng(((o.x * 3 + o.z * 5) | 0) + 2); P.use('brick'); P.cyl(Rb, 13, 0, 0, 0, '#8a4a34', 20); for (let y = 2.5; y < 13; y += 3.2) P.cyl(Rb + 0.12, 0.3, 0, y, 0, '#9a5a40', 20);
      for (let k = 0; k < 40; k++) { const a = rr() * 6.283; P.box(0.6, 0.25, 0.04, Math.cos(a) * (Rb + 0.01), rr() * 12.5, Math.sin(a) * (Rb + 0.01), rr() < 0.5 ? '#6a3a28' : '#a86a4a', Math.PI / 2 - a); }
      for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) { const a = k * 1.571 + r * 0.6, y = 4 + r * 3.2; P.box(0.6, 1.2, 0.06, Math.cos(a) * (Rb + 0.02), y, Math.sin(a) * (Rb + 0.02), r === 1 && k === 2 ? '#ffd27a' : '#1e1a18', Math.PI / 2 - a); }
      P.cyl(Rb + 0.9, 0.5, 0, 13, 0, '#9a5a40', 20); P.cyl(Rb + 0.8, 3.6, 0, 13.5, 0, '#8e5038', 20); for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; P.box(0.5, 1.4, 0.06, Math.cos(a) * (Rb + 0.82), 14.6, Math.sin(a) * (Rb + 0.82), '#2a2220', Math.PI / 2 - a); }
      P.use('metal'); P.add(new THREE.ConeGeometry(Rb + 1.3, 2.6, 20), '#4a4440', 0, 18.4, 0); P.cyl(0.1, 1.2, 0, 19.6, 0, '#3a3430', 6); P.use('wood'); P.box(1.2, 2.2, 0.1, 0, 0, Rb + 0.02, '#4a3020'); height = 19; break; }
    case 'radome': {   // купол-обтекатель РЛС: бетонный цилиндр-основание с дверью и окнами, площадка с перилами, белая геодезическая сфера с рёбрами
      const Rd = Math.min(w, d) * 0.45; P.use('concrete'); P.cyl(Rd * 0.85, 3.2, 0, 0, 0, '#9a968c', 24); P.box(1.2, 2.1, 0.1, 0, 0, Rd * 0.85, '#4a4e50'); for (const a of [0.9, 2.3, 4.0, 5.2]) P.box(0.8, 0.5, 0.06, Math.cos(a) * Rd * 0.86, 2.0, Math.sin(a) * Rd * 0.86, '#2a2e30', Math.PI / 2 - a);
      P.cyl(Rd + 0.4, 0.3, 0, 3.2, 0, '#8a867c', 28); P.use('metal'); for (let k = 0; k < 28; k++) { const a = k / 28 * 6.283; P.box(0.06, 1.0, 0.06, Math.cos(a) * (Rd + 0.3), 3.5, Math.sin(a) * (Rd + 0.3), '#c8a020'); } P.add(new THREE.TorusGeometry(Rd + 0.3, 0.04, 4, 48), '#c8a020', 0, 4.5, 0, 0, Math.PI / 2, 0);
      const g = new THREE.IcosahedronGeometry(Rd, 2); P.use('plaster'); P.add(g, '#ecebe4', 0, 3.5 + Rd * 0.8, 0); P.use('metal'); { const ge = new THREE.EdgesGeometry(g), pa = ge.attributes.position; for (let i = 0; i < pa.count; i += 2) { const a = [pa.getX(i), pa.getY(i) + 3.5 + Rd * 0.8, pa.getZ(i)], b = [pa.getX(i + 1), pa.getY(i + 1) + 3.5 + Rd * 0.8, pa.getZ(i + 1)]; if (a[1] > 3.6 && b[1] > 3.6) P.beam(a, b, 0.05, '#bcbab2'); } }
      P.box(0.25, 0.25, 0.25, 0, 3.5 + Rd * 1.8, 0, '#ff3a2a'); height = 3.5 + Rd * 1.8; break; }
    case 'admhq': {   // здание штаба флота (классицизм): корпус на рустованном цоколе, 3 этажа, светящиеся окна с наличниками, карниз, мансарда с люкарнами и трубами,
      // центральный портик из 6 колонн, фронтон с часами, парадная лестница со львами на тумбах, флагшток. Корпус z ∈ [−d/2, d/2−10], портик до d/2−6, лестница до d/2
      const st = '#d6ccb6', st2 = '#c4b8a0', dk = '#8a8272', zb = -d / 2, ze = d / 2 - 10, zc = (zb + ze) / 2, D = ze - zb, H = 13.2, rr = rng(((o.x * 11 + o.z * 3) | 0) + 7);
      P.use('rock'); P.box(w, 1.4, D, 0, 0, zc, st2); for (let x = -w / 2 + 1; x < w / 2; x += 2) P.box(1.9, 0.12, 0.05, x, 0.6, ze + 0.01, dk);
      P.use('plaster'); P.box(w, H - 1.4, D, 0, 1.4, zc, st); for (const y of [5.2, 9.2]) P.box(w + 0.2, 0.25, D + 0.2, 0, y, zc, st2); P.box(w + 0.8, 0.6, D + 0.8, 0, H, zc, st2); P.box(w + 0.4, 0.9, D + 0.4, 0, H + 0.6, zc, '#ccc2aa');
      for (let f = 0; f < 3; f++) for (let x = -w / 2 + 2; x <= w / 2 - 2; x += 3.2) { if (Math.abs(x) < 7.5) continue; const y = 2.2 + f * 4, lit = rr() < 0.65;
        P.box(1.3, 2.3, 0.1, x, y, ze + 0.02, lit ? (rr() < 0.5 ? '#ffd27a' : '#ffe8b0') : '#2a2e34'); P.box(1.6, 0.25, 0.2, x, y + 2.35, ze + 0.06, st2); P.box(1.5, 0.15, 0.25, x, y - 0.15, ze + 0.06, st2);
        if (f === 1) P.add(new THREE.ConeGeometry(1.0, 0.5, 4, 1), st2, x, y + 2.85, ze + 0.1, Math.PI / 4); }
      for (let f = 0; f < 3; f++) for (let z = zb + 2; z <= ze - 2; z += 3.2) for (const s of [-1, 1]) P.box(0.1, 2.3, 1.3, s * (w / 2 + 0.02), 2.2 + f * 4, z, rr() < 0.5 ? '#ffd27a' : '#2a2e34');
      P.use('metal'); { const g = new THREE.BoxGeometry(w - 1, 4.2, D - 1); const pa = g.attributes.position; for (let i = 0; i < pa.count; i++) if (pa.getY(i) > 0) { pa.setX(i, pa.getX(i) * 0.9); pa.setZ(i, pa.getZ(i) * 0.55); } g.computeVertexNormals(); P.add(g, '#4a4e54', 0, H + 1.5 + 2.1, zc); }   // мансарда
      for (let x = -w / 2 + 3; x < w / 2 - 2; x += 4) { if (Math.abs(x) < 7) continue; P.box(1.4, 1.8, 1.4, x, H + 1.9, ze - 1.6, '#5a5e64'); P.box(0.9, 1.1, 0.05, x, H + 2.1, ze - 0.88, rr() < 0.5 ? '#ffe8b0' : '#22262c'); P.add(new THREE.ConeGeometry(1.1, 0.8, 4), '#3e4248', x, H + 4.1, ze - 1.6, Math.PI / 4); }
      P.use('brick'); for (const x of [-w / 2 + 4, -w / 4, w / 4, w / 2 - 4]) for (const z of [zb + 3, ze - 4]) P.box(1.0, 3.0, 1.4, x, H + 3, z, '#8a6a58');
      P.use('plaster'); P.box(15, H + 0.6, 1.2, 0, 0, ze + 0.6, st2);   // центральный ризалит
      for (let k = 0; k < 6; k++) { const x = -6.25 + k * 2.5; P.cyl(0.55, 9.2, x, 2.4, ze + 3.2, '#e4dccb', 16); P.box(1.3, 0.4, 1.3, x, 2.2, ze + 3.2, st2); P.box(1.4, 0.45, 1.4, x, 11.6, ze + 3.2, st2); }
      P.box(15.2, 1.2, 4.6, 0, 12.0, ze + 2.4, st2); P.use('rock'); P.box(15, 2.4, 4.2, 0, 0, ze + 1.9, '#cfc5ae'); P.use('plaster');
      { const g = new THREE.CylinderGeometry(1, 1, 4.6, 3, 1); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI); g.scale(7.9, 1.3, 1); P.add(g, '#d0c6b0', 0, 13.2 + 0.65, ze + 2.4); }   // фронтон
      P.cyl(1.0, 0.18, 0, 13.9, ze + 4.75, '#f2eee4', 20); { const cg = new THREE.CylinderGeometry(1.0, 1.0, 0.18, 24); cg.rotateX(Math.PI / 2); P.add(cg, '#f2eee4', 0, 14.0, ze + 4.72); const rg = new THREE.TorusGeometry(1.0, 0.1, 6, 24); P.add(rg, '#b89a3a', 0, 14.0, ze + 4.8); }
      P.box(0.08, 0.75, 0.05, 0, 14.25, ze + 4.86, '#1a1a18'); P.add(new THREE.BoxGeometry(0.08, 0.55, 0.05), '#1a1a18', 0.2, 13.85, ze + 4.86, 0, 0, -0.9);
      for (let k = 0; k < 5; k++) P.box(2.2, 3.2, 0.1, -5 + k * 2.5, 3.2, ze + 0.82, k === 2 ? '#4a2e1e' : '#ffd27a');
      P.use('rock'); for (let s = 0; s < 7; s++) P.box(13.6, 2.1 - s * 0.3, 0.76, 0, 0, ze + 4.4 + s * 0.75, s % 2 ? st2 : '#cfc5ae');   // лестница
      for (const sx of [-1, 1]) { P.box(1.6, 2.6, 6, sx * 7.6, 0, ze + 7, st2); P.box(1.8, 0.3, 1.8, sx * 7.6, 2.6, ze + 9, st); P.add(new THREE.SphereGeometry(0.75, 10, 8).scale(0.9, 0.8, 1.6), '#b4ae9e', sx * 7.6, 3.5, ze + 8.9); P.add(new THREE.SphereGeometry(0.45, 10, 8), '#b4ae9e', sx * 7.6, 4.1, ze + 9.6); }   // львы
      P.use('metal'); P.cyl(0.1, 6, 0, H + 2.6, zc - 1, '#c8ccd0', 8); P.box(0.04, 1.6, 2.6, 0, H + 7.0, zc + 0.3, '#f0f0f0'); P.box(0.05, 0.4, 2.6, 0, H + 7.0, zc + 0.3, '#3a6aa8');
      for (const sx of [-1, 1]) { P.box(0.3, 0.5, 0.3, sx * 6.6, 3.6, ze + 1.8, '#ffd27a'); } height = H + 6; break; }
    case 'warship': {   // сторожевой корабль (нос — +x): корпус с развалом и острым носом, красная ватерлиния, палуба, надстройка с мостиком, труба, решётчатая мачта с РЛС, орудийная башня, шлюпки
      const L = w, Wd = d, G = '#6e747c', G2 = '#5e646c'; P.use('metal'); P.box(L, 0.8, Wd * 0.9, 0, -0.6, 0, '#7a2a24'); P.box(L, 3.0, Wd, 0, 0.2, 0, G);
      { const g = new THREE.CylinderGeometry(Wd / 2, Wd / 2 * 0.9, 3.8, 3); g.rotateY(-Math.PI / 2); g.scale(5.5 / (Wd * 0.43), 1, 1); P.add(g, G, L / 2 + 2.3, 1.3, 0); }
      P.box(L + 3, 0.1, Wd - 0.3, 1.5, 3.2, 0, '#5a5e60'); for (const s of [-1, 1]) { P.box(L + 2, 0.05, 0.05, 1, 4.1, s * (Wd / 2 - 0.1), '#b8bcc0'); for (let x = -L / 2; x < L / 2 + 2; x += 1.2) P.box(0.04, 0.9, 0.04, x, 3.2, s * (Wd / 2 - 0.1), '#9a9ea2'); }
      P.box(12, 2.6, Wd - 1.4, -2, 3.2, 0, G2); P.box(7, 2.4, Wd - 2.2, -1, 5.8, 0, G); P.box(4.2, 1.6, Wd - 2.6, 0.5, 8.2, 0, G2); for (let k = 0; k < 6; k++) P.box(0.55, 0.5, 0.05, -1.0 + k * 0.62, 9.0, (Wd - 2.6) / 2 + 0.01, '#ffe8b0');
      P.box(2.4, 3.2, 2.0, -7.2, 5.8, 0, '#5a6068'); P.box(2.5, 0.5, 2.1, -7.2, 9.0, 0, '#2a2a2a');
      P.beam([0.5, 9.8, 0], [0.5, 16.8, 0], 0.22, '#8a8e92'); P.beam([0.5, 14.2, -1.8], [0.5, 14.2, 1.8], 0.1, '#8a8e92'); for (const s2 of [-1, 1]) P.beam([0.5, 15.5, 0], [-3, 9.8, s2 * 1.6], 0.06, '#8a8e92'); P.box(2.4, 0.5, 0.15, 0.5, 16.6, 0, '#c8ccd0');
      P.cyl(1.3, 1.0, L / 2 - 4, 3.3, 0, G2, 16); P.box(1.6, 1.0, 1.4, L / 2 - 4, 3.6, 0, G); P.add(new THREE.CylinderGeometry(0.14, 0.14, 4.2, 8), '#4a4e52', L / 2 - 1.8, 4.2, 0, 0, 0, Math.PI / 2);
      P.cyl(0.9, 0.8, -L / 2 + 4, 3.3, 0, G2, 14); P.add(new THREE.CylinderGeometry(0.1, 0.1, 2.6, 8), '#4a4e52', -L / 2 + 2.6, 3.9, 0, 0, 0, Math.PI / 2);
      for (const s of [-1, 1]) { P.box(3.2, 0.9, 1.2, -5, 6.0, s * (Wd / 2 - 0.5), '#e8e4dc'); } P.use('canvas'); P.box(1.2, 0.05, 0.9, -L / 2 + 1.5, 3.25, 0, '#d0c8b0');
      height = 10; break; }
    case 'mole': {   // каменный мол: бетонное тело из блоков, бровка, фонари, навал бетонных блоков-волнорезов по бокам
      const rr = rng(((o.x * 5 + o.z * 9) | 0) + 3); P.use('concrete'); P.box(w, 3.6, d, 0, 0, 0, '#8e8a82'); for (let x = -w / 2 + 2; x < w / 2; x += 4) P.box(0.08, 3.6, d + 0.02, x, 0, 0, '#6e6a62'); P.box(w, 0.3, d + 0.4, 0, 3.6, 0, '#a09c94');
      P.use('rock'); for (let k = 0; k < w * 0.9; k++) { const s = rr() < 0.5 ? -1 : 1, x = -w / 2 + rr() * w; P.add(new THREE.BoxGeometry(1.4, 1.2, 1.4), rr() < 0.5 ? '#9a968c' : '#7e7a72', x, 0.6 + rr() * 1.2, s * (d / 2 + 0.8 + rr() * 1.4), rr() * 3, rr() * 3, rr() * 3); }
      P.use('metal'); for (let x = -w / 2 + 5; x < w / 2; x += 12) { P.cyl(0.08, 3, x, 3.9, 0, '#3a3c40', 6); P.box(0.3, 0.3, 0.3, x, 6.9, 0, '#ffe8b0'); } height = 4; break; }
    case 'ironfence': {   // кованая ограда: каменный цоколь, столбы с шаром по концам, прутья с пиками, верхний пояс
      P.use('rock'); P.box(w, 0.6, 0.55, 0, 0, 0, '#a49c8a'); for (const s of [-1, 1]) { P.box(0.8, 2.6, 0.8, s * w / 2, 0, 0, '#b4ac98'); P.box(0.95, 0.2, 0.95, s * w / 2, 2.6, 0, '#c4bca8'); P.add(new THREE.SphereGeometry(0.3, 10, 8), '#c4bca8', s * w / 2, 3.05, 0); }
      P.use('metal'); for (let x = -w / 2 + 0.6; x < w / 2 - 0.4; x += 0.22) { P.box(0.04, 1.7, 0.04, x, 0.6, 0, '#1e2022'); P.add(new THREE.ConeGeometry(0.05, 0.16, 4), '#1e2022', x, 2.38, 0); } for (const y of [0.85, 2.1]) P.box(w - 0.8, 0.07, 0.07, 0, y, 0, '#1e2022');
      height = 2.6; break; }
    case 'sentry': {   // полосатая будка часового: стенки в косую полосу, пирамидальная крыша, окошко
      P.use('wood'); P.box(w, 2.5, d, 0, 0, 0, '#e8e4dc'); for (let k = 0; k < 6; k++) for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.18, 0.9, 0.03), k % 2 ? '#1e1e1e' : '#c8641e', -w / 2 + 0.2 + k * (w - 0.4) / 5, 0.5 + (k % 3) * 0.6, s * (d / 2 + 0.01), 0, 0, 0.6);
      P.box(w - 0.4, 1.6, 0.05, 0, 0.6, d / 2 + 0.02, '#2a2420'); P.use('metal'); P.add(new THREE.ConeGeometry(w * 0.85, 1.0, 4), '#3a3e44', 0, 3.0, 0, Math.PI / 4); height = 3.5; break; }
    case 'pakhaus': {   // кирпичный пакгауз: стены с лопатками и карнизом, арочные окна (часть светится), большие арочные ворота, двускатная крыша из листа, трубы, фонари
      const H = 7, rr = rng(((o.x * 9 + o.z * 7) | 0) + 1), br = ['#8a4a34', '#7e4430', '#94523a']; P.use('brick'); P.box(w, H, d, 0, 0, 0, br[0]); for (let x = -w / 2; x <= w / 2 + 0.01; x += 4) for (const s of [-1, 1]) P.box(0.6, H, 0.25, x, 0, s * (d / 2 + 0.1), br[1]);
      P.box(w + 0.6, 0.5, d + 0.6, 0, H - 0.5, 0, br[2]); P.box(w + 0.3, 0.7, d + 0.3, 0, 0, 0, '#6a6460');
      for (const s of [-1, 1]) for (let x = -w / 2 + 2; x < w / 2 - 1; x += 4) { const door = s > 0 && Math.abs(x) < 3; const lit = rr() < 0.35;
        if (door) { P.box(3.4, 4.6, 0.1, x, 0.4, s * (d / 2 + 0.06), '#4a3a2a'); P.add(new THREE.CylinderGeometry(1.7, 1.7, 0.12, 14, 1, false, 0, Math.PI), '#4a3a2a', x, 5.0, s * (d / 2 + 0.06), 0, Math.PI / 2, 0); P.box(0.4, 0.3, 0.3, x + 2.4, 4.8, s * (d / 2 + 0.25), '#ffd27a'); }
        else { P.box(1.4, 2.4, 0.1, x, 2.6, s * (d / 2 + 0.06), lit ? '#ffd27a' : '#1e1e22'); P.add(new THREE.CylinderGeometry(0.7, 0.7, 0.12, 10, 1, false, 0, Math.PI), lit ? '#ffd27a' : '#1e1e22', x, 5.0, s * (d / 2 + 0.06), 0, Math.PI / 2, 0); P.box(1.7, 0.2, 0.25, x, 2.45, s * (d / 2 + 0.1), '#a8a090'); } }
      P.use('metal'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w + 0.8, 0.14, d / 2 + 0.9), '#5a5e62', 0, H + 1.5, s * (d / 4 + 0.1), 0, s * 0.5, 0);
      for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(1, 1, 0.3, 3); g.rotateZ(Math.PI / 2); g.rotateX(-Math.PI / 2); g.scale(1, 2.3, d / 2 / 0.87); P.use('brick'); P.add(g, br[0], s * (w / 2 - 0.15), H + 0.6, 0, 0, 0, 0); }
      P.use('brick'); for (const x of [-w / 3, w / 4]) P.box(1.0, 2.6, 1.0, x, H + 1.4, -d / 6, '#6e3a2a'); height = H + 3; break; }
    case 'oldcar': {   // старый автомобиль 40-х: кузов, крылья, кабина, фары, колёса
      P.use('metal'); const c = o.col || '#1e2024'; P.box(w * 0.9, 0.7, d * 0.8, 0, 0.45, 0, c); P.box(w * 0.45, 0.7, d * 0.72, -w * 0.08, 1.15, 0, c); for (const s of [-1, 1]) P.box(w * 0.42, 0.55, 0.04, -w * 0.08, 1.2, s * d * 0.36 + s * 0.01, '#5a6a78');
      for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { P.add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12), '#111', x * w * 0.3, 0.42, z * d * 0.42, 0, Math.PI / 2, 0); P.add(new THREE.SphereGeometry(0.5, 10, 6, 0, 6.28, 0, 1.6).scale(1.6, 0.9, 0.7), c, x * w * 0.3, 0.55, z * d * 0.38); }
      for (const s of [-1, 1]) P.add(new THREE.SphereGeometry(0.14, 8, 6), '#ffe8b0', w * 0.46, 0.85, s * d * 0.28); P.box(0.1, 0.5, d * 0.45, w * 0.46, 0.55, 0, '#b8bcc0'); height = 1.6; break; }
    case 'jtree': {   // дерево-великан тропического леса: досковидные корни, высокий ствол со мхом, толстые сучья, широкая многоярусная крона, свисающие лианы; hide — охотничий настил
      const s = o.s || 1, H = (15 + R() * 5) * s, tb = 0.85 * s; let pt = [0, 0, 0]; const lean = [(R() - 0.5) * 0.12, (R() - 0.5) * 0.12];
      P.use('bark'); for (let k = 1; k <= 6; k++) { const t = k / 6, nx = [lean[0] * H * t * t, H * 0.78 * t, lean[1] * H * t * t]; jTube(P, pt, nx, tb * (1 - (k - 1) / 6 * 0.45), tb * (1 - t * 0.45), k % 2 ? '#6e604a' : '#625440', 10); pt = nx; }
      for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28 + R() * 0.5, L = (2.0 + R() * 1.4) * s, hb = (2.6 + R() * 1.6) * s, sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(L, 0); sh.quadraticCurveTo(L * 0.18, hb * 0.18, 0, hb); sh.lineTo(0, 0);   // корни-доски
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.26 * s, bevelEnabled: false, curveSegments: 6 }); g.translate(tb * 0.6, -0.25, -0.13 * s); g.rotateY(-a); P.add(g, k % 2 ? '#5e5040' : '#68583f'); }
      P.use('foliage'); for (let k = 0; k < 9; k++) { const a = R() * 6.28, y = 1 + R() * H * 0.6, rr = tb * (1 - y / H * 0.5) + 0.05; P.add(new THREE.BoxGeometry(0.5 + R() * 0.6, 0.6 + R() * 1.2, 0.12), R() < 0.5 ? '#4a6a28' : '#3e5e22', Math.cos(a) * rr, y, Math.sin(a) * rr, -a + Math.PI / 2); }   // мох и эпифиты на стволе
      const top = pt, ends = []; P.use('bark'); for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28 + R() * 0.6, L = (4 + R() * 2.5) * s, e = [top[0] + Math.cos(a) * L, top[1] + (1.8 + R() * 2.2) * s, top[2] + Math.sin(a) * L], st = [top[0], top[1] - (1 + R() * 2) * s, top[2]];
        jTube(P, st, e, tb * 0.5, tb * 0.22, '#5e5040', 7); ends.push(e); }
      ends.push([top[0], top[1] + 3.2 * s, top[2]]); P.use('foliage'); const GC = ['#2c5a1c', '#3a6e22', '#25501a', '#4a8230', '#30621e', '#56902e'];   // крона: много мелких рваных пучков листвы (не «шапки»), светлее сверху
      for (const e of ends) for (let j = 0; j < 11; j++) { const a2 = R() * 6.28, rr2 = Math.sqrt(R()) * 3.0 * s, up = (R() - 0.35) * 1.6 * s, g = new THREE.IcosahedronGeometry((0.9 + R() * 0.8) * s, 0); g.scale(1, 0.62, 1); g.rotateY(R() * 3); P.add(g, up > 0.4 * s ? GC[3 + ((R() * 3) | 0)] : GC[(R() * 3) | 0], e[0] + Math.cos(a2) * rr2, e[1] + up, e[2] + Math.sin(a2) * rr2); }
      for (let k = 0; k < 9; k++) { const e = ends[k % 5], x0 = e[0] + (R() - 0.5) * 3, z0 = e[2] + (R() - 0.5) * 3, y0 = e[1] - 0.6, dy = y0 * (0.35 + R() * 0.65), bow = 0.6 + R() * 0.8; let pv = [x0, y0, z0];   // лианы
        for (let i = 1; i <= 7; i++) { const t = i / 7, c = [x0 + Math.sin(t * 3.1) * bow * 0.4, y0 - dy * t, z0 + Math.sin(t * 3.1) * bow * 0.3]; P.beam(pv, c, 0.07, k % 3 ? '#4e4a2a' : '#5a6a2a'); pv = c; } }
      if (o.hide) { const hx = tb + 2.2, hy = 5.6; P.use('wood');   // охотничий настил: сваи, помост, перила, лестница, крыша из пальмовых листьев
        for (const [a2, b2] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) jTube(P, [hx + a2, 0, b2], [hx + a2 * 0.9, hy + 2.6, b2 * 0.9], 0.13, 0.1, '#8a7448', 6);
        for (let k = 0; k < 9; k++) P.box(3.6, 0.12, 0.38, hx, hy, -1.6 + k * 0.4, k % 2 ? '#7a6440' : '#86704a');
        for (const s2 of [-1, 1]) { P.beam([hx - 1.7, hy + 1.0, s2 * 1.7], [hx + 1.7, hy + 1.0, s2 * 1.7], 0.08, '#8a7448'); P.beam([hx + s2 * 1.7, hy + 1.0, -1.7], [hx + s2 * 1.7, hy + 1.0, 1.7], 0.08, '#8a7448'); }
        for (const s2 of [-0.35, 0.35]) P.beam([hx + 2.8, 0, s2], [hx + 1.6, hy + 0.2, s2], 0.08, '#8a7448'); for (let k = 1; k < 10; k++) { const t = k / 10; P.beam([hx + 2.8 - 1.2 * t, hy * t, -0.35], [hx + 2.8 - 1.2 * t, hy * t, 0.35], 0.05, '#7a6440'); }
        P.use('canvas'); P.add(new THREE.ConeGeometry(3.2, 1.6, 4), '#9a8250', hx, hy + 3.4, 0, Math.PI / 4); P.add(new THREE.CylinderGeometry(3.25, 3.3, 0.4, 4, 1, true), '#8a7244', hx, hy + 2.45, 0, Math.PI / 4); P.box(1.2, 0.9, 0.05, hx + 0.4, hy + 0.5, 1.75, '#b8b29a'); }
      height = H + 3; break; }
    case 'haul': {   /* 2026-12-19 «Снабжение»: карьерный самосвал (кабина к +x): огромные колёса, кузов-ковш с козырьком над кабиной, куча угля; ржаво-жёлтый */
      const L = w, Wd = d, col = rand(['#b08a2a', '#a8822a', '#9c7a2c']), dk = C(col).multiplyScalar(0.7).getStyle(), Rw = Math.min(1.25, Wd * 0.24);
      P.use('metal'); P.box(L * 0.9, 0.5, Wd * 0.5, 0, Rw * 0.9, 0, '#2a2824');
      P.box(L * 0.2, 1.3, Wd * 0.9, L * 0.38, Rw * 1.1, 0, col); P.box(L * 0.16, 1.1, Wd * 0.34, L * 0.36, Rw * 1.1 + 1.3, Wd * 0.26, col); P.box(0.05, 0.6, Wd * 0.3, L * 0.44 + 0.02, Rw * 1.1 + 1.6, Wd * 0.26, '#25303a');
      P.box(0.12, 0.9, Wd * 0.8, L * 0.48, Rw * 1.0, 0, '#222');   // решётка
      const bx = -L * 0.1, bl = L * 0.72, by = Rw * 1.6; P.box(bl, 0.25, Wd, bx, by, 0, dk); for (const s2 of [-1, 1]) P.box(bl, 1.6, 0.18, bx, by, s2 * (Wd / 2 - 0.09), col); P.box(0.2, 1.9, Wd, bx + bl / 2, by, 0, col); P.box(L * 0.2, 0.18, Wd, bx + bl / 2 + L * 0.08, by + 1.9, 0, col);
      for (let k = 0; k < 4; k++) P.box(0.15, 1.5, 0.08, bx - bl / 2 + 0.6 + k * (bl - 1.2) / 3, by + 0.05, Wd / 2 + 0.02, dk);
      if (!o.empty) { P.use('rock'); for (let k = 0; k < 14; k++) P.add(new THREE.DodecahedronGeometry(0.5 + R() * 0.5, 0), rand(['#18181a', '#222226', '#2a2a2e']), bx + (R() - 0.5) * bl * 0.85, by + 1.6 + R() * 0.5, (R() - 0.5) * Wd * 0.75); }
      P.use('rubber'); for (const x of [L * 0.3, -L * 0.28]) for (const s2 of [-1, 1]) { P.add(new THREE.CylinderGeometry(Rw, Rw, 0.8, 18), '#1b1b19', x, Rw, s2 * (Wd / 2 - 0.35), 0, Math.PI / 2, 0); P.use('metal'); P.add(new THREE.CylinderGeometry(Rw * 0.45, Rw * 0.45, 0.84, 10), col, x, Rw, s2 * (Wd / 2 - 0.35), 0, Math.PI / 2, 0); P.use('rubber'); }
      height = by + 2.2; break; }
    case 'excav': {   /* 2026-12-19 «Снабжение»: карьерный экскаватор-мехлопата (стрела к +x): гусеницы, поворотный кузов с кабиной, стрела, рукоять, ковш, тросы */
      const L = w, Wd = d, col = rand(['#b89a3a', '#a88c34']), red = '#8a2a20', dk = C(col).multiplyScalar(0.7).getStyle();
      P.use('metal'); for (const s2 of [-1, 1]) { P.box(L * 0.55, 1.2, Wd * 0.26, -L * 0.15, 0, s2 * Wd * 0.36, '#2a2a26'); for (let k = 0; k < 9; k++) P.box(0.18, 1.25, Wd * 0.27, -L * 0.15 - L * 0.26 + k * L * 0.065, 0, s2 * Wd * 0.36, '#1e1e1c'); }
      P.box(L * 0.2, 0.5, Wd * 0.5, -L * 0.15, 1.2, 0, '#2a2a26');
      const hx = -L * 0.2; P.box(L * 0.5, 3.2, Wd * 0.8, hx, 1.7, 0, col); P.box(L * 0.5, 0.4, Wd * 0.8, hx, 1.7, 0, red); P.box(L * 0.52, 0.25, Wd * 0.84, hx, 4.9, 0, dk);
      P.box(L * 0.14, 1.8, Wd * 0.3, hx + L * 0.2, 4.9, Wd * 0.22, col); P.box(0.05, 0.9, Wd * 0.26, hx + L * 0.27 + 0.02, 5.6, Wd * 0.22, '#25303a');
      for (let k = 0; k < 4; k++) P.box(0.05, 0.6, 0.6, hx - L * 0.1 + k * 0.9, 3, Wd * 0.4 + 0.01, '#25303a');
      P.box(0.8, 3, Wd * 0.3, hx - L * 0.26, 1.7, 0, '#333');   // противовес
      const b0 = [hx + L * 0.18, 4.6, 0], b1 = [L * 0.45, 11, 0]; P.beam(b0, b1, 0.55, col); P.beam([b0[0], b0[1], 0.5], [b1[0], b1[1], 0.5], 0.08, '#222');
      P.add(new THREE.CylinderGeometry(0.9, 0.9, 0.5, 14), dk, b1[0], b1[1], 0, 0, Math.PI / 2, 0);
      const st = [hx + L * 0.3, 5.5, 0], bk = [L * 0.48, 2.6, 0]; P.beam(st, [L * 0.42, 3.6, 0], 0.4, dk); P.beam(b1, bk, 0.05, '#1a1a1a'); P.beam([hx, 5.2, 0], b1, 0.06, '#1a1a1a');
      P.box(2.4, 2.2, 2.6, bk[0], 0.6, 0, dk); for (let k = 0; k < 5; k++) P.box(0.25, 0.5, 0.3, bk[0] + 1.25, 0.4, -1 + k * 0.5, '#2a2a26');
      height = 12; break; }
    case 'conveyor': {   /* 2026-12-19 «Снабжение»: наклонный ленточный транспортёр на клёпаных опорах (вдоль x, подъём к +x), уголь на ленте, будка сверху */
      const L = w, Wd = d, h0 = o.h0 || 1.5, h1 = o.h1 || 7, col = '#7a3a24', N = Math.max(2, Math.round(L / 6));
      P.use('metal'); const pt = t => [-L / 2 + t * L, h0 + (h1 - h0) * t];
      for (const s2 of [-1, 1]) P.beam([pt(0)[0], pt(0)[1], s2 * Wd / 2], [pt(1)[0], pt(1)[1], s2 * Wd / 2], 0.14, col);
      P.beam([pt(0)[0], pt(0)[1] + 0.15, 0], [pt(1)[0], pt(1)[1] + 0.15, 0], Wd * 0.4, '#202020');
      P.use('rock'); for (let k = 0; k < Math.round(L * 1.2); k++) { const t = R(), [x, y] = pt(t); P.add(new THREE.DodecahedronGeometry(0.22 + R() * 0.18, 0), o.load || '#141416', x, y + Wd * 0.4 + 0.1, (R() - 0.5) * Wd * 0.5); }
      P.use('metal'); for (let k = 0; k <= N; k++) { const [x, y] = pt(k / N); for (const s2 of [-1, 1]) P.beam([x, 0, s2 * Wd * 0.7], [x, y, s2 * Wd / 2], 0.12, col); if (y > 2.5) P.beam([x, 0.4, -Wd * 0.7], [x, y - 0.3, Wd * 0.7], 0.06, col); }
      for (const s2 of [-1, 1]) P.beam([pt(0)[0], pt(0)[1] + 1, s2 * Wd / 2 + 0.1], [pt(1)[0], pt(1)[1] + 1, s2 * Wd / 2 + 0.1], 0.04, '#c8a030');   // перила
      if (o.house) { const [x, y] = pt(1); P.use('rust'); P.box(4.5, 3.6, Wd + 2.4, x + 1.5, y - 0.6, 0, '#6a4a34'); P.box(5, 0.3, Wd + 2.8, x + 1.5, y + 3, 0, '#8a3a2a'); for (let k = 0; k < 4; k++) P.beam([x + 1.5 + (k % 2 ? 2 : -2), 0, (k < 2 ? -1 : 1) * (Wd / 2 + 1)], [x + 1.5 + (k % 2 ? 2 : -2), y - 0.6, (k < 2 ? -1 : 1) * (Wd / 2 + 1)], 0.2, col); }
      height = h1 + (o.house ? 3.5 : 1.2); break; }
    case 'tvpile': {   /* 2026-12-19 «Снабжение»: поддоны с коробками и старой электроникой (телевизоры, приёмники, ящики-блоки) */
      const n = Math.max(1, Math.round(w / 1.3)); let top = 0.15;
      P.use('wood'); for (let k = 0; k < n; k++) P.box(1.2, 0.15, d, -w / 2 + 0.65 + k * (w - 1.3) / Math.max(1, n - 1), 0, 0, '#8a6a42');
      for (let k = 0; k < n; k++) { const x = -w / 2 + 0.65 + k * (w - 1.3) / Math.max(1, n - 1); let y = 0.15; const m = 1 + Math.floor(R() * (o.hh ? 3 : 2));
        for (let j = 0; j < m; j++) { const kind = R(), bw = 0.9 + R() * 0.25, bh = 0.55 + R() * 0.3, bd = Math.min(d - 0.1, 0.8 + R() * 0.3);
          if (kind < 0.4) { P.use('canvas'); P.box(bw, bh, bd, x, y, 0, rand(['#b08a5a', '#a48052', '#bc9666'])); }
          else if (kind < 0.7) { P.use('metal'); P.box(bw, bh, bd, x, y, 0, rand(['#5a5a52', '#6a6458', '#4a4c48'])); P.box(bw * 0.7, bh * 0.6, 0.03, x, y + bh * 0.2, bd / 2 + 0.01, rand(['#2a3438', '#3a4a40'])); }
          else { P.use('metal'); P.box(bw, bh, bd, x, y, 0, rand(['#4e5a3a', '#5a5e48', '#3e4a3a'])); for (let q2 = 0; q2 < 3; q2++) P.box(0.08, 0.08, 0.03, x - bw * 0.3 + q2 * bw * 0.3, y + bh * 0.5, bd / 2 + 0.01, '#c8b070'); }
          y += bh; } top = Math.max(top, y); }
      height = top; break; }
    case 'spool': {   /* 2026-12-19 «Снабжение»: кабельная катушка на боку (r — радиус) */
      const r = o.r || w / 2, L = Math.max(0.8, r * 0.9);
      P.use('wood'); for (const e of [-1, 1]) P.add(new THREE.CylinderGeometry(r, r, 0.12, 18), '#9a6a3e', 0, r, e * L / 2, 0, Math.PI / 2, 0);
      P.use('rubber'); P.add(new THREE.CylinderGeometry(r * 0.8, r * 0.8, L - 0.1, 18), rand(['#2a2a28', '#8a4a2a', '#3a4a5a']), 0, r, 0, 0, Math.PI / 2, 0);
      height = r * 2; break; }
    case 'logpile': {   /* 2026-12-19 «Снабжение»: штабель брёвен на лагах (длина — w, ширина — d), торцы светлые, клинья-упоры */
      if (o.planks) {   /* штабель досок/бруса с прокладками */
        const lay = Math.max(2, Math.round((o.hh || 1.4) / 0.32)), nb = Math.max(3, Math.round(d / 0.32)); P.use('wood');
        for (let r = 0; r < lay; r++) { const y = r * 0.32; P.box(w, 0.2, d, 0, y + 0.12, 0, rand(['#c8a46a', '#bf9a60', '#d2ae74'])); for (let k = 0; k < nb; k += 2) P.box(w + 0.02, 0.21, 0.02, 0, y + 0.12, -d / 2 + k * d / nb, '#9a7a4a'); for (const x of [-w / 2 + 0.4, 0, w / 2 - 0.4]) P.box(0.12, 0.12, d + 0.1, x, y, 0, '#6a5034'); }
        height = lay * 0.32 + 0.1; break; }
      const L = w, lr = Math.min(0.34, d / 7), n0 = Math.max(2, Math.round(d / (lr * 2.1))), rows = Math.min(n0, o.hh ? Math.round(o.hh / (lr * 1.75)) : 4);
      P.use('wood'); for (const x of [-L / 2 + 0.6, L / 2 - 0.6]) P.box(0.25, 0.2, d + 0.4, x, 0, 0, '#3a2e22');
      P.use('bark'); let top = 0;
      for (let r = 0; r < rows; r++) { const n = n0 - r; if (n < 1) break; for (let k = 0; k < n; k++) { const z = (k - (n - 1) / 2) * lr * 2.05, y = 0.2 + lr + r * lr * 1.75, x0 = (R() - 0.5) * 0.4, ll = L * (0.92 + R() * 0.08), g = new THREE.CylinderGeometry(lr * (0.88 + R() * 0.2), lr, ll, 9); g.rotateZ(Math.PI / 2);
        P.add(g, rand(['#6a5236', '#5e482e', '#735a3c', '#62503a']), x0, y, z); for (const e of [-1, 1]) P.add(new THREE.CircleGeometry(lr * 0.9, 9), rand(['#c49a62', '#b88e58', '#d0a670']), x0 + e * (ll / 2 + 0.01), y, z, e * Math.PI / 2); top = y + lr; } }
      P.use('wood'); for (const s2 of [-1, 1]) for (const x of [-L / 3, L / 3]) P.box(0.18, top, 0.18, x, 0, s2 * (d / 2 + 0.12), '#4a3a28');
      height = top + 0.2; break; }
    case 'jlog': {   // поваленный ствол: бревно со мхом, вывороченный корневой диск с землёй, обломанные сучья, папоротники на коре
      const L = w, rr = d / 2; P.use('bark'); { const g = new THREE.CylinderGeometry(rr * 0.8, rr, L, 12, 3); g.rotateZ(Math.PI / 2); P.add(g, '#5e5040', 0, rr * 0.9, 0); }
      P.use('foliage'); for (let k = 0; k < 10; k++) P.box(1 + R() * 1.4, 0.12, rr * 1.4, -L / 2 + 1 + R() * (L - 2), rr * 1.75, (R() - 0.5) * rr, R() < 0.5 ? '#4a6a28' : '#3e5a22');
      P.use('rock'); { const g = new THREE.CylinderGeometry(rr * 2.4, rr * 2.4, 0.7, 14); g.rotateZ(Math.PI / 2); P.add(g, '#4a3a2a', -L / 2 - 0.3, rr * 1.6, 0); } P.use('bark'); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28; P.beam([-L / 2 - 0.4, rr * 1.6, 0], [-L / 2 - 0.9, rr * 1.6 + Math.sin(a) * rr * 2.8, Math.cos(a) * rr * 2.8], 0.18, '#5a4a34'); }
      for (let k = 0; k < 5; k++) { const x = -L / 2 + 3 + k * (L - 5) / 4, sd = k % 2 ? 1 : -1; P.beam([x, rr, sd * rr * 0.6], [x + 1.2, rr + 1.4 + R(), sd * (rr + 1.4)], 0.16, '#5a4a34'); }
      P.use('foliage'); for (let k = 0; k < 4; k++) jFrond(P, [-L / 2 + 2 + k * L / 4, rr * 1.8, 0], R() * 6.28, 0.9, 0.7, 0.4, 5, 0.22, '#4a7a2a'); height = rr * 2 + 1; break; }
    case 'jchurch': {   // заброшенная белёная церковь (фасад +z): облупленная штукатурка с потёками, контрфорсы, арочный вход, розетка, провалившаяся крыша — стропила и остатки черепицы, колокольня с колоколом и крестом, лианы
      const H = 7.5, ze = d / 2 - 1.2, zb = -d / 2, D = ze - zb, zc = (zb + ze) / 2, W2 = w - 4, wl = ['#d4d0c0', '#c8c4b2', '#bcb8a4'], st2 = '#a8a492';
      P.use('plaster'); P.box(W2, H, D, 0, 0, zc, wl[0]); P.box(W2 + 0.3, 0.7, D + 0.3, 0, 0, zc, '#8a8676');
      for (let k = 0; k < 14; k++) P.box(0.6 + R() * 1.2, 1 + R() * 3, 0.04, (R() - 0.5) * (W2 - 1.5), 0.5 + R() * 4, ze + 0.02, R() < 0.5 ? '#8a8a72' : '#6e705a');   // потёки, сырость
      for (let k = 0; k < 10; k++) for (const s of [-1, 1]) P.box(0.04, 1 + R() * 3, 0.6 + R() * 1.2, s * (W2 / 2 + 0.02), 0.5 + R() * 4, zb + 1 + R() * (D - 2), R() < 0.5 ? '#8a8a72' : '#7a7a62');
      for (let z = zb + 2; z < ze - 1; z += 4) for (const s of [-1, 1]) { P.box(0.8, H - 1.5, 1.0, s * (W2 / 2 + 0.4), 0, z, wl[1]); P.box(0.12, 2.6, 1.1, s * (W2 / 2 + 0.04), 2.8, z + 2, '#2a2a26'); P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 10, 1, false, 0, Math.PI), '#2a2a26', s * (W2 / 2 + 0.05), 5.4, z + 2, 0, 0, Math.PI / 2); }
      P.box(W2 + 0.6, 0.4, 0.6, 0, H, ze, st2); { const g = new THREE.CylinderGeometry(1, 1, 0.6, 3); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI); g.scale(W2 / 2 / 0.87, 2.4, 1); P.add(g, wl[0], 0, H + 1.2, ze); }   // фронтон
      P.box(2.6, 3.6, 0.14, 0, 0, ze + 0.05, '#1e1a16'); P.add(new THREE.CylinderGeometry(1.3, 1.3, 0.14, 14, 1, false, 0, Math.PI), '#1e1a16', 0, 3.6, ze + 0.05, 0, Math.PI / 2, Math.PI / 2); P.box(3.4, 0.5, 0.4, 0, 4.9, ze + 0.2, st2);
      P.add(new THREE.TorusGeometry(0.75, 0.14, 6, 18), st2, 0, 6.6, ze + 0.12); P.add(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 16), '#2a2e30', 0, 6.6, ze + 0.06, 0, Math.PI / 2, 0, 0);
      P.use('rock'); for (let k = 0; k < 4; k++) P.box(6 - k * 0.6, 0.3, 1.0, 0, 0, ze + 3.2 - k * 0.9, k % 2 ? '#8e8a7c' : '#9a968a');   // ступени
      P.use('wood'); for (let z = zb + 1; z < ze - 0.5; z += 1.6) { if (R() < 0.35) continue; for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.2, 0.2, W2 / 2 / Math.cos(0.6) + 0.4), '#4a3a2a', s * W2 / 4, H + 1.4, z, Math.PI / 2, 0, s * 0.6); }   // голые стропила
      P.beam([0, H + 2.7, zb], [0, H + 2.7, ze], 0.24, '#4a3a2a'); P.use('brick'); for (const s of [-1, 1]) for (let z = zb; z < zb + D * 0.45; z += 1.2) P.add(new THREE.BoxGeometry(W2 / 2 / Math.cos(0.6) * (0.5 + R() * 0.5), 0.12, 1.25), R() < 0.5 ? '#7a4a34' : '#6a4230', s * W2 / 4, H + 1.4, z, 0, 0, -s * 0.6);
      const bx = W2 / 2 - 1.4, bz = ze - 1.6; P.use('plaster'); P.box(3.6, H + 6, 3.6, bx, 0, bz, wl[1]); P.box(4.0, 0.4, 4.0, bx, H + 6, bz, st2);   // колокольня
      for (const [a2, b2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) P.box(a2 ? 0.1 : 1.6, 2.4, b2 ? 0.1 : 1.6, bx + a2 * 1.82, H + 2.8, bz + b2 * 1.82, '#1e1a16');
      P.box(3.2, 2.6, 3.2, bx, H + 6.4, bz, wl[0]); for (const [a2, b2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { P.box(a2 ? 0.1 : 1.4, 1.8, b2 ? 0.1 : 1.4, bx + a2 * 1.62, H + 6.6, bz + b2 * 1.62, '#1a1814'); P.add(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 10, 1, false, 0, Math.PI), '#1a1814', bx + a2 * 1.63, H + 8.4, bz + b2 * 1.63, b2 ? 0 : Math.PI / 2, Math.PI / 2, 0); }
      P.add(new THREE.ConeGeometry(2.4, 2.4, 4), wl[2], bx, H + 10.2, bz, Math.PI / 4); P.use('metal'); P.add(new THREE.CylinderGeometry(0.35, 0.6, 0.8, 12), '#7a6a3a', bx, H + 7.2, bz); P.box(0.1, 1.4, 0.1, bx, H + 11.4, bz, '#3a3a38'); P.box(0.8, 0.1, 0.1, bx, H + 12.4, bz, '#3a3a38');
      P.use('foliage'); for (let k = 0; k < 26; k++) { const side = R(), x = side < 0.5 ? (R() - 0.5) * W2 : (R() < 0.5 ? -1 : 1) * (W2 / 2 + 0.1), z = side < 0.5 ? ze + 0.1 : zb + R() * D, y = R() * H * 0.9;   // лианы и зелень на стенах
        const len = 1.5 + R() * 3, dx = (R() - 0.5) * 0.8; P.beam([x, y + 0.3, z], [x + dx, y - len, z], 0.05, '#4e5a2a'); for (let j = 0; j < 7; j++) { const t = j / 6, lx = x + dx * t + (R() - 0.5) * 0.5, ly = y - len * t, lz = z + (side < 0.5 ? 0.08 : 0); const g = new THREE.IcosahedronGeometry(0.22 + R() * 0.18, 0); g.scale(side < 0.5 ? 1 : 0.4, 0.8, side < 0.5 ? 0.4 : 1); P.add(g, ['#3e6a24', '#4e7a2c', '#355e1e'][j % 3], lx, ly, lz); } }
      height = H + 12; break; }
    case 'stilthut': {   // хижина на сваях: сваи, помост с перилами, стены из плетёного бамбука, высокая крыша из пальмовых листьев (свисающая бахрома, прорехи), лестница
      const Hs = o.big ? 2.2 : 1.6, Hw = 2.6, W2 = w - 1.6, D2 = d - 2.2, wv = ['#9a8a62', '#8a7a54'], th = ['#7a6a48', '#6e5e40', '#857350'];
      P.use('wood'); for (let x = -W2 / 2; x <= W2 / 2 + 0.01; x += W2 / 3) for (const z of [-D2 / 2, D2 / 2 + 1.2]) jTube(P, [x, -0.3, z], [x, Hs + Hw + 0.3, z], 0.14, 0.12, '#5e4e38', 6);
      P.box(W2 + 0.4, 0.2, D2 + 1.6, 0, Hs, 0.6, '#6e5a3e'); for (let x = -W2 / 2; x < W2 / 2; x += 0.5) P.box(0.04, 0.21, D2 + 1.6, x, Hs + 0.01, 0.6, '#4e3e2a');
      for (const s of [-1, 1]) P.beam([s * W2 / 2, Hs + 0.95, D2 / 2], [s * W2 / 2, Hs + 0.95, D2 / 2 + 1.3], 0.07, '#5e4e38'); P.beam([-W2 / 2, Hs + 0.95, D2 / 2 + 1.3], [W2 / 2, Hs + 0.95, D2 / 2 + 1.3], 0.07, '#5e4e38');
      P.use('canvas'); P.box(W2, Hw, D2, 0, Hs + 0.2, 0, wv[0]); for (let y = Hs + 0.4; y < Hs + Hw; y += 0.35) for (const s of [-1, 1]) P.box(W2 + 0.02, 0.06, 0.02, 0, y, s * (D2 / 2 + 0.01), wv[1]);
      P.box(1.1, 1.9, 0.08, -W2 / 4, Hs + 0.2, D2 / 2 + 0.04, '#2a2218'); P.box(1.0, 0.8, 0.08, W2 / 4, Hs + 1.2, D2 / 2 + 0.04, '#1e1a14');
      const RH = 2.6 + (o.big ? 0.6 : 0); for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(W2 + 2.0, 0.35, Math.hypot(D2 / 2 + 1.4, RH) + 0.2); g.rotateX(s * Math.atan2(RH, D2 / 2 + 1.4)); P.add(g, th[(R() * 3) | 0], 0, Hs + Hw + 0.2 + RH / 2, s * (D2 / 4 + 0.6) + 0.3);
        for (let x = -W2 / 2 - 0.9; x < W2 / 2 + 1; x += 0.35) P.box(0.12, 0.5 + R() * 0.5, 0.05, x, Hs + Hw - 0.35, s * (D2 / 2 + 1.5) + 0.3, th[(R() * 3) | 0]); }   // бахрома
      for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(1, 1, 0.25, 3); g.rotateZ(Math.PI / 2); g.rotateX(-Math.PI / 2); g.scale(1, RH / 1.5, (D2 / 2 + 1.0) / 0.87); P.add(g, wv[1], s * (W2 / 2 + 0.02), Hs + Hw + 0.2 + RH * 0.34, 0.3); }
      P.use('wood'); for (const s2 of [-0.4, 0.4]) P.beam([W2 / 2 - 1 + s2, 0, D2 / 2 + 3.4], [W2 / 2 - 1 + s2, Hs, D2 / 2 + 1.3], 0.08, '#5e4e38'); for (let k = 1; k < 5; k++) { const t = k / 5; P.box(0.9, 0.06, 0.2, W2 / 2 - 1, Hs * t, D2 / 2 + 3.4 - 2.1 * t, '#6e5a3e'); }
      height = Hs + Hw + RH + 0.5; break; }
    case 'shack': {   // дощатый домик: стены из досок, ржавая жесть на крыше (заплатки, провисы), окно, дверь, бочки; chalk — отметки мелом
      const Hh = 3.0, wd = ['#8a7a5e', '#7a6a50', '#94846a'], ru = ['#8a5a3a', '#7a4e30', '#9a6a44', '#6e5a4a']; P.use('wood'); P.box(w - 1, 0.5, d - 1, 0, 0, 0, '#5e5040');
      P.box(w - 1.2, Hh, d - 1.2, 0, 0.4, 0, wd[0]); for (let x = -w / 2 + 0.8; x < w / 2 - 0.6; x += 0.28) for (const s of [-1, 1]) P.box(0.04, Hh, 0.04, x, 0.4, s * (d / 2 - 0.58), wd[(R() * 3) | 0] === wd[0] ? '#5e5040' : '#6a5a44');
      P.box(1.0, 2.0, 0.08, -w / 4, 0.4, d / 2 - 0.56, '#2a2218'); P.box(1.2, 0.9, 0.08, w / 5, 1.6, d / 2 - 0.56, '#1e1a14'); P.box(1.4, 0.1, 0.2, w / 5, 2.55, d / 2 - 0.5, '#5e4e38');
      if (o.chalk) for (let k = 0; k < 6; k++) P.add(new THREE.BoxGeometry(0.05, 0.75, 0.02), '#e8e4d8', w / 8 + k * 0.22, 1.2, d / 2 - 0.54, 0, 0, k === 5 ? 1.0 : 0.08);   // отметки мелом
      P.use('metal'); for (const s of [-1, 1]) for (let x = -w / 2; x < w / 2 - 0.2; x += 1.1) { const g = new THREE.BoxGeometry(1.15, 0.06, d / 2 + 0.6); g.rotateX(s * 0.32); P.add(g, ru[(R() * ru.length) | 0], x + 0.55, Hh + 0.4 + 0.75, s * (d / 4 + 0.05)); }
      for (let k = 0; k < 3; k++) P.box(0.9, 0.08, 0.9, (R() - 0.5) * (w - 3), Hh + 1.6, (R() - 0.5) * 2, '#5a3a24');
      for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(1, 1, 0.2, 3); g.rotateZ(Math.PI / 2); g.rotateX(-Math.PI / 2); g.scale(1, 0.95, (d / 2 - 0.5) / 0.87); P.use('wood'); P.add(g, wd[1], s * (w / 2 - 0.6), Hh + 0.4 + 0.35, 0); }
      P.cyl(0.4, 1.0, w / 2 - 0.2, 0, d / 2 + 0.2, '#6a4a2a', 10); height = Hh + 2; break; }
    case 'market': {   // навес-рынок: жерди, провисшая крыша из пальмовых листьев с прорехами, рваный тент, столы-прилавки с пустыми корзинами
      const Hm = 2.8; P.use('wood'); for (let x = -w / 2 + 0.6; x <= w / 2 - 0.5; x += (w - 1.2) / 3) for (const s of [-1, 1]) jTube(P, [x, -0.2, s * (d / 2 - 0.6)], [x + (R() - 0.5) * 0.3, Hm + (s > 0 ? 0 : 0.9), s * (d / 2 - 0.6)], 0.11, 0.09, '#5e4e38', 6);
      P.use('canvas'); for (let x = -w / 2; x < w / 2; x += 1.2) { if (R() < 0.12) continue; const g = new THREE.BoxGeometry(1.25, 0.22, d + 0.4); g.rotateX(Math.atan2(0.9, d - 1.2)); P.add(g, ['#7a6a48', '#6e5e40', '#857350'][(R() * 3) | 0], x + 0.6, Hm + 0.5 + (R() - 0.5) * 0.15, 0); }
      P.box(w * 0.4, 0.05, 1.6, -w / 5, Hm - 0.3, d / 2 - 0.4, '#c8bc96'); for (let k = 0; k < 4; k++) P.box(0.25, 0.6 + R() * 0.6, 0.02, -w / 5 - w * 0.15 + k * w * 0.1, Hm - 1.0, d / 2 + 0.4, '#b8ac86');
      P.use('wood'); for (const [x, z] of [[-w / 4, -0.8], [w / 4, -0.8], [0, 1.4], [-w / 3, 1.8], [w / 3, 1.6]]) { P.box(2.2, 0.1, 1.0, x, 0.9, z, '#6a5638'); for (const [a2, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.08, 0.9, 0.08, x + a2 * 1.0, 0, z + b2 * 0.4, '#5a4630'); P.use('canvas'); P.cyl(0.25, 0.3, x + 0.5, 1.0, z, '#a08a5a', 10); P.use('wood'); }
      height = Hm + 1.5; break; }
    case 'jpyramid': {   // ступенчатая пирамида-храм (фасад +z): 4 яруса из блоков с резными панелями, мох, трещины, центральная лестница с балюстрадами, святилище с маской над тёмным входом
      const NT = 4, TH = 3.3, st = ['#8a8a78', '#7e7e6c', '#949482', '#86826e'], sc = () => st[(R() * st.length) | 0], SW = 8;
      for (let k = 0; k < NT; k++) { const tw = w - k * 7, td = d - k * 6, zc = -k * 1.4, y = k * TH; P.use('rock'); P.box(tw, TH, td, 0, y, zc, sc());
        for (let x = -tw / 2 + 0.9; x < tw / 2 - 0.5; x += 1.8) { if (Math.abs(x) < SW / 2 + 0.6) continue; P.box(1.6, 0.06, 0.1, x, y + TH * 0.5, zc + td / 2 + 0.02, '#5e5e50'); if (((x * 7) | 0) % 3 === 0) { P.box(1.2, 1.5, 0.12, x, y + 0.9, zc + td / 2 + 0.04, '#9a9a88'); P.box(0.5, 0.5, 0.14, x, y + 1.4, zc + td / 2 + 0.07, '#6e6e60'); } }
        for (let z = -td / 2 + 0.9; z < td / 2; z += 1.8) for (const s of [-1, 1]) P.box(0.1, 0.06, 1.6, s * (tw / 2 + 0.02), y + TH * 0.5, zc + z, '#5e5e50');
        P.box(tw + 0.4, 0.35, td + 0.4, 0, y + TH - 0.35, zc, '#9a9a88');
        P.use('foliage'); for (let j = 0; j < 10 + (NT - k) * 3; j++) { const sd = R(), x = (R() - 0.5) * tw, z = zc + (sd < 0.5 ? td / 2 : (R() - 0.5) * td); if (Math.abs(x) < SW / 2 + 0.4 && z > 0) continue; { const g = new THREE.IcosahedronGeometry(0.5 + R() * 0.7, 0); g.scale(1.4, 0.45, 1.2); P.add(g, R() < 0.5 ? '#4a6a28' : '#3e5e22', x, y + TH + 0.1, z); } if (sd < 0.5) P.box(0.6 + R() * 1.0, 0.8 + R() * 1.6, 0.1, x, y + TH - 1.6 - R(), zc + td / 2 + 0.08, R() < 0.5 ? '#4a6a28' : '#566e30'); } }
      const topY = NT * TH, front = d / 2 + 5 - 3, back = d / 2 - (NT - 1) * 4.4 + 0.8, NS = 30;   // лестница: от земли до верхнего яруса
      P.use('rock'); for (let i = 0; i < NS; i++) { const t = i / NS, y = topY * t, z = front + 3 - (front + 3 - back) * t; P.box(SW, y + topY / NS + 0.04, (front + 3 - back) / NS + 0.25, 0, 0, z, i % 2 ? '#9a9a88' : '#8a8a78'); if (R() < 0.12) P.box(SW * (0.2 + R() * 0.3), 0.05, 0.3, (R() - 0.5) * SW * 0.6, y + topY / NS + 0.03, z, '#4e4e44'); }
      for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(1.0, 1.0, Math.hypot(topY, front + 3 - back) + 0.5); g.rotateX(Math.atan2(topY, front + 3 - back)); P.add(g, '#7a7a68', s * (SW / 2 + 0.5), topY / 2 + 0.6, (front + 3 + back) / 2); }
      const zs = -(NT - 1) * 1.4 - 1; P.box(11, 4.6, 6.5, 0, topY, zs, '#8e8e7c'); P.box(11.6, 0.6, 7.1, 0, topY + 4.6, zs, '#9a9a88'); P.box(9, 1.0, 5, 0, topY + 5.2, zs, '#86826e');
      P.box(2.6, 3.0, 0.2, 0, topY, zs + 3.26, '#14120e'); for (const s of [-1, 1]) { P.box(1.6, 3.6, 0.3, s * 2.3, topY, zs + 3.3, '#9a9a88'); for (let k = 0; k < 3; k++) P.box(1.0, 0.8, 0.12, s * 2.3, topY + 0.5 + k * 1.1, zs + 3.48, '#6e6e60'); }
      P.box(4.2, 1.8, 0.4, 0, topY + 3.2, zs + 3.4, '#a2a290'); for (const s of [-1, 1]) { P.box(0.6, 0.35, 0.2, s * 0.9, topY + 4.2, zs + 3.65, '#3a3a32'); P.box(0.4, 0.9, 0.3, s * 2.3, topY + 3.6, zs + 3.6, '#8a8a78'); } P.box(1.6, 0.3, 0.2, 0, topY + 3.5, zs + 3.65, '#3a3a32');   // маска
      for (let k = 0; k < 12; k++) { const kt = (R() * NT) | 0, x = (R() - 0.5) * (w - kt * 7) * 0.9; if (Math.abs(x) > SW / 2 + 1.2) P.box(0.08, 0.6 + R() * 1.6, 0.04, x, kt * TH + 0.3 + R() * 1.2, d / 2 - kt * 4.4 + 0.03, '#4a4a40'); }   // трещины
      height = topY + 6; break; }
    case 'jwall': {   // разрушенная стена храма: кладка из крупных блоков, неровный обломанный верх, резные плиты, мох и зелень
      const hh = o.hh || 3.2, rr = rng((o.k || 1) * 17 + 3), st = ['#86866e', '#7a7a64', '#929280']; P.use('rock');
      for (let x = -w / 2; x < w / 2 - 0.05; x += 1.0) { const top = hh * (0.45 + 0.55 * rr()) ; for (let y = 0; y < top; y += 0.6) P.box(Math.min(1.0, w / 2 - x) - 0.04, 0.56, d * (0.92 + rr() * 0.1), x + Math.min(1.0, w / 2 - x) / 2, y, (rr() - 0.5) * 0.08, st[(rr() * 3) | 0]); if (rr() < 0.25) P.box(0.9, 0.9, 0.12, x + 0.5, top * 0.4, d / 2 + 0.05, '#9a9a88'); }
      for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(0.6 + rr() * 0.5, 0.5, 0.6), st[1], (rr() - 0.5) * w, 0.25, d / 2 + 0.6 + rr() * 0.8, rr(), rr(), rr());
      P.use('foliage'); for (let k = 0; k < w * 1.4; k++) { const x = (rr() - 0.5) * w, y = rr() * hh * 0.8; P.add(new THREE.IcosahedronGeometry(0.25 + rr() * 0.3, 0).scale(1, 0.8, 0.4), rr() < 0.5 ? '#3e6a24' : '#4e7a2c', x, y, (rr() < 0.5 ? -1 : 1) * (d / 2 + 0.05)); }
      height = hh; break; }
    case 'jpillar': case 'stela': {   // столб арки / резная стела (broken — обломок)
      const hh = o.t === 'jpillar' ? 5.6 : o.broken ? 1.2 + R() * 0.8 : 3.0, rw = r * 1.5; P.use('rock'); P.box(rw + 0.3, 0.4, rw + 0.3, 0, 0, 0, '#7a7a68'); P.box(rw, hh, rw, 0, 0.4, 0, '#8e8e7c');
      for (let k = 0; k < Math.floor(hh / 0.8); k++) for (const [a2, b2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) P.box(a2 ? 0.06 : rw * 0.7, 0.55, b2 ? 0.06 : rw * 0.7, a2 * rw / 2, 0.6 + k * 0.8, b2 * rw / 2, k % 2 ? '#6e6e60' : '#9a9a88');
      if (o.broken) for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(rw * 0.7, 0.5, rw * 0.6), '#86866e', (R() - 0.5) * 2.4, 0.25, (R() - 0.5) * 2.4, R(), 0, R()); else P.box(rw + 0.2, 0.3, rw + 0.2, 0, hh + 0.4, 0, '#9a9a88');
      P.use('foliage'); P.box(rw * 0.8, 0.15, rw * 0.8, 0, hh + 0.4, 0, '#4a6a28'); height = hh; break; }
    case 'altar': {   // каменный алтарь: ступенчатое основание, плита с резьбой, чаша
      P.use('rock'); P.box(w, 0.4, d, 0, 0, 0, '#7e7e6c'); P.box(w - 1, 0.4, d - 1, 0, 0.4, 0, '#8a8a78'); P.box(w - 2.2, 1.0, d - 1.8, 0, 0.8, 0, '#949482'); P.box(w - 2.0, 0.2, d - 1.6, 0, 1.8, 0, '#a2a290');
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) P.box(0.7, 0.6, 0.06, -1.2 + k * 1.2, 1.0, s * ((d - 1.8) / 2 + 0.01), '#6e6e60'); P.add(new THREE.CylinderGeometry(0.7, 0.5, 0.35, 12), '#6e6e60', 0, 2.15, 0); P.add(new THREE.TorusGeometry(0.75, 0.08, 4, 16), '#9a9a88', 0, 2.3, 0, 0, Math.PI / 2, 0); height = 2.4; break; }
    case 'idolhead': {   // упавшая голова идола: массивное лицо с головным убором, лежит на боку, мох
      P.use('rock'); const g = new THREE.SphereGeometry(1.6, 12, 10); g.scale(1.3, 1.0, 1.0); P.add(g, '#8a8a78', 0, 1.5, 0, 0, 0, 0.3); P.box(1.2, 3.6, 3.4, -1.8, 0.3, 0, '#7e7e6c', 0); P.add(new THREE.BoxGeometry(0.8, 3.2, 3.8), '#949482', -2.3, 1.9, 0, 0, 0, 0.3);
      for (const s of [-1, 1]) { P.add(new THREE.BoxGeometry(0.4, 0.25, 0.7), '#3a3a32', 1.5, 1.9, s * 0.7, 0, 0, 0.3); P.add(new THREE.BoxGeometry(0.6, 0.8, 0.3), '#7a7a68', 0.4, 1.5, s * 1.6); } P.add(new THREE.BoxGeometry(0.5, 0.8, 0.5), '#86866e', 2.0, 1.3, 0, 0, 0, 0.3); P.add(new THREE.BoxGeometry(0.3, 0.2, 1.1), '#3a3a32', 1.7, 0.75, 0, 0, 0, 0.3);
      P.use('foliage'); for (let k = 0; k < 8; k++) P.add(new THREE.IcosahedronGeometry(0.3 + R() * 0.3, 0).scale(1, 0.4, 1), '#4a6a28', (R() - 0.5) * 3, 2.6 + R() * 0.4, (R() - 0.5) * 2.6); height = 3.2; break; }
    case 'idolfall': {   // поваленная статуя: тело-столб с поясом и руками, голова с убором, лежит вдоль x, обломки
      P.use('rock'); P.box(w * 0.62, d * 0.62, d * 0.8, -w * 0.12, 0, 0, '#86866e'); P.box(w * 0.64, 0.4, d * 0.84, -w * 0.12, d * 0.62, 0, '#949482'); for (const s of [-1, 1]) P.box(w * 0.4, 0.5, 0.5, -w * 0.05, d * 0.5, s * d * 0.32, '#7a7a68');
      P.box(0.5, d * 0.66, d * 0.86, w * 0.05, 0, 0, '#6e6e60'); { const g = new THREE.SphereGeometry(d * 0.42, 10, 8); g.scale(1.1, 0.9, 1); P.add(g, '#8a8a78', w * 0.3, d * 0.42, 0); } P.box(1.0, d * 0.9, d * 1.1, w * 0.44, 0, 0, '#949482');
      for (const s of [-1, 1]) P.box(0.25, 0.2, 0.4, w * 0.34, d * 0.8, s * 0.35, '#3a3a32'); P.add(new THREE.BoxGeometry(1.2, 0.8, 1.0), '#86866e', -w * 0.5, 0.4, 0.6, 0.4, 0.3, 0.2);
      P.use('foliage'); for (let k = 0; k < 10; k++) P.add(new THREE.IcosahedronGeometry(0.3 + R() * 0.3, 0).scale(1, 0.4, 1), R() < 0.5 ? '#4a6a28' : '#3e5e22', (R() - 0.5) * w * 0.8, d * 0.68, (R() - 0.5) * d * 0.6); height = d; break; }
    case 'wtank': {   // деревянная водокачка на сваях: 4 ноги с раскосами, площадка с перилами, бочка-бак из клёпок с обручами, конусная крыша, труба-слив, лестница, мох
      const Hl = 5.2, hw = 1.9, C4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; P.use('wood');
      for (const [a, b] of C4) jTube(P, [a * hw * 1.18, -0.6, b * hw * 1.18], [a * hw * 0.92, Hl, b * hw * 0.92], 0.17, 0.14, '#5a4a36', 6);
      for (const y0 of [0.4, 2.6]) for (let k = 0; k < 4; k++) { const [a, b] = C4[k], [c, e] = C4[(k + 1) % 4], f0 = 1.18 - 0.26 * y0 / Hl, f1 = 1.18 - 0.26 * (y0 + 2.2) / Hl; P.beam([a * hw * f0, y0, b * hw * f0], [c * hw * f1, y0 + 2.2, e * hw * f1], 0.06, '#5e4e38'); P.beam([c * hw * f0, y0, e * hw * f0], [a * hw * f1, y0 + 2.2, b * hw * f1], 0.06, '#5e4e38'); }
      P.box(hw * 2 + 1.0, 0.18, hw * 2 + 1.0, 0, Hl, 0, '#6a5638'); for (let x = -hw - 0.4; x < hw + 0.5; x += 0.4) P.box(0.04, 0.19, hw * 2 + 1.0, x, Hl + 0.005, 0, '#4e3e2a');
      for (const [a, b] of C4) P.box(0.1, 1.0, 0.1, a * (hw + 0.45), Hl + 0.18, b * (hw + 0.45), '#5e4e38'); for (let k = 0; k < 4; k++) { const [a, b] = C4[k], [c, e] = C4[(k + 1) % 4]; if (k === 1) continue; P.beam([a * (hw + 0.45), Hl + 1.1, b * (hw + 0.45)], [c * (hw + 0.45), Hl + 1.1, e * (hw + 0.45)], 0.05, '#5e4e38'); }
      const ty = Hl + 0.18; P.add(new THREE.CylinderGeometry(1.62, 1.72, 2.7, 20, 1), '#6e5a40', 0, ty + 1.35, 0); for (let k = 0; k < 20; k++) { const a = k / 20 * 6.28; P.box(0.05, 2.7, 0.05, Math.cos(a) * 1.69, ty, Math.sin(a) * 1.69, '#4e3e2c'); }
      P.add(new THREE.ConeGeometry(1.9, 0.9, 20), '#54442f', 0, ty + 3.15, 0); P.add(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 8), '#4a3c2c', 0, ty + 3.7, 0);
      P.use('metal'); for (const y of [0.3, 1.35, 2.4]) P.add(new THREE.TorusGeometry(1.72 - y * 0.035, 0.045, 4, 24), '#3a3430', 0, ty + y, 0, Math.PI / 2, 0, 0);
      P.beam([1.6, ty + 0.7, 0], [2.5, ty + 0.7, 0], 0.11, '#4a4038'); P.beam([2.5, ty + 0.7, 0], [2.5, ty + 0.1, 0], 0.11, '#4a4038'); P.beam([2.5, ty + 0.1, 0], [2.5, ty - 1.8, 0], 0.015, '#6a8a9a');
      P.use('wood'); for (const s of [-0.35, 0.35]) P.beam([hw + 1.5, -0.2, s], [hw + 0.5, Hl, s], 0.06, '#5e4e38'); for (let k = 1; k < 13; k++) { const t = k / 13; P.box(0.08, 0.06, 0.8, hw + 1.5 - t, Hl * t - 0.03, 0, '#6a5638'); }
      P.use('foliage'); for (let k = 0; k < 10; k++) { const a = R() * 6.28; P.add(new THREE.IcosahedronGeometry(0.3 + R() * 0.3, 0).scale(1, 1.4, 0.5), R() < 0.5 ? '#4a6a28' : '#5a7230', Math.cos(a) * 1.72, ty + R() * 2.4, Math.sin(a) * 1.72, 0, -a, 0); }
      height = Hl + 4; break; }
    case 'mangrove': {   // мангр: корни-ходули дугами в воду, ствол, раскидистая крона, борода мха
      const s = o.s || 1, tH = 4.6 * s; P.use('bark'); for (let k = 0; k < 11; k++) { const a = k / 11 * 6.28 + R() * 0.4, rr = (2.0 + R() * 1.2) * s, y0 = (1.4 + R() * 0.8) * s, m = [Math.cos(a) * rr * 0.55, y0 + 0.5 * s, Math.sin(a) * rr * 0.55];
        jTube(P, [0, y0, 0], m, 0.15 * s, 0.12 * s, '#5a4a38', 5); jTube(P, m, [Math.cos(a) * rr, -0.7, Math.sin(a) * rr], 0.12 * s, 0.08 * s, '#4e4030', 5); }
      jTube(P, [0, 1.2 * s, 0], [(R() - 0.5) * 0.8, tH, (R() - 0.5) * 0.8], 0.34 * s, 0.24 * s, '#5e4e3c', 7);
      P.use('foliage'); for (let k = 0; k < 16; k++) { const a = R() * 6.28, rr = Math.sqrt(R()) * 3.2 * s, g = new THREE.IcosahedronGeometry((0.9 + R() * 0.7) * s, 0); g.scale(1, 0.6, 1); P.add(g, ['#2e5a1e', '#3a6a24', '#284e1a', '#44722a'][k % 4], Math.cos(a) * rr, tH + (R() - 0.3) * 1.2 * s, Math.sin(a) * rr); }
      for (let k = 0; k < 8; k++) { const a = R() * 6.28, rr = (1.5 + R() * 1.8) * s, L = 0.8 + R() * 1.4; P.box(0.1, L, 0.06, Math.cos(a) * rr, tH - 0.6 - L, Math.sin(a) * rr, '#7a8456'); }
      height = tH + 1.5 * s; break; }
    case 'snag': {   // мёртвое дерево в воде: кривой серый ствол, сучья, борода мха
      const s = o.s || 1, hT = (5 + R() * 3) * s, lx = (R() - 0.5) * 0.16, lz = (R() - 0.5) * 0.16, pts = [[0, -0.7, 0]]; P.use('bark');
      for (let i = 1; i <= 5; i++) { const t = i / 5; pts.push([lx * hT * t + Math.sin(i * 1.7) * 0.25, hT * t, lz * hT * t + Math.cos(i * 1.3) * 0.25]); jTube(P, pts[i - 1], pts[i], 0.36 * s * (1 - 0.6 * (i - 1) / 5), 0.36 * s * (1 - 0.6 * i / 5), '#6e675a', 6); }
      for (let k = 0; k < 6; k++) { const b = pts[2 + ((R() * 4) | 0)], a = R() * 6.28, L = (1.4 + R() * 2) * s, e = [b[0] + Math.cos(a) * L, b[1] + L * (0.15 + R() * 0.45), b[2] + Math.sin(a) * L]; P.use('bark'); jTube(P, b, e, 0.12 * s, 0.04 * s, '#6e675a', 4);
        if (R() < 0.6) { const a2 = a + (R() - 0.5) * 1.6, e2 = [e[0] + Math.cos(a2) * L * 0.5, e[1] + L * 0.25, e[2] + Math.sin(a2) * L * 0.5]; jTube(P, e, e2, 0.04 * s, 0.02 * s, '#6e675a', 3); }
        P.use('foliage'); for (let j = 0; j < 3; j++) { const t = 0.4 + j * 0.25, Lm = 0.5 + R() * 1.0; P.box(0.12, Lm, 0.06, b[0] + (e[0] - b[0]) * t, b[1] + (e[1] - b[1]) * t - Lm, b[2] + (e[2] - b[2]) * t, j % 2 ? '#7e8a5a' : '#6e7a4e'); } }
      height = hT; break; }
    case 'stakewall': {   // частокол из заострённых кольев: неровные по высоте брёвнышки, две обвязки верёвкой, изредка череп на коле
      const rr = rng((o.k || 1) * 29 + 5), N = Math.max(3, Math.round(w / 0.34)); P.use('wood');
      for (let k = 0; k <= N; k++) { const x = -w / 2 + k * w / N, h = 2.2 + rr() * 0.6, z = (k % 2 ? 0.1 : -0.1) + (rr() - 0.5) * 0.06, r0 = 0.13 + rr() * 0.04; jTube(P, [x, -0.2, z], [x + (rr() - 0.5) * 0.08, h, z], r0, r0 * 0.9, rr() < 0.5 ? '#6a5236' : '#5e4830', 6); P.add(new THREE.ConeGeometry(r0 * 0.9, 0.45, 6), '#8a7050', x, h + 0.22, z);
        if (rr() < 0.04) { P.use('plaster'); P.add(new THREE.SphereGeometry(0.2, 8, 6).scale(1, 0.9, 1.2), '#e4dcc4', x, h + 0.55, z + 0.05); P.box(0.22, 0.12, 0.12, x, h + 0.36, z + 0.2, '#d8d0b8'); P.use('wood'); } }
      for (const y of [0.7, 1.6]) for (const s of [-1, 1]) P.beam([-w / 2, y, s * 0.24], [w / 2, y, s * 0.24], 0.05, '#8a7a50');
      height = 2.6; break; }
    case 'btower': {   // вышка из бамбука и брёвен: 4 ноги с раскосами, площадка с бамбуковыми перилами, навес из пальмовых листьев, лестница, факелы
      const Hp = 6.2, hw = 1.8, C4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; P.use('wood');
      for (const [a, b] of C4) jBam(P, [a * (hw + 0.3), -0.4, b * (hw + 0.3)], [a * hw, Hp + 2.6, b * hw], 0.16, '#a08a50');
      for (const y0 of [0.6, 3.2]) for (let k = 0; k < 4; k++) { const [a, b] = C4[k], [c, e] = C4[(k + 1) % 4]; P.beam([a * hw, y0, b * hw], [c * hw, y0 + 2.4, e * hw], 0.07, '#8a7444'); P.beam([c * hw, y0, e * hw], [a * hw, y0 + 2.4, b * hw], 0.07, '#8a7444'); }
      P.box(hw * 2 + 1.0, 0.2, hw * 2 + 1.0, 0, Hp, 0, '#6a5638'); for (let x = -hw - 0.4; x < hw + 0.5; x += 0.35) P.box(0.05, 0.21, hw * 2 + 1.0, x, Hp + 0.005, 0, '#4e3e2a');
      for (let k = 0; k < 4; k++) { const [a, b] = C4[k], [c, e] = C4[(k + 1) % 4]; for (const y of [Hp + 0.5, Hp + 1.0]) P.beam([a * (hw + 0.4), y, b * (hw + 0.4)], [c * (hw + 0.4), y, e * (hw + 0.4)], 0.06, '#b09a5a'); for (let t = 0.2; t < 1; t += 0.2) jBam(P, [a * (hw + 0.4) + (c - a) * (hw + 0.4) * t, Hp + 0.2, b * (hw + 0.4) + (e - b) * (hw + 0.4) * t], [a * (hw + 0.4) + (c - a) * (hw + 0.4) * t, Hp + 1.05, b * (hw + 0.4) + (e - b) * (hw + 0.4) * t], 0.04); }
      P.use('canvas'); const rf = new THREE.ConeGeometry(hw * 2.0, 1.9, 4, 1, true); rf.rotateY(Math.PI / 4); P.add(rf, '#8a7a4a', 0, Hp + 3.4, 0); const rf2 = new THREE.ConeGeometry(hw * 1.98, 1.88, 4); rf2.rotateY(Math.PI / 4); P.add(rf2, '#7a6a40', 0, Hp + 3.38, 0);
      for (let k = 0; k < 4; k++) { const [a, b] = C4[k], [c, e] = C4[(k + 1) % 4]; for (let t = 0; t <= 1; t += 0.08) P.box(0.12, 0.5 + R() * 0.4, 0.05, (a + (c - a) * t) * hw * 1.42, Hp + 1.95, (b + (e - b) * t) * hw * 1.42, ['#7a6a40', '#8a7a4a', '#6a5a36'][(R() * 3) | 0]); }
      P.use('wood'); for (const s of [-0.38, 0.38]) P.beam([s, -0.2, hw + 2.6], [s, Hp, hw + 0.5], 0.06, '#9a844c'); for (let k = 1; k < 15; k++) { const t = k / 15; P.box(0.9, 0.06, 0.08, 0, Hp * t - 0.03, hw + 2.6 - 2.1 * t, '#8a7444'); }
      P.use('metal'); for (const [a, b] of [[1, 1], [-1, 1]]) { P.box(0.06, 0.6, 0.06, a * (hw + 0.4), Hp + 1.0, b * (hw + 0.4), '#3a3028'); P.add(new THREE.ConeGeometry(0.1, 0.25, 6), '#ffb050', a * (hw + 0.4), Hp + 1.75, b * (hw + 0.4)); }
      height = Hp + 4.4; break; }
    case 'bcage': {   // клетка из бамбука: рама, прутья на все стороны и сверху, обвязка лианами; open — дверца распахнута
      const Hc = 2.3, hw2 = w / 2 - 0.1, hd = d / 2 - 0.1; P.use('wood');
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) jBam(P, [a * hw2, -0.1, b * hd], [a * hw2, Hc + 0.15, b * hd], 0.1);
      for (const y of [0.12, Hc]) { for (const s of [-1, 1]) { P.beam([-hw2, y, s * hd], [hw2, y, s * hd], 0.08, '#9a844c'); P.beam([s * hw2, y, -hd], [s * hw2, y, hd], 0.08, '#9a844c'); } }
      for (let x = -hw2 + 0.3; x < hw2 - 0.1; x += 0.3) { jBam(P, [x, 0.1, -hd], [x, Hc, -hd], 0.04); if (!(o.open && x > -0.8 && x < 0.8)) jBam(P, [x, 0.1, hd], [x, Hc, hd], 0.04); P.beam([x, Hc, -hd], [x, Hc, hd], 0.035, '#a8925a'); }
      for (let z = -hd + 0.3; z < hd - 0.1; z += 0.3) for (const s of [-1, 1]) jBam(P, [s * hw2, 0.1, z], [s * hw2, Hc, z], 0.04);
      P.box(w - 0.3, 0.08, d - 0.3, 0, 0.04, 0, '#5a4630'); for (let k = 0; k < 4; k++) P.box(0.6 + R() * 0.6, 0.05, 0.4 + R() * 0.4, (R() - 0.5) * (w - 1.2), 0.1, (R() - 0.5) * (d - 1.2), '#c8b070');   // солома на полу
      if (o.open) { P.use('wood'); const dx0 = -0.8, ang = 1.2; for (let k = 0; k < 6; k++) { const l = 0.3 * k; jBam(P, [dx0 - Math.cos(ang) * l, 0.15, hd + Math.sin(ang) * l], [dx0 - Math.cos(ang) * l, Hc - 0.1, hd + Math.sin(ang) * l], 0.04); } for (const y of [0.3, Hc - 0.3]) P.beam([dx0, y, hd], [dx0 - Math.cos(ang) * 1.6, y, hd + Math.sin(ang) * 1.6], 0.05, '#9a844c'); }
      P.use('foliage'); for (let k = 0; k < 8; k++) { const a = R() * 6.28, x = Math.cos(a) * hw2, z = Math.sin(a) * hd; P.add(new THREE.IcosahedronGeometry(0.2 + R() * 0.2, 0).scale(1, 0.6, 1), '#4a6a28', Math.max(-hw2, Math.min(hw2, x)), Hc + 0.05, Math.max(-hd, Math.min(hd, z))); }
      for (const s of [-1, 1]) P.beam([s * hw2, Hc - 0.2, -hd], [s * hw2 * 0.4, 0.6, hd], 0.025, '#4e5a2a');
      height = Hc + 0.2; break; }
    case 'labblock': {   // бетонный корпус лаборатории (фасад +z): пояса панелей, подтёки, мох и лианы, дверь с фонарём, окна; garage — ворота с полосами; win — светящееся окно лаборатории; крыша: парапет, кондиционеры, трубы; ant — антенны с огнями; dish — тарелка
      const hh = o.hh || 6, rr = rng((o.k || 1) * 41 + 7), cw = ['#8e8e88', '#84847e', '#7a7a74']; P.use('concrete'); P.box(w, hh, d, 0, 0, 0, cw[0]);
      for (const s of [-1, 1]) { P.box(w, 0.7, 0.3, 0, hh, s * (d / 2 - 0.15), cw[1]); P.box(0.3, 0.7, d, s * (w / 2 - 0.15), hh, 0, cw[1]); }
      for (let y = 1.5; y < hh - 0.2; y += 1.5) { for (const s of [-1, 1]) { P.box(w + 0.02, 0.05, 0.02, 0, y, s * (d / 2 + 0.005), '#62625c'); P.box(0.02, 0.05, d + 0.02, s * (w / 2 + 0.005), y, 0, '#62625c'); } }
      for (let k = 0; k < (w + d) * 0.7; k++) { const f = rr(), L = 1 + rr() * (hh * 0.6), col = rr() < 0.5 ? '#5e5e56' : '#6a6c60'; if (f < 0.4) P.box(0.25 + rr() * 0.7, L, 0.03, (rr() - 0.5) * (w - 1), hh - L, d / 2 + 0.02, col); else if (f < 0.6) P.box(0.25 + rr() * 0.7, L, 0.03, (rr() - 0.5) * (w - 1), hh - L, -d / 2 - 0.02, col); else { const s = f < 0.8 ? -1 : 1; P.box(0.03, L, 0.25 + rr() * 0.7, s * (w / 2 + 0.02), hh - L, (rr() - 0.5) * (d - 1), col); } }
      P.use('metal'); P.box(2.2, 2.6, 0.1, -w / 4, 0, d / 2 + 0.04, '#5a5e60'); P.box(0.5, 0.2, 0.3, -w / 4, 2.9, d / 2 + 0.15, '#2a2c30'); P.box(0.4, 0.04, 0.22, -w / 4, 2.88, d / 2 + 0.17, '#f4f8ff');
      P.box(0.18, hh, 0.18, w / 2 - 0.4, 0, d / 2 + 0.12, '#5a5e60');
      if (o.garage) { P.box(5.2, 4.2, 0.12, w / 4, 0, d / 2 + 0.05, '#6a6e70'); for (let y = 0.3; y < 4.2; y += 0.35) P.box(5.2, 0.04, 0.02, w / 4, y, d / 2 + 0.12, '#4e5254'); for (let k = 0; k < 8; k++) P.box(0.65, 0.3, 0.03, w / 4 - 2.3 + k * 0.66, 4.3, d / 2 + 0.1, k % 2 ? '#1a1a1a' : '#d8b020'); }
      if (o.win) { P.box(w * 0.3, 1.6, 0.06, -w * 0.02, 1.3, d / 2 + 0.03, '#b8e0d8'); for (let k = 0; k <= 5; k++) P.box(0.1, 1.7, 0.08, -w * 0.17 + k * w * 0.06, 1.25, d / 2 + 0.05, '#2a2e30'); }
      if (hh >= 6) for (let x = -w / 2 + 1.5; x < w / 2 - 1; x += 2.6) { if (o.garage && Math.abs(x - w / 4) < 3.2) continue; P.box(1.4, 0.9, 0.05, x, hh - 2.3, d / 2 + 0.03, rr() < 0.3 ? '#d8e8d0' : '#1e2428'); }
      for (let k = 0; k < Math.max(2, Math.round(w * d / 70)); k++) { const x = (rr() - 0.5) * (w - 4), z = (rr() - 0.5) * (d - 4); P.box(2.4, 1.1, 1.6, x, hh, z, '#9a9c98'); for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 14), '#2a2c2e', x + s * 0.6, hh + 1.13, z); }
      for (let k = 0; k < 2; k++) { const z = (rr() - 0.5) * (d - 3); P.beam([-w / 2 + 1, hh + 0.5, z], [w / 2 - 1, hh + 0.5, z], 0.22, '#7a7e80'); P.box(0.7, 0.9, 0.7, (rr() - 0.5) * w * 0.6, hh, z, '#6a6e70'); }
      if (o.ant) for (let k = 0; k < 4; k++) { const x = (rr() - 0.5) * (w - 2), z = (rr() - 0.5) * (d - 2), L = 3 + rr() * 4; P.beam([x, hh, z], [x, hh + L, z], 0.06, '#9a9ea0'); for (let j = 1; j < 3; j++) P.box(0.9, 0.04, 0.04, x, hh + L * j / 3, z, '#9a9ea0'); P.add(new THREE.SphereGeometry(0.14, 8, 6), '#ff2a1a', x, hh + L + 0.1, z); }
      if (o.dish) { const g = new THREE.SphereGeometry(1.6, 18, 8, 0, Math.PI * 2, 0, 0.55); g.rotateX(-0.9); P.add(g, '#d8dcdc', -w / 4, hh + 2.0, 0); P.beam([-w / 4, hh, 0], [-w / 4, hh + 1.6, 0.2], 0.1, '#7a7e80'); }
      P.use('foliage'); for (let k = 0; k < (w + d) * 0.5; k++) { const f = rr(), x = (rr() - 0.5) * w, z = f < 0.6 ? d / 2 + 0.05 : (rr() - 0.5) * d, xx = f < 0.6 ? x : (f < 0.8 ? -1 : 1) * (w / 2 + 0.05), y = hh - rr() * 2.5;
        const g = new THREE.IcosahedronGeometry(0.3 + rr() * 0.4, 0); g.scale(1, 1.3, 0.5); P.add(g, rr() < 0.5 ? '#3e5e22' : '#4a6a28', xx, y, z); if (k % 3 === 0) P.beam([xx, y, z], [xx + (rr() - 0.5) * 0.4, y - 1.5 - rr() * 2.5, z], 0.05, '#3e4e22'); }
      height = hh + 1; break; }
    case 'heli': {   // транспортный вертолёт (нос +x): фюзеляж, кабина, хвостовая балка с килем и рулевым винтом, двигатели, 5 лопастей, полозья, дверь, навигационные огни
      const ol = ['#4e5434', '#454b2e', '#585e3c']; P.use('metal');
      { const g = new THREE.CylinderGeometry(1.35, 1.3, 5.4, 16); g.rotateZ(Math.PI / 2); P.add(g, ol[0], 1.2, 1.75, 0); const nz = new THREE.SphereGeometry(1.35, 16, 10); nz.scale(1.4, 1, 0.98); P.add(nz, ol[0], 3.9, 1.75, 0); const tl = new THREE.SphereGeometry(1.3, 14, 8); tl.scale(1.2, 1, 1); P.add(tl, ol[1], -1.5, 1.8, 0); }
      P.add(new THREE.BoxGeometry(1.4, 0.8, 2.3), '#24303a', 4.6, 2.35, 0, 0, 0, -0.55); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(1.0, 0.7, 0.05), '#24303a', 4.4, 2.1, s * 1.2, 0, s * 0.25, -0.3);
      jTube(P, [-1.8, 2.1, 0], [-8.6, 2.7, 0], 0.62, 0.24, ol[1], 10); P.add(new THREE.BoxGeometry(1.3, 2.1, 0.16), ol[1], -8.4, 3.4, 0, 0, 0, 0.35); P.box(0.9, 0.08, 2.6, -7.6, 2.5, 0, ol[1]);
      for (let k = 0; k < 4; k++) P.add(new THREE.BoxGeometry(0.12, 1.1, 0.03), '#2a2c28', -8.5, 3.6, 0.22, 0, 0, k * Math.PI / 4);
      P.box(3.6, 0.85, 1.9, 0.5, 2.95, 0, ol[2]); for (const s of [-1, 1]) { const ex = new THREE.CylinderGeometry(0.3, 0.32, 0.7, 10); ex.rotateZ(Math.PI / 2); P.add(ex, '#2e302a', -1.5, 3.3, s * 0.65); }
      P.add(new THREE.CylinderGeometry(0.16, 0.16, 0.8, 8), '#2a2a28', 1.0, 4.2, 0); P.add(new THREE.CylinderGeometry(0.4, 0.4, 0.25, 10), '#2a2a28', 1.0, 4.55, 0);
      for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28 + 0.3; P.add(new THREE.BoxGeometry(7.6, 0.06, 0.48), '#2a2c28', 1.0 + Math.cos(a) * 3.9, 4.62 - 0.12, -Math.sin(a) * 3.9, 0, a, -0.02); }
      P.box(1.8, 1.5, 0.04, 0.6, 1.0, 1.31, '#1a1c1a'); for (let k = 0; k < 4; k++) P.box(0.5, 0.45, 0.04, -0.8 + k * 0.9 - (k > 1 ? 0 : 1.2), 2.1, -1.31, '#24303a');
      for (const s of [-1, 1]) { P.beam([-1.6, 0.14, s * 1.15], [3.4, 0.14, s * 1.15], 0.07, '#2e302a'); for (const x of [-0.6, 2.4]) P.beam([x, 0.14, s * 1.15], [x, 0.9, s * 0.8], 0.06, '#2e302a'); }
      P.add(new THREE.SphereGeometry(0.1, 8, 6), '#ff2a1a', 1.0, 2.3, -1.4); P.add(new THREE.SphereGeometry(0.1, 8, 6), '#2aff4a', 1.0, 2.3, 1.4); P.add(new THREE.SphereGeometry(0.1, 8, 6), '#ff2a1a', -8.6, 4.5, 0);
      height = 5; break; }
    case 'mcage': {   // металлический вольер для подопытных: бетонный пол, рама, прутья, решётчатая крыша, табличка, лампа; broken — прутья выгнуты наружу, дверь сорвана
      const Hc = 3.0, hw = w / 2 - 0.1, hd = d / 2 - 0.1; P.use('concrete'); P.box(w, 0.2, d, 0, 0, 0, '#6e6e68'); P.use('metal');
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.14, Hc, 0.14, a * hw, 0.2, b * hd, '#4a4e52');
      for (const y of [0.25, 1.4, Hc + 0.15]) for (const s of [-1, 1]) { P.box(w - 0.2, 0.08, 0.08, 0, y, s * hd, '#4a4e52'); P.box(0.08, 0.08, d - 0.2, s * hw, y, 0, '#4a4e52'); }
      for (let x = -hw + 0.25; x < hw - 0.1; x += 0.25) { P.box(0.04, Hc, 0.04, x, 0.2, -hd, '#5a5e62'); P.box(0.04, 0.04, d - 0.2, x, Hc + 0.18, 0, '#5a5e62');
        if (o.broken && Math.abs(x) < 1.0) { const bx = x + (R() - 0.5) * 0.5, by = 0.9 + R() * 0.9, bz = hd + 0.5 + R() * 0.6; P.beam([x, 0.25, hd], [bx, by, bz], 0.03, '#5a5e62'); P.beam([bx, by, bz], [x, Hc + 0.2, hd], 0.03, '#5a5e62'); } else P.box(0.04, Hc, 0.04, x, 0.2, hd, '#5a5e62'); }
      for (let z = -hd + 0.25; z < hd - 0.1; z += 0.25) for (const s of [-1, 1]) P.box(0.04, Hc, 0.04, s * hw, 0.2, z, '#5a5e62');
      if (o.broken) { P.add(new THREE.BoxGeometry(1.8, 0.06, 2.8), '#4a4e52', 0.4, 0.26, hd + 2.0, 0.08, 0.5, 0); for (let k = 0; k < 6; k++) P.box(0.04, 0.04, 2.6, -0.3 + k * 0.3, 0.3, hd + 2.0, '#5a5e62'); }
      P.box(0.7, 0.35, 0.02, hw - 0.7, 2.3, hd + 0.04, '#d8c020'); P.box(0.45, 0.12, 0.3, 0, Hc + 0.28, hd, '#2a2c30'); P.box(0.36, 0.03, 0.22, 0, Hc + 0.26, hd + 0.02, '#f4f8ff');
      P.use('canvas'); for (let k = 0; k < 3; k++) P.box(0.8 + R() * 0.8, 0.05, 0.5 + R() * 0.5, (R() - 0.5) * (w - 2), 0.22, (R() - 0.5) * (d - 2), '#a89a60');
      height = Hc + 0.5; break; }
    case 'fmast': {   // прожекторная мачта: решётчатая трёхгранная ферма, площадка, 4 прожектора (лицом +z)
      const Hm = 11, L3 = [0, 2.09, 4.19].map(a => [Math.cos(a), Math.sin(a)]); P.use('metal');
      const at = (k, y) => { const r = 0.95 - 0.55 * y / Hm; return [L3[k][0] * r, y, L3[k][1] * r]; };
      for (let k = 0; k < 3; k++) P.beam(at(k, 0), at(k, Hm), 0.07, '#6a6e72'); for (let y = 0; y < Hm - 0.5; y += 1.2) for (let k = 0; k < 3; k++) P.beam(at(k, y), at((k + 1) % 3, y + 1.2), 0.03, '#6a6e72');
      P.use('concrete'); P.box(2.4, 0.4, 2.4, 0, 0, 0, '#7a7a74'); P.use('metal'); P.box(2.6, 0.12, 1.6, 0, Hm, 0, '#4a4e52'); P.beam([-1.3, Hm + 0.5, 0.8], [1.3, Hm + 0.5, 0.8], 0.04, '#4a4e52');
      for (let k = 0; k < 4; k++) { const x = -0.95 + (k % 2) * 1.9 - 0.0, y = Hm + 0.3 + (k > 1 ? 0.8 : 0); P.box(0.8, 0.65, 0.4, x, y, 0.75, '#3a3c40'); P.box(0.66, 0.52, 0.03, x, y + 0.06, 0.96, '#f4f8ff'); }
      height = Hm + 1.8; break; }
    case 'bigen': {   // большой дизель-генератор в кожухе: рама, жалюзи, двери, щиток, выхлоп, кабели, полосы
      P.use('metal'); P.box(w + 0.2, 0.25, d + 0.1, 0, 0, 0, '#2a2a28'); P.box(w, 1.8, d, 0, 0.25, 0, '#d8a818'); P.box(w + 0.05, 0.08, d + 0.05, 0, 2.05, 0, '#b88a10');
      for (const s of [-1, 1]) { for (let k = 0; k < 6; k++) P.box(0.04, 0.9, d * 0.5, s * (w / 2 + 0.01), 0.6, -d * 0.2 + 0 * k, '#9a7a10'); for (let x = -w / 2 + 0.6; x < w / 2 - 0.4; x += 1.2) P.box(0.03, 1.6, 0.03, x, 0.35, s * (d / 2 + 0.01), '#9a7a10'); }
      P.box(0.8, 0.6, 0.04, -w / 4, 1.0, d / 2 + 0.03, '#2a2c30'); P.box(0.2, 0.1, 0.02, -w / 4 - 0.2, 1.4, d / 2 + 0.06, '#40d040');
      jTube(P, [w / 2 - 0.7, 2.1, 0], [w / 2 - 0.7, 3.0, 0], 0.13, 0.12, '#3a3a36', 8); P.beam([w / 2 - 0.7, 3.0, 0], [w / 2 - 0.3, 3.2, 0], 0.12, '#3a3a36');
      for (let k = 0; k < 7; k++) P.box(0.5, 0.18, 0.02, -w / 2 + 0.4 + k * 0.62, 0.3, d / 2 + 0.02, k % 2 ? '#1a1a1a' : '#e8d020');
      P.use('rubber'); P.beam([-w / 2, 0.6, 0.3], [-w / 2 - 1.6, 0.03, 0.9], 0.05, '#1a1a1a'); P.beam([-w / 2 - 1.6, 0.03, 0.9], [-w / 2 - 3.5, 0.03, 0.4], 0.05, '#1a1a1a');
      height = 3.2; break; }
    case 'snest': {   // снайперская позиция: кольцо из камней (проход сзади), мешки поверх, белая накидка на жердях, винтовка, снег
      const r = Math.min(w, d) / 2 - 0.3; P.use('rock');
      for (let k = 0; k < 14; k++) { const a = k / 14 * 6.28; if (Math.abs(a - 4.71) < 0.5) continue; P.rock(R, 0.6 + R() * 0.3, 0.55 + R() * 0.25, 0.5 + R() * 0.2, Math.cos(a) * r, 0.3, Math.sin(a) * r, ['#7e7c76', '#6e6c66', '#8a8882'][k % 3], false, 1); }
      P.use('canvas'); for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28 + 0.25; if (Math.abs(a - 4.71) < 0.7) continue; P.add(new THREE.BoxGeometry(0.72, 0.28, 0.42), ['#b8ae94', '#a89e86', '#c2b8a0'][k % 3], Math.cos(a) * r, 0.78, Math.sin(a) * r, 0, -a + Math.PI / 2, 0); }
      P.use('wood'); for (const x of [-r * 0.8, r * 0.8]) P.box(0.07, 1.7, 0.07, x, 0, -r * 0.6, '#4a3a28'); P.use('canvas'); const tp = new THREE.BoxGeometry(r * 2.2, 0.04, r * 1.3); tp.rotateX(-0.35); P.add(tp, '#e4e6e2', 0, 1.55, -r * 0.15);
      for (const s of [-1, 1]) { const fl = new THREE.BoxGeometry(0.04, 0.9, r * 1.2); fl.rotateX(-0.3); P.add(fl, '#dadcd8', s * r * 1.1, 1.15, -r * 0.15); }
      P.use('metal'); P.beam([0, 0.95, -0.2], [0, 1.0, r + 0.55], 0.035, '#2a2a28'); P.box(0.12, 0.14, 0.6, 0, 0.88, -0.45, '#4a3a28'); P.add(new THREE.CylinderGeometry(0.05, 0.05, 0.35, 6), '#1a1a1a', 0, 1.12, 0.1, Math.PI / 2);
      P.use('plaster'); for (let k = 0; k < 8; k++) { const a = R() * 6.28; if (Math.abs(a - 4.71) < 0.6) continue; P.add(new THREE.SphereGeometry(0.35 + R() * 0.2, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.3, 0.35, 1), '#eef3f7', Math.cos(a) * r, 0.92, Math.sin(a) * r); }
      height = 1.8; break; }
    case 'sbunker': {   // каменный блиндаж: стены из тёсаных блоков вперевязку, крыша из брёвен под толстым снегом, проём со светом, мешки у входа
      const Hb = 2.3, hw = w / 2, hd = d / 2, sc = ['#8a8780', '#7a7770', '#96938a', '#827f78']; P.use('rock');
      for (let y = 0, row = 0; y < Hb - 0.1; y += 0.46, row++) for (const s of [-1, 1]) {
        for (let x = -hw + (row % 2) * 0.4; x < hw - 0.05; x += 0.8) { const x0 = Math.max(-hw, x), x1 = Math.min(hw, x + 0.78); if (s > 0 && Math.abs((x0 + x1) / 2) < 0.9 && y < 1.4) continue; P.box(x1 - x0, 0.44, 0.6, (x0 + x1) / 2, y, s * (hd - 0.3), sc[(row * 3 + ((x * 2) | 0) + 8) & 3]); }
        for (let z = -hd + 0.6 + (row % 2) * 0.4; z < hd - 0.65; z += 0.8) { const z0 = Math.max(-hd + 0.6, z), z1 = Math.min(hd - 0.6, z + 0.78); P.box(0.6, 0.44, z1 - z0, s * (hw - 0.3), y, (z0 + z1) / 2, sc[(row * 5 + ((z * 2) | 0) + 8) & 3]); } }
      P.box(1.8, 1.84, 0.05, 0, 0, hd - 0.62, '#1a1612'); P.box(1.2, 1.2, 0.04, 0.1, 0.2, hd - 0.58, '#e89a48');   // тёмный проём, тёплый свет печки внутри
      P.use('wood'); for (let z = -hd - 0.25; z < hd + 0.3; z += 0.34) { const g = new THREE.CylinderGeometry(0.17, 0.17, w + 0.7, 7); g.rotateZ(Math.PI / 2); P.add(g, ['#5e4c36', '#54442f', '#665238'][((z * 3) | 0) & 1 ? 1 : 0], 0, Hb + 0.15, z); }
      P.use('plaster'); P.box(w + 0.5, 0.3, d + 0.5, 0, Hb + 0.3, 0, '#eef3f7'); P.add(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(w / 2.2, 0.45, d / 2.2), '#f2f6f9', 0, Hb + 0.58, 0);
      for (let k = 0; k < 6; k++) P.add(new THREE.ConeGeometry(0.05, 0.3 + R() * 0.35, 4), '#d8ecf6', (R() - 0.5) * w, Hb - 0.1, hd + 0.2, Math.PI);
      P.use('canvas'); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) for (let row = 0; row < 2; row++) P.box(0.7, 0.28, 0.42, s * (1.4 + k * 0.72 + row * 0.3), row * 0.28, hd + 0.5, ['#b8ae94', '#a89e86'][(k + row) % 2]);
      height = Hb + 0.7; break; }
    case 'ctower': {   // опора канатной дороги: бетонный фундамент, решётчатая сужающаяся башня, траверса поперёк троса с балансирами роликов, лестница, снег
      const Hh = o.hh || 12, b0 = 1.5, b1 = 0.55, L4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]], cl = '#5a5e62'; P.use('concrete'); P.box(4, 1.0, 4, 0, -0.3, 0, '#8a8a86'); P.use('metal');
      for (const [a, b] of L4) P.beam([a * b0, 0.7, b * b0], [a * b1, Hh, b * b1], 0.1, cl);
      for (let k = 0; k < 7; k++) { const y0 = 0.7 + k * (Hh - 0.7) / 7, y1 = 0.7 + (k + 1) * (Hh - 0.7) / 7, f0 = b0 + (b1 - b0) * k / 7, f1 = b0 + (b1 - b0) * (k + 1) / 7;
        for (let i = 0; i < 4; i++) { const [a, b] = L4[i], [c, e] = L4[(i + 1) % 4]; P.beam([a * f0, y0, b * f0], [c * f1, y1, e * f1], 0.035, cl); P.beam([c * f0, y0, e * f0], [a * f1, y1, b * f1], 0.035, cl); P.beam([a * f1, y1, b * f1], [c * f1, y1, e * f1], 0.045, cl); } }
      P.box(0.5, 0.4, 3.6, 0, Hh, 0, '#4a4e52'); for (const s of [-1.4, 1.4]) { P.box(2.4, 0.22, 0.22, 0, Hh + 0.3, s, '#3a3e42'); for (const x of [-0.9, -0.3, 0.3, 0.9]) P.add(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 10).rotateX(Math.PI / 2), '#2a2a2c', x, Hh + 0.55, s); }
      for (let y = 1; y < Hh - 0.4; y += 0.45) { const f = b0 + (b1 - b0) * (y - 0.7) / (Hh - 0.7); P.box(0.05, 0.04, 0.5, f + 0.12, y, 0, '#3a3e42'); }
      P.use('plaster'); P.box(4.1, 0.14, 4.1, 0, 0.7, 0, '#eef3f7'); P.box(0.6, 0.1, 3.4, 0, Hh + 0.2, 0, '#eef3f7');
      height = Hh + 1; break; }
    case 'cstation': {   // нижняя станция канатки: бетонный цоколь и машинный зал с окнами, стальной каркас под двускатной крышей в снегу, красное колесо-шкив на фасаде, горизонтальный шкив у выхода троса, вагончик внутри
      const hw = w / 2, hd = d / 2, Hc = 7.2; P.use('concrete'); P.box(w, 1.4, d, 0, 0, 0, '#8e8c86'); P.box(w * 0.42, 3.6, d - 1, -hw * 0.56, 1.4, 0, '#9a968e');
      for (let x = -hw + 1.3; x < -hw * 0.2; x += 1.7) { P.box(1.1, 1.1, 0.06, x, 2.6, hd - 0.47, '#ffc86a'); P.box(1.1, 1.1, 0.06, x, 2.6, -hd + 0.47, '#d0a050'); }
      P.box(1.4, 2.3, 0.06, -hw * 0.18, 1.4, hd - 0.47, '#7a2a22'); P.box(0.3, 0.2, 0.2, -hw * 0.18, 3.9, hd - 0.3, '#ffe0a0');
      P.use('metal'); for (const x of [-hw * 0.12, hw * 0.35, hw - 0.4]) for (const s of [-1, 1]) P.box(0.35, Hc - 1.4, 0.35, x, 1.4, s * (hd - 0.4), '#5a5e62');
      for (const s of [-1, 1]) P.box(w, 0.4, 0.4, 0, Hc - 0.2, s * (hd - 0.4), '#4a4e52');
      const rg = new THREE.BoxGeometry(w + 1.2, 0.2, hd + 1.4); for (const s of [-1, 1]) { const g = rg.clone(); g.rotateX(s * 0.34); P.add(g, '#5e6266', 0, Hc + 1.0, s * (hd / 2 + 0.25)); }
      P.use('plaster'); for (const s of [-1, 1]) { const g = rg.clone(); g.rotateX(s * 0.34); P.add(g, '#eef3f7', 0, Hc + 1.17, s * (hd / 2 + 0.25)); }
      for (let x = -hw; x < hw; x += 0.45) if (R() < 0.6) for (const s of [-1, 1]) P.add(new THREE.ConeGeometry(0.06, 0.3 + R() * 0.7, 4), '#d8ecf6', x, Hc + 0.25, s * (hd + 0.75), Math.PI);
      P.use('metal'); const wx = hw * 0.14, wy = 4.7, wr = 2.5; P.add(new THREE.TorusGeometry(wr, 0.17, 6, 30), '#a8282a', wx, wy, hd - 0.15); P.add(new THREE.TorusGeometry(wr * 0.55, 0.08, 5, 20), '#8a2224', wx, wy, hd - 0.15);
      for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28; P.beam([wx, wy, hd - 0.15], [wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, hd - 0.15], 0.06, '#8a2224'); } P.add(new THREE.CylinderGeometry(0.45, 0.45, 0.7, 12).rotateX(Math.PI / 2), '#3a3a3a', wx, wy, hd - 0.15);
      P.box(w * 0.5, 0.15, 1.8, hw * 0.25, 3.2, hd - 1.0, '#4a4e52'); P.beam([-hw * 0.0, 4.2, hd - 0.15], [hw * 0.5, 4.2, hd - 0.15], 0.04, '#3a3e42');
      P.add(new THREE.TorusGeometry(1.4, 0.13, 6, 24).rotateX(Math.PI / 2), '#5a5e62', hw - 1.6, 6.5, 0); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28; P.beam([hw - 1.6, 6.5, 0], [hw - 1.6 + Math.cos(a) * 1.4, 6.5, Math.sin(a) * 1.4], 0.05, '#4a4e52'); } P.box(0.5, 5.1, 0.5, hw - 1.6, 1.4, 0, '#4a4e52');
      P.box(2.3, 1.9, 1.8, hw * 0.45, 2.2, 0, '#b8262a'); P.box(2.34, 0.6, 1.84, hw * 0.45, 2.9, 0, '#24303a');
      P.use('metal'); P.box(0.12, 3.6, 0.12, -hw * 0.75, Hc + 0.6, -hd * 0.3, '#4a4e52'); P.box(0.9, 0.9, 0.9, -hw * 0.75, Hc + 0.3, -hd * 0.3, '#8a8e92');
      height = Hc + 1.6; break; }
    case 'swall': {   // каменная стена заставы: серые блоки в перевязку на обеих гранях, боевой ход, зубцы, бойницы, снег поверху, сосульки
      const Hw = 7, hd = d / 2, BC = ['#8c8982', '#7f7c75', '#98958d', '#73706a', '#86837c']; P.use('rock'); P.box(w, Hw, d, 0, 0, 0, '#6e6b65'); P.box(w, 0.9, d + 0.8, 0, 0, 0, '#64615b');
      for (const s of [-1, 1]) { let r = 0; for (let y = 0.95; y < Hw - 0.3; y += 0.68, r++) for (let x = -w / 2 + (r % 2 ? 0.7 : 0); x < w / 2; x += 1.4) { const L = Math.min(1.32, w / 2 - x); if (L > 0.3) P.box(L, 0.6, 0.12, x + L / 2, y, s * (hd + 0.04), BC[Math.abs(r * 3 + ((x * 5) | 0)) % 5]); }
        const nM = Math.max(2, Math.round(w / 1.7)); for (let k = 0; k < nM; k++) P.box(w / nM * 0.56, 1.1, 0.7, -w / 2 + (k + 0.5) * w / nM, Hw, s * (hd - 0.35), BC[k % 5]);
        for (let k = 0; k < Math.floor(w / 3); k++) P.box(0.28, 0.9, 0.06, -w / 2 + 1.5 + k * 3, 4.4, s * (hd + 0.11), '#24221e'); }
      P.box(w, 0.12, d - 1.4, 0, Hw - 0.06, 0, '#7a776f'); P.use('plaster'); P.box(w, 0.1, d - 1.4, 0, Hw + 0.02, 0, '#eef3f7');
      const nM = Math.max(2, Math.round(w / 1.7)); for (const s of [-1, 1]) for (let k = 0; k < nM; k++) P.box(w / nM * 0.58, 0.14, 0.74, -w / 2 + (k + 0.5) * w / nM, Hw + 1.1, s * (hd - 0.35), '#eef3f7');
      for (let x = -w / 2 + 0.2; x < w / 2; x += 0.35) if (R() < 0.55) P.add(new THREE.ConeGeometry(0.05, 0.25 + R() * 0.8, 4), '#d6ecf6', x, Hw - 0.25 - R() * 0.3, hd + 0.12, Math.PI);
      P.box(w, 0.5, 1.4, 0, 0, hd + 0.9, '#e8eef2'); height = Hw + 1.2; break; }
    case 'stower': {   // круглая каменная башня: кольца блоков, бойницы, нависающий зубчатый парапет со снегом и сосульками, орудие на площадке
      const R0 = Math.min(w, d) / 2, Ht = 11, BC = ['#8c8982', '#7f7c75', '#98958d', '#73706a', '#86837c']; P.use('rock'); P.cyl(R0 + 0.6, 1.2, 0, 0, 0, '#64615b', 22); P.cyl(R0 - 0.1, Ht, 0, 0, 0, '#6e6b65', 22);
      for (let r = 0; r * 0.7 + 1.2 < Ht; r++) { const y = 1.2 + r * 0.7, Nb = 22; for (let k = 0; k < Nb; k++) { const t = (k + (r % 2) * 0.5) / Nb * 6.2832; P.box(2 * Math.PI * R0 / Nb * 0.94, 0.62, 0.14, Math.cos(t) * R0, y, Math.sin(t) * R0, BC[(r + k * 2) % 5], -t - Math.PI / 2); } }
      for (const [t, y] of [[1.2, 4.5], [2.3, 7.5], [0.2, 7.5], [3.4, 4.5], [5.0, 6]]) P.box(0.3, 1.1, 0.12, Math.cos(t) * (R0 + 0.08), y, Math.sin(t) * (R0 + 0.08), '#24221e', -t - Math.PI / 2);
      P.cyl(R0 + 0.55, 0.6, 0, Ht - 0.2, 0, '#7a776f', 24); for (let k = 0; k < 14; k++) { const t = k / 14 * 6.2832; P.box(1.15, 1.2, 0.7, Math.cos(t) * (R0 + 0.2), Ht + 0.4, Math.sin(t) * (R0 + 0.2), BC[k % 5], -t - Math.PI / 2); }
      P.use('metal'); P.cyl(0.9, 0.5, 0, Ht + 0.4, 0, '#4a4e48', 12); P.box(1.4, 0.7, 1.0, 0, Ht + 0.9, 0, '#5a6050'); P.beam([0.4, Ht + 1.3, 0], [2.9, Ht + 1.7, 0], 0.11, '#3a3e38');
      P.use('plaster'); P.cyl(R0 + 0.3, 0.12, 0, Ht + 0.4, 0, '#eef3f7', 22); for (let k = 0; k < 14; k++) { const t = k / 14 * 6.2832; P.box(1.18, 0.14, 0.74, Math.cos(t) * (R0 + 0.2), Ht + 1.6, Math.sin(t) * (R0 + 0.2), '#eef3f7', -t - Math.PI / 2); }
      for (let k = 0; k < 40; k++) if (R() < 0.6) { const t = k / 40 * 6.2832; P.add(new THREE.ConeGeometry(0.05, 0.3 + R() * 0.8, 4), '#d6ecf6', Math.cos(t) * (R0 + 0.6), Ht - 0.4 - R() * 0.2, Math.sin(t) * (R0 + 0.6), Math.PI); }
      height = Ht + 2; break; }
    case 'qhangar': {   // полукруглый ангар (ось вдоль z, ворота к +z): обшивка, рёбра, торцы, распахнутые створки, светлый зал с ящиками и машиной, снег по гребню, блоки на крыше
      const Rh = w / 2, hd = d / 2, gw = Rh * 0.62, gh = Rh * 0.72; P.use('metal');
      { const g = new THREE.CylinderGeometry(Rh, Rh, d, 28, 1, true, Math.PI / 2, Math.PI); g.rotateX(Math.PI / 2); P.add(g, '#7c8084', 0, 0, 0); }
      for (let z = -hd + 0.2; z <= hd; z += 3) P.add(new THREE.TorusGeometry(Rh + 0.05, 0.14, 4, 20, Math.PI), '#5e6266', 0, 0, z);
      for (const s of [-1, 1]) for (let x = -Rh + 0.25; x < Rh; x += 0.5) { const yt = Math.sqrt(Math.max(0, Rh * Rh - x * x)); if (s > 0 && Math.abs(x) < gw) { if (yt > gh) P.box(0.5, yt - gh, 0.5, x, gh, s * (hd - 0.25), '#6a6e72'); continue; } P.box(0.5, yt, 0.5, x, 0, s * (hd - 0.25), '#6a6e72'); }
      P.box(gw * 2 + 0.6, 0.5, 0.7, 0, gh, hd - 0.2, '#3a3e42'); for (let k = 0; k < 8; k++) P.box(gw * 2 / 8 * 0.5, 0.25, 0.04, -gw + (k + 0.5) * gw * 2 / 8, gh - 0.3, hd + 0.16, k % 2 ? '#1a1a1a' : '#e0b020');
      for (const s of [-1, 1]) { P.box(gw * 0.95, gh, 0.3, s * (gw + gw * 0.5), 0, hd + 0.3, '#8a8e92'); for (const y of [gh * 0.3, gh * 0.65]) P.box(gw * 0.95, 0.12, 0.34, s * (gw + gw * 0.5), y, hd + 0.3, '#5e6266'); P.beam([s * (gw + 0.1), 0.1, hd + 0.5], [s * (gw * 2 - 0.1), gh - 0.1, hd + 0.5], 0.06, '#5e6266'); }
      P.box(gw * 2, 0.05, d - 1, 0, 0.02, 0, '#6a6458'); P.box(gw * 2 - 0.4, gh - 0.4, 0.1, 0, 0.1, -hd + 0.6, '#c8a868'); for (let k = 0; k < 4; k++) P.box(0.9, 0.25, 0.4, -gw + 1 + k * (gw * 2 - 2) / 3, gh - 0.6, -hd + 3 + k * 3, '#ffe6a8');
      for (let k = 0; k < 6; k++) P.box(1.2, 1.0, 1.0, -gw + 1 + (k % 3) * 1.3, 0, -hd + 2 + ((k / 3) | 0) * 1.2, '#5a6046'); P.box(2.2, 1.4, 4.4, gw * 0.45, 0, -hd + 5, '#2c2e30'); P.box(2.0, 0.6, 2.2, gw * 0.45, 1.4, -hd + 5.6, '#3a3c3e');
      for (const s of [-1, 1]) P.box(0.4, 0.4, 0.3, s * gw * 0.7, gh + 0.4, hd + 0.2, '#ffe0a0');
      P.box(3, 1.2, 2.4, -Rh * 0.3, Rh - 0.4, -hd * 0.4, '#5a5e62'); P.box(2.4, 1.0, 2.0, Rh * 0.25, Rh - 0.3, hd * 0.3, '#5a5e62'); P.cyl(0.5, 3, -Rh * 0.78, 0, hd + 0.3, '#4a4e52', 10);
      P.use('plaster'); { const g = new THREE.CylinderGeometry(Rh + 0.12, Rh + 0.12, d + 0.2, 28, 1, true, Math.PI - 0.55, 1.1); g.rotateX(Math.PI / 2); P.add(g, '#eef3f7', 0, 0, 0); }
      P.box(3.02, 0.08, 2.42, -Rh * 0.3, Rh + 0.8, -hd * 0.4, '#eef3f7'); height = Rh; break; }
    case 'wunit': {   // вентиляционный блок у стены: бетонный корпус, жалюзи, два больших вентилятора сверху, лестница, трубы в стену
      P.use('concrete'); P.box(w, 3.4, d, 0, 0, 0, '#7e7e7a'); P.box(w + 0.3, 0.25, d + 0.3, 0, 3.4, 0, '#6e6e6a'); P.use('metal');
      for (let k = 0; k < 2; k++) { const x = -w / 4 + k * w / 2; P.box(w / 2 - 1, 2.2, 0.1, x, 0.5, d / 2 + 0.02, '#4a4e52'); for (let y = 0.7; y < 2.6; y += 0.3) P.box(w / 2 - 1.1, 0.06, 0.14, x, y, d / 2 + 0.06, '#2e3236'); }
      for (const s of [-1, 1]) { P.cyl(1.4, 0.5, s * w / 4, 3.6, 0, '#5a5e62', 18); P.cyl(1.25, 0.06, s * w / 4, 4.12, 0, '#1e2022', 18); for (let k = 0; k < 4; k++) P.add(new THREE.BoxGeometry(2.3, 0.04, 0.3), '#6a6e72', s * w / 4, 4.18, 0, 0, k * 0.785 + s * 0.3, 0); }
      P.beam([w / 2 - 0.4, 0, d / 2 + 0.2], [w / 2 - 0.4, 3.6, d / 2 + 0.2], 0.05, '#3a3e42'); for (let y = 0.3; y < 3.4; y += 0.35) P.box(0.5, 0.04, 0.04, w / 2 - 0.65, y, d / 2 + 0.2, '#3a3e42');
      for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.45, 0.45, 2.5, 12).rotateX(Math.PI / 2), '#6a6e72', s * w * 0.3, 2.6, -d / 2 - 1.1);
      P.use('plaster'); for (const s of [-1, 1]) P.box(w / 2 - 0.4, 0.06, d - 0.4, s * w / 4, 3.66, 0, '#eef3f7'); height = 4.4; break; }
    case 'fmast': {   // решётчатая прожекторная мачта: четыре стойки, раскосы, площадка с перилами, панель из 6 прожекторов к +z
      const Hm = 15, b0 = 1.1, b1 = 0.45, L4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]], cl = '#2a2c2e'; P.use('concrete'); P.box(2.8, 0.6, 2.8, 0, 0, 0, '#8a8a86'); P.use('metal');
      for (const [a, b] of L4) P.beam([a * b0, 0.5, b * b0], [a * b1, Hm, b * b1], 0.07, cl);
      for (let k = 0; k < 8; k++) { const y0 = 0.5 + k * (Hm - 0.5) / 8, y1 = 0.5 + (k + 1) * (Hm - 0.5) / 8, f0 = b0 + (b1 - b0) * k / 8, f1 = b0 + (b1 - b0) * (k + 1) / 8;
        for (let i = 0; i < 4; i++) { const [a, b] = L4[i], [c, e] = L4[(i + 1) % 4]; P.beam([a * f0, y0, b * f0], [c * f1, y1, e * f1], 0.03, cl); P.beam([a * f1, y1, b * f1], [c * f1, y1, e * f1], 0.035, cl); } }
      P.box(2.2, 0.12, 2.2, 0, Hm, 0, '#3a3c3e'); for (const [a, b] of L4) P.box(0.05, 0.9, 0.05, a, Hm, b, cl); P.box(2.2, 0.05, 0.05, 0, Hm + 0.9, 1, cl);
      P.box(2.4, 1.5, 0.4, 0, Hm + 1.0, 0.6, '#2a2c2e'); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) P.box(0.62, 0.5, 0.1, -0.75 + i * 0.75, Hm + 1.2 + j * 0.65, 0.82, '#fff4d0');
      height = Hm + 2.5; break; }
    case 'lwall': {   // стена подземной лаборатории: тёмный бетон, цоколь, сырые пятна, оголовок; pipes ±1 — трубы на этой грани
      const Hw = 4; P.use('concrete'); P.box(w, Hw, d, 0, 0, 0, '#57544e'); P.box(w + 0.02, 0.5, d + 0.04, 0, 0, 0, '#45423d'); P.box(w + 0.02, 0.14, d + 0.12, 0, Hw, 0, '#6a6760');
      for (const s of [-1, 1]) for (let k = 0; k < Math.floor(w / 2.2); k++) P.box(0.9 + R() * 1.4, 0.8 + R() * 1.8, 0.03, -w / 2 + 0.8 + R() * (w - 1.6), 0.5 + R() * 1.8, s * (d / 2 + 0.015), R() < 0.5 ? '#4a4742' : '#625e57');
      if (o.pipes) { P.use('metal'); for (const [y, rr, c] of [[2.7, 0.17, '#5a4636'], [3.15, 0.11, '#3a3c3e'], [1.3, 0.13, '#4a3a30']]) P.add(new THREE.CylinderGeometry(rr, rr, w, 8).rotateZ(Math.PI / 2), c, 0, y, o.pipes * (d / 2 + 0.24)); for (let x = -w / 2 + 1; x < w / 2; x += 2.5) P.box(0.1, 2.0, 0.42, x, 1.2, o.pipes * (d / 2 + 0.2), '#2a2a2a'); }
      height = Hw; break; }
    case 'rockmass': {   // скальный массив вокруг подземелья: тёмная толща на высоту стен, бугристый верх
      P.use('rock'); if (o.hh) { const Hc = o.hh; P.box(w, Hc, d - 2, 0, 0, -1, '#2e2b27'); for (let x = -w / 2 + 1; x < w / 2; x += 2.2 + R() * 1.2) for (let y = 0.4 + R() * 0.8; y < Hc; y += 1.6 + R() * 1.6) P.rock(R, 1.2 + R() * 2.0, 0.9 + R() * 1.6, 0.8 + R() * 1.0, x + (R() - 0.5) * 1.6, y + (R() - 0.5) * 0.8, d / 2 - 1.8 + (1 - y / Hc) * 1.4 + R() * 0.7, R() < 0.5 ? '#3a3630' : '#2c2925', false, 1); for (let k = 0, nT = Math.min(180, Math.round(w * d / 16)); k < nT; k++) P.rock(R, 1.6 + R() * 2.6, 0.8 + R() * 2.0, 1.6 + R() * 2.6, -w / 2 + 1.5 + R() * (w - 3), Hc - 0.3, -d / 2 + 1 + R() * (d - 3), R() < 0.5 ? '#36332e' : '#2e2b27', false, 1); }   /* высокий скальный уступ с бугристым лицом (к +z) */
      else P.box(w, 4.6, d, 0, 0, 0, '#2a2824'); const nR = Math.min(140, Math.round(w * d / 14)); for (let k = 0; k < nR; k++) P.rock(R, 1.2 + R() * 2.2, 0.6 + R() * 1.4, 1.2 + R() * 2.2, -w / 2 + 1 + R() * (w - 2), 4.4, -d / 2 + 1 + R() * (d - 2), R() < 0.5 ? '#34312c' : '#2c2a26');
      height = 5.5; break; }
    case 'cage': {   // решётка клетки (вдоль x): толстые прутья, обвязка; broken — у части прутьев середина выгнута наружу (side ±1), будто выломано изнутри
      const Hc = 3.2, nb = Math.round(w / 0.3), bx = -w / 2 + w * (o.bk || 0.4), sd = o.side || 1; P.use('metal'); for (const y of [0.05, Hc * 0.5, Hc]) P.box(w, 0.14, 0.18, 0, y, 0, '#3a3836');
      for (let k = 0; k <= nb; k++) { const x = -w / 2 + k * w / nb, dd = Math.abs(x - bx); if (o.broken && dd < 1.1) { const bd = sd * (1.4 - dd * 0.9); P.beam([x, 0.12, 0], [x + (x - bx) * 0.3, Hc * 0.45, bd], 0.045, '#5a4a3e'); P.beam([x + (x - bx) * 0.3, Hc * 0.45, bd], [x, Hc - 0.1, 0], 0.045, '#5a4a3e'); continue; } P.beam([x, 0.1, 0], [x, Hc, 0], 0.045, '#4a4642'); }
      height = Hc; break; }
    case 'vat': {   // колба: стальные основание и крышка, каркас, светящаяся зелёная жидкость; broken — стекло выбито, уровень низкий, осколки; fall — повалена (вдоль x)
      const r = Math.min(w, d) / 2, Hv = o.huge ? 7.6 : o.big ? 5.4 : 3.6, gl = o.pink ? '#ff3a8a' : o.blue ? '#46d8ff' : '#3cff7a', gd = o.pink ? '#a81e56' : o.blue ? '#1f8ab0' : '#1fa04a'; P.use('metal');
      if (o.fall) { const L = w, rr = d / 2; P.add(new THREE.CylinderGeometry(rr * 0.9, rr * 0.9, L * 0.7, 16).rotateZ(Math.PI / 2), gd, 0, rr, 0); P.add(new THREE.CylinderGeometry(rr + 0.2, rr + 0.2, 0.5, 16).rotateZ(Math.PI / 2), '#3a3c3e', -L / 2 + 0.25, rr, 0);
        for (let k = 0; k < 4; k++) { const a = k / 4 * 6.283 + 0.4; P.beam([-L / 2 + 0.5, rr + Math.cos(a) * rr, Math.sin(a) * rr], [L / 2 - 0.8, rr + Math.cos(a) * rr, Math.sin(a) * rr], 0.05, '#4a4e50'); }
        for (let k = 0; k < 12; k++) P.add(new THREE.ConeGeometry(0.07, 0.3 + R() * 0.5, 3), '#b8f0c8', L / 2 - 0.8, rr + (R() - 0.5) * 2 * rr, (R() - 0.5) * 2 * rr, 0, 0, Math.PI / 2);
        P.add(new THREE.CylinderGeometry(rr * 1.8, rr * 1.8, 0.02, 14).scale(1.6, 1, 1), gl, L / 2 + 0.8, 0.02, 0.4); height = rr * 2; break; }
      P.cyl(r + 0.25, 0.5, 0, 0, 0, '#3a3c3e', 18); P.cyl(r + 0.2, 0.45, 0, Hv, 0, '#3a3c3e', 18); P.cyl(r * 0.55, 0.35, 0, Hv + 0.45, 0, '#2e3032', 12);
      const lv = o.broken ? 0.9 : Hv - 0.7; if (!o.mon && !o.pink) P.cyl(r * 0.9, lv, 0, 0.5, 0, gl, 18); else P.cyl(r * 0.88, 0.06, 0, 0.5, 0, gl, 18);
      if (o.pink && !o.broken) { P.cyl(r * 0.42, lv * 0.92, 0, 0.55, 0, '#ff6aa8', 14); for (let k = 0; k < 4; k++) { const a = k / 4 * 6.283 + 0.8; P.beam([Math.cos(a) * r * 0.95, Hv + 0.45, Math.sin(a) * r * 0.95], [Math.cos(a) * r * 1.2, Hv + 1.3, Math.sin(a) * r * 1.2], 0.14, '#6a3a3a'); }
        P.add(new THREE.SphereGeometry(r + 0.2, 18, 6, 0, Math.PI * 2, 0, 0.5), '#4a4e52', 0, Hv - (r + 0.2) * Math.cos(0.5) + 0.45, 0); for (const y of [Hv * 0.33, Hv * 0.66]) P.add(new THREE.TorusGeometry(r * 0.93, 0.08, 6, 28).rotateX(Math.PI / 2), '#4a4e52', 0, y, 0); }   /* с существом жидкость полупрозрачная (vatLiquid) */ if (!o.broken && !o.mon) P.cyl(r * 0.3, 0.5, 0, 1.4, 0, o.blue ? '#a8ecff' : '#8affb0', 10);
      if (o.mon) { const zf = 0, sc = Hv / 5.4, mc = '#10303e';   /* тень чудовища в баке: сгорбленные плечи, маленькая голова с рогами, длинные руки с когтями, хвост-щупальца */
        P.add(new THREE.SphereGeometry(1.0 * sc, 10, 8).scale(1.6, 0.9, 0.22), mc, 0, 3.4 * sc, zf); P.add(new THREE.SphereGeometry(0.8 * sc, 10, 8).scale(1.0, 1.4, 0.2), mc, 0, 2.2 * sc, zf); P.add(new THREE.SphereGeometry(0.42 * sc, 8, 6).scale(1, 0.9, 0.25), mc, 0.15, 3.75 * sc, zf + 0.02);
        for (const s2 of [-1, 1]) { P.beam([s2 * 0.35 * sc, 4.0 * sc, zf], [s2 * 0.7 * sc, 4.6 * sc, zf], 0.07, mc); P.beam([s2 * 1.4 * sc, 3.5 * sc, zf], [s2 * 1.9 * sc, 2.2 * sc, zf], 0.2 * sc, mc); P.beam([s2 * 1.9 * sc, 2.2 * sc, zf], [s2 * 1.6 * sc, 1.0 * sc, zf], 0.16 * sc, mc); for (let c2 = -1; c2 <= 1; c2++) P.beam([s2 * 1.6 * sc, 1.0 * sc, zf], [s2 * (1.6 + c2 * 0.25) * sc, 0.65 * sc, zf], 0.04, mc); P.beam([s2 * 0.4 * sc, 1.5 * sc, zf], [s2 * 0.7 * sc, 0.6, zf], 0.22 * sc, mc); }
        for (let k = 0; k < 5; k++) P.beam([(k - 2) * 0.25 * sc, 4.1 * sc - Math.abs(k - 2) * 0.1, zf], [(k - 2) * 0.32 * sc, 4.5 * sc - Math.abs(k - 2) * 0.12, zf], 0.05, mc); for (let k = 0; k < 3; k++) P.beam([0, 1.4 * sc, zf], [(k - 1) * 1.1 * sc, 0.55, zf], 0.08, mc); }
      for (let k = 0; k < 4; k++) { const a = k / 4 * 6.283 + 0.4; P.beam([Math.cos(a) * r, 0.5, Math.sin(a) * r], [Math.cos(a) * r, Hv, Math.sin(a) * r], 0.06, '#4a4e50'); }
      if (o.broken) { for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283; P.add(new THREE.ConeGeometry(0.08, 0.4 + R() * 0.9, 3), '#b8f0c8', Math.cos(a) * r * 0.95, 0.5 + 0.9 + R() * 0.2, Math.sin(a) * r * 0.95); }
        for (let k = 0; k < 10; k++) P.box(0.2 + R() * 0.3, 0.03, 0.15 + R() * 0.2, (R() - 0.5) * 5, 0.02, r + 0.5 + R() * 2, '#a8e0b8'); P.add(new THREE.CylinderGeometry(r * 1.6, r * 1.6, 0.02, 14).scale(1.3, 1, 1), gl, 0.4, 0.02, r + 1.3); }
      P.use('rubber'); for (const s of [-1, 1]) P.beam([s * 0.4, Hv + 0.7, 0], [s * 1.6, 0.1, -r - 1.6], 0.07, '#1a1a1a'); height = Hv + 0.8; break; }
    case 'headframe': {   // шахтный копёр: клёпаная ферма из двух пар ног, подкосы, площадка, большое шкивное колесо, клеть на тросах над стволом; ствол — тёмный провал в деревянном оголовке
      const Ht = 15, hw = w / 2, hd = d / 2, st = '#5a3e2c', dk = '#3a2a1e'; P.use('rust');
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.beam([a * hw, 0, b * hd], [a * 1.4, Ht, b * 1.2], 0.32, st); }
      for (let k = 1; k < 5; k++) { const y = k * Ht / 5, t = y / Ht, xa = hw + (1.4 - hw) * t, za = hd + (1.2 - hd) * t; for (const s of [-1, 1]) { P.beam([-xa, y, s * za], [xa, y, s * za], 0.14, dk); P.beam([s * xa, y, -za], [s * xa, y, za], 0.14, dk); }
        const y0 = (k - 1) * Ht / 5, t0 = y0 / Ht, xb = hw + (1.4 - hw) * t0, zb = hd + (1.2 - hd) * t0; for (const s of [-1, 1]) { P.beam([-xb, y0, s * zb], [xa, y, s * za], 0.09, dk); P.beam([s * xb, y0, -zb], [s * xa, y, za], 0.09, dk); } }
      for (const s of [-1, 1]) P.beam([s * 1.2, 0, -hd - 6], [s * 1.2, Ht - 1, -1.2], 0.3, st);   // подкосы назад (к подъёмной машине)
      P.use('wood'); P.box(3.6, 0.2, 3.2, 0, Ht, 0, '#5a4630'); for (const s of [-1, 1]) { P.box(3.6, 0.9, 0.06, 0, Ht + 0.2, s * 1.6, '#4a3826'); P.box(0.06, 0.9, 3.2, s * 1.8, Ht + 0.2, 0, '#4a3826'); }
      P.use('metal'); P.add(new THREE.TorusGeometry(2.6, 0.18, 8, 28), '#3a3230', 0, Ht + 2.9, 0); P.add(new THREE.TorusGeometry(2.2, 0.08, 6, 28), '#3a3230', 0, Ht + 2.9, 0); P.add(new THREE.CylinderGeometry(0.35, 0.35, 0.8, 10).rotateX(Math.PI / 2), '#2a2626', 0, Ht + 2.9, 0);
      for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; P.beam([0, Ht + 2.9, 0], [Math.cos(a) * 2.5, Ht + 2.9 + Math.sin(a) * 2.5, 0], 0.06, '#3a3230'); } for (const s of [-1, 1]) P.beam([s * 0.8, Ht + 0.2, 0], [0, Ht + 2.9, s * 0.1], 0.14, st);
      P.beam([2.6, Ht + 2.9, 0], [0.6, 4.2, 0], 0.04, '#1a1a1a'); P.beam([-2.6, Ht + 2.9, 0], [-1.4, 0.3, -hd - 8], 0.04, '#1a1a1a');   // тросы
      P.use('rust'); const cy = 2.0; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.08, 2.4, 0.08, a * 0.9, cy, b * 0.9, '#5a4030'); for (const y of [cy, cy + 2.4]) P.box(1.9, 0.12, 1.9, 0, y, 0, '#4a3426');
      for (let x = -0.7; x <= 0.7; x += 0.35) for (const s of [-1, 1]) { P.beam([x, cy, s * 0.92], [x, cy + 2.4, s * 0.92], 0.025, '#6a4e36'); P.beam([s * 0.92, cy, x], [s * 0.92, cy + 2.4, x], 0.025, '#6a4e36'); }
      P.use('wood'); for (const s of [-1, 1]) { P.box(w * 0.62, 0.5, 0.5, 0, 0, s * d * 0.31, '#4a3a28'); P.box(0.5, 0.5, d * 0.62, s * w * 0.31, 0, 0, '#4a3a28'); }
      P.box(w * 0.58, 0.04, d * 0.58, 0, 0.02, 0, '#030503'); for (const s of [-1, 1]) { P.box(w * 0.7, 1.1, 0.06, 0, 0.45, s * d * 0.36, '#5a4630'); P.box(0.06, 1.1, d * 0.7, s * w * 0.36, 0.45, 0, '#5a4630'); }
      height = Ht + 5.5; break; }
    case 'spoil': {   // отвал породы: конус чёрной руды с глыбами и мелочью, дощатый борт снизу
      if (o.col) { P.use('rock'); P.add(new THREE.ConeGeometry(r, r * 0.7, 14, 2), o.col, 0, r * 0.35, 0); for (let k = 0; k < 8; k++) { const a2 = R() * 6.28, dd = r * (0.5 + R() * 0.5); P.add(new THREE.ConeGeometry(r * 0.3, r * 0.2, 9), C(o.col).multiplyScalar(0.9 + R() * 0.2).getStyle(), Math.cos(a2) * dd, r * 0.1, Math.sin(a2) * dd); } height = r * 0.7; break; }   /* 2026-12-19: куча опилок/песка своего цвета */
      P.use('rock'); P.add(new THREE.ConeGeometry(r, r * 0.85, 11, 2), '#24221f', 0, r * 0.42, 0); for (let k = 0; k < 26; k++) { const a = R() * 6.28, dd = R() * r * 0.9, hh = (1 - dd / r) * r * 0.8; P.rock(R, 0.3 + R() * 0.5, 0.25 + R() * 0.3, 0.3 + R() * 0.5, Math.cos(a) * dd, hh, Math.sin(a) * dd, R() < 0.5 ? '#2e2b27' : '#3a3630', false, 1); }
      P.use('wood'); for (let k = 0; k < 5; k++) { const a = -0.6 + k * 0.3; P.box(2.2, 0.8, 0.12, Math.cos(a + Math.PI / 2) * r * 1.02, 0.4, Math.sin(a + Math.PI / 2) * r * 1.02, '#5a4630'); }
      height = r * 0.85; break; }
    case 'cbunker': {   // командный бункер: бетонная пирамида-усечённый конус, верхний ярус, бронированные ворота в портале с жёлтой рамкой (к +z), боковые пристройки, вентиляторы, тарелки РЛС, красно-белая мачта
      const c1 = '#7a7a74', c2 = '#6a6a64', fr = (wb, db, wt, dt, h, y, col) => { const g = new THREE.CylinderGeometry(Math.SQRT1_2 * 2 * 0.5, Math.SQRT1_2 * 2 * 0.5 * 1, h, 4, 1).rotateY(Math.PI / 4); const pa = g.attributes.position;
        for (let i = 0; i < pa.count; i++) { const top = pa.getY(i) > 0, sx = Math.sign(pa.getX(i)), sz = Math.sign(pa.getZ(i)); pa.setXYZ(i, sx * (top ? wt : wb) / 2, pa.getY(i), sz * (top ? dt : db) / 2); } g.computeVertexNormals(); P.add(g, col, 0, y + h / 2, 0); };
      P.use('concrete'); fr(w, d, w * 0.78, d * 0.72, 5, 0, c1); P.box(w * 0.7, 2.2, d * 0.62, 0, 5, -0.5, c2); P.box(w * 0.74, 0.35, d * 0.66, 0, 7.2, -0.5, '#5e5e58');
      for (let x = -w * 0.3; x <= w * 0.3; x += w * 0.15) for (const y of [2.6]) P.box(1.2, 0.35, 0.1, x, y, d * 0.43 + 0.05 - 0, '#e8d8a0');
      const pw = 7, pd = 3.2; P.box(pw + 2, 5.2, pd, 0, 0, d / 2 - pd / 2 + 0.6, c2); P.box(pw + 2.6, 0.6, pd + 0.4, 0, 5.2, d / 2 - pd / 2 + 0.6, '#5e5e58');
      P.use('metal'); P.box(pw - 0.4, 4.0, 0.2, 0, 0, d / 2 + 0.72, '#4a4e52'); P.box(0.08, 4.0, 0.22, 0, 0, d / 2 + 0.74, '#1a1a1a'); for (const s of [-1, 1]) for (let y = 0.6; y < 4; y += 1.1) P.box(pw / 2 - 0.8, 0.12, 0.1, s * pw / 4, y, d / 2 + 0.86, '#3a3e42');
      for (let k = 0; k < 14; k++) { const t = k / 14, onSide = k % 7, side = k < 7 ? -1 : 1; P.box(0.5, 0.36, 0.08, side * (pw / 2 + 0.25), 0.2 + onSide * 0.62, d / 2 + 0.82, onSide % 2 ? '#1a1a1a' : '#e0b020'); }
      for (let k = 0; k < 10; k++) P.box(pw / 10 * 0.5, 0.36, 0.08, -pw / 2 + (k + 0.5) * pw / 10, 4.2, d / 2 + 0.82, k % 2 ? '#1a1a1a' : '#e0b020'); P.box(0.5, 0.2, 0.2, 0, 4.7, d / 2 + 0.9, '#ffe0a0');
      P.use('concrete'); for (const s of [-1, 1]) { P.box(5, 3.4, 6, s * (w / 2 - 1), 0, d / 2 - 4, c2); P.box(4.2, 0.9, 1.2, s * (w / 2 - 1), 2.0, d / 2 - 0.6, '#5a5a54'); P.use('metal'); P.box(1.6, 2.4, 0.1, s * (w / 2 - 1), 0, d / 2 - 0.95, '#4a4e52'); P.use('concrete'); }
      P.use('metal'); for (const [x, z] of [[-w * 0.24, -d * 0.18], [-w * 0.08, d * 0.1], [w * 0.22, d * 0.12], [w * 0.26, -d * 0.2]]) { P.box(2.6, 1.3, 2.6, x, 7.5, z, '#8a8c88'); P.cyl(0.9, 0.06, x, 8.82, z, '#2a2a2a', 14); for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(1.6, 0.04, 0.24), '#3a3a3a', x, 8.86, z, 0, k * 1.05, 0); }
      for (const [x, z, rr, tilt] of [[-w * 0.12, -d * 0.12, 4.2, 0.9], [w * 0.14, -d * 0.02, 2.4, 1.0]]) { P.cyl(0.35, 1.6, x, 7.5, z, '#5a5c5e', 10); P.box(1.2, 0.8, 1.2, x, 9.0, z, '#6a6c6e');
        const pf = []; for (let k = 0; k <= 8; k++) { const t = k / 8; pf.push(new THREE.Vector2(rr * t, rr * 0.38 * t * t)); } for (let k = 8; k >= 0; k--) { const t = k / 8; pf.push(new THREE.Vector2(Math.max(0.001, rr * t - 0.08), rr * 0.38 * t * t + 0.14)); }   /* чаша тарелки с толщиной (видна с обеих сторон) */
        const dg = new THREE.LatheGeometry(pf, 26).rotateX(-tilt); P.add(dg, '#cfcfc8', x, 9.6, z); for (let k = 0; k < 6; k++) { const a2 = k / 6 * Math.PI * 2; P.beam([x, 9.4, z], [x + Math.cos(a2) * rr * 0.55, 9.6 + rr * 0.2 * Math.cos(tilt) - Math.sin(a2) * rr * 0.55 * Math.sin(tilt) * 0, z + Math.sin(a2) * rr * 0.55 * Math.cos(tilt) + rr * 0.2 * Math.sin(tilt)], 0.05, '#8a8c88'); }
        const fx = [x, 9.6 + Math.cos(tilt) * rr * 0.75, z + Math.sin(tilt) * rr * 0.75]; for (let k = 0; k < 3; k++) { const a2 = k / 3 * Math.PI * 2; P.beam([x + Math.cos(a2) * rr * 0.8, 9.6 + rr * 0.3 * Math.cos(tilt) - Math.sin(a2) * rr * 0.8 * Math.sin(tilt), z + Math.sin(a2) * rr * 0.8 * Math.cos(tilt) + rr * 0.3 * Math.sin(tilt)], fx, 0.04, '#5a5c5e'); } P.box(0.45, 0.45, 0.45, fx[0], fx[1], fx[2], '#3a3c3e'); }
      { const mx = w * 0.06, mz = -d * 0.3, Hm = 9, b = 1.0; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.beam([mx + a * b, 7.5, mz + c * b], [mx + a * 0.2, 7.5 + Hm, mz + c * 0.2], 0.08, '#c8c8c8');
        for (let k = 0; k < 6; k++) { const y = 7.5 + k * Hm / 6, t = k / 6, e = b + (0.2 - b) * t; P.box(2 * e, 0.1, 0.1, mx, y, mz - e, k % 2 ? '#c8c8c8' : '#c03028'); P.box(2 * e, 0.1, 0.1, mx, y, mz + e, k % 2 ? '#c8c8c8' : '#c03028'); P.box(0.1, 0.1, 2 * e, mx - e, y, mz, k % 2 ? '#c8c8c8' : '#c03028'); P.box(0.1, 0.1, 2 * e, mx + e, y, mz, k % 2 ? '#c8c8c8' : '#c03028'); }
        P.box(0.5, 1.4, 0.2, mx + 0.4, 7.5 + Hm - 2, mz, '#d8d8d8'); P.box(0.2, 0.2, 0.2, mx, 7.5 + Hm + 0.2, mz, '#ff2a20'); }
      height = 12; break; }
    case 'bpipe': {   // толстый трубопровод на бетонных опорах: жёлтые пояса, фланцы, красный вентиль-штурвал (valve)
      const R0 = Math.min(0.85, d * 0.45), yc = 1.4; P.use('metal'); P.add(new THREE.CylinderGeometry(R0, R0, w + 0.1, 18).rotateZ(Math.PI / 2), '#6e7070', 0, yc, 0);
      for (let x = -w / 2 + 1.4; x < w / 2; x += 4) { P.use('concrete'); P.box(0.8, yc - R0 * 0.6, d + 0.2, x, 0, 0, '#6a6a64'); P.use('metal'); P.add(new THREE.CylinderGeometry(R0 + 0.06, R0 + 0.06, 0.3, 18).rotateZ(Math.PI / 2), '#4e5052', x, yc, 0); }
      for (let x = -w / 2 + 3.4; x < w / 2; x += 4) P.add(new THREE.CylinderGeometry(R0 + 0.03, R0 + 0.03, 0.5, 18).rotateZ(Math.PI / 2), '#d8a820', x, yc, 0);
      if (o.valve) { P.add(new THREE.CylinderGeometry(R0 + 0.22, R0 + 0.22, 0.7, 18).rotateZ(Math.PI / 2), '#4e5052', 0, yc, 0); P.cyl(0.12, 1.3, 0, yc + R0, 0, '#3a3c3e', 8);
        P.add(new THREE.TorusGeometry(0.85, 0.08, 6, 20).rotateX(Math.PI / 2), '#b02820', 0, yc + R0 + 1.3, 0); for (let k = 0; k < 4; k++) P.add(new THREE.BoxGeometry(1.7, 0.06, 0.06), '#b02820', 0, yc + R0 + 1.3, 0, 0, k * Math.PI / 4, 0); }
      height = yc + R0 + (o.valve ? 1.6 : 0.2); break; }
    case 'rpump': {   // насосная станция на раме: красный электродвигатель с рёбрами, улитка насоса, патрубки с фланцами, задвижка
      P.use('metal'); P.box(w, 0.25, d, 0, 0, 0, '#3a3c3e'); P.add(new THREE.CylinderGeometry(0.55, 0.55, w * 0.42, 14).rotateZ(Math.PI / 2), '#a82a22', -w * 0.2, 0.85, 0); for (let k = 0; k < 6; k++) P.add(new THREE.CylinderGeometry(0.6, 0.6, 0.04, 14).rotateZ(Math.PI / 2), '#8a221c', -w * 0.38 + k * w * 0.07, 0.85, 0);
      P.add(new THREE.CylinderGeometry(0.7, 0.7, 0.5, 16).rotateZ(Math.PI / 2), '#b03028', w * 0.18, 0.95, 0); P.add(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 10), '#6e7070', w * 0.18, 1.6, 0); P.add(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 10), '#4e5052', w * 0.18, 2.1, 0);
      P.add(new THREE.CylinderGeometry(0.22, 0.22, w * 0.4, 10).rotateZ(Math.PI / 2), '#6e7070', w * 0.36, 0.95, 0); P.add(new THREE.TorusGeometry(0.3, 0.05, 6, 14), '#b02820', w * 0.3, 1.5, 0); P.box(0.6, 0.5, 0.4, -w * 0.42, 0.25, d * 0.3, '#5a5e62'); height = 2.2; break; }
    case 'galley': {   // камбуз-столовая у причала: оштукатуренные стены, двускатная ржавая крыша, светящиеся окна, дверь, полосатый навес над входом (+z), столы, кирпичная труба (дым — в обходе)
      const Hh = 3.0, hw = w / 2, hd = d / 2; P.use('plaster'); P.box(w, Hh, d, 0, 0, 0, '#cfc6b4'); P.box(w + 0.1, 0.5, d + 0.1, 0, 0, 0, '#8a8274'); P.use('rust');
      const th = 0.42, rh = (hd + 0.5) * Math.tan(th); for (const s of [-1, 1]) { P.add(new THREE.BoxGeometry(w + 0.8, 0.14, (hd + 0.5) / Math.cos(th)), '#8a3a2a', 0, Hh + rh / 2, s * (hd + 0.5) / 2, -s * th, 0, 0); }   /* двускатная крыша: скаты сходятся в коньке, гофра */
      P.add(new THREE.BoxGeometry(w + 0.9, 0.22, 0.4), '#6a2e22', 0, Hh + rh + 0.02, 0); for (const sx of [-1, 1]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([sx * w / 2, Hh, -hd, sx * w / 2, Hh, hd, sx * w / 2, Hh + rh * (hd / (hd + 0.5)), 0], 3)); g.computeVertexNormals(); P.use('plaster'); P.add(g, '#cfc6b4', 0, 0, 0); const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute([sx * w / 2, Hh, hd, sx * w / 2, Hh, -hd, sx * w / 2, Hh + rh * (hd / (hd + 0.5)), 0], 3)); g2.computeVertexNormals(); P.add(g2, '#cfc6b4', 0, 0, 0); P.use('rust'); }
      for (let x = -hw + 1.2; x < hw - 1; x += 2.2) { P.box(1.2, 1.1, 0.06, x, 1.0, hd + 0.03, '#ffd27a'); P.box(1.3, 0.08, 0.1, x, 2.15, hd + 0.05, '#5a5048'); P.box(1.2, 1.1, 0.06, x, 1.0, -hd - 0.03, '#ffd27a'); }
      P.use('wood'); P.box(1.0, 2.1, 0.08, hw - 1.4, 0, hd + 0.05, '#5a4030'); P.use('rust');
      for (let k = 0; k < 8; k++) P.add(new THREE.BoxGeometry(0.55, 0.06, 1.6), k % 2 ? '#e8e0d0' : '#b02a22', -hw + 1.0 + k * 0.56, 2.45, hd + 0.75, -0.35, 0, 0);
      P.use('wood'); for (const x of [-hw + 1.6, 0.6]) { P.box(1.8, 0.08, 0.8, x, 0.75, hd + 2.2, '#6a5038'); for (const s of [-1, 1]) P.box(1.8, 0.06, 0.3, x, 0.45, hd + 2.2 + s * 0.65, '#5a4030'); P.box(0.1, 0.75, 0.1, x, 0, hd + 2.2, '#4a3426'); }
      P.use('brick'); P.box(0.8, 3.0, 0.8, hw - 1.2, Hh, -hd * 0.3, '#8a4a36'); P.box(0.95, 0.2, 0.95, hw - 1.2, Hh + 2.6, -hd * 0.3, '#6a3a2a');
      height = Hh + 3; break; }
    case 'ctruck': {   // седельный тягач с полуприцепом-контейнеровозом (кабина — к +x): кабина со стеклом, рама, колёса, контейнер цвета col
      const L = w, cw = '#e8e8e4'; P.use('metal'); P.box(L - 0.6, 0.35, 1.2, -0.3, 0.75, 0, '#2a2a2a'); P.box(2.6, 2.4, d - 0.1, L / 2 - 1.4, 0.95, 0, cw); P.box(0.06, 1.0, d * 0.8, L / 2 - 0.08, 2.0, 0, '#3a4a54');
      for (const s of [-1, 1]) P.box(1.4, 0.8, 0.05, L / 2 - 1.2, 2.2, s * (d / 2 - 0.02), '#3a4a54'); P.box(2.4, 0.5, d - 0.2, L / 2 - 1.5, 3.35, 0, cw); P.box(0.3, 0.5, d * 0.9, L / 2 - 0.05, 0.8, 0, '#8a8a8a');
      P.use('rubber'); for (const x of [L / 2 - 1.6, L / 2 - 4.2, -L / 2 + 1.2, -L / 2 + 2.4, -L / 2 + 3.6]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.5, 0.5, 0.36, 12).rotateX(Math.PI / 2), '#1a1a1a', x, 0.5, s * (d / 2 - 0.25));
      P.use('metal'); const cl = L - 3.4, cc = o.col || '#8a2e24'; P.box(cl, 2.55, d - 0.1, -1.4, 1.15, 0, cc); for (let k = 0; k < Math.floor(cl / 0.4); k++) for (const s of [-1, 1]) P.box(0.08, 2.3, 0.04, -1.4 - cl / 2 + 0.3 + k * 0.4, 1.27, s * (d / 2 - 0.02), C(cc).multiplyScalar(0.75).getStyle());
      height = 3.8; break; }
    case 'dbooth': {   // будка диспетчера на стальных стойках: кабина с окнами по кругу, кондиционер, перила, жёлтая лестница
      const Hs = 3.6; P.use('metal'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.25, Hs, 0.25, a * (w / 2 - 0.4), 0, b * (d / 2 - 0.4), '#4a4e52'); for (const s of [-1, 1]) P.beam([-w / 2 + 0.4, 0.3, s * (d / 2 - 0.4)], [w / 2 - 0.4, Hs - 0.3, s * (d / 2 - 0.4)], 0.08, '#4a4e52');
      P.box(w, 0.3, d, 0, Hs, 0, '#6a6e72'); P.use('plaster'); P.box(w - 0.8, 2.6, d - 0.8, 0, Hs + 0.3, 0, '#e0ded8'); P.use('metal'); for (const s of [-1, 1]) { P.box(w - 1.2, 1.0, 0.05, 0, Hs + 1.4, s * (d / 2 - 0.38), '#3a4a54'); P.box(0.05, 1.0, d - 1.2, s * (w / 2 - 0.38), Hs + 1.4, 0, '#3a4a54'); }
      P.box(w - 0.4, 0.25, d - 0.4, 0, Hs + 2.9, 0, '#8a8c88'); P.box(1.2, 0.8, 1.0, w * 0.2, Hs + 3.15, 0, '#d0d0cc'); for (const s of [-1, 1]) P.box(w, 0.05, 0.05, 0, Hs + 1.0, s * d / 2, '#c8a020');
      const n2 = 12; for (let k = 0; k < n2; k++) P.box(1.0, 0.06, 0.3, w / 2 + 0.6, Hs - (k + 1) * Hs / n2, -d / 2 + 0.5 + k * 0.3, '#c8a020'); P.beam([w / 2 + 1.1, Hs + 0.9, -d / 2 + 0.4], [w / 2 + 1.1, 0.9, -d / 2 + 0.4 + n2 * 0.3], 0.04, '#c8a020');
      height = Hs + 3.6; break; }
    case 'mwall': {   // старая крепостная стена (+z наружу): тёмная кладка в перевязку на обеих гранях, скошенный цоколь, боевой ход, зубцы снаружи, бойницы, мох
      const Hw = 4.8, hd = d / 2, BC = ['#5e5c56', '#56544e', '#66645c', '#4e4c47', '#6a675f']; P.use('rock'); P.box(w, Hw, d, 0, 0, 0, '#4e4c46'); P.box(w, 1.3, d + 1.0, 0, 0, 0.3, '#46443f');
      for (let y = 1.3, row = 0; y < Hw - 0.3; y += 0.6, row++) for (const sz of [-1, 1]) { let x = -w / 2 + (row % 2) * 0.6; while (x < w / 2 - 0.2) { const L = Math.min(w / 2 - x, 1.0 + R() * 0.8); P.box(L - 0.06, 0.54, 0.08, x + L / 2, y, sz * (hd + 0.02), BC[(R() * 5) | 0]); x += L; } }
      P.box(w, 0.25, d + 0.2, 0, Hw, 0, '#3e3c38'); for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 1.9) P.box(1.1, 0.9, 0.6, x, Hw + 0.25, hd - 0.3, BC[(R() * 5) | 0]);
      for (let x = -w / 2 + 2; x < w / 2 - 1; x += 4.2) P.box(0.22, 0.75, 0.1, x, 2.4, hd + 0.07, '#141412');
      P.use('foliage'); for (let k = 0; k < w / 3; k++) P.box(0.8 + R() * 1.6, 0.08, 0.6 + R() * 0.6, -w / 2 + R() * w, R() < 0.5 ? 1.3 : Hw + 0.25, (R() - 0.5) * d, R() < 0.5 ? '#3e5a2a' : '#4a6430');
      height = Hw + 1.2; break; }
    case 'cgun': {   // береговое орудие на круглом каменном барбете: кладка кольцами, парапет, кольцо мешков, погон, ствол наружу (+z)
      const r = o.r, Hb = 3.2; P.use('rock'); P.add(new THREE.CylinderGeometry(r, r + 0.4, Hb, 20), '#55534d', 0, Hb / 2, 0); for (let y = 0.6; y < Hb; y += 0.6) P.add(new THREE.CylinderGeometry(r + 0.42 - y * 0.12 + 0.03, r + 0.42 - y * 0.12 + 0.03, 0.05, 20), '#3e3c38', 0, y, 0);
      for (let k = 0; k < 20; k++) { const a = k / 20 * 6.28; if (Math.cos(a) < -0.85) continue; P.box(1.0, 1.0, 0.7, Math.sin(a) * (r - 0.35), Hb, Math.cos(a) * (r - 0.35), '#5e5c56', a); }
      P.use('concrete'); P.add(new THREE.CylinderGeometry(r - 0.7, r - 0.7, 0.1, 20), '#5a5a56', 0, Hb, 0); P.use('metal'); P.add(new THREE.TorusGeometry(2.2, 0.08, 4, 24).rotateX(Math.PI / 2), '#2a2a28', 0, Hb + 0.12, 0);
      P.box(2.2, 1.0, 2.8, 0, Hb + 0.1, 0, '#30322e'); for (const s of [-1, 1]) P.box(0.2, 1.4, 2.0, s * 0.9, Hb + 0.9, 0, '#2a2c28');
      P.add(new THREE.CylinderGeometry(0.22, 0.36, 5.6, 14).rotateX(Math.PI / 2 - 0.08), '#1c1e1c', 0, Hb + 1.9, 2.4); P.add(new THREE.CylinderGeometry(0.46, 0.46, 1.4, 14).rotateX(Math.PI / 2), '#232522', 0, Hb + 1.75, -0.6);
      P.use('canvas'); for (let k = 0; k < 7; k++) { const a = Math.PI + (k - 3) * 0.28; P.box(1.0, 0.45, 0.55, Math.sin(a) * (r - 1.4), Hb + 0.05, Math.cos(a) * (r - 1.4), '#8a7c5e', a); }
      height = Hb + 2.4; break; }
    case 'shouse': {   // каменная казарма: кладка, шиферная двускатная крыша с коньком и фронтонами, трубы, светящиеся окна, двери
      const Hh = 3.4, hw = w / 2, hd = d / 2; P.use('rock'); P.box(w, Hh, d, 0, 0, 0, '#6a675f'); P.box(w + 0.2, 0.6, d + 0.2, 0, 0, 0, '#55534d');
      for (const sz of [-1, 1]) for (let y = 0.7; y < Hh; y += 0.55) { let x = -hw + (((y * 2) | 0) % 2) * 0.4; while (x < hw - 0.2) { const L = Math.min(hw - x, 0.8 + R() * 0.7); P.box(L - 0.05, 0.5, 0.06, x + L / 2, y, sz * (hd + 0.02), R() < 0.5 ? '#726f66' : '#5e5b54'); x += L; } }
      for (let x = -hw + 1.4; x < hw - 1; x += 2.2) for (const sz of [-1, 1]) { P.box(0.9, 1.1, 0.06, x, 1.3, sz * (hd + 0.06), '#ffc870'); P.box(1.1, 0.12, 0.12, x, 2.45, sz * (hd + 0.06), '#4a4842'); }
      P.use('wood'); P.box(1.1, 2.1, 0.1, -hw + 3.2, 0, hd + 0.07, '#4a3424'); P.box(1.1, 2.1, 0.1, hw - 3.2, 0, hd + 0.07, '#4a3424');
      const th = 0.5, rh = (hd + 0.5) * Math.tan(th); P.use('concrete'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w + 0.8, 0.16, (hd + 0.5) / Math.cos(th)), '#3a3e44', 0, Hh + rh / 2, s * (hd + 0.5) / 2, -s * th, 0, 0);
      P.add(new THREE.BoxGeometry(w + 0.9, 0.22, 0.4), '#2e3236', 0, Hh + rh + 0.02, 0); P.use('rock');
      for (const sx of [-1, 1]) for (const wnd of [[sx * hw, Hh, -hd, sx * hw, Hh, hd], [sx * hw, Hh, hd, sx * hw, Hh, -hd]]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wnd.concat([sx * hw, Hh + rh * (hd / (hd + 0.5)), 0]), 3)); g.computeVertexNormals(); P.add(g, '#6a675f', 0, 0, 0); }
      P.use('brick'); for (const x of [-hw * 0.5, hw * 0.4]) { P.box(0.8, 2.4, 0.8, x, Hh + 0.6, -0.4, '#5a4a40'); P.box(0.95, 0.18, 0.95, x, Hh + 3.0, -0.4, '#3e3630'); }
      height = Hh + 3.2; break; }
    case 'magaz': {   // пороховой погреб: каменный свод, заросший мхом, арочный проём (+z) с распахнутыми створками, внутри — ящики со снарядами
      const Hh = 3.0, hd = d / 2; P.use('rock'); P.box(w, Hh, d, 0, 0, 0, '#5e5c56'); P.add(new THREE.CylinderGeometry(d / 2, d / 2, w, 20).rotateZ(Math.PI / 2), '#55534d', 0, Hh, 0);
      P.use('foliage'); for (let k = 0; k < 14; k++) P.box(1 + R() * 2, 0.12, 0.8 + R(), (R() - 0.5) * w, Hh + d * 0.3 + R() * 0.6, (R() - 0.5) * d * 0.6, R() < 0.5 ? '#4a6430' : '#3a5428');
      P.use('metal'); P.box(4.2, 2.6, 0.1, 0, 0, hd + 0.05, '#141412'); for (const s of [-1, 1]) P.box(2.0, 2.5, 0.1, s * 3.1, 0, hd + 0.9, '#3a3e3a', s * 0.9);
      P.use('wood'); for (let k = 0; k < 6; k++) P.box(0.9, 0.5, 0.6, -1.4 + (k % 3) * 1.4, (k / 3 | 0) * 0.5, hd - 0.6, '#8a6a3a'); P.use('metal'); for (let k = 0; k < 8; k++) P.cyl(0.13, 1.0, -2.6 + k * 0.3 + (k > 3 ? 4 : 0), 0, hd + 1.3, '#b08a3a', 8);
      height = Hh + d / 2; break; }
    case 'sltower': {   // решётчатая вышка с прожектором: 4 ноги с раскосами, площадка, прожектор (луч — в огнях)
      const Ht = 6.5; P.use('metal'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.beam([a * 1.2, 0, b * 1.2], [a * 0.5, Ht, b * 0.5], 0.08, '#2a2c2a');
      for (let y = 1.2; y < Ht; y += 1.6) { const e = 1.2 - 0.7 * y / Ht; for (const [a, b, c2, d2] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) P.beam([a * e, y, b * e], [c2 * (e - 0.15), y + 1.4, d2 * (e - 0.15)], 0.04, '#2a2c2a'); }
      P.box(1.8, 0.15, 1.8, 0, Ht, 0, '#3a3c3a'); P.add(new THREE.CylinderGeometry(0.5, 0.4, 0.8, 14).rotateX(Math.PI / 2 - 0.3), '#3a3c3a', 0, Ht + 0.8, 0.2); P.add(new THREE.CylinderGeometry(0.46, 0.46, 0.04, 14).rotateX(Math.PI / 2 - 0.3), '#fff4c8', 0, Ht + 0.92, 0.62);
      height = Ht + 1.4; break; }
    case 'tcars': {   // ж/д цистерны (вдоль x): рельсы и шпалы, на каждой — котёл с красным поясом, колпак-горловина с площадкой, рама, тележки
      const nC = Math.max(1, Math.round(w / 11)), cl = w / nC; P.use('metal'); for (const s of [-1, 1]) P.box(w + 6, 0.12, 0.12, 0, 0.12, s * 0.75, '#5b5550'); P.use('wood'); for (let x = -w / 2 - 3; x < w / 2 + 3; x += 0.8) P.box(0.25, 0.1, 2.4, x, 0, 0, '#3a2e24');
      P.use('metal'); for (let i = 0; i < nC; i++) { const x = -w / 2 + cl * (i + 0.5); P.box(cl - 0.6, 0.35, 2.2, x, 0.95, 0, '#262624'); for (const q2 of [-0.32, 0.32]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 12).rotateX(Math.PI / 2), '#1a1a1a', x + q2 * cl, 0.5, s * 0.8);
        P.add(new THREE.CylinderGeometry(1.35, 1.35, cl - 1.4, 20).rotateZ(Math.PI / 2), '#b8b6ae', x, 2.65, 0); for (const s of [-1, 1]) P.add(new THREE.SphereGeometry(1.35, 16, 8, 0, Math.PI).rotateY(s * Math.PI / 2).scale(0.35, 1, 1), '#aeaca4', x + s * (cl / 2 - 0.7), 2.65, 0);
        P.add(new THREE.CylinderGeometry(1.37, 1.37, cl * 0.45, 20).rotateZ(Math.PI / 2), '#a02a22', x, 2.65, 0); P.cyl(0.45, 0.55, x, 3.9, 0, '#8a8882', 12); P.box(1.8, 0.06, 1.2, x, 4.0, 0, '#c8a020');
        for (const s of [-1, 1]) P.box(0.05, 0.6, 1.2, x + s * 0.9, 4.0, 0, '#c8a020'); P.beam([x + 1.2, 1.0, 1.2], [x + 1.2, 4.0, 0.6], 0.04, '#c8a020'); }
      height = 4.6; break; }
    case 'otanker': {   // нефтяной танкер у пирса (нос — +x): чёрный корпус, красное днище у воды, ржаво-красная палуба, трубопроводы и коллектор, белая надстройка с огнями на корме, труба, мачты
      const L = w, Wd = d, Hh = 6.2; P.use('rust'); P.box(L - 6, Hh, Wd, -3, -2.5, 0, '#1e2024'); P.box(L - 6, 1.0, Wd + 0.04, -3, -2.5, 0, '#7a2a22');
      const g = new THREE.BufferGeometry(), bx = L / 2 - 6, tip = L / 2, yb = -2.5, yt = yb + Hh, hw2 = Wd / 2; g.setAttribute('position', new THREE.Float32BufferAttribute([bx, yb, -hw2, tip, yb + 1.2, 0, bx, yb, hw2, bx, yt, -hw2, tip, yt + 0.4, 0, bx, yt, hw2,
        bx, yb, -hw2, bx, yt, -hw2, tip, yt + 0.4, 0, bx, yb, -hw2, tip, yt + 0.4, 0, tip, yb + 1.2, 0, bx, yb, hw2, tip, yb + 1.2, 0, tip, yt + 0.4, 0, bx, yb, hw2, tip, yt + 0.4, 0, bx, yt, hw2, bx, yt, -hw2, bx, yt, hw2, tip, yt + 0.4, 0], 3)); g.computeVertexNormals(); P.add(g, '#1e2024', 0, 0, 0);
      P.box(L - 6.4, 0.1, Wd - 0.4, -3, yt, 0, '#7a3a2e'); P.use('metal'); for (const z of [-0.8, 0.8]) P.add(new THREE.CylinderGeometry(0.28, 0.28, L - 22, 10).rotateZ(Math.PI / 2), '#8a8a86', 4, yt + 0.6, z);
      for (let x = -L / 2 + 16; x < L / 2 - 6; x += 5) { P.box(0.2, 0.6, 2.4, x, yt, 0, '#5a5a56'); P.cyl(0.5, 0.25, x, yt + 0.1, -2.6, '#2e5a8a', 10); }
      for (let k = 0; k < 4; k++) P.box(0.25, 1.4, 0.25, -2 + k * 2.2, yt, hw2 - 0.6, '#c8a020'); P.box(9, 0.12, 0.12, 1.3, yt + 1.4, hw2 - 0.6, '#c8a020');
      for (const s of [-1, 1]) for (let x = -L / 2 + 2; x < L / 2 - 4; x += 1.6) P.box(0.05, 0.9, 0.05, x, yt, s * (hw2 - 0.1), '#c8c4b8');
      P.use('plaster'); const ax = -L / 2 + 6; P.box(9, 9, Wd - 1, ax, yt, 0, '#e8e6e0'); P.box(10, 0.4, Wd + 0.6, ax, yt + 6.4, 0, '#d8d6d0'); P.box(6.5, 2.4, Wd - 2.5, ax, yt + 9, 0, '#e8e6e0');
      for (const yy of [2.2, 4.6, 7.2, 9.9]) for (let z = -hw2 + 1.5; z < hw2 - 1; z += 1.3) P.box(0.06, 0.7, 0.8, ax + (yy > 9 ? 3.3 : 4.53), yt + yy, z, '#ffd890');
      P.use('metal'); P.box(2.2, 4, 2.6, ax - 3.2, yt + 9, 0, '#2a2a2a'); P.box(2.3, 0.9, 2.7, ax - 3.2, yt + 11.2, 0, '#a02a22'); P.beam([ax + 1, yt + 11.4, 0], [ax + 1, yt + 16, 0], 0.08, '#d8d6d0'); P.beam([L / 2 - 8, yt, 0], [L / 2 - 8, yt + 8, 0], 0.08, '#d8d6d0');
      height = yt + 12; break; }
    case 'aplinth': {   // якорь-памятник: восьмигранный гранитный постамент в две ступени, камень, большой адмиралтейский якорь с цепью
      const r = o.r; P.use('rock'); P.add(new THREE.CylinderGeometry(r, r + 0.2, 0.5, 8), '#8e8a80', 0, 0.25, 0, 0, Math.PI / 8, 0); P.add(new THREE.CylinderGeometry(r * 0.72, r * 0.76, 0.5, 8), '#a49e92', 0, 0.75, 0, 0, Math.PI / 8, 0);
      P.rock(R, 1.6, 0.9, 1.3, 0, 1.0, 0, '#5e5c56'); P.use('metal'); const K = '#1c1e20';
      P.beam([0, 1.2, 0], [0, 5.4, 0], 0.22, K); P.box(2.6, 0.22, 0.22, 0, 4.7, 0, K); P.add(new THREE.TorusGeometry(0.45, 0.1, 8, 16), K, 0, 5.85, 0);
      const arc = new THREE.TorusGeometry(1.5, 0.2, 8, 20, Math.PI); arc.rotateZ(Math.PI); P.add(arc, K, 0, 2.6, 0); for (const s of [-1, 1]) P.add(new THREE.ConeGeometry(0.42, 0.9, 4), K, s * 1.5, 2.95, 0, 0, 0, -s * 0.5);
      for (let k = 0; k < 9; k++) P.add(new THREE.TorusGeometry(0.2, 0.06, 6, 10), K, 0.4 + k * 0.28, 5.6 - k * 0.5, 0.2 + (k % 2) * 0.05, k % 2 ? Math.PI / 2 : 0, 0, 0);
      height = 6; break; }
    case 'cruiser': {   // флагманский крейсер (нос — +x): высокий борт с красной ватерлинией, палуба, две башни главного калибра со спаренными стволами, надстройка-ярусы с мостиком и огнями, две трубы, мачты, зенитки, иллюминаторы
      const L = w, Wd = d, G = '#3c434c', G2 = '#2e333a', Hd = 4.4; P.use('metal'); P.box(L, 1.0, Wd * 0.92, 0, -1.2, 0, '#7a2a24'); P.box(L, Hd + 0.2, Wd, 0, -0.2, 0, G);
      { const g = new THREE.CylinderGeometry(Wd / 2, Wd / 2 * 0.9, Hd + 1.2, 3); g.rotateY(-Math.PI / 2); g.scale(8 / (Wd * 0.43), 1, 1); P.add(g, G, L / 2 + 3.4, (Hd + 1.2) / 2 - 1.2, 0); }
      P.box(L + 5, 0.12, Wd - 0.3, 2, Hd, 0, '#6a5a4a'); for (const s of [-1, 1]) { for (let x = -L / 2; x < L / 2 + 4; x += 1.4) P.box(0.05, 1.0, 0.05, x, Hd, s * (Wd / 2 - 0.1), '#9a9ea2'); P.box(L + 4, 0.05, 0.05, 1.5, Hd + 1.0, s * (Wd / 2 - 0.1), '#9a9ea2');
        for (let x = -L / 2 + 2; x < L / 2 - 2; x += 2.2) P.cyl(0.16, 0.06, x, Hd - 1.2, s * (Wd / 2 + 0.01), '#ffd890', 8); }
      for (const [x, dir] of [[L * 0.3, 1], [L * 0.17, 1], [-L * 0.33, -1]]) { const y = Hd + (Math.abs(x - L * 0.17) < 1 ? 1.4 : 0); P.cyl(2.6, 0.6, x, y, 0, G2, 18); P.add(new THREE.BoxGeometry(5, 1.8, 4.2), G, x, y + 0.6 + 0.9, 0);
        for (const z of [-0.7, 0.7]) P.add(new THREE.CylinderGeometry(0.22, 0.3, 7, 10).rotateZ(Math.PI / 2), G2, x + dir * 5.5, y + 1.5, z); }
      P.box(16, 3.0, Wd - 2.4, 0, Hd, 0, G); P.box(12, 2.8, Wd - 3.4, 1, Hd + 3, 0, G); P.box(7, 2.4, Wd - 4.4, 2, Hd + 5.8, 0, G); P.box(7.4, 0.3, Wd - 3.6, 2, Hd + 8.2, 0, G2);
      for (const [yy, xx, ww] of [[Hd + 1.4, 8.03, Wd - 3], [Hd + 4.2, 7.03, Wd - 4], [Hd + 6.9, 5.53, Wd - 5]]) for (let z = -ww / 2 + 0.5; z < ww / 2; z += 0.9) P.box(0.06, 0.55, 0.6, xx, yy, z, '#ffd27a');
      for (const x of [-4, -10]) { P.cyl(1.4, 7.5, x, Hd, 0, '#3e4248', 14); P.cyl(1.45, 0.8, x, Hd + 6.7, 0, '#22242a', 14); }
      P.beam([3, Hd + 8.5, 0], [3, Hd + 18, 0], 0.15, G2); P.box(0.1, 0.1, 5, 3, Hd + 15, 0, G2); P.beam([-20, Hd, 0], [-20, Hd + 12, 0], 0.12, G2);
      for (const [x, z] of [[-14, 3.5], [-14, -3.5], [12, 4], [12, -4], [-24, 3], [-24, -3]]) { P.cyl(0.6, 0.6, x, Hd, z, G2, 10); P.add(new THREE.CylinderGeometry(0.08, 0.08, 2.0, 6).rotateZ(Math.PI / 2 - 0.5), '#222', x + 0.8, Hd + 1.2, z); }
      height = Hd + 18; break; }
    case 'mterm': {   // морвокзал: два этажа, светлый камень, арочные окна с тёплым светом, мансардная крыша, угловая башенка с куполом и шпилем, стеклянный козырёк над входом (+z), красные знамёна
      const Hh = 7.6, hw = w / 2, hd = d / 2, st = '#cfc2a6', dk = '#a8987c'; P.use('rock'); P.box(w, 1.0, d, 0, 0, 0, dk); P.box(w, Hh - 1, d, 0, 1, 0, st); P.box(w + 0.6, 0.4, d + 0.6, 0, 3.9, 0, dk); P.box(w + 0.8, 0.5, d + 0.8, 0, Hh, 0, dk);
      for (const sz of [-1, 1]) for (let x = -hw + 2; x < hw - 1; x += 3.2) for (const [y, hgt] of [[1.4, 2.2], [4.6, 2.2]]) { P.box(1.5, hgt, 0.06, x, y, sz * (hd + 0.04), '#ffc878'); P.add(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), '#ffc878', x, y + hgt, sz * (hd + 0.05)); P.box(1.8, 0.18, 0.2, x, y - 0.18, sz * (hd + 0.1), dk); }
      P.use('concrete'); P.add(new THREE.CylinderGeometry(0.1, hd + 0.4, 3.6, 4, 1).rotateY(Math.PI / 4).scale((hw + 0.4) / (hd + 0.4), 1, 1), '#4a5058', 0, Hh + 0.5 + 1.8, 0);
      P.use('rock'); const tx = hw - 3.5, tz = hd - 3.5; P.box(5, 4, 5, tx, Hh, tz, st); for (const [a, b] of [[0, 2.53], [2.53, 0], [0, -2.53], [-2.53, 0]]) P.box(Math.abs(b) > 0 ? 1.2 : 0.06, 1.8, Math.abs(a) > 0 ? 1.2 : 0.06, tx + a, Hh + 1.2, tz + b, '#ffc878');
      P.use('metal'); P.add(new THREE.SphereGeometry(2.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#3e4a58', tx, Hh + 4, tz); P.beam([tx, Hh + 6.5, tz], [tx, Hh + 9, tz], 0.08, '#c8a040');
      P.box(7, 0.15, 4, 0, 3.4, hd + 2, '#8ab0c8'); for (const s of [-1, 1]) P.beam([s * 3.2, 0, hd + 3.8], [s * 3.2, 3.4, hd + 3.8], 0.08, '#2a2c2e'); P.box(7.2, 0.12, 0.12, 0, 3.4, hd + 3.9, '#2a2c2e');
      P.use('canvas'); for (const x of [-hw * 0.55, hw * 0.1]) { P.box(1.2, 4.2, 0.06, x, 2.4, hd + 0.12, '#8a1c1c'); P.box(0.5, 0.5, 0.07, x, 4.6, hd + 0.13, '#d8b040'); }
      height = Hh + 9; break; }
    case 'cblock': {   // городской дом в 5 этажей вдоль улицы (фасад — +z): st 0 — сталинка (бежевый камень, пилястры, карнизы, балконы), st 1 — современный (серый, ленточное остекление);
      // первый этаж — витрины (часть разбита) с маркизами, крыша скатная с трубами / плоская с парапетом
      const Hh = 16, hw = w / 2, hd = d / 2, S = o.st, rr = rng(((o.x * 9 + o.z * 5) | 0) + (o.sh | 0)), wall = S ? '#8a8e92' : ['#c8b48e', '#bfa883', '#cdb996'][(o.sh | 0) % 3], dk = S ? '#5e6266' : '#9a8664';
      P.use(S ? 'concrete' : 'plaster'); P.box(w, Hh, d, 0, 0, 0, wall); P.box(w + 0.2, 3.6, d + 0.2, 0, 0, 0, dk);
      for (const sz of [-1, 1]) { for (let x = -hw + 1.6; x < hw - 1; x += 3.4) { const br = rr() < 0.35; P.box(2.6, 2.4, 0.06, x, 0.5, sz * (hd + 0.12), br ? '#1a1c1e' : '#4a6a7a'); if (br) for (let j = 0; j < 3; j++) P.box(0.3 + rr() * 0.5, 0.04, 0.3 + rr() * 0.4, x + (rr() - 0.5) * 2, 0.02, sz * (hd + 0.8 + rr() * 1.2), '#8ab0c0');
          if (sz > 0 && (x / 3.4 | 0) % 2 === 0) { P.use('canvas'); P.add(new THREE.BoxGeometry(3.0, 0.08, 1.4), (o.sh | 0) % 2 ? '#8a2a22' : '#2a5a3a', x, 3.0, hd + 0.75, -0.35, 0, 0); P.use(S ? 'concrete' : 'plaster'); } }
        for (let f = 1; f < 5; f++) for (let x = -hw + 1.4; x < hw - 0.8; x += S ? 2.0 : 2.4) { const lit = rr() < 0.12, bk = rr() < 0.15; P.box(S ? 1.7 : 1.1, S ? 2.0 : 1.7, 0.06, x, f * 3.2 + 0.6, sz * (hd + 0.04), bk ? '#141618' : lit ? '#c8b080' : S ? '#5a7a8a' : '#3a4a54');
          if (!S) { P.box(1.4, 0.16, 0.2, x, f * 3.2 + 0.45, sz * (hd + 0.1), dk); if (sz > 0 && f > 1 && ((x / 2.4 | 0) + f) % 3 === 0) { P.box(1.8, 0.12, 0.8, x, f * 3.2 + 0.3, hd + 0.4, dk); for (const s2 of [-1, 1]) P.box(0.05, 0.8, 0.8, x + s2 * 0.88, f * 3.2 + 0.42, hd + 0.4, '#3a3a38'); P.box(1.8, 0.05, 0.05, x, f * 3.2 + 1.2, hd + 0.8, '#3a3a38'); } } }
        if (!S) for (let x = -hw + 0.2; x <= hw; x += 4.8) P.box(0.5, Hh - 3.6, 0.2, x, 3.6, sz * (hd + 0.1), dk); for (const y of [3.6, Hh - 0.4]) P.box(w + 0.3, 0.4, 0.5, 0, y, sz * (hd + 0.1), dk); }
      if (S) { P.box(w + 0.2, 1.0, d + 0.2, 0, Hh, 0, '#6a6e72'); P.use('metal'); for (let k = 0; k < 3; k++) P.box(1.6, 1.0, 1.2, -hw + 3 + k * hw * 0.8, Hh + 1, (rr() - 0.5) * d * 0.5, '#9a9ea2'); }
      else { P.use('metal'); P.add(new THREE.CylinderGeometry(0.1, hd + 0.4, 3.4, 4, 1).rotateY(Math.PI / 4).scale((hw + 0.4) / (hd + 0.4), 1, 1), '#5a5e62', 0, Hh + 1.7, 0); P.use('brick'); for (let k = 0; k < 3; k++) P.box(0.8, 2.6, 0.8, -hw + 3 + k * hw * 0.8, Hh + 1, (rr() - 0.5) * 3, '#8a5a44'); }
      height = Hh + 3; break; }
    case 'ybus': {   // жёлтый городской автобус (перед — +x); side — опрокинут на бок (крыша к −z)
      const L = w, Y = o.burnt ? '#3a2c22' : '#d8a820', Hb = 2.9; P.use(o.burnt ? 'rust' : 'metal');
      const A = (geo, col, x, y, z) => { geo.translate(x, y, z); if (o.side) { geo.rotateX(Math.PI / 2); geo.translate(0, 1.27, -1.5); } P.add(geo, col, 0, 0, 0); };
      const bx = (a, b, c, x, y, z, col) => A(new THREE.BoxGeometry(a, b, c).translate(0, b / 2, 0), col, x, y, z);
      bx(L, Hb - 0.4, 2.5, 0, 0.5, 0, Y); bx(L - 0.6, 0.9, 2.52, 0, 1.6, 0, '#2a3038'); bx(L, 0.12, 2.4, 0, Hb + 0.1, 0, '#c89818'); bx(0.06, 1.2, 2.0, L / 2 + 0.02, 1.4, 0, '#3a4a54'); bx(L + 0.1, 0.3, 2.55, 0, 0.5, 0, '#5a5048');
      P.use('rubber'); for (const x of [L / 2 - 2, -L / 2 + 2.6]) for (const s of [-1, 1]) A(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 12).rotateX(Math.PI / 2), '#1a1a1a', x, 0.5, s * 1.2);
      height = o.side ? 2.6 : Hb + 0.3; break; }
    case 'kiosk': {   // газетный киоск: стеклянная витрина со стеллажами, козырёк, вывеска
      P.use('metal'); P.box(w, 2.6, d, 0, 0, 0, '#3e5a6a'); P.box(w - 0.3, 1.6, 0.05, 0, 0.6, d / 2 + 0.02, '#9ab8c4'); for (let k = 0; k < 3; k++) P.box(w - 0.5, 0.04, 0.3, 0, 0.8 + k * 0.45, d / 2 - 0.2, ['#c84a3a', '#d8c040', '#4a7ac8'][k]);
      P.box(w + 0.5, 0.15, d + 0.6, 0, 2.6, 0.2, '#2a3a44'); P.box(w, 0.5, 0.06, 0, 2.75, d / 2 + 0.3, '#d8d0b0'); height = 3; break; }
    case 'billboard2': {   // рекламный щит на двух опорах: выцветший плакат, рамка
      P.use('metal'); for (const s of [-1, 1]) P.box(0.25, 5, 0.25, s * w * 0.3, 0, 0, '#3a3c3e'); P.box(w, 2.6, 0.2, 0, 5, 0, '#2a2c2e'); P.use('canvas'); P.box(w - 0.3, 2.3, 0.05, 0, 5.15, 0.12, '#b8b0a0'); P.box(w * 0.5, 1.0, 0.06, -w * 0.15, 5.6, 0.14, '#6a8aa0'); P.box(w * 0.3, 0.4, 0.06, w * 0.25, 6.4, 0.14, '#a84a3a');
      height = 7.6; break; }
    case 'mcol': {   // мраморная колонна станции: постамент, ствол с каннелюрами и трещинами, коринфская капитель, абака
      const r = o.r, Hc = 8.4; P.use('plaster'); P.box(r * 2.5, 0.7, r * 2.5, 0, 0, 0, '#a89e8a'); P.box(r * 2.2, 0.3, r * 2.2, 0, 0.7, 0, '#bcb29c'); P.cyl(r * 0.78, Hc - 1.0, 0, 1.0, 0, '#d4cab4', 16);
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; P.box(0.06, Hc - 1.4, 0.06, Math.cos(a) * r * 0.8, 1.2, Math.sin(a) * r * 0.8, '#b0a68e'); }
      const rr = rng(((o.x * 5 + o.z * 3) | 0) + 1); for (let k = 0; k < 4; k++) { const a = rr() * 6.28; P.box(0.05, 0.9 + rr() * 1.6, 0.05, Math.cos(a) * r * 0.79, 1.5 + rr() * 4, Math.sin(a) * r * 0.79, '#5a5248'); }
      P.add(new THREE.CylinderGeometry(r * 1.15, r * 0.8, 0.9, 16), '#c8a868', 0, Hc + 0.05, 0); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + 0.39; P.add(new THREE.SphereGeometry(0.22, 6, 5), '#b89858', Math.cos(a) * r * 1.0, Hc - 0.1, Math.sin(a) * r * 1.0); }
      P.box(r * 2.0, 0.35, r * 2.0, 0, Hc + 0.5, 0, '#c8a868'); height = Hc + 1; break; }
    case 'stwall': {   // стена станции: бордовый цоколь, кремовая плитка с трещинами, пилястры, кабели в лотках, потёки ржавчины, карниз
      const hh = 8, hw = w / 2; P.use('plaster'); P.box(w, hh, d, 0, 0, 0, '#c4b89e'); P.box(w + 0.04, 1.3, d + 0.1, 0, 0, 0, '#6a2a24'); P.box(w + 0.1, 0.5, d + 0.4, 0, hh - 0.5, 0, '#a89c84');
      const rr = rng(((o.x * 7 + o.z * 11) | 0) + 2);
      for (const sz of [-1, 1]) { for (let x = -hw + 3; x < hw - 1; x += 6) P.box(0.9, hh - 1.3, 0.25, x, 1.3, sz * (d / 2 + 0.1), '#b2a68c');
        P.use('metal'); for (let k = 0; k < 4; k++) P.box(w, 0.09, 0.09, 0, 3.9 + k * 0.22, sz * (d / 2 + 0.12 + (k % 2) * 0.06), k === 2 ? '#3a2a20' : '#141414'); P.box(w, 0.06, 0.32, 0, 3.8, sz * (d / 2 + 0.16), '#3a3c3e'); P.use('plaster');
        for (let k = 0; k < Math.max(2, w / 5 | 0); k++) { const x = -hw + 1 + rr() * (w - 2); P.box(0.3 + rr() * 0.4, 1.4 + rr() * 2.2, 0.03, x, 1.4 + rr() * 2, sz * (d / 2 + 0.03), rr() < 0.5 ? '#7a5a3a' : '#5a5a3e'); }
        for (let k = 0; k < Math.max(2, w / 6 | 0); k++) P.box(0.04, 1 + rr() * 2, 0.03, -hw + rr() * w, 4.5 + rr() * 2, sz * (d / 2 + 0.03), '#4a4238'); }
      height = hh; break; }
    case 'ttube': {   // тоннель в толще (вдоль x): стенки из блоков, свод, засыпка до верха массива, портал-арка на торце f (±1), тьма внутри
      const H0 = 4.4, r = d / 2, f = o.f || 1, fx = f * w / 2; P.use('rock'); for (const s of [-1, 1]) P.box(w, H0, 0.8, 0, 0, s * (r + 0.3), '#3a3632');
      P.box(w - 0.4, 12 - H0, d + 1.4, -f * 0.2, H0, 0, '#0c0b0a'); const vg = new THREE.CylinderGeometry(r + 0.6, r + 0.6, w, 18, 1, false, 0, Math.PI); vg.rotateZ(Math.PI / 2); P.add(vg, '#2a2724', 0, H0, 0);
      if (!o.open) P.box(0.3, H0, d, -f * (w / 2 - 6), 0, 0, '#050505');
      P.use('concrete'); const Hs = 3.0, Wd = d / 2 + 1.4, sh = new THREE.Shape(); sh.moveTo(-Wd, -0.3); sh.lineTo(Wd, -0.3); sh.lineTo(Wd, 12); sh.lineTo(-Wd, 12); sh.lineTo(-Wd, -0.3); const hl = new THREE.Path(); hl.moveTo(-r, 0.05); hl.lineTo(-r, Hs); hl.absarc(0, Hs, r, Math.PI, 0, true); hl.lineTo(r, 0.05); hl.lineTo(-r, 0.05); sh.holes.push(hl); const pg = new THREE.ExtrudeGeometry(sh, { depth: 1.0, bevelEnabled: false, curveSegments: 16 }); pg.translate(0, 0, -0.5); pg.rotateY(Math.PI / 2); P.add(pg, '#7e7464', fx, 0, 0); const rs = new THREE.Shape(); rs.absarc(0, Hs, r + 0.6, 0, Math.PI, false); rs.lineTo(-r, Hs); rs.absarc(0, Hs, r, Math.PI, 0, true); rs.lineTo(r + 0.6, Hs); const rg2 = new THREE.ExtrudeGeometry(rs, { depth: 0.4, bevelEnabled: false, curveSegments: 16 }); rg2.rotateY(Math.PI / 2); P.add(rg2, '#a49a88', fx + f * 0.5 + (f < 0 ? -0.4 : 0), 0, 0); for (const z of [-1, 1]) P.box(0.4, Hs, 0.6, fx + f * 0.7, 0, z * (r + 0.3), '#a49a88'); P.box(0.6, 0.9, 0.9, fx + f * 0.7, Hs + r - 0.1, 0, '#b8ae9a'); P.use('metal'); for (const s of [-1, 1]) { P.box(0.3, 0.5, 0.3, fx + f * 0.65, H0 - 0.6, s * (r + 1.2), '#2a2a2a'); P.box(0.22, 0.3, 0.06, fx + f * 0.82, H0 - 0.5, s * (r + 1.2), '#ffd890'); } P.box(0.06, 0.4, d * 0.9, fx + f * 0.3, H0 + r + 1.6, 0, '#1a1a1a'); height = 0; break; }
    case 'escal': {   // застывший эскалатор (подъём к +x): две ленты ступеней, разделитель с лампами, балюстрады с поручнями, площадки
      const Hm = 6.2, L = w, hw = d / 2, N = Math.round(L / 0.55), sl = Math.atan2(Hm, L - 3); P.use('metal');
      for (const lane of [-1, 1]) for (let i = 0; i < N; i++) { const t = i / (N - 1), x = -L / 2 + 1.5 + t * (L - 3), y = t * Hm; P.box(L / N + 0.02, Math.max(0.2, y + 0.2), hw - 0.6, x, 0, lane * hw / 2, i % 2 ? '#4a4a48' : '#565654'); }
      P.box(2.2, Hm + 0.2, d, L / 2 - 1.1, 0, 0, '#5a5650'); P.box(1.5, 0.2, d, -L / 2 + 0.75, 0, 0, '#4a4a48');
      for (const z of [-hw, 0, hw]) { const g = new THREE.BoxGeometry(Math.hypot(L - 3, Hm), 1.1, z === 0 ? 0.5 : 0.3); g.rotateZ(sl); P.add(g, '#6a5e4e', 0, Hm / 2 + 0.6, z); const g2 = new THREE.BoxGeometry(Math.hypot(L - 3, Hm), 0.12, z === 0 ? 0.6 : 0.4); g2.rotateZ(sl); P.add(g2, '#141414', 0, Hm / 2 + 1.2, z); }
      height = Hm + 1; break; }
    case 'mcar': {   // брошенный вагон метро (вдоль x): ржавый кузов, полоса, ряд окон (часть выбита), двери, торцы с фарами, крыша-свод, тележки
      const L = w, hw = d / 2, rr = rng(((o.x * 3 + o.z * 13) | 0) + 4); P.use('rust'); P.box(L, 2.6, d, 0, 0.7, 0, '#6e4a32'); P.box(L + 0.02, 0.35, d + 0.02, 0, 1.4, 0, '#4e5a48');
      const rg = new THREE.CylinderGeometry(hw, hw, L, 14, 1, false, 0, Math.PI); rg.rotateZ(Math.PI / 2); rg.scale(1, 0.35, 1); P.add(rg, '#5e4030', 0, 3.3, 0);
      for (const sz of [-1, 1]) for (let x = -L / 2 + 1.2; x < L / 2 - 0.8; x += 1.6) { const dr = Math.abs(((x + L / 2) % 5) - 2.5) < 0.5; P.box(dr ? 1.1 : 1.2, dr ? 2.2 : 0.9, 0.05, x, dr ? 0.75 : 2.0, sz * (hw + 0.02), dr ? '#3e3428' : rr() < 0.3 ? '#0e0e0e' : '#2a3a40'); }
      for (const sx of [-1, 1]) { P.box(0.05, 1.0, d - 0.6, sx * (L / 2 + 0.02), 1.9, 0, '#1a2228'); for (const sz of [-1, 1]) P.box(0.06, 0.18, 0.3, sx * (L / 2 + 0.03), 1.0, sz * 0.9, '#d8c890'); }
      P.use('metal'); for (const x of [-L / 2 + 3, L / 2 - 3]) P.box(2.6, 0.6, d - 0.4, x, 0.1, 0, '#2a2624'); height = 4; break; }
    case 'gtwin': {   // башня-близнец: каменный подиум с витринами и пилонами, стеклянный ствол в каменной сетке, межэтажные пояса, отблески заката, выбитые панели, венец
      const Ht = 74, hw = w / 2, hd = d / 2, rr = rng(((o.x * 7 + o.z * 3) | 0) + (o.sh | 0)), ST = '#c4ae92';
      P.use('concrete'); P.box(w, 9, d, 0, 0, 0, ST); P.box(w + 0.4, 0.6, d + 0.4, 0, 9, 0, '#a8947a');
      for (const sz of [-1, 1]) { P.box(w - 1.2, 6.2, 0.08, 0, 0.6, sz * (hd + 0.02), '#2e3a44'); for (let x = -hw + 0.6; x <= hw; x += 3.6) P.box(0.9, 8.4, 0.5, x, 0, sz * (hd + 0.1), ST); }
      P.use('metal'); P.box(w - 1, Ht - 10, d - 1, 0, 9.6, 0, '#41525f');
      for (let y = 9.6; y < Ht; y += 3.6) P.box(w - 0.6, 0.4, d - 0.6, 0, y, 0, '#b4a088');
      P.use('concrete'); for (const sz of [-1, 1]) for (let x = -hw + 0.5; x <= hw - 0.4; x += 3.0) P.box(0.45, Ht - 10, 0.35, x, 9.6, sz * (hd - 0.4), '#b8a48a');
      for (const sx of [-1, 1]) for (let z = -hd + 0.5; z <= hd - 0.4; z += 3.0) P.box(0.35, Ht - 10, 0.45, sx * (hw - 0.4), 9.6, z, '#b8a48a');
      P.use('metal'); for (let k = 0; k < 70; k++) { const sz = rr() < 0.75 ? 1 : -1, x = -hw + 1.5 + rr() * (w - 3), y = 10 + rr() * (Ht - 14), c = rr(); P.box(2.6, 3.2, 0.06, x, y, sz * (hd - 0.48), c < 0.5 ? '#c8885a' : c < 0.75 ? '#e0aa70' : c < 0.9 ? '#6a7a88' : '#121416'); }
      for (let k = 0; k < 4; k++) P.box(3 + rr() * 3, 2.5 + rr() * 3, 0.1, -hw + 3 + rr() * (w - 6), 11 + rr() * 14, hd - 0.42, '#0c0d0e');
      P.use('concrete'); P.box(w + 0.4, 2.2, d + 0.4, 0, Ht, 0, ST); P.box(w * 0.5, 3, d * 0.5, 0, Ht + 2.2, 0, '#9a8a74'); height = Ht + 5; break; }
    case 'lobby': {   // вестибюль между башнями: стеклянный объём в сетке импостов, тёплый свет внутри, две вращающиеся двери, стеклянный козырёк на колоннах (часть стёкол выбита)
      const Hl = 8, hw = w / 2, hd = d / 2; P.use('concrete'); P.box(w, 0.5, d, 0, 0, 0, '#a89a86'); P.use('metal'); P.box(w - 0.4, Hl, d - 0.4, 0, 0.5, 0, '#2a3440'); P.box(w - 1.2, 5, 0.05, 0, 0.6, hd - 0.18, '#d8a060');
      for (let x = -hw + 0.2; x <= hw; x += 2.2) P.box(0.16, Hl, 0.2, x, 0.5, hd - 0.1, '#8a7a62'); for (const y of [3.4, 6.0, Hl + 0.4]) P.box(w, 0.18, 0.22, 0, y, hd - 0.1, '#8a7a62');
      for (const sx of [-3.6, 3.6]) { P.add(new THREE.CylinderGeometry(1.5, 1.5, 3.0, 20), '#7a8e98', sx, 2.0, hd + 0.6); P.add(new THREE.CylinderGeometry(1.65, 1.65, 0.35, 20), '#b8903a', sx, 3.65, hd + 0.6); for (let k = 0; k < 4; k++) { const g = new THREE.BoxGeometry(2.9, 2.8, 0.05); g.rotateY(k * Math.PI / 4 + 0.3); P.add(g, '#6a7a80', sx, 1.95, hd + 0.6); } }
      const cz = hd + 4.2; P.box(w + 3, 0.25, 7.8, 0, 6.6, cz, '#7a9aa8'); for (let x = -hw - 1.5; x <= hw + 1.6; x += 2.0) P.box(0.12, 0.35, 7.8, x, 6.62, cz, '#6a5e4e'); for (let z = -3.6; z <= 3.7; z += 1.8) P.box(w + 3, 0.35, 0.12, 0, 6.62, cz + z, '#6a5e4e');
      const rr = rng(((o.x * 3 + o.z * 7) | 0) + 1); for (let k = 0; k < 5; k++) P.box(1.6, 0.3, 1.4, -hw + rr() * w, 6.7, cz - 3 + rr() * 6, '#1a1c1e');
      for (const sx of [-1, 1]) for (const z of [cz + 3.6]) P.box(0.5, 6.6, 0.5, sx * (hw + 0.8), 0, z, '#8a8070'); height = Hl + 0.5; break; }
    case 'fountain': {   // фонтан площади: каменная чаша с водой, трёхъярусная вазa, струи; часть борта разбита
      const r = o.r, rr = rng(((o.x * 5 + o.z * 11) | 0) + 3); P.use('concrete'); P.cyl(r, 0.85, 0, 0, 0, '#b4a48c', 28); P.cyl(r + 0.25, 0.18, 0, 0.82, 0, '#c8b89e', 28);
      P.use('metal'); P.cyl(r - 0.45, 0.06, 0, 0.98, 0, '#4a7a88', 28); P.use('concrete'); P.cyl(r * 0.18, 1.7, 0, 0.7, 0, '#b8a890', 12); P.cyl(r * 0.42, 0.35, 0, 2.2, 0, '#c4b49a', 20); P.use('metal'); P.cyl(r * 0.36, 0.05, 0, 2.56, 0, '#5a8a98', 20);
      P.use('concrete'); P.cyl(r * 0.1, 1.0, 0, 2.5, 0, '#b8a890', 10); P.cyl(r * 0.22, 0.25, 0, 3.4, 0, '#c4b49a', 14); P.use('metal'); P.cyl(r * 0.18, 0.05, 0, 3.66, 0, '#5a8a98', 14); P.cyl(0.08, 2.2, 0, 3.6, 0, '#e4f0f4', 6);
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; P.cyl(0.05, 1.1, Math.cos(a) * r * 0.62, 0.98, Math.sin(a) * r * 0.62, '#dcecf0', 5); }
      P.use('concrete'); for (let k = 0; k < 5; k++) { const a = 2.2 + rr() * 1.4; P.rock(rr, 0.9 + rr() * 0.6, 0.5, 0.7, Math.cos(a) * (r + 0.8 + rr()), 0.2, Math.sin(a) * (r + 0.8 + rr()), '#a8987e'); }
      height = 1.0; break; }
    case 'planter': {   // бетонная клумба-барьер: треснувший короб, земля, кусты и цветы
      const rr = rng(((o.x * 9 + o.z * 5) | 0) + 2); P.use('concrete'); P.box(w, 1.0, d, 0, 0, 0, '#aa9e8a'); P.box(w - 0.4, 0.05, d - 0.4, 0, 1.0, 0, '#4a3a2a');
      for (let k = 0; k < 3; k++) P.box(0.05, 0.6, 0.05, -w / 2 + rr() * w, 0.2, d / 2 + 0.01, '#5a5248');
      P.use('foliage'); for (let k = 0; k < Math.round(w * 1.2); k++) P.add(new THREE.IcosahedronGeometry(0.35 + rr() * 0.35, 0), ['#4e6a2a', '#5a7a32', '#7a5a8a', '#46622a', '#a86a4a'][k % 5], -w / 2 + 0.5 + rr() * (w - 1), 1.25 + rr() * 0.3, (rr() - 0.5) * (d - 0.8));
      height = 1.0; break; }
    case 'upass': {   // вход в подземный переход: гранитные стенки с перилами, лестница вниз (−z → +z), тёмный зев с лампами
      P.use('concrete'); for (const sx of [-1, 1]) P.box(0.6, 1.0, d, sx * (w / 2 - 0.3), 0, 0, '#9a8e7a'); P.box(w, 1.0, 0.6, 0, 0, -d / 2 + 0.3, '#9a8e7a');
      P.box(w - 1.2, 0.04, d - 0.6, 0, 0.0, 0.3, '#0e0e0e'); for (let k = 0; k < 7; k++) P.box(w - 1.4, 0.05, 0.35, 0, 0.03, -d / 2 + 1.2 + k * 0.8, k % 2 ? '#3a3632' : '#4a4640');
      P.box(w - 1.2, 2.4, 0.3, 0, -0.4, d / 2 - 0.2, '#6a6258'); P.box(w - 4, 0.15, 0.1, 0, 1.6, d / 2 - 0.4, '#ffd890');
      P.use('metal'); for (const sx of [-1, 1]) { P.box(0.08, 0.08, d, sx * (w / 2 - 0.3), 2.0, 0, '#2a2a2a'); for (let z = -d / 2 + 0.4; z < d / 2; z += 1.2) P.box(0.06, 1.0, 0.06, sx * (w / 2 - 0.3), 1.0, z, '#2a2a2a'); } P.box(w, 0.08, 0.08, 0, 2.0, -d / 2 + 0.3, '#2a2a2a');
      height = 1.1; break; }
    case 'slabs': {   // обломки фасада, рухнувшие с башни: наклонные бетонные плиты с арматурой, стеклянная крошка
      const rr = rng(((o.x * 3 + o.z * 5) | 0) + 6); P.use('concrete');
      for (let k = 0; k < 5; k++) { const g = new THREE.BoxGeometry(w * (0.35 + rr() * 0.3), 0.4, d * (0.4 + rr() * 0.3)); g.rotateX((rr() - 0.5) * 0.9); g.rotateZ((rr() - 0.5) * 1.0); g.rotateY(rr() * 3); P.add(g, k % 2 ? '#a8988a' : '#b8a690', (rr() - 0.5) * w * 0.6, 0.4 + rr() * 1.0, (rr() - 0.5) * d * 0.6); }
      P.use('metal'); for (let k = 0; k < 5; k++) P.beam([(rr() - 0.5) * w * 0.5, 0.6, (rr() - 0.5) * d * 0.5], [(rr() - 0.5) * w * 0.7, 1.6 + rr(), (rr() - 0.5) * d * 0.7], 0.03, '#5a3a28');
      for (let k = 0; k < 8; k++) P.box(0.4 + rr() * 0.4, 0.03, 0.3 + rr() * 0.3, (rr() - 0.5) * w * 1.2, 0.02, (rr() - 0.5) * d * 1.2, '#8ab0c0'); height = 1.6; break; }
    case 'xwall': {   // расстрельная стена (+z — к площади): бетонные панели со швами, густые выщербины от пуль внизу, потёки, парапет, колючка поверху
      const hh = 9, hw = w / 2, rr = rng(((o.x * 13 + o.z * 7) | 0) + 5); P.use('concrete'); P.box(w, hh, d, 0, 0, 0, '#8a8a86'); P.box(w + 0.05, 0.4, d + 0.3, 0, hh, 0, '#7a7a76');
      for (let x = -hw; x < hw; x += 4) P.box(0.08, hh, 0.04, x, 0, d / 2 + 0.01, '#5e5e5a');
      for (let k = 0; k < 46; k++) { const y = 0.8 + Math.pow(rr(), 1.6) * 5, s = 0.1 + rr() * 0.28; P.box(s, s, 0.04, -hw + rr() * w, y, d / 2 + 0.02, rr() < 0.7 ? '#3e3e3a' : '#5a5a56'); }
      for (let k = 0; k < 2; k++) P.box(0.3 + rr() * 0.5, 1 + rr() * 2, 0.03, -hw + rr() * w, hh - 3 - rr() * 2, d / 2 + 0.02, '#7a7a72');
      P.use('metal'); for (let x = -hw + 0.5; x < hw; x += 2) { P.box(0.06, 1.0, 0.06, x, hh + 0.4, 0, '#3a3a38'); P.box(0.06, 0.06, 0.9, x, hh + 1.2, 0, '#3a3a38'); }
      for (let k = 0; k < 3; k++) P.beam([-hw, hh + 0.7 + k * 0.25, -0.3 + k * 0.3], [hw, hh + 0.7 + k * 0.25, -0.3 + k * 0.3], 0.02, '#2a2a28'); height = hh; break; }
    case 'gallows': {   // эшафот: дощатый помост на столбах, юбка из досок, лестница спереди, П-образная рама с перекладиной
      const Hd = 1.6, hw = w / 2, hd = d / 2; P.use('wood'); for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.box(0.3, Hd, 0.3, sx * (hw - 0.3), 0, sz * (hd - 0.3), '#4a3624');
      P.box(w, 0.2, d, 0, Hd, 0, '#6a4c32'); for (let x = -hw + 0.3; x < hw; x += 0.6) P.box(0.04, 0.02, d, x, Hd + 0.2, 0, '#4a3624'); P.box(w, Hd - 0.2, 0.08, 0, 0.1, hd, '#5a4028'); P.box(w, Hd - 0.2, 0.08, 0, 0.1, -hd, '#5a4028');
      for (let i = 0; i < 6; i++) P.box(2.6, (i + 1) * Hd / 6, 0.4, 0, 0, hd + 2.4 - i * 0.4, '#5e4630'); for (const sx of [-1, 1]) P.box(0.12, 0.9, 2.6, sx * 1.35, Hd, hd + 1.2, '#4a3624');
      for (const sx of [-1.9, 1.9]) P.box(0.3, 4.6, 0.3, sx, Hd + 0.2, -hd + 1.2, '#4a3624'); P.box(4.6, 0.32, 0.32, 0, Hd + 4.8, -hd + 1.2, '#4a3624');
      for (const sx of [-1, 1]) { const g = new THREE.BoxGeometry(1.4, 0.2, 0.2); g.rotateZ(sx * 0.785); P.add(g, '#4a3624', sx * 1.4, Hd + 4.3, -hd + 1.2); } height = Hd + 0.2; break; }
    case 'tribune': {   // правительственная трибуна: помост с красной драпировкой и золотым венком, задник, навес, рупоры на столбах
      const hw = w / 2, hd = d / 2; P.use('canvas'); P.box(w, 1.8, d, 0, 0, 0, '#8a1c1c'); for (let x = -hw + 0.4; x < hw; x += 0.8) P.box(0.08, 1.7, 0.05, x, 0.05, hd + 0.02, '#6a1414');
      P.use('wood'); P.box(w + 0.2, 0.15, d + 0.2, 0, 1.8, 0, '#4a3a2c'); P.use('canvas'); P.box(w, 3.4, 0.3, 0, 1.95, -hd + 0.15, '#9a2020'); P.box(w + 0.8, 0.2, d * 0.6, 0, 5.35, -hd + d * 0.3, '#7a1818'); P.box(w + 0.8, 0.5, 0.1, 0, 4.9, -hd + d * 0.6, '#c8a040');
      P.use('metal'); P.add(new THREE.TorusGeometry(0.7, 0.1, 6, 18), '#c8a040', 0, 0.95, hd + 0.08); P.add(new THREE.TorusGeometry(0.7, 0.1, 6, 18), '#c8a040', 0, 3.5, -hd + 0.32);
      for (const sx of [-1, 1]) { P.cyl(0.08, 6.4, sx * (hw + 1.0), 0, 0, '#3a3a38', 8); for (const dz of [-0.35, 0.35]) { const c = new THREE.ConeGeometry(0.32, 0.9, 10, 1, true); c.rotateX(Math.PI / 2); P.add(c, '#8a8c8e', sx * (hw + 1.0) + dz, 5.9, 0.4); } }
      P.box(w - 4, 0.9, 0.5, 0, 1.95, hd - 0.8, '#5a1212'); height = 2.2; break; }
    case 'leader': {   // памятник вождю: гранитные ступени, постамент с карнизом, красные полотнища и золотой венок, бронзовая фигура в шинели с вытянутой рукой (лицом к +z)
      const G = '#7a7a7e', G2 = '#68686c', BR = '#6e5636', B2 = '#5a4628'; P.use('rock');
      for (let i = 0; i < 4; i++) P.box(w - i * 1.6, 0.4, d - i * 1.6, 0, i * 0.4, 0, i % 2 ? G : G2);
      P.box(6.4, 0.8, 6.4, 0, 1.6, 0, G2); P.box(5.2, 6.4, 5.2, 0, 2.4, 0, G); P.box(6.0, 0.6, 6.0, 0, 8.8, 0, G2); P.box(5.4, 0.5, 5.4, 0, 9.4, 0, G);
      P.use('canvas'); for (const [x, z, ry] of [[0, 2.62, 0], [-2.62, 0, 1], [2.62, 0, 1], [0, -2.62, 0]]) for (const s of [-1.5, 1.5]) { if (ry) P.box(0.06, 4.6, 1.2, x, 3.6, s, '#8a1a1a'); else P.box(1.2, 4.6, 0.06, s, 3.6, z, '#8a1a1a'); }
      P.use('metal'); P.add(new THREE.TorusGeometry(0.9, 0.14, 6, 20), '#b8903a', 0, 6.4, 2.64);
      const Y = 9.9; P.use('metal'); P.box(2.6, 0.4, 2.0, 0, Y, 0, B2); for (const sx of [-0.5, 0.5]) P.cyl(0.32, 2.8, sx, Y + 0.4, sx * 0.3, B2, 10); for (const sx of [-0.5, 0.5]) P.box(0.55, 0.3, 0.95, sx, Y + 0.4, sx * 0.3 + 0.2, B2);
      const cg = new THREE.CylinderGeometry(0.9, 1.5, 3.2, 14, 1, true); P.add(cg, BR, 0, Y + 2.6, -0.1); P.add(new THREE.CylinderGeometry(1.0, 0.9, 1.9, 14), BR, 0, Y + 5.0, 0); P.box(2.6, 0.55, 1.2, 0, Y + 5.6, 0, B2); P.box(1.3, 1.6, 0.14, 0, Y + 4.4, 1.0, B2); for (const sx of [-1, 1]) { const lg = new THREE.BoxGeometry(0.5, 2.2, 0.1); lg.rotateZ(sx * 0.3); P.add(lg, B2, sx * 0.55, Y + 4.9, 1.0); } for (let k = 0; k < 4; k++) P.box(0.12, 0.12, 0.06, 0.2, Y + 4.0 + k * 0.4, 1.08, '#8a7040');
      P.add(new THREE.SphereGeometry(0.5, 12, 10), BR, 0, Y + 6.75, 0.05); P.cyl(0.24, 0.5, 0, Y + 6.1, 0, B2, 8); P.add(new THREE.SphereGeometry(0.5, 12, 6, 0, 6.3, 0, 1.4), B2, 0, Y + 6.85, -0.02);
      P.beam([-1.15, Y + 5.75, 0.2], [-1.9, Y + 6.6, 3.0], 0.27, BR); P.add(new THREE.SphereGeometry(0.25, 8, 6), BR, -1.95, Y + 6.65, 3.1);
      P.beam([1.15, Y + 5.75, 0], [1.45, Y + 3.7, 0.35], 0.26, BR); P.cyl(0.13, 1.0, 1.5, Y + 3.1, 0.45, '#8a7a58', 8);
      height = 12; break; }
    case 'minist': {   // министерство (+z — фасад): цоколь, колоннада из 12-метровых колонн, красные полотнища между ними, антаблемент, фронтон с венком, кровля, аттик, парадная лестница
      const hw = w / 2, hd = d / 2, Hc = 12, ST = '#8e8c88', ST2 = '#a4a29c'; P.use('concrete'); P.box(w, 2.2, d + 6, 0, 0, -3, '#7a7a76'); P.box(w, 18, d, 0, 2.2, -2, ST);
      for (let x = -hw + 2; x < hw - 1; x += 4) { P.box(1.6, 4.5, 0.08, x, 5, hd - 2 + 0.03, '#2a2e32'); P.box(1.6, 3.5, 0.08, x, 11, hd - 2 + 0.03, (((x + hw) / 4 | 0) % 3) ? '#2a2e32' : '#c8a060'); }
      for (let x = -hw + 2; x <= hw - 1.5; x += 4) { P.cyl(0.85, 0.5, x, 2.2, hd + 1.5, ST2, 14); P.cyl(0.7, Hc - 1, x, 2.7, hd + 1.5, ST2, 14); P.box(1.8, 0.6, 1.8, x, 2.2 + Hc - 0.6, hd + 1.5, ST2); }
      P.use('canvas'); for (let x = -hw + 4; x < hw - 2; x += 8) P.box(1.7, 7.5, 0.06, x, 5.5, hd + 0.4, '#8a1a1a');
      P.use('concrete'); P.box(w + 0.4, 1.8, d + 4.4, 0, 2.2 + Hc, 0, ST2); P.box(w + 0.6, 0.4, d + 4.6, 0, 4 + Hc, 0, '#7a7874');
      const pw = Math.min(26, w * 0.45), sh = new THREE.Shape(); sh.moveTo(-pw / 2, 0); sh.lineTo(pw / 2, 0); sh.lineTo(0, 4.2); sh.lineTo(-pw / 2, 0); const pg = new THREE.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: false }); P.add(pg, ST2, 0, 4.4 + Hc, hd + 1.0);
      P.use('metal'); P.add(new THREE.TorusGeometry(1.1, 0.16, 6, 20), '#b8903a', 0, 5.8 + Hc, hd + 2.3); P.use('rock'); P.box(w, 2.4, d, 0, 20.2, -2, '#5a5c60');
      P.use('concrete'); for (let i = 0; i < 8; i++) P.box(w * 0.5, 2.2 - i * 0.27, 0.8, 0, 0, hd + 3.8 + i * 0.8, i % 2 ? '#8a8884' : '#94928c'); height = 22; break; }
    case 'bigcage': {   // большая клетка: стальной каркас, прутья по четырём сторонам и решётчатый верх, дверь с замком, подстилка, спящее чудовище (mon)
      const Hc = 3.6, hw = w / 2, hd = d / 2, cl = '#3a3836'; P.use('metal'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.2, Hc, 0.2, a * hw, 0, b * hd, '#2e2c2a');
      for (const y of [0.1, Hc / 2, Hc]) for (const s of [-1, 1]) { P.box(w, 0.14, 0.16, 0, y, s * hd, cl); P.box(0.16, 0.14, d, s * hw, y, 0, cl); }
      for (let x = -hw + 0.3; x < hw; x += 0.3) for (const s of [-1, 1]) P.beam([x, 0.1, s * hd], [x, Hc, s * hd], 0.035, '#4a4642'); for (let z = -hd + 0.3; z < hd; z += 0.3) for (const s of [-1, 1]) P.beam([s * hw, 0.1, z], [s * hw, Hc, z], 0.035, '#4a4642');
      for (let x = -hw + 0.5; x < hw; x += 0.5) P.box(0.05, 0.05, d, x, Hc + 0.05, 0, '#3e3a36'); for (let z = -hd + 0.6; z < hd; z += 0.6) P.box(w, 0.05, 0.05, 0, Hc + 0.06, z, '#3e3a36');
      P.box(0.3, 0.4, 0.12, hw * 0.4, 1.6, hd + 0.08, '#2a2a2a'); P.box(0.12, 0.12, 0.06, hw * 0.4, 1.8, hd + 0.16, '#ff3a2a'); P.use('wood'); P.box(w - 0.6, 0.06, d - 0.6, 0, 0.02, 0, '#5a4a30');
      if (o.mon) { const mc = '#1e1c1a', mh = '#2a2622'; P.use('rubber'); P.add(new THREE.SphereGeometry(1.0, 12, 8).scale(2.2, 0.75, 1.1), mc, -0.2, 0.75, 0); P.add(new THREE.SphereGeometry(0.6, 10, 8).scale(1.2, 0.8, 0.9), mh, 2.0, 0.55, 0.3);
        for (let k = 0; k < 7; k++) P.add(new THREE.ConeGeometry(0.16, 0.55, 5), mh, -1.6 + k * 0.5, 1.45 - Math.abs(k - 3) * 0.08, 0); P.beam([-2.0, 0.4, 0], [-3.0, 0.15, 0.8], 0.16, mc); for (const s of [-1, 1]) P.beam([1.2, 0.3, s * 0.7], [1.8, 0.1, s * 1.2], 0.14, mc); }
      height = Hc + 0.2; break; }
    case 'lpillar': {   // колонна зала: бетон, обойма у пола, кронштейн подвесного рельса, лампа
      const Hp = o.hh || 7; P.use('concrete'); P.box(w, Hp, d, 0, 0, 0, '#5a5752'); P.box(w + 0.3, 0.8, d + 0.3, 0, 0, 0, '#4a4742'); P.box(w + 0.2, 0.3, d + 0.2, 0, Hp - 0.4, 0, '#4a4742'); P.box(w + 0.4, 0.5, d + 0.4, 0, Hp, 0, '#4e4b46');
      if (o.charge) { P.use('metal'); for (const [sx, sz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) for (const k of [-1, 1]) { const x = sx * (w / 2 + 0.12) + (sz ? k * 0.4 : 0), z = sz * (d / 2 + 0.12) + (sx ? k * 0.4 : 0); P.cyl(0.14, 0.7, x, 2.2, z, '#b02a20', 8); }   /* заряды: связки красных шашек, детонатор с лампой, провод */
        for (const [sx, sz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { P.box(0.3, 0.24, 0.3, sx * (w / 2 + 0.2), 2.95, sz * (d / 2 + 0.2), '#2a2a2a'); P.box(0.1, 0.1, 0.1, sx * (w / 2 + 0.36), 3.1, sz * (d / 2 + 0.36), '#ff3020'); } } P.use('metal'); P.box(0.4, 0.3, 0.2, 0, 3.2, d / 2 + 0.12, '#2a2a2a'); P.box(0.3, 0.2, 0.06, 0, 3.22, d / 2 + 0.23, '#ffd890'); height = o.hh || 7; break; }
    case 'gbooth': {   // будка охраны на цоколе: бетонный низ, стеклянная кабина с пультами и экранами, крыша, лестница с перилами
      P.use('concrete'); P.box(w, 1.6, d, 0, 0, 0, '#5a5752'); P.use('metal'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.14, 2.6, 0.14, a * (w / 2 - 0.1), 1.6, b * (d / 2 - 0.1), '#3a3e42');
      for (const s of [-1, 1]) { P.box(w - 0.2, 2.4, 0.04, 0, 1.7, s * (d / 2 - 0.1), '#3a5a6a'); P.box(0.04, 2.4, d - 0.2, s * (w / 2 - 0.1), 1.7, 0, '#3a5a6a'); }
      P.box(w + 0.4, 0.3, d + 0.4, 0, 4.2, 0, '#4a4e52'); P.box(w - 1, 0.9, 0.9, 0, 1.6, -d / 2 + 0.7, '#2a2e32'); for (let k = 0; k < 4; k++) P.box(0.8, 0.5, 0.05, -w / 2 + 1.4 + k * 1.6, 2.6, -d / 2 + 0.4, '#3ad0f0'); P.box(w - 0.6, 0.06, d - 0.6, 0, 1.62, 0, '#6a6e72');
      for (let k = 0; k < 6; k++) P.box(1.2, 0.08, 0.3, -w / 2 - 0.8, 0.27 * (k + 1), d / 2 - 0.4 - k * 0.32, '#4a4e52'); P.beam([-w / 2 - 1.4, 0, d / 2 - 0.2], [-w / 2 - 1.4, 2.6, d / 2 - 2.2], 0.04, '#c8a020'); height = 4.5; break; }
    case 'lbench': {   // лабораторный стол: стальной каркас, столешница, полка, колбы и пробирки, микроскоп
      P.use('metal'); P.box(w, 0.08, d, 0, 0.9, 0, '#8a8e90'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.08, 0.9, 0.08, a * (w / 2 - 0.1), 0, b * (d / 2 - 0.1), '#4a4e50'); P.box(w - 0.2, 0.05, d - 0.2, 0, 0.3, 0, '#5a5e60');
      const gc = ['#5aff8a', '#6ab8ff', '#d8e8e0', '#ff6a5a', '#e8e070']; for (let k = 0; k < Math.round(w * 2); k++) { const rr = 0.05 + R() * 0.07; P.cyl(rr, 0.15 + R() * 0.25, -w / 2 + 0.3 + R() * (w - 0.6), 0.98, (R() - 0.5) * (d - 0.4), gc[k % 5], 8); }
      P.box(0.3, 0.06, 0.3, w / 2 - 0.6, 0.98, 0, '#2a2c2e'); P.beam([w / 2 - 0.6, 1.0, -0.1], [w / 2 - 0.6, 1.45, 0.05], 0.05, '#2a2c2e'); P.cyl(0.07, 0.25, w / 2 - 0.6, 1.3, 0.12, '#1a1a1a', 8); height = 1.2; break; }
    case 'lcab': {   // стальной шкаф со стеклянными дверцами (к +z): полки, склянки
      P.use('metal'); P.box(w, 2.2, d, 0, 0, 0, '#7a8084'); P.box(w - 0.2, 1.3, 0.04, 0, 0.8, d / 2 + 0.01, '#2e4a4c'); for (const y of [1.2, 1.6]) P.box(w - 0.2, 0.04, 0.06, 0, y, d / 2 + 0.03, '#8a9094');
      for (let k = 0; k < 8; k++) P.cyl(0.06, 0.2, -w / 2 + 0.3 + (k % 4) * (w - 0.6) / 3, 0.85 + ((k / 4) | 0) * 0.4, d / 2 - 0.15, ['#5aff8a', '#d8e8e0', '#8ab8d8', '#e8c070'][k % 4], 6); P.box(w - 0.1, 0.5, 0.04, 0, 0.1, d / 2 + 0.01, '#6a7074'); height = 2.2; break; }
    case 'lconsole': {   // пульт: корпус, наклонная панель с кнопками, монитор с бирюзовым экраном
      P.use('metal'); P.box(w, 0.95, d, 0, 0, 0, '#5a5e62'); P.add(new THREE.BoxGeometry(w, 0.08, d * 0.7), '#3a3e42', 0, 1.0, d * 0.05, -0.35, 0, 0);
      for (let k = 0; k < Math.round(w * 3); k++) P.box(0.08, 0.04, 0.08, -w / 2 + 0.2 + R() * (w - 0.4), 1.06, (R() - 0.3) * d * 0.5, ['#ff4a3a', '#4aff6a', '#ffd84a'][k % 3]);
      for (const x of [-w * 0.25, w * 0.25]) { P.box(0.9, 0.65, 0.12, x, 1.1, -d / 2 + 0.15, '#2a2c2e'); P.box(0.78, 0.52, 0.02, x, 1.17, -d / 2 + 0.22, '#4adfe0'); } height = 1.8; break; }
    case 'optable': {   // операционный стол: тумба, ложе с простынёй и пятном, хирургическая лампа на штанге, лоток на тележке
      P.use('metal'); P.cyl(0.25, 0.8, 0, 0, 0, '#5a6066', 10); P.box(w, 0.14, d, 0, 0.8, 0, '#5a6a70'); P.box(w - 0.1, 0.06, d - 0.06, 0, 0.94, 0, '#c8ccc8'); P.box(0.6, 0.01, 0.4, 0.3, 1.0, 0.1, '#6a1a1a');
      P.beam([-w / 2 - 0.5, 0, -0.6], [-w / 2 - 0.5, 2.7, -0.6], 0.06, '#8a9094'); P.beam([-w / 2 - 0.5, 2.7, -0.6], [0, 2.5, 0], 0.05, '#8a9094'); P.cyl(0.65, 0.16, 0, 2.3, 0, '#d8dcd8', 16);
      for (let k = 0; k < 5; k++) { const a = k / 5 * 6.283; P.cyl(0.12, 0.05, Math.cos(a) * 0.35, 2.26, Math.sin(a) * 0.35, '#fff8e0', 8); }
      P.box(0.9, 0.05, 0.5, w / 2 + 0.8, 0.9, 0.3, '#9aa0a4'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.04, 0.9, 0.04, w / 2 + 0.8 + a * 0.4, 0, 0.3 + b * 0.22, '#6a7074'); height = 2.6; break; }
    case 'odesk': {   // письменный стол Вейля: тёмное дерево, тумбы, бумаги, зелёная лампа, телефон; кожаное кресло сзади (−z)
      P.use('wood'); P.box(w, 0.08, d, 0, 0.74, 0, '#4a2e1e'); for (const s of [-1, 1]) { P.box(0.8, 0.74, d - 0.1, s * (w / 2 - 0.45), 0, 0, '#3e2618'); for (const y of [0.15, 0.4]) P.box(0.1, 0.04, 0.03, s * (w / 2 - 0.45), y + 0.1, d / 2 - 0.03, '#c8a050'); }
      for (let k = 0; k < 6; k++) P.box(0.3, 0.01, 0.42, -0.5 + R() * 1.2, 0.79 + k * 0.004, (R() - 0.5) * 0.6, '#e8e4d8'); P.use('metal'); P.cyl(0.1, 0.05, w / 2 - 0.4, 0.78, -0.3, '#2a2a2a', 8); P.beam([w / 2 - 0.4, 0.8, -0.3], [w / 2 - 0.4, 1.2, -0.2], 0.03, '#c8a050');
      P.cyl(0.24, 0.16, w / 2 - 0.4, 1.12, -0.15, '#1e7a40', 10, 0.12); P.cyl(0.08, 0.06, w / 2 - 0.4, 1.08, -0.15, '#ffe8a0', 8); P.box(0.3, 0.1, 0.2, -w / 2 + 0.5, 0.78, -0.3, '#1a1a1a');
      P.use('wood'); P.box(0.9, 0.12, 0.8, 0, 0.42, -d / 2 - 0.7, '#3a2218'); P.box(0.9, 1.0, 0.18, 0, 0.5, -d / 2 - 1.05, '#3a2218'); P.cyl(0.08, 0.4, 0, 0, -d / 2 - 0.7, '#1a1a1a', 6); height = 1.3; break; }
    case 'fcab': {   // картотека: деревянный шкаф с сеткой ящиков, латунные ручки и таблички
      P.use('wood'); P.box(w, 1.7, d, 0, 0, 0, '#5a3a24'); const nx = Math.max(3, Math.round(w / 0.45)); for (let i = 0; i < nx; i++) for (let j = 0; j < 4; j++) { const x = -w / 2 + (i + 0.5) * w / nx, y = 0.2 + j * 0.38; P.box(w / nx - 0.06, 0.32, 0.02, x, y, d / 2 + 0.01, '#664430'); P.box(0.1, 0.03, 0.03, x, y + 0.12, d / 2 + 0.03, '#c8a050'); }
      height = 1.7; break; }
    case 'bshelf': {   // книжный шкаф: полки с цветными корешками
      P.use('wood'); P.box(w, 2.2, d, 0, 0, 0, '#4a2e1e'); const bc = ['#6a2a22', '#2a3a5a', '#3a4a2a', '#7a6a4a', '#4a2a4a', '#8a7a5a']; for (let j = 0; j < 5; j++) { const y = 0.12 + j * 0.42; P.box(w - 0.1, 0.04, d - 0.04, 0, y, 0.02, '#3a2416');
        for (let x = -w / 2 + 0.12; x < w / 2 - 0.12; x += 0.09) if (R() < 0.85) P.box(0.07, 0.26 + R() * 0.08, d - 0.14, x, y + 0.04, 0.04, bc[(R() * 6) | 0]); } height = 2.2; break; }
    case 'arsenal': {   // городской арсенал (+z — фасад): кирпичные казармы — крылья в 2 этажа с вальмовой кровлей, слуховыми окнами и трубами; центральный корпус в 3 этажа
      // с рустом, арочными воротами и фронтоном; часовая башня с бельведером и шпилем; пробоины в кровле с обломками стропил
      const hw = w / 2, hd = d / 2, rr = rng(((o.x * 7 + o.z * 11) | 0) + 3), BR = ['#8a4c38', '#7e4632', '#955640'], ST = '#b8ae9a', ST2 = '#a49a86', RF = '#5c6064', cw = Math.min(16, w * 0.26), Hw = 8.6, Hc = 12.4, RH = 3.6;
      const win = (x, y, z, sz, wd, ht, arch) => { const k = rr(), c = k < 0.12 ? '#141416' : k < 0.2 ? '#c8a868' : '#2a3036';
        P.use('rock'); P.box(wd + 0.4, 0.18, 0.3, x, y - 0.18, z + sz * 0.1, ST2); P.box(wd + 0.5, 0.4, 0.26, x, y + ht, z + sz * 0.08, ST2);
        P.use('metal'); P.box(wd, ht, 0.08, x, y, z, c); if (arch) P.add(new THREE.CylinderGeometry(wd / 2, wd / 2, 0.08, 10, 1, false, Math.PI / 2, Math.PI), c, x, y + ht, z, 0, Math.PI / 2, 0);
        if (k >= 0.12) { P.box(0.06, ht, 0.1, x, y, z + sz * 0.03, '#d8d0c0'); P.box(wd, 0.06, 0.1, x, y + ht * 0.62, z + sz * 0.03, '#d8d0c0'); } };
      const hole = (x, y0, z0, th, s) => { P.add(new THREE.BoxGeometry(2.2 + rr() * 1.4, 0.06, 1.6 + rr()), '#16130f', x, y0, z0, 0, s * th, 0); P.use('wood'); for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(0.12, 0.12, 2.2), '#4a3a2a', x - 0.8 + k * 0.8, y0 + 0.1, z0, (rr() - 0.5) * 0.4, s * th + (rr() - 0.5) * 0.5, 0); P.use('metal'); };
      for (const s of [-1, 1]) { const x0 = s * cw / 2, x1 = s * hw, L = Math.abs(x1 - x0), xc = (x0 + x1) / 2, xa = Math.min(x0, x1), xb = Math.max(x0, x1);
        P.use('brick'); P.box(L, Hw, d, xc, 0, 0, BR[0]); for (let x = xa + 0.35; x <= xb; x += 4.4) for (const sz of [-1, 1]) P.box(0.7, Hw - 0.9, 0.22, x, 0.9, sz * (hd + 0.1), BR[1]);
        P.use('rock'); P.box(L + 0.2, 0.9, d + 0.2, xc, 0, 0, '#6e6a62'); P.box(L + 0.3, 0.35, d + 0.3, xc, 4.2, 0, ST2); P.box(L + 0.6, 0.55, d + 0.6, xc, Hw - 0.55, 0, ST);
        for (const sz of [-1, 1]) for (let x = xa + 2.55; x < xb - 1.2; x += 4.4) for (const y of [1.5, 5.0]) win(x, y, sz * (hd + 0.04), sz, 1.3, 2.3, y > 2);
        for (const y of [1.5, 5.0]) for (const z of [-d * 0.25, d * 0.25]) { P.use('metal'); P.box(0.08, 2.3, 1.3, x1 + s * 0.04, y, z, '#2a3036'); }
        P.use('metal'); P.add(hipRoofGeo(L + 1.0, d + 1.0, RH), RF, xc, Hw, 0); const th = Math.atan2(RH, d / 2 + 0.5);
        for (let x = xa + 3; x < xb - 2; x += 6.6) { const z = (d / 2) * 0.5, y = Hw + RH * 0.42; P.use('brick'); P.box(1.4, 1.5, 1.2, x, y - 0.6, z, BR[2]); P.use('metal'); P.box(0.8, 0.9, 0.06, x, y - 0.3, z + 0.62, '#22262a'); P.add(new THREE.CylinderGeometry(0.01, 1.05, 0.8, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.9), RF, x, y + 1.3, z); }
        P.use('brick'); for (const f of [0.22, 0.5, 0.8]) for (const zz of [-1.2, 1.2]) if (rr() < 0.75) P.box(0.9, 2.6, 0.9, xa + L * f, Hw + RH * 0.45, zz, BR[1]);
        P.use('metal'); for (let k = 0; k < 2; k++) { const x = xa + L * (0.25 + rr() * 0.5); hole(x, Hw + RH * 0.55 + 0.05, (k ? 1 : -1) * d * 0.22, th, k ? 1 : -1); } }
      // центральный корпус
      const cd = d + 2, cz = 1;
      P.use('brick'); P.box(cw, Hc, cd, 0, 0, cz - 1, BR[2]); P.use('rock'); P.box(cw + 0.2, 1.2, cd + 0.2, 0, 0, cz - 1, '#76726a');
      for (const sx of [-1, 1]) for (let y = 1.2; y < Hc - 0.4; y += 0.9) P.box(1.2 - ((y / 0.9 | 0) % 2) * 0.4, 0.8, cd + 0.24, sx * (cw / 2 - 0.5), y, cz - 1, ST);   // руст на углах
      P.box(cw + 0.4, 0.4, cd + 0.4, 0, 4.4, cz - 1, ST2); P.box(cw + 0.4, 0.4, cd + 0.4, 0, 8.4, cz - 1, ST2); P.box(cw + 0.8, 0.7, cd + 0.8, 0, Hc - 0.7, cz - 1, ST);
      const fz = cz - 1 + cd / 2 + 0.04;
      P.add(new THREE.CylinderGeometry(3.5, 3.5, 0.4, 20, 1, false, Math.PI / 2, Math.PI), ST, 0, 5.2, fz + 0.1, 0, Math.PI / 2, 0); P.box(7.0, 5.2, 0.36, 0, 0, fz + 0.06, ST);   // арочный портал
      P.use('wood'); P.box(5.6, 5.2, 0.12, 0, 0, fz + 0.26, '#4e3c2a'); P.add(new THREE.CylinderGeometry(2.8, 2.8, 0.12, 18, 1, false, Math.PI / 2, Math.PI), '#4e3c2a', 0, 5.2, fz + 0.28, 0, Math.PI / 2, 0);
      for (let x = -2.6; x <= 2.6; x += 0.45) P.box(0.05, 5.0, 0.04, x, 0.1, fz + 0.34, '#3a2c1e'); P.use('metal'); for (const y of [1.0, 3.0, 4.8]) P.box(5.5, 0.14, 0.05, 0, y, fz + 0.36, '#2a2a28'); P.box(0.08, 7.6, 0.06, 0, 0.1, fz + 0.37, '#1e1e1c');
      for (const sx of [-1, 1]) { for (const y of [1.5, 5.0]) win(sx * (cw / 2 - 2.6), y, fz, 1, 1.4, 2.4, true); win(sx * 2.2, 9.0, fz, 1, 1.0, 2.0, true); } win(0, 9.0, fz, 1, 1.4, 2.3, true);
      for (const sx of [-1, 1]) for (const y of [1.5, 5.0, 9.0]) win(sx * 3.4, y, -(cd / 2) + cz - 1 - 0.04, -1, 1.3, 2.3, true);
      P.use('rock'); { const pw = cw + 0.6, sh = new THREE.Shape(); sh.moveTo(-pw / 2, 0); sh.lineTo(pw / 2, 0); sh.lineTo(0, 3.4); sh.lineTo(-pw / 2, 0); const pg = new THREE.ExtrudeGeometry(sh, { depth: 0.9, bevelEnabled: false }); P.add(pg, BR[0], 0, Hc, fz - 0.9); P.box(pw, 0.3, 1.0, 0, Hc, fz - 0.5, ST); }
      P.use('metal'); P.add(hipRoofGeo(cw + 0.8, cd + 0.6, 4.2), RF, 0, Hc, cz - 1.3);
      // часовая башня
      const T0 = Hc + 2.0, tz = cz - 1.6; P.use('brick'); P.box(4.6, 5.6, 4.6, 0, Hc, tz, BR[0]); P.use('rock'); for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.6, 5.6, 0.6, sx * 2.1, Hc, tz + sz * 2.1, ST);
      P.box(5.2, 0.45, 5.2, 0, T0 + 3.6, tz, ST);
      for (const [x, z, ry] of [[0, tz + 2.32, 0], [0, tz - 2.32, Math.PI], [2.32, tz, Math.PI / 2], [-2.32, tz, -Math.PI / 2]]) { const g = new THREE.CylinderGeometry(1.25, 1.25, 0.12, 24); g.rotateX(Math.PI / 2); g.rotateY(ry); P.use('rock'); P.add(g, '#ece4cc', x, T0 + 1.5, z);
        const gr = new THREE.TorusGeometry(1.3, 0.1, 4, 24); gr.rotateY(ry); P.use('metal'); P.add(gr, '#3a2e22', x, T0 + 1.5, z); const nx = Math.sin(ry), nz = Math.cos(ry);
        P.beam([x + nx * 0.08, T0 + 1.5, z + nz * 0.08], [x + nx * 0.08 + Math.cos(ry) * 0.55, T0 + 1.5 + 0.55, z + nz * 0.08 - Math.sin(ry) * 0.55], 0.07, '#1e1a16'); P.beam([x + nx * 0.08, T0 + 1.5, z + nz * 0.08], [x + nx * 0.08, T0 + 2.5, z + nz * 0.08], 0.06, '#1e1a16'); }
      const B0 = T0 + 4.05; P.use('rock'); P.add(new THREE.CylinderGeometry(2.0, 2.0, 0.3, 8), ST2, 0, B0 + 0.15, tz); for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 8; P.cyl(0.18, 2.6, Math.cos(a) * 1.75, B0 + 0.3, tz + Math.sin(a) * 1.75, ST, 8); }
      P.add(new THREE.CylinderGeometry(2.05, 2.05, 0.4, 8), ST, 0, B0 + 3.1, tz); P.use('brick'); P.cyl(1.2, 2.6, 0, B0 + 0.3, tz, '#3a2a22', 8);
      P.use('metal'); P.add(new THREE.ConeGeometry(2.3, 2.6, 8), '#4a5a54', 0, B0 + 4.6, tz); P.cyl(0.35, 0.9, 0, B0 + 5.8, tz, '#4a5a54', 8); P.add(new THREE.ConeGeometry(0.45, 1.0, 8), '#4a5a54', 0, B0 + 7.2, tz); P.cyl(0.05, 2.2, 0, B0 + 7.4, tz, '#2a2a28', 6); P.add(new THREE.SphereGeometry(0.16, 8, 6), '#b8903a', 0, B0 + 8.6, tz);
      height = Hc + 6; break; }
    case 'dock': {   // погрузочная рампа у склада (+z — к двору; задний край — к стене здания): бетонная платформа с жёлто-чёрной кромкой, пандусы, навес из профлиста на столбах, тёмные проёмы ворот
      const hw = w / 2, hd = d / 2, Hp = 1.2, ex = o.ex == null ? 4 : o.ex; P.use('concrete'); P.box(w, Hp, d, 0, 0, 0, '#8a8680');
      for (let x = -hw; x < hw - 0.3; x += 0.8) P.box(0.4, 0.2, 0.06, x + 0.2, Hp - 0.25, hd + 0.02, ((x + hw) / 0.8 | 0) % 2 ? '#1e1e1c' : '#d8b020');
      for (const x of [-hw * 0.5, hw * 0.5]) { const rg = new THREE.BoxGeometry(3.2, 0.25, 3.4); P.add(rg, '#7a7670', x, Hp / 2 - 0.05, hd + 1.6, 0, 0.33, 0); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.12, 0.2, 3.5), s > 0 ? '#d8b020' : '#d8b020', x + s * 1.6, Hp / 2 + 0.08, hd + 1.6, 0, 0.33, 0); }
      P.use('metal'); for (const x of [-hw * 0.5, hw * 0.5]) { P.box(4.0, 3.8, 0.1, x, Hp, -hd + 0.06, '#141412'); P.box(4.4, 0.25, 0.3, x, Hp + 3.8, -hd + 0.15, '#3a3e42'); }
      const yb = Hp + 4.4, yf = 4.6, z1 = hd + ex; for (const x of [-hw + 0.3, 0, hw - 0.3]) { P.box(0.22, yf, 0.22, x, 0, z1 - 0.3, '#4a4e52'); P.beam([x, yf, z1 - 0.3], [x, yb - 0.2, -hd + 0.3], 0.18, '#4a4e52'); }
      const L = Math.hypot(z1 + hd, yb - yf), rg = new THREE.BoxGeometry(w + 0.8, 0.1, L + 0.4); P.add(rg, '#6a6e70', 0, (yb + yf) / 2 + 0.1, (z1 - hd) / 2, 0, Math.atan2(yb - yf, z1 + hd), 0);
      for (let x = -hw; x <= hw; x += 0.5) P.add(new THREE.BoxGeometry(0.06, 0.06, L + 0.4), '#585c5e', x, (yb + yf) / 2 + 0.17, (z1 - hd) / 2, 0, Math.atan2(yb - yf, z1 + hd), 0);
      P.box(0.4, 0.3, 0.3, -hw * 0.5 + 2.4, Hp + 3.4, -hd + 0.3, '#ffd27a'); P.box(0.4, 0.3, 0.3, hw * 0.5 + 2.4, Hp + 3.4, -hd + 0.3, '#ffd27a');
      height = Hp; break; }
    case 'ammo': {   // штабель армейских ящиков на поддонах: зелёные ящики с крышками, ручками и жёлтой маркировкой, 2–4 яруса, часть поддонов неполные; tarp — часть под брезентом
      const rr = rng(((o.x * 5 + o.z * 13) | 0) + 9), nx = Math.max(1, Math.round(w / 1.3)), nz = Math.max(1, Math.round(d / 1.1)), sx = w / nx, sz = d / nz, G = ['#55603a', '#4e5834', '#5c6640', '#4a5430'];
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = -w / 2 + (i + 0.5) * sx, z = -d / 2 + (j + 0.5) * sz, ly = 2 + ((rr() * 3) | 0) - (rr() < 0.12 ? 2 : 0); if (ly <= 0) continue;
        P.use('wood'); P.box(sx - 0.12, 0.14, sz - 0.1, x, 0, z, '#8a7450'); for (const s of [-1, 0, 1]) P.box(0.1, 0.14, sz - 0.1, x + s * (sx / 2 - 0.15), 0, z, '#6e5a3c');
        for (let l = 0; l < ly; l++) for (const s of [-1, 1]) { const y = 0.14 + l * 0.42, bx = x + s * (sx - 0.16) / 4, c = G[(i + j + l + (s > 0 ? 1 : 0)) % 4], bw = (sx - 0.2) / 2 - 0.03;
          P.use('wood'); P.box(bw, 0.38, sz - 0.18, bx, y, z, c); P.box(bw + 0.03, 0.07, sz - 0.15, bx, y + 0.31, z, C(c).multiplyScalar(0.78).getStyle());
          if (j === nz - 1 || j === 0) { const fz = z + (j === 0 ? -1 : 1) * ((sz - 0.18) / 2 + 0.012); P.box(bw * 0.55, 0.06, 0.02, bx, y + 0.17, fz, '#c8a830'); P.use('metal'); P.box(0.22, 0.05, 0.04, bx, y + 0.24, fz, '#2a2a26'); } } }
      if (o.tarp) { P.use('canvas'); P.box(w * 0.6, 0.06, d + 0.1, -w * 0.2, 0.14 + 3 * 0.42, 0, '#4e5636'); P.box(0.05, 1.1, d + 0.1, -w * 0.5 - 0.02, 0.2 + 3 * 0.42 - 1.1, 0, '#4e5636'); }
      height = 1.8; break; }
    case 'cwall': {   // бетонный забор (секция w): плиты со швами и потёками, столбы, кронштейны поверху и спираль колючей проволоки
      const H = 3.2, rr = rng(((o.x * 3 + o.z * 17) | 0) + 1); P.use('concrete'); P.box(w + 0.05, H, 0.3, 0, 0, 0, '#8e8a82');
      for (let x = -w / 2; x <= w / 2 + 0.01; x += 3) { P.box(0.42, H + 0.15, 0.46, x, 0, 0, '#7e7a72'); }
      for (const s of [-1, 1]) { P.box(w + 0.05, 0.5, 0.02, 0, 0, s * 0.16, '#6e6a62'); for (let k = 0; k < Math.round(w / 2.2); k++) { const x = -w / 2 + rr() * w; P.box(0.2 + rr() * 0.5, 0.6 + rr() * 1.6, 0.02, x, H - 0.4 - rr() * 1.4, s * 0.161, rr() < 0.5 ? '#6a665e' : '#7a6a58'); } }
      P.use('metal'); for (let x = -w / 2 + 0.5; x < w / 2; x += 3) { P.box(0.06, 0.7, 0.06, x, H, 0, '#3a3834'); P.beam([x, H + 0.6, 0], [x, H + 0.95, 0.35], 0.05, '#3a3834'); P.beam([x, H + 0.6, 0], [x, H + 0.95, -0.35], 0.05, '#3a3834'); }
      for (let x = -w / 2 + 0.12; x < w / 2; x += 0.22) P.add(new THREE.TorusGeometry(0.34, 0.016, 3, 9), '#4a4842', x, H + 0.62, 0, Math.PI / 2 + ((x / 0.22 | 0) % 2 ? 0.32 : -0.32), 0, 0);
      height = H + 1; break; }
    case 'rblock': {   // разбитый жилой дом в 6 этажей (+z — фасад): панели с окнами, выбитые окна с копотью, обрушенный пролёт (провал этажей), висящие плиты, арматура, груда обломков
      const F = 6, fh = 3.0, hw = w / 2, hd = d / 2, rr = rng(((o.x * 11 + o.z * 3) | 0) + (o.sh | 0) * 7), nb = Math.max(3, Math.round(w / 3.2)), bw = w / nb;
      const WALL = ['#a89c88', '#9a9488', '#b0a48c', '#8e8a84'][(o.sh | 0) % 4], DK = C(WALL).multiplyScalar(0.8).getStyle(), SL = '#7a7670';
      const hc = (o.sh | 0) % 2 ? nb - 1 - rr() * 1.5 : 1 + rr() * (nb - 2), hw2 = 1.2 + rr() * 1.8, dep = 2 + rr() * 2.6, tf = [];
      for (let i = 0; i < nb; i++) tf.push(Math.max(1, F - Math.round(dep * Math.max(0, 1 - Math.abs(i + 0.5 - hc) / hw2))));
      for (let i = 0; i < nb; i++) { const xi = -hw + (i + 0.5) * bw;
        for (let f = 0; f < tf[i]; f++) { const y0 = f * fh; P.use('plaster'); P.box(bw - 0.02, fh - 0.25, d - 1.0, xi, y0, 0, '#24221e');
          for (const sz of [-1, 1]) { const zf = sz * (hd - 0.15), blown = rr() < 0.1;
            P.box(bw, 0.95, 0.3, xi, y0, zf, WALL); P.box(bw, 0.5, 0.3, xi, y0 + 2.5, zf, WALL); for (const s2 of [-1, 1]) P.box(0.45, 1.55, 0.3, xi + s2 * (bw / 2 - 0.225), y0 + 0.95, zf, WALL);
            if (blown) { P.box(bw * 0.9, 1.2, 0.02, xi, y0 + 2.3, zf + sz * 0.16, '#2e2a26'); }
            else if (f > 0 || sz < 0) { P.use('metal'); P.box(bw - 0.95, 1.5, 0.05, xi, y0 + 0.97, zf - sz * 0.05, rr() < 0.3 ? '#1a1c1e' : '#3a4650'); P.use('plaster'); }
            if (f === 0 && sz > 0 && i === (nb >> 1)) { P.use('wood'); P.box(1.2, 2.2, 0.08, xi, 0, zf + 0.12, '#3a2e22'); P.use('plaster'); } } }
        if (tf[i] < F) { P.use('plaster'); const hh = 0.3 + rr() * 1.4; for (const sz of [-1, 1]) if (rr() < 0.8) P.box(bw * (0.4 + rr() * 0.5), hh, 0.3, xi + (rr() - 0.5) * bw * 0.4, tf[i] * fh, sz * (hd - 0.15), WALL); }
        for (let f = 1; f <= tf[i]; f++) { P.use('concrete'); P.box(bw + 0.02, 0.24, d + 0.1, xi, f * fh - 0.24, 0, SL); }
        if (tf[i] === F) { P.use('plaster'); P.box(bw + 0.02, 0.7, d + 0.1, xi, F * fh, 0, DK); } }
      const chunk = (x, y, z, sc) => { P.use('concrete'); P.add(new THREE.BoxGeometry(sc * (0.6 + rr() * 1.2), sc * (0.3 + rr() * 0.5), sc * (0.5 + rr() * 1.0)), rr() < 0.6 ? SL : WALL, x, y, z, rr() * 3, (rr() - 0.5) * 0.8, (rr() - 0.5) * 0.8); };
      for (let i = 0; i < nb; i++) { const xi = -hw + (i + 0.5) * bw;
        if (tf[i] < F) for (let k = 0; k < 6; k++) chunk(xi + (rr() - 0.5) * bw * 0.8, tf[i] * fh + 0.1, (rr() - 0.5) * d * 0.8, 1);   // завал на верхнем уцелевшем перекрытии
        for (const nbI of [i - 1, i + 1]) if (nbI >= 0 && nbI < nb && tf[nbI] < tf[i]) { const s = nbI < i ? -1 : 1, xe = xi + s * bw / 2;   // рухнувшие плиты: одним краем на срезе соседнего этажа, другим на завале
          for (let f = tf[i]; f > tf[nbI] && f > tf[i] - 3; f--) { const ax = xe, ay = f * fh - 0.3, bx = xe + s * bw * (0.7 + rr() * 0.3), by = Math.max(tf[nbI] * fh + 0.5, ay - fh * (0.8 + rr() * 0.6)), L = Math.hypot(bx - ax, by - ay), z = (rr() - 0.5) * 1.2;
            P.use('concrete'); P.add(new THREE.BoxGeometry(L + 0.3, 0.24, d * (0.55 + rr() * 0.3)), SL, (ax + bx) / 2, (ay + by) / 2, z, 0, 0, Math.atan2(by - ay, bx - ax));
            P.use('metal'); for (let k = 0; k < 5; k++) { const zz = -hd + 1 + rr() * (d - 2); P.beam([xe, f * fh - 0.12, zz], [xe + s * (0.6 + rr() * 1.0), f * fh - 0.2 - rr() * 0.9, zz + (rr() - 0.5) * 0.5], 0.035, '#4a3a30'); } } } }
      P.use('plaster'); for (const s of [-1, 1]) P.box(0.3, tf[s < 0 ? 0 : nb - 1] * fh, d, s * (hw - 0.15), 0, 0, WALL);
      for (let k = 0; k < 9; k++) P.box(0.6 + rr() * 1.2, 0.8 + rr() * 1.6, 0.03, -hw + rr() * w, 3 + rr() * 12, hd + 0.02, '#3a3632');   // копоть
      { const xh = -hw + hc * bw; P.use('concrete'); for (let k = 0; k < 3; k++) P.rock(R, hw2 * bw * 0.5, 0.7 + R() * 0.6, 2.2, xh + (R() - 0.5) * hw2 * bw, 0, hd + 1.2 + R() * 1.5, '#7e7a72', false, 1);   // осыпь у фасада: плоский бугор + куски плит, кирпич
        for (let k = 0; k < 14; k++) chunk(xh + (R() - 0.5) * hw2 * bw * 1.6, 0.2 + R() * 0.6, hd + 0.6 + R() * 3.4, 1.1);
        for (let k = 0; k < 3; k++) { P.use('concrete'); P.add(new THREE.BoxGeometry(bw * 0.9, 0.24, 2.6), SL, xh + (R() - 0.5) * bw * 2, 0.7 + R() * 0.8, hd + 1.4 + R() * 1.6, R() * 0.6, (R() - 0.5) * 0.9, (R() - 0.5) * 0.6); } }
      height = F * fh; break; }
    case 'prefect': {   // дворец префекта (+z — фасад): подиум, корпус в 5 этажей, портик из 10 колонн с антаблементом и фронтоном с гербом, мешки между колоннами,
      // аттик, барабан с окнами и купол (толстостенная «чаша» из Lathe), фонарь со шпилем, скульптурные группы на углах портика, красные полотнища
      const hw = w / 2, hd = d / 2, rr = rng(((o.x * 13 + o.z * 5) | 0) + 11), ST = '#cfc5ae', ST2 = '#bdb29a', DK = '#8e8676', Hb = 18, Hp = 1.1, zb = hd - 5;
      P.use('rock'); P.box(w + 2, Hp, d + 1, 0, 0, 0.5, ST2); P.box(w, Hb, d - 5, 0, Hp, -2.5, ST); for (let y = Hp + 0.9; y < Hp + 6.5; y += 0.9) P.box(w + 0.06, 0.08, d - 4.9, 0, y, -2.5, DK);
      for (const y of [Hp + 6.6, Hb + Hp - 0.9]) P.box(w + 0.5, 0.6 + (y > 10 ? 0.4 : 0), d - 4.4, 0, y, -2.5, ST2);
      for (let x = -hw + 2; x < hw - 1; x += 3.2) for (const y of [Hp + 1.6, Hp + 5.2, Hp + 9.0, Hp + 12.6]) { const k = rr(), c = k < 0.35 ? '#ffc870' : k < 0.45 ? '#141414' : '#2e3438'; P.use('metal'); P.box(1.4, 2.4, 0.08, x, y, zb + 0.02, c); P.use('rock'); P.box(1.8, 0.25, 0.25, x, y + 2.45, zb + 0.1, ST2); }
      P.use('metal'); P.box(2.6, 4.6, 0.1, 0, Hp, zb + 0.05, '#ffcf80');
      const nc = 10, cz = hd - 1.4, Hc = 13; for (let k = 0; k < nc; k++) { const x = -hw + 2.2 + k * (w - 4.4) / (nc - 1); P.use('rock'); P.box(1.9, 0.6, 1.9, x, Hp, cz, ST2); P.cyl(0.78, Hc - 1.4, x, Hp + 0.6, cz, ST, 16, 0.66); P.box(1.9, 0.8, 1.9, x, Hp + Hc - 0.8, cz, ST2);
        for (let j = 0; j < 8; j++) { const a = j / 8 * Math.PI * 2; P.box(0.08, Hc - 1.6, 0.1, x + Math.cos(a) * 0.74, Hp + 0.7, cz + Math.sin(a) * 0.74, DK); }   // каннелюры
        if (k < nc - 1) { const xm = x + (w - 4.4) / (nc - 1) / 2; P.use('canvas'); for (let r2_ = 0; r2_ < 3; r2_++) P.add(new THREE.SphereGeometry(0.5, 8, 5).scale(0.9, 0.36, 0.55), '#a89068', xm + (r2_ - 1) * 0.8, Hp + 0.25 + (r2_ % 2) * 0.32, cz - 1.4); } }
      P.use('rock'); P.box(w - 1, 1.8, 4.6, 0, Hp + Hc, hd - 2.0, ST2); P.box(w - 0.6, 0.4, 4.9, 0, Hp + Hc + 1.8, hd - 2.0, ST);
      { const pw = w - 1, sh = new THREE.Shape(); sh.moveTo(-pw / 2, 0); sh.lineTo(pw / 2, 0); sh.lineTo(0, 4.6); sh.lineTo(-pw / 2, 0); P.add(new THREE.ExtrudeGeometry(sh, { depth: 4.4, bevelEnabled: false }), ST, 0, Hp + Hc + 2.2, hd - 4.2);
        P.use('metal'); P.add(new THREE.TorusGeometry(1.4, 0.2, 6, 22), '#b8903a', 0, Hp + Hc + 3.8, hd + 0.25); P.add(new THREE.CylinderGeometry(1.1, 1.1, 0.12, 20).rotateX(Math.PI / 2), '#a88030', 0, Hp + Hc + 3.8, hd + 0.22);
        for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(1.8, 0.3, 0.1); g.rotateZ(s * 0.6); P.add(g, '#b8903a', s * 1.6, Hp + Hc + 3.3, hd + 0.24); } }
      P.use('rock'); P.box(w - 4, 2.6, d - 7, 0, Hp + Hb, -3, ST2);   // аттик
      const DY = Hp + Hb + 2.6, Rd = 7, dz = -3.5; P.cyl(Rd, 5, 0, DY, dz, ST, 28);
      for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; P.use('metal'); P.add(new THREE.BoxGeometry(0.9, 2.2, 0.1), k % 3 ? '#ffc870' : '#2e3438', Math.cos(a) * (Rd + 0.02), DY + 1.4, dz + Math.sin(a) * (Rd + 0.02), -a + Math.PI / 2); P.use('rock'); P.add(new THREE.BoxGeometry(0.5, 5, 0.5), ST2, Math.cos(a + 0.2) * (Rd + 0.2), DY + 2.5, dz + Math.sin(a + 0.2) * (Rd + 0.2), -a); }
      P.cyl(Rd + 0.5, 0.6, 0, DY + 5, dz, ST2, 28);
      { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(t) * (Rd + 0.1) + 0.01, Math.sin(t) * 6.2)); } for (let i = 12; i >= 0; i--) { const t = i / 12 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(t) * (Rd - 0.4) + 0.01, Math.sin(t) * 5.8)); }
        P.use('metal'); P.add(new THREE.LatheGeometry(pts, 28), '#7a8a84', 0, DY + 5.6, dz); for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; for (let i = 0; i < 6; i++) { const t0 = i / 6 * Math.PI / 2, t1 = (i + 1) / 6 * Math.PI / 2; P.beam([Math.cos(a) * Math.cos(t0) * (Rd + 0.15), DY + 5.6 + Math.sin(t0) * 6.25, dz + Math.sin(a) * Math.cos(t0) * (Rd + 0.15)], [Math.cos(a) * Math.cos(t1) * (Rd + 0.15), DY + 5.6 + Math.sin(t1) * 6.25, dz + Math.sin(a) * Math.cos(t1) * (Rd + 0.15)], 0.16, '#5e6e68'); } } }
      { const LY = DY + 11.6; P.use('rock'); P.cyl(1.4, 0.4, 0, LY, dz, ST2, 12); for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; P.cyl(0.14, 2.2, Math.cos(a) * 1.15, LY + 0.4, dz + Math.sin(a) * 1.15, ST, 6); } P.use('metal'); P.cyl(0.9, 2.0, 0, LY + 0.4, dz, '#ffc870', 10); P.add(new THREE.ConeGeometry(1.5, 1.6, 12), '#7a8a84', 0, LY + 3.4, dz); P.cyl(0.06, 2.6, 0, LY + 4, dz, '#b8903a', 6); P.add(new THREE.SphereGeometry(0.22, 8, 6), '#d8b040', 0, LY + 6.7, dz); }
      for (const s of [-1, 1]) { const x = s * (hw - 2.2), y = Hp + Hc + 2.2, z = hd - 1.6; P.use('rock'); P.box(2.4, 1.2, 2.4, x, y, z, ST2); P.use('metal'); const BZ = '#6a5a3e';   // скульптурная группа: две фигуры, знамя
        for (const dx of [-0.5, 0.5]) { P.cyl(0.42, 2.0, x + dx, y + 1.2, z, BZ, 8, 0.55); P.add(new THREE.SphereGeometry(0.3, 8, 6), BZ, x + dx, y + 3.5, z); } P.beam([x + 0.5, y + 3.0, z], [x + 1.1, y + 4.4, z + 0.2], 0.2, BZ); P.cyl(0.05, 3.6, x - 0.9, y + 1.2, z, '#3a3020', 6); P.box(0.04, 1.0, 1.4, x - 0.9, y + 3.6, z + 0.7, '#8a1c1c'); }
      P.use('canvas'); for (const s of [-1, 1]) { P.box(2.2, 9, 0.08, s * (hw - 1.3), Hp + 4, zb + 0.08, '#8a1a1a'); P.box(1.4, 0.8, 0.1, s * (hw - 1.3), Hp + 11.2, zb + 0.1, '#d8b040'); }
      height = Hp + Hb; break; }
    case 'palwing': {   // крыло дворца (+z — фасад): руст в 2 этажа, пилястры, ряды окон (часть светится, внизу заложены мешками), тяжёлый карниз, аттик, ризалиты по краям, кровля
      const hw = w / 2, hd = d / 2, rr = rng(((o.x * 7 + o.z * 3) | 0) + 21), ST = '#cfc5ae', ST2 = '#bdb29a', DK = '#8e8676', H = 20;
      P.use('rock'); P.box(w, H, d, 0, 0, 0, ST); for (let y = 0.9; y < 7; y += 0.9) for (const s of [-1, 1]) P.box(w + 0.06, 0.08, 0.04, 0, y, s * (hd + 0.01), DK);
      for (const s of [-1, 1]) { P.box(w + 0.3, 0.5, d + 0.3, 0, 7, 0, ST2); P.box(6.4, H + 3, d + 1.2, s * (hw - 3.2), 0, 0, ST2); P.box(6.8, 0.8, d + 1.6, s * (hw - 3.2), H + 3, 0, ST); }
      P.box(w + 0.8, 1.0, d + 0.8, 0, H - 1, 0, ST2); P.box(w - 13, 2.2, d - 1, 0, H, 0, ST);
      for (const sz of [-1, 1]) { const zf = sz * (hd + 0.04);
        for (let x = -hw + 8.2; x < hw - 7; x += 3.4) { if (sz > 0) { P.use('rock'); P.box(0.8, H - 8.5, 0.3, x - 1.7, 7.5, zf + sz * 0.12, ST2); }
          for (const [y, hh] of [[1.4, 2.4], [4.4, 2.0], [8.6, 2.6], [12.2, 2.6], [15.8, 2.2]]) { const k = rr(), c = k < 0.3 ? '#ffc870' : k < 0.42 ? '#141414' : '#2e3438';
            P.use('metal'); P.box(1.4, hh, 0.08, x, y, zf, c); if (y > 7) { P.use('rock'); P.box(1.9, 0.3, 0.25, x, y + hh + 0.1, zf + sz * 0.1, ST2); P.box(1.7, 0.15, 0.3, x, y - 0.2, zf + sz * 0.12, ST2); }
            if (y < 2 && sz > 0 && k > 0.2) { P.use('canvas'); for (let r = 0; r < 3; r++) P.add(new THREE.SphereGeometry(0.4, 8, 5).scale(0.95, 0.38, 0.6), '#a89068', x + (r % 2 ? 0.3 : -0.3), y + 0.2 + r * 0.32, zf + sz * 0.25); } } }
        for (const s of [-1, 1]) for (const [y, hh] of [[1.4, 2.4], [8.6, 2.6], [12.2, 2.6], [15.8, 2.2], [20.2, 1.6]]) { P.use('metal'); P.box(1.6, hh, 0.08, s * (hw - 3.2), y, sz * (hd + 0.64), rr() < 0.3 ? '#ffc870' : '#2e3438'); } }
      P.use('metal'); P.add(hipRoofGeo(w - 12, d - 0.5, 2.6), '#5a6064', 0, H + 2.2, 0); for (const s of [-1, 1]) P.add(hipRoofGeo(6.6, d + 1.4, 2.2), '#5a6064', s * (hw - 3.2), H + 3.8, 0);
      if (o.dmg) { P.use('rock'); P.box(3.4, 3.2, 0.1, o.dmg * hw * 0.5, 12, hd + 0.08, '#141210'); for (let k = 0; k < 6; k++) P.rock(R, 0.8, 0.5, 0.8, o.dmg * hw * 0.5 + (R() - 0.5) * 3, 0, hd + 1 + R() * 2, ST2); P.box(4.4, 5, 0.03, o.dmg * hw * 0.5, 10.5, hd + 0.09, '#3a3630'); }
      height = H + 4; break; }
    case 'pwall': {   // стена тронного зала (+z — внутрь зала): мраморный цоколь, кремовая штукатурка, пилястры с золотыми капителями, высокие окна с закатным светом,
      // красное знамя с золотым венком (ban), карниз; broken — верх обломан (крыша обрушилась)
      const hh = o.hh || 10, hd = d / 2, rr = rng(((o.x * 5 + o.z * 11) | 0) + 7); P.use('rock'); P.box(w, 1.2, d + 0.3, 0, 0, 0, '#8a8072'); P.use('plaster'); P.box(w, hh - 1.2, d, 0, 1.2, 0, '#d2c4a6');
      const np = Math.max(1, Math.round(w / 6)), pw = w / np;
      for (let k = 0; k <= np; k++) { const x = -w / 2 + k * pw; P.box(1.0, hh - 1.2, 0.35, x, 1.2, hd + 0.15, '#e0d4b8'); P.use('metal'); P.box(1.3, 0.5, 0.5, x, hh - 1.6, hd + 0.2, '#c89a3a'); P.use('plaster'); }
      for (let k = 0; k < np; k++) { const x = -w / 2 + (k + 0.5) * pw;
        if (o.ban && k % 2 === 0) { P.use('canvas'); P.box(2.2, hh * 0.5, 0.06, x, hh * 0.3, hd + 0.05, '#8e1a1a'); P.box(2.2, 0.18, 0.08, x, hh * 0.8 - 0.1, hd + 0.06, '#c8a040'); P.box(0.9, 0.9, 0.08, x, hh * 0.52, hd + 0.07, '#c8a040'); P.box(0.5, 0.5, 0.09, x, hh * 0.54, hd + 0.08, '#8e1a1a'); P.use('plaster'); }
        else if (o.win) { P.box(2.0, hh * 0.55, 0.06, x, hh * 0.22, hd + 0.02, '#ffb040'); P.box(2.0, hh * 0.55, 0.06, x, hh * 0.22, -hd - 0.02, '#ffb040'); P.use('metal'); for (const s of [-1, 1]) { P.box(0.08, hh * 0.55, 0.1, x, hh * 0.22, s * (hd + 0.04), '#3a2e1e'); for (let j = 1; j < 4; j++) P.box(2.0, 0.08, 0.1, x, hh * 0.22 + j * hh * 0.137, s * (hd + 0.04), '#3a2e1e'); } P.use('plaster'); } }
      if (o.broken) { for (let x = -w / 2; x < w / 2 - 0.4; x += 1.6) { const hj = 0.4 + rr() * 2.4; P.box(Math.min(1.6, w / 2 - x), hj, d, x + Math.min(1.6, w / 2 - x) / 2, hh, 0, '#c6b89a'); } }
      else { P.use('metal'); P.box(w + 0.1, 0.5, d + 0.6, 0, hh, 0, '#b8902e'); }
      height = hh; break; }
    case 'throne': {   // трон на возвышении (спинка к −z): три ступени с красной дорожкой, золочёное кресло с бархатом, красный балдахин-занавес позади
      P.use('rock'); P.box(w, 0.4, d, 0, 0, 0, '#cfc4ae'); P.box(w - 1.4, 0.4, d - 1.4, 0, 0.4, 0, '#d8cdb6'); P.box(w - 2.8, 0.4, d - 2.8, 0, 0.8, 0, '#e2d8c2');
      P.use('canvas'); P.box(2.4, 1.25, d * 0.5 + 0.2, 0, -0.02, d * 0.25, '#9a1e1e');
      const y = 1.2; P.use('metal'); P.box(1.8, 0.7, 1.4, 0, y, -0.2, '#c89a3a'); P.use('canvas'); P.box(1.4, 0.18, 1.1, 0, y + 0.7, -0.15, '#8e1a1a');
      P.use('metal'); P.box(1.9, 2.6, 0.3, 0, y + 0.7, -0.85, '#c89a3a'); P.use('canvas'); P.box(1.4, 2.0, 0.08, 0, y + 0.95, -0.68, '#8e1a1a'); P.use('metal');
      for (const s of [-1, 1]) { P.box(0.25, 0.5, 1.3, s * 0.95, y + 0.7, -0.15, '#d4a842'); P.cyl(0.14, 0.5, s * 0.95, y + 3.3, -0.85, '#e0b450', 8); }
      P.use('canvas'); P.box(w - 3, 7, 0.2, 0, 0, -d / 2 + 0.2, '#7e1414'); for (const s of [-1, 1]) P.box(1.2, 7.2, 0.5, s * (w / 2 - 1.8), 0, -d / 2 + 0.4, '#6a1010');
      height = 4.2; break; }
    case 'lion': {   // каменный лев на тумбе (морда к +z)
      const ST = '#c4baa4', LN = '#b8ae98'; P.use('rock'); P.box(2.8, 0.4, 3.4, 0, 0, 0, '#a89e88'); P.box(2.4, 1.8, 3.0, 0, 0.4, 0, ST); P.box(2.8, 0.3, 3.4, 0, 2.2, 0, '#a89e88');
      const y = 2.5; P.box(1.2, 0.8, 2.4, 0, y, -0.2, LN); for (const [x, z] of [[-0.42, 0.9], [0.42, 0.9], [-0.42, -1.1], [0.42, -1.1]]) P.box(0.34, 0.5, 0.5, x, y, z, LN);
      P.add(new THREE.SphereGeometry(0.85, 10, 8).scale(1, 1.1, 0.9), LN, 0, y + 1.3, 0.8); P.add(new THREE.SphereGeometry(0.5, 10, 8).scale(0.9, 0.95, 1.1), ST, 0, y + 1.3, 1.35); P.box(0.4, 0.3, 0.4, 0, y + 1.05, 1.75, LN); P.box(1.0, 0.9, 1.6, 0, y + 0.5, 0.4, LN);
      P.beam([0, y + 0.6, -1.4], [0.3, y + 0.2, -2.0], 0.14, LN); height = y + 2.2; break; }
    case 'gpil': {   // столб ворот: гранитный, карниз, ваза-урна, фонарь на кронштейне
      const ST = '#b8ae98'; P.use('rock'); P.box(w, 0.5, d, 0, 0, 0, '#9a907c'); P.box(w - 0.2, 3.6, d - 0.2, 0, 0.5, 0, ST); P.box(w + 0.2, 0.3, d + 0.2, 0, 4.1, 0, '#9a907c');
      P.cyl(0.3, 0.3, 0, 4.4, 0, ST, 10); P.cyl(0.5, 0.7, 0, 4.7, 0, ST, 12, 0.32); P.cyl(0.55, 0.12, 0, 5.4, 0, '#9a907c', 12);
      P.use('metal'); P.box(0.06, 0.06, 0.7, 0, 3.2, d / 2 + 0.35, '#2a2a28'); P.box(0.34, 0.5, 0.34, 0, 2.7, d / 2 + 0.7, '#2a2a28'); P.box(0.26, 0.36, 0.26, 0, 2.77, d / 2 + 0.7, '#ffd890'); height = 5.6; break; }
    case 'citwall': {   // стена цитадели (секция w, +z — наружу): бетонный цоколь, стальная облицовка панелями на клёпаных швах, пояса, ржавые потёки, контрфорсы-скосы,
      // трубы, фонари под поясом, парапет с боевым ходом и спиралью колючки; rust — проржавевшая по шву плита
      const H = 16, hd = d / 2, rr = rng(((o.x * 7 + o.z * 3) | 0) + 31), SG = ['#6e706c', '#666864', '#747672', '#626460'], zf = hd + 0.02;
      P.use('concrete'); P.box(w + 0.05, 2.6, d + 0.6, 0, 0, 0, '#7a7770'); P.use('metal'); P.box(w + 0.05, H - 2.6, d, 0, 2.6, 0, SG[0]);
      const np = Math.max(1, Math.round(w / 4)), pw = w / np; for (let k = 0; k < np; k++) { const x = -w / 2 + (k + 0.5) * pw; P.box(pw - 0.12, H - 2.8, 0.05, x, 2.7, zf, SG[k % 4]); P.box(0.16, H - 2.6, 0.12, -w / 2 + k * pw, 2.6, zf + 0.04, '#585a56'); }
      for (const y of [6.2, 11.2]) { P.box(w + 0.05, 0.5, 0.3, 0, y, zf + 0.1, '#5a5c58'); for (let x = -w / 2 + 0.3; x < w / 2; x += 0.6) for (const dy of [0.12, 0.38]) P.box(0.08, 0.08, 0.06, x, y + dy - 0.04, zf + 0.27, '#4a4c48'); }
      for (let k = 0; k < Math.round(w / 3); k++) { const x = -w / 2 + rr() * w; P.box(0.3 + rr() * 0.6, 2 + rr() * 5, 0.03, x, 3 + rr() * 8, zf + 0.06, rr() < 0.6 ? '#7a5034' : '#5e4636'); }
      if (o.rust) { P.box(pw - 0.1, H - 3, 0.06, -w / 2 + pw * 1.5, 2.8, zf + 0.06, '#7e4a2c'); P.box(0.2, H - 3, 0.08, -w / 2 + pw * 2 - 0.05, 2.8, zf + 0.09, '#a8642e'); }
      P.use('metal'); P.add(new THREE.CylinderGeometry(0.22, 0.22, w, 8).rotateZ(Math.PI / 2), '#4e504c', 0, 9.2, zf + 0.35); for (let x = -w / 2 + 2; x < w / 2; x += 6) { P.box(0.1, 0.5, 0.4, x, 9.0, zf + 0.2, '#3a3c38'); P.box(0.5, 0.2, 0.4, x + 3, 5.8, zf + 0.35, '#2a2c2a'); P.box(0.4, 0.1, 0.3, x + 3, 5.72, zf + 0.35, '#ffd890'); }
      for (let x = -w / 2 + pw / 2; x < w / 2; x += 8) { const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(4.6, 0); sh.lineTo(0.2, 13); sh.lineTo(0, 13); sh.lineTo(0, 0); const g = new THREE.ExtrudeGeometry(sh, { depth: 2.2, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(x + 1.1, 0, zf);
        P.use('concrete'); P.add(g, '#76736c'); P.use('metal'); P.box(2.3, 0.3, 0.3, x, 12.8, zf + 0.3, '#5a5c58'); }
      P.use('concrete'); P.box(w + 0.05, 1.3, 0.5, 0, H, hd - 0.25, '#6a6862'); P.box(w + 0.05, 0.25, d, 0, H, 0, '#5a5854');
      P.use('metal'); for (let x = -w / 2 + 0.6; x < w / 2; x += 3) { P.box(0.08, 1.0, 0.08, x, H + 1.3, hd - 0.25, '#3a3834'); P.beam([x, H + 2.0, hd - 0.25], [x, H + 2.4, hd + 0.3], 0.06, '#3a3834'); }
      for (let x = -w / 2 + 0.15; x < w / 2; x += 0.26) P.add(new THREE.TorusGeometry(0.42, 0.02, 3, 9), '#4a4842', x, H + 2.0, hd + 0.05, Math.PI / 2 + ((x / 0.26 | 0) % 2 ? 0.32 : -0.32), 0, 0);
      height = H + 1.3; break; }
    case 'citgate': {   // главные ворота цитадели (+z — наружу): пилоны, ригель с фонарями, две створки с X-раскосами, рёбрами и заклёпками
      const H = 16, Hg = 12.5, hw = w / 2, hd = d / 2, GC = '#5c5e5a', GD = '#4a4c48', zf = hd + 0.05; P.use('concrete'); P.box(w, 2.0, d + 1, 0, 0, 0, '#7a7770');
      P.use('metal'); for (const s of [-1, 1]) { P.box(3.2, H + 1.5, d + 1.2, s * (hw - 1.6), 0, 0, '#62645f'); for (const y of [4, 8, 12]) P.box(3.3, 0.4, d + 1.3, s * (hw - 1.6), y, 0, '#545652'); }
      P.box(w, H - Hg + 1.5, d + 1.2, 0, Hg, 0, '#62645f'); P.box(w - 6, 0.4, 0.4, 0, Hg + 0.5, zf + 0.6, '#545652'); for (const x of [-hw * 0.4, 0, hw * 0.4]) { P.box(0.8, 0.3, 0.5, x, Hg - 0.3, zf + 0.8, '#2a2c2a'); P.box(0.6, 0.12, 0.4, x, Hg - 0.36, zf + 0.8, '#ffd890'); }
      const lw = (w - 6.4) / 2; for (const s of [-1, 1]) { const xc = s * lw / 2; P.box(lw - 0.1, Hg, 0.4, xc, 0, zf + 0.2, GC); P.box(lw - 0.1, 0.4, 0.3, xc, Hg / 2, zf + 0.42, GD); for (const xx of [-lw / 2 + 0.3, lw / 2 - 0.3]) P.box(0.4, Hg, 0.3, xc + xx, 0, zf + 0.42, GD);
        for (const yy of [0, Hg / 2]) { P.beam([xc - lw / 2 + 0.4, yy + 0.3, zf + 0.5], [xc + lw / 2 - 0.4, yy + Hg / 2 - 0.3, zf + 0.5], 0.32, GD); P.beam([xc + lw / 2 - 0.4, yy + 0.3, zf + 0.5], [xc - lw / 2 + 0.4, yy + Hg / 2 - 0.3, zf + 0.5], 0.32, GD); }
        for (let y = 0.6; y < Hg; y += 1.2) P.box(lw - 0.6, 0.06, 0.04, xc, y, zf + 0.42, '#3e403c'); }
      P.box(0.15, Hg, 0.5, 0, 0, zf + 0.3, '#2a2c2a'); height = H + 1.5; break; }
    case 'cittower': {   // башня стены: стальной столп выше гребня, будка с окнами и прожекторами, крыша с перилами, антенны
      const H = 22, hw = w / 2, hd = d / 2; P.use('concrete'); P.box(w, 2.6, d, 0, 0, 0, '#7a7770'); P.use('metal'); P.box(w - 0.4, H - 2.6, d - 0.4, 0, 2.6, 0, '#686a66');
      for (const y of [6.2, 11.2, 16.2]) P.box(w, 0.5, d, 0, y, 0, '#5a5c58'); for (const s of [-1, 1]) P.box(0.3, H - 3, 0.3, s * (hw - 0.4), 2.6, hd + 0.02, '#565854');
      P.box(w + 1, 0.4, d + 1, 0, H, 0, '#4e504c'); P.box(w - 0.6, 2.6, d - 0.6, 0, H + 0.4, 0, '#5c5e5a');
      for (const [x, z, a] of [[0, hd - 0.28, 0], [0, -hd + 0.28, 0], [hw - 0.28, 0, Math.PI / 2], [-hw + 0.28, 0, Math.PI / 2]]) P.box(w * 0.7, 1.1, 0.06, x, H + 1.2, z, '#ffd27a', a);
      P.box(w + 0.4, 0.25, d + 0.4, 0, H + 3, 0, '#3e403c'); for (const [x, z] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) P.box(0.08, 1.0, 0.08, x, H + 3.25, z, '#3e403c');
      for (const s of [-1, 1]) { P.box(0.9, 0.7, 0.9, s * hw * 0.5, H + 3.3, hd * 0.6, '#2a2c2a'); P.box(0.6, 0.5, 0.06, s * hw * 0.5, H + 3.4, hd * 0.6 + 0.47, '#fff6d0'); }
      P.cyl(0.06, 5, -hw * 0.6, H + 3.2, -hd * 0.5, '#2a2a28', 6); P.beam([-hw * 0.6, H + 6.5, -hd * 0.5], [-hw * 0.6 + 0.8, H + 6.5, -hd * 0.5], 0.05, '#2a2a28'); height = H + 3; break; }
    case 'tankwreck': {   // подбитый танк (перед — +x): ржавый корпус со скосами, гусеницы с катками (одна сорвана), башня набок, ствол опущен
      const L = w, Wd = d, RC = ['#6a4a32', '#5e4230', '#7a5236'], rr = rng(((o.x * 5 + o.z * 9) | 0) + 4); P.use('rust');
      P.box(L * 0.78, 0.9, Wd * 0.62, 0, 0.55, 0, RC[0]); P.add(new THREE.BoxGeometry(L * 0.2, 0.7, Wd * 0.62), RC[1], L * 0.43, 0.9, 0, 0, 0, -0.5); P.box(L * 0.7, 0.15, Wd * 0.98, -0.1, 1.42, 0, RC[2]);
      for (const s of [-1, 1]) { P.use('rubber'); if (s > 0 || rr() < 0.5) P.box(L * 0.86, 0.75, 0.6, 0, 0.1, s * (Wd / 2 - 0.3), '#2a2420'); else for (let k = 0; k < 7; k++) P.add(new THREE.BoxGeometry(0.5, 0.06, 0.6), '#2a2420', -L * 0.3 + k * 0.55, 0.05, s * (Wd / 2 + 0.4 + (k % 3) * 0.3), rr() * 0.6);
        P.use('rust'); for (let k = 0; k < 6; k++) P.add(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 10).rotateX(Math.PI / 2), '#3e3228', -L * 0.34 + k * L * 0.136, 0.42, s * (Wd / 2 - 0.05)); }
      P.add(new THREE.CylinderGeometry(1.15, 1.35, 0.75, 12), RC[2], -0.3, 1.95, 0.2, 0, 0.12, 0.2); P.add(new THREE.CylinderGeometry(0.7, 0.8, 0.3, 10), RC[0], -0.4, 2.4, 0.15); P.beam([0.6, 1.95, 0.3], [L * 0.6, 1.35, 0.55], 0.2, '#4a3a2c');
      P.use('rock'); for (let k = 0; k < 4; k++) P.rock(R, 0.4, 0.2, 0.4, (rr() - 0.5) * L, 0, Wd / 2 + 0.6 + rr(), '#4a3e32'); height = 2.6; break; }
    case 'tram': {   // ржавый трамвайный вагон (перед — +x): кузов с кремовым поясом, выбитые окна, скосы торцов, тележки, пантограф, двери гармошкой
      const L = w, hl = L / 2, Hb = 2.5, y0 = 0.85, RD = '#8a4a2e', RD2 = '#743c24', CR = '#b8a888', rr = rng(((o.x * 7 + o.z * 5) | 0) + 2); P.use('rust');
      P.box(L - 1.2, Hb, 2.4, 0, y0, 0, RD); for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(1.2, 1.2, Hb, 10, 1, false, s > 0 ? 0 : Math.PI, Math.PI).scale(0.5, 1, 1), RD, s * (hl - 0.6), y0 + Hb / 2, 0);
      P.box(L - 1.2, 0.5, 2.44, 0, y0 + 0.3, 0, CR); P.box(L - 1.0, 0.25, 2.3, 0, y0 + Hb, 0, RD2); P.box(L - 2.4, 0.3, 1.8, 0, y0 + Hb + 0.25, 0, '#5a4a3a');
      for (const s of [-1, 1]) for (let x = -hl + 1.6; x < hl - 1.2; x += 1.4) { const br = rr() < 0.5; P.use('metal'); P.box(1.1, 0.9, 0.05, x, y0 + 1.3, s * 1.22, br ? '#121212' : '#3a4a52'); if (Math.abs(x) < 0.8 || Math.abs(x - hl * 0.6) < 0.7) P.box(1.0, 1.8, 0.06, x, y0, s * 1.23, '#2a2420'); P.use('rust'); }
      for (const s of [-1, 1]) { P.use('metal'); P.box(0.05, 0.9, 1.6, s * hl, y0 + 1.3, 0, '#1a1c1e'); P.box(0.3, 0.2, 0.2, s * hl, y0 + 0.7, 0.7, '#d8d0b0'); }
      P.use('metal'); for (const x of [-hl * 0.55, hl * 0.55]) { P.box(2.4, 0.6, 2.0, x, 0.25, 0, '#2a2622'); for (const dx of [-0.75, 0.75]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.38, 0.38, 0.14, 12), '#1e1c1a', x + dx, 0.4, s * 0.85, 0, Math.PI / 2, 0); }
      const yP = y0 + Hb + 0.55; P.beam([-0.8, yP, -0.5], [0.4, yP + 1.0, 0], 0.06, '#2a2a28'); P.beam([-0.8, yP, 0.5], [0.4, yP + 1.0, 0], 0.06, '#2a2a28'); P.beam([0.4, yP + 1.0, 0], [-0.4, yP + 1.7, 0], 0.06, '#2a2a28'); P.box(0.15, 0.06, 1.4, -0.4, yP + 1.7, 0, '#2a2a28');
      height = y0 + Hb + 0.6; break; }
    case 'rampart': {   // вал форта (местная +z — наружу): бетонная стенка с бойницами и карнизом, земляная насыпь с травой, мешки по гребню
      const H = 3.0, BC = ['#8a7c5e', '#7e7054', '#958564', '#837556'];
      P.use('concrete'); P.box(w, H, 1.0, 0, 0, d / 2 - 0.5, '#8a857a'); P.box(w + 0.04, 0.22, 1.2, 0, H, d / 2 - 0.5, '#76726a'); P.box(w + 0.04, 0.5, 1.3, 0, 0, d / 2 - 0.45, '#6e6a62');
      { const nL = Math.max(1, Math.round(w / 2.2)); for (let k = 0; k < nL; k++) P.box(0.7, 0.2, 0.06, -w / 2 + (k + 0.5) * w / nL, 1.7, d / 2 + 0.01, '#161614'); }
      P.box(w, H - 0.25, d - 1.0, 0, 0, -0.5, '#6a5e40'); P.box(w + 0.02, 0.2, d - 1.0, 0, H - 0.25, -0.5, '#5e6a34');
      P.use('canvas'); { const nB = Math.max(2, Math.round(w / 0.74)); for (let row = 0; row < 2; row++) for (let k = 0; k < nB; k++) P.add(pillow().clone().scale(0.72, 0.3, 0.46), BC[(k * 3 + row) % 4], -w / 2 + (k + 0.5 + (row % 2) * 0.4) * w / nB * 0.98, H + 0.37 + row * 0.27, d / 2 - 1.3, 0); }
      height = H + 0.7; break; }
    case 'bastion': {   // бастион: восьмигранный бетонный барбет с бойницами, кольцо мешков, полевая пушка стволом наружу (+z)
      const r = Math.min(w, d) / 2, H = 3.6, BC = ['#8a7c5e', '#7e7054', '#958564', '#837556'];
      P.use('concrete'); P.add(new THREE.CylinderGeometry(r * 0.92, r, H, 8), '#8a857a', 0, H / 2, 0, Math.PI / 8); P.add(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.24, 8), '#74706a', 0, H + 0.12, 0, Math.PI / 8);
      for (const a of [-0.8, 0, 0.8]) P.box(0.8, 0.22, 0.08, Math.sin(a) * r * 0.97, 1.8, Math.cos(a) * r * 0.97, '#161614', a);
      P.use('canvas'); { const rr = r * 0.82, nB = Math.round(rr * 6.28 / 0.74); for (let row = 0; row < 2; row++) for (let k = 0; k < nB; k++) { const a = (k + (row % 2) * 0.5) / nB * 6.28; if (Math.cos(a) < -0.75) continue;
        P.add(pillow().clone().scale(0.72, 0.3, 0.46), BC[(k * 3 + row) % 4], Math.sin(a) * rr, H + 0.4 + row * 0.27, Math.cos(a) * rr, a); } }
      P.use('metal'); const G = '#4b5530', Gd = '#3a4226', V = THREE.Vector3, y0 = H + 0.25;
      const tube = (a, b, r0, r1, col) => { const v = new V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(), g = new THREE.CylinderGeometry(r1, r0, L, 10); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), v.normalize())); P.add(g, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
      for (const s2 of [-1, 1]) { P.add(new THREE.TorusGeometry(0.36, 0.11, 8, 16), '#1c1c1a', s2 * 0.8, y0 + 0.47, 0, Math.PI / 2); tube([s2 * 0.25, y0 + 0.4, -0.2], [s2 * 1.0, y0 + 0.05, -2.4], 0.08, 0.06, Gd); }
      P.box(0.8, 0.35, 1.0, 0, y0 + 0.35, 0, G); for (const s2 of [-1, 1]) P.add(new THREE.BoxGeometry(0.7, 0.9, 0.05), G, s2 * 0.42, y0 + 1.05, 0.55, s2 * 0.15);
      tube([0, y0 + 0.95, -0.6], [0, y0 + 1.15, 0.6], 0.14, 0.14, Gd); tube([0, y0 + 1.15, 0.6], [0, y0 + 1.45, 3.0], 0.1, 0.085, G); tube([0, y0 + 1.45, 3.0], [0, y0 + 1.5, 3.35], 0.12, 0.12, '#2e3228');
      height = H + 1.6; break; }
    case 'gtower': {   // башня ворот: бетонный столб со скосом, светящиеся бойницы наружу (+z), зубчатый парапет, фонарь, антенна
      const H = 6.4; P.use('concrete'); P.box(w, H, d, 0, 0, 0, '#8e897e'); P.box(w + 0.3, 0.8, d + 0.3, 0, 0, 0, '#77736a'); P.box(w + 0.2, 0.2, d + 0.2, 0, H, 0, '#74706a');
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { P.box(0.6, 0.6, 0.25, -w / 2 + 0.3 + k * (w - 0.6) / 2, H + 0.2, s * (d / 2 - 0.12), '#8a857a'); P.box(0.25, 0.6, 0.6, s * (w / 2 - 0.12), H + 0.2, -d / 2 + 0.3 + k * (d - 0.6) / 2, '#8a857a'); }
      for (const y of [2.2, 4.6]) { P.box(1.0, 0.3, 0.06, 0, y, d / 2 + 0.01, '#ffcc70'); P.box(0.06, 0.3, 0.8, w / 2 + 0.01, y, 0, '#ffcc70'); P.box(0.06, 0.3, 0.8, -w / 2 - 0.01, y, 0, '#ffcc70'); }
      P.box(1.1, 2.1, 0.06, 0, 0.8, -d / 2 - 0.01, '#3a3e3a'); P.box(0.3, 0.2, 0.2, 0, 3.4, d / 2 + 0.15, '#ffe2a0');
      P.use('metal'); P.cyl(0.03, 2.4, w * 0.3, H + 0.2, -d * 0.3, '#2a2c28', 5);
      height = H + 0.8; break; }
    case 'barracks': {   // казарма: два этажа, бетонный цоколь, оштукатуренные стены, окна (часть горит), двускатная крыша из жести, трубы, крыльцо
      const h = 6.0, wc = '#a49a80', rs = 0.42, rh = Math.tan(rs) * d / 2;
      P.use('concrete'); P.box(w + 0.3, 0.6, d + 0.3, 0, 0, 0, '#6e6a62');
      P.use('plaster'); P.box(w, h - 0.6, d, 0, 0.6, 0, wc); P.box(w + 0.1, 0.14, d + 0.1, 0, 3.3, 0, '#8a826c');
      { const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, rh); sh.lineTo(-d / 2, 0); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: false });
        P.add(g, wc, w / 2 - 0.2, h, 0, Math.PI / 2); P.add(g.clone(), wc, -w / 2, h, 0, Math.PI / 2); }
      P.use('metal'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(w + 0.6, 0.12, d / 2 / Math.cos(rs) + 0.5), '#6a5a4a', 0, h + rh / 2 + 0.05, s * d / 4, 0, s * rs, 0);
      P.box(w + 0.6, 0.16, 0.25, 0, h + rh, 0, '#5a4a3c');
      P.use('concrete'); for (const x of [-w * 0.3, w * 0.05, w * 0.35]) P.box(0.6, 1.6, 0.6, x, h + rh * 0.4, -d * 0.12, '#7a6a5a');
      const cols = Math.max(3, Math.floor(w / 2.4));
      for (const [side, n2, len] of [[0, cols, w], [1, cols, w], [2, 2, d], [3, 2, d]]) for (let c = 0; c < n2; c++) for (const y of [1.4, 4.0]) {
        const u = -len / 2 + (c + 0.5) * len / n2; if (side === 0 && y < 2 && Math.abs(u) < 1.2) continue; windowAt(P, w, d, side, u, y, 1.0, 1.25, R() < 0.35 ? 1 : winKind(R)); }
      P.use('wood'); P.box(1.4, 2.3, 0.12, 0, 0.6, d / 2 + 0.03, '#4a3a2a'); P.use('concrete'); P.box(2.4, 0.5, 1.4, 0, 0, d / 2 + 0.7, '#7a766e'); P.box(2.4, 0.12, 1.4, 0, 3.0, d / 2 + 0.7, '#6a665e');
      P.box(0.26, 0.2, 0.22, 0, 2.75, d / 2 + 0.2, '#ffe2a0');
      height = h + rh; break; }
    case 'apc': {   // БТР: 8 колёс, корпус со скосами, башенка с пулемётом, смотровые щели
      P.use('metal'); const G = o.black ? '#2c2e30' : o.sand ? '#a28c5e' : '#55603e', Gd = o.black ? '#1e2022' : o.sand ? '#86704a' : '#46512f';
      for (let k = 0; k < 4; k++) for (const s2 of [-1, 1]) P.add(new THREE.CylinderGeometry(0.48, 0.48, 0.36, 14), '#1c1c1a', s2 * 1.25, 0.48, -1.9 + k * 1.25, 0, 0, Math.PI / 2);
      P.box(2.4, 1.1, 6.4, 0, 0.55, 0, G); P.add(new THREE.BoxGeometry(2.3, 0.8, 1.3), G, 0, 1.15, 3.35, 0, 0.55, 0); P.add(new THREE.BoxGeometry(2.6, 0.55, 5.6), Gd, 0, 1.85, -0.3);
      P.cyl(0.55, 0.55, 0, 2.1, 0.6, G, 12); P.add(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 8), '#2a2c28', 0, 2.4, 1.6, 0, Math.PI / 2, 0);
      for (const s2 of [-1, 1]) P.box(0.05, 0.3, 0.5, s2 * 1.31, 1.3, 2.4, '#2a3a44');
      height = 2.7; break; }
    case 'aapit': {   // зенитка в гнезде: кольцо мешков, поворотная платформа, спаренные стволы вверх, сиденье, ящики с лентами
      const rr = Math.min(w, d) / 2 - 0.3, BC = ['#8a7c5e', '#7e7054', '#958564', '#837556'];
      P.use('canvas'); { const nB = Math.round((rr + 0.3) * 6.28 / 0.74); for (let row = 0; row < 3; row++) for (let k = 0; k < nB; k++) { const a = (k + (row % 2) * 0.5) / nB * 6.28; if (Math.cos(a) < -0.85) continue;
        P.add(pillow().clone().scale(0.72, 0.3, 0.46), BC[(k * 3 + row) % 4], Math.sin(a) * (rr + 0.3), 0.15 + row * 0.27, Math.cos(a) * (rr + 0.3), a); } }
      P.use('metal'); const G = '#4b5530', Gd = '#3a4226', V = THREE.Vector3;
      const tube = (a, b, r0, r1, col) => { const v = new V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(), g = new THREE.CylinderGeometry(r1, r0, L, 10); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), v.normalize())); P.add(g, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
      P.cyl(1.1, 0.3, 0, 0, 0, Gd, 14); P.cyl(0.35, 0.8, 0, 0.3, 0, G, 10); P.box(1.4, 0.6, 1.0, 0, 1.0, 0, G);
      for (const s2 of [-0.28, 0.28]) { tube([s2, 1.4, -0.3], [s2, 2.0, 0.6], 0.12, 0.12, Gd); tube([s2, 2.0, 0.6], [s2, 3.4, 2.6], 0.05, 0.05, '#2a2c28'); }
      P.box(0.5, 0.1, 0.5, -0.9, 1.0, -0.3, '#2a2c28'); P.box(0.1, 0.5, 0.5, -1.15, 1.1, -0.3, '#2a2c28');
      P.use('wood'); P.box(0.7, 0.4, 0.4, rr - 0.9, 0.05, -rr + 1.2, '#55633a'); P.box(0.7, 0.4, 0.4, rr - 1.1, 0.45, -rr + 1.2, '#4e5a34');
      height = 3.4; break; }
    case 'bigwall': {   // огромная стальная стена: панели с рёбрами, пояса, галерея с перилами наверху
      const H = 14; P.use('metal'); P.box(w + 0.3, H + 8, d, 0, -8, 0, '#6c6e6a'); P.box(w + 0.1, 1.2, d + 0.6, 0, 0, 0, '#5a5c58');
      for (let k = 0; k <= 4; k++) P.box(0.35, H, d + 0.25, -w / 2 + k * w / 4, 0, 0, '#5c5e5a');
      for (const y of [4.5, 9]) P.box(w, 0.3, d + 0.2, 0, y, 0, '#5e605c');
      P.box(w, 0.2, d + 1.0, 0, H, 0, '#4e504c'); for (const s of [-1, 1]) P.box(w, 0.06, 0.06, 0, H + 1.0, s * (d / 2 + 0.45), '#3a3c38');
      height = H + 1; break; }
    case 'bwtower': {   // вышка стальной стены: стальной столб, остеклённая будка со светом, крыша
      const H = 18; P.use('metal'); P.box(w * 0.8, H + 8, d * 0.8, 0, -8, 0, '#62645f'); P.box(8.4, 14 + 8, 2, 0, -8, 0, '#6c6e6a'); P.box(8.4, 1.2, 2.6, 0, 0, 0, '#5a5c58'); for (const y of [4.5, 9]) P.box(8.4, 0.3, 2.2, 0, y, 0, '#5e605c'); P.box(8.4, 0.2, 3, 0, 14, 0, '#4e504c');   // полная секция стены сквозь вышку — без зазоров P.box(w + 0.6, 0.3, d + 0.6, 0, H, 0, '#4e504c');
      P.box(w, 2.4, d, 0, H + 0.3, 0, '#5a5c58'); for (const [x, z, a] of [[0, d / 2 + 0.01, 0], [0, -d / 2 - 0.01, 0], [w / 2 + 0.01, 0, Math.PI / 2], [-w / 2 - 0.01, 0, Math.PI / 2]]) P.box(w * 0.7, 1.0, 0.05, x, H + 1.2, z, '#ffd27a', a);
      P.box(w + 0.8, 0.3, d + 0.8, 0, H + 2.7, 0, '#3e403c'); P.cyl(0.04, 3, 0, H + 3, 0, '#2a2c28', 5);
      height = H + 3; break; }
    case 'radarst': {   // РЛС: восьмигранное бетонное основание с перилами и лестницей, колонна-поворотник, большая решётчатая антенна, красный огонь
      P.use('concrete'); P.add(new THREE.CylinderGeometry(w * 0.36, w * 0.46, 2.6, 8), '#8a8a82', 0, 1.3, 0); P.add(new THREE.CylinderGeometry(w * 0.37, w * 0.37, 0.18, 8), '#76766e', 0, 2.66, 0);
      P.use('metal'); for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28, rr = w * 0.36; P.box(0.05, 0.9, 0.05, Math.cos(a) * rr, 2.7, Math.sin(a) * rr, '#3a3e3a'); }
      P.add(new THREE.TorusGeometry(w * 0.36, 0.03, 4, 24), '#3a3e3a', 0, 3.55, 0, 0, Math.PI / 2);
      for (let k = 0; k < 8; k++) P.beam([w * 0.47 + 0.6, k * 0.33, -1.2 + k * 0.3], [w * 0.47 + 0.6, k * 0.33 + 0.05, -0.6 + k * 0.3], 0.08, '#4a4e48');   // ступени
      for (const s2 of [-0.5, 0.5]) P.beam([w * 0.47 + 0.6 + s2, 0, -1.2], [w * 0.47 + 0.6 + s2, 2.7, 1.3], 0.06, '#3a3e3a');
      P.cyl(0.9, 1.6, 0, 2.7, 0, '#5a6048', 12); P.cyl(0.5, 1.1, 0, 4.3, 0, '#4a5040', 10);
      const AW = w * 0.82, AH = 3.6, y0 = 5.6, tl = 0.32;   // антенна: решётка ячейками, слегка изогнута, наклонена назад
      const at = (x, y) => [x, y0 + y * Math.cos(tl), 0.6 - y * Math.sin(tl) - (x * x) / (AW * 2.2)];
      for (let i = 0; i <= 10; i++) { const x = -AW / 2 + AW * i / 10; P.beam(at(x, 0), at(x, AH), i % 5 === 0 ? 0.09 : 0.04, '#3e443c'); }
      for (let j = 0; j <= 6; j++) { const y = AH * j / 6; for (let i = 0; i < 10; i++) P.beam(at(-AW / 2 + AW * i / 10, y), at(-AW / 2 + AW * (i + 1) / 10, y), j % 3 === 0 ? 0.08 : 0.035, '#3e443c'); }
      P.beam([0, 5.3, 0.3], at(0, AH * 0.5), 0.14, '#3a4038'); P.beam([0, 5.3, 0.3], at(-AW / 2, AH * 0.3), 0.08, '#3a4038'); P.beam([0, 5.3, 0.3], at(AW / 2, AH * 0.3), 0.08, '#3a4038');
      P.box(1.2, 0.9, 1.0, 0, 4.9, 0, '#4e5444'); P.box(0.18, 0.18, 0.18, 0, y0 + AH + 0.25, 0.6 - AH * Math.sin(tl), '#ff4a2a');
      P.use('wood'); P.box(1.1, 0.5, 0.6, -w * 0.3, 2.78, w * 0.12, '#55633a'); P.use('metal'); P.cyl(0.3, 0.9, w * 0.25, 2.78, -w * 0.15, '#3e5a34', 10);
      height = y0 + AH; break; }
    case 'kung': {   // военный кунг: трёхосное шасси, кабина, будка-фургон с дверью, лесенкой, окошком, антенной
      P.use('metal'); const G = '#4e5a36', Gd = '#3e4a2c'; const L = w, Wd = d;
      for (const z of [-L * 0.3, -L * 0.12, L * 0.33]) for (const s2 of [-1, 1]) P.add(new THREE.CylinderGeometry(0.5, 0.5, 0.38, 14), '#1c1c1a', s2 * (Wd / 2 - 0.2), 0.5, z, 0, 0, Math.PI / 2);
      P.box(Wd - 0.5, 0.35, L - 0.4, 0, 0.75, 0, '#2a2c28');
      P.box(Wd, 1.6, L * 0.26, 0, 1.0, L * 0.36, G); P.box(Wd - 0.2, 0.55, 0.05, 0, 1.95, L * 0.49, '#2a3a44'); P.box(Wd - 0.1, 0.5, 0.4, 0, 0.75, L * 0.5, Gd);
      P.box(Wd, 2.3, L * 0.66, 0, 1.15, -L * 0.15, G); P.box(Wd + 0.06, 0.08, L * 0.66 + 0.06, 0, 3.45, -L * 0.15, Gd);
      P.box(0.85, 1.7, 0.06, Wd * 0.18, 1.3, -L * 0.48, Gd); P.box(0.5, 0.35, 0.06, -Wd * 0.22, 2.4, -L * 0.48, '#e8c070');
      for (let k = 0; k < 4; k++) P.box(0.7, 0.04, 0.2, Wd * 0.18, 0.2 + k * 0.3, -L * 0.5 - 0.15, '#2a2c28');
      P.box(0.4, 0.3, 0.6, -Wd * 0.3, 3.5, -L * 0.3, '#3a4430'); P.cyl(0.02, 2.2, Wd * 0.35, 3.5, -L * 0.05, '#2a2c28', 5);
      height = 3.5; break; }
    case 'apcpit': {   // БТР в капонире: кольцо мешков (проход сзади), 8-колёсный БТР с башенкой, маскировочная сеть над ним на стойках
      const rr = Math.min(w, d) / 2 - 0.2, BC = ['#8a7c5e', '#7e7054', '#958564', '#837556'];
      P.use('canvas'); { const nB = Math.round((rr + 0.3) * 6.28 / 0.74); for (let row = 0; row < 3; row++) for (let k = 0; k < nB; k++) { const a = (k + (row % 2) * 0.5) / nB * 6.28; if (Math.cos(a) < -0.8) continue;
        P.add(pillow().clone().scale(0.72, 0.3, 0.46), BC[(k * 3 + row) % 4], Math.sin(a) * (rr + 0.3) * (w / d), 0.15 + row * 0.27, Math.cos(a) * (rr + 0.3), a); } }
      P.use('metal'); const G = '#55603e', Gd = '#46512f';
      for (let k = 0; k < 4; k++) for (const s2 of [-1, 1]) P.add(new THREE.CylinderGeometry(0.48, 0.48, 0.36, 14), '#1c1c1a', s2 * 1.25, 0.48, -1.9 + k * 1.25, 0, 0, Math.PI / 2);
      P.box(2.4, 1.1, 6.4, 0, 0.55, 0, G); P.add(new THREE.BoxGeometry(2.3, 0.8, 1.3), G, 0, 1.15, 3.35, 0, 0.55, 0); P.add(new THREE.BoxGeometry(2.6, 0.55, 5.6), Gd, 0, 1.85, -0.3);
      P.cyl(0.55, 0.55, 0, 2.1, 0.6, G, 12); P.add(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 8), '#2a2c28', 0, 2.4, 1.6, 0, Math.PI / 2, 0);
      for (const s2 of [-1, 1]) P.box(0.05, 0.3, 0.5, s2 * 1.31, 1.3, 2.4, '#2a3a44');
      P.use('wood'); for (const [x, z] of [[-rr + 0.6, -0.2], [rr - 0.6, -0.2], [-rr + 0.6, -rr + 1.2], [rr - 0.6, -rr + 1.2]]) P.cyl(0.07, 3.0, x * (w / d), 0, z, '#4a3a28', 6);
      P.use('canvas'); { const g = new THREE.PlaneGeometry((rr * 2 - 0.6) * (w / d), rr - 0.4, 8, 5), pp = g.attributes.position; for (let i = 0; i < pp.count; i++) pp.setZ(i, -0.25 * Math.sin((pp.getX(i) / (rr * w / d) + 1) * 1.57) * Math.sin((pp.getY(i) / rr + 1) * 1.57));
        P.add(g, '#5a6238', 0, 3.0, -rr * 0.45, 0, -Math.PI / 2, 0); P.add(g.clone(), '#4a5230', 0, 2.98, -rr * 0.45, 0, Math.PI / 2, 0); }
      height = 3; break; }
    case 'gunpit': {   // капонир: кольцо мешков в 2–3 ряда на бревенчатой обшивке (проход сзади), дощатый пол, гаубица на станинах, гильзы и ящики, фонарь
      const rr = Math.min(w, d) / 2 - 0.4, BC = ['#8a7c5e', '#7e7054', '#958564', '#837556'];
      P.use('wood'); P.cyl(rr - 0.2, 0.06, 0, 0.02, 0, '#4a3a28', 20);
      for (let k = 0; k < 26; k++) { const a = k / 26 * 6.28; if (Math.cos(a) < -0.86) continue; P.add(new THREE.CylinderGeometry(0.13, 0.13, 1.0, 6), k % 2 ? '#5a4430' : '#4e3a28', Math.sin(a) * (rr - 0.15), 0.5, Math.cos(a) * (rr - 0.15)); }
      P.use('canvas'); { const nB = Math.round((rr + 0.3) * 6.28 / 0.74); for (let row = 0; row < 3; row++) for (let k = 0; k < nB; k++) { const a = (k + (row % 2) * 0.5) / nB * 6.28; if (Math.cos(a) < -0.82) continue;
        P.add(pillow().clone().scale(0.72, 0.3, 0.46), BC[(k * 3 + row) % 4], Math.sin(a) * (rr + 0.3 - row * 0.05), 0.15 + row * 0.27, Math.cos(a) * (rr + 0.3 - row * 0.05), a + ((k + row) % 3 - 1) * 0.05); } }
      {   // гаубица стволом вперёд (+z), станины назад (−z)
        const G = '#4b5530', Gd = '#3a4226', Gm = '#2e3228', Tyre = '#1c1c1a', V = THREE.Vector3;
        const tube = (a, b, r0, r1, col, seg = 12) => { const v = new V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(), g = new THREE.CylinderGeometry(r1, r0, L, seg);
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), v.normalize())); P.add(g, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
        const e = 0.38, ce = Math.cos(e), se = Math.sin(e), TY = 1.18, TZ = 0.15, at = (f, up = 0, x = 0) => [x, TY + se * f + ce * up, TZ + ce * f - se * up];   // точка на оси ствола: f вперёд, up — над осью
        P.use('metal');
        for (const s2 of [-1, 1]) {   // колёса: шина, диск, ступица, щиток-крыло
          P.add(new THREE.TorusGeometry(0.42, 0.13, 10, 20), Tyre, s2 * 0.98, 0.55, 0.1, Math.PI / 2);
          P.add(new THREE.CylinderGeometry(0.38, 0.38, 0.16, 18), Gd, s2 * 0.98, 0.55, 0.1, 0, 0, Math.PI / 2);
          P.add(new THREE.CylinderGeometry(0.13, 0.15, 0.3, 10), Gm, s2 * 1.04, 0.55, 0.1, 0, 0, Math.PI / 2);
          for (let k = 0; k < 6; k++) P.add(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 5), Gm, s2 * 1.07, 0.55 + Math.sin(k * 1.047) * 0.22, 0.1 + Math.cos(k * 1.047) * 0.22, 0, 0, Math.PI / 2);
          P.add(new THREE.CylinderGeometry(0.62, 0.62, 0.34, 16, 1, true, -1.1, 2.2), G, s2 * 0.98, 0.55, 0.1, 0, 0, Math.PI / 2);
          // станина: две балки коробчатого сечения, сужаются к сошнику; сошник, ручка, упор
          const sx = s2 * 0.32, ex = s2 * 1.35, ez = -3.3;
          tube([sx, 0.62, -0.2], [ex, 0.12, ez], 0.12, 0.08, Gd, 4);
          P.add(new THREE.BoxGeometry(0.55, 0.42, 0.06), Gm, ex + s2 * 0.05, 0.05, ez - 0.12, -s2 * 0.38, 0.5, 0);
          tube([ex, 0.18, ez + 0.2], [ex, 0.55, ez + 0.45], 0.025, 0.025, Gm, 5);
        }
        tube([-0.98, 0.55, 0.1], [0.98, 0.55, 0.1], 0.07, 0.07, Gm, 8);   // ось
        P.box(0.9, 0.38, 1.2, 0, 0.5, -0.1, G); P.box(0.7, 0.22, 0.7, 0, 0.88, 0.05, Gd);   // нижний станок, поворотный
        // щит: две половины с наклоном, вырез под ствол, верхняя кромка
        for (const s2 of [-1, 1]) { P.add(new THREE.BoxGeometry(0.85, 1.15, 0.05), G, s2 * 0.62, 1.2, 0.78, s2 * 0.12, -0.12, 0); P.add(new THREE.BoxGeometry(0.85, 0.06, 0.09), Gd, s2 * 0.62, 1.78, 0.84, s2 * 0.12, -0.12, 0); }
        P.add(new THREE.BoxGeometry(0.44, 0.42, 0.05), G, 0, 0.82, 0.86, 0, -0.12, 0);
        // люлька и цапфы, уравновешивающие колонки
        tube(at(-0.7), at(1.3), 0.19, 0.19, Gd, 12); P.add(new THREE.CylinderGeometry(0.1, 0.1, 0.62, 10), Gm, 0, TY, TZ, 0, 0, Math.PI / 2);
        for (const s2 of [-1, 1]) tube([s2 * 0.3, 0.7, -0.25], [s2 * 0.3, TY + 0.25, TZ + 0.35], 0.06, 0.05, Gm, 8);
        // противооткатные цилиндры над стволом
        for (const s2 of [-0.09, 0.09]) tube(at(-0.6, 0.27, s2), at(1.6, 0.27, s2), 0.075, 0.075, Gd, 10);
        tube(at(1.6, 0.27), at(1.75, 0.27), 0.1, 0.1, Gm, 10);
        // ствол: казённая часть, труба с утолщением, дульный тормоз с окнами
        P.add(new THREE.BoxGeometry(0.36, 0.34, 0.55), Gm, ...at(-0.95), 0, -e, 0);
        tube(at(-0.7), at(0.4), 0.16, 0.145, G, 14); tube(at(0.4), at(3.1), 0.12, 0.1, G, 14); tube(at(3.1), at(3.25), 0.105, 0.115, Gd, 14);
        tube(at(3.25), at(3.75), 0.15, 0.15, Gm, 12);
        for (const s2 of [-1, 1]) P.add(new THREE.BoxGeometry(0.05, 0.16, 0.12), '#141412', s2 * 0.15, ...at(3.42).slice(1), 0, -e, 0);
        // прицел и маховики наводки слева
        P.box(0.1, 0.22, 0.2, -0.32, TY + 0.15, TZ - 0.15, Gm); tube([-0.34, TY + 0.36, TZ - 0.2], [-0.34, TY + 0.36, TZ + 0.12], 0.04, 0.035, '#20221e', 8);
        P.add(new THREE.TorusGeometry(0.13, 0.018, 6, 14), Gm, -0.46, TY - 0.2, TZ - 0.3, Math.PI / 2); P.add(new THREE.TorusGeometry(0.11, 0.018, 6, 14), Gm, 0.46, TY - 0.25, TZ - 0.3, Math.PI / 2);
        // снаряды в деревянной стойке, стреляные гильзы, ящики
        P.use('wood'); P.box(1.3, 0.08, 0.36, rr - 1.4, 0.05, -1.6, '#5a4430'); P.box(1.3, 0.06, 0.36, rr - 1.4, 0.62, -1.6, '#5a4430');
        P.use('metal'); for (let k = 0; k < 6; k++) { const x = rr - 1.95 + k * 0.22; P.cyl(0.075, 0.6, x, 0.12, -1.6, '#b89a48', 10); P.add(new THREE.ConeGeometry(0.075, 0.26, 10), '#4a4e44', x, 0.85, -1.6); }
        for (let k = 0; k < 4; k++) P.add(new THREE.CylinderGeometry(0.075, 0.075, 0.55, 8), '#c8a650', -0.9 + k * 0.32, 0.08, -1.9 - (k % 2) * 0.3, k * 0.9, 0, Math.PI / 2);
        P.use('wood'); P.box(0.8, 0.5, 0.5, -rr + 1.4, 0.05, -1.0, '#5a6a3a'); P.box(0.8, 0.5, 0.5, -rr + 1.5, 0.55, -1.0, '#4e5a34'); P.box(0.8, 0.5, 0.5, -rr + 1.4, 0.05, -1.55, '#55633a');
      }
      P.box(0.18, 0.28, 0.18, -rr + 0.6, 1.05, 0.8, '#2a2622'); P.box(0.13, 0.2, 0.13, -rr + 0.6, 1.09, 0.8, '#ffd27a');
      height = 1.4; break; }
    case 'slight': {   // прожектор на треноге с ящиком-аккумулятором
      P.use('metal'); for (let k = 0; k < 3; k++) { const a = k / 3 * 6.28; P.beam([0, 1.7, 0], [Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6], 0.04, '#2a2a28'); }
      P.add(new THREE.CylinderGeometry(0.32, 0.26, 0.5, 14), '#3a3c3a', 0, 1.9, 0, 0, Math.PI / 2 - 0.25, 0); P.add(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 14), '#fff0b8', 0, 1.97, 0.26, 0, Math.PI / 2 - 0.25, 0);
      P.box(0.6, 0.45, 0.4, 0.6, 0, -0.4, '#4e5a3a'); height = 2.2; break; }
    case 'campfire': {   // костёр: кольцо камней, угли, поленья шалашом (сам огонь — addFire)
      P.use('rock'); for (let k = 0; k < 11; k++) { const a = k / 11 * 6.28; P.rock(R, 0.3, 0.22, 0.26, Math.cos(a) * 0.85, 0.05, Math.sin(a) * 0.85, k % 2 ? '#6a645a' : '#7a7468', false, 1); }
      P.use('wood'); P.cyl(0.62, 0.06, 0, 0.02, 0, '#1a120c', 12); P.cyl(0.4, 0.05, 0, 0.06, 0, '#ff8a3a', 10);
      for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28; P.beam([Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.55], [Math.cos(a) * 0.08, 0.75, Math.sin(a) * 0.08], 0.06, '#3a2a1a'); }
      height = 0.6; break; }
    case 'well': {   // колодец: отмостка из плит, сруб из тёсаного камня с раствором и мхом, столбы с подкосами, тесовая крыша с коньком, ворот с цепью, ведро, корыто
      const rr = Math.max(1.15, r * 0.72), cs = ['#8c8478', '#9c9486', '#7a7266', '#a8a090', '#867e70'];
      P.use('rock'); for (let k = 0; k < 22; k++) { const a = k / 22 * 6.28, r2 = rr + 0.9 + (k % 2) * 0.35; P.add(new THREE.BoxGeometry(0.75, 0.1, 0.5), ['#7e7262', '#8a7e6a', '#6e6456'][k % 3], Math.cos(a) * r2, 0.03, Math.sin(a) * r2, -a, 0, 0); }   // отмостка
      P.use('concrete'); P.cyl(rr + 0.12, 0.9, 0, 0, 0, '#6e675c', 18);   // раствор (основа сруба)
      P.use('rock'); for (let row = 0; row < 4; row++) for (let k = 0; k < 16; k++) { const a = (k + (row % 2) * 0.5) / 16 * 6.28; P.add(new THREE.BoxGeometry(0.44, 0.21, 0.3), cs[(k * 3 + row) % 5], Math.cos(a) * (rr + 0.08), 0.02 + row * 0.23, Math.sin(a) * (rr + 0.08), -a + Math.PI / 2, 0, 0); }
      for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28; P.add(new THREE.BoxGeometry(0.5, 0.12, 0.42), '#a49c8c', Math.cos(a) * (rr + 0.06), 0.94, Math.sin(a) * (rr + 0.06), -a + Math.PI / 2, 0, 0); }   // венчающий камень
      P.use('foliage'); for (let k = 0; k < 7; k++) { const a = R() * 6.28; P.rock(R, 0.3, 0.1, 0.22, Math.cos(a) * (rr + 0.22), 0.1 + R() * 0.5, Math.sin(a) * (rr + 0.22), '#55682c', false, 1); }   // мох
      P.use('metal'); P.cyl(rr - 0.12, 0.05, 0, 0.7, 0, '#0c1012', 16);   // тёмная вода в глубине
      const wd = '#5a4430', dk = '#46341f'; P.use('wood');
      for (const s2 of [-1, 1]) { P.box(0.22, 2.9, 0.22, s2 * (rr + 0.12), 0, 0, wd); P.beam([s2 * (rr + 0.12), 1.2, 0], [s2 * (rr + 0.12), 2.2, 0.55], 0.07, dk); P.beam([s2 * (rr + 0.12), 1.2, 0], [s2 * (rr + 0.12), 2.2, -0.55], 0.07, dk); }
      P.add(new THREE.CylinderGeometry(0.14, 0.14, 2 * rr + 0.4, 10), '#6a5236', 0, 1.95, 0, 0, 0, Math.PI / 2);   // ворот
      P.beam([rr + 0.25, 1.95, 0], [rr + 0.25, 1.95, 0.45], 0.05, dk); P.beam([rr + 0.25, 1.95, 0.45], [rr + 0.6, 1.95, 0.45], 0.05, dk);   // рукоять
      P.use('metal'); P.box(0.03, 0.75, 0.03, 0.15, 1.2, 0, '#2a2a28'); P.use('wood'); P.cyl(0.19, 0.3, 0.15, 0.92, 0, '#6a5236', 10); P.use('metal'); P.cyl(0.2, 0.04, 0.15, 1.12, 0, '#3a3a36', 10); P.cyl(0.2, 0.04, 0.15, 0.94, 0, '#3a3a36', 10);
      P.use('wood'); P.cyl(0.2, 0.3, rr + 0.7, 0, 0.6, '#5e4a32', 10); P.box(1.4, 0.3, 0.5, -rr - 0.9, 0, 0.6, '#5a4430'); P.box(1.3, 0.04, 0.4, -rr - 0.9, 0.29, 0.6, '#2a3a40');   // ведро у сруба, корыто с водой
      const ang = 0.6, half = 1.35, sl = half / Math.cos(ang), y0 = 2.9;
      for (const s2 of [-1, 1]) for (let k = 0; k < 7; k++) { const zz = s2 * half * (1 - (k + 0.5) / 7), yy = y0 + (half - Math.abs(zz)) * Math.tan(ang); P.add(new THREE.BoxGeometry(2 * rr + 1.1, 0.07, sl / 7 + 0.05), ['#6a5a48', '#5e5040', '#74644e', '#665646'][(k + (s2 > 0 ? 1 : 0)) % 4], 0, yy, zz, 0, s2 * ang, 0); }
      P.add(new THREE.BoxGeometry(2 * rr + 1.2, 0.14, 0.18), dk, 0, y0 + half * Math.tan(ang) + 0.03, 0);   // конёк
      for (const sx of [-1, 1]) { const sh = new THREE.Shape(); sh.moveTo(-half, 0); sh.lineTo(half, 0); sh.lineTo(0, half * Math.tan(ang)); sh.lineTo(-half, 0); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: false }); g.rotateY(Math.PI / 2); P.add(g, '#5a4632', sx * (rr + 0.2), y0, 0); }
      P.use('foliage'); for (let k = 0; k < 5; k++) P.rock(R, 0.35, 0.06, 0.3, (R() - 0.5) * 2 * rr, y0 + 0.5 + R() * 0.2, (R() - 0.5) * 1.6, '#5a6a30', false, 1);   // мох на крыше
      height = 4.0; break; }
    case 'barric': {   // баррикада из досок: щиты на подкосах + мешки + ящики (варианты k)
      const kk = o.k | 0; P.use('wood'); const pl = ['#6a5238', '#5e4632', '#7a6044', '#54402c'];
      const nP = Math.round(w / 0.32); for (let i = 0; i < nP; i++) { const x = -w / 2 + (i + 0.5) * w / nP; P.add(new THREE.BoxGeometry(0.3, 1.5 + (i % 3) * 0.12 + (kk === 2 ? 0.3 : 0), 0.06), pl[(i * 7 + kk) % 4], x, 0.8, 0, 0, -0.12, (R() - 0.5) * 0.04); }
      for (const y of [0.45, 1.2]) P.add(new THREE.BoxGeometry(w, 0.12, 0.06), '#4a3826', 0, y, -0.1, 0, -0.12, 0);
      for (let i = 0; i < 3; i++) { const x = -w / 2 + 0.4 + i * (w - 0.8) / 2; P.box(0.12, 1.9, 0.12, x, 0, 0.05, '#4a3826'); P.beam([x, 1.4, -0.08], [x, 0, -0.95], 0.06, '#4a3826'); }
      P.use('canvas'); const nb = kk === 1 ? 10 : 5; for (let i = 0; i < nb; i++) P.add(new THREE.SphereGeometry(0.42, 8, 5).scale(1.1, 0.48, 0.7), ['#b0a07a', '#a69672', '#bba985'][i % 3], -w / 2 + 0.5 + (i % 5) * (w - 1) / 4, 0.2 + Math.floor(i / 5) * 0.34, 0.45);
      P.use('wood'); if (kk !== 1) { P.box(0.8, 0.6, 0.6, w / 2 - 0.6, 0, 0.6, '#5a6a3a'); P.box(0.7, 0.5, 0.55, w / 2 - 0.6, 0.6, 0.6, '#6a5a3a'); }
      if (kk === 3) { P.add(new THREE.BoxGeometry(1.3, 2.0, 0.08), '#6e5640', -w * 0.15, 1.0, 0.2, 0.15, 0, 0); P.add(new THREE.TorusGeometry(0.35, 0.05, 6, 16), '#8a6a2a', -w * 0.15, 1.15, 0.26, 0.15, 0, 0); }
      height = 1.7; break; }
    case 'forge': {   // кузница: фахверк, открытый фасад с горном (огонь), наковальня, вывеска-подкова, тесовая крыша, бочки, инструменты
      const H2 = 3.4, rh = d * 0.45, W2 = w / 2, D2 = d / 2, pl = ['#6a5038', '#5e4632', '#735840'];
      P.use('rock'); P.box(w, 0.6, d, 0, 0, 0, '#7a7266');
      P.use('plaster'); P.box(w, H2 - 0.6, 0.25, 0, 0.6, -D2, '#c8bca4'); for (const sx of [-1, 1]) P.box(0.25, H2 - 0.6, d, sx * W2, 0.6, 0, '#c8bca4');
      P.use('wood'); for (const [x, z, h2, rx, rz] of [[-W2, -D2 - 0.02, H2, 0, 0], [W2, -D2 - 0.02, H2, 0, 0], [0, -D2 - 0.02, H2, 0, 0], [-W2 / 2, -D2 - 0.02, H2, 0, 0.5], [W2 / 2, -D2 - 0.02, H2, 0, -0.5]]) P.add(new THREE.BoxGeometry(0.2, h2, 0.08), '#4a3424', x, h2 / 2, z, 0, rx, rz);   // фахверк
      for (const sx of [-1, 1]) { P.box(0.25, H2, 0.25, sx * (W2 - 0.1), 0, D2, '#4a3424'); } P.box(w, 0.3, 0.3, 0, H2 - 0.3, D2, '#4a3424');
      const hx = -w * 0.12, hz = d * 0.2;   // горн
      P.use('rock'); P.box(2.0, 0.9, 1.6, hx, 0, hz - 0.3, '#6a625a'); P.box(1.5, 0.1, 1.1, hx, 0.9, hz - 0.3, '#2a1a12'); P.box(1.2, 2.0, 1.0, hx, 0.9, -D2 + 0.6, '#5e564e'); P.box(0.8, 2.2, 0.8, hx, H2, -D2 + 0.6, '#5e564e');
      P.box(0.9, 0.25, 0.7, hx, 0.95, hz - 0.3, '#ff9a40');   // жар
      P.use('metal'); P.box(0.7, 0.5, 0.3, w * 0.2, 0, hz + 0.5, '#3a3a38'); P.box(0.9, 0.22, 0.32, w * 0.2, 0.5, hz + 0.5, '#4a4a48'); P.add(new THREE.ConeGeometry(0.12, 0.4, 6), '#4a4a48', w * 0.2 + 0.6, 0.62, hz + 0.5, 0, 0, Math.PI / 2);   // наковальня
      for (let k = 0; k < 4; k++) P.box(0.04, 0.6, 0.04, W2 - 0.4 - k * 0.2, 1.4, -D2 + 0.2, '#2a2a28');   // инструменты на стене
      P.use('wood'); P.cyl(0.3, 0.8, W2 - 0.6, 0, D2 - 0.6, '#5a4430', 10); P.cyl(0.32, 0.05, W2 - 0.6, 0.78, D2 - 0.6, '#1a2a30', 10);
      P.use('canvas'); P.box(0.05, 1.6, 1.0, W2 + 0.35, 1.5, D2 - 0.4, '#5a2a24'); P.add(new THREE.TorusGeometry(0.3, 0.06, 6, 14, Math.PI * 1.4), '#c8b080', W2 + 0.39, 2.3, D2 - 0.4, 0, Math.PI / 2, Math.PI * 1.3);   // вывеска-подкова
      P.use('metal'); P.cyl(0.04, 1.0, W2 + 0.2, 2.9, D2 - 0.4, '#2a2a28', 5);
      const half = D2 + 0.5, ang = Math.atan2(rh, D2), sl = half / Math.cos(ang); P.use('wood');
      for (const s2 of [-1, 1]) { const nR2 = Math.round(sl / 0.3); for (let k = 0; k < nR2; k++) { const zz = s2 * half * (1 - (k + 0.5) / nR2), yy = H2 + rh * (1 - Math.abs(zz) / D2);
        P.add(new THREE.BoxGeometry(w + 0.8, 0.08, sl / nR2 + 0.04), ['#6a6052', '#5c5448', '#74685a'][k % 3], 0, yy + 0.05, zz, 0, s2 * ang, 0); } }
      for (const sx of [-1, 1]) { const sh = new THREE.Shape(); sh.moveTo(-D2, 0); sh.lineTo(D2, 0); sh.lineTo(0, rh); sh.lineTo(-D2, 0); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.15, bevelEnabled: false }); g.rotateY(Math.PI / 2); P.use('wood'); P.add(g, pl[1], sx * W2 - (sx > 0 ? 0.15 : 0), H2, 0); }
      height = H2 + rh; break; }
    case 'silos': {   // бетонные силосы в ряд: потёки, пояса, конические шапки, галерея поверху, лестница
      const nS = 4, r = d / 2, h = 10.5, cs = ['#b6ae9c', '#aca492', '#bcb4a2', '#a49c8a'];
      for (let i = 0; i < nS; i++) { const x = -w / 2 + r + i * (w - 2 * r) / (nS - 1);
        P.use('concrete'); P.cyl(r, h, x, 0, 0, cs[i], 18);
        for (let k = 1; k < 5; k++) P.cyl(r + 0.03, 0.12, x, k * h / 5, 0, '#8a8476', 18);   // пояса
        for (let k = 0; k < 7; k++) { const a = R() * 6.28, sh = 2 + R() * 5; P.add(new THREE.BoxGeometry(0.18 + R() * 0.2, sh, 0.04), R() < 0.5 ? '#8a8270' : '#7a7466', x + Math.cos(a) * (r + 0.01), h - sh / 2 - R() * 1.5, Math.sin(a) * (r + 0.01), -a + Math.PI / 2); }   // потёки
        P.use('metal'); P.add(new THREE.ConeGeometry(r + 0.1, 1.0, 18), '#8a8478', x, h + 0.5, 0); }
      P.use('wood'); P.box(w - 2 * r + 0.6, 0.25, 1.2, 0, h + 0.9, 0, '#6a5a46'); P.box(w - 2 * r + 0.6, 0.9, 0.05, 0, h + 1.15, 0.6, '#5a4a38');   // галерея
      P.use('metal'); for (let k = 0; k < 2; k++) P.box(0.05, h, 0.05, -w / 2 + r - 0.25 + k * 0.5, 0, r + 0.15, '#3a3a38');
      for (let y = 0.4; y < h; y += 0.4) P.box(0.55, 0.04, 0.04, -w / 2 + r, y, r + 0.15, '#3a3a38');   // лестница
      height = h + 1; break; }
    case 'whouse': {   // деревянный корпус элеватора: tall — надстройка над силосами (двускатная, мешки по краю, флаг); flat — склад с террасой (перила, мешки, фонари)
      const H2 = o.tall ? 14.5 : 5.6, pl = ['#8a7a64', '#7e6e58', '#968670', '#74664f'];
      P.use('wood'); for (const s2 of [-1, 1]) for (let x = -w / 2 + 0.2; x < w / 2; x += 0.4) P.box(0.38, H2, 0.12, x, 0, s2 * d / 2, pl[((x * 7 + 9) | 0) & 3]);
      for (const sx of [-1, 1]) for (let z = -d / 2 + 0.2; z < d / 2; z += 0.4) P.box(0.12, H2, 0.38, sx * w / 2, 0, z, pl[((z * 7 + 9) | 0) & 3]);
      for (let fl = 0; fl < (o.tall ? 3 : 2); fl++) for (let i = 0; i < Math.max(1, Math.round(w / 3.5)); i++) { const x = -w / 2 + (i + 0.5) * w / Math.max(1, Math.round(w / 3.5)), y = (o.tall ? 9.5 : 1.2) + fl * 2.2;
        P.box(0.8, 1.0, 0.06, x, y, d / 2 + 0.03, fl === 0 && !o.tall && i % 2 ? '#e8b060' : '#2a2620'); P.box(0.95, 0.1, 0.1, x, y - 0.06, d / 2 + 0.05, '#5a4a38'); }
      if (o.tall) { const rh = d * 0.4, half = d / 2 + 0.4, ang = Math.atan2(rh, d / 2), sl = half / Math.cos(ang);
        for (const s2 of [-1, 1]) { const nR2 = Math.round(sl / 0.4); for (let k = 0; k < nR2; k++) { const zz = s2 * half * (1 - (k + 0.5) / nR2), yy = H2 + rh * (1 - Math.abs(zz) / (d / 2));
          P.add(new THREE.BoxGeometry(w + 0.6, 0.1, sl / nR2 + 0.05), ['#6a6258', '#76695a', '#5e584e'][k % 3], 0, yy + 0.06, zz, 0, s2 * ang, 0); } }
        P.use('canvas'); for (let k = 0; k < 8; k++) P.add(new THREE.SphereGeometry(0.4, 8, 5).scale(1.1, 0.5, 0.7), '#c8b48a', -w / 2 + 0.6 + k * (w - 1.2) / 7, H2 + 0.1, d / 2 + 0.2);
        P.use('metal'); P.cyl(0.05, 4, w * 0.3, H2 + rh - 0.2, 0, '#3a3a38', 6); P.use('canvas'); P.box(0.04, 1.2, 1.6, w * 0.3, H2 + rh + 2.4, 0.82, '#a01c1c'); P.box(0.05, 0.5, 0.5, w * 0.3, H2 + rh + 2.75, 0.85, '#e8d8c0');
        height = H2 + rh; }
      else { P.use('concrete'); P.box(w + 0.2, 0.2, d + 0.2, 0, H2, 0, '#8a8478');   // плоская крыша-терраса
        P.use('metal'); for (const s2 of [-1, 1]) { P.box(w, 0.05, 0.05, 0, H2 + 1.0, s2 * (d / 2), '#3a3a38'); P.box(0.05, 0.05, d, s2 * (w / 2), H2 + 1.0, 0, '#3a3a38'); }
        for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 6) for (const s2 of [-1, 1]) P.box(0.05, 1.0, 0.05, x, H2, s2 * d / 2, '#3a3a38');
        P.use('canvas'); for (let k = 0; k < 14; k++) P.add(new THREE.SphereGeometry(0.42, 8, 5).scale(1.1, 0.5, 0.7), ['#c8b48a', '#bca878', '#d2c098'][k % 3], -w * 0.35 + (k % 5) * 0.9, H2 + 0.3 + Math.floor(k / 5) * 0.36, d * 0.3 + (k % 2) * 0.3);
        P.use('wood'); P.box(1.0, 0.7, 0.7, w * 0.3, H2 + 0.2, -d * 0.2, '#6a5236'); P.box(0.8, 0.6, 0.6, w * 0.3, H2 + 0.9, -d * 0.2, '#74593a');
        P.use('metal'); for (const sx of [-1, 1]) { P.cyl(0.05, 2.2, sx * (w / 2 - 0.3), H2 + 0.2, d / 2 - 0.3, '#2a2a28', 6); P.box(0.3, 0.3, 0.3, sx * (w / 2 - 0.3), H2 + 2.4, d / 2 - 0.3, '#ffd890'); }
        height = H2 + 1; }
      break; }
    case 'farmhouse': {   // каменный дом под черепицей: штукатурка с проплешинами камня, 2 этажа окон со ставнями, дверь, труба, ящики с цветами
      const H2 = 5.2, rh = d * 0.42, wallC = o.stone ? '#9c9282' : '#d6caae', stC = o.stone ? ['#857c6e', '#b2a998', '#73695c', '#a69a86'] : ['#a8987c', '#9a8a70', '#b4a486'], tile = ['#a8482c', '#b4552f', '#9a4028', '#c0603a'];
      P.use('rock'); P.box(w + 0.2, 0.5, d + 0.2, 0, 0, 0, '#8a8070');
      P.use(o.stone ? 'rock' : 'plaster'); P.box(w, H2 - 0.5, d, 0, 0.5, 0, wallC);
      for (let k = 0; k < (o.stone ? 110 : 16); k++) { const s2 = R() < 0.5 ? -1 : 1, x = (R() - 0.5) * (w - 1), y = 0.6 + R() * (H2 - 1.4), sw = 0.4 + R() * 0.8; P.box(sw, 0.25 + R() * 0.3, 0.05, x, y, s2 * (d / 2 + 0.01), stC[k % stC.length]); }
      if (o.stone) for (let k = 0; k < 50; k++) { const sx = R() < 0.5 ? -1 : 1, z = (R() - 0.5) * (d - 0.6), y = 0.6 + R() * (H2 - 1.2); P.box(0.05, 0.25 + R() * 0.25, 0.3 + R() * 0.5, sx * (w / 2 + 0.01), y, z, stC[k % stC.length]); }   // кладка на торцах
      if (o.stone) { P.use('metal'); P.box(0.15, 0.3, 0.15, w * 0.1 + 0.75, 2.7, d / 2 + 0.12, '#2a2620'); P.box(0.12, 0.18, 0.12, w * 0.1 + 0.75, 2.55, d / 2 + 0.14, '#ffc870'); }   // фонарь у двери   // проплешины кладки
      const nW = Math.max(2, Math.round(w / 3));
      for (const s2 of [-1, 1]) for (let fl = 0; fl < 2; fl++) for (let i = 0; i < nW; i++) { const x = -w / 2 + (i + 0.5) * w / nW, y = 1.2 + fl * 2.2, z = s2 * (d / 2 + 0.02);
        if (s2 > 0 && fl === 0 && i === Math.floor(nW / 2)) { P.use('wood'); P.box(1.0, 2.1, 0.08, x, 0.5, z, '#5a4030'); P.box(1.3, 0.12, 0.12, x, 2.6, z, '#e8e0cc'); continue; }   // дверь
        P.use('wood'); P.box(0.8, 1.15, 0.06, x, y, z, R() < (o.stone ? 0.8 : 0.45) ? '#e8b060' : '#2a2e30'); P.box(0.94, 0.1, 0.1, x, y - 0.08, z, '#e8e0cc');
        for (const k of [-1, 1]) P.box(0.42, 1.2, 0.05, x + k * 0.64, y - 0.02, z + s2 * 0.03, '#4a6a68');   // ставни
        if (fl === 1 && R() < 0.6) { P.box(0.9, 0.2, 0.22, x, y - 0.25, z + s2 * 0.12, '#6a4a30'); P.use('foliage'); P.box(0.8, 0.2, 0.18, x, y - 0.06, z + s2 * 0.12, R() < 0.5 ? '#c04a3a' : '#5a7a30'); } }
      for (const sx of [-1, 1]) { const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, rh); sh.lineTo(-d / 2, 0);   // фронтоны
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: false }); g.rotateY(Math.PI / 2); P.use('plaster'); P.add(g, wallC, sx * (w / 2) - (sx > 0 ? 0.2 : 0), H2, 0); }
      const half = d / 2 + 0.5, sl = Math.hypot(half, rh), ang = Math.atan2(rh, d / 2);
      P.use('rust'); for (const s2 of [-1, 1]) { const nR2 = Math.round(sl / 0.33);
        for (let k = 0; k < nR2; k++) { const t = (k + 0.5) / nR2, zz = s2 * half * (1 - t), yy = H2 + rh * (1 - Math.abs(zz) / (d / 2)) + 0.06;
          P.add(new THREE.BoxGeometry(w + 0.8, 0.12, sl / nR2 + 0.05), tile[(k + (s2 > 0 ? 1 : 0)) % 4], 0, yy, zz, 0, s2 * ang, 0); } }
      P.add(new THREE.BoxGeometry(w + 0.9, 0.18, 0.3), '#8a3a24', 0, H2 + rh + 0.05, 0);   // конёк
      P.use('brick'); P.box(0.7, rh + 1.2, 0.7, w * 0.25, H2 + rh * 0.3, -d * 0.15, '#8a5040'); P.box(0.85, 0.15, 0.85, w * 0.25, H2 + rh * 1.3 + 0.2, -d * 0.15, '#6a3a2a');
      height = H2 + rh; break; }
    case 'barn': {   // большой дощатый амбар: высокие стены из досок, двое распахнутых ворот, внутри мешки и тёплый свет, мшистая тесовая крыша
      const H2 = 4.6, rh = d * 0.38, pl = ['#6a5038', '#5e4632', '#735840', '#584230'], roofC = ['#5e5244', '#6a5c4a', '#544a3e'], moss = ['#5a6a34', '#6a7a3a'];
      P.use('wood'); const gates = [-w * 0.22, w * 0.22], gw = 3.6;
      for (const s2 of [-1, 1]) { const z = s2 * d / 2;   // длинные стены доска к доске; на фасаде (−z) — проёмы ворот
        for (let x = -w / 2 + 0.2; x < w / 2; x += 0.4) { if (s2 > 0 && gates.some(g => Math.abs(x - g) < gw / 2)) continue; P.box(0.38, H2, 0.12, x, 0, z, pl[((x * 7) | 0) & 3]); } }
      for (const sx of [-1, 1]) for (let z = -d / 2 + 0.2; z < d / 2; z += 0.4) { const hh = H2 + rh * (1 - Math.abs(z) / (d / 2)); P.box(0.12, hh, 0.38, sx * w / 2, 0, z, pl[((z * 7) | 0) & 3]); }
      for (const g of gates) { P.box(gw + 0.5, 0.25, 0.2, g, 3.5, d / 2, '#4a3828');   // притолока, створки распахнуты
        for (const k of [-1, 1]) { P.add(new THREE.BoxGeometry(gw / 2, 3.4, 0.12), '#6e5640', g + k * (gw / 2 + 0.05), 1.7, d / 2 + gw / 4, k * Math.PI / 2 * 0.85, 0, 0);
          P.add(new THREE.BoxGeometry(0.1, 3.0, 0.1), '#4a3828', g + k * (gw / 2 + 0.05), 1.7, d / 2 + gw / 4 + 0.08, 0, 0, k * 0.85); }
        P.use('canvas'); for (let i = 0; i < 9; i++) P.add(new THREE.SphereGeometry(0.5, 8, 5).scale(0.9, 0.5, 0.6), rand(['#c8b48a', '#bca878', '#d2c098']), g + (i % 3 - 1) * 0.9, 0.25 + Math.floor(i / 3) * 0.45, d / 2 - 1.6 - (i % 2) * 0.4);
        P.use('wood'); P.box(gw - 0.3, 3.3, 0.1, g, 0, -d / 2 + 0.4, '#2a2018'); P.box(1.2, 0.6, 0.1, g, 2.6, -d / 2 + 0.5, '#e8b060'); }   // глубина и отсвет лампы
      P.box(w, 0.1, d, 0, 0.02, 0, '#4a3a28');
      const half = d / 2 + 0.6, ang = Math.atan2(rh, d / 2), sl = half / Math.cos(ang);
      P.use('wood'); for (const s2 of [-1, 1]) { const nR2 = Math.round(sl / 0.45);
        for (let k = 0; k < nR2; k++) { const t = (k + 0.5) / nR2, zz = s2 * half * (1 - t), yy = H2 + rh * (1 - Math.abs(zz) / (d / 2));
          P.add(new THREE.BoxGeometry(w + 1.0, 0.1, sl / nR2 + 0.06), R() < 0.22 ? moss[k & 1] : roofC[k % 3], 0, yy + 0.08, zz, 0, s2 * ang, 0); } }
      P.add(new THREE.BoxGeometry(w + 1.1, 0.2, 0.36), '#4a3e32', 0, H2 + rh + 0.12, 0);
      height = H2 + rh; break; }
    case 'farmshed': {   // сарайчик: доски, черепица, открытый торец с сеном
      const H2 = 2.6, rh = d * 0.38, pl = ['#6a5038', '#5e4632', '#735840'];
      P.use('wood'); for (const s2 of [-1, 1]) for (let x = -w / 2 + 0.17; x < w / 2; x += 0.34) P.box(0.32, H2, 0.1, x, 0, s2 * d / 2, pl[((x * 9) | 0) % 3 < 0 ? 0 : ((x * 9) | 0) % 3]);
      for (let z = -d / 2 + 0.17; z < d / 2; z += 0.34) { const hh = H2 + rh * (1 - Math.abs(z) / (d / 2)); P.box(0.1, hh, 0.32, -w / 2, 0, z, pl[1]); if (Math.abs(z) > d * 0.3) P.box(0.1, hh, 0.32, w / 2, 0, z, pl[2]); }
      P.use('canvas'); P.add(new THREE.SphereGeometry(1.1, 10, 7).scale(1.2, 0.85, 1.0), '#c8a448', w / 2 - 1.0, 0.8, 0);   // сено внутри
      const half = d / 2 + 0.4, ang = Math.atan2(rh, d / 2), sl = half / Math.cos(ang); P.use('rust');
      for (const s2 of [-1, 1]) { const nR2 = Math.round(sl / 0.3); for (let k = 0; k < nR2; k++) { const t = (k + 0.5) / nR2, zz = s2 * half * (1 - t), yy = H2 + rh * (1 - Math.abs(zz) / (d / 2));
        P.add(new THREE.BoxGeometry(w + 0.6, 0.1, sl / nR2 + 0.04), ['#a04a2e', '#b0563a', '#8e4028'][k % 3], 0, yy + 0.06, zz, 0, s2 * ang, 0); } }
      height = H2 + rh; break; }
    case 'stonewall': {   // каменная изгородь насухо: два ряда камней с перевязкой
      P.use('rock'); const nS = Math.max(2, Math.round(w / 0.55)), cs = ['#8a8678', '#7a776a', '#969282', '#6e6c62'];
      for (let row = 0; row < 2; row++) for (let k = 0; k < nS - row; k++) { const x = -w / 2 + (k + 0.5 + row * 0.5) * w / nS;
        P.rock(R, 0.32 + R() * 0.12, 0.2 + R() * 0.06, 0.3 + R() * 0.1, x, 0.2 + row * 0.36, (R() - 0.5) * 0.1, cs[(R() * 4) | 0], false, 1); }
      height = 0.75; break; }
    case 'orchard': {   // сад: лиственные деревья, часть в белом цвету
      const nT = Math.max(2, Math.round(r * 0.8)), GR = ['#5a7a30', '#6a8a36', '#4e6e2c', '#7a8a3a'];
      for (let i = 0; i < nT; i++) { const a = R() * 6.28, dd = Math.sqrt(R()) * r * 0.7, x = Math.cos(a) * dd, z = Math.sin(a) * dd, h = 4.2 + R() * 2.4;
        leafTree(P, R, x, 0, z, h, GR);
        if (R() < 0.5) { P.use('foliage'); for (let k = 0; k < 7; k++) { const b = R() * 6.28, e = R() * 1.4; P.rock(R, 0.35, 0.25, 0.35, x + Math.cos(b) * e, h * 0.72 + (R() - 0.3) * h * 0.2, z + Math.sin(b) * e, R() < 0.6 ? '#ece8e0' : '#e8d0d8', false, 1); } } }
      height = 5; break; }
    case 'gpost': {   // пост охраны: габионы (сетка с камнем) по трём сторонам, мешки в два ряда, навес из профлиста на брусьях, прожектор, пулемёт
      const W2 = w / 2, D2 = d / 2, GH = 1.1, bag = new THREE.SphereGeometry(0.5, 10, 6); bag.scale(0.58, 0.22, 0.34);
      const gab = (x, z, l, rot) => {   // ряд габионов вдоль стены: каменная засыпка, сетка (вертикали и горизонтали), стыки корзин
        const nB = Math.max(1, Math.round(l / 1.0)), bl = l / nB;
        for (let k = 0; k < nB; k++) { const t = -l / 2 + (k + 0.5) * bl, cx = x + (rot ? 0 : t), cz = z + (rot ? t : 0);
          P.use('rock'); P.box(rot ? 0.9 : bl - 0.04, GH, rot ? bl - 0.04 : 0.9, cx, 0, cz, rand(['#8a867a', '#7e7a6e', '#948f82']));
          P.use('metal');
          for (let j = 1; j < 4; j++) { const u = -bl / 2 + j * bl / 4; for (const sd of [-1, 1]) P.box(rot ? 0.02 : 0.025, GH, rot ? 0.025 : 0.02, cx + (rot ? sd * 0.46 : u), 0, cz + (rot ? u : sd * 0.46), '#55554e'); }
          for (let j = 1; j < 4; j++) for (const sd of [-1, 1]) P.box(rot ? 0.02 : bl - 0.04, 0.025, rot ? bl - 0.04 : 0.02, cx + (rot ? sd * 0.46 : 0), j * GH / 4, cz + (rot ? 0 : sd * 0.46), '#55554e');
          P.box(rot ? 0.06 : 0.05, GH + 0.04, rot ? 0.05 : 0.94, cx + (rot ? 0 : bl / 2 - 0.02), 0, cz + (rot ? bl / 2 - 0.02 : 0), '#4a4a44', 0); }
        P.use('canvas');   // мешки сверху вперевязку, два ряда
        for (let row = 0; row < 2; row++) { const nb = Math.max(1, Math.round(l / 0.58)); for (let k = 0; k < nb - row; k++) { const t = -l / 2 + (k + 0.5 + row * 0.5) * l / nb;
          P.add(bag, rand(['#b0a07a', '#a69672', '#bba985']), x + (rot ? 0 : t), GH + 0.11 + row * 0.2, z + (rot ? t : 0), rot ? Math.PI / 2 : 0); } } };
      gab(0, D2 - 0.45, w, 0); gab(-W2 + 0.45, -0.25, d - 0.9, 1); gab(W2 - 0.45, -0.25, d - 0.9, 1);
      // брусья: задние выше — скат крыши вперёд
      P.use('wood'); const hf = 2.45, hb = 2.85;
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) P.box(0.13, sz > 0 ? hf : hb, 0.13, sx * (W2 - 0.12), 0, sz * (D2 - 0.12), '#5a4632');
      for (const sz of [-1, 1]) P.box(w, 0.12, 0.13, 0, (sz > 0 ? hf : hb) - 0.12, sz * (D2 - 0.12), '#54412e');
      const tilt = Math.atan2(hb - hf, d), rl = Math.hypot(d, hb - hf) + 0.5, ry = (hf + hb) / 2 + 0.02;
      P.use('metal'); P.add(new THREE.BoxGeometry(w + 0.5, 0.04, rl), '#6a7064', 0, ry, 0, 0, tilt);   // профлист
      for (let k = 0; k <= Math.round((w + 0.4) / 0.22); k++) P.add(new THREE.CylinderGeometry(0.035, 0.035, rl, 5), k % 3 ? '#5e655a' : '#7a7e72', -W2 - 0.2 + k * 0.22, ry + 0.035, 0, 0, Math.PI / 2 + tilt);   // гофра
      P.add(new THREE.BoxGeometry(w + 0.5, 0.06, 0.05), '#4a4e46', 0, hf - 0.2, D2 + 0.25, 0, 0);
      // прожектор на кронштейне у переднего угла
      P.beam([W2 - 0.12, hf - 0.1, D2 - 0.12], [W2 + 0.35, hf + 0.15, D2 + 0.2], 0.05, '#2a2a28');
      P.add(new THREE.CylinderGeometry(0.17, 0.12, 0.26, 10), '#2a2a28', W2 + 0.4, hf + 0.1, D2 + 0.28, 0, Math.PI / 2 - 0.35);
      P.add(new THREE.CircleGeometry(0.15, 10), '#fff0b0', W2 + 0.4, hf + 0.05, D2 + 0.42, 0, -0.35);
      // пулемёт на треноге за мешками, ящики
      for (const a of [0.6, 2.6, 4.6]) P.beam([0, 1.05, D2 - 1.1], [Math.cos(a) * 0.35, 0, D2 - 1.1 + Math.sin(a) * 0.35], 0.035, '#2a2a28');
      P.add(new THREE.BoxGeometry(0.16, 0.16, 0.6), '#2e302c', 0, 1.12, D2 - 0.95); P.add(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), '#1e1e1c', 0, 1.15, D2 - 0.3, 0, Math.PI / 2);
      P.use('wood'); P.box(0.7, 0.45, 0.45, -W2 + 1.25, 0, -D2 + 0.7, '#4e5a3a'); P.box(0.55, 0.35, 0.4, -W2 + 1.25, 0.45, -D2 + 0.7, '#56623e'); P.box(0.6, 0.4, 0.4, W2 - 1.2, 0, -D2 + 0.6, '#4e5a3a');
      height = hb + 0.1; break; }
    case 'relay': {   // бункер связи: бетонный куб со сколами, стальная дверь с лампой, мешки и ограждение по краю крыши, блоки кондиционеров, знак связи
      const W2 = w / 2, D2 = d / 2, hh = 3.4; P.use('concrete');
      P.box(w, hh, d, 0, 0, 0, '#8e8b82'); P.box(w + 0.2, 0.3, d + 0.2, 0, 0, 0, '#77746b'); P.box(w + 0.1, 0.22, d + 0.1, 0, hh, 0, '#7f7c73');
      for (let k = 0; k < 7; k++) P.box(0.3 + R() * 0.5, 0.2 + R() * 0.4, 0.06, -W2 + 0.5 + R() * (w - 1), 0.4 + R() * (hh - 1), D2 + 0.01, '#6e6b63');   // сколы и пятна
      P.use('metal'); P.box(1.2, 2.2, 0.08, -W2 + 1.6, 0.15, D2 + 0.03, '#5a5444'); P.box(0.06, 0.06, 0.1, -W2 + 2.0, 1.2, D2 + 0.08, '#2a2a28');
      P.box(0.2, 0.16, 0.14, -W2 + 1.6, 2.55, D2 + 0.1, '#2a2a28'); P.box(0.16, 0.1, 0.02, -W2 + 1.6, 2.53, D2 + 0.18, '#ffd890');
      P.use('plaster'); const sx = W2 - 2.0, sy = 2.0;   // знак: мачта с волнами
      P.box(0.12, 1.0, 0.02, sx, sy - 0.8, D2 + 0.02, '#e8e6e0'); P.box(0.5, 0.08, 0.02, sx, sy - 0.85, D2 + 0.02, '#e8e6e0');
      for (const r of [0.35, 0.6]) for (const s2 of [-1, 1]) P.add(new THREE.TorusGeometry(r, 0.035, 4, 10, Math.PI / 2), '#e8e6e0', sx, sy + 0.2, D2 + 0.02, 0, 0, s2 > 0 ? -Math.PI / 4 : Math.PI * 0.75);
      P.use('canvas'); for (let k = 0; k < 10; k++) P.box(0.58, 0.22, 0.42, -W2 + 0.4 + k * (w - 0.8) / 9, hh + 0.22, D2 - 0.3, k % 2 ? '#a99a74' : '#b2a37e');
      for (let k = 0; k < 6; k++) P.box(0.42, 0.22, 0.58, -W2 + 0.3, hh + 0.22, -D2 + 0.4 + k * (d - 1.2) / 5, k % 2 ? '#a99a74' : '#b2a37e');
      P.use('metal'); for (let k = 0; k <= 6; k++) P.box(0.05, 0.9, 0.05, -W2 + 0.2 + k * (w - 0.4) / 6, hh + 0.22, -D2 + 0.15, '#4a4c48'); P.box(w - 0.4, 0.05, 0.05, 0, hh + 1.1, -D2 + 0.15, '#4a4c48');
      for (const x of [0.5, 2.0]) { P.box(1.0, 0.8, 0.8, x, hh + 0.22, -0.6, '#9a9a92'); P.cyl(0.3, 0.04, x, hh + 1.02, -0.6, '#3a3a38', 10); }   // кондиционеры
      P.box(1.4, 0.9, 0.5, W2 + 0.3, 0, 0.5, '#6a6e66'); P.box(0.9, 0.12, 0.3, -W2 + 1.6, 0, D2 + 0.6, '#5a5a55');   // щит питания, приступок
      height = hh + 1.2; break; }
    case 'dish': {   // спутниковая тарелка связи на треноге с аппаратным ящиком
      P.use('metal'); P.box(1.2, 0.9, 0.9, 0.9, 0, 0.6, '#4e5a44');
      for (const a of [0, 2.1, 4.2]) P.beam([Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9], [0, 2.0, 0], 0.1, '#3a3c3e');
      P.cyl(0.1, 0.6, 0, 2.0, 0, '#3a3c3e', 6);
      P.add(new THREE.CylinderGeometry(1.5, 0.3, 0.42, 20), '#d6d8d4', 0, 2.9, 0, 0, -0.85);   // чаша (смотрит в небо под углом)
      P.beam([0, 2.95, 0], [0, 3.7, -1.1], 0.05, '#8a8c88'); P.box(0.2, 0.2, 0.2, 0, 3.7, -1.1, '#3a3c3e');   // облучатель
      height = 3.8; break; }
    case 'hedge': {   // противотанковый «ёж»: три стальные балки крест-накрест
      P.use('rust'); const c = rand(['#5a4030', '#4a3a2e', '#5e4a3a']);
      P.beam([-0.75, 0, -0.45], [0.75, 1.35, 0.45], 0.15, c); P.beam([0.75, 0, -0.45], [-0.75, 1.35, 0.45], 0.15, c); P.beam([0, 0, 0.9], [0, 1.35, -0.9], 0.15, c);
      height = 1.35; break;
    }
    case 'busstop': {   // старая бетонная остановка: платформа, стенки, ржавый козырёк, скамьи, выцветшее панно
      const h = 2.7; P.use('concrete'); P.box(w, 0.22, d, 0, 0, 0, '#8a867e');
      for (let k = 0; k < 5; k++) P.box(w / 5 - 0.04, 0.02, d - 0.1, -w / 2 + (k + 0.5) * w / 5, 0.22, 0, k % 2 ? '#7f7b73' : '#86827a');
      P.use('plaster'); P.box(w * 0.82, h, 0.25, 0, 0.22, -d / 2 + 0.4, '#a8a092'); for (const s of [-1, 1]) P.box(0.25, h, d * 0.55, s * w * 0.41, 0.22, -d * 0.12, '#a39a8a');
      P.box(w * 0.5, 1.2, 0.03, 0, 1.2, -d / 2 + 0.54, '#6f8494'); P.box(w * 0.2, 0.5, 0.035, -w * 0.1, 1.5, -d / 2 + 0.55, '#c8a060');
      P.use('rust'); P.box(w * 0.94, 0.16, d * 0.82, 0, h + 0.22, -0.05, '#7a4a30'); P.box(w * 0.94, 0.3, 0.1, 0, h + 0.1, d * 0.36, '#6a3a22');
      P.use('wood'); for (const s of [-1, 1]) { P.box(1.7, 0.08, 0.42, s * w * 0.2, 0.68, -d * 0.18, '#6a4a2a'); P.box(1.7, 0.4, 0.06, s * w * 0.2, 0.75, -d * 0.18 - 0.22, '#5a3e22');
        for (const e of [-0.7, 0.7]) P.box(0.08, 0.46, 0.36, s * w * 0.2 + e, 0.22, -d * 0.18, '#3a3a36'); }
      P.use('rock'); for (let k = 0; k < 4; k++) P.rock(R, 0.35 + R() * 0.3, 0.2, 0.3, -w / 2 + R() * w, 0.22, d / 2 - 0.3, '#8a8478', false, 1);
      height = h + 0.4; break;
    }
    case 'ruinwall': {   // разрушенная кирпичная стена «углом»: рваный верх, кирпичный бой у подножия
      P.use('brick'); const n1 = 9, n2 = 6;
      for (let i = 0; i < n1; i++) { const x = -w / 2 + (i + 0.5) * w / n1, hh = 0.9 + Math.abs(Math.sin(i * 1.7 + 0.4)) * 2.6 + R() * 0.5; P.box(w / n1 + 0.02, hh, 0.42, x, 0, -d / 2 + 0.21, i % 2 ? '#7a4a36' : '#83503a'); }
      for (let i = 0; i < n2; i++) { const z = -d / 2 + (i + 0.5) * d / n2, hh = 0.6 + Math.abs(Math.cos(i * 1.3)) * 2.4 + R() * 0.4; P.box(0.42, hh, d / n2 + 0.02, -w / 2 + 0.21, 0, z, i % 2 ? '#6e3f2e' : '#7a4834'); }
      P.use('plaster'); P.box(w * 0.4, 1.4, 0.03, w * 0.1, 0.6, -d / 2 + 0.43, '#a89a86');
      P.use('rock'); for (let k = 0; k < 7; k++) P.rock(R, 0.4 + R() * 0.5, 0.25 + R() * 0.25, 0.4 + R() * 0.4, -w / 2 + R() * w * 0.9, 0, -d / 2 + 0.6 + R() * 1.4, '#7a5a48', false, 1);
      height = 3.6; break;
    }
    case 'hq': {   // штаб: двухэтажное здание, парапет, кондиционеры, спутниковая тарелка, гербовая табличка, фонарь над дверью
      const h = 6.4, wc = '#b4ac94';
      P.use('concrete'); P.box(w + 0.3, 0.6, d + 0.3, 0, 0, 0, '#7a766e');
      P.use('plaster'); P.box(w, h - 0.6, d, 0, 0.6, 0, wc); P.box(w + 0.1, 0.15, d + 0.1, 0, 3.4, 0, '#9a927a');
      P.use('concrete'); P.box(w, 0.1, d, 0, h - 0.05, 0, '#5a5a56');
      for (const s of [-1, 1]) { P.box(w + 0.2, 0.6, 0.25, 0, h, s * (d / 2), '#9a968c'); P.box(0.25, 0.6, d + 0.2, s * (w / 2), h, 0, '#9a968c'); }
      const cols = Math.max(3, Math.floor(w / 2.6)), sc = Math.max(2, Math.floor(d / 2.8));
      for (const [side, n, len] of [[0, cols, w], [1, cols, w], [2, sc, d], [3, sc, d]]) for (let c = 0; c < n; c++) for (const y of [1.4, 4.2]) {
        const u = -len / 2 + (c + 0.5) * len / n; if (side === 0 && y < 2 && Math.abs(u) < 1.2) continue; if (side === 0 && u > w * 0.18 && u < w * 0.42 && y < 4) continue;
        windowAt(P, w, d, side, u, y, 1.1, 1.3, winKind(R)); }
      P.use('wood'); P.box(1.4, 2.3, 0.12, 0, 0.6, d / 2 + 0.03, '#4a3a2a');
      P.use('concrete'); P.box(2.2, 0.12, 1.2, 0, 3.0, d / 2 + 0.6, '#6a665e'); P.box(2.2, 0.4, 1.2, 0, 0, d / 2 + 0.6, '#8a867e');
      P.box(0.26, 0.2, 0.22, 0, 2.75, d / 2 + 0.2, '#ffe2a0');
      P.use('metal'); P.box(2.2, 1.9, 0.05, w * 0.3, 1.7, d / 2 + 0.04, '#3c4048');   // табличка с гербом
      P.use('plaster'); for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(0.8, 0.14, 0.03), '#e8e0c8', w * 0.3 + s * 0.45, 2.95, d / 2 + 0.08, 0, 0, s * 0.35);
      P.box(0.18, 0.9, 0.03, w * 0.3, 2.0, d / 2 + 0.08, '#e8e0c8'); P.add(new THREE.BoxGeometry(0.34, 0.34, 0.03), '#e8e0c8', w * 0.3, 3.15, d / 2 + 0.08, 0, 0, Math.PI / 4);
      P.use('metal'); for (const [x, z] of [[-w * 0.3, -d * 0.2], [-w * 0.1, d * 0.25], [w * 0.32, -d * 0.25]]) { P.box(1.0, 0.7, 0.8, x, h, z, '#c8c8c0'); P.cyl(0.28, 0.05, x, h + 0.7, z, '#5a5a56', 10); }
      P.add(new THREE.SphereGeometry(1.0, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), '#dcdcd4', w * 0.12, h + 1.6, 0, 0.6, -1.0, 0); P.cyl(0.08, 1.3, w * 0.12, h, 0, '#5a5a56', 6);
      for (const s of [-1, 1]) P.box(0.8, 0.55, 0.28, -w * 0.33 + s * 0.6, 3.9, d / 2 + 0.16, '#c8c8c0');
      height = h + 2.2; break;
    }
    case 'shed': {   // будка из профлиста с односкатной крышей
      P.use('metal'); P.box(w, 2.4, d, 0, 0, 0, '#6a6e5a');
      for (let x = -w / 2 + 0.25; x < w / 2; x += 0.3) for (const s of [-1, 1]) P.box(0.05, 2.4, 0.04, x, 0, s * (d / 2 + 0.02), '#585c4a');
      P.add(new THREE.BoxGeometry(w + 0.4, 0.1, d + 0.5), '#4a4e52', 0, 2.55, 0, 0, 0.08);
      P.box(0.9, 2.0, 0.06, w * 0.2, 0, d / 2 + 0.03, '#3a3e36');
      height = 2.7; break;
    }
    case 'camo': {   // навес под маскировочной сетью: стойки, провисающая сеть с «листвой», ящики под ним
      // сеть накинута шатром на две стойки по оси и спущена краями почти до земли, поверх — пучки «листвы» пятнами камуфляжа
      const hh = 2.7, W2 = w / 2 + 0.5, D2 = d / 2 + 0.5, sm = t => t * t * (3 - 2 * t);
      const surf = (x, z) => { const ex = Math.min(1, Math.abs(x) / W2), ez = Math.min(1, Math.abs(z) / D2); return hh - 0.25 * ez * ez - 0.18 * Math.abs(Math.sin(x / (w * 0.2) * Math.PI / 2)) * (1 - ez) - 0.55 * sm(Math.max(0, (Math.max(ex, ez) - 0.78) / 0.22)) + Math.sin(x * 2.1 + z * 1.3) * 0.06; };   // сеть поднята на стойки: провис между ними, края чуть спущены (не до земли)
      P.use('wood'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.12, hh - 0.45, 0.12, a * (w / 2 - 0.3), 0, b * (d / 2 - 0.3), '#4a3a28'); for (const s of [-1, 1]) P.box(0.14, hh - 0.05, 0.14, s * w * 0.2, 0, 0, '#4a3a28');
      if (typeof document !== 'undefined') { CAMO_LAST = { surf, W2, D2 }; for (let k = 0; k < 5; k++) crate(P, 1.0, 0.75, 0.8, -w * 0.3 + (k % 3) * w * 0.28, k > 2 ? 0.75 : 0, (k % 2 ? 0.6 : -0.5), k % 2 ? '#5d6a3a' : '#6a5a3a', (R() - 0.5) * 0.2);
        P.use('canvas'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const cx = a * W2 * 0.97, cz = b * D2 * 0.97; P.beam([cx, surf(cx, cz) - 0.02, cz], [a * (W2 + 1.3), 0.05, b * (D2 + 1.0)], 0.025, '#8a8060'); P.box(0.06, 0.3, 0.06, a * (W2 + 1.3), 0, b * (D2 + 1.0), '#4a3a28'); }
        height = hh + 0.3; break; }   // сама сеть — отдельной сквозной сеткой (camoNet), здесь только стойки, растяжки, ящики
      P.use('canvas'); const g = new THREE.PlaneGeometry(W2 * 2, D2 * 2, 18, 12); g.rotateX(-Math.PI / 2); const pp = g.attributes.position;
      for (let i = 0; i < pp.count; i++) pp.setY(i, surf(pp.getX(i), pp.getZ(i)) + (R() - 0.5) * 0.08);
      g.computeVertexNormals(); P.add(g, '#5a6238', 0, 0, 0);
      P.use('canvas'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const cx = a * W2 * 0.97, cz = b * D2 * 0.97; P.beam([cx, surf(cx, cz) - 0.02, cz], [a * (W2 + 1.3), 0.05, b * (D2 + 1.0)], 0.025, '#8a8060'); P.box(0.06, 0.3, 0.06, a * (W2 + 1.3), 0, b * (D2 + 1.0), '#4a3a28'); }   // растяжки к колышкам
      const LC = [['#46562c', '#526232'], ['#6e6a3e', '#7a7444'], ['#5a4a30', '#665436']];
      for (let k = 0; k < 150; k++) {
        const lx = (R() * 2 - 1) * W2 * 0.95, lz = (R() * 2 - 1) * D2 * 0.95, pat = Math.sin(lx * 0.9 + 1.3) + Math.cos(lz * 1.4 - lx * 0.5), c = LC[pat > 0.6 ? 0 : pat < -0.5 ? 2 : 1][(R() * 2) | 0];
        const t = new THREE.ConeGeometry(0.22 + R() * 0.18, 0.08 + R() * 0.06, 5); t.scale(1, 1, 0.6 + R() * 0.6);
        P.add(t, c, lx, surf(lx, lz) + 0.05, lz, R() * 6.28, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4);
      }
      for (let k = 0; k < 5; k++) crate(P, 1.0, 0.75, 0.8, -w * 0.3 + (k % 3) * w * 0.28, k > 2 ? 0.75 : 0, (k % 2 ? 0.6 : -0.5), k % 2 ? '#5d6a3a' : '#6a5a3a', (R() - 0.5) * 0.2);
      height = hh + 0.3; break;
    }
    case 'cpipes': {   // штабель бетонных труб (кольца с отверстием)
      const ring = new THREE.Shape(); ring.absarc(0, 0, 0.62, 0, Math.PI * 2, false); const hole = new THREE.Path(); hole.absarc(0, 0, 0.47, 0, Math.PI * 2, true); ring.holes.push(hole);
      const L = Math.max(2, w * 0.7), mk = () => { const g = new THREE.ExtrudeGeometry(ring, { depth: L, bevelEnabled: false, curveSegments: 16 }); g.deleteAttribute('uv'); g.translate(0, 0, -L / 2); return g; };
      P.use('concrete'); for (const [y, z] of [[0.62, -0.64], [0.62, 0.64], [1.68, 0]]) P.add(mk(), '#9a968c', 0, y, z, Math.PI / 2);
      P.add(new THREE.CylinderGeometry(0.46, 0.46, L - 0.1, 14), '#3a3834', 0, 0.62, -0.64, 0, 0, Math.PI / 2);
      height = 2.3; break;
    }
    case 'fence': {   // секция забора: стойки, сетка-рабица, колючая проволока поверху
      P.use('metal'); const hh = 2.2, n = Math.max(4, Math.round(w / 0.28));
      for (const s of [-1, 1]) P.box(0.1, hh + 0.35, 0.1, s * w / 2, 0, 0, '#5a5e60');
      for (const y of [0.12, hh]) P.box(w, 0.06, 0.06, 0, y, 0, '#6a6e70');
      for (let i = 1; i < n; i++) P.box(0.022, hh - 0.12, 0.022, -w / 2 + i * w / n, 0.12, 0, '#8a8e90');
      for (const y of [0.7, 1.3, 1.8]) P.box(w, 0.022, 0.022, 0, y, 0, '#8a8e90');
      for (const y of [hh + 0.15, hh + 0.32]) P.box(w, 0.03, 0.03, 0, y, 0, '#3e3e3c');
      height = 2.6; break;
    }
    /* ---- гл. 1 м. 2 «Склад у старой мельницы» (2026-12-02) ---- */
    case 'palisade': {   // частокол: доски разной высоты на двух прожилинах, столбы, колючая проволока спиралью поверху
      const hh = 2.9, n = Math.max(5, Math.round(w / 0.24)), wc = ['#8a6e4c', '#7c6244', '#947856', '#76603f'];
      P.use('wood');
      for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n, h2 = hh + Math.sin(i * 2.3 + (o.v || 0)) * 0.12 + (R() - 0.5) * 0.1;
        P.box(w / n - 0.02, h2, 0.07, x, 0, 0, wc[(i + (o.v || 0)) % 4], 0); P.add(new THREE.ConeGeometry(w / n * 0.5, 0.16, 4), wc[i % 4], x, h2 + 0.08, 0, Math.PI / 4); }
      for (const y of [0.55, 2.2]) P.box(w, 0.12, 0.1, 0, y, -0.09, '#5a4630');
      for (const s of [-1, 1]) P.cyl(0.13, hh + 0.35, s * w / 2, 0, -0.12, '#54422e', 7);
      P.use('metal'); for (let k = 0; k < 10; k++) { const x0 = -w / 2 + k * w / 10; P.beam([x0, hh + 0.2, -0.16], [x0 + w / 20, hh + 0.5, 0.06], 0.018, '#5a5c5e'); P.beam([x0 + w / 20, hh + 0.5, 0.06], [x0 + w / 10, hh + 0.2, -0.16], 0.018, '#4a4c4e'); }
      height = hh + 0.5; break;
    }
    case 'storeshed': {   // открытый склад-навес: задняя и боковые стены из досок, столбы по фасаду, двускатная тесовая кровля, мешки с зерном, фонари
      const h = 3.1, wc = '#6a5236', rc = rand(['#5e4a3a', '#5a4636', '#64503e']);
      P.use('wood'); P.box(w, h, 0.16, 0, 0, -d / 2 + 0.08, wc); for (const s of [-1, 1]) P.box(0.16, h, d, s * (w / 2 - 0.08), 0, 0, '#62492f');
      for (let x = -w / 2 + 0.3; x < w / 2; x += 0.32) P.box(0.03, h, 0.02, x, 0, -d / 2 + 0.17, '#4a3a26');
      const nP = Math.max(3, Math.round(w / 3.4)); for (let i = 0; i <= nP; i++) { const x = -w / 2 + 0.15 + i * (w - 0.3) / nP; P.box(0.22, h, 0.22, x, 0, d / 2 - 0.15, '#4a3826');
        if (i < nP) { P.beam([x, h - 0.9, d / 2 - 0.15], [x + (w - 0.3) / nP * 0.35, h - 0.05, d / 2 - 0.15], 0.08, '#4a3826'); } }
      P.box(w, 0.26, 0.24, 0, h - 0.26, d / 2 - 0.15, '#4a3826');
      gableRoof(P, w, d, h, 1.5, wc, 'wood', rc, 'wood', 0.55);
      { const ang = Math.atan2(1.5, d / 2), L = Math.hypot(1.5, d / 2) + 0.55, sn = Math.sin(ang), cs = Math.cos(ang);   // ряды тёса на скатах
        for (const s of [-1, 1]) { const yc = h + 0.75 - 0.55 / 2 * sn + 0.07 * cs, zc = s * (d / 4 + 0.55 / 2 * cs + 0.07 * sn), th = s * ang, dy = -Math.sin(th), dz = Math.cos(th), ny = Math.cos(th), nz = Math.sin(th);
          for (let q = -L / 2 + 0.25; q < L / 2; q += 0.42) P.add(new THREE.BoxGeometry(w + 1.1, 0.05, 0.1), C(rc).multiplyScalar(0.78 + R() * 0.1).getStyle(), 0, yc + q * dy + 0.09 * ny, zc + q * dz + 0.09 * nz, 0, th); } }
      const sack = new THREE.SphereGeometry(0.5, 10, 7); sack.scale(0.62, 0.34, 0.42);
      for (let k = 0; k < 4; k++) { const cx = -w / 2 + (k + 0.5) * w / 4 + (R() - 0.5) * 0.6;
        for (let l = 0; l < 3; l++) for (let i = 0; i < 4 - l; i++) for (let j = 0; j < 2; j++) P.add(sack.clone(), R() < 0.5 ? '#c8b088' : '#b8a078', cx + (i - (3 - l) / 2) * 0.62, 0.17 + l * 0.32, -d * 0.15 + j * 0.46, (R() - 0.5) * 0.3); }
      crate(P, 0.9, 0.7, 0.8, -w * 0.38, 0, d * 0.25, '#6a5a3a', 0.2); crate(P, 0.9, 0.7, 0.8, w * 0.36, 0, d * 0.28, '#5d4f34', -0.15);
      P.use('metal'); for (const x of [-w * 0.3, w * 0.3]) { P.box(0.22, 0.3, 0.22, x, h - 0.62, d / 2 - 0.02, '#2a2622'); P.box(0.15, 0.2, 0.15, x, h - 0.58, d / 2 - 0.02, '#ffd890'); }
      height = h + 1.6; break;
    }
    case 'mill': {   // водяная мельница: каменный низ, бревенчатый верх, крутая тесовая кровля с мхом, светящиеся окна, желоб к колесу (колесо — отдельно, крутится)
      const h1 = 3.2, h2 = 2.8, rc = '#5a4a3e';
      P.use('rock'); P.box(w, h1, d, 0, 0, 0, '#8a8478');
      for (let i = 0; i < 26; i++) { const sd = (R() * 4) | 0, u = (R() - 0.5) * (sd < 2 ? w : d) * 0.92, y = 0.2 + R() * (h1 - 0.5), s = 0.3 + R() * 0.35;
        const [x, z] = sd === 0 ? [u, d / 2 + 0.02] : sd === 1 ? [u, -d / 2 - 0.02] : [sd === 2 ? -w / 2 - 0.02 : w / 2 + 0.02, u]; P.box(sd < 2 ? s * 1.6 : 0.06, s, sd < 2 ? 0.06 : s * 1.6, x, y, z, rand(['#7a756a', '#96907f', '#6e6a60'])); }
      P.use('wood'); P.box(w - 0.2, h2, d - 0.2, 0, h1, 0, '#6a5034');
      for (let y = h1 + 0.25; y < h1 + h2; y += 0.34) for (const s of [-1, 1]) { P.box(w - 0.1, 0.05, 0.05, 0, y, s * (d / 2 - 0.08), '#4a3824'); P.box(0.05, 0.05, d - 0.1, s * (w / 2 - 0.08), y, 0, '#4a3824'); }
      gableRoof(P, w - 0.2, d - 0.2, h1 + h2, 3.0, '#6a5034', 'wood', rc, 'wood', 0.6);
      { const dd = d - 0.2, ang = Math.atan2(3, dd / 2), L = Math.hypot(3, dd / 2) + 0.6, sn = Math.sin(ang), cs = Math.cos(ang), hb = h1 + h2;
        for (const s of [-1, 1]) { const yc = hb + 1.5 - 0.3 * sn + 0.07 * cs, zc = s * (dd / 4 + 0.3 * cs + 0.07 * sn), th = s * ang, dy = -Math.sin(th), dz = Math.cos(th), ny = Math.cos(th), nz = Math.sin(th);
          for (let q = -L / 2 + 0.25; q < L / 2; q += 0.4) P.add(new THREE.BoxGeometry(w + 1.0, 0.05, 0.1), R() < 0.25 ? '#5e6a3a' : C(rc).multiplyScalar(0.75 + R() * 0.15).getStyle(), 0, yc + q * dy + 0.09 * ny, zc + q * dz + 0.09 * nz, 0, th); } }
      for (const [sd, u, y] of [[0, -w * 0.25, 1.4], [0, w * 0.2, 1.4], [0, -w * 0.2, h1 + 1.2], [0, w * 0.25, h1 + 1.2], [2, 0, h1 + 1.2], [1, 0, h1 + 1.2]]) windowAt(P, w, d, sd, u, y, 0.8, 0.9, 0, true, '#6a4a2a');
      P.use('plaster'); for (const [x, y] of [[-w * 0.25, 1.4], [w * 0.2, 1.4], [-w * 0.2, h1 + 1.2], [w * 0.25, h1 + 1.2]]) P.box(0.72, 0.82, 0.02, x, y + 0.04, d / 2 + 0.05, '#ffc870');   // тёплый свет в окнах
      P.use('wood'); P.box(1.2, 2.2, 0.1, 0, 0, d / 2 + 0.05, '#3a2a1a'); P.use('metal'); P.box(0.24, 0.22, 0.2, 0.9, 2.4, d / 2 + 0.15, '#ffd890');
      height = h1 + h2 + 3.2; break;
    }
    case 'cart': {   // (hay: гружёная сеном — круглые тюки поверх короба)
      if (o.cover) { P.use('canvas'); const L2 = w * 0.72, rr = d * 0.52;   // крытая повозка: тент полукругом на дугах
        P.add(new THREE.CylinderGeometry(rr, rr, L2, 16, 1, true, 0, Math.PI), '#d8ccae', 0, 1.0, 0, 0, 0, Math.PI / 2);
        for (let k = 0; k <= 4; k++) P.add(new THREE.TorusGeometry(rr + 0.02, 0.03, 4, 12, Math.PI), '#7a6a52', -L2 / 2 + k * L2 / 4, 1.0, 0, Math.PI / 2, 0, 0); }
      if (o.hay) { P.use('canvas'); for (let k = 0; k < 5; k++) P.add(new THREE.SphereGeometry(0.42, 9, 6).scale(1.3, 0.85, 1), rand(['#c8a448', '#d4b050', '#bc9a40']), -w * 0.3 + (k % 3) * w * 0.25, 1.15 + (k > 2 ? 0.5 : 0), (k % 2 ? 0.25 : -0.25) * d); }   // телега с мешками: два больших колеса, дощатый короб, оглобли
      P.use('wood'); P.box(w * 0.75, 0.12, d * 0.9, 0, 0.75, 0, '#6a5236'); for (const s of [-1, 1]) P.box(w * 0.75, 0.4, 0.06, 0, 0.87, s * d * 0.45, '#5a4430');
      for (const s of [-1, 1]) P.beam([w * 0.37, 0.8, s * d * 0.3], [w * 0.37 + 1.4, 0.25, s * d * 0.25], 0.06, '#4a3826');
      for (const s of [-1, 1]) { P.add(new THREE.TorusGeometry(0.62, 0.06, 6, 18), '#3e3022', -w * 0.05, 0.64, s * (d * 0.5 + 0.06)); for (let k = 0; k < 6; k++) P.add(new THREE.BoxGeometry(0.05, 1.2, 0.05), '#4a3826', -w * 0.05, 0.64, s * (d * 0.5 + 0.06), 0, 0, k * Math.PI / 6); }
      P.use('canvas'); const sack = new THREE.SphereGeometry(0.5, 10, 7); sack.scale(0.6, 0.34, 0.42);
      for (let l = 0; l < 2; l++) for (let i = 0; i < 3 - l; i++) for (let j = 0; j < 2; j++) P.add(sack.clone(), R() < 0.5 ? '#c8b088' : '#b8a078', -w * 0.25 + (i + l * 0.5) * 0.6, 0.98 + l * 0.3, -0.25 + j * 0.5, (R() - 0.5) * 0.3);
      height = 1.7; break;
    }
    case 'tarpstack': {   // штабель ящиков на поддонах под брезентом, мешки у подножия
      P.use('wood'); for (let i = 0; i < 2; i++) P.box(w / 2 - 0.1, 0.14, d, -w / 4 + i * w / 2, 0, 0, '#7a6448');
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) crate(P, w / 2 - 0.2, 0.75, d / 2 - 0.1, -w / 4 + i * w / 2, 0.14, -d / 4 + j * d / 2, j ? '#6a5a3a' : '#5d4f34', (R() - 0.5) * 0.05);
      P.use('canvas'); P.box(w * 0.9, 0.55, d * 0.95, 0, 0.9, 0, '#4e5a34'); P.add(new THREE.CylinderGeometry(d * 0.47, d * 0.47, w * 0.9, 10, 1, false, -Math.PI / 2, Math.PI), '#56623a', 0, 1.42, 0, 0, 0, Math.PI / 2);
      for (const s of [-1, 1]) P.box(w * 0.88, 0.7, 0.04, 0, 0.75, s * d * 0.48, '#48542e');
      const sack = new THREE.SphereGeometry(0.5, 10, 7); sack.scale(0.6, 0.34, 0.42);
      for (let k = 0; k < 5; k++) P.add(sack.clone(), R() < 0.5 ? '#c8b088' : '#b8a078', -w / 2 + 0.3 + k * 0.55, 0.17 + (k % 2) * 0.3, d / 2 + 0.3, (R() - 0.5) * 0.4);
      height = 1.8; break;
    }
    case 'hayshed': {   // навес на столбах с сеном и ящиками
      const h = 2.6; P.use('wood'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.16, h, 0.16, a * (w / 2 - 0.1), 0, b * (d / 2 - 0.1), '#4a3826');
      gableRoof(P, w, d, h, 1.1, '#6a5236', 'wood', '#5e4a3a', 'wood', 0.45);
      P.use('foliage'); for (let i = 0; i < 3; i++) for (let l = 0; l < 2 - (i === 2 ? 1 : 0); l++) P.box(1.1, 0.5, 0.6, -w / 2 + 0.8 + i * 1.15, l * 0.5, -d * 0.2, rand(['#c8a860', '#b89850', '#d0b070']), (R() - 0.5) * 0.2);
      crate(P, 0.9, 0.7, 0.8, w * 0.25, 0, d * 0.2, '#6a5a3a', 0.3);
      height = h + 1.2; break;
    }
    // низкие укрытия
    case 'block': { P.box(w, 0.9, Math.min(0.55, d), 0, 0, 0, PAL.concrete); P.box(w, 0.22, d, 0, 0, 0, PAL.concrete); P.box(w * 0.9, 0.1, 0.02, 0, 0.6, Math.min(0.55, d) / 2 + 0.01, '#d6a82a'); height = 0.9; break; }
    case 'bags': {   // мешки с песком: мягкие «подушки» с перевязкой, уложены вперевязку
      // «скруглённый брусок»: сфера, вытянутая к суперэллипсоиду (|x|⁴+|y|³+|z|⁴=1) — плоские грани, мягкие края
      const bag = new THREE.SphereGeometry(0.5, 14, 9), pp = bag.attributes.position;
      for (let i = 0; i < pp.count; i++) { const x = pp.getX(i) * 2, y = pp.getY(i) * 2, z = pp.getZ(i) * 2, k = Math.pow(Math.pow(Math.abs(x), 4) + Math.pow(Math.abs(y), 3) + Math.pow(Math.abs(z), 4), -1 / 4); pp.setXYZ(i, x * k / 2, y * k * 0.92 / 2, z * k / 2); }
      bag.computeVertexNormals();
      for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
        const g = bag.clone().scale(w / 4 * 1.02, 0.3, d * 0.8 * (0.94 + R() * 0.1));
        P.add(g, R() < 0.5 ? '#b59d6c' : '#a8916a', (i - (3 - row) / 2) * w / 4 + (R() - 0.5) * 0.05, 0.16 + row * 0.29, (R() - 0.5) * 0.06, (R() - 0.5) * 0.12, 0, (R() - 0.5) * 0.06);
      }
      height = 0.9; break;
    }
    case 'crates': { crate(P, w * 0.45, 0.9, d, -w * 0.25, 0, 0, '#8a6a3e', (R() - 0.5) * 0.1); crate(P, w * 0.4, 0.8, d * 0.9, w * 0.27, 0, 0, '#7a5a36', (R() - 0.5) * 0.15);
      P.use('metal'); P.box(w * 0.3, 0.45, d * 0.55, 0, 0.9, 0, '#4f5734', (R() - 0.5) * 0.4); P.box(w * 0.31, 0.06, d * 0.56, 0, 1.3, 0, '#3d4428'); height = 1.4; break; }   // сверху — армейский ящик
    case 'barrels': { for (let i = 0; i < 4; i++) { const col = rand(['#3d5a3a', '#8a3a2a', '#2f4f6f', '#6a6a5a']), x = ((i % 2) - 0.5) * r * 0.8, z = ((i >> 1) - 0.5) * r * 0.8, dk = C(col).multiplyScalar(0.75);
        P.use(R() < 0.35 ? 'rust' : 'metal'); P.cyl(0.33, 0.9, x, 0, z, col, 16); for (const y of [0.28, 0.6]) P.cyl(0.345, 0.04, x, y, z, dk, 16); P.cyl(0.34, 0.03, x, 0.88, z, dk, 16); P.cyl(0.05, 0.02, x + 0.17, 0.9, z, '#2a2a2a', 6); }
      height = 0.9; break; }
    case 'tires': { for (let i = 0; i < 4; i++) P.add(new THREE.TorusGeometry(0.36, 0.15, 6, 14), '#1c1c1c', (R() - 0.5) * r * 0.5, 0.15 + i * 0.28, (R() - 0.5) * r * 0.5, 0, Math.PI / 2); height = 1.1; break; }
    case 'logs': { for (let i = 0; i < 3; i++) P.add(new THREE.CylinderGeometry(0.22, 0.24, w, 8), '#5a4026', 0, 0.22 + (i === 2 ? 0.38 : 0), i === 2 ? 0 : (i - 0.5) * 0.46, 0, 0, Math.PI / 2); height = 0.8; break; }
    case 'rocks': { P.rock(R, r * 0.9, 0.7, r * 0.8, 0, 0.35, 0, C(look.ground[1]).lerp(C('#6d6a62'), 0.5).getStyle()); height = 0.9; break; }
    case 'nest': {   // крысиное гнездо: куча мусора (лом, покрышки, доски, мешки), тёмная нора к дороге (+x)
      const snow = look.weather === 'snow';
      P.rock(R, w * 0.42, 0.75, d * 0.42, -0.2, 0, 0, '#4e463c', false, 2);
      for (let i = 0; i < 3; i++) P.add(new THREE.TorusGeometry(0.32, 0.12, 6, 12), '#1d1d1d', -0.6 + i * 0.45 + (R() - 0.5) * 0.2, 0.5 + i * 0.12, (R() - 0.5) * 1.2, R() * 6, Math.PI / 2 + (R() - 0.5) * 0.6, (R() - 0.5) * 0.4);
      for (let i = 0; i < 4; i++) P.add(new THREE.BoxGeometry(1.3 + R() * 0.8, 0.06, 0.2), R() < 0.5 ? '#6a5236' : '#5a4630', (R() - 0.5) * 1.6, 0.5 + R() * 0.4, (R() - 0.5) * 1.6, R() * 6, (R() - 0.5) * 0.5, (R() - 0.5) * 0.6);
      for (let i = 0; i < 3; i++) P.add(new THREE.BoxGeometry(0.5 + R() * 0.5, 0.3 + R() * 0.3, 0.4 + R() * 0.4), R() < 0.5 ? '#6b4a32' : '#7a5236', (R() - 0.5) * 1.8, 0.3 + R() * 0.3, (R() - 0.5) * 1.8, R() * 6, (R() - 0.5) * 0.8, (R() - 0.5) * 0.8);
      P.add(new THREE.SphereGeometry(0.3, 8, 6).scale(1.3, 0.8, 1), '#8a7d5c', -0.8, 0.85, 0.5, R() * 6);
      P.add(new THREE.CylinderGeometry(0.42, 0.5, 0.5, 12).rotateZ(Math.PI / 2), '#0b0908', w * 0.32, 0.28, 0);   // нора
      P.add(new THREE.TorusGeometry(0.46, 0.08, 6, 14).rotateY(Math.PI / 2), '#3a3028', w * 0.42, 0.3, 0);
      for (let i = 0; i < 5; i++) P.add(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 5), '#d8d0bc', w * 0.45 + R() * 0.6, 0.03, (R() - 0.5) * 1.2, R() * 6, 0, Math.PI / 2);   // кости
      if (snow) P.add(new THREE.SphereGeometry(0.9, 9, 6).scale(1.3, 0.35, 1.1), '#eef3f7', -0.3, 0.75, 0, R() * 6);
      height = 1.2; break;
    }
    case 'tunnelrock': {   // скальный массив над тоннелем (боковые части)
      const col = look.weather === 'snow' ? '#c9d3da' : C(look.ground[1]).lerp(C('#6d6a62'), 0.55).getStyle();
      P.rock(R, w * 0.55, 6 + R() * 2, d * 0.62, 0, 0, 0, col, false, 3);
      if (look.weather === 'snow') P.add(new THREE.SphereGeometry(1, 10, 6).scale(w * 0.45, 1.2, d * 0.45), '#eef3f7', 0, 5.2, 0, R() * 6);
      height = 7; break;
    }
    default: { if (w != null) P.box(w, 3, d, 0, 0, 0, '#777'); else P.cyl(r, 3, 0, 0, 0, '#777'); height = 3; }
  }
  return { P, height };
}
/* ориентиры — уникальные крупные сооружения (по ним узнаётся карта) */
function landmark(P, o, R, look) {
  const w = o.w, d = o.d;
  switch (o.lm) {
    case 'crane': {   // портальный кран: решётчатые ноги и балки (выцветшая жёлтая краска в ржавчине), тележка, трос, висящий контейнер
      const Y = '#a88a3a', x0 = w * 0.4, z0 = d * 0.35;
      P.use('metal');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {   // ноги — решётчатые колонны 1×1 м
        const cx = sx * x0, cz = sz * z0, s = 0.5;
        for (let k = 0; k < 5; k++) { const y0 = k * 3.2, y1 = y0 + 3.2;
          for (const [px, pz] of [[-s, -s], [s, -s], [s, s], [-s, s]]) P.beam([cx + px, y0, cz + pz], [cx + px, y1, cz + pz], 0.12, Y);
          P.beam([cx - s, y0, cz - s], [cx + s, y1, cz - s], 0.07, Y); P.beam([cx + s, y0, cz + s], [cx - s, y1, cz + s], 0.07, Y);
          P.beam([cx - s, y0, cz + s], [cx - s, y1, cz - s], 0.07, Y); P.beam([cx + s, y0, cz - s], [cx + s, y1, cz + s], 0.07, Y);
        }
      }
      for (const sz of [-1, 1]) {   // верхние балки — фермы вдоль крана
        const z = sz * z0, L = w * 0.55, n = 8; P.beam([-L, 16, z], [L, 16, z], 0.18, Y); P.beam([-L, 17.4, z], [L, 17.4, z], 0.18, Y);
        for (let i = 0; i <= n; i++) { const x = -L + 2 * L * i / n; P.beam([x, 16, z], [x, 17.4, z], 0.08, Y); if (i < n) P.beam([x, 16, z], [x + 2 * L / n, 17.4, z], 0.07, Y); }
      }
      P.box(2.4, 1.6, z0 * 2 + 1, 0, 15.6, 0, '#3a3c3e');   // тележка с лебёдкой
      P.beam([0, 15.6, -0.3], [0, 4.9, -0.3], 0.04, '#1e1e1e'); P.beam([0, 15.6, 0.3], [0, 4.9, 0.3], 0.04, '#1e1e1e');   // тросы
      P.use('rust'); P.box(6.1, 2.6, 2.44, 0, 2.3, 0, '#7a3a28');   // контейнер
      P.use('concrete'); P.box(w, 0.6, d, 0, 0, 0, '#5a5650'); for (const sz of [-1, 1]) P.box(w * 1.1, 0.2, 0.5, 0, 0.6, sz * z0, '#3a3a38');   // площадка и рельсы
      P.use(null); return 18;
    }
    case 'chimney': case 'reactor': { if (o.lm === 'reactor') { const g = new THREE.CylinderGeometry(4.2, 5.8, 16, 24, 1, true); P.add(g, '#a8a69e', 0, 8, 0); P.cyl(5.8, 2, 0, 0, 0, '#9a988f', 24); return 16; } P.cyl(1.6, 26, 0, 0, 0, '#8a5a4a', 14, 1.1); for (let k = 0; k < 4; k++) P.cyl(1.7, 0.6, 0, 5 + k * 5, 0, '#e8e4da', 14); P.box(w, 5, d, 0, 0, 0, '#7a7f84'); return 26; }
    case 'silo': case 'tankfarm': { for (let i = 0; i < 3; i++) { P.cyl(2.6, 13, -w * 0.3 + i * w * 0.3, 0, 0, '#c4c0b6', 18); P.cone(2.7, 2, -w * 0.3 + i * w * 0.3, 13, 0, '#9a968e', 18); } P.box(w, 1.2, d * 0.6, 0, 0, 0, '#6a665e'); return 15; }
    case 'watertower': { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.4, 12, 0.4, a * 2.4, 0, b * 2.4, '#6a5a4a'); P.cyl(3.6, 4, 0, 12, 0, '#8a7a6a', 16); P.cone(3.8, 1.6, 0, 16, 0, '#5a4a3a', 16); P.box(w * 0.6, 1.2, d * 0.6, 0, 0, 0, '#5a5048'); return 18; }
    case 'church': { P.box(w * 0.7, 8, d * 0.6, 0, 0, 0, '#c8c0b0'); P.box(3, 16, 3, w * 0.35, 0, 0, '#c8c0b0'); P.cone(2.4, 6, w * 0.35, 16, 0, '#4a6a5a', 4); P.add(new THREE.ConeGeometry(Math.hypot(w * 0.7, d * 0.6) / 2, 3, 4), '#5a3a2a', 0, 9.5, 0, Math.PI / 4); return 22; }
    case 'checkpoint': case 'fort': case 'fortress': case 'citadel': { const h = o.lm === 'citadel' ? 14 : 7; P.box(w, h, d, 0, 0, 0, '#8a867e'); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(3, h + 4, 3, a * w / 2, 0, b * d / 2, '#7a766e'); P.box(w * 0.3, h * 0.6, 0.3, 0, 0, d / 2 + 0.1, '#2a2c30'); P.box(0.2, 3, 1.6, w / 2 + 0.2, h, d / 2, '#9c1f1f'); return h + 4; }
    case 'arch': { P.box(3, 12, 4, -w * 0.35, 0, 0, '#c99a62'); P.box(3, 12, 4, w * 0.35, 0, 0, '#c99a62'); P.box(w, 3, 4, 0, 12, 0, '#b88a52'); P.box(w * 0.4, 2, d, 0, 0, 0, '#a07a4a'); return 15; }
    case 'derrick': case 'minehead': case 'pylon': case 'tower': {   // ориентир — большая решётчатая мачта (22 м): красно-белые секции, площадки, антенны и тарелки, растяжки
      const h = 22, red = o.lm === 'pylon' || o.lm === 'tower';
      P.use('concrete'); P.box(w * 0.7, 1.2, d * 0.6, 0, 0, 0, '#6a6458');
      P.use('metal').lattice(h, 2.4, 0.7, 8, 0.11, k => red ? (k % 2 ? '#b4ada0' : '#8a3a2e') : '#55524c');
      for (const y of [h * 0.55, h]) P.box(y === h ? 2.2 : 3.4, 0.12, y === h ? 2.2 : 3.4, 0, y, 0, '#454543');   // площадки
      P.cyl(0.08, 4, 0, h, 0, '#3a3a38', 6); P.cyl(0.2, 0.25, 0, h + 4, 0, '#ff2a1a', 8);
      for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4, dg = new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.4);
        P.add(dg, '#c8ccd0', Math.cos(a) * 1.5, h * (0.62 + i * 0.12), Math.sin(a) * 1.5, -a, Math.PI / 2); }
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; P.beam([0, h * 0.85, 0], [Math.cos(a) * 9, 0.05, Math.sin(a) * 9], 0.04, '#2a2a28'); }
      P.use(null); return h + 4;
    }
    case 'radar': case 'station': { P.box(w * 0.6, 4, d * 0.6, 0, 0, 0, '#7a8088'); P.cyl(0.6, 6, 0, 4, 0, '#5a5a5a', 8); const g = new THREE.SphereGeometry(4, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.2); P.add(g, '#d8dce0', 0, 10, 0, 0, -0.9); return 14; }
    case 'scrapmount': case 'volcano': { const col = o.lm === 'volcano' ? '#2a2220' : '#6b4a32'; P.cone(w * 0.55, o.lm === 'volcano' ? 20 : 12, 0, 0, 0, col, 14); if (o.lm === 'volcano') P.cyl(1.6, 0.4, 0, 19.6, 0, '#ff5a1a', 12); return o.lm === 'volcano' ? 20 : 12; }
    case 'hangar': case 'plane': case 'mall': { const g = new THREE.CylinderGeometry(d / 2, d / 2, w, 22, 1, false, 0, Math.PI); P.add(g, '#8a9098', 0, 0, 0, 0, 0, Math.PI / 2); P.box(w * 0.4, d * 0.3, 0.3, 0, 0, d / 2, '#2a2c30'); return d / 2; }
    case 'dam': case 'turbine': case 'bridge': case 'overpass': { P.box(w, 9, d * 0.5, 0, 0, 0, '#9a978e'); for (let i = -2; i <= 2; i++) P.box(1.2, 9.6, d * 0.55, i * w / 5, 0, 0, '#8a867e'); P.box(w, 0.6, d * 0.7, 0, 9, 0, '#6a665e'); return 10; }
    case 'skyscraper': { P.box(w * 0.8, 34, d * 0.8, 0, 0, 0, '#6a7078'); for (let f = 1; f < 11; f++) P.box(w * 0.82, 0.3, d * 0.82, 0, f * 3.2, 0, '#3a3f44'); P.rock(R, w * 0.3, 3, d * 0.3, 0, 34, 0, '#5a5a5a'); return 36; }
    case 'monument': case 'palace': { P.box(w, 2, d, 0, 0, 0, '#a8a296'); P.box(w * 0.6, 9, d * 0.5, 0, 2, 0, '#c8c0b0'); P.cyl(1.2, 10, 0, 11, 0, '#b0a890', 8, 0.4); P.box(0.2, 4, 2.4, w * 0.3, 11, 0, '#9c1f1f'); return 22; }
    case 'bunker': default: { P.box(w, 3.4, d, 0, 0, 0, '#7d7d72'); P.box(w * 0.5, 0.3, 0.2, 0, 2, d / 2 + 0.05, '#1a1a1a'); return 4; }
  }
}

/* ---------- рельеф (точная функция высоты — для земли, дороги, объектов и бойцов) ---------- */
/* Река: русло врезано на абсолютную глубину (дно BED, гладь WL), берега — пологий спуск 3 м.
   Мосты: настил идёт от берега до берега (высота по концам), бойцы ходят по настилу, земля под ним — русло с водой. */
/* мешок с песком: «подушка» — плоский верх, скруглённые торцы и бока (единичный размер, масштабируется) */
let PILLOW = null;
function pillow() { if (PILLOW) return PILLOW;
  const g = new THREE.BoxGeometry(1, 1, 1, 6, 2, 4), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(x * 2), az = Math.abs(z * 2), ay = Math.abs(y * 2);
    p.setY(i, y * (1 - Math.pow(ax, 3) * 0.6) * (1 - Math.pow(az, 3) * 0.5)); p.setX(i, x * (1 - ay * ay * 0.1)); p.setZ(i, z * (1 - ay * ay * 0.18)); }
  g.computeVertexNormals(); return (PILLOW = g); }
const BED = -2.1, WL = -1.15;
function heightFn(M) {
  const B = M.bounds, T = M.terrain || { hills: [], plates: [] }, seed = M.seed || 1, MT = M.mount;
  const n2 = (x, z) => { const s = Math.sin(x * 0.07 + seed) * Math.cos(z * 0.06 - seed * 0.3) + Math.sin(x * 0.023 + z * 0.031) * 0.6; return s; };
  const RV = riverView(M), BR = M.bridges || [], VX = M.dirt ? viewX(M) : null;
  const riverD = (x, z) => { let b = 1e9; for (const p of RV.line) { const d = Math.hypot(p.x - x, p.z - z); if (d < b) b = d; } return b; };
  // 1) общий рельеф региона (плавный шум) → 2) ровные площадки и старт/финиш → 3) дорожное полотно по сглаженному профилю
  const amp = (M.relief && M.relief.amp) || 0, rs = ((M.relief && M.relief.seed) || 0) + 11;
  const raw = (x, z) => amp ? amp * 2.2 * (noise3(x / 34, 0.5, z / 34, rs) * 0.65 + noise3(x / 15, 1.5, z / 15, rs + 3) * 0.35 - 0.5) : 0;
  const flats = (M.plazas || []).map(p => ({ x: p.x, z: p.z, r: p.r })).concat((M.deco || []).map(d => ({ x: d.x, z: d.z, r: 7 }))).map(f => ({ ...f, h: raw(f.x, f.z) }));
  const flat = (x, z) => { let h = raw(x, z); for (const f of flats) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r + 6) h = f.h + (h - f.h) * smooth((d - f.r) / 6); } return h; };
  const RG = new Map(), cellK = (x, z) => Math.floor(x / 4) + ':' + Math.floor(z / 4);
  if (amp) for (const rt of M.routes || [M.path]) {
    const hw = rt === M.path ? 2.1 : 1.6, hs = rt.map(p => flat(p.x, p.z));
    rt.forEach((p, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - 9); k <= Math.min(rt.length - 1, i + 9); k++) { s += hs[k]; n++; }
      const key = cellK(p.x, p.z); if (!RG.has(key)) RG.set(key, []); RG.get(key).push({ x: p.x, z: p.z, h: s / n, hw }); });
  }
  const macro = (x, z) => {
    if (!amp) return 0;
    let h = flat(x, z), best = null, bd = 1e9;
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const L = RG.get((cx + i) + ':' + (cz + j)); if (L) for (const p of L) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } } }
    if (best) h = best.h + (h - best.h) * smooth((bd - best.hw - 0.6) / 5);   // насыпь / выемка вдоль дороги
    if (RV) h *= smooth((riverD(x, z) - RV.w / 2 - 2) / 8);                    // к реке рельеф сходит на нет
    return h;
  };
  // овраги: крутые стенки (1.8 м), плоское дно
  const RVS = M.ravines || [];
  const ravAt = (x, z) => { let s = 0, rv = null; for (const r of RVS) { let d = 1e9; for (const p of r.line) { const q = Math.abs(p.x - x) + Math.abs(p.z - z); if (q < d + 2) { const e = Math.hypot(p.x - x, p.z - z); if (e < d) d = e; } }
    const t = smooth((r.w / 2 + (r.rim || 0.9) - d) / 1.8); if (t > s) { s = t; rv = r; } } return { s, rv }; };
  // ровные площадки под постройками (ручные карты): земля под объектом — на уровне его центра, вокруг плавный откос 2.5 м,
  // чтобы палатки, машины, ящики и блиндажи не тонули одним краем в склоне и не висели другим
  const PADX = new Set(['forest', 'orchard', 'snowforest', 'rocks', 'cliff', 'icecliff', 'mount', 'millhill', 'fence', 'palisade', 'woodfence', 'stonewall', 'basewall', 'wall', 'gate', 'nest', 'canyon', 'gorge', 'crevasse', 'lavarock', 'tunnelrock', 'bridge', 'landmark', 'ravine', 'rail']);   // ravine/rail: кружки пропасти и перила мостов — не подсыпать (иначе край тянет на дно)
  let PADS = null;
  const padsOf = () => { PADS = [];
    if (!M.dirt) return;
    const sq = o => o.w != null ? { w: o.w, d: o.d, a: o.a || 0 } : { r: o.r || 1 };
    const L = (M.obs || []).filter(o => !PADX.has(o.t) && (o.w != null ? o.w * o.d < 400 : (o.r || 0) < 6)).map(o => Object.assign({ x: o.x, z: o.z }, sq(o)))
      .concat((M.props || []).filter(d => d.k === 'boards' || d.k === 'tarp' || d.k === 'sacks' || d.k === 'drums').map(d => d.k === 'boards' ? { x: d.x, z: d.z, w: d.w || 4, d: 1.3, a: d.a || 0 } : { x: d.x, z: d.z, r: 1.2 }));
    for (const o of L) { o.h = ground0(o.x, o.z); o.R = (o.r != null ? o.r : Math.hypot(o.w, o.d) / 2) + 3; PADS.push(o); } };
  const padD = (o, x, z) => { if (o.r != null) return Math.max(0, Math.hypot(x - o.x, z - o.z) - o.r - 0.3);
    const c = Math.cos(o.a), s2 = Math.sin(o.a), dx = x - o.x, dz = z - o.z, lx = dx * c + dz * s2, lz = -dx * s2 + dz * c; return Math.hypot(Math.max(0, Math.abs(lx) - o.w / 2 - 0.4), Math.max(0, Math.abs(lz) - o.d / 2 - 0.4)); };
  const ground = (x, z) => { let h = ground0(x, z); if (!PADS) padsOf();
    if (PADS.length && ((RVS.length && ravAt(x, z).s > 0.02) || (RV && riverD(x, z) < RV.w / 2 + 3))) return h;   // окопы и русло не засыпать
    for (const o of PADS) { if (Math.abs(x - o.x) > o.R || Math.abs(z - o.z) > o.R) continue; const t = smooth(padD(o, x, z) / 2.5); if (t < 1) h = o.h + (h - o.h) * t; }
    return h; };
  const ground0 = (x, z) => {
    let h = macro(x, z) + (T.base || 0);
    if (M.canyon) { const cn = M.canyon, P2 = cn.pts; let best = 1e9, hw = 8; for (let i = 0; i < P2.length - 1; i++) { const [a, b] = P2[i], [c, e] = P2[i + 1], dx = c - a, dy = e - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dy) / (dx * dx + dy * dy))), dd = Math.hypot(x - a - dx * t, z - b - dy * t); if (dd < best) { best = dd; hw = cn.hw[i] + (cn.hw[i + 1] - cn.hw[i]) * t; } }   // каньон: плато со слоистыми отвесными стенами вдоль русла
      const jag = 1.6 * Math.sin(x * 0.45 + z * 0.2) * Math.cos(z * 0.38 - x * 0.12) + 0.8 * Math.sin(x * 1.3 + z * 1.1), s0 = (best - hw + jag) / (cn.edge || 4); if (s0 > 0) { const tt = Math.min(1, s0), st = Math.floor(tt * 3) / 3, fr = tt * 3 - Math.floor(tt * 3); h += cn.h * (st + smooth(Math.min(1, fr * 2.2)) / 3); } }
    for (const p of T.hills) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r) h += M.rocky ? p.h * Math.pow(smooth(1 - d / p.r), 0.6) * (1 + 0.18 * Math.sin(x * 0.7 + z * 0.5) * Math.cos(z * 0.9 - x * 0.3)) : p.h * smooth(1 - d / p.r); }   // скальная карта: гряды — округлые купола с буграми
    for (const p of T.plates) { const d = Math.hypot(x - p.x, z - p.z); h += p.h * smooth((p.r + 2 - d) / 2); }
    if (T.dykes) { let a = 0; for (const dk of T.dykes) { const P2 = dk.pts; let b = 1e9; if (P2.length === 1) b = Math.hypot(x - P2[0][0], z - P2[0][1]); else for (let i = 0; i + 1 < P2.length; i++) { const [ax, az] = P2[i], [bx, bz] = P2[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); b = Math.min(b, Math.hypot(x - ax - dx * t, z - az - dz * t)); }
      if (dk.r > 4) b += 1.2 * Math.sin(x * 0.27 + z * 0.19) * Math.cos(z * 0.23 - x * 0.11); const v = dk.h * smooth((dk.r + 2 - b) / 2); if (v > a) a = v; } h += a; }   // насыпи над низиной: max, а не сумма
    const dx = Math.max(B.x0 - x, 0, x - B.x1), dz = Math.max(B.z0 - z, 0, z - B.z1), out = Math.hypot(dx, dz);   // за краем — горы
    if (out > 0) { let cut = 1; if (VX) { const dd = VX.dist(x, z); if (dd < 16) cut = 0.08 + 0.92 * smooth((dd - 3.5) / 12); }
      if (M.backWall) { const bw = M.backWall, s = (x - bw.x) * bw.nx + (z - bw.z) * bw.nz; const dp = bw.depth || 1e9; cut = Math.min(cut, s <= -2 ? smooth((-s - 2) / 14) : s < dp ? 0 : smooth((s - dp) / 10)); }
      h += smooth(out / 16) * (6 + 5 * (1 + n2(x, z))) * cut; }   // за краем — горы; под уходящей дорогой и рекой — выемка
    if (MT) {   // гора за краем двора (ручная карта): склон с уступами, вершины разной высоты, скальная «шершавость»
      const ox = x - MT.o[0], oz = z - MT.o[1], d = ox * MT.dir[0] + oz * MT.dir[1], u = -ox * MT.dir[1] + oz * MT.dir[0], e = d + 3 * Math.sin(u * 0.11 + 1.3) + 2 * Math.sin(u * 0.27);
      if (e > 0) { const s = smooth(e / MT.run), pk = 0.72 + 0.28 * Math.sin(u * 0.06 + 0.5) + 0.18 * Math.sin(u * 0.17 + 2), st = Math.round(e / 4.5) * 4.5;
        h += MT.h * pk * Math.pow(s, 1.35) + Math.abs(Math.sin(x * 0.9 + z * 0.4) * Math.cos(z * 0.7 - x * 0.3)) * 1.6 * s + Math.min(1, s * 3) * 0.9 * Math.sin((e - st) * 0.7); } }
    if (RVS.length) { const k = ravAt(x, z); if (k.s > 0) h -= k.rv.depth * k.s + k.s * 0.15 * Math.sin(x * 1.3 + z * 0.9); }
    // русло: берег опускается к воде только внутри непроходимой полосы (RV.w/2) — у кромки бойцы стоят на сухом берегу, а не под водой
    if (RV) { const d = riverD(x, z), s = smooth((RV.w / 2 + 0.3 - d) / 2.4); if (s > 0) h = h * (1 - s) + (BED + 0.25 * Math.sin(x * 0.9 + z * 0.7)) * s; }
    return h;
  };
  // настилы мостов: ось поперёк реки (u), вдоль реки (v); высота — по берегам на концах
  // мост идёт вдоль дороги (если дорога пересекает реку наискосок — косой мост длиннее); ширина — под дорогу
  const decks = BR.map(bb => {
    const { cx, cz, ux, uz, span, half, ww } = bb;   // настил рассчитан в mapgen (там же вода по бокам)
    const e1 = Math.max(0, ground(cx + ux * (half + 0.8), cz + uz * (half + 0.8))), e2 = Math.max(0, ground(cx - ux * (half + 0.8), cz - uz * (half + 0.8)));
    return { bb: { x: cx, z: cz }, st: bb.st, ux, uz, vx: -uz, vz: ux, half, span, ww, e1: e1 + 0.32, e2: e2 + 0.32 }; });
  const deckAt = (x, z) => { for (const d of decks) { const dx = x - d.bb.x, dz = z - d.bb.z, a = dx * d.ux + dz * d.uz, b = dx * d.vx + dz * d.vz;
    if (Math.abs(a) <= d.half + 0.6 && Math.abs(b) <= d.ww) return { d, a, y: d.e2 + (d.e1 - d.e2) * Math.max(0, Math.min(1, (a + d.half) / (2 * d.half))) }; } return null; };
  // насыпь-подъезд: земля у концов моста плавно поднимается до уровня настила (3 м), по бокам — откос 1.5 м
  const RAMP = 3;
  const vis = (x, z) => { let h = ground(x, z);
    for (const d of decks) { const dx = x - d.bb.x, dz = z - d.bb.z, a = dx * d.ux + dz * d.uz, b = dx * d.vx + dz * d.vz, aa = Math.abs(a), end = d.half + 0.6;
      if (d.st === 'rope' || aa < d.half - 2 || aa > end + RAMP || Math.abs(b) > d.ww + 1.5) continue;   // висячий мост — без насыпи
      const top = (a > 0 ? d.e1 : d.e2) - 0.03, t = smooth(Math.max(Math.max(0, aa - end) / RAMP, Math.max(0, Math.abs(b) - d.ww) / 1.5));
      h = Math.max(h, top + (Math.min(top, h) - top) * t); }
    return h; };
  const walk = (x, z) => { const h = decks.length ? vis(x, z) : ground(x, z), k = decks.length ? deckAt(x, z) : null; return k ? Math.max(h, k.y) : h; };
  walk.ground = decks.length ? vis : ground; walk.decks = decks; walk.deckAt = deckAt; walk.riverD = RV ? riverD : null; walk.ravAt = ravAt;
  return walk;
}

/* ---------- процедурные текстуры воды (бесшовные: целые частоты волн) ---------- */
function rippleNormal(seed, strength, n = 256) {
  const cv = document.createElement('canvas'); cv.width = cv.height = n; const ctx = cv.getContext('2d'), img = ctx.createImageData(n, n), R = rng(seed), W = [];
  for (let i = 0; i < 18; i++) W.push([(1 + ((R() * 5) | 0)) * (R() < 0.5 ? -1 : 1), (2 + ((R() * 9) | 0)) * (R() < 0.5 ? -1 : 1), R() * 6.283, 1 / (1 + i * 0.45)]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let gx = 0, gy = 0; for (const [fx, fy, ph, a] of W) { const c = Math.cos(6.283 * (fx * x + fy * y) / n + ph) * a; gx += c * fx; gy += c * fy; }
    let nx = -gx * strength, ny = -gy * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (y * n + x) * 4; img.data[k] = (nx * 0.5 + 0.5) * 255; img.data[k + 1] = (ny * 0.5 + 0.5) * 255; img.data[k + 2] = (nz * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function blotchMap(seed, base, spots, lines, n = 512) {   // пятна (снег на льду, плёнка на кислоте) и трещины
  const cv = document.createElement('canvas'); cv.width = cv.height = n; const ctx = cv.getContext('2d'), R = rng(seed);
  ctx.fillStyle = base; ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < 70; i++) { const x = R() * n, y = R() * n, r = 10 + R() * 60, g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, spots[(R() * spots.length) | 0]); g.addColorStop(1, 'rgba(0,0,0,0)');
    for (const [ox, oy] of [[0, 0], [n, 0], [-n, 0], [0, n], [0, -n]]) { ctx.save(); ctx.translate(ox, oy); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore(); } }
  if (lines) { ctx.strokeStyle = lines; for (let i = 0; i < 26; i++) { let x = R() * n, y = R() * n, a = R() * 6.28; ctx.lineWidth = 0.6 + R() * 1.6; ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 8 + R() * 10; k++) { a += (R() - 0.5) * 1.1; x += Math.cos(a) * 9; y += Math.sin(a) * 9; ctx.lineTo(x, y); } ctx.stroke(); } }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- мосты: бетонный (пригород, плотина), деревянный (лес, снег), стальная ферма (промзона, химзона) ---------- */
function buildBridge(style, L, Wd, span, deckY, R, snow) {
  const P = new Parts(true), bedL = BED - deckY - 0.4, tall = style === 'steel';
  const tone = (c, k) => C(c).multiplyScalar(k).getStyle();
  const abut = col => { for (const s of [-1, 1]) { P.box(1.8, -bedL - 0.62, Wd + 0.5, s * (L / 2 - 0.6), bedL, 0, col); P.box(0.4, 0.45, Wd + 0.9, s * (L / 2 + 0.05), -0.5, 0, tone(col, 0.9)); } };   // устой под настилом, верх не выше покрытия
  const pierX = [-span * 0.22, span * 0.22], RL = Math.min(L, span + 2.4);   // перила/ферма — над водой и 1.2 м на берег (как в правилах)
  if (style === 'concrete') {
    const cc = '#8f8c84';
    P.box(L, 0.55, Wd, 0, -0.6, 0, cc); P.box(L, 0.06, 0.04, 0, -0.62, Wd / 2 + 0.01, '#5d5a54'); P.box(L, 0.06, 0.04, 0, -0.62, -Wd / 2 - 0.01, '#5d5a54');
    P.box(L, 0.07, Wd - 1.7, 0, -0.06, 0, '#3a3c3f');                                                   // асфальт
    for (const s of [-1, 1]) { P.box(0.22, 0.03, Wd - 0.3, s * (L / 2 - 1.35), 0.0, 0, '#55595d'); P.box(0.05, 0.035, Wd - 0.3, s * (L / 2 - 1.35), 0.0, 0, '#1e2022'); }   // деформационные швы
    for (let x = -L / 2 + 1; x < L / 2 - 1; x += 2.6) P.box(1.3, 0.012, 0.13, x, 0.012, 0, '#e4dfcf');   // разметка
    for (const s of [-1, 1]) {
      P.box(L, 0.012, 0.1, 0, 0.012, s * (Wd / 2 - 1.05), '#e4dfcf');
      P.box(L, 0.22, 0.85, 0, -0.05, s * (Wd / 2 - 0.42), '#a7a399');                                  // тротуар
      P.box(RL, 0.4, 0.22, 0, 0.17, s * (Wd / 2 - 0.11), '#9c998f');                                   // парапет (над водой)
      for (let x = -RL / 2 + 0.4; x <= RL / 2 - 0.3; x += 1.25) P.box(0.07, 0.72, 0.07, x, 0.57, s * (Wd / 2 - 0.11), '#5b6167');
      P.box(RL - 0.6, 0.07, 0.07, 0, 1.25, s * (Wd / 2 - 0.11), '#6f777e'); P.box(RL - 0.6, 0.05, 0.05, 0, 0.9, s * (Wd / 2 - 0.11), '#6f777e');
      for (const e of [-1, 1]) P.box(0.4, 1.35, 0.4, e * RL / 2, 0, s * (Wd / 2 - 0.13), '#8f8c84');   // концевые столбы
    }
    for (const z of [-Wd * 0.32, 0, Wd * 0.32]) P.box(L - 1, 0.55, 0.38, 0, -1.15, z, '#827f77');           // балки
    for (const px of pierX) { P.box(0.9, 0.5, Wd * 0.88, px, -1.65, 0, '#86837b'); for (const z of [-Wd * 0.28, Wd * 0.28]) P.cyl(0.36, -1.65 - bedL, px, bedL, z, '#8a877f', 14);
      P.box(1.05, 0.5, Wd * 0.7, px, WL - deckY - 0.25, 0, tone('#4d5a4a', 1)); }                        // тёмная полоса намокания
    for (const s of [-1, 1]) { const x = s * L * 0.18, z = -s * (Wd / 2 - 0.11); P.cyl(0.07, 4, x, 0.35, z, '#4a4f55', 8); P.box(0.9, 0.08, 0.08, x, 4.3, z + s * 0.4, '#4a4f55'); P.box(0.45, 0.12, 0.22, x, 4.22, z + s * 0.8, '#ffe8b0'); }
    abut('#86837b');
  } else if (style === 'wood') {
    const pl = ['#7c6040', '#6c5236', '#86684a', '#735a3c'];
    for (const z of [-Wd * 0.36, 0, Wd * 0.36]) P.add(new THREE.CylinderGeometry(0.2, 0.22, L, 9), '#4f3c2a', 0, -0.36, z, 0, 0, Math.PI / 2);   // прогоны-брёвна
    for (let x = -L / 2 + 0.17; x < L / 2; x += 0.33) P.add(new THREE.BoxGeometry(0.29, 0.08, Wd + (R() - 0.5) * 0.25), pl[(R() * pl.length) | 0], x, -0.06 + (R() - 0.5) * 0.02, (R() - 0.5) * 0.12, (R() - 0.5) * 0.03, 0, (R() - 0.5) * 0.03);
    for (const s of [-1, 1]) {
      for (let x = -RL / 2; x <= RL / 2 + 0.01; x += RL / Math.round(RL / 1.6)) P.add(new THREE.BoxGeometry(0.15, 1.05, 0.15), '#5a4430', x, 0.48, s * (Wd / 2 - 0.08), 0, (R() - 0.5) * 0.06, (R() - 0.5) * 0.05);
      P.add(new THREE.CylinderGeometry(0.075, 0.08, RL, 7), '#6a5036', 0, 0.98, s * (Wd / 2 - 0.08), 0, 0, Math.PI / 2);
      P.add(new THREE.CylinderGeometry(0.06, 0.06, RL, 7), '#5e472f', 0, 0.55, s * (Wd / 2 - 0.08), 0, 0, Math.PI / 2);
      if (snow) P.box(RL, 0.07, 0.18, 0, 1.05, s * (Wd / 2 - 0.08), '#eef3f7');
    }
    for (const px of [...pierX, 0]) { const hgt = -0.5 - bedL;   // сваи из брёвен с поперечиной и раскосами
      for (const z of [-Wd / 2 + 0.35, 0, Wd / 2 - 0.35]) P.add(new THREE.CylinderGeometry(0.17, 0.2, hgt, 8), '#4a3826', px, bedL + hgt / 2, z, 0, (R() - 0.5) * 0.05, (R() - 0.5) * 0.05);
      P.add(new THREE.CylinderGeometry(0.15, 0.15, Wd, 8), '#4f3c2a', px, -0.62, 0, 0, Math.PI / 2, 0);
      const dl = Math.hypot(Wd - 0.7, hgt * 0.7); P.add(new THREE.BoxGeometry(0.1, dl, 0.1), '#56412c', px, bedL + hgt * 0.55, 0, 0, Math.atan2(Wd - 0.7, hgt * 0.7), 0); }
    if (snow) for (let i = 0; i < 26; i++) {   // снег: наметено у перил и пятнами по краям, колея посередине чистая
      const s = R() < 0.5 ? -1 : 1, z = s * (Wd / 2 - 0.3 - Math.pow(R(), 2) * Wd * 0.3), rr = 0.25 + R() * 0.55;
      P.add(new THREE.SphereGeometry(rr, 8, 5).scale(1.6 + R(), 0.14, 1), '#edf2f6', (R() - 0.5) * (L - 1.5), 0.0, z, (R() - 0.5) * 0.6);
    }
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) P.add(new THREE.CylinderGeometry(0.2, 0.2, Wd + 0.6, 8), '#4a3826', s * (L / 2 - 0.4 - k * 0.42), -0.3 - k * 0.42, 0, 0, Math.PI / 2, 0);   // сруб-устой
  } else if (style === 'arch') {   // арочный стальной мост: клёпаные арки (большая—малая—большая) с подвесками, каменные быки с ледорезами, заряды под настилом
    const rc = () => ['#8a3e26', '#7a3a24', '#94482c', '#703422'][(R() * 4) | 0], stone = ['#8a8274', '#7a7366', '#948b7c'];
    P.box(L, 0.36, Wd + 1.4, 0, -0.42, 0, '#4a4642'); P.box(L, 0.06, Wd - 0.4, 0, -0.06, 0, '#5a5650');   // настил + тротуары
    for (let x = -L / 2 + 0.7; x < L / 2; x += 1.4) P.box(0.05, 0.012, Wd - 0.6, x, 0.0, 0, '#6a665e');
    for (const s of [-1, 1]) { P.box(L, 0.14, 0.7, 0, -0.06, s * (Wd / 2 + 0.35), '#6e6a62'); P.box(L, 0.05, 0.05, 0, 1.0, s * (Wd / 2 + 0.68), '#3a3632');
      for (let x = -L / 2 + 0.5; x < L / 2; x += 1.5) P.box(0.06, 1.0, 0.06, x, 0, s * (Wd / 2 + 0.68), '#3a3632'); }
    const xa = -RL / 2, xb = RL / 2, p1 = -RL * 0.16, p2 = RL * 0.16, spans = [[xa, p1, 4.6], [p1, p2, 3.0], [p2, xb, 4.6]];
    for (const [a, b, hA] of spans) { const len = b - a, NS = 14;
      for (const s of [-1, 1]) { const z = s * (Wd / 2 + 0.05), pt = i => { const t = i / NS; return [a + len * t, hA * Math.sin(Math.PI * t)]; };
        for (let i = 0; i < NS; i++) { const [x0, y0] = pt(i), [x1, y1] = pt(i + 1), dl = Math.hypot(x1 - x0, y1 - y0);
          P.add(new THREE.BoxGeometry(dl + 0.04, 0.34, 0.3), rc(), (x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, Math.atan2(y1 - y0, x1 - x0));   // пояс арки
          P.add(new THREE.BoxGeometry(dl + 0.04, 0.16, 0.22), rc(), (x0 + x1) / 2, (y0 + y1) / 2 - 0.45 * Math.sin(Math.PI * (i + 0.5) / NS), z, 0, 0, Math.atan2(y1 - y0, x1 - x0)); }   // нижний пояс
        for (let i = 1; i < NS; i++) { const [x0, y0] = pt(i); P.box(0.12, y0, 0.12, x0, 0, z, '#5a2c1c');   // подвески
          if (i % 2) { const [x1, y1] = pt(i + 1), dl = Math.hypot(x1 - x0, y1); P.add(new THREE.BoxGeometry(0.08, dl, 0.08), '#62301e', (x0 + x1) / 2, y1 / 2, z, 0, 0, -Math.atan2(x1 - x0, y1)); } } }
      for (let i = 2; i < NS - 1; i += 2) { const t = i / NS, x = a + len * t, y = hA * Math.sin(Math.PI * t);   // поперечные связи поверху
        P.box(0.16, 0.16, Wd + 0.3, x, y - 0.1, 0, rc()); if (i % 4 === 0) for (const k of [-1, 1]) P.add(new THREE.BoxGeometry(0.08, Math.hypot(Wd, 0.6), 0.08), '#5a2c1c', x, y - 0.35, 0, k * 1.3, 0, 0); } }
    for (const px of [p1, p2]) { const hgt = -0.6 - bedL;   // каменные быки с ледорезами, кладка рядами
      P.use('rock'); for (let k = 0; k < Math.ceil(hgt / 0.5); k++) P.box(2.2, 0.5, Wd + 0.6, px, bedL + k * 0.5, 0, stone[k % 3]);
      for (const s of [-1, 1]) { const cw = new THREE.CylinderGeometry(1.1, 1.1, hgt, 3, 1); cw.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2); cw.scale(1, 1, 1.1); P.add(cw, stone[1], px, bedL + hgt / 2, s * (Wd / 2 + 0.3)); }   // ледорезы-клинья
      P.use('metal'); P.box(2.6, 0.25, Wd + 1.2, px, -0.82, 0, '#5e584e');
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) P.box(0.34, 0.5, 0.22, px - 0.45 + k * 0.45, -1.3, s * (Wd / 2 + 0.2), '#b8241e');   // заряды (красные шашки) под настилом
      for (const s of [-1, 1]) P.beam([px - 0.6, -1.05, s * (Wd / 2 + 0.25)], [px + 0.6, -1.05, s * (Wd / 2 + 0.25)], 0.02, '#222'); }
    abut('#7d7568');
  } else if (style === 'rope') {   // висячий мост: настил из досок с провисом, верёвочные поручни на бревенчатых стойках, оттяжки-подвесы, снег, сосульки
    const sag = x => -0.3 * (1 - Math.pow(2 * x / L, 2)), hz = Wd / 2 - 0.1, pl = ['#7a6a52', '#6e5e48', '#86765a', '#5e5040'];
    P.use('wood'); for (let x = -L / 2 + 0.2; x < L / 2 - 0.2; x += 0.36) { if (R() < 0.03) continue; const y = sag(x); P.add(new THREE.BoxGeometry(0.28, 0.07, Wd - 0.3 + (R() - 0.5) * 0.25), pl[(R() * 4) | 0], x, y - 0.06, (R() - 0.5) * 0.08, (R() - 0.5) * 0.04, (R() - 0.5) * 0.08, 0);
      if (snow && R() < 0.25) { P.use('plaster'); P.add(new THREE.BoxGeometry(0.26, 0.03, (Wd - 0.6) * (0.15 + R() * 0.3)), '#eef3f7', x, y - 0.01, (R() - 0.5) * 0.4); P.use('wood'); }
      if (snow && R() < 0.18) { P.use('plaster'); P.add(new THREE.ConeGeometry(0.035, 0.25 + R() * 0.3, 4), '#d8ecf6', x, y - 0.3, (R() - 0.5) * Wd * 0.8, Math.PI); P.use('wood'); } }
    const Lr = L / 2 - 0.5, seg = 18; for (const s of [-1, 1]) {
      P.add(new THREE.CylinderGeometry(0.16, 0.2, 2.4, 7), '#4e3e2a', -Lr, 0.6, s * (hz + 0.15)); P.add(new THREE.CylinderGeometry(0.16, 0.2, 2.4, 7), '#4e3e2a', Lr, 0.6, s * (hz + 0.15));
      if (snow) { P.use('plaster'); for (const x of [-Lr, Lr]) P.add(new THREE.SphereGeometry(0.2, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#eef3f7', x, 1.8, s * (hz + 0.15)); P.use('wood'); }
      P.use('canvas'); let pv = null, pd = null; for (let k = 0; k <= seg; k++) { const x = -Lr + 2 * Lr * k / seg, t = x / Lr, yr = 1.75 - 0.75 * (1 - t * t), yd = sag(x) - 0.12, c = [x, yr, s * hz], cd = [x, yd, s * hz];
        if (pv) { P.beam(pv, c, 0.045, '#8a7a5a'); P.beam(pd, cd, 0.05, '#7a6a4e'); } if (k > 0 && k < seg) P.beam([x, yd, s * hz], c, 0.015, '#8a7a5a'); pv = c; pd = cd; }
      for (const e of [-1, 1]) P.beam([e * Lr, 1.7, s * (hz + 0.15)], [e * (Lr + 1.6), -0.3, s * (hz + 0.6)], 0.04, '#7a6a4e'); P.use('wood'); }
  } else if (style === 'plank') {   // дощатый мостик: сваи из жердей, два бревна-прогона, настил из неровных досок с щелями, перила из жердей
    P.use('wood'); for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(0.2, 0.2, L, 8); g.rotateZ(Math.PI / 2); P.add(g, '#5e4e38', 0, -0.35, s * (Wd / 2 - 0.4)); }
    for (let x = -L / 2; x < L / 2; x += 0.42) { if (R() < 0.04) continue; P.box(0.36, 0.08, Wd - 0.2 + (R() - 0.5) * 0.4, x + 0.21, -0.12 + (R() - 0.5) * 0.03, (R() - 0.5) * 0.15, ['#7a6448', '#6e5a40', '#86704e'][(R() * 3) | 0]); }
    for (const px of [-L / 2 + 0.8, -span * 0.2, span * 0.2, L / 2 - 0.8]) for (const s of [-1, 1]) { P.box(0.22, -bedL + 1.0, 0.22, px, bedL, s * (Wd / 2 - 0.3), '#4e4030'); P.box(0.14, 1.1, 0.14, px, -0.1, s * (Wd / 2 - 0.1), '#5e4e38'); }
    for (const s of [-1, 1]) { P.beam([-L / 2 + 0.8, 0.95, s * (Wd / 2 - 0.1)], [L / 2 - 0.8, 0.95, s * (Wd / 2 - 0.1)], 0.1, '#6a5638'); P.beam([-L / 2 + 0.8, 0.5, s * (Wd / 2 - 0.1)], [L / 2 - 0.8, 0.5, s * (Wd / 2 - 0.1)], 0.07, '#5e4e38'); }
  } else if (style === 'stone') {   // старый каменный арочный мост: одна арка из клиньев-вуссуаров, надарочное заполнение рядами камня, парапет, металлический отбойник
    const st = ['#8e887c', '#7e786c', '#9a9488', '#868074'], sc = () => st[(R() * st.length) | 0], half = RL / 2 + 0.4, top = -0.95, rise = top - (bedL + 0.4), NV = 17;
    P.use('rock'); P.box(L, 0.5, Wd + 0.9, 0, -0.55, 0, '#7a746a'); P.box(L, 0.06, Wd - 0.6, 0, -0.06, 0, '#4a4a48'); for (let x = -L / 2 + 1; x < L / 2 - 1; x += 2.6) P.box(1.2, 0.012, 0.12, x, 0.0, 0, '#c8b860');
    for (let i = 0; i < NV; i++) { const a0 = Math.PI * i / NV, a1 = Math.PI * (i + 1) / NV, am = (a0 + a1) / 2, x = -Math.cos(am) * half, y = bedL + 0.4 + Math.sin(am) * rise, dl = half * (a1 - a0) + 0.05;   // клинья свода
      for (const s of [-1, 1]) P.add(new THREE.BoxGeometry(dl, 0.7, 0.5), i % 2 ? '#8a8478' : '#a29c90', x, y, s * (Wd / 2 + 0.2), 0, 0, am - Math.PI / 2);
      P.add(new THREE.BoxGeometry(dl, 0.3, Wd + 0.2), '#6e685e', x, y - 0.2, 0, 0, 0, am - Math.PI / 2); }
    for (let x = -L / 2; x < L / 2; x += 0.9) { const t = Math.min(1, Math.abs(x) / half), ya = Math.abs(x) < half ? bedL + 0.4 + Math.sqrt(Math.max(0, 1 - t * t)) * rise + 0.3 : bedL; if (-0.8 - ya > 0.05) for (const s of [-1, 1]) for (let y = ya; y < -0.8; y += 0.45) P.box(0.88, Math.min(0.44, -0.8 - y), 0.5, x + 0.45, y, s * (Wd / 2 + 0.2), sc()); }   // надарочные стенки рядами
    for (const s of [-1, 1]) { P.box(L, 0.55, 0.5, 0, 0, s * (Wd / 2 + 0.2), '#8a8478'); P.box(L, 0.08, 0.6, 0, 0.55, s * (Wd / 2 + 0.2), '#9a9488');
      P.use('metal'); P.box(L, 0.3, 0.06, 0, 0.75, s * (Wd / 2 - 0.1), '#a8aca8'); for (let x = -L / 2 + 0.6; x < L / 2; x += 2) P.box(0.1, 0.9, 0.1, x, 0.2, s * (Wd / 2 - 0.05), '#8a8e8a'); P.use('rock'); }
    abut('#7e786c');
  } else if (style === 'camel') {   // старый мост из трёх «горбатых» ферм (Pratt/camelback), ржавчина, бетонные быки с ледорезами, разбитый асфальт
    const rust = ['#7a4a30', '#6a3e28', '#84523a', '#5e3a26'], rc = () => rust[(R() * rust.length) | 0], NSP = 3, sp = RL / NSP, NP = 6, pw = sp / NP;
    P.box(L, 0.42, Wd + 0.8, 0, -0.48, 0, '#4a4642'); P.box(L, 0.06, Wd - 0.5, 0, -0.06, 0, '#3c3c3a');
    for (let x = -L / 2 + 1; x < L / 2 - 1; x += 2.6) P.box(1.2, 0.012, 0.12, x, 0.0, 0, '#b8a860');
    for (let k = 0; k < 10; k++) P.box(0.6 + R() * 1.2, 0.015, 0.5 + R() * 0.9, (R() - 0.5) * (L - 3), 0.0, (R() - 0.5) * (Wd - 1.6), '#2a2a28');   // выбоины и лужи
    const bar = (x0, y0, x1, y1, z, t, col) => { const dl = Math.hypot(x1 - x0, y1 - y0); P.add(new THREE.BoxGeometry(dl + 0.05, t, t), col || rc(), (x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, Math.atan2(y1 - y0, x1 - x0)); };
    for (let j = 0; j < NSP; j++) { const a = -RL / 2 + j * sp, hh = i => (i <= 0 || i >= NP) ? 0 : 3.4 + 2.6 * Math.sin(Math.PI * i / NP), X = i => a + i * pw;
      for (const s of [-1, 1]) { const z = s * (Wd / 2 + 0.12);
        bar(a, -0.2, a + sp, -0.2, z, 0.42);   // нижний пояс
        bar(X(0), -0.2, X(1), hh(1), z, 0.42); bar(X(NP), -0.2, X(NP - 1), hh(NP - 1), z, 0.42);   // наклонные торцевые стойки
        for (let i = 1; i < NP - 1; i++) bar(X(i), hh(i), X(i + 1), hh(i + 1), z, 0.42);   // верхний пояс-ломаная (горб)
        for (let i = 1; i < NP; i++) P.box(0.22, hh(i), 0.22, X(i), -0.2, z, rc());   // стойки
        for (let i = 1; i < NP - 1; i++) { const c = X(i) + pw / 2 < a + sp / 2; bar(c ? X(i) : X(i + 1), hh(c ? i : i + 1), c ? X(i + 1) : X(i), 0, z, 0.18); }   // раскосы к середине
        P.box(sp, 0.05, 0.05, a + sp / 2, 1.0, s * (Wd / 2 - 0.2), '#4a3a30'); for (let x = a + 0.6; x < a + sp; x += 1.2) P.box(0.05, 1.0, 0.05, x, 0, s * (Wd / 2 - 0.2), '#4a3a30'); }
      for (let i = 1; i < NP; i++) { P.box(0.2, 0.24, Wd + 0.5, X(i), hh(i) - 0.1, 0, rc()); if (i < NP - 1) for (const k of [-1, 1]) P.add(new THREE.BoxGeometry(0.1, 0.1, Math.hypot(Wd, pw) ), '#5a3422', X(i) + pw / 2, (hh(i) + hh(i + 1)) / 2 - 0.1, 0, k * Math.atan2(pw, Wd), 0, 0); }   // верхние связи, крестовины
      for (const e of [0, NP]) P.box(0.3, 0.3, Wd + 0.5, X(e === 0 ? 1 : NP - 1), hh(1) - 0.9, 0, rc());   // портальные балки
    }
    for (let j = 1; j < NSP; j++) { const px = -RL / 2 + j * sp, hgt = -0.7 - bedL;   // бетонные быки: тело, ледорезы, оголовок, полоса намокания
      P.use('concrete'); P.box(2.6, hgt, Wd + 1.4, px, bedL, 0, '#8e8b82'); P.box(3.0, 0.5, Wd + 2.0, px, -1.2, 0, '#9a978e');
      for (const s of [-1, 1]) { const cw = new THREE.CylinderGeometry(1.3, 1.3, hgt, 3, 1); cw.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2); P.add(cw, '#8a877e', px, bedL + hgt / 2, s * (Wd / 2 + 0.7)); }
      P.box(2.7, 0.6, Wd + 1.5, px, WL - 0.3, 0, '#5a6052'); P.use('metal'); }
    abut('#86837b');
  } else {   // стальная ферма
    const rust = ['#6b4a32', '#7a5236', '#5e4636', '#6e5040'], rc = () => rust[(R() * rust.length) | 0], th = 3.4, n = Math.max(3, Math.round(RL / 2.8)), pw = RL / n;
    P.box(L, 0.32, Wd, 0, -0.38, 0, '#4b4f53'); P.box(L, 0.05, Wd - 0.5, 0, -0.06, 0, '#3e4245');
    for (let x = -L / 2 + 0.6; x < L / 2; x += 1.2) P.box(0.04, 0.012, Wd - 0.6, x, 0.0, 0, '#55595d');   // рифлёный настил
    for (const s of [-1, 1]) { const z = s * (Wd / 2 + 0.05);   // ферма — над водой; на концах настил открыт на берег
      P.box(L, 0.38, 0.32, 0, -0.4, z, rc()); P.box(RL - pw, 0.34, 0.32, 0, th, z, rc());
      for (let i = 0; i <= n; i++) { const x = -RL / 2 + i * pw; if (i > 0 && i < n) P.box(0.24, th, 0.24, x, 0, z, rc()); }
      for (let i = 0; i < n; i++) { const x0 = -RL / 2 + i * pw, dir = x0 + pw / 2 < 0 ? 1 : -1, dl = Math.hypot(pw, th);
        if (i === 0 || i === n - 1) P.add(new THREE.BoxGeometry(0.26, dl, 0.26), rc(), x0 + pw / 2, th / 2, z, 0, 0, (i === 0 ? -1 : 1) * Math.atan2(pw, th));
        else P.add(new THREE.BoxGeometry(0.18, dl, 0.18), rc(), x0 + pw / 2, th / 2, z, 0, 0, -dir * Math.atan2(pw, th)); }
      P.box(RL, 0.05, 0.05, 0, 1.0, s * (Wd / 2 - 0.15), '#5a5e62');
    }
    for (let i = 1; i < n; i++) P.box(0.18, 0.18, Wd + 0.3, -RL / 2 + i * pw, th + 0.1, 0, rc());
    for (const px of pierX) { P.cyl(0.65, -0.6 - bedL, px, bedL, -Wd * 0.25, '#7d7a72', 14); P.cyl(0.65, -0.6 - bedL, px, bedL, Wd * 0.25, '#7d7a72', 14); P.box(1.3, -0.6 - bedL, Wd * 0.5, px, bedL, 0, '#7d7a72'); }
    abut('#7d7a72');
  }
  return { P, tall };
}

/* ---------- река: гладь с рябью и течением, берега, камыш и камни, мосты ---------- */
/* ручная карта: река и дороги не обрываются посреди поля — продолжаются за край карты (только вид, правила не трогаем) */
const extEnd = (pts, back, M, len, stopR, seed) => {   // продолжение от конца ломаной: по её направлению, плавно петляя (seed); стоп у построек
  const L = pts.length, e = back ? pts[0] : pts[L - 1], f = back ? pts[Math.min(L - 1, 4)] : pts[Math.max(0, L - 5)], out = [];
  let a = Math.atan2(e.z - f.z, e.x - f.x), x = e.x, z = e.z;
  for (let k = 1; k <= len; k++) {
    if (seed != null) a += 0.05 * Math.sin(k * 0.07 + seed) + 0.022 * Math.sin(k * 0.19 + seed * 1.7);
    x += Math.cos(a); z += Math.sin(a); const p = { x, z };
    if (stopR && M.obs.some(o => o.h === 1 && o.t !== 'mount' && Math.hypot(o.x - p.x, o.z - p.z) < (o.w ? Math.hypot(o.w, o.d) / 2 : o.r || 1) + stopR)) break; out.push(p); }
  return out; };
/* асфальт ручных карт: площадка (prop 'lot' w×d) и шоссе (M.hwy) */
function hwyLine(M) { if (!M.hwy) return null; if (M._hwyL) return M._hwyL;
  const c = new THREE.CatmullRomCurve3(M.hwy.pts.map(p => new THREE.Vector3(p.x, 0, p.z))), L = c.getLength(), P = c.getSpacedPoints(Math.max(20, Math.round(L / 1.2))).map(v => ({ x: v.x, z: v.z }));
  Object.defineProperty(M, '_hwyL', { value: P, enumerable: false }); return P; }
function streetD(M, x, z) { let b = 1e9; for (const rt of M.routes || []) for (let i = 1; i < rt.length; i++) { const a = rt[i - 1], c = rt[i], dx = c.x - a.x, dz = c.z - a.z, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t); if (d < b) b = d; } return b; }
function paveAt(M, x, z, pad) { pad = pad || 0;
  if (M.softRoads && pad > 0 && streetD(M, x, z) < M.softRoads * 0.75 + pad * (0.6 + 0.8 * Math.abs(Math.sin(x * 2.3 + z * 1.7)))) return true;   // трава не растёт на колее
  for (const d of M.props || []) if (d.k === 'square') { const ed = d.r - 1.5 + 2.2 * (0.5 + 0.5 * Math.sin(x * 1.7 + z * 0.9) * Math.sin(z * 1.3 - x * 0.6)); if (Math.hypot(x - d.x, z - d.z) < ed + pad) return true; }
  for (const d of M.props || []) if (d.k === 'lot') { const c = Math.cos(d.a || 0), s = Math.sin(d.a || 0), dx = x - d.x, dz = z - d.z, lx = dx * c + dz * s, lz = -dx * s + dz * c; if (Math.abs(lx) < d.w / 2 + pad && Math.abs(lz) < d.d / 2 + pad) return true; }
  for (const dv of M.drives || []) for (let i = 1; i < dv.pts.length; i++) { const a = dv.pts[i - 1], b = dv.pts[i], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)); if (Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < dv.w / 2 + pad) return true; }
  const HL = hwyLine(M); if (HL) for (let i = 0; i < HL.length; i += 1) { const p = HL[i]; if (Math.abs(p.x - x) < M.hwy.w && Math.abs(p.z - z) < M.hwy.w && Math.hypot(p.x - x, p.z - z) < M.hwy.w / 2 + pad) return true; }
  return false; }
let EARTH_TEX = null;
function earthTex() { if (EARTH_TEX) return EARTH_TEX; const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), R0 = rng(4321);   // утоптанная земля: пятна, колеи, камешки, солома
  g.fillStyle = '#8a7454'; g.fillRect(0, 0, 512, 512);
  const blob = (x, y, r, col) => { for (const ox of [0, -512, 512]) for (const oy of [0, -512, 512]) { const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r); } };
  for (let k = 0; k < 70; k++) blob(R0() * 512, R0() * 512, 20 + R0() * 70, ['rgba(120,98,70,0.45)', 'rgba(70,54,38,0.45)', 'rgba(96,84,62,0.4)', 'rgba(60,48,36,0.35)'][k % 4]);
  for (let k = 0; k < 9000; k++) { const v = R0(); g.fillStyle = v < 0.5 ? 'rgba(40,30,20,0.35)' : 'rgba(150,128,96,0.3)'; g.fillRect(R0() * 512, R0() * 512, 1 + R0() * 2, 1 + R0() * 2); }
  for (let k = 0; k < 260; k++) { const x = R0() * 512, y = R0() * 512, r = 1.5 + R0() * 4; g.fillStyle = ['#8a8274', '#7a7062', '#9a9080', '#6a6256'][k % 4]; g.beginPath(); g.ellipse(x, y, r * 1.3, r, R0() * 3, 0, 6.28); g.fill(); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - r, y + r * 0.6, r * 2, 1.5); }
  g.strokeStyle = 'rgba(190,160,90,0.5)'; g.lineWidth = 1; for (let k = 0; k < 120; k++) { const x = R0() * 512, y = R0() * 512, a = R0() * 6.28, l = 4 + R0() * 8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }   // солома
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; EARTH_TEX = t; return t; }
let COBBLE_TEX = null;
function cobbleTex() { if (COBBLE_TEX) return COBBLE_TEX; const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), R0 = rng(321);
  g.fillStyle = '#3e372e'; g.fillRect(0, 0, 512, 512);
  const CS = ['#8a8070', '#7a7062', '#968a78', '#6e665a', '#a09482', '#837a6c'];
  for (let row = 0; row < 16; row++) { let x = row % 2 ? -16 : 0; const y = row * 32; while (x < 512) { const wd = 26 + R0() * 14, col = CS[(R0() * CS.length) | 0];
      for (const ox of [0, -512, 512]) { const gx = x + ox; g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(gx + 2, y + 3, wd - 4, 26, 8); else g.rect(gx + 2, y + 3, wd - 4, 26); g.fill();
        g.fillStyle = 'rgba(255,245,220,0.12)'; g.fillRect(gx + 5, y + 5, wd - 10, 5); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(gx + 4, y + 23, wd - 8, 4); }
      x += wd; } }
  for (let k = 0; k < 40; k++) { g.fillStyle = 'rgba(90,110,50,0.5)'; const x = R0() * 512, y = (R0() * 16 | 0) * 32 + 30; g.fillRect(x, y, 6 + R0() * 10, 3); }   // травинки в швах
  for (let k = 0; k < 14; k++) { const x = R0() * 512, y = R0() * 512, r = 30 + R0() * 60, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(40,32,24,0.3)'); gr.addColorStop(1, 'rgba(40,32,24,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; COBBLE_TEX = t; return t; }
let ASPH_TEX = null;
function asphTex() { if (ASPH_TEX) return ASPH_TEX; const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), R0 = rng(909);
  g.fillStyle = '#67655f'; g.fillRect(0, 0, 512, 512);
  for (let k = 0; k < 4000; k++) { const v = 80 + R0() * 60 | 0; g.fillStyle = 'rgba(' + v + ',' + (v - 2) + ',' + (v - 6) + ',0.5)'; g.fillRect(R0() * 512, R0() * 512, 2, 2); }
  for (let k = 0; k < 26; k++) { const x = R0() * 512, y = R0() * 512, r = 20 + R0() * 60, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(40,36,30,0.35)'); gr.addColorStop(1, 'rgba(40,36,30,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }   // пятна
  g.strokeStyle = 'rgba(28,26,24,0.8)'; g.lineWidth = 1.2; for (let k = 0; k < 22; k++) { let x = R0() * 512, y = R0() * 512; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 8; j++) { x += (R0() - 0.5) * 40; y += (R0() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }   // трещины
  for (let k = 0; k < 10; k++) { g.fillStyle = 'rgba(90,110,50,0.55)'; const x = R0() * 512, y = R0() * 512; for (let j = 0; j < 30; j++) g.fillRect(x + (R0() - 0.5) * 30, y + (R0() - 0.5) * 30, 2, 3); }   // трава в трещинах
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; ASPH_TEX = t; return t; }
const NIGHT_BEAMS = [], NIGHT_TIME = { value: 0 };
// источники света текущей карты (js/lighting.js запекает их в карту света): фонари, костры, прожекторы; dyn — сколько костров получат живой мерцающий свет
let LCTX = { list: [], dyn: 0, lamp: 0, halo: 1 };
let GLOW_TEX = null;
function glowTex() { if (GLOW_TEX) return GLOW_TEX; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,230,170,1)'); gr.addColorStop(0.25, 'rgba(255,190,100,0.55)'); gr.addColorStop(1, 'rgba(255,160,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); GLOW_TEX = new THREE.CanvasTexture(c); return GLOW_TEX; }
// огни: фонари (яркая лампа + слабый ореол в дымке), лучи прожекторов с вышек; свет на земле и предметах — в карте света (js/lighting.js), без нарисованных пятен
function nightLights(scene, M, H, mob) {
  const k = LCTX.lamp, T = glowTex();
  for (const d of M.props || []) if (d.k === 'lantern') { const a = d.a || 0, x = d.x + 0.4 * Math.cos(a), z = d.z - 0.4 * Math.sin(a), y = H(d.x, d.z) + 1.7;
    LCTX.list.push({ kind: 'lantern', x, z, y });
    const sm = new THREE.SpriteMaterial({ map: T, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: Math.min(1, 0.3 + k) }); sm.color.setRGB(1 + 0.9 * k, 0.85 + 0.6 * k, 0.6 + 0.35 * k);   // лампа: умеренно ярче 1 — лёгкое свечение без «солнца»
    const sp = new THREE.Sprite(sm); sp.position.set(x, y, z); sp.scale.set(0.7, 0.7, 1); scene.add(sp);
    if (k > 0.2 && LCTX.halo > 0) { const hm = new THREE.SpriteMaterial({ map: T, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.09 * k * LCTX.halo, color: 0xffb070 });   // рассеяние в воздухе
      const hs = new THREE.Sprite(hm); hs.position.set(x, y, z); hs.scale.set(4.2, 4.2, 1); scene.add(hs); } }
  for (const d of M.props || []) if (d.k === 'lamp') { const a = d.a || 0; LCTX.list.push({ kind: 'lamp', x: d.x + Math.cos(a) * 1.0, z: d.z - Math.sin(a) * 1.0, y: H(d.x, d.z) + 4.9 }); }
  for (const d of M.props || []) if (d.k === 'hpad') { const r = d.r || 9, y0 = H(d.x, d.z); for (let k = 0; k < 8; k += 2) { const a = k / 8 * 6.28 + 0.39; LCTX.list.push({ kind: 'lantern', c: '#ff3a28', I: 16, r: 7, x: d.x + Math.cos(a) * (r - 0.3), z: d.z + Math.sin(a) * (r - 0.3), y: y0 + 0.6 }); } }   // огни вертолётной площадки
  for (const d of M.props || []) if (d.k === 'pshield') LCTX.list.push({ kind: 'lantern', c: '#ff4aa8', I: 14, r: 6, x: d.x, z: d.z, y: H(d.x, d.z) + 0.9 });   // щит Пикми
  { const T2 = glowTex(), glow = (x, y, z, col, sz, op) => { const sm = new THREE.SpriteMaterial({ map: T2, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: op || 0.9, color: col }); const sp = new THREE.Sprite(sm); sp.position.set(x, y, z); sp.scale.set(sz, sz, 1); scene.add(sp);
      if (LCTX.halo > 0) { const hm = new THREE.SpriteMaterial({ map: T2, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.12 * LCTX.halo, color: col }); const hs = new THREE.Sprite(hm); hs.position.set(x, y, z); hs.scale.set(sz * 5, sz * 5, 1); scene.add(hs); } },
      rot = (o, lx, lz) => { const c = Math.cos(o.a || 0), sn = Math.sin(o.a || 0); return [o.x + lx * c - lz * sn, o.z + lx * sn + lz * c]; };
    // подземный зал (гл.9): много тёплых ламп, как на картинке — фонари-столбики, лампы колонн, бра на стенах, лампочки на углах клеток
    /* новогодние огни: звезда и гирлянда ёлки, фонари с венками, лампы ларьков, лампочки гирлянд */
    for (const o of M.obs || []) if (o.t === 'xtree') { const h = o.hh || 11, y0 = H(o.x, o.z), rad = o.r * 0.95; glow(o.x, y0 + h * 0.93, o.z, 0xffe070, 2.2, 1); LCTX.list.push({ kind: 'lamp', c: '#ffd890', I: 80, r: 14, x: o.x, z: o.z, y: y0 + h * 0.5 });
      if (!mob) for (let i = 0; i < 130; i += 4) { const t = i / 130, y = h * 0.16 + t * h * 0.7, a = t * 6.283 * 5.5, q = Math.max(0.25, rad * (1 - (y - h * 0.12) / (h * 0.9))) * 0.9;
        glow(o.x + Math.cos(a) * q, y0 + y, o.z + Math.sin(a) * q, [0xff4a3a, 0xffd84a, 0x5aff7a, 0x6ab8ff, 0xff6ad8][i % 5], 0.45, 0.9); } }
    for (const d of M.props || []) if (d.k === 'xlamp') { const y = H(d.x, d.z) + 3.8; LCTX.list.push({ kind: 'lamp', c: '#ffd890', I: 70, r: 12, x: d.x, z: d.z, y: y + 0.3 }); for (const s2 of [-1, 1]) { const [x, z] = rot(d, s2 * 0.62, 0); glow(x, y, z, 0xffd890, 0.9); } }
    for (const o of M.obs || []) if (o.t === 'xstall') { const [x, z] = rot(o, 0, o.d / 2 - 0.6), y = H(o.x, o.z) + 2.1; LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 34, r: 8, x, z, y }); glow(x, y, z, 0xffc870, 0.6); }
    if (!mob) for (const d of M.props || []) if (d.k === 'garland') { const w = d.w || 6, h = d.h || 3, sag = d.sag != null ? d.sag : Math.min(0.9, w * 0.08), y0 = H(d.x, d.z) + h, n = Math.max(3, Math.round(w / 0.45));
      for (let k = 0; k < n; k += 2) { const t = (k + 0.5) / n, [x, z] = rot(d, -w / 2 + t * w, 0); glow(x, y0 - sag * 4 * t * (1 - t) - 0.1, z, [0xff4a3a, 0xffd84a, 0x5aff7a, 0x6ab8ff, 0xff6ad8][(k + ((d.x * 3) | 0)) % 5], 0.35, 0.85); } }
    for (const d of M.props || []) if (d.k === 'flamp') { const y = H(d.x, d.z) + 1.25; LCTX.list.push({ kind: 'lantern', c: '#ffc860', I: 34, r: 9, x: d.x, z: d.z, y: y + 0.3 }); glow(d.x, y, d.z, 0xffd080, 0.55); }
    for (const d of M.props || []) if (d.k === 'wlamp') { const [x, z] = rot(d, 0, 0.35), y = H(d.x, d.z) + 3.2; LCTX.list.push({ kind: 'lantern', c: '#ffcf80', I: 60, r: 12, x, z, y }); glow(x, y, z, 0xffd890, 0.8); }
    for (const o of M.obs || []) if (o.t === 'lpillar') { const [x, z] = rot(o, 0, o.d / 2 + 0.3), y = H(o.x, o.z) + 3.3; LCTX.list.push({ kind: 'lamp', c: '#ffd890', I: 90, r: 14, x, z, y: y + 1 }); glow(x, y, z, 0xffe0a0, 0.9); }
    for (const o of M.obs || []) if (o.t === 'bigcage') { const y = H(o.x, o.z) + 3.75; for (const sx of [-1, 1]) { const [x, z] = rot(o, sx * o.w / 2, o.d / 2); glow(x, y, z, 0xffc070, 0.5); } LCTX.list.push({ kind: 'lantern', c: '#ffb860', I: 40, r: 9, x: o.x, z: o.z, y: y + 0.6 }); }
    for (const o of M.obs || []) if (o.t === 'lpillar' && o.charge) for (const [sx, sz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const [x, z] = rot(o, sx * (o.w / 2 + 0.4), sz * (o.d / 2 + 0.4)); glow(x, H(o.x, o.z) + 3.1, z, 0xff3020, 0.5, 0.9); }
    for (const d of M.props || []) if (d.k === 'tgate') { const [x, z] = rot(d, 0, 0.8); LCTX.list.push({ kind: 'lantern', c: '#ff2a1a', I: 30, r: 9, x, z, y: H(d.x, d.z) + 7 }); glow(x, H(d.x, d.z) + 7.4, z, 0xff3020, 0.9); }
    for (const o of M.obs || []) if (o.t === 'galley') for (const s of [-1, 1]) { const [x, z] = rot(o, s * o.w * 0.2, o.d / 2 + 1.2); LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 40, r: 9, x, z, y: H(o.x, o.z) + 2 }); }   // свет окон камбуза
    for (const o of M.obs || []) if (o.t === 'lhouse' && o.beam) { const y = H(o.x, o.z) + (o.base ? 3.4 : 0) + 17.9; LCTX.list.push({ kind: 'lamp', c: '#ffe8b0', I: 120, r: 22, x: o.x, z: o.z, y }); glow(o.x, y, o.z, 0xfff0c0, 3.2, 1);
      const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uL: { value: 52 }, uK: { value: 0.22 } },   /* луч маяка: мягкие края, гаснет к концу */
        vertexShader: 'varying float vT; varying vec3 vN, vV; uniform float uL; void main(){ vT = clamp(-position.y / uL, 0.0, 1.0); vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }',
        fragmentShader: 'varying float vT; varying vec3 vN, vV; uniform float uK; void main(){ float e = pow(clamp(abs(dot(vN, vV)), 0.0, 1.0), 2.4); float f = pow(max(1.0 - vT, 0.0), 1.5) * smoothstep(0.0, 0.05, vT); gl_FragColor = vec4(vec3(1.0, 0.94, 0.78) * e * f * uK, 1.0); }' }), bg = new THREE.Group(); bg.position.set(o.x, y, o.z);
      for (const s of [0, Math.PI]) { const cm = new THREE.Mesh(new THREE.ConeGeometry(4.5, 52, 24, 8, true).translate(0, -26, 0), bm); cm.rotation.z = Math.PI / 2 - 0.06; const pv = new THREE.Group(); pv.rotation.y = s; pv.add(cm); cm.renderOrder = 7; bg.add(pv); } scene.add(bg);
      const t0 = performance.now(); bg.onBeforeRender = () => { bg.rotation.y = (performance.now() - t0) * 0.00035; }; bg.children.forEach(pv => pv.children[0].onBeforeRender = () => { bg.rotation.y = (performance.now() - t0) * 0.00035; }); }
    for (const o of M.obs || []) if (o.t === 'sltower') { const [x, z] = rot(o, 0, 0.7), y = H(o.x, o.z) + 7.4; LCTX.list.push({ kind: 'lamp', c: '#fff4d0', I: 110, r: 16, x, z, y }); glow(x, y, z, 0xfff4d0, 1.4, 1); }
    for (const o of M.obs || []) if (o.t === 'shouse') for (const s of [-1, 1]) { const [x, z] = rot(o, s * o.w * 0.25, o.d / 2 + 1.0); LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 34, r: 8, x, z, y: H(o.x, o.z) + 1.8 }); }
    for (const o of M.obs || []) if (o.t === 'magaz') { const [x, z] = rot(o, 0, o.d / 2 + 0.6); LCTX.list.push({ kind: 'lantern', c: '#ffb860', I: 30, r: 7, x, z, y: H(o.x, o.z) + 2.6 }); glow(x, H(o.x, o.z) + 2.7, z, 0xffc070, 0.5); }
    for (const d of M.props || []) if (d.k === 'flare') { const y = H(d.x, d.z) + 17.4; LCTX.list.push({ kind: 'lamp', c: '#ff9a3a', I: 150, r: 26, x: d.x, z: d.z, y }); glow(d.x, y, d.z, 0xffa040, 3.4, 1); }   // огонь факела
    for (const o of M.obs || []) if (o.t === 'otanker') { const y = (WL - (o.float || 0) + 3.7) + 12; for (const s of [-1, 1]) { const [x, z] = rot(o, -o.w / 2 + 11, s * (o.d / 2 + 1)); LCTX.list.push({ kind: 'lantern', c: '#ffd890', I: 60, r: 12, x, z, y }); }
      for (const lx of [-o.w / 2 + 2, o.w / 2 - 8, o.w / 2 - 1]) { const [x, z] = rot(o, lx, 0); glow(x, (WL - (o.float || 0) + 3.7) + (lx > 0 ? 12 : 10), z, lx > 0 ? 0xff3020 : 0xffffff, 0.5, 1); } }
    for (const d of M.props || []) if (d.k === 'larm') { const [x, z] = rot(d, 0, 0); glow(x, H(d.x, d.z) + 11.2, z, 0xff3020, 0.45, 1); }
    for (const d of M.props || []) if (d.k === 'clamp') for (const s of [-1, 1]) { const [x, z] = rot(d, s * 0.7, 0), y = H(d.x, d.z) + 3.85; LCTX.list.push({ kind: 'lantern', c: '#ffcf80', I: 46, r: 10, x, z, y }); glow(x, y, z, 0xffd890, 0.6); }
    for (const o of M.obs || []) if (o.t === 'mterm') for (const s of [-1, 0, 1]) { const [x, z] = rot(o, s * o.w * 0.3, o.d / 2 + 1.5); LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 40, r: 9, x, z, y: H(o.x, o.z) + 3 }); }
    for (const o of M.obs || []) if (o.t === 'cruiser') { const yb = WL - (o.float || 0); for (const lx of [-o.w / 2 + 4, 0, o.w / 2 - 4]) for (const s of [-1, 1]) { const [x, z] = rot(o, lx, s * (o.d / 2 + 0.6)); glow(x, yb + 3.3, z, 0xffd890, 0.35, 0.9); } const [mx, mz] = rot(o, 3, 0); glow(mx, yb + 22.5, mz, 0xff3020, 0.5, 1); }
    for (const o of M.obs || []) if (o.t === 'ttube') { const f = o.f || 1; for (const s of [-1, 1]) { const [x, z] = rot(o, f * (o.w / 2 + 0.9), s * (o.d / 2 + 1.2)), y = H(o.x, o.z) + 3.9; LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 40, r: 10, x, z, y }); glow(x, y, z, 0xffd080, 0.7); } }
    for (const d of M.props || []) if (d.k === 'chand') { const y = H(d.x, d.z) + 4.8; LCTX.list.push({ kind: 'lantern', c: '#ffcc78', I: 80, r: 16, x: d.x, z: d.z, y }); glow(d.x, y, d.z, 0xffd890, 1.4); }
    for (const d of M.props || []) if (d.k === 'gslime') { const y = H(d.x, d.z) + 0.4; LCTX.list.push({ kind: 'lantern', c: '#7aff4a', I: 16, r: 6, x: d.x, z: d.z, y }); glow(d.x, y, d.z, 0x8aff50, 0.9 * (d.r || 1.4)); }
    for (const o of M.obs || []) if (o.t === 'lobby') { for (const lx of [-6, 0, 6]) { const [x, z] = rot(o, lx, o.d / 2 - 1), y = H(o.x, o.z) + 4.5; LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 60, r: 14, x, z, y }); glow(x, y, z, 0xffc880, 1.0); } }
    for (const o of M.obs || []) if (o.t === 'upass') { const [x, z] = rot(o, 0, o.d / 2 - 1), y = H(o.x, o.z) + 1.0; LCTX.list.push({ kind: 'lantern', c: '#ffd890', I: 30, r: 8, x, z, y }); glow(x, y, z, 0xffd890, 0.8); }
    for (const o of M.obs || []) if (o.t === 'headframe' && !o.dark) { const y = H(o.x, o.z); LCTX.list.push({ kind: 'lamp', c: '#4aff66', I: 160, r: 16, x: o.x, z: o.z, y: y + 2.5 }); glow(o.x, y + 1.0, o.z, 0x60ff80, 4.5, 0.55);
      const pm = new THREE.Mesh(new THREE.PlaneGeometry(o.w * 0.56, o.d * 0.56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#127a28' })); pm.position.set(o.x, y + 0.06, o.z); pm.rotation.y = -(o.a || 0); scene.add(pm);
      const rm = new THREE.SpriteMaterial({ map: T2, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.35, color: 0x50ff70 }); for (let k = 0; k < 3; k++) { const sp = new THREE.Sprite(rm); sp.position.set(o.x, y + 2 + k * 3, o.z); sp.scale.set(6 - k, 6 - k, 1); scene.add(sp); } }   // столб света из ствола
    for (const d of M.props || []) if (d.k === 'adit') { const [x, z] = rot(d, 1.8, 0.5), y = H(d.x, d.z) + 3.4; LCTX.list.push({ kind: 'lantern', c: '#ffc070', I: 45, r: 10, x, z, y }); glow(x, y, z, 0xffd080, 0.6); }
    for (const d of M.props || []) if (d.k === 'gcrack') { const L = d.w || 6, W2 = d.d || 1, y = H(d.x, d.z) + 0.1, cp = [], Rg = rng(((d.x * 13 + d.z * 7) | 0) + 3);   // светящаяся трещина в земле: ломаная лента с ответвлениями
      const seg = (x0, z0, x1, z1, wd) => { const l = Math.hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / l * wd, nz = (x1 - x0) / l * wd; cp.push(x0 - nx, y, z0 - nz, x1 - nx, y, z1 - nz, x1 + nx, y, z1 + nz, x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz, x0 + nx, y, z0 + nz); };
      let px = -L / 2, pz = 0; const pts = []; for (let k = 0; k <= 10; k++) { const nx2 = -L / 2 + L * k / 10, nz2 = (Rg() - 0.5) * W2; pts.push([nx2, nz2]); }
      for (let k = 1; k < pts.length; k++) { const wd = 0.06 + 0.12 * Math.sin(k / 10 * Math.PI); seg(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], wd); if (Rg() < 0.4) seg(pts[k][0], pts[k][1], pts[k][0] + (Rg() - 0.5) * 1.6, pts[k][1] + (Rg() < 0.5 ? -1 : 1) * (0.5 + Rg()), 0.04); }
      const c = Math.cos(d.a || 0), s = Math.sin(d.a || 0); for (let k = 0; k < cp.length; k += 3) { const lx = cp[k], lz = cp[k + 2]; cp[k] = d.x + lx * c - lz * s; cp[k + 2] = d.z + lx * s + lz * c; }
      const g3 = new THREE.BufferGeometry(); g3.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); const cm = new THREE.Mesh(g3, new THREE.MeshBasicMaterial({ color: '#8aff96', side: THREE.DoubleSide })); cm.renderOrder = 2; scene.add(cm);
      LCTX.list.push({ kind: 'lantern', c: '#50ff6a', I: 30, r: 7, x: d.x, z: d.z, y: y + 0.8 }); glow(d.x, y + 0.2, d.z, 0x50ff70, L * 0.5, 0.3); }
    for (const o of M.obs || []) if (o.t === 'gbooth') { LCTX.list.push({ kind: 'lantern', c: '#9ae4ff', I: 40, r: 10, x: o.x, z: o.z, y: H(o.x, o.z) + 3.0 }); glow(o.x, H(o.x, o.z) + 4.0, o.z, 0xd0f0ff, 1.0); } }
  for (const d of M.props || []) if (d.k === 'redlamp') LCTX.list.push({ kind: 'lantern', c: '#ff2a1a', I: 12, r: 8, x: d.x, z: d.z, y: H(d.x, d.z) + 3.0 });   // аварийные лампы
  for (const o of M.obs || []) if (o.t === 'vat') LCTX.list.push({ kind: 'lantern', c: o.pink ? '#ff4a9a' : o.blue ? '#40c8ff' : '#40ff80', I: o.huge ? 70 : o.big ? 16 : 9, r: o.huge ? 13 : o.big ? 9 : 6, x: o.x, z: o.z, y: H(o.x, o.z) + 2.2 });   // свет колб
  for (const d of M.props || []) if (d.k === 'brazier') LCTX.list.push({ kind: 'fire', c: '#ff9040', I: 40, r: 11, x: d.x, z: d.z, y: H(d.x, d.z) + 1.4 });   // жаровня часового
  for (const o of M.obs || []) if (o.t === 'fmast') LCTX.list.push({ kind: 'street', c: '#e4eeff', I: 360, r: 32, x: o.x, z: o.z, y: H(o.x, o.z) + 10.5 });   // прожекторная мачта
    else if (o.t === 'labblock') { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), lx = -o.w / 4, lz = o.d / 2 + 0.8; LCTX.list.push({ kind: 'lamp', c: '#d0e0ff', I: 70, r: 11, x: o.x + lx * c - lz * s, z: o.z + lx * s + lz * c, y: H(o.x, o.z) + 3.0 }); }   // фонарь над дверью корпуса
  for (const { o, y } of NIGHT_BEAMS.splice(0)) { const c = Math.cos(o.a || 0), s2 = Math.sin(o.a || 0), lx = o.t === 'slight' ? 0 : 1.0, lz = o.t === 'slight' ? 0.3 : 1.0, P0 = new THREE.Vector3(o.x + lx * c - lz * s2, y + (o.t === 'slight' ? 1.95 : 7.9), o.z + lx * s2 + lz * c);
    const tg = new THREE.Vector3(o.beam.x, H(o.beam.x, o.beam.z), o.beam.z), dir = tg.clone().sub(P0), L = dir.length(); dir.normalize();
    LCTX.list.push({ kind: 'spot', c: '#fff0d8', I: 3.2, x: tg.x, z: tg.z, y: P0.y, spot: { tx: tg.x, tz: tg.z, fx: P0.x, fz: P0.z } });
    // луч прожектора: объёмный конус — мягкие края (по углу к взгляду), яркий у лампы, плавно гаснет, лёгкая пыль в луче; сила — от темноты и дымки
    const g = new THREE.ConeGeometry(2.4, L, 32, 12, true); g.translate(0, -L / 2, 0);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uL: { value: L }, uK: { value: (0.05 + 0.25 * k) * (0.7 + 0.3 * LCTX.halo) }, uT: NIGHT_TIME },
      vertexShader: 'varying float vT; varying vec3 vN, vV, vP; uniform float uL; void main(){ vT = clamp(-position.y / uL, 0.0, 1.0); vec4 wp = modelMatrix * vec4(position, 1.0); vP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'varying float vT; varying vec3 vN, vV, vP; uniform float uK, uT; void main(){ float e = pow(clamp(abs(dot(normalize(vN + vec3(0.0, 1e-5, 0.0)), normalize(vV))), 0.0, 1.0), 2.2); float f = pow(max(1.0 - vT, 0.0), 1.4) * smoothstep(0.0, 0.06, vT) * (1.0 - smoothstep(0.6, 0.95, vT)); float d = 0.85 + 0.15 * sin(vP.x * 1.3 + vP.z * 0.9 + uT * 0.6) * sin(vP.y * 1.7 - uT * 0.4); gl_FragColor = vec4(max(vec3(1.0, 0.95, 0.82) * e * f * d * uK, vec3(0.0)), 1.0); }' }));
    m.position.copy(P0); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); m.renderOrder = 7; scene.add(m);
    const bm = new THREE.SpriteMaterial({ map: T, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }); bm.color.setRGB(1 + 1.2 * k, 1 + 1.1 * k, 0.95 + 0.9 * k);
    const sp = new THREE.Sprite(bm); sp.position.copy(P0); sp.scale.set(0.9, 0.9, 1); scene.add(sp); }
}
function buildPave(scene, M, H, mob, VC) {
  const tex = asphTex(), out = [];
  for (const d of M.props || []) if (d.k === 'ropeway') {   // канатная дорога: два троса (несущий и тяговый) с провисом между верхами опор, красные вагончики на подвесах
    const P = new Parts(), T = d.pts.map(([x, z, h]) => [x, H(x, z) + h, z]), at = (i, t, s) => { const [ax, ay, az] = T[i], [bx, by, bz] = T[i + 1], L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L;
      return [ax + (bx - ax) * t + nx * s, ay + (by - ay) * t - 0.025 * L * Math.sin(Math.PI * t), az + (bz - az) * t + nz * s, Math.atan2(bz - az, bx - ax)]; };
    P.use('metal'); for (const s of [-1.4, 1.4]) for (const dy of [0, -0.45]) for (let i = 0; i + 1 < T.length; i++) { let pv = null; for (let k = 0; k <= 20; k++) { const c = at(i, k / 20, s); c[1] += dy; c.length = 3; if (pv) P.beam(pv, c, dy ? 0.03 : 0.045, '#262628'); pv = c; } }
    for (const [i, t, sd] of d.cars || []) { if (i + 1 >= T.length) continue; const [x, y, z, an] = at(i, t, 1.4 * sd), yc = y - 3.1, ca = Math.cos(an), sa = Math.sin(an);
      P.beam([x, y, z], [x, yc + 1.2, z], 0.05, '#3a3a3c'); P.add(new THREE.BoxGeometry(0.8, 0.22, 0.3), '#3a3a3c', x, y + 0.05, z, 0, -an, 0);
      P.add(new THREE.BoxGeometry(2.3, 1.9, 1.8), '#b8262a', x, yc, z, 0, -an, 0); P.add(new THREE.BoxGeometry(2.34, 0.6, 1.84), '#24303a', x, yc + 0.25, z, 0, -an, 0);
      P.add(new THREE.BoxGeometry(2.4, 0.16, 1.9), '#6a6e72', x, yc + 1.0, z, 0, -an, 0); P.add(new THREE.BoxGeometry(2.4, 0.1, 1.9), '#eef3f7', x, yc + 1.12, z, 0, -an, 0);
      for (const e of [-1, 1]) P.add(new THREE.BoxGeometry(0.12, 0.12, 0.12), '#ffd890', x + ca * e * 1.18, yc - 0.6, z + sa * e * 1.18); }
    const m = P.mesh(VC); if (m) { m.castShadow = !mob; scene.add(m); } }
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x4c5560, roughness: 0.06, metalness: 0.15, envMapIntensity: 1.6, transparent: true, opacity: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });
  for (const d of M.props || []) if (d.k === 'lot') {   // площадка: сетка по рельефу, асфальт, лужи
    const NX = 24, NZ = 18, c = Math.cos(d.a || 0), s = Math.sin(d.a || 0), pos = [], uv = [], idx = [];
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { const lx = -d.w / 2 + d.w * i / NX, lz = -d.d / 2 + d.d * j / NZ, x = d.x + lx * c - lz * s, z = d.z + lx * s + lz * c; pos.push(x, H(x, z) + 0.05, z); uv.push(lx / 9, lz / 9); }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i; idx.push(a, a + NX + 1, a + 1, a + 1, a + NX + 1, a + NX + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m);
    const R0 = rng(((d.x * 7) | 0) + 31);
    for (let k = 0; k < 9; k++) { const lx = (R0() - 0.5) * d.w * 0.8, lz = (R0() - 0.5) * d.d * 0.8, x = d.x + lx * c - lz * s, z = d.z + lx * s + lz * c, sh = new THREE.Shape(), r = 1.2 + R0() * 2.4;
      for (let i = 0; i <= 28; i++) { const a = i / 28 * 6.28, rr = r * (0.7 + 0.3 * Math.sin(a * 3 + k) + 0.15 * Math.cos(a * 5 + k * 2)); i ? sh.lineTo(Math.cos(a) * rr * 1.6, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr * 1.6, Math.sin(a) * rr); }
      addPuddle(scene, x, H(x, z) + 0.075, z, r * 3.4, r * 2.2, R0() * 3, k); }
  }
  for (const d of M.props || []) if (d.k === 'square' && d.mesh) {   // площадь (старый вариант — отдельной сеткой): брусчатка кольцами вокруг центра (полярная сетка), лужи
    const NR = 18, NA = 72, pos = [], uv = [], idx = [];
    for (let i = 0; i <= NR; i++) for (let j = 0; j <= NA; j++) { const a = j / NA * 6.2832, jj = j % NA, r = d.r * i / NR * (i === NR ? 0.9 + 0.12 * Math.sin(jj * 0.9) * Math.sin(jj * 0.37 + 1) : 1), x = d.x + Math.cos(a) * r, z = d.z + Math.sin(a) * r; pos.push(x, H(x, z) + (i === NR ? -0.06 : 0.05), z); uv.push(x / 5.5, z / 5.5); }
    for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j; idx.push(a, a + 1, a + NA + 1, a + 1, a + NA + 2, a + NA + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: earthTex(), roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m);
    const R1 = rng(55); for (let k = 0; k < 3; k++) { const a = R1() * 6.28, rr = 3 + R1() * (d.r - 4), x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr, pg = new THREE.CircleGeometry(0.3 + R1() * 0.4, 20); pg.scale(1.5, 1, 1); pg.rotateX(-Math.PI / 2);
      addPuddle(scene, x, H(x, z) + 0.075, z, 1.6 + R1() * 1.4, 1.1 + R1(), R1() * 3, k); } }
  for (const dv of M.drives || []) {   // съезд: потрескавшийся асфальт с рваными краями
    const c2 = new THREE.CatmullRomCurve3(dv.pts.map(p => new THREE.Vector3(p.x, 0, p.z))), PT = c2.getSpacedPoints(Math.max(8, Math.round(c2.getLength() / 0.8))), hw = dv.w / 2, R0 = rng(77), pos = [], uv = [], idx = []; let dist = 0;
    for (let i = 0; i < PT.length; i++) { const a = PT[Math.max(0, i - 1)], b = PT[Math.min(PT.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l; if (i) dist += PT[i].distanceTo(PT[i - 1]);
      for (const sd of [-1, 0, 1]) { const e = sd ? hw * (0.88 + R0() * 0.2) : 0, x = PT[i].x + nx * e * sd, z = PT[i].z + nz * e * sd; pos.push(x, H(x, z) + 0.06, z); uv.push((sd + 1) * hw / 9, dist / 9); }
      if (i) { const q = (i - 1) * 3; idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4, q + 1, q + 4, q + 2, q + 2, q + 4, q + 5); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: dv.kind === 'cobble' ? earthTex() : tex, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m); }
  const HL = hwyLine(M);
  if (HL) {   // шоссе: асфальт с разметкой (сплошные по краям, прерывистая по оси), отбойники на столбиках
    const hw = M.hwy.w / 2, c = document.createElement('canvas'); c.width = 256; c.height = 512; const g2 = c.getContext('2d');
    g2.drawImage(tex.image, 0, 0, 256, 512); g2.fillStyle = 'rgba(30,30,32,0.35)'; g2.fillRect(0, 0, 256, 512);
    g2.fillStyle = 'rgba(225,222,210,0.85)'; g2.fillRect(14, 0, 6, 512); g2.fillRect(236, 0, 6, 512); for (let y = 0; y < 512; y += 128) g2.fillRect(125, y, 6, 70);
    const ht = new THREE.CanvasTexture(c); ht.wrapS = ht.wrapT = THREE.RepeatWrapping; ht.colorSpace = THREE.SRGBColorSpace; ht.anisotropy = 4;
    const pos = [], uv = [], idx = []; let dist = 0;
    for (let i = 0; i < HL.length; i++) { const a = HL[Math.max(0, i - 1)], b = HL[Math.min(HL.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      if (i) dist += Math.hypot(HL[i].x - HL[i - 1].x, HL[i].z - HL[i - 1].z);
      for (const sd of [-1, 0, 1]) { const x = HL[i].x + nx * hw * sd, z = HL[i].z + nz * hw * sd; pos.push(x, H(x, z) + 0.07, z); uv.push((sd + 1) / 2, dist / 9); }
      if (i) { const q = (i - 1) * 3; idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4, q + 1, q + 4, q + 2, q + 2, q + 4, q + 5); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: ht, roughness: 0.78, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m);
    const P = new Parts(); P.use('metal'); const Bd = M.bounds, hD = (x, z) => { let b = 1e9; for (const p of HL) { const e = Math.hypot(p.x - x, p.z - z); if (e < b) b = e; } return b; };
    const OFF = []; for (const rt of M.routes || []) for (let i = 1; i < rt.length; i++) for (let k = 0; k < 8; k++) { const x = rt[i - 1].x + (rt[i].x - rt[i - 1].x) * k / 8, z = rt[i - 1].z + (rt[i].z - rt[i - 1].z) * k / 8; if (hD(x, z) > hw + 0.5 && hD(x, z) < hw + 6) OFF.push({ x, z }); }   // съезд: точки пути рядом с шоссе, но не на нём
    for (const sd of [-1, 1]) for (let i = 2; i < HL.length - 2; i += 2) { const p0 = HL[i], p1 = HL[i + 2], a = HL[i - 1], b = HL[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      const x0 = p0.x + nx * (hw + 0.6) * sd, z0 = p0.z + nz * (hw + 0.6) * sd; if (x0 < Bd.x0 - 40 || x0 > Bd.x1 + 40 || z0 < Bd.z0 - 40 || z0 > Bd.z1 + 40) continue;
      if (paveAt({ props: M.props }, x0, z0, 2.5) || OFF.some(q => Math.hypot(q.x - x0, q.z - z0) < 6)) continue;   // разрыв у съезда на площадку
      const y0 = H(x0, z0), x1 = p1.x + nx * (hw + 0.6) * sd, z1 = p1.z + nz * (hw + 0.6) * sd, y1 = H(x1, z1);
      P.box(0.1, 0.75, 0.1, x0, y0, z0, '#4a4c4e'); P.beam([x0, y0 + 0.62, z0], [x1, y1 + 0.62, z1], 0.07, '#9a9c98'); P.beam([x0, y0 + 0.5, z0], [x1, y1 + 0.5, z1], 0.07, '#8a8c88'); }
    const gm = P.mesh(VC); if (gm) scene.add(gm); }
}
const VIEWX = new WeakMap();   // продления (только вид) — по объекту карты, без записи в саму карту
function viewX(M) {
  let X = VIEWX.get(M); if (X) return X; X = { rv: M.river, roads: new Map(), pts: [] };
  if (M.dirt) {
    const RV = M.river;
    if (RV) { const a = RV.src ? [] : extEnd(RV.line, true, M, 70, 0, 3.1).reverse(), b = extEnd(RV.line, false, M, 70, 0, 7.4); X.rv = Object.assign({}, RV, { line: a.concat(RV.line, b) }); X.pts.push(...a, ...b); }
    const R = M.routes || [M.path];
    { const HL = hwyLine(M); if (HL) X.pts.push(...HL); }
    R.forEach((rt, i) => { if (!rt || rt.length < 3) return; const others = R.filter(q => q !== rt), joint = p => others.some(q => q.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 4)), e = {};
      if (M.noRouteExt) { X.roads.set(rt, e); return; }
      if (!joint(rt[0])) { const a = extEnd(rt, true, M, 85, 2.5, 11 + i * 5); if (a.length >= 20) { e.a = a.reverse(); X.pts.push(...a); } }
      if (!joint(rt[rt.length - 1])) { const b = extEnd(rt, false, M, 85, 2.5, 29 + i * 5); if (b.length >= 20) { e.b = b; X.pts.push(...b); } }
      X.roads.set(rt, e); });
  }
  X.cells = new Map(); for (const p of X.pts) { const k = Math.floor(p.x / 6) + ':' + Math.floor(p.z / 6); if (!X.cells.has(k)) X.cells.set(k, []); X.cells.get(k).push(p); }
  X.dist = (x, z) => { let b = 1e9; const cx = Math.floor(x / 6), cz = Math.floor(z / 6); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const L = X.cells.get((cx + i) + ':' + (cz + j)); if (L) for (const p of L) { const d = Math.hypot(p.x - x, p.z - z); if (d < b) b = d; } } return b; };
  VIEWX.set(M, X); return X;
}
function riverView(M) { return M.river && M.dirt ? viewX(M).rv : M.river; }
function buildRiver(scene, M, H, VC, R, mob, tall) {
  // 2026-11-22 (отзыв: «в Мороз-Корвине идут по воде, а не по мосту»): видимая вода кончается там же, где непроходимая в правилах
  // (радиус RV.w/2); раньше гладь была шире на 1.7 м, и бойцы на берегу будто шли по воде/льду. Край — узкий мягкий переход.
  const RV = riverView(M), kind = RV.kind, hw = RV.w / 2 + 0.9, te = (RV.w / 2) / hw, pos = [], uv = [], col = [], idx = [], S = [-1, -0.9, -0.62, -0.3, 0, 0.3, 0.62, 0.9, 1], NS = S.length;
  const RPD = !!RV.rapid && kind === 'water', deep = C(RPD ? '#10232e' : { water: '#1d3c47', toxic: '#4d6a12', ice: '#8fb8d2' }[kind]), shal = C(RPD ? '#26444c' : { water: '#4f7a72', toxic: '#8a9a2a', ice: '#bcd6e6' }[kind]);   // бурная — тёмная
  let dist = 0;
  for (let i = 0; i < RV.line.length; i++) {
    const a = RV.line[Math.max(0, i - 1)], c2 = RV.line[Math.min(RV.line.length - 1, i + 1)], dx = c2.x - a.x, dz = c2.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
    if (i) dist += Math.hypot(RV.line[i].x - RV.line[i - 1].x, RV.line[i].z - RV.line[i - 1].z);
    for (const s of S) { const t = Math.abs(s), cc = deep.clone().lerp(shal, smooth((t - 0.2) / 0.8));
      pos.push(RV.line[i].x + nx * hw * s, WL, RV.line[i].z + nz * hw * s); uv.push(s * hw / 7, dist / 7);
      col.push(cc.r, cc.g, cc.b, t > 0.97 ? 0 : (kind === 'ice' ? 1 : 0.95) * (1 - smooth((t - te + 0.02) / (1 - te)))); }
    if (i) for (let k = 0; k < NS - 1; k++) { const p0 = (i - 1) * NS + k, p1 = i * NS + k; idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1); }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  {   // пена: полоса у кромки + шлейф за мостом (вниз по течению)
    const fo = new Float32Array(pos.length / 3);
    for (let i = 0; i < fo.length; i++) {
      const x = pos[i * 3], z = pos[i * 3 + 2], t = Math.abs(S[i % NS]); let f = t > 0.5 ? 1 - smooth(Math.abs(t - te * 0.9) / 0.13) : 0;
      if (!RPD) for (const d of H.decks || []) { const vx = x - d.bb.x, vz = z - d.bb.z, u = Math.max(-d.half, Math.min(d.half, vx * d.ux + vz * d.uz)), dd = Math.hypot(vx - d.ux * u, vz - d.uz * u); f = Math.max(f, 0.8 * (1 - smooth((dd - d.ww * 0.15) / 1.6))); }
      fo[i] = kind === 'water' ? f : 0;
    }
    wg.setAttribute('foam', new THREE.BufferAttribute(fo, 1));
  }
  wg.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); wg.setIndex(idx); wg.computeVertexNormals();
  const nrm = rippleNormal((M.seed | 0) + 5, kind === 'ice' ? 0.012 : kind === 'toxic' ? 0.03 : 0.045, mob ? 128 : 256);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: kind === 'ice', normalMap: nrm,
    roughness: kind === 'ice' ? 0.3 : kind === 'toxic' ? 0.22 : 0.04, metalness: kind === 'ice' ? 0.02 : 0.12, envMapIntensity: kind === 'ice' ? 0.6 : 1.4 });
  if (kind === 'ice') mat.map = blotchMap((M.seed | 0) + 9, '#cfe0ea', ['rgba(250,252,255,0.9)', 'rgba(240,246,250,0.8)', 'rgba(150,185,205,0.5)'], 'rgba(90,120,140,0.55)');
  if (kind === 'toxic') { mat.map = blotchMap((M.seed | 0) + 9, '#7f9628', ['rgba(200,210,70,0.75)', 'rgba(60,80,10,0.7)', 'rgba(170,150,60,0.6)'], null); mat.emissive = C('#40600a'); mat.emissiveIntensity = 0.55; }
  if (kind === 'ice') { mat.map.repeat.set(0.35, 0.35); mat.normalScale.set(0.4, 0.4); }
  const uT = { value: 0 }, RAP = !!RV.rapid && kind === 'water', uS = { value: RAP ? 2.6 : 1 }, uRk = { value: [] }, uRd = { value: [] };
  if (kind === 'water') {   // буруны: камни в реке (M.props wrock) и быки моста; направление — по течению (рост индекса линии)
    const tan = (x, z) => { let b = 1e9, k = 0; RV.line.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < b) { b = d; k = i; } }); const a = RV.line[Math.max(0, k - 1)], c2 = RV.line[Math.min(RV.line.length - 1, k + 1)], l = Math.hypot(c2.x - a.x, c2.z - a.z) || 1; return [(c2.x - a.x) / l, (c2.z - a.z) / l]; };
    const rk = [];
    if (RAP) { for (const d of M.props || []) if (d.k === 'wrock') rk.push([d.x, d.z, 1.6]);
      for (const d of H.decks || []) for (const s of [-1, 1]) { const u = s * d.span * 0.16; rk.push([d.bb.x + d.ux * u, d.bb.z + d.uz * u, Math.max(1.6, d.ww * 0.9)]); } }
    for (let i = 0; i < 16; i++) { const r = rk[i]; if (r) { const [dx, dz] = tan(r[0], r[1]); uRk.value.push(new THREE.Vector3(r[0], r[1], r[2])); uRd.value.push(new THREE.Vector2(dx, dz)); } else { uRk.value.push(new THREE.Vector3(0, 0, -1)); uRd.value.push(new THREE.Vector2(1, 0)); } }
    mat.onBeforeCompile = sh => { sh.uniforms.uT = uT; sh.uniforms.uS = uS; sh.uniforms.uRk = uRk; sh.uniforms.uRd = uRd;
      sh.vertexShader = 'attribute float foam;\nvarying float vFoam;\nvarying vec2 vWuv;\nvarying vec2 vWp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFoam = foam; vWuv = uv; vWp = (modelMatrix * vec4(position, 1.0)).xz;');
      sh.fragmentShader = 'uniform float uT;\nuniform float uS;\nuniform vec3 uRk[16];\nuniform vec2 uRd[16];\nvarying float vFoam;\nvarying vec2 vWuv;\nvarying vec2 vWp;\nfloat wH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat wN(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(wH(i), wH(i + vec2(1, 0)), u.x), mix(wH(i + vec2(0, 1)), wH(i + vec2(1, 1)), u.x), u.y); }\n'
        + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  float fn = wN(vWuv * vec2(26.0, 10.0) + vec2(0.0, -uT * 0.5 * uS)) * 0.55 + wN(vWuv * vec2(70.0, 28.0) + vec2(uT * 0.08, -uT * 1.1 * uS)) * 0.45;\n'
        + '  float rf = 0.0; for (int i = 0; i < 16; i++) { vec3 r = uRk[i]; if (r.z < 0.0) continue; vec2 q = vWp - r.xy, dr = uRd[i]; float t = dot(q, dr), lat = abs(dot(q, vec2(-dr.y, dr.x)));\n'
        + '    rf = max(rf, 1.0 - smoothstep(r.z * 0.9, r.z + 1.3, length(q)));\n'
        + '    if (t > 0.0 && t < 9.0) rf = max(rf, (1.0 - smoothstep(r.z * 0.5 + t * 0.1, r.z + 0.4 + t * 0.22, lat)) * (1.0 - t / 9.0) * 0.85);\n'
        + '    if (t < 0.0 && t > -2.5) rf = max(rf, (1.0 - smoothstep(r.z, r.z + 1.0, lat)) * (1.0 + t / 2.5) * 0.7); }\n'
        + '  float st = wN(vWuv * vec2(16.0, 1.6) + vec2(0.0, -uT * 0.9 * uS)) * 0.6 + wN(vWuv * vec2(38.0, 3.0) + vec2(0.0, -uT * 1.6 * uS)) * 0.4;\n'
        + '  diffuseColor.rgb += vec3(0.07, 0.09, 0.09) * smoothstep(0.55, 0.85, st) * (uS > 1.5 ? 1.8 : 1.0);\n'
        + '  float wv = uS > 1.5 ? smoothstep(0.7, 0.9, wN(vWuv * vec2(9.0, 2.2) + vec2(uT * 0.05, -uT * 0.8 * uS)) * 0.6 + st * 0.4) * 0.35 : 0.0;\n'
        + '  float vf = max(vFoam, max(rf, wv));\n'
        + '  float fm = vf * smoothstep(0.42, 0.82, fn + vf * 0.2);\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.82), fm * 0.75);\n  diffuseColor.a = max(diffuseColor.a, fm * 0.8 * step(0.02, diffuseColor.a));');
    };
    mat.customProgramCacheKey = () => 'rz-water-foam';
  }
  const water = new THREE.Mesh(wg, mat); water.receiveShadow = true; water.renderOrder = 1; scene.add(water);
  const flow = kind === 'ice' ? 0 : kind === 'toxic' ? 0.025 : RAP ? 0.22 : 0.09;
  // берега: камыш, камни, коряги / сугробы / мёртвые стебли и бочки — по обе стороны, кроме дорог и мостов
  const P = new Parts(true), reedC = kind === 'water' ? ['#5f7a34', '#7a8a3a', '#8c8a4a', '#4f6a2e'] : kind === 'toxic' ? ['#6a6450', '#5a5444', '#7a7058'] : ['#8a7a5a', '#9a8a6a'];
  const busy = (x, z) => M.obs.some(o => o.h >= 0 && RZMAP.dist(o, x, z) < 1.2) || H.deckAt(x, z) || (M.routes || [M.path]).some(rt => rt.some((p, i) => i % 2 === 0 && Math.hypot(p.x - x, p.z - z) < 4));
  for (let i = 1; i < RV.line.length - 1; i++) for (const s of [-1, 1]) {
    if (R() > (mob ? 0.35 : 0.6)) continue;
    const a = RV.line[i - 1], c2 = RV.line[i + 1], dx = c2.x - a.x, dz = c2.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * s, nz = dx / l * s;
    const off = RV.w / 2 - 0.4 + R() * 2.4, x = RV.line[i].x + nx * off + (R() - 0.5), z = RV.line[i].z + nz * off + (R() - 0.5);
    if (x < M.bounds.x0 - 2 || x > M.bounds.x1 + 2 || z < M.bounds.z0 - 2 || z > M.bounds.z1 + 2 || busy(x, z)) continue;
    const y = H.ground(x, z), r = R();
    if (kind === 'ice' && r < 0.45) { P.add(new THREE.SphereGeometry(0.6 + R() * 0.9, 9, 6), '#eef3f7', x, y - 0.25, z, R() * 6); continue; }
    if (r < 0.62) {   // пучок стеблей
      const nB = 6 + ((R() * 8) | 0);
      for (let k = 0; k < nB; k++) { const hgt = 0.8 + R() * 1.1; P.add(new THREE.ConeGeometry(0.035 + R() * 0.02, hgt, 4), reedC[(R() * reedC.length) | 0], x + (R() - 0.5) * 0.8, y + hgt / 2 - 0.05, z + (R() - 0.5) * 0.8, R() * 6, (R() - 0.5) * 0.35, (R() - 0.5) * 0.35);
        if (kind === 'water' && R() < 0.3) P.add(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 6), '#5a3a22', x + (R() - 0.5) * 0.8, y + hgt - 0.1, z + (R() - 0.5) * 0.8); }
    } else if (r < 0.9 || kind !== 'toxic') {   // камни у воды
      P.rock(R, 0.35 + R() * 0.7, 0.25 + R() * 0.4, 0.35 + R() * 0.6, x, y + 0.05, z, kind === 'ice' ? '#9aa6ae' : '#77736a', false, 1);
    } else { P.cyl(0.32, 0.95, x, y - 0.3, z, R() < 0.5 ? '#6a4a2e' : '#3e5a3a', 10); }   // бочка в кислоте
  }
  if (kind === 'water') for (let i = 0; i < (mob ? 4 : 9); i++) { const k = 2 + ((R() * (RV.line.length - 4)) | 0), p = RV.line[k], q = RV.line[k + 1];   // коряги в воде
    if (busy(p.x, p.z)) continue; P.add(new THREE.CylinderGeometry(0.12, 0.18, 2.6 + R() * 2, 7), '#4a3a2a', p.x + (R() - 0.5) * RV.w * 0.6, WL + 0.02, p.z, Math.atan2(q.x - p.x, q.z - p.z) + R(), 0, Math.PI / 2 - 0.15); }
  const bm = P.mesh(VC); if (bm) { bm.castShadow = false; scene.add(bm); }
  // мосты
  const style = M.bridgeStyle || { 4: 'wood', 7: 'wood', 2: 'steel', 9: 'steel' }[M.region] || 'concrete';
  for (const d of H.decks) {
    const L = 2 * d.half + 1.2, Wd = 2 * d.ww, { P: BP, tall: isTall } = buildBridge(style, L, Wd, d.span, Math.min(d.e1, d.e2), R, M.region === 7);
    const m = BP.mesh(VC), g = new THREE.Group(); g.add(m);
    m.rotation.z = Math.atan2(d.e1 - d.e2, 2 * d.half);   // уклон, если берега разной высоты
    g.position.set(d.bb.x, (d.e1 + d.e2) / 2, d.bb.z); g.rotation.y = -Math.atan2(d.uz, d.ux); scene.add(g); g.updateMatrixWorld(true);
    void isTall; void tall;   // мосты (в т. ч. стальные фермы) никогда не делаются полупрозрачными
  }
  return dt => { uT.value += dt; if (flow) { nrm.offset.y -= dt * flow; if (mat.map) mat.map.offset.y -= dt * flow * 0.6; } };
}

/* ---------- овраги, каньоны, разломы, каналы, траншеи ---------- */
const RAV_LOOK = {
  gully: { wall: ['#4a3b2b', '#5a4632'] }, ditch: { wall: ['#6d6a62', '#5c5953'], liquid: 'mud' },
  canyon: { wall: ['#b8703f', '#8e4f2e', '#c98a55'] }, gorge: { wall: ['#6b6a64', '#56554f'] },
  crevasse: { wall: ['#a9cde2', '#7fb0cc'], liquid: 'deepice' }, canal: { wall: ['#8a8a84', '#7a7a74'], liquid: 'toxic' },
  trench: { wall: ['#5a4a34', '#4a3c2a'] }, sinkhole: { wall: ['#55524c', '#3e3a34', '#6a655c'], liquid: 'mud' }, lava: { wall: ['#2a211d', '#3a2a22'], liquid: 'lava' },
};
function ravWall(kind, y, n) {   // стенка: полосы пластов по высоте
  const W = (RAV_LOOK[kind] || RAV_LOOK.gully).wall, t = 0.5 + 0.5 * Math.sin(y * 3.1 + n * 0.07);
  return C(W[0]).lerp(C(W[1]), t).lerp(C(W[2] || W[0]), Math.max(0, Math.sin(y * 7.3)) * 0.4);
}
function buildRavines(scene, M, H, VC, R, mob) {
  const ups = [], P = new Parts(true);
  const busy = (x, z) => M.obs.some(o => o.h >= 0 && RZMAP.dist(o, x, z) < 1) || (M.routes || [M.path]).some(rt => rt.some((p, i) => i % 3 === 0 && Math.hypot(p.x - x, p.z - z) < 3.6));
  for (const rv of M.ravines || []) {
    const L = RAV_LOOK[rv.kind] || RAV_LOOK.gully, hw = rv.w / 2, line = rv.line;
    // жидкость/лёд на дне — лента, повторяющая дно
    if (L.liquid) {
      const pos = [], uv = [], idx = [], cw = hw * (L.liquid === 'lava' ? 0.85 : 0.55); let dist = 0;
      for (let i = 0; i < line.length; i++) {
        const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
        if (i) dist += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
        const end = smooth(Math.min(i, line.length - 1 - i) / 3), w2 = cw * (0.3 + 0.7 * end);
        for (const s of [-1, 1]) { const x = line[i].x + nx * w2 * s, z = line[i].z + nz * w2 * s; pos.push(x, H.ground(line[i].x, line[i].z) + 0.12, z); uv.push(s * w2 / 5, dist / 5); }
        if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      let mat;
      if (L.liquid === 'lava') {
        const map = blotchMap((M.seed | 0) + 41, '#ff6a1a', ['rgba(40,18,10,0.95)', 'rgba(70,25,10,0.85)', 'rgba(255,200,80,0.8)'], 'rgba(255,230,140,0.7)');
        mat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: C('#ffffff'), emissiveIntensity: 2, roughness: 0.6, fog: false });   // свечение пробивает дым
        ups.push((dt, t) => { map.offset.y -= dt * 0.03; mat.emissiveIntensity = 1.8 + 0.4 * Math.sin(t * 1.7 + rv.w); });
      } else if (L.liquid === 'toxic') {
        const map = blotchMap((M.seed | 0) + 43, '#7f9628', ['rgba(200,210,70,0.75)', 'rgba(60,80,10,0.7)'], null);
        mat = new THREE.MeshStandardMaterial({ map, emissive: C('#3a5a08'), emissiveIntensity: 0.6, roughness: 0.2, metalness: 0.1 });
        ups.push(dt => { map.offset.y -= dt * 0.04; });
      } else if (L.liquid === 'deepice') mat = new THREE.MeshStandardMaterial({ color: C('#2a5a7a'), roughness: 0.15, metalness: 0.1, envMapIntensity: 1.2 });
      else mat = new THREE.MeshStandardMaterial({ color: C('#3a3428'), roughness: 0.25, metalness: 0.1 });
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
    }
    if (rv.mist && typeof document !== 'undefined') {   // туман на дне пропасти: три слоя полупрозрачной ленты, медленно ползут
      const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g2 = cv.getContext('2d'), Rm = rng(77);
      for (let k = 0; k < 26; k++) { const x = Rm() * 256, y = Rm() * 256, r = 14 + Rm() * 34; for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { const gr = g2.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r); } }
      { // скальные стены пропасти (вместо «пилы» сетки рельефа): по обе стороны — штора из граней, серые пласты, снег по кромке и на уступах; тёмное дно
        const NR = 9, pos = [], col = [], idx = [], hsh = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
        for (const s of [-1, 1]) { const b0 = pos.length / 3;
          for (let i = 0; i < line.length; i++) { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * s, nz = dx / l * s;
            const yb = H.ground(line[i].x, line[i].z), yt = H.ground(line[i].x + nx * (hw + (rv.rim || 2.9) + 0.4), line[i].z + nz * (hw + (rv.rim || 2.9) + 0.4)) + 0.2;
            for (let r = 0; r <= NR; r++) { const t = r / NR, mid = r > 0 && r < NR, o = hw + (rv.rim || 2.9) - 0.1 - 7.0 * t - (mid ? hsh(i, r + s * 17) * 0.7 : 0) - 0.35 * Math.abs(Math.sin(i * 0.37 + s)), y = yt + (yb - yt) * t + (mid ? (hsh(r, i + s) - 0.5) * 0.6 : 0);
              pos.push(line[i].x + nx * o, y, line[i].z + nz * o);
              const k = 0.05 + 0.018 * Math.sin(y * 2.3 + i * 0.05) + hsh(i, r * 7) * 0.02 - t * 0.025;
              if (rv.glow) { const gk = t * t * t * 0.3; if (r === 0) col.push(0.16, 0.15, 0.13); else col.push(k * 0.8, k + gk, k * 0.8 + gk * 0.25); }
              else if (r === 0 || (r === 1 && hsh(i * 3, r) > 0.5)) col.push(0.45, 0.48, 0.52); else col.push(k, k * 1.02, k * 1.08); }
            if (i) for (let r = 0; r < NR; r++) { const A = b0 + (i - 1) * (NR + 1) + r, Bv = b0 + i * (NR + 1) + r; idx.push(A, Bv, A + 1, Bv, Bv + 1, A + 1); } } }
        let gw = new THREE.BufferGeometry(); gw.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gw.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); gw.setIndex(idx); gw = gw.toNonIndexed(); gw.computeVertexNormals();
        const wm = new THREE.Mesh(gw, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true, side: THREE.DoubleSide })); wm.receiveShadow = true; wm.castShadow = !mob; scene.add(wm);
        const fp = [], fi = []; for (let i = 0; i < line.length; i++) { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, y = H.ground(line[i].x, line[i].z) + 0.06;
          for (const s of [-1, 1]) fp.push(line[i].x + nx * (hw - 1.2) * s, y, line[i].z + nz * (hw - 1.2) * s); if (i) { const k = i * 2; fi.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
        const gf = new THREE.BufferGeometry(); gf.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); gf.setIndex(fi); gf.computeVertexNormals();
        scene.add(new THREE.Mesh(gf, rv.glow ? new THREE.MeshBasicMaterial({ color: '#36e85a', side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ color: '#3a3e44', roughness: 1, side: THREE.DoubleSide })));
        if (rv.glow) { const cp = [], gm = new THREE.MeshBasicMaterial({ color: '#7dff8a', side: THREE.DoubleSide, transparent: true, opacity: 0.9 });   // светящиеся трещины на стенах пропасти
          for (let i = 2; i < line.length - 2; i += 2) for (const s of [-1, 1]) { if (hsh(i, s * 5) > 0.55) continue; const a = line[i - 1], b = line[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l * s, nz = (b.x - a.x) / l * s, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
            const yb = H.ground(line[i].x, line[i].z), yt = H.ground(line[i].x + nx * (hw + (rv.rim || 2.9) + 0.4), line[i].z + nz * (hw + (rv.rim || 2.9) + 0.4)) + 0.2; let px = 0, py = 1;
            for (let r = 1; r <= 8; r++) { const t = r / 9, t0 = (r - 1) / 9, o = hw + (rv.rim || 2.9) - 7.0 * t + 0.25, o0 = hw + (rv.rim || 2.9) - 7.0 * t0 + 0.25, j = (hsh(i, r) - 0.5) * 0.9, wd = 0.07 + 0.1 * t;
              const P0 = [line[i].x + nx * o0 + tx * px, yt + (yb - yt) * t0, line[i].z + nz * o0 + tz * px], P1 = [line[i].x + nx * o + tx * (px + j), yt + (yb - yt) * t, line[i].z + nz * o + tz * (px + j)]; px += j;
              cp.push(P0[0] - tx * wd, P0[1], P0[2] - tz * wd, P0[0] + tx * wd, P0[1], P0[2] + tz * wd, P1[0] + tx * wd, P1[1], P1[2] + tz * wd, P0[0] - tx * wd, P0[1], P0[2] - tz * wd, P1[0] + tx * wd, P1[1], P1[2] + tz * wd, P1[0] - tx * wd, P1[1], P1[2] - tz * wd); } }
          const gc = new THREE.BufferGeometry(); gc.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); scene.add(new THREE.Mesh(gc, gm));
          for (let i = 0; i < line.length; i += 5) LCTX.list.push({ kind: 'lantern', c: '#50ff6a', I: 14, r: 6, x: line[i].x, z: line[i].z, y: H.ground(line[i].x, line[i].z) + 4 }); } }
      for (const [lift, op, sp] of [[0.9, 0.5, 0.02], [2.4, 0.3, -0.014]]) {
        const pos = [], uv = [], idx = [], cw = hw * 1.0; let dist = 0;
        for (let i = 0; i < line.length; i++) { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
          if (i) dist += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z); const y = H.ground(line[i].x, line[i].z) + lift;
          for (const s of [-1, 1]) { pos.push(line[i].x + nx * cw * s, y, line[i].z + nz * cw * s); uv.push(s * cw / 16 + lift, dist / 16); } if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
        const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gg.setIndex(idx);
        const tx = new THREE.CanvasTexture(cv); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; const mm = new THREE.MeshBasicMaterial({ map: tx, color: rv.glow ? '#3cc455' : '#d4dadf', transparent: true, opacity: rv.glow ? op * 0.42 : op, depthWrite: false, side: THREE.DoubleSide });
        const me = new THREE.Mesh(gg, mm); me.renderOrder = 3; scene.add(me); ups.push(dt => { tx.offset.y += dt * sp; tx.offset.x += dt * sp * 0.5; }); } }
    // кромки: по обе стороны, через 1.4 м
    for (let i = 1; i < line.length - 1; i++) for (const s of [-1, 1]) {
      const a = line[i - 1], b = line[i + 1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * s, nz = dx / l * s, ang = Math.atan2(dz, dx);
      const off = (rv.mist ? hw + (rv.rim || 0.9) + 0.6 : hw + 0.5) + R() * 0.8, x = line[i].x + nx * off, z = line[i].z + nz * off;
      if (busy(x, z)) continue;
      const y = H.ground(x, z), r = R();
      switch (rv.kind) {
        case 'canyon': case 'gorge': case 'lava':
          if (r < (rv.mist ? 0.16 : 0.45)) P.rock(R, 0.6 + R() * 1.4, 0.5 + R() * 1.1, 0.6 + R() * 1.2, x + nx * 0.6, y, z + nz * 0.6, rv.kind === 'canyon' ? '#a8683c' : rv.kind === 'lava' ? '#2e2420' : '#6e6c66', false, 2);
          if (rv.kind === 'lava' && r > 0.8) P.rock(R, 0.3, 0.25, 0.3, line[i].x, H.ground(line[i].x, line[i].z) + 0.1, line[i].z, '#ff8a3a', false, 1);   // раскалённые глыбы
          break;
        case 'crevasse':
          if (r < 0.4) P.add(new THREE.SphereGeometry(0.6 + R() * 0.8, 9, 6).scale(1.4, 0.45, 1), '#eef3f7', x, y - 0.1, z, R() * 6);
          else if (r < 0.65) P.add(new THREE.ConeGeometry(0.25 + R() * 0.2, 1 + R() * 1.4, 5), '#bfe0f0', x, y + 0.4, z, R() * 6, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5);
          break;
        case 'canal': case 'ditch':   // бетонный парапет вдоль кромки
          if (i % 2 === 0) P.add(new THREE.BoxGeometry(2.3, 0.55, 0.35), '#97958d', line[i].x + nx * (hw + 0.35), y + 0.2, line[i].z + nz * (hw + 0.35), -ang);
          break;
        case 'trench': {   // окоп: стенки обшиты досками со стойками, по брустверу — мешки с песком вперевязку, кое-где ящики
          const px = line[i].x + nx * (hw - 0.06), pz = line[i].z + nz * (hw - 0.06), yr = H.ground(line[i].x + nx * (hw + 0.4), line[i].z + nz * (hw + 0.4)), dep = (rv.depth || 1.7) + 0.2;
          P.use('wood'); P.add(new THREE.BoxGeometry(1.32, dep, 0.07), ['#6a5238', '#5e4832', '#73593c'][i % 3], px, yr - dep / 2 + 0.12, pz, -ang);
          if (i % 2 === 0) P.add(new THREE.BoxGeometry(0.14, dep + 0.25, 0.14), '#4a3826', px + nx * 0.06, yr - dep / 2 + 0.2, pz + nz * 0.06, -ang);
          if (R() < 0.94) { P.use('canvas'); const bx = line[i].x + nx * (hw + 0.5), bz = line[i].z + nz * (hw + 0.5), by = H.ground(bx, bz), ca = Math.cos(ang), sa = Math.sin(ang);   // бруствер: два ряда мешков вперевязку
            for (let row = 0; row < 2; row++) for (let k = 0; k < 2; k++) { const o = (k - 0.5) * 0.74 + (row ? 0.37 : 0), sq = 0.92 + ((i * 7 + k * 3 + row) % 5) * 0.03;
              P.add(pillow().clone().scale(0.72 * sq, 0.3, 0.46), ['#8a7c5e', '#7e7054', '#958564', '#837556'][(i + k + row) % 4], bx + ca * o + nx * row * -0.08, by + 0.12 + row * 0.27, bz + sa * o + nz * row * -0.08, -ang + ((i + k) % 3 - 1) * 0.06); } }
          if (i % 9 === 4 && s > 0) { P.use('wood'); P.box(0.9, 0.55, 0.55, line[i].x + nx * 0.2, H.ground(line[i].x, line[i].z) - (rv.depth || 1.7) + 0.2, line[i].z + nz * 0.2, '#4e5a3a', -ang); }
          P.use(null); break; }
        case 'sinkhole': {   // обрушенная улица: плиты асфальта с разметкой сползают в провал, арматура, лопнувшая труба, конусы
          const ix = line[i].x + nx * (hw - 0.4), iz = line[i].z + nz * (hw - 0.4), iy = H.ground(ix, iz);
          if (r < 0.5) { P.add(new THREE.BoxGeometry(1.8 + R() * 1.2, 0.22, 1.4 + R() * 0.8), R() < 0.5 ? '#3a3c3f' : '#45474a', ix, iy - 0.3, iz, -ang + (R() - 0.5) * 0.5, s * (0.5 + R() * 0.4), (R() - 0.5) * 0.3);
            if (R() < 0.5) P.add(new THREE.BoxGeometry(0.9, 0.24, 0.12), '#d8c060', ix, iy - 0.18, iz, -ang, s * 0.6, 0); }
          else if (r < 0.75) for (let k = 0; k < 4; k++) P.add(new THREE.CylinderGeometry(0.025, 0.025, 1 + R() * 0.8, 4), '#5a3a26', ix + (R() - 0.5) * 0.8, iy, iz + (R() - 0.5) * 0.8, R() * 6, (R() - 0.5) * 1.1, (R() - 0.5) * 1.1);
          else if (r < 0.85) P.add(new THREE.CylinderGeometry(0.22, 0.22, rv.w * 0.7, 10), '#6a6e72', line[i].x, H.ground(line[i].x, line[i].z) + 1.1, line[i].z, -ang + Math.PI / 2, 0, Math.PI / 2 + 0.25);   // труба через провал
          else if (r < 0.95) { P.cone(0.18, 0.55, x, y, z, '#e8701e', 8); P.box(0.36, 0.04, 0.36, x, y, z, '#2a2a2a'); }
          break;
        }
        case 'atditch':   // противотанковый ров: отвал земли и комья вдоль бровки, редкие камни
          if (r < 0.75) P.rock(R, 0.9 + R() * 0.8, 0.35 + R() * 0.3, 0.7 + R() * 0.5, x + nx * 0.4, y - 0.1, z + nz * 0.4, R() < 0.5 ? '#6a5640' : '#5e4c38', false, 1);
          else if (r < 0.85) P.rock(R, 0.4, 0.3, 0.4, x, y, z, '#7a766c', false, 1);
          break;
        default:   // лесной овраг: папоротник, камни, коряги
          if (r < 0.4) for (let k = 0; k < 6; k++) P.add(new THREE.ConeGeometry(0.06, 0.7 + R() * 0.6, 4), R() < 0.5 ? '#4f6a2e' : '#5f7a34', x + (R() - 0.5) * 0.9, y + 0.35, z + (R() - 0.5) * 0.9, R() * 6, (R() - 0.5) * 0.7, (R() - 0.5) * 0.7);
          else if (r < 0.6) P.rock(R, 0.4 + R() * 0.5, 0.3 + R() * 0.3, 0.4 + R() * 0.5, x, y, z, '#77736a', false, 1);
          else if (r < 0.68) P.add(new THREE.CylinderGeometry(0.15, 0.2, rv.w + 1.5, 7), '#4a3a2a', line[i].x, y - 0.3, line[i].z, -ang + Math.PI / 2, 0, Math.PI / 2);   // бревно через овраг
      }
    }
  }
  const m = P.mesh(VC); if (m) { m.castShadow = !mob; scene.add(m); }
  return ups;
}

/* ---------- тоннели: свод над дорогой, скала сверху, порталы по региону, лампы внутри ---------- */
function buildTunnels(scene, M, H, VC, tall, look, R) {
  for (const t of M.tunnels || []) {
    const P = new Parts(true), r = t.inner + 0.25, L = t.len, k = t.kind, snow = look.weather === 'snow';
    const rockC = snow ? '#c9d3da' : C(look.ground[1]).lerp(C('#6d6a62'), 0.55).getStyle();
    // свод (полутруба, ось вдоль тоннеля = локальная x)
    P.add(new THREE.CylinderGeometry(r, r, L, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), k === 'mine' ? '#4a3a2c' : k === 'rock' ? rockC : '#77746c', 0, 0, 0);
    P.add(new THREE.CylinderGeometry(r + 0.6, r + 0.6, L, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), rockC, 0, 0, 0);
    P.rock(R, L * 0.55, 2.6, r + 2.2, 0, r + 1.0, 0, rockC, false, 3);   // скала над сводом связывает боковые массивы
    if (snow) P.add(new THREE.SphereGeometry(1, 10, 6).scale(L * 0.5, 0.8, r + 1.5), '#eef3f7', 0, r + 1.6, 0, 0);
    for (let x = -L / 2 + 2; x < L / 2 - 1; x += 4) P.box(0.5, 0.12, 0.25, x, r - 0.35, 0, '#ffe8b0');   // лампы
    if (k === 'mine') for (let x = -L / 2 + 1; x <= L / 2 - 1; x += 2.5) { for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.14, 0.16, r * 0.9, 6), '#5a4430', x, r * 0.45, s * (r - 0.35)); P.box(0.28, 0.28, 2 * r - 0.4, x, r * 0.88, 0, '#5a4430'); }   // крепь
    // порталы на обоих концах
    for (const e of [-1, 1]) {
      const x = e * L / 2;
      if (k === 'rock') { for (const s of [-1, 1]) P.rock(R, 1.4, 2.2, 1.2, x, 0, s * (r + 0.6), rockC, false, 2); continue; }
      const cc = k === 'mine' ? '#5a4430' : '#8f8c84';
      for (const s of [-1, 1]) P.box(0.9, r + 1.4, 1.6, x, 0, s * (r + 0.7), cc);   // устои
      P.box(0.9, 1.3, 2 * r + 3, x, r + 0.1, 0, cc);                                   // перемычка
      P.box(1.4, 1.3, 2 * r + 4, x - e * 0.4, r + 1.1, 0, k === 'mine' ? '#4a3a2c' : '#7d7a72');   // оголовок (врезан в скалу)
      if (k === 'under' || k === 'tech') for (let q = 0; q < 6; q++) P.box(0.05, 0.42, 0.5, x + e * 0.46, r + 0.5, -r + 0.6 + q * (2 * r - 1.2) / 5, q % 2 ? '#1e1e1e' : '#e0b020');   // полосы
      if (k === 'snow') { P.add(new THREE.SphereGeometry(1, 9, 6).scale(1, 0.4, r + 2.5), '#eef3f7', x, r + 2.3, 0, 0); for (let q = 0; q < 7; q++) P.add(new THREE.ConeGeometry(0.1, 0.5 + R() * 0.6, 5).rotateX(Math.PI), '#d8ecf6', x + e * 0.5, r - 0.2, -r + q * (2 * r) / 6, 0); }
      if (k === 'mine') P.box(0.3, 0.4, 0.3, x + e * 0.6, r - 0.4, r - 0.3, '#ffc860');   // фонарь
    }
    const m = P.mesh(VC); if (!m) continue;
    const y = H.ground(t.x, t.z);
    m.position.set(t.x, y, t.z); m.rotation.y = -Math.atan2(t.uz, t.ux); m.updateMatrixWorld(true); scene.add(m);
    tall.push({ m, box: new THREE.Box3().setFromObject(m) });
  }
}

/* ---------- дорожная сеть ----------
   Маршрут сгущается до шага 0.4 м; лента рвётся там, где её быть не должно, и граница находится точно (делением отрезка):
   — на настиле моста (дорога упирается ровно в край настила);
   — на вертолётной площадке (упирается в её край);
   — на уже нарисованной дороге: боковая дорога примыкает к основной и уходит под её мягкую кромку (Т-образный стык).
   Свободные концы плавно растворяются; основная дорога продолжается за ворота базы. */
function buildRoads(scene, M, H, look, tex, decorate) {
  const routes = (M.routes || [M.path]).slice().sort((a, b) => (b === M.path) - (a === M.path)), done = [], STEP = 0.4;
  const pad = (M.deco || []).find(d => d.k === 'pad');
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: M.sb || M.dirt ? C(M.dirt && look.road ? look.road : '#b0916a').lerp(C('#ffffff'), M.dirt && look.road ? 0.42 : 0.3) : C(look.road).lerp(C('#ffffff'), 0.5), vertexColors: true, transparent: true, roughness: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  if (M.softRoads) mat.visible = false;   // грунтовки нарисованы рельефом
  if (decorate) decorate('road', mat, look);
  const segD = (p, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)); return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t); };
  routes.forEach((rt, ri) => {
    const main = rt === M.path, hw = M.sb ? 2.6 : main ? 2.1 : 1.6;   // «Битва сильнейших»: три одинаково широкие дороги
    // сгущение; основная дорога продлевается на 10 м за ворота
    const src = rt.slice();
    if (main && !M.dirt && src.length > 2) { const a0 = src[0], b0 = src[2], l0 = Math.hypot(b0.x - a0.x, b0.z - a0.z) || 1; for (let k = 1; k <= 4; k++) src.unshift({ x: a0.x - (b0.x - a0.x) / l0 * k, z: a0.z - (b0.z - a0.z) / l0 * k }); }   // к вертолётной площадке
    if (M.dirt && src.length > 2) {   // ручная карта: дорога уходит за край, если впереди нет построек и конец — не развилка
      const e = viewX(M).roads.get(rt) || {}; if (e.a) src.unshift(...e.a); if (e.b) src.push(...e.b);
    } else if (main && src.length > 2) { const a = src[src.length - 3], b = src[src.length - 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; for (let k = 1; k <= 10; k++) src.push({ x: b.x + (b.x - a.x) / l * k, z: b.z + (b.z - a.z) / l * k }); }
    const P = [src[0]];
    for (let i = 1; i < src.length; i++) { const a = src[i - 1], b = src[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP)); for (let k = 1; k <= n; k++) P.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n }); }
    const hard = p => { const k = H.deckAt(p.x, p.z); if (k) return 'deck'; if (paveAt(M, p.x, p.z, -0.6)) return 'road';
      if (pad && Math.abs(p.x - pad.x) < 5 && Math.abs(p.z - pad.z) < 5) return 'pad';
      for (const o of done) for (let i = 1; i < o.P.length; i += 1) if (Math.abs(o.P[i].x - p.x) < 4 && Math.abs(o.P[i].z - p.z) < 4 && segD(p, o.P[i - 1], o.P[i]) < o.hw - 0.75) return 'road';
      return null; };
    // точки с отметкой «вырезать»; на смене состояния — вставка точной границы
    const Q = []; let prevCut = hard(P[0]);
    Q.push({ ...P[0], cut: prevCut });
    for (let i = 1; i < P.length; i++) {
      const c = hard(P[i]);
      if (!!c !== !!prevCut) { let lo = P[i - 1], hi = P[i]; for (let k = 0; k < 8; k++) { const m = { x: (lo.x + hi.x) / 2, z: (lo.z + hi.z) / 2 }; if (!!hard(m) === !!prevCut) lo = m; else hi = m; }
        const m = { x: (lo.x + hi.x) / 2, z: (lo.z + hi.z) / 2 }, kept = { ...m, cut: null, edge: prevCut || c }, cutP = { ...m, cut: prevCut || c };
        if (prevCut) Q.push(cutP, kept); else Q.push(kept, cutP); }
      Q.push({ ...P[i], cut: c }); prevCut = c;
    }
    // участки без выреза → полосы
    const pos = [], uv = [], col = [], idx = []; let dist = 0;
    for (let i = 0; i < Q.length;) {
      if (Q[i].cut) { i++; continue; }
      let j = i; while (j + 1 < Q.length && !Q[j + 1].cut) j++;
      const run = Q.slice(i, j + 1); i = j + 1; if (run.length < 2) continue;
      const len = [0]; for (let k = 1; k < run.length; k++) len.push(len[k - 1] + Math.hypot(run[k].x - run[k - 1].x, run[k].z - run[k - 1].z));
      const L = len[len.length - 1], freeA = !run[0].edge, freeB = !run[run.length - 1].edge, FADE = main ? 3 : 2.5, base = pos.length / 3;
      for (let k = 0; k < run.length; k++) {
        const a = run[Math.max(0, k - 3)], b = run[Math.min(run.length - 1, k + 3)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
        let al = 1; if (freeA) al = Math.min(al, smooth(len[k] / FADE)); if (freeB) al = Math.min(al, smooth((L - len[k]) / FADE));
        for (const s of [-1, 1]) { const x = run[k].x + nx * hw * s, z = run[k].z + nz * hw * s; pos.push(x, H(x, z) + 0.04, z); uv.push((dist + len[k]) / 12, s < 0 ? 0 : 1); col.push(1, 1, 1, al); }
        if (k) { const q = base + k * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); }
      }
      dist += L;
    }
    done.push({ P, hw });
    if (!idx.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
    const road = new THREE.Mesh(g, mat); road.receiveShadow = true; road.renderOrder = main ? 2 : 1; scene.add(road);   // основная поверх примыканий
  });
}

/* ---------- «Море волн»: сплошное заграждение поперёк карты ----------
   Мешки с песком (препятствия из правил) с витками «егозы» поверху; дальше до краёв карты — колья с четырьмя нитями
   колючей проволоки и спираль «егозы» на земле перед ними. Только вид: правила держат врагов впереди линии (core.js fenceClamp). */
const _m4 = new THREE.Matrix4();
function wireSeg(P, a, b, t, col) {   // тонкий брусок от точки a до b ([x,y,z])
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], hl = Math.hypot(dx, dz), L = Math.hypot(hl, dy);
  P.add(new THREE.BoxGeometry(t, t, L), col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.atan2(dx, dz), -Math.atan2(dy, hl));
}
function buildFence(M, H, mob) {
  const F = M.surge.fence, ux = -F.tz, uz = F.tx, B = M.bounds, Z = globalThis.RZMAP, R = rng((M.seed | 0) + 4242);
  const at = (u, s) => [F.x + ux * u + F.tx * s, F.z + uz * u + F.tz * s];
  const inB = u => { const [x, z] = at(u, 0); return x > B.x0 - 4 && x < B.x1 + 4 && z > B.z0 - 4 && z < B.z1 + 4; };
  const blocked = (x, z) => Z && M.obs.some(o => o.h > 0 && Z.dist(o, x, z) < 0.4);   // сквозь дома и скалы не тянем
  const bags = M.obs.filter(o => o.t === 'bags' && Math.abs((o.x - F.x) * F.tx + (o.z - F.z) * F.tz) < 0.3 && Math.abs((o.x - F.x) * ux + (o.z - F.z) * uz) < 12), bagU = bags.length ? Math.max(...bags.map(o => Math.abs((o.x - F.x) * ux + (o.z - F.z) * uz))) + 1.25 : 1;
  let uL = 0, uR = 0; while (uL > -160 && inB(uL - 1)) uL--; while (uR < 160 && inB(uR + 1)) uR++;
  const P = new Parts(true).use('metal'), WIRE = '#55585a', RUST = '#6a4a32', POST = '#4a4640';
  // спираль «егозы»: витки поперёк линии с наклоном — соседние витки перекрещиваются
  const coil = (ua, ub, s0, lift, r) => {
    const pitch = mob ? 0.55 : 0.34, step = mob ? 9 : 14, pts = []; let run = [];
    const flush = () => { if (run.length > 8) pts.push(run); run = []; };
    for (let th = 0, n = Math.ceil((ub - ua) / pitch * step); th <= n; th++) {
      const a = th / step * Math.PI * 2, u = ua + th / step * pitch + 0.55 * r * Math.cos(a), sj = r * (1 + 0.06 * Math.sin(a * 3.7 + th * 0.01));
      const [x, z] = at(u, s0 + sj * Math.cos(a)); if (blocked(x, z)) { flush(); continue; }
      run.push(new THREE.Vector3(x, H(x, z) + lift + r + sj * Math.sin(a) * 0.92, z));
    }
    flush();
    for (const p of pts) P.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), p.length, mob ? 0.018 : 0.013, 3, false), WIRE);
  };
  coil(-bagU, bagU, 0, 0.84, 0.27);                                         // поверх мешков
  for (const sg of [-1, 1]) {                                               // по обе стороны — до края карты
    const end = sg < 0 ? -uL : uR; if (end <= bagU + 0.5) continue;
    coil(sg < 0 ? -end : bagU - 0.3, sg < 0 ? -bagU + 0.3 : end, 0.62, 0, 0.4);
    let prev = null;
    for (let u = bagU; u <= end + 0.01; u += 2.5 + (R() - 0.5) * 0.3) {
      const [x, z] = at(sg * u, 0); if (blocked(x, z)) { prev = null; continue; }
      const y = H(x, z) - 0.15, lean = (R() - 0.5) * 0.08, ht = 1.45 + R() * 0.1, top = [x + F.tx * lean, y + ht, z + F.tz * lean];
      wireSeg(P, [x, y, z], top, 0.07, R() < 0.3 ? RUST : POST);           // кол из уголка
      const cur = { x, z, y, top, ht }, onPost = (p, k) => [p.x + (p.top[0] - p.x) * k / p.ht, p.y + 0.15 + k, p.z + (p.top[2] - p.z) * k / p.ht];
      if (prev) for (const k of [0.3, 0.6, 0.9, 1.2]) {                     // четыре нити с провисом и шипами
        const a = onPost(prev, k), b = onPost(cur, k);
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.05, (a[2] + b[2]) / 2];
        wireSeg(P, a, mid, 0.016, WIRE); wireSeg(P, mid, b, 0.016, WIRE);
        if (!mob) for (let q = 0.12; q < 1; q += 0.19) {                    // шипы: два коротких крестика
          const t2 = q < 0.5 ? q * 2 : (q - 0.5) * 2, A = q < 0.5 ? a : mid, Bq = q < 0.5 ? mid : b, c = [A[0] + (Bq[0] - A[0]) * t2, A[1] + (Bq[1] - A[1]) * t2, A[2] + (Bq[2] - A[2]) * t2];
          wireSeg(P, [c[0] - F.tx * 0.06, c[1] - 0.04, c[2] - F.tz * 0.06], [c[0] + F.tx * 0.06, c[1] + 0.04, c[2] + F.tz * 0.06], 0.012, WIRE);
          wireSeg(P, [c[0] - F.tx * 0.06, c[1] + 0.04, c[2] - F.tz * 0.06], [c[0] + F.tx * 0.06, c[1] - 0.04, c[2] + F.tz * 0.06], 0.012, WIRE);
        }
      }
      prev = cur;
    }
  }
  return P;
}

/* мельничное колесо (ось — вдоль X): два обода, спицы, лопасти; крутится в update */
function millWheel() {
  const P = new Parts(), Rw = 2.4; P.use('wood');
  for (const x of [-0.45, 0.45]) P.add(new THREE.TorusGeometry(Rw, 0.09, 6, 28), '#7a6040', x, 0, 0, Math.PI / 2);
  for (let k = 0; k < 8; k++) for (const x of [-0.45, 0.45]) P.add(new THREE.BoxGeometry(0.08, Rw * 2, 0.1), '#6a5236', x, 0, 0, 0, k * Math.PI / 8);
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; P.add(new THREE.BoxGeometry(1.05, 0.06, 0.55), k % 2 ? '#7c6244' : '#8a6e4c', 0, Math.cos(a) * (Rw - 0.2), Math.sin(a) * (Rw - 0.2), 0, a + Math.PI / 2); }
  P.add(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 10), '#2e2620', 0, 0, 0, 0, 0, Math.PI / 2);
  return P;
}
/* вода с жёлоба на колесо: лента вдоль обода (локально у мельницы), бегущая текстура струй и пены; x — плоскость колеса */
let MILLTEX = null;
function flowTex(rep) {
  if (!MILLTEX) { const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = 'rgba(150,190,200,0.55)'; g.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 90; i++) { const u = Math.random() * 64, y = Math.random() * 256, l = 20 + Math.random() * 60; g.fillStyle = 'rgba(235,245,248,' + (0.3 + Math.random() * 0.5) + ')'; g.fillRect(u, y, 1 + Math.random() * 3, l); g.fillRect(u, y - 256, 1 + Math.random() * 3, l); }
    MILLTEX = c; }
  const tex = new THREE.CanvasTexture(MILLTEX); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, rep || 2.5); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
/* лента воды по точкам [x,y,z] (от истока к низу), ширина hw*2 поперёк — по горизонтали, перпендикулярно ходу */
function waterRibbon(pts, hw, tex, k = 6) {
  const pos = [], uv = [], idx = []; let L = 0;
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
    if (i) L += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]);
    const w = Array.isArray(hw) ? hw[i] : hw;
    for (const s of [-1, 1]) { pos.push(p[0] + nx * w * s, p[1], p[2] + nz * w * s); uv.push((s + 1) / 2, -L / k); }
    if (i) { const q = (i - 1) * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, color: 0x8fa4ac, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.85 })); m.renderOrder = 3; return m;
}
function millWater(x, cy, wl, sg) {   // вода льётся на верх колеса, переливается через лопасти и падает отвесно сбоку — не огибает низ
  const tex = flowTex();
  const Rr = 2.55, rad = t => t * Math.PI / 180, P0 = [[cy + Rr + 0.38, 0.6 * sg], [cy + Rr + 0.3, -0.1 * sg], [cy + (Rr + 0.12) * Math.cos(rad(32)), -0.1 - sg * (Rr + 0.12) * Math.sin(rad(32))], [cy + (Rr + 0.25) * Math.cos(rad(62)), -0.1 - sg * (Rr + 0.25) * Math.sin(rad(62))], [cy - Rr * 0.15, -0.1 - sg * (Rr + 0.45)], [wl, -0.1 - sg * (Rr + 0.55)]];
  const P = new THREE.CatmullRomCurve3(P0.map(p => new THREE.Vector3(0, p[0], p[1])), false, 'centripetal').getPoints(30).map(v => [v.y, v.z]), hw = 0.42, pos = [], uv = [], idx = [];   // плавная кривая струи без изломов
  let L = 0; P.forEach((p, i) => { if (i) L += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); for (const s of [-1, 1]) { pos.push(x + s * hw * (1 + i / P.length * 0.35), p[0], p[1]); uv.push((s + 1) / 2, -L / 6); } if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, color: 0x8fa4ac, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.85 }));
  const fo = new THREE.Mesh(new THREE.CircleGeometry(1.3, 16), new THREE.MeshBasicMaterial({ color: 0xc4d0d4, transparent: true, opacity: 0.4, depthWrite: false }));   // пена у колеса
  fo.rotation.x = -Math.PI / 2; fo.position.set(x, wl + 0.04, -0.1 - sg * (Rr + 0.5)); fo.scale.set(0.8, 1.3, 1); mesh.add(fo);
  mesh.renderOrder = 3; return { mesh, tex };
}
/* горка-исток за мельницей: скальный холм с соснами, с вершины по уступам падает ручей (лента воды по поверхности скал,
   высоты — лучом сверху), внизу пена; родник на вершине — начало жёлоба к колесу */
function buildMillHill(scene, o, y, VC, R, look, M, flowT, mob) {
  const mo = M.obs.find(q => q.t === 'mill'); let dx = 0, dz = -1;
  if (mo) { const l = Math.hypot(mo.x - o.x, mo.z - o.z) || 1; dx = (mo.x - o.x) / l; dz = (mo.z - o.z) / l; }
  const r = o.r, px = -dz, pz = dx, P = new Parts(), g1 = '#7c786a', g2 = '#6a675a', g3 = '#8a8574';

  P.rock(R, r * 1.05, 5.2, r * 0.9, -dx * 1.6, 0.8, -dz * 1.6, g1, 1, 3);                    // главный массив (плоская вершина)
  P.rock(R, r * 0.65, 3.6, r * 0.6, -dx * 3.0 + px * 1.4, 4.4, -dz * 3.0 + pz * 1.4, g2, 0, 3); P.rock(R, r * 0.5, 2.4, r * 0.5, -dx * 2.2 - px * 2.6, 3.2, -dz * 2.2 - pz * 2.6, g3, 0, 3);   // верхний уступ сзади
  for (const sd of [-1, 1]) P.rock(R, 2.2, 3.2, 2.0, dx * 1.6 + px * sd * 2.6, 0.2, dz * 1.6 + pz * sd * 2.6, sd < 0 ? g3 : g2, 0, 2);   // скалы по бокам водопада
  P.rock(R, 1.1, 0.8, 1.0, dx * 3.4 + px * 1.6, -0.6, dz * 3.4 + pz * 1.6, g3, 0, 2); P.rock(R, 0.9, 0.7, 0.8, dx * 3.3 - px * 1.8, -0.6, dz * 3.3 - pz * 1.8, g1, 0, 2);   // валуны в воде
  const m = P.mesh(VC); m.position.set(o.x, y, o.z); m.updateMatrixWorld(true); m.castShadow = !mob; scene.add(m);
  const ray = new THREE.Raycaster(), V = THREE.Vector3, hit = (x, z) => { ray.set(new V(x, y + 30, z), new V(0, -1, 0)); const h = ray.intersectObject(m, true)[0]; return h ? h.point.y : -1e9; };
  // сосны и кусты на вершине и по склонам (не перед водопадом)
  const T = new Parts(), c1 = '#3d4a2c', c2 = '#4a5734';
  for (const [a, b, h] of [[-2.8, -2.4, 7], [-3.4, 1.8, 6], [-1.2, -3.8, 5.5], [-4.2, -0.4, 8], [0.2, 3.6, 5]]) {
    const x = o.x + dx * a + px * b, z = o.z + dz * a + pz * b, hy = hit(x, z); if (hy < -1e8) continue; T.pine(R, x - o.x, hy - y - 0.2, z - o.z, h, h * 0.28, c1, c2, false); }
  const tm = T.mesh(VC); if (tm) { tm.position.set(o.x, y, o.z); tm.castShadow = !mob; m.add(tm); tm.position.set(0, 0, 0); }
  // водопад: от родника вперёд к воде, по поверхности скал
  const wl = WL, tex = flowTex(1.2), pts = [], hw = [];
  for (let i = 0; i <= 16; i++) { const a = -1.0 + i * 0.36, x = o.x + dx * a, z = o.z + dz * a; let hy = hit(x, z); hy = Math.max(hy, wl) + 0.1; pts.push([x - o.x, hy - y, z - o.z]); hw.push(0.55 + i * 0.05); }
  for (let i = pts.length - 2; i >= 0; i--) if (pts[i][1] < pts[i + 1][1]) pts[i][1] = pts[i + 1][1];   // вода не течёт вверх
  pts.push([pts[pts.length - 1][0] + dx * 0.8, wl + 0.05 - y, pts[pts.length - 1][2] + dz * 0.8]); hw.push(1.4);
  const wf = waterRibbon(pts, hw, tex, 5); m.add(wf); flowT.push(tex);
  const fo = new THREE.Mesh(new THREE.CircleGeometry(1.6, 18), new THREE.MeshBasicMaterial({ color: 0xc4d0d4, transparent: true, opacity: 0.4, depthWrite: false }));
  const lp = pts[pts.length - 1]; fo.rotation.x = -Math.PI / 2; fo.position.set(lp[0], lp[1] + 0.03, lp[2]); m.add(fo);   // пена у подножия
  const sx = o.x - dx * 1.0, sz = o.z - dz * 1.0;   // родник
  return { m, spring: new V(sx, Math.max(hit(sx, sz), y + 2) + 0.25, sz), hit };
}
/* наливное колесо: стоит в ручье у стены мельницы; жёлоб на деревянных опорах идёт с горки (родник) к верху колеса,
   вода переливается через верх и падает по дальней стороне; колесо крутится в ту же сторону */
function buildMillWheel(scene, MR, HR, H, VC, spin, flowT, mob) {
  const { m, o, y } = MR, V = THREE.Vector3, xw = o.w / 2 + 1.75, cy = WL + 1.85 - y, Rr = 2.4;
  let sg = 1; if (HR) sg = m.worldToLocal(HR.m.position.clone()).z >= 0 ? 1 : -1;
  const wm = millWheel().mesh(VC); if (wm) { wm.position.set(xw, cy, -0.1); wm.castShadow = !mob; m.add(wm); spin.push({ m: wm, k: -0.55 * sg }); }
  const fw = millWater(xw, cy, WL - y, sg); m.add(fw.mesh); flowT.push(fw.tex);
  // жёлоб: от верха колеса к роднику (или 4 м к стороне горки, если горки нет)
  const A = m.localToWorld(new V(xw, cy + Rr + 0.5, 0.4 * sg)), Bp = HR ? HR.spring.clone() : m.localToWorld(new V(xw, cy + Rr + 0.8, 4.5 * sg));
  if (Bp.y < A.y + 0.4) Bp.y = A.y + 0.4;   // вода течёт к колесу
  const D = Bp.clone().sub(A), L = D.length(), dir = D.clone().normalize(), hz = new V(dir.x, 0, dir.z).normalize(), side = new V(-hz.z, 0, hz.x);
  const P = new Parts(); P.use('wood');
  const along = (a, b, w, h, col, off) => {   // доска вдоль жёлоба: ширина w (поперёк), толщина h, смещение off (поперёк, вверх)
    const g = new THREE.BoxGeometry(w, h, L + 0.2), up = new V().crossVectors(dir, side).normalize();
    g.applyMatrix4(new THREE.Matrix4().makeBasis(side, up.y < 0 ? up.negate() : up, dir));
    const c = A.clone().add(Bp).multiplyScalar(0.5).add(side.clone().multiplyScalar(off[0])).add(new V(0, off[1], 0));
    P.add(g, col, c.x, c.y, c.z); };
  along(0, 0, 0.8, 0.08, '#6a5236', [0, -0.12]);                                 // дно
  for (const sd of [-1, 1]) along(0, 0, 0.07, 0.34, sd < 0 ? '#5a4630' : '#64503a', [sd * 0.4, 0.04]);   // борта
  const nT = Math.max(2, Math.round(L / 2.4));
  for (let k = 0; k <= nT; k++) {   // опоры: две стойки, перекладина, раскос
    const t = 0.06 + 0.88 * k / nT, p = A.clone().lerp(Bp, t), gy = Math.max(H(p.x, p.z), WL - 1.0);
    let hh = HR ? HR.hit(p.x, p.z) : -1e9; const base = Math.max(gy, hh); if (p.y - 0.2 - base < 0.3) continue;
    for (const sd of [-1, 1]) { const q = p.clone().add(side.clone().multiplyScalar(sd * 0.48)); P.beam([q.x, base - 0.3, q.z], [q.x, p.y - 0.16, q.z], 0.16, '#4e3c2a'); }
    const a1 = p.clone().add(side.clone().multiplyScalar(-0.5)), a2 = p.clone().add(side.clone().multiplyScalar(0.5));
    P.beam([a1.x, p.y - 0.2, a1.z], [a2.x, p.y - 0.2, a2.z], 0.12, '#5a4630');
    if (p.y - base > 1.6) P.beam([a1.x, base + 0.3, a1.z], [a2.x, p.y - 0.4, a2.z], 0.09, '#4a3826');
  }
  const fm = P.mesh(VC); if (fm) { fm.castShadow = !mob; scene.add(fm); }
  const tex = flowTex(Math.max(2, L / 3)), wpts = []; for (let i = 0; i <= 8; i++) { const p = Bp.clone().lerp(A, i / 8); wpts.push([p.x, p.y + 0.06, p.z]); }
  const wr = waterRibbon(wpts, 0.34, tex, 4); scene.add(wr); flowT.push(tex);
}
/* маскировочная сеть: текстура рисуется один раз (сетка-ячея + сотни вырезных лоскутов 4 оттенков), прозрачное между ними;
   полотно — по surf с мелкими волнами, по краям свисает бахрома с рваным низом; тень — пятнистая (customDepthMaterial с тем же alphaTest) */
let CAMO_LAST = null, CAMO_TEX = null;
function camoTex() {
  if (CAMO_TEX) return CAMO_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), rnd = rng(4242);
  g.strokeStyle = 'rgba(52,50,38,0.95)'; g.lineWidth = 1.6; for (let i = 0; i <= 512; i += 14) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
  const CL = ['#47552b', '#566433', '#68683c', '#7a7446', '#4d4230', '#3e4a26'];
  for (let k = 0; k < 900; k++) {   // лоскуты: рваные «листья» с прорезями, бесшовно по краям
    const x = rnd() * 512, y = rnd() * 512, r = 7 + rnd() * 16, nP = 6 + ((rnd() * 4) | 0), a0 = rnd() * 6.28, col = CL[(rnd() * CL.length) | 0];
    for (const [ox, oy] of [[0, 0], [-512, 0], [512, 0], [0, -512], [0, 512]]) { g.beginPath();
      for (let i = 0; i < nP; i++) { const a = a0 + i / nP * 6.28, rr = r * (i % 2 ? 0.45 + rnd() * 0.2 : 0.85 + rnd() * 0.3); const px = x + ox + Math.cos(a) * rr, py = y + oy + Math.sin(a) * rr * 0.7; i ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); g.fillStyle = col; g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; CAMO_TEX = t; return t;
}
function camoNet(C0, mob) {
  const { surf, W2, D2 } = C0, tex = camoTex(), pos = [], uv = [], idx = [], NX = 30, NZ = 20;
  const quad = (a, b, c2, d2) => idx.push(a, b, c2, b, d2, c2);
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { const x = -W2 + 2 * W2 * i / NX, z = -D2 + 2 * D2 * j / NZ; pos.push(x, surf(x, z) + 0.06 * Math.sin(x * 3.1 + z * 2.3), z); uv.push(x / 2.6, z / 2.6); }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i; quad(a, a + 1, a + NX + 1, a + NX + 2); }
  // бахрома: свисающие полосы с рваным низом по периметру
  const edge = [], E = 64; for (let k = 0; k < E; k++) { const t = k / E * 4, sd = Math.floor(t), f = t - sd;
    edge.push(sd === 0 ? [-W2 + 2 * W2 * f, -D2] : sd === 1 ? [W2, -D2 + 2 * D2 * f] : sd === 2 ? [W2 - 2 * W2 * f, D2] : [-W2, D2 - 2 * D2 * f]); }
  edge.push(edge[0]); let L = 0;
  edge.forEach(([x, z], k) => { if (k) L += Math.hypot(x - edge[k - 1][0], z - edge[k - 1][1]); const top = surf(x * 0.995, z * 0.995), dr = 0.45 + 0.35 * Math.abs(Math.sin(k * 1.7)) + 0.2 * Math.sin(k * 0.6);
    const b0 = pos.length / 3; pos.push(x, top, z, x * 1.02, top - dr, z * 1.02); uv.push(L / 2.6, 0, L / 2.6, dr / 2.6); if (k) quad(b0 - 2, b0, b0 - 1, b0 + 1); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95 }));
  m.castShadow = !mob; m.receiveShadow = true; m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.45 });
  return m;
}
/* пшеничное поле: золотая «подушка» + ряды сквозных карточек колосьев (прозрачная текстура, alphaTest) — дёшево и видно поле, а не плиту */
let WHEAT_TEX = null;
function wheatField(w, d, mob) {
  if (!WHEAT_TEX) { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'), R0 = rng(515);
    for (let k = 0; k < 150; k++) { const x = R0() * 256, top = 6 + R0() * 34, lean = (R0() - 0.5) * 10, col = ['#e0b850', '#ecc868', '#d0a840', '#f0d888', '#c89a38'][(R0() * 5) | 0];
      g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + lean * 0.3, 70, x + lean, top + 14); g.stroke();
      g.fillStyle = col; g.beginPath(); g.ellipse(x + lean, top + 7, 2.6, 8, lean * 0.03, 0, 6.28); g.fill();
      g.strokeStyle = 'rgba(230,200,120,0.8)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x + lean, top); g.lineTo(x + lean + 2, top - 6); g.stroke(); }
    WHEAT_TEX = new THREE.CanvasTexture(c); WHEAT_TEX.wrapS = THREE.RepeatWrapping; WHEAT_TEX.colorSpace = THREE.SRGBColorSpace; }
  const grp = new THREE.Group(), H2 = 1.05;
  const base = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.08, d - 0.3), new THREE.MeshStandardMaterial({ color: 0xc09a46, roughness: 1 })); base.position.y = 0.42;   // тонкая «подушка» под колосьями — без видимых бортов base.receiveShadow = true; grp.add(base);
  const pos = [], uv = [], idx = [], quad = (ax, az, bx, bz) => { const b0 = pos.length / 3, L = Math.hypot(bx - ax, bz - az) / 1.6;
    pos.push(ax, 0.05, az, bx, 0.05, bz, ax, H2, az, bx, H2, bz); uv.push(0, 0, L, 0, 0, 1, L, 1); idx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2); };
  const st = mob ? 0.7 : 0.42;
  for (let z = -d / 2 + st / 2; z < d / 2; z += st) quad(-w / 2, z, w / 2, z);
  for (let x = -w / 2 + st; x < w / 2; x += st * 2) quad(x, -d / 2, x, d / 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: WHEAT_TEX, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 })); m.receiveShadow = true; grp.add(m);
  return grp;
}
/* огонь и дым над горящей техникой: языки пламени — спрайты с добавлением цвета (дрожат), столб чёрного дыма — спрайты,
   которые поднимаются, растут, сносятся ветром и тают; оранжевый отсвет — точечный свет (не на телефоне) */
let FX_TEX = null;
function fxTextures() {
  if (FX_TEX) return FX_TEX;
  const mk = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const fire = mk(g => {   // несколько рваных языков: жёлто-белое ядро снизу, к верху — оранжевый и тёмно-красный
    const R0 = rng(31); g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 7; k++) { const cx = 30 + R0() * 68, top = 6 + R0() * 50, wd = 12 + R0() * 16, lean = (R0() - 0.5) * 24;
      const gr = g.createLinearGradient(0, 124, 0, top); gr.addColorStop(0, 'rgba(255,240,180,0.85)'); gr.addColorStop(0.35, 'rgba(255,170,50,0.7)'); gr.addColorStop(0.75, 'rgba(220,70,15,0.45)'); gr.addColorStop(1, 'rgba(120,20,0,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(cx - wd, 124); g.bezierCurveTo(cx - wd * 0.9, 80, cx + lean - wd * 0.3, top + 30, cx + lean, top); g.bezierCurveTo(cx + lean + wd * 0.3, top + 30, cx + wd * 0.9, 80, cx + wd, 124); g.fill(); }
    const gl = g.createRadialGradient(64, 118, 2, 64, 118, 50); gl.addColorStop(0, 'rgba(255,250,220,0.9)'); gl.addColorStop(1, 'rgba(255,140,40,0)'); g.fillStyle = gl; g.fillRect(0, 60, 128, 68); });
  const smoke = mk(g => { const R0 = rng(77); for (let k = 0; k < 22; k++) { const a2 = R0() * 6.28, d2 = R0() * 34, x = 64 + Math.cos(a2) * d2, y = 64 + Math.sin(a2) * d2, r = 16 + R0() * 22, gr = g.createRadialGradient(x, y, 0, x, y, r);
      const c = 30 + ((R0() * 22) | 0); gr.addColorStop(0, 'rgba(' + c + ',' + (c - 2) + ',' + (c - 4) + ',0.42)'); gr.addColorStop(0.6, 'rgba(' + c + ',' + (c - 2) + ',' + (c - 4) + ',0.2)'); gr.addColorStop(1, 'rgba(30,28,26,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); } });
  FX_TEX = { fire, smoke }; return FX_TEX;
}
function addFire(scene, x, y, z, s, mob, seed, noSmoke) {
  const T = fxTextures(), g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
  const fl = [], sm = [], nF = mob ? 5 : 11, nS = noSmoke ? 0 : mob ? 10 : 26, R0 = rng(seed | 0);
  for (let i = 0; i < nF; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.fire, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    const bx = (R0() - 0.5) * 2.4 * s, bz = (R0() - 0.5) * 1.8 * s, h = (0.9 + R0() * 1.6) * s; sp.position.set(bx, h * 0.45, bz); sp.scale.set(h * 0.6, h, 1); sp.renderOrder = 6; g.add(sp); fl.push({ sp, bx, bz, h, ph: R0() * 6.28 }); }
  for (let i = 0; i < nS; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.smoke, depthWrite: false, transparent: true, color: 0x8a8580 }));
    sp.renderOrder = 5; g.add(sp); sm.push({ sp, ph: i / nS, rx: (R0() - 0.5) * 1.5, rot: R0() * 6.28 }); }
  // свет огня: запекается в карту света; ближние костры (по уровню «Освещения») — живой мерцающий источник с физическим затуханием
  const kind = s >= 1 ? 'wreck' : s >= 0.6 ? 'hearth' : 'fire', rec = { kind, x, z, y: y + 1.0 * Math.max(0.6, s) };
  let L = null; if (LCTX.dyn > 0) { LCTX.dyn--; L = new THREE.PointLight(0xff8a3c, 0, 16, 2); L.position.set(0, 1.4 * Math.max(0.5, s), 0); g.add(L); rec.dyn = true; rec.L = L; }
  LCTX.list.push(rec);
  let t = R0() * 10;
  const up = dt => { t += dt;
    for (const f of fl) { const k = 1 + 0.22 * Math.sin(t * 9 + f.ph) + 0.12 * Math.sin(t * 23 + f.ph * 2); f.sp.scale.set(f.h * 0.85 * (2 - k) * 0.9, f.h * k, 1); f.sp.material.rotation = 0.08 * Math.sin(t * 5 + f.ph); f.sp.position.y = f.h * 0.45 * k; f.sp.material.opacity = 0.75 + 0.25 * Math.sin(t * 13 + f.ph); }
    for (const q of sm) { const l = (t * 0.07 + q.ph) % 1, sc = (1.6 + l * 9) * s; q.sp.position.set(q.rx + l * l * 9 * s, (1.8 + l * 22) * s, l * 2.5 * s); q.sp.scale.set(sc * 1.15, sc, 1);
      q.sp.material.opacity = 0.95 * Math.min(1, l * 4) * Math.pow(1 - l, 1.3); q.sp.material.rotation = q.rot + l * 1.2; }
    if (L) L.intensity = (L.userData.base || 0) * (1 + 0.16 * Math.sin(t * 11) + 0.1 * Math.sin(t * 27) + 0.05 * Math.sin(t * 43)); };
  up(0); return up;   // сразу расставить дым (первый кадр — уже со столбом)
}
/* ворота частокола: столбы с фонарями (стоят всегда), две створки (скрываются, когда ворота сломаны), обломки (появляются) */
function buildGate(scene, o, y, ang, VC) {
  if (o.st === 'steel' || o.st === 'blast') return buildSteelGate(scene, o, y, ang, VC);
  const w = o.w, hh = 3.1, mk = P => { const m = P.mesh(VC); if (!m) return null; m.position.set(o.x, y, o.z); m.rotation.y = ang; scene.add(m); return m; };
  const Pp = new Parts(); Pp.use('wood'); for (const s of [-1, 1]) { Pp.cyl(0.26, hh + 0.9, s * (w / 2 + 0.2), 0, 0, '#3a2c20', 9); Pp.cyl(0.3, 0.12, s * (w / 2 + 0.2), hh + 0.9, 0, '#2e2418', 9);
    Pp.use('metal'); Pp.box(0.24, 0.3, 0.24, s * (w / 2 + 0.2), hh + 1.0, 0, '#2a2622'); Pp.box(0.16, 0.2, 0.16, s * (w / 2 + 0.2), hh + 1.05, 0, '#ffd890'); Pp.use('wood'); }
  const Pl = new Parts(); Pl.use('wood');
  for (const s of [-1, 1]) { const cx = s * w / 4, n = 9;
    for (let i = 0; i < n; i++) Pl.box(w / 2 / n - 0.015, hh, 0.09, cx - w / 4 + (i + 0.5) * w / 2 / n, 0.05, 0, i % 2 ? '#a0805a' : '#967652');
    for (const yb of [0.45, hh - 0.55]) Pl.box(w / 2 - 0.06, 0.18, 0.12, cx, yb, 0.1, '#6a5236');
    Pl.add(new THREE.BoxGeometry(Math.hypot(w / 2 - 0.3, hh - 1.0), 0.16, 0.1), '#6a5236', cx, hh / 2, 0.1, 0, 0, s * Math.atan2(hh - 1.0, w / 2 - 0.3));
    Pl.use('metal'); for (const yb of [0.8, hh - 0.9]) Pl.box(0.8, 0.08, 0.13, s * 0.45, yb, 0.12, '#3a3a38'); Pl.use('wood'); }
  Pl.use('metal'); for (let k = 0; k < 10; k++) { const x0 = -w / 2 + k * w / 10; Pl.beam([x0, hh + 0.2, -0.1], [x0 + w / 20, hh + 0.5, 0.08], 0.018, '#5a5c5e'); Pl.beam([x0 + w / 20, hh + 0.5, 0.08], [x0 + w / 10, hh + 0.2, -0.1], 0.018, '#4a4c4e'); }
  const Pb = new Parts(), R = rng((o.v || 1) * 13 + 5); Pb.use('wood');   // обломки: доски врассыпную, одна створка повисла
  for (let i = 0; i < 14; i++) Pb.add(new THREE.BoxGeometry(0.28, 0.07, 1.2 + R() * 1.6), R() < 0.5 ? '#5e4a34' : '#4a3a28', (R() - 0.5) * w * 0.9, 0.05 + R() * 0.12, -1.0 - R() * 3.2, R() * 3, (R() - 0.5) * 0.25, (R() - 0.5) * 0.2);
  for (let i = 0; i < 5; i++) Pb.box(w / 2 / 9, hh * (0.3 + R() * 0.4), 0.09, -w / 2 + 0.2 + i * 0.3, 0, 0, '#54422e');
  Pb.add(new THREE.BoxGeometry(w / 2 - 0.1, hh * 0.9, 0.1), '#56442f', w / 2 - 0.3, hh * 0.42, -1.1, 1.25, 0, 0.12);
  const posts = mk(Pp), leaves = mk(Pl), broken = mk(Pb); if (broken) broken.visible = false;
  return { posts, leaves, broken, x: o.x, z: o.z, y };
}
/* стальные ворота цеха: двутавровые стойки и ригель, две глухие створки с рёбрами, раскосом, заклёпками, ржавыми потёками и полосами внизу.
   Сломаны — левая створка сорвана с петель и лежит во дворе (−z), правая погнута и висит на одной петле, обломки рёбер */
function buildSteelGate(scene, o, y, ang, VC) {
  const bl = o.st === 'blast', w = o.w, hh = bl ? 5.2 : 4.7, G = bl ? '#5e6266' : '#3e5a44', Gd = bl ? '#44484c' : '#2e4434', mk = P => { const m = P.mesh(VC); if (!m) return null; m.position.set(o.x, y, o.z); m.rotation.y = ang; m.castShadow = true; scene.add(m); return m; };
  const Pp = new Parts(); Pp.use('metal'); for (const s of [-1, 1]) { const x = s * (w / 2 + 0.25); Pp.box(0.5, hh + 0.8, 0.12, x, 0, 0.22, '#4a4e50'); Pp.box(0.5, hh + 0.8, 0.12, x, 0, -0.22, '#4a4e50'); Pp.box(0.1, hh + 0.8, 0.44, x, 0, 0, '#3e4244'); Pp.box(0.24, 0.3, 0.2, x, hh + 0.6, 0.35, '#2a2a28'); Pp.box(0.16, 0.18, 0.06, x, hh + 0.62, 0.46, '#ffd890'); }
  Pp.box(w + 1.0, 0.5, 0.5, 0, hh + 0.3, 0, '#4a4e50'); for (let k = 0; k < 8; k++) Pp.box((w + 1) / 8 * 0.5, 0.48, 0.04, -w / 2 - 0.5 + (k + 0.5) * (w + 1) / 8, hh + 0.31, 0.27, k % 2 ? '#1a1a1a' : '#e0b020');
  const leaf = (P, cx, R) => { const L = w / 2 - 0.06; P.box(L, hh, 0.16, cx, 0.04, 0, G); for (const yb of [0.5, hh * 0.5, hh - 0.4]) P.box(L - 0.1, 0.16, 0.26, cx, yb, 0.08, Gd);
    for (const sx of [-1, 1]) P.box(0.14, hh - 0.1, 0.26, cx + sx * (L / 2 - 0.07), 0.08, 0.08, Gd); P.add(new THREE.BoxGeometry(Math.hypot(L - 0.4, hh * 0.5 - 0.6), 0.14, 0.2), Gd, cx, hh * 0.27, 0.1, 0, 0, Math.atan2(hh * 0.5 - 0.6, L - 0.4));
    for (let k = 0; k < 9; k++) P.box(0.06, 0.06, 0.04, cx - L / 2 + 0.3 + k * (L - 0.6) / 8, hh - 0.4, 0.23, '#6a7a6a'); for (let k = 0; k < 4; k++) P.box(0.1 + R() * 0.15, 0.6 + R() * 1.6, 0.02, cx + (R() - 0.5) * (L - 0.6), 0.6 + R() * 2, 0.09, '#6a3e22');
    for (let k = 0; k < 6; k++) P.box(L / 6 * 0.5, 0.3, 0.03, cx - L / 2 + (k + 0.5) * L / 6, 0.12, 0.1, k % 2 ? '#1a1a1a' : '#e0b020'); P.box(0.08, 0.5, 0.1, cx + (cx > 0 ? -1 : 1) * (L / 2 - 0.25), 2.0, 0.2, '#2a2a2a'); };
  const Pl = new Parts(), R = rng((o.v || 1) * 17 + 3); Pl.use('metal'); leaf(Pl, -w / 4, R); leaf(Pl, w / 4, R);
  const Pb = new Parts(); Pb.use('metal'); { const Pf = new Parts(); Pf.use('metal'); leaf(Pf, 0, R); for (const g of Pf.g) { g.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2 + 0.06).setPosition(-w / 4 + 0.4, 0.2, -0.4)); Pb.g.push(g); } }
  { const Ph = new Parts(); Ph.use('metal'); leaf(Ph, w / 4 - w / 4, R); for (const g of Ph.g) { g.applyMatrix4(new THREE.Matrix4().makeRotationZ(-0.22).premultiply(new THREE.Matrix4().makeRotationY(1.05)).setPosition(w / 2 - 0.3 - Math.cos(1.05) * w / 4, 0.5, -Math.sin(1.05) * w / 4)); Pb.g.push(g); } }
  for (let i = 0; i < 10; i++) Pb.add(new THREE.BoxGeometry(0.3 + R() * 1.4, 0.12, 0.2), R() < 0.5 ? Gd : '#4a4e50', (R() - 0.5) * w * 0.8, 0.06, -1 - R() * 4, 0, R() * 3, 0);
  const posts = mk(Pp), leaves = mk(Pl), broken = mk(Pb); if (broken) broken.visible = false;
  return { posts, leaves, broken, x: o.x, z: o.z, y };
}
/* водосброс ГЭС (секция damwall со spill): вода из-под затвора двумя слоями лент по профилю водослива (бегущие текстуры с разной скоростью),
   у подошвы — бурлящий пенный вал (пульсирующие шапки), пена уносится вниз по течению, над буруном клубится водяная пыль */
let FOAMTEX = null, MISTTEX = null, EDGETEX = null;
function edgeTex() { if (!EDGETEX) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), id = g.createImageData(64, 64); for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) { const ex = Math.min(i, 63 - i) / 14, ez = Math.min(j / 6, (63 - j) / 26), a = Math.max(0, Math.min(1, ex)) * Math.max(0, Math.min(1, ez)), k = (j * 64 + i) * 4; id.data[k] = id.data[k + 1] = id.data[k + 2] = Math.round(a * a * (3 - 2 * a) * 255); id.data[k + 3] = 255; } g.putImageData(id, 0, 0); EDGETEX = new THREE.CanvasTexture(c); } return EDGETEX; }
function foamTex(rx, ry) {
  if (!FOAMTEX) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), Rf = rng(907);
    g.fillStyle = 'rgba(220,232,238,0.55)'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 900; i++) { const x = Rf() * 256, y = Rf() * 256, r = 3 + Rf() * 18, a = 0.08 + Rf() * 0.35; for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,' + a + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); } }
    FOAMTEX = c; }
  const t = new THREE.CanvasTexture(FOAMTEX); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx || 1, ry || 1); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function mistTex() {
  if (!MISTTEX) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    MISTTEX = new THREE.CanvasTexture(c); MISTTEX.colorSpace = THREE.SRGBColorSpace; }
  return MISTTEX;
}
/* пена ниже водосброса — лентами вдоль линии реки (бежит по течению, по ширине русла, тает к берегам и к концу) */
function buildSpillFoam(scene, M, flowT) {
  const RV = riverView(M), L = RV.line, dams = M.obs.filter(o => o.t === 'damwall' && o.spill), cx = dams.reduce((a, o) => a + o.x, 0) / dams.length, cz = dams.reduce((a, o) => a + o.z, 0) / dams.length;
  let i0 = 0, bd = 1e9; L.forEach((p, i) => { const d = Math.hypot(p.x - cx, p.z - cz); if (d < bd) { bd = d; i0 = i; } }); const dir = i0 + 1 < L.length && Math.hypot(L[i0 + 1].x - cx, L[i0 + 1].z - cz) > bd ? 1 : -1;
  const S = [-1, -0.6, -0.25, 0.25, 0.6, 1], hw = RV.w / 2 * 0.95;
  for (const [len, k, op, rx, y0] of [[16, 4, 0.9, 1.6, 0.08], [34, 7, 0.5, 1.1, 0.06]]) { const pts = []; let dist = 0; for (let i = i0; i >= 0 && i < L.length; i += dir) { if (pts.length) dist += Math.hypot(L[i].x - pts[pts.length - 1].p.x, L[i].z - pts[pts.length - 1].p.z); if (dist > len) break; pts.push({ p: L[i], dist }); }
    if (pts.length < 3) continue; const pos = [], uv = [], col = [], idx = [];
    pts.forEach(({ p, dist: dd }, i) => { const a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p, dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, fl = Math.min(1, dd / 2) * Math.min(1, (len - dd) / (len * 0.45));
      for (const s2 of S) { pos.push(p.x + nx * hw * s2, WL + y0, p.z + nz * hw * s2); uv.push((s2 + 1) / 2 * rx * 2, -dd / k); col.push(1, 1, 1, fl * (Math.abs(s2) > 0.9 ? 0 : Math.abs(s2) > 0.5 ? 0.6 : 1)); }
      if (i) for (let j = 0; j < S.length - 1; j++) { const q0 = (i - 1) * S.length + j, q1 = i * S.length + j; idx.push(q0, q1, q0 + 1, q0 + 1, q1, q1 + 1); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx);
    const t = foamTex(1, 1), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 4; scene.add(m); flowT.push(t); }
}
function buildSpill(scene, o, y, ang, flowT, ups, mob) {
  const w = o.w, hw = w * 0.31, g = new THREE.Group(); g.position.set(o.x, y, o.z); g.rotation.y = ang; scene.add(g);
  const prof = [[1.0, 7.35], [1.8, 7.05], [2.6, 6.15], [3.3, 4.7], [3.9, 2.9], [4.5, 1.35], [5.2, 0.62], [6.2, 0.44], [8, 0.38], [10, 0.36]];
  const pts = new THREE.CatmullRomCurve3(prof.map(([z, yy]) => new THREE.Vector3(0, yy, z)), false, 'centripetal').getPoints(44).map(v => [v.x, v.y, v.z]);
  const t1 = flowTex(1), r1 = waterRibbon(pts, hw, t1, 4); r1.material.color.set(0xd6e4ea); r1.material.opacity = 0.94; g.add(r1); flowT.push(t1);
  const t2 = flowTex(1); t2.repeat.set(1.7, 1); const r2 = waterRibbon(pts.map(([x, yy, z]) => [x, yy + 0.12, z + 0.04]), hw * 0.97, t2, 7); r2.material.color.set(0xffffff); r2.material.opacity = 0.5; g.add(r2); flowT.push(t2);
  for (const s of [-1, 1]) { const te = flowTex(1); te.repeat.set(0.4, 1); const re = waterRibbon(pts.map(([x, yy, z]) => [x + s * hw * 0.92, yy + 0.18, z + 0.06]), hw * 0.1, te, 5); re.material.color.set(0xffffff); re.material.opacity = 0.75; g.add(re); flowT.push(te); }
  const foamLayer = (W, L, z0, yy, rx, ry, op) => { const t = foamTex(rx, ry), m = new THREE.Mesh(new THREE.PlaneGeometry(W, L).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, alphaMap: edgeTex(), transparent: true, opacity: op, depthWrite: false })); m.position.set(0, yy, z0 + L / 2); m.renderOrder = 4; g.add(m); flowT.push(t); };
  foamLayer(w * 0.72, 3.6, 4.7, 0.6, 2.2, 1.2, 0.8);   /* пена ниже по течению — лентой по руслу (buildSpillFoam) */
  const capM = new THREE.MeshStandardMaterial({ color: 0xf2f7fa, roughness: 0.6, transparent: true, opacity: 0.92 }), caps = [], Rs = rng((o.v || 1) * 29 + 7);
  for (let k = 0; k < 18; k++) { const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex(), transparent: true, opacity: 0.7, depthWrite: false, color: 0xf4f9fc })); c.position.set((Rs() - 0.5) * w * 0.66, 0.7, 5.0 + Rs() * 3.2); g.add(c); caps.push({ c, ph: Rs() * 6.28, sp: 2 + Rs() * 3, s0: 1.2 + Rs() * 1.2 }); }
  const mist = []; if (!mob) for (let k = 0; k < 10; k++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex(), transparent: true, opacity: 0.3, depthWrite: false, color: 0xeef4f8 })); g.add(sp); mist.push({ sp, ph: k / 10, x: (Rs() - 0.5) * w * 0.7, z: 5 + Rs() * 3, s: 3 + Rs() * 3 }); }
  let T = 0; ups.push(dt => { T += dt;
    for (const q of caps) { const k = q.s0 * (0.75 + 0.35 * Math.sin(T * q.sp + q.ph)); q.c.scale.set(k * (1 + 0.2 * Math.sin(T * 1.7 + q.ph)), k * (0.7 + 0.4 * Math.abs(Math.sin(T * q.sp * 0.7 + q.ph))), 1); q.c.material.opacity = 0.45 + 0.3 * Math.sin(T * q.sp + q.ph * 2); }
    for (const q of mist) { const f = (T * 0.25 + q.ph) % 1; q.sp.position.set(q.x + Math.sin(T * 0.6 + q.ph * 9) * 0.6, 0.8 + f * 4, q.z + f * 2); q.sp.scale.setScalar(q.s * (0.6 + f)); q.sp.material.opacity = 0.32 * Math.sin(f * Math.PI); } });
}
/* лужа: неровное пятно с мягким краем (маска на канвасе), тёмная зеркальная вода с отражением неба, вокруг — мокрый темнее асфальт */
let PUDTEX = null;
function puddleTexs() {
  if (PUDTEX) return PUDTEX; PUDTEX = [];
  for (let v = 0; v < 4; v++) { const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), Rq = rng(311 + v * 17); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 15; i++) { const a = Rq() * 6.28, d = 6 + Rq() * 34, x = 64 + Math.cos(a) * d * 1.15, y = 64 + Math.sin(a) * d * 0.85, r = 8 + Rq() * 20, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    g.globalCompositeOperation = 'source-over'; const id = g.getImageData(0, 0, S, S), D = id.data; for (let i = 0; i < D.length; i += 4) { const t = Math.min(1, Math.max(0, (D[i] / 255 - 0.45) / 0.07)), a = t * t * (3 - 2 * t); D[i] = D[i + 1] = D[i + 2] = Math.round(a * 255); } g.putImageData(id, 0, 0);
    const h = document.createElement('canvas'); h.width = h.height = S; const hg = h.getContext('2d'); hg.fillStyle = '#000'; hg.fillRect(0, 0, S, S); hg.filter = 'blur(9px)'; hg.drawImage(c, -S * 0.12, -S * 0.12, S * 1.24, S * 1.24);
    const mk = cv => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; return t; }; PUDTEX.push({ w: mk(c), h: mk(h) }); }
  return PUDTEX;
}
function addPuddle(scene, x, y, z, sx, sz, rot, vi, tint) {
  const T = puddleTexs()[(vi | 0) & 3], col = tint || '#4a5660', glow = tint === '#2e7a44' ? 0x0c4a1e : 0x000000;
  const hm = new THREE.Mesh(new THREE.PlaneGeometry(sx * 1.25, sz * 1.25).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x000000, alphaMap: T.h, transparent: true, opacity: 0.42, roughness: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  const wm = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: col, emissive: glow, alphaMap: T.w, transparent: true, opacity: 0.86, roughness: 0.02, metalness: 0.3, envMapIntensity: 3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  for (const [m, dy] of [[hm, 0], [wm, 0.008]]) { m.position.set(x, y + dy, z); m.rotation.y = rot || 0; m.renderOrder = 2; m.receiveShadow = true; scene.add(m); }
}
/* ---------- сборка мира ---------- */
export function buildWorld(scene, M, opt) {
  LCTX = { list: [], dyn: opt.light ? ({ low: 0, med: 1, high: 3, ultra: 6 }[opt.light.q] || 0) : opt.mob ? 0 : 3, lamp: opt.light ? opt.light.lamp : ((M.weather || {}).tod === 'night' ? 1 : 0), halo: opt.light ? (opt.light.q === 'low' ? 0 : opt.light.halo) : 1 };
  const look = M.dirt ? Object.assign({}, M.look, { splat: 1, decid: M.look.decid != null ? M.look.decid : 0.45 }) : M.look, R = rng((M.seed | 0) + 77), H = heightFn(M), B = M.bounds, mob = opt.mob;
  const VC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }), FADE = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.24, depthWrite: false });
  // земля: сетка по карте + запас; рельеф по функции высоты
  const S = Math.max(B.x1 - B.x0, B.z1 - B.z0) + 90, cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2, seg = opt.vlow ? 90 : mob ? 130 : opt.med ? 180 : 250;   // «Среднее» — 180 (~65 тыс. треугольников земли вместо 125)   // ~1.2 м на клетку: крутые стенки оврагов без «ступенек»
  const g = new THREE.PlaneGeometry(S, S, seg, seg); g.rotateX(-Math.PI / 2); g.translate(cx, 0, cz);
  const p = g.attributes.position, col = [], g0 = C(look.ground[0]), g1 = C(look.ground[1]), g2 = C(look.ground[2]);
  // ручная карта (M.dirt): вытоптанный грунт у дорог, в лагере и на берегу, гравий во дворах построек, тень у стен
  const DET = !!M.dirt, SOL = DET ? M.obs.filter(o => o.h >= 0) : [], spA = DET ? new Float32Array(p.count * 2) : null;
  const edgeD = (o, x, z) => { if (o.w != null) { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), dx = x - o.x, dz = z - o.z, lx = dx * c + dz * s, lz = -dx * s + dz * c; return Math.hypot(Math.max(0, Math.abs(lx) - o.w / 2), Math.max(0, Math.abs(lz) - o.d / 2)); } return Math.max(0, Math.hypot(x - o.x, z - o.z) - o.r); };
  const GRAV = { hq: 3.2, shed: 1.8, booth: 1.8, busstop: 1.6, cont: 1.6, camo: 1.8, cpipes: 1.2, crates: 0.9, barrels: 0.8, block: 0.7 }, WEAR = { tent: 2.6, cabin: 2.6, truck: 2.4, wtower: 2.2, mast: 2.4, ruinwall: 2.2, bags: 1.3, hedge: 0.9 };
  const zoneAt = (x, z, dr) => {   // [грунт, гравий, тень, под кроной, ближе всего к объекту]
    let w = 0, gv = 0, ao = 1, can = 0, near = 1e9;
    if (dr < 4.4) w = Math.max(w, 0.9 * (1 - smooth((dr - 2.5) / 1.9)));
    for (const pl of (M.look && M.look.flatPl ? [] : M.plazas || [])) { const d = Math.hypot(pl.x - x, pl.z - z); if (d < pl.r) w = Math.max(w, 0.72 * (1 - smooth((d - pl.r * 0.45) / (pl.r * 0.55)))); }
    if (M.river) { const e = M.river.w / 2, d = H.riverD(x, z); if (d < e + 2.6) w = Math.max(w, 0.9 * (1 - smooth((d - e - 0.6) / 2))); }
    for (const o of SOL) {
      const d = edgeD(o, x, z); if (d < near) near = d; if (d > 5) continue;
      const f = o.t === 'forest' || o.t === 'cliff';
      if (f) { if (o.t === 'forest' && d < 0.5) can = Math.max(can, 1 - d / 0.5); continue; }
      if (GRAV[o.t] && d < GRAV[o.t]) gv = Math.max(gv, 1 - smooth((d - GRAV[o.t] * 0.55) / (GRAV[o.t] * 0.45)));
      if (WEAR[o.t] && d < WEAR[o.t]) w = Math.max(w, 0.95 * (1 - smooth((d - WEAR[o.t] * 0.5) / (WEAR[o.t] * 0.5))));
      if (o.h === 1 && d < 1.8) ao = Math.min(ao, 0.58 + 0.42 * smooth(d / 1.8));
    }
    return [w, gv, ao, can, near];
  };
  const dRoad = (x, z) => { let b = 1e9; if (M.noRoad) return b; for (const rt of M.routes || [M.path]) for (let i = 0; i < rt.length; i += 3) { const d = Math.hypot(rt[i].x - x, rt[i].z - z); if (d < b) b = d; } return b; };
  const SR = M.softRoads, srC = C((M.look && M.look.road) || '#7a6448'), srD = srC.clone().multiplyScalar(0.72);
  const SQ = (M.props || []).filter(d => d.k === 'square'), sqC = C('#7c6648'), sqD = C('#5e4c36'), sqS = C('#8e8676');
  const RK = M.river && M.river.kind, bankC = C({ water: '#6b604c', toxic: '#4c4a2c', ice: '#e8eff4' }[RK] || '#6b604c'), wetC = C({ water: '#3e3a30', toxic: '#5a6420', ice: '#b8c8d2' }[RK] || '#3e3a30');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = H.ground(x, z); p.setY(i, y);
    const n = 0.5 + 0.5 * Math.sin(x * 0.13 + z * 0.07) * Math.cos(z * 0.11 - x * 0.05), c = g0.clone().lerp(g1, n * 0.7).lerp(g2, Math.max(0, Math.min(1, (y - 1) / 6)) * 0.6);
    if (SR) { const sd = streetD(M, x, z); if (sd < SR + 3) { const nz2 = Math.sin(x * 0.9 + z * 0.5) * Math.sin(z * 0.7 - x * 0.35), k = smooth((SR + nz2 * Math.min(0.7, SR * 0.3) - sd) / Math.min(1.8, SR * 0.6));   // грунтовка: размытая обочина, темнее в колеях
      if (k > 0) { c.lerp(srC, k * 0.88); c.lerp(srD, k * Math.exp(-Math.pow((sd - SR * 0.36) / 0.45, 2)) * 0.5); } } }
    for (const d of SQ) { const dd = Math.hypot(x - d.x, z - d.z), nz = Math.sin(x * 1.7 + z * 0.9) * Math.sin(z * 1.3 - x * 0.6), k = smooth((d.r + 1 + nz * 1.6 - dd) / 3.5);   // утоптанная площадь: тёплая земля, темнее у центра (колея вокруг колодца), пятна камня
      if (d.streets && dd < d.streets) { const ks = smooth((3.4 + nz * 0.8 - streetD(M, x, z)) / 1.6) * smooth((d.streets - dd) / 6); if (ks > 0) c.lerp(sqC, ks * 0.85); }
      if (k > 0) { const ring = Math.exp(-Math.pow((dd - d.r * 0.55) / 1.6, 2)), st = 0.5 + 0.5 * Math.sin(x * 3.1) * Math.sin(z * 2.7); c.lerp(sqC, k * 0.9); c.lerp(sqD, k * ring * 0.45); if (dd < 2.8) c.lerp(sqS, (1 - dd / 2.8) * 0.7); else c.lerp(sqS, k * smooth((st - 0.75) / 0.2) * 0.35); } }
    if (RK) {   // берега: песок/галька, у воды — мокрая тёмная полоса, под водой — ил
      const d = H.riverD(x, z), e = M.river.w / 2;
      if (d < e + 4) { c.lerp(bankC, smooth((e + 4 - d) / 2.5) * 0.75); if (y < WL + 0.35) c.lerp(wetC, smooth((WL + 0.35 - y) / 0.4) * 0.8); }
    }
    if (M.ravines && M.ravines.length) { const k = H.ravAt(x, z); if (k.s > 0.02) { c.lerp(ravWall(k.rv.kind, y, x + z), Math.min(1, k.s * 1.25) * 0.9); if (k.rv.kind === 'lava' && k.s > 0.7) c.lerp(C('#d24a1c'), (k.s - 0.7) * 2.6); } }   // низ стенок разлома раскалён
    if ((M.mount || M.rocky) && y > 2) { const k = smooth((y - 2) / 7); c.lerp(C(look.rock ? look.rock[y > 9 ? 1 : 0] : y > 14 ? '#77746a' : '#6c6858'), k * 0.8); if (y > 9 && !look.strata) c.multiplyScalar(0.85 + 0.3 * Math.abs(Math.sin(x * 0.5 + z * 0.8))); if (look.strata) c.multiplyScalar(0.84 + 0.16 * Math.sin(y * 2.3) + 0.05 * Math.sin(y * 7.1)); }   // look.rock — цвет камня, strata — слоистые полосы   // гора: выше — голый камень
    if (DET) { const Z = zoneAt(x, z, dRoad(x, z)); spA[i * 2] = Z[0]; spA[i * 2 + 1] = Z[1]; c.multiplyScalar(Z[2] * (1 - Z[3] * 0.22)); }
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  if (DET) g.setAttribute('rzSp', new THREE.BufferAttribute(spA, 2));
  const gm = new THREE.MeshStandardMaterial({ map: opt.groundTex, vertexColors: true, roughness: 0.96 });
  const ground = new THREE.Mesh(g, gm);
  if (opt.groundTex) opt.groundTex.repeat.set(S / 14, S / 14);
  if (opt.decorate) { opt.decorate('ground', gm, look); opt.decorate('obj', VC, look); }   // фото-текстуры (js/gfx3d.js)
  ground.receiveShadow = true; scene.add(ground);
  if (!M.noRoad) buildRoads(scene, M, H, look, opt.roadTex, opt.decorate);
  // объекты: высокие — отдельно (могут становиться полупрозрачными), низкие — склеены в одну сетку
  const tall = [], low = new Parts();
  // река: гладь (вода / лёд / кислота) с течением, берега, мосты там, где её пересекает дорога
  const upRiver = M.river ? buildRiver(scene, M, H, VC, rng((M.seed | 0) + 191), mob, tall) : null;
  if (!M.river && H.decks && H.decks.length) for (const d of H.decks) {   // мосты без реки (висячие через пропасть)
    const L = 2 * d.half + 1.2, { P: BP } = buildBridge(d.st || 'rope', L, 2 * d.ww, d.span, Math.min(d.e1, d.e2), rng(((M.seed | 0) + d.half * 7) | 0), M.region === 7), m = BP.mesh(VC); if (!m) continue;
    m.castShadow = !mob; m.receiveShadow = true; const g = new THREE.Group(); g.add(m); m.rotation.z = Math.atan2(d.e1 - d.e2, 2 * d.half); g.position.set(d.bb.x, (d.e1 + d.e2) / 2, d.bb.z); g.rotation.y = -Math.atan2(d.uz, d.ux); scene.add(g); }
  for (const d of M.props || []) {   // лужи: проп-лужа и лужи на мостовой
    if (d.k === 'puddle') { const r = d.r || 1.5; addPuddle(scene, d.x, H(d.x, d.z) + 0.12, d.z, r * 2.8, r * 1.9, -(d.a || 0), ((d.x * 7) | 0) & 3, d.col && d.col !== '#1e2a30' ? d.col : null); }
    if (d.k === 'pavers' && d.puddles) { const Rq = rng(((d.x * 13 + d.z * 5) | 0) + 41), c = Math.cos(d.a || 0), s = Math.sin(d.a || 0), w = d.w || 10, dd = d.d || 4;
      for (let k = 0; k < 5; k++) { const lx = (Rq() - 0.5) * w * 0.75, lz = (Rq() - 0.5) * dd * 0.6, x = d.x + lx * c - lz * s, z = d.z + lx * s + lz * c; addPuddle(scene, x, H(x, z) + 0.18, z, 1.8 + Rq() * 2.4, 1.2 + Rq() * 1.4, Rq() * 3, k); } } }
  const ravUps = buildRavines(scene, M, H, VC, rng((M.seed | 0) + 313), mob);
  buildTunnels(scene, M, H, VC, tall, look, rng((M.seed | 0) + 541));
  let tAcc = 0;
  let upGrassRef = null, gateRef = null, millRef = null, hillRef = null;
  const spin = [], flowT = [], fireUps = [];
  if (M.river && M.obs.some(o => o.t === 'damwall' && o.spill)) buildSpillFoam(scene, M, flowT);   // крутящиеся детали (мельничное колесо), бегущая вода (текстуры потока)
  const update = (upRiver || ravUps.length || M.dirt) ? dt => { tAcc += dt; NIGHT_TIME.value = tAcc; if (upRiver) upRiver(dt); for (const u of ravUps) u(dt, tAcc); if (upGrassRef) upGrassRef(dt); for (const s of spin) s.m.rotation.x += dt * s.k; for (const t of flowT) t.offset.y += dt * 1.4; for (const f of fireUps) f(dt); } : null;
  const ENV = opt.env ? envPrep(opt.env) : null, EB = ENV ? new EnvBatch(ENV) : null;
  for (const o of M.obs) {
    if (o.h < 0 && o.t !== 'fence') continue;   // вода — это русло реки, а не модель (забор-сетка — модель)
    let y = Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => H(o.x + a * 1.5, o.z + b * 1.5))) - 0.05;
    if (o.h === 1 && o.w != null && o.w * o.d > 6 && !['fence', 'palisade', 'woodfence', 'ironfence', 'fwall', 'bigwall', 'rampart', 'bastion', 'basewall', 'dugout', 'quay', 'mole'].includes(o.t)) {   // постройка на склоне: опускаем по низшей точке основания (не висит краем), но не глубже 1,2 м
      const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0); let lo = y; for (const [a2, b2] of [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5], [0, -.5], [0, .5], [-.5, 0], [.5, 0]]) { const lx = a2 * o.w, lz = b2 * o.d; lo = Math.min(lo, H(o.x + lx * c - lz * s, o.z + lx * s + lz * c) - 0.05); } y = Math.max(lo, y - 1.2); }
    if (o.float) y = WL - o.float; if (o.y0 != null) y = o.y0;   // на воде (осадка) / задана высота (набережная)
    if (o.t === 'damwall') { if (M._damY == null) M._damY = Math.min(...M.obs.filter(q => q.t === 'damwall').map(q => H(q.x, q.z))); y = M._damY - 0.05; }   // плотина — одной высотой (цоколь уходит в землю)
    const ang = o.w != null ? -(o.a || 0) : 0;   // поворот в правилах (x,z) -> вокруг Y в three
    // реалистичные модели (Poly Haven): низкие укрытия и скалы вне снега
    if (EB && !o.h && envCover(EB, o, y, ang, rng((o.v || 1) * 53 + 11), M.region)) continue;
    if (ENV && (o.t === 'cliff' && look.weather !== 'snow' || o.t === 'icecliff' && o.scan) && !M.rocky) { const g = envCliff(ENV, o, y, rng((o.v || 1) * 59 + 3), o.t === 'icecliff');   /* icecliff scan — сканы валунов под снегом */ if (g) { scene.add(g); for (const m of g.children) tall.push({ m, box: new THREE.Box3().setFromObject(m) }); continue; } }
    if (o.t === 'mount') continue;   // гора — это рельеф земли
    if (o.t === 'gate') { gateRef = buildGate(scene, o, y, ang, VC); continue; }
    if (o.t === 'millhill') { hillRef = buildMillHill(scene, o, y, VC, rng((o.v || 1) * 71 + 5), look, M, flowT, mob); tall.push({ m: hillRef.m, box: new THREE.Box3().setFromObject(hillRef.m) }); continue; }   // ворота, которые ломают выстрелами (правила: боец fx 'gate')
    if (ENV && o.t === 'forest' && (look.weather !== 'snow' || vegTree(look, ENV))) { const ms = envForest(ENV, o, y, rng((o.v || 1) * 31 + 7), look, mob); if (ms) { for (const m of ms) { scene.add(m); tall.push({ m, box: new THREE.Box3().setFromObject(m) }); } continue; } }
    const { P, height } = buildObstacle(o, rng((o.v || 1) * 31 + 7), look);
    if (o.t === 'damwall' && o.spill) buildSpill(scene, o, y, ang, flowT, fireUps, mob);
    if (!o.h || o.t === 'fence' || o.t === 'palisade') { for (const gg of P.g) { gg.applyMatrix4(new THREE.Matrix4().makeRotationY(ang).setPosition(o.x, y, o.z)); low.g.push(gg); } continue; }
    const m = P.mesh(VC); if (!m) continue;
    m.position.set(o.x, y, o.z); m.rotation.y = ang; m.updateMatrixWorld(true);
    scene.add(m);
    if (height > 3) { const box = new THREE.Box3().setFromObject(m); tall.push({ m, box }); }
    if (o.t === 'mill') millRef = { m, o, y };
    if (o.t === 'campfire' && !opt.vlow) fireUps.push(addFire(scene, o.x, y + 0.15, o.z, 0.34, mob, 5, true));
    if (o.beam) NIGHT_BEAMS.push({ o, y });
    if (o.hearth && !opt.vlow) { const c = Math.cos(o.a || 0), s2 = Math.sin(o.a || 0), lx = -o.w * 0.12, lz = o.d * 0.2; fireUps.push(addFire(scene, o.x + lx * c - lz * s2, y + 0.95, o.z + lx * s2 + lz * c, 0.32, mob, 7, true)); }   // горн кузницы
    if (o.fire && !opt.vlow) { const fx = o.t === 'platetruck' ? 0.3 : -0.2, c = Math.cos(o.a || 0), s2 = Math.sin(o.a || 0), L2 = (o.w || 4) * fx; fireUps.push(addFire(scene, o.x + c * L2, y + 1.4, o.z + s2 * L2, 1.6, mob, (o.x * 13 + o.z * 7) | 0));
      if (o.t === 'platetruck') fireUps.push(addFire(scene, o.x - c * L2, y + 1.6, o.z - s2 * L2, 1.1, mob, (o.x * 5 + o.z * 11) | 0)); }   // горящая техника
    if (o.t === 'vat' && (o.mon || o.pink) && !o.broken && !o.fall) m.add(vatLiquid(o));   // существо видно сквозь жидкость
    if (o.t === 'galley' && o.smoke && !opt.vlow) { const c = Math.cos(o.a || 0), s2 = Math.sin(o.a || 0), lx = o.w / 2 - 1.2, lz = -o.d * 0.15; fireUps.push(addFire(scene, o.x + lx * c - lz * s2, y + 6.1, o.z + lx * s2 + lz * c, 0.1, mob, (o.x * 3) | 0)); }   // дым из трубы камбуза
    if (o.t === 'camo' && CAMO_LAST) { m.add(camoNet(CAMO_LAST, mob)); CAMO_LAST = null; }   // сквозная маскировочная сеть
  }
  if (M.rocky && M.terrain && !opt.vlow) {   // скальная карта: гранитные глыбы на грядах (как на картинке перевала)
    const RG = rng((M.seed | 0) + 457), P = new Parts(), gh = H.ground || H, GC = look.rock ? [look.rock[0], look.rock[1], '#7a3e2e', '#a0624a'] : ['#8e8b80', '#7d7a70', '#9a978b', '#86837a'];
    for (const hl of M.terrain.hills) { const k = Math.round(hl.r / (mob || opt.lite ? 4 : 2.6));
      for (let i = 0; i < k; i++) { const a = RG() * 6.28, dd = Math.sqrt(RG()) * hl.r * 0.75, x = hl.x + Math.cos(a) * dd, z = hl.z + Math.sin(a) * dd, sz = hl.r * (0.18 + RG() * 0.22);
        if ((M.routes || [M.path]).some(rt => rt.some(p => Math.hypot(p.x - x, p.z - z) < sz + 3))) continue;
        if (M.obs.some(o => !/forest|cliff|rocks|mount/.test(o.t) && Math.hypot(o.x - x, o.z - z) < sz + (o.w ? Math.hypot(o.w, o.d) / 2 : o.r || 1) + 1.5)) continue;   // не на постройки
        if ((M.terrain.plates || []).some(pl => Math.hypot(pl.x - x, pl.z - z) < pl.r + sz * 0.5)) continue;   // уступы с лагерями — ровные
        P.rock(RG, sz * (1 + RG() * 0.5), sz * (0.7 + RG() * 0.5), sz, x, gh(x, z) + sz * 0.15, z, GC[(RG() * 4) | 0], RG() < 0.3, 3); } }
    const gm = P.mesh(VC); if (gm) { gm.castShadow = !mob; gm.receiveShadow = true; scene.add(gm); }
  }
  if (M.mount && !opt.vlow) {   // гора: сосны по склонам и скальные выступы
    const MT = M.mount, RG = rng((M.seed | 0) + 733), P = new Parts(), nP = mob || opt.lite ? 26 : 48, nR = mob || opt.lite ? 10 : 18, gh = H.ground || H;
    const at = (d, u) => [MT.o[0] + MT.dir[0] * d - MT.dir[1] * u, MT.o[1] + MT.dir[1] * d + MT.dir[0] * u];
    for (let k = 0; k < nR; k++) { const [x, z] = at(4 + RG() * 22, -70 + RG() * 140), y = gh(x, z); if (y < 3) continue; const sc = 1.6 + RG() * 2.4;
      P.rock(RG, sc * 1.4, sc * 0.9, sc, x, y - 0.6, z, RG() < 0.5 ? '#7a766a' : '#6a665a', RG() < 0.4, 2); }
    for (let k = 0; k < nP; k++) { const [x, z] = at(2 + RG() * 26, -70 + RG() * 140), y = gh(x, z); if (y < 1.5 || y > 24) continue; const h = 6 + RG() * 6;
      P.pine(RG, x, y - 0.3, z, h, h * 0.26, RG() < 0.5 ? '#36432a' : '#3d4a2c', '#46532f', false); }
    const mm = P.mesh(VC); if (mm) { mm.castShadow = !mob; mm.receiveShadow = true; scene.add(mm); }
  }
  if (millRef) buildMillWheel(scene, millRef, hillRef, H, VC, spin, flowT, mob);
  // ручная карта: кусты у рощ и заборов, трава пучками там, где не вытоптано
  let upGrass = null;
  if (DET) {
    const RG = rng((M.seed | 0) + 911), bushes = new Parts(), SNW = look.weather === 'snow', nB = opt.vlow || SNW || look.noGrass ? 0 : opt.lite ? 14 : 30;   // в снегу — ни кустов, ни травы
    for (let t = 0, k = 0; t < nB * 6 && k < nB; t++) {
      const x = B.x0 - 4 + RG() * (B.x1 - B.x0 + 8), z = B.z0 - 4 + RG() * (B.z1 - B.z0 + 8), dr = dRoad(x, z); if (dr < 4.5) continue;
      const Z = zoneAt(x, z, dr); if (Z[0] > 0.3 || Z[1] > 0.2 || Z[4] < 0.8) continue;
      if (M.river && H.riverD(x, z) < M.river.w / 2 + 1.2) continue;
      if (Z[4] > 3.5) continue;   // кусты — у опушек, построек и заборов
      if (EB && EB.has('veg_bush')) { EB.decor = mob; EB.add('veg_bush', new THREE.Matrix4().makeTranslation(x, H(x, z) - 0.08, z), 0, 0, 0, RG() * 6.28, (1.1 + RG() * 0.8) / ENV.veg_bush.size.y); EB.decor = false; }
      else bush(bushes, RG, x, H(x, z) - 0.1, z, 0.7 + RG() * 0.6); k++;
    }
    const bm = bushes.mesh(VC); if (bm) { bm.castShadow = !mob; scene.add(bm); }
    /* 2026-12-18: ручная карта с M.scrub — осенние кусты по всему полю (одним InstancedMesh; не у дорог и не вплотную к укрытиям; ниже пояса — обзор не закрывают) */
    const SB0 = vegShrub(look, ENV); if (M.scrub && EB && SB0 && !opt.vlow && (!SNW || look.shrub)) { const RS = rng((M.seed | 0) + 1717), nS = Math.round(M.scrub * (opt.lite ? 0.5 : 1));
      for (let t = 0, k = 0; t < nS * 8 && k < nS; t++) { const x = B.x0 + RS() * (B.x1 - B.x0), z = B.z0 + RS() * (B.z1 - B.z0), dr = dRoad(x, z); if (dr < 3.2) continue;
        const Z = zoneAt(x, z, dr); if (Z[0] > 0.3 || Z[4] < 1.6) continue; if (M.river && H.riverD(x, z) < M.river.w / 2 + 1) continue;
        const SK = (mob || opt.lite) && ENV[SB0 + '_lo'] ? SB0 + '_lo' : SB0; EB.decor = mob; EB.add(SK, new THREE.Matrix4().makeTranslation(x, H(x, z) - 0.05, z), 0, 0, 0, RS() * 6.28, (() => { const w = (1.6 + RS() * 1.0) / ENV[SK].size.x; return { x: w, y: w * 2.2, z: w * 1.3 }; })()); EB.decor = false; k++; } }   /* модель плоская — вытягиваем вверх, ~1,2 м высоты */
    upGrassRef = null;
    const nG = opt.vlow || SNW || look.noGrass ? 0 : opt.lite ? (mob ? 1800 : 3000) : mob ? 4500 : opt.med ? 8000 : 14000;
    upGrass = buildGrass(scene, nG, () => {
      const x = B.x0 - 6 + RG() * (B.x1 - B.x0 + 12), z = B.z0 - 6 + RG() * (B.z1 - B.z0 + 12), dr = dRoad(x, z); if (dr < 3.0) return null;
      const nz = 0.5 + 0.5 * Math.sin(x * 0.21 + Math.cos(z * 0.17) * 2) * Math.cos(z * 0.19 - x * 0.07); if (RG() > 0.25 + nz * 0.9) return null;   // заросли пятнами
      const Z = zoneAt(x, z, dr); if (Z[4] < 0.35) return null; const wear = Z[0] + Z[1] * 1.5; if (wear > 0.55 || RG() < wear * 1.4) return null;
      if (M.river && H.riverD(x, z) < M.river.w / 2 + 0.5) return null;
      if (paveAt(M, x, z, 0.3)) return null;
      return { x, y: H(x, z) - 0.02, z, k: 1 - wear * 0.6, dry: RG() < 0.18 };
    }, RG);
    upGrassRef = upGrass;
  }
  // камыш по берегам реки (только вид): пучками, не у мостов и дорог
  if (EB && EB.has('veg_reeds') && M.river && M.river.kind === 'water' && look.weather !== 'snow' && !opt.vlow) {
    const RR = rng((M.seed | 0) + 433), RL = M.river.line, rts = M.routes || [M.path], nR = opt.lite ? 10 : mob ? 16 : 26, hs = 1.7 / ENV.veg_reeds.size.y;
    const nearRt = (x, z) => rts.some(rt => { for (let i = 0; i < rt.length; i += 2) if (Math.hypot(rt[i].x - x, rt[i].z - z) < 4.5) return true; return false; });
    EB.decor = true;
    for (let t = 0, k = 0; t < nR * 5 && k < nR; t++) {
      const i = 1 + ((RR() * (RL.length - 2)) | 0), a = RL[i - 1], b = RL[i + 1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, sd = RR() < 0.5 ? -1 : 1, off = M.river.w / 2 + 0.1 + RR() * 1.1;
      const x = RL[i].x - dz / l * off * sd, z = RL[i].z + dx / l * off * sd;
      if (x < B.x0 - 8 || x > B.x1 + 8 || z < B.z0 - 8 || z > B.z1 + 8 || nearRt(x, z)) continue;
      const n = 1 + ((RR() * 2) | 0);
      for (let j = 0; j < n; j++) { const jx = x + dx / l * j * 1.3, jz = z + dz / l * j * 1.3; EB.add('veg_reeds', new THREE.Matrix4().makeTranslation(jx, H(jx, jz) - 0.1, jz), 0, 0, 0, RR() * 6.28, hs * (0.75 + RR() * 0.5)); }
      k++;
    }
    EB.decor = false;
  }
  const lm = low.mesh(VC); if (lm) scene.add(lm);
  if (EB) { if (!opt.vlow) envDecor(EB, M, H, rng((M.seed | 0) + 777), !!opt.lite); EB.flush(scene); }   // «Очень низкое» — без декора
  if (M.surge && M.surge.fence) { const fm = buildFence(M, H, mob).mesh(VC); if (fm) { fm.receiveShadow = false; scene.add(fm); } }
  // декор: старт (вертолётная площадка) и финиш (ворота базы со знамёнами)
  for (const d of M.deco || []) {
    const P = new Parts();
    if (d.k === 'pad') { P.box(10, 0.15, 10, 0, 0, 0, '#3a3c40'); P.box(8.6, 0.02, 0.4, 0, 0.15, -4, '#d8d4c8'); P.box(8.6, 0.02, 0.4, 0, 0.15, 4, '#d8d4c8'); P.box(0.4, 0.02, 8.6, -4, 0.15, 0, '#d8d4c8'); P.box(0.4, 0.02, 8.6, 4, 0.15, 0, '#d8d4c8'); P.box(0.9, 0.02, 4.2, -1.3, 0.16, 0, '#d8d4c8'); P.box(0.9, 0.02, 4.2, 1.3, 0.16, 0, '#d8d4c8'); P.box(2.6, 0.02, 0.8, 0, 0.16, 0, '#d8d4c8'); }
    if (d.k === 'gate') { for (const s of [-1, 1]) { P.box(1.8, 6, 1.8, 0, 0, s * 4.6, '#2a2c30'); P.box(0.06, 3.2, 1.2, -0.95, 2, s * 4.6, '#9c1f1f'); } P.box(1.4, 0.9, 11, 0, 5.6, 0, '#2a2c30'); }
    const m = P.mesh(VC); if (!m) continue; m.position.set(d.x, H(d.x, d.z) + 0.02, d.z); m.rotation.y = -(d.a || 0); scene.add(m);
  }
  // мелочи ручных карт (только вид): шлагбаумы, фонари, щиты, бочки
  if (M.props && M.props.length) { const PP = new Parts();
    for (const d of M.props) { const P = new Parts(), y = H(d.x, d.z) - 0.03;
      if (d.k === 'barrier') { P.use('concrete'); P.box(0.7, 1.0, 0.7, 0, 0, 0, '#8a867e'); P.use('metal'); P.box(0.3, 0.3, 0.3, 0, 1.0, 0, '#2a2c30');
        if (d.up) for (let k = 0; k < 8; k++) P.box(0.14, 0.7, 0.14, 0.05, 1.2 + k * 0.7, 0, k % 2 ? '#e8e4dc' : '#b8262a');   // поднят — проезд открыт
        else for (let k = 0; k < 8; k++) P.box(0.7, 0.14, 0.14, 0.45 + k * 0.7, 1.12, 0, k % 2 ? '#e8e4dc' : '#b8262a');
        P.box(0.2, 0.9, 0.2, 6.1, 0, 0, '#3a3c40'); }
      else if (d.k === 'garland') {   // гирлянда: провисший провод с цветными лампочками; с posts — на деревянных столбах
        const w = d.w || 6, h = d.h || 3, sag = d.sag != null ? d.sag : Math.min(0.9, w * 0.08), y0 = h, Y = t => y0 - sag * 4 * t * (1 - t), n = Math.max(3, Math.round(w / 0.45));
        if (d.posts) { P.use('wood'); for (const s2 of [-1, 1]) P.cyl(0.08, h + 0.25, s2 * w / 2, 0, 0, '#4a3826', 6); }
        P.use('rubber'); for (let k = 0; k < 8; k++) { const t0 = k / 8, t1 = (k + 1) / 8; P.beam([-w / 2 + t0 * w, Y(t0), 0], [-w / 2 + t1 * w, Y(t1), 0], 0.025, '#1e1e1c'); }
        P.use(null); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; P.box(0.09, 0.13, 0.09, -w / 2 + t * w, Y(t) - 0.08, 0, XBULB[(k + ((d.x * 3) | 0)) % 5]); } }
      else if (d.k === 'xlamp') {   // чугунный фонарь: столб, два фонаря на кронштейне, еловый венок с красным бантом
        P.use('metal'); P.cyl(0.24, 0.5, 0, 0, 0, '#26282c', 10, 0.16); P.cyl(0.08, 3.5, 0, 0.5, 0, '#2a2c30', 8, 0.11); P.box(1.4, 0.07, 0.07, 0, 4.0, 0, '#2a2c30');
        for (const s2 of [-1, 1]) { P.cyl(0.12, 0.25, s2 * 0.62, 3.35, 0, '#26282c', 6, 0.06); P.box(0.26, 0.38, 0.26, s2 * 0.62, 3.6, 0, '#ffd890'); P.add(new THREE.ConeGeometry(0.24, 0.28, 6), '#26282c', s2 * 0.62, 4.12, 0); }
        P.cyl(0.05, 0.3, 0, 4.07, 0, '#26282c', 6); P.use('foliage'); P.add(new THREE.TorusGeometry(0.34, 0.12, 6, 14), '#2f5a3c', 0, 2.4, 0.14, 0, 0, 0);
        P.use('canvas'); for (const s2 of [-1, 1]) P.add(new THREE.BoxGeometry(0.22, 0.12, 0.05), '#c8262a', s2 * 0.12, 2.12, 0.22, 0, 0, s2 * 0.5); P.box(0.06, 0.32, 0.04, 0.05, 1.8, 0.22, '#c8262a'); }
      else if (d.k === 'gifts') xGifts(P, rng(((d.x * 11 + d.z * 5) | 0) + 9), 0, 0, d.r || 1.1, d.n || 5);
      else if (d.k === 'snowballs') xBalls(P, 0, 0, d.n || 3);
      else if (d.k === 'lamp') { P.use('metal'); P.cyl(0.09, 5.2, 0, 0, 0, '#3a3c40', 8); P.box(1.1, 0.08, 0.08, 0.5, 5.1, 0, '#3a3c40'); P.box(0.5, 0.16, 0.3, 1.0, 4.95, 0, '#2a2c30'); P.box(0.42, 0.04, 0.22, 1.0, 4.93, 0, '#ffe8b0'); }
      else if (d.k === 'sign') { P.use('wood'); for (const s2 of [-1, 1]) P.box(0.12, 1.8, 0.12, 0, 0, s2 * 0.9, '#4a3a28'); P.use('metal'); P.box(0.06, 1.0, 2.2, 0, 1.2, 0, '#e8e0c8'); P.box(0.07, 0.24, 2.2, 0, 1.95, 0, '#b8262a'); P.box(0.07, 0.1, 1.6, 0, 1.55, 0, '#2a2c30'); P.box(0.07, 0.1, 1.2, 0, 1.38, -0.2, '#2a2c30'); }
      else if (d.k === 'lot' || d.k === 'square') continue;
      else if (d.k === 'wheat') { const wm = wheatField(d.w || 20, d.d || 14, mob); wm.position.set(d.x, y, d.z); wm.rotation.y = -(d.a || 0); scene.add(wm); continue; }
      else if (d.k === 'hive') { P.use('wood'); for (const [a2, b2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.box(0.06, 0.4, 0.06, a2 * 0.28, 0, b2 * 0.22, '#4a3a28');
        for (let k = 0; k < 2; k++) { P.box(0.7, 0.42, 0.56, 0, 0.4 + k * 0.44, 0, k ? '#d8a446' : '#c8943c'); P.box(0.72, 0.04, 0.58, 0, 0.4 + k * 0.44 + 0.4, 0, '#9a7030'); }
        P.box(0.84, 0.1, 0.7, 0, 1.3, 0, '#8a8a84'); P.box(0.16, 0.05, 0.02, 0, 0.45, 0.29, '#2a2018'); }
      else if (d.k === 'cow') { const W2 = '#ece4d6', Br = '#8a4a2a', Rc = rng(((d.x * 13 + d.z * 7) | 0) + 3); P.use('canvas');
        P.add(new THREE.SphereGeometry(0.5, 14, 10).scale(1.75, 0.9, 0.78), W2, 0, 1.05, 0);   // туловище
        for (let k = 0; k < 4; k++) { const a = Rc() * 6.28, e = (Rc() - 0.5) * 1.2; P.add(new THREE.SphereGeometry(0.3 + Rc() * 0.12, 9, 6).scale(1.3, 0.8, 0.5), Br, e, 1.05 + Math.sin(a) * 0.28, Math.cos(a) > 0 ? 0.2 : -0.2); }   // пятна
        for (const [x, z] of [[0.55, 0.2], [0.55, -0.2], [-0.6, 0.2], [-0.6, -0.2]]) { P.add(new THREE.CylinderGeometry(0.09, 0.07, 0.72, 7), W2, x, 0.36, z); P.add(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 7), '#2a2420', x, 0.05, z); }
        P.add(new THREE.SphereGeometry(0.18, 9, 6).scale(1, 0.7, 0.9), '#e8b0a8', -0.15, 0.62, 0);   // вымя
        P.add(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 9), W2, 0.95, 1.2, 0, 0, 0, -0.9);   // шея
        P.add(new THREE.SphereGeometry(0.26, 10, 7).scale(1.4, 1, 0.9), Br, 1.25, 1.2, 0); P.add(new THREE.SphereGeometry(0.17, 9, 6).scale(1, 0.8, 1.1), '#d8a8a0', 1.55, 1.12, 0);   // голова, морда
        for (const s2 of [-1, 1]) { P.add(new THREE.ConeGeometry(0.04, 0.22, 5), '#e8e0c8', 1.18, 1.44, s2 * 0.16, 0, s2 * 0.6, 0); P.add(new THREE.SphereGeometry(0.1, 6, 4).scale(0.6, 0.4, 1.3), Br, 1.12, 1.3, s2 * 0.3); }
        P.add(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 5), W2, -0.92, 0.78, 0, 0, 0, 0.2); }
      else if (d.k === 'garden') { const Rg = rng(((d.x * 5) | 0) + 13); P.use('foliage');
        for (let rI = 0; rI < Math.floor(d.d / 0.9); rI++) { const z = -d.d / 2 + 0.5 + rI * 0.9; P.box(d.w - 0.8, 0.12, 0.5, 0, 0, z, '#4a3a28');
          for (let x = -d.w / 2 + 0.7; x < d.w / 2 - 0.5; x += 0.45) P.rock(Rg, 0.22 + Rg() * 0.08, 0.16 + Rg() * 0.1, 0.22, x, 0.22, z, ['#4e7a2a', '#5e8a30', '#3e6a24'][(Rg() * 3) | 0], false, 1); }
        for (let k = 0; k < 9; k++) { const x = -d.w / 2 + 0.6 + Rg() * (d.w - 1.2), z = d.d / 2 - 0.4 - Rg() * 1.2, h = 1.5 + Rg() * 0.6; P.cyl(0.04, h, x, 0, z, '#4a6a24', 5);
          P.add(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12), '#e8b818', x, h, z + 0.05, 0, 1.2, 0); P.add(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 10), '#4a2a14', x, h, z + 0.08, 0, 1.2, 0); P.rock(Rg, 0.2, 0.06, 0.14, x + 0.15, h * 0.6, z, '#4e7a2a', false, 1); } }
      else if (d.k === 'wire') { const L = d.w || 6, Rw = rng(((d.x * 7) | 0) + 3); P.use('wood');   // колючая проволока: крестовины из кольев + спираль
        for (let x = -L / 2; x <= L / 2 + 0.01; x += 2.4) { P.beam([x - 0.35, 0, -0.3], [x + 0.2, 1.25, 0.15], 0.06, '#5a4430'); P.beam([x + 0.35, 0, -0.3], [x - 0.2, 1.25, 0.15], 0.06, '#4e3a28'); }
        const pts = []; for (let t = 0; t <= L * 5; t++) { const a = t / 5 * Math.PI * 2 * 0.55, x = -L / 2 + t / 5; pts.push(new THREE.Vector3(x, 0.55 + Math.sin(a) * 0.42 + (Rw() - 0.5) * 0.04, Math.cos(a) * 0.42)); }
        P.use('metal'); P.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, mob ? 0.02 : 0.014, 3, false), '#5a5650');
        P.add(new THREE.BoxGeometry(L, 0.015, 0.015), '#4a4640', 0, 1.15, 0.05); P.add(new THREE.BoxGeometry(L, 0.015, 0.015), '#4a4640', 0, 0.85, 0.1); }
      else if (d.k === 'ropefence') { const L = d.w || 5; P.use('wood'); const nP = Math.max(2, Math.round(L / 2.4));   // ограждение минного поля: колышки и провисшая верёвка
        for (let k = 0; k <= nP; k++) P.add(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6), '#6a5236', -L / 2 + k * L / nP, 0.5, 0, 0, (k % 2 - 0.5) * 0.12, 0);
        P.use('canvas'); for (let k = 0; k < nP; k++) { const x0 = -L / 2 + k * L / nP, x1 = x0 + L / nP, pts = []; for (let t = 0; t <= 8; t++) { const f = t / 8; pts.push(new THREE.Vector3(x0 + (x1 - x0) * f, 0.92 - Math.sin(f * Math.PI) * 0.18, 0)); }
          P.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.025, 4, false), '#b8a070'); } }
      else if (d.k === 'minesign') { P.use('wood'); P.box(0.08, 1.2, 0.08, 0, 0, 0, '#5a4430'); P.use('metal'); P.box(0.55, 0.5, 0.03, 0, 0.95, 0.05, '#8a2a20'); P.box(0.18, 0.16, 0.035, 0, 1.24, 0.05, '#e8e0c8'); P.box(0.3, 0.05, 0.035, 0, 1.08, 0.05, '#e8e0c8'); P.add(new THREE.BoxGeometry(0.34, 0.04, 0.035), '#e8e0c8', 0, 1.02, 0.05, 0, 0, 0.6); P.add(new THREE.BoxGeometry(0.34, 0.04, 0.035), '#e8e0c8', 0, 1.02, 0.05, 0, 0, -0.6); }
      else if (d.k === 'wflag') { P.use('wood'); P.cyl(0.02, 1.1, 0, 0, 0, '#c8b890', 5); P.use('canvas'); const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.42, 0.13); sh.lineTo(0, 0.26); sh.lineTo(0, 0); P.add(new THREE.ShapeGeometry(sh), '#f0ece0', 0.02, 0.8, 0); }
      else if (d.k === 'crater') { const r = d.r || 1.8, Rc = rng(((d.x * 13) | 0) + 5); P.use('rock'); P.cyl(r * 0.9, 0.03, 0, 0.0, 0, '#5e4c38', 18); P.cyl(r * 0.55, 0.04, 0, 0.0, 0, '#46382a', 14);
        for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28 + Rc() * 0.2; P.rock(Rc, 0.5 + Rc() * 0.4, 0.09 + Rc() * 0.08, 0.4, Math.cos(a) * r, 0.0, Math.sin(a) * r, Rc() < 0.5 ? '#86704e' : '#7a6646', false, 1); } }
      else if (d.k === 'lantern') { P.use('wood'); P.box(0.12, 2.1, 0.12, 0, 0, 0, '#4a3826'); P.box(0.5, 0.08, 0.08, 0.2, 2.0, 0, '#4a3826'); P.use('metal'); P.box(0.24, 0.34, 0.24, 0.4, 1.62, 0, '#2a2622'); P.box(0.17, 0.24, 0.17, 0.4, 1.66, 0, '#ffd27a'); }
      else if (d.k === 'laundry') { P.use('wood'); for (const s2 of [-1, 1]) P.box(0.1, 2.0, 0.1, s2 * 2, 0, 0, '#5a4430'); P.use('metal'); P.box(4, 0.02, 0.02, 0, 1.92, 0, '#3a3a38'); P.use('canvas');
        for (let k = 0; k < 5; k++) P.add(new THREE.BoxGeometry(0.5 + (k % 2) * 0.2, 0.6 + (k % 3) * 0.15, 0.02), ['#e8e4da', '#c8d0d8', '#d8c8b0', '#eeeae0', '#b8a890'][k], -1.5 + k * 0.75, 1.55 - (k % 3) * 0.07, 0, 0, 0, (k - 2) * 0.03); }
      else if (d.k === 'canopy') { const W2 = d.w / 2, D2 = d.d / 2, h = 4.6, Rc = rng(((d.x * 11) | 0) + 9);   // навес: квадратные колонны с красными поясами, толстый карниз в полосу, светильники снизу, ржавые потёки, мох и свисающая лоза
        P.use('concrete'); for (const [a2, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = a2 * (W2 - 0.9), z = b2 * (D2 - 0.9); P.box(0.45, h, 0.45, x, 0, z, '#c8c0b0'); P.box(0.47, 0.5, 0.47, x, 1.3, z, '#a02c24'); P.box(0.47, 0.5, 0.47, x, 0.3, z, '#d8d0c0'); P.box(0.6, 0.15, 0.6, x, 0, z, '#8a8478'); }
        P.box(d.w, 0.3, d.d, 0, h, 0, '#9a9488'); P.box(d.w - 0.4, 0.04, d.d - 0.4, 0, h - 0.02, 0, '#b8b2a6');
        for (const s2 of [-1, 1]) { P.box(d.w + 0.14, 0.9, 0.12, 0, h - 0.3, s2 * (D2 + 0.06), '#e2dccc'); P.box(d.w + 0.16, 0.22, 0.13, 0, h + 0.05, s2 * (D2 + 0.06), '#a02c24'); P.box(d.w + 0.16, 0.08, 0.13, 0, h - 0.22, s2 * (D2 + 0.06), '#a02c24');
          P.box(0.12, 0.9, d.d + 0.14, s2 * (W2 + 0.06), h - 0.3, 0, '#e2dccc'); P.box(0.13, 0.22, d.d + 0.16, s2 * (W2 + 0.06), h + 0.05, 0, '#a02c24');
          for (let k = 0; k < 6; k++) P.box(0.1, 0.2 + Rc() * 0.5, 0.02, (Rc() - 0.5) * d.w, h - 0.3 - 0.2 * Rc(), s2 * (D2 + 0.13), '#8a5a3a'); }
        P.use('metal'); for (let i = 0; i < 3; i++) for (const z of [-D2 * 0.5, D2 * 0.5]) { const x = -W2 + 1.6 + i * (d.w - 3.2) / 2; P.box(0.9, 0.05, 0.35, x, h - 0.08, z, i === 1 && z > 0 ? '#4a4a46' : '#fff2c8'); }   // светильники (один разбит)
        P.use('foliage'); for (let k = 0; k < 12; k++) P.rock(Rc, 0.4 + Rc() * 0.7, 0.07, 0.4 + Rc() * 0.6, (Rc() - 0.5) * (d.w - 1), h + 0.32, (Rc() - 0.5) * (d.d - 1), Rc() < 0.5 ? '#56682c' : '#6a7a34', false, 1);
        for (let v = 0; v < 4; v++) { const x0 = (Rc() - 0.5) * d.w, s2 = v % 2 ? 1 : -1; for (let k = 0; k < 8; k++) P.rock(Rc, 0.16, 0.18, 0.1, x0 + (Rc() - 0.5) * 0.3, h + 0.2 - k * 0.16, s2 * (D2 + 0.14), ['#3e5a24', '#4e6a2a', '#5a7430'][k % 3], false, 1); } }
      else if (d.k === 'billboard') { P.use('metal'); for (const s2 of [-1, 1]) P.box(0.22, 6.5, 0.22, s2 * 1.3, 0, 0, '#5a3a28'); P.use('rust'); P.box(3.6, 2.4, 0.12, 0, 4.4, 0, '#7a4a34'); P.box(3.0, 1.6, 0.13, -0.1, 4.7, 0.01, '#c8b8a0'); P.box(1.2, 0.9, 0.14, 0.6, 4.5, 0.01, '#6a3a2a'); P.box(2.4, 0.9, 0.1, 0, 2.6, 0, '#6e4632'); }
      else if (d.k === 'stook') { P.use('canvas'); P.add(new THREE.ConeGeometry(0.85, 2.1, 12), '#d4b05a', 0, 1.05, 0); P.add(new THREE.CylinderGeometry(0.42, 0.5, 0.12, 12), '#9a7a30', 0, 1.25, 0); P.add(new THREE.ConeGeometry(0.3, 0.6, 8), '#c8a448', 0, 2.3, 0, 0, 0, Math.PI); }
      else if (d.k === 'hay') { P.use('canvas'); P.add(new THREE.CylinderGeometry(0.75, 0.75, 1.3, 14), '#c8a448', 0, 0.75, 0, 0, 0, Math.PI / 2); P.add(new THREE.CylinderGeometry(0.76, 0.76, 0.05, 14), '#9a7a30', 0.5, 0.75, 0, 0, 0, Math.PI / 2); }
      else if (d.k === 'sacks') { P.use('canvas'); for (let k = 0; k < 7; k++) P.add(new THREE.SphereGeometry(0.42, 8, 5).scale(1.0, 0.5, 0.65), ['#c8b48a', '#bca878', '#d2c098'][k % 3], (k % 3 - 1) * 0.75, 0.2 + (k > 3 ? 0.36 : 0) + (k > 5 ? 0.36 : 0), (k % 2 ? 0.25 : -0.25)); }
      else if (d.k === 'wrock') { const Rr = rng(((d.x * 31 + d.z * 17) | 0) + 5); P.use('rock'); P.rock(Rr, 1.0 + Rr() * 1.2, 0.9 + Rr() * 0.6, 0.9 + Rr() * 1.0, 0, WL - y - 0.15, 0, '#6e6a62', false, 2); }   // камень в реке (пена — в шейдере воды)
      else if (d.k === 'flag') { P.use('metal'); P.cyl(0.06, 6, 0, 0, 0, '#3a3a38', 8); P.use('canvas'); P.box(0.04, 1.6, 1.1, 0, 4.2, 0.58, '#9a1c1c'); P.box(0.05, 0.5, 0.4, 0, 4.75, 0.6, '#e8d8c0'); }
      else if (d.k === 'post') { P.use('wood'); P.add(new THREE.BoxGeometry(0.14, 1.1, 0.14), '#7a6a52', 0, 0.55, 0, 0, (((d.x * 7 + d.z * 3) | 0) % 5 - 2) * 0.03, 0); P.use('plaster'); P.box(0.15, 0.12, 0.15, 0, 0.85, 0, '#d8d4c8'); }
      else if (d.k === 'forklift') { P.use('metal'); const Y = '#d8a820';   // погрузчик: корпус, противовес, кабина-каркас, мачта, вилы с поддоном ящиков
        for (const [x, z, r0] of [[0.75, 0.55, 0.32], [-0.75, 0.55, 0.32], [0.65, -0.75, 0.26], [-0.65, -0.75, 0.26]]) P.add(new THREE.CylinderGeometry(r0, r0, 0.25, 12), '#1c1c1a', x, r0, z, 0, 0, Math.PI / 2);
        P.box(1.3, 0.7, 2.0, 0, 0.3, -0.1, Y); P.box(1.3, 0.6, 0.5, 0, 0.5, -1.1, '#3a3a36'); P.box(0.5, 0.3, 0.4, -0.2, 1.0, -0.4, '#2a2a28');
        for (const [x, z] of [[-0.6, 0.45], [0.6, 0.45], [-0.6, -0.75], [0.6, -0.75]]) P.box(0.07, 1.4, 0.07, x, 1.0, z, '#2a2a28'); P.box(1.3, 0.06, 1.3, 0, 2.4, -0.15, '#2a2a28');
        for (const s2 of [-1, 1]) P.box(0.1, 2.6, 0.12, s2 * 0.4, 0.1, 1.05, '#3a3a36'); P.box(0.95, 0.5, 0.08, 0, 0.25, 1.15, '#3a3a36');
        for (const s2 of [-1, 1]) P.box(0.12, 0.06, 1.1, s2 * 0.3, 0.18, 1.7, '#3a3a36');
        P.use('wood'); P.box(1.1, 0.12, 1.1, 0, 0.24, 1.7, '#7a6248'); P.box(1.0, 0.5, 1.0, 0, 0.36, 1.7, '#55633a'); P.box(0.98, 0.45, 0.98, 0, 0.86, 1.7, '#4e5a34'); }
      else if (d.k === 'shells') { P.use('wood'); P.box(1.2, 0.14, 1.0, 0, 0, 0, '#7a6248');   // поддон снарядов: латунные гильзы, тёмные головки, обвязка
        P.use('metal'); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { const x = -0.48 + i * 0.24, z = -0.36 + j * 0.24; P.cyl(0.1, 0.72, x, 0.14, z, '#b8963e', 10); P.add(new THREE.ConeGeometry(0.1, 0.3, 10), '#4a4e44', x, 1.01, z); }
        P.box(1.24, 0.04, 1.04, 0, 0.5, 0, '#2a2a26'); }
      else if (d.k === 'lake') { const g = d.col ? new THREE.CircleGeometry(1, 40) : new THREE.PlaneGeometry(d.w || 100, d.d || 40, 1, 1); if (d.col) g.scale(d.w / 2, d.d / 2, 1); g.rotateX(-Math.PI / 2); P.use('metal'); P.add(g, d.col || '#1c2a34', 0, d.yo || 0, 0); }   // водохранилище за плотиной: тёмная гладь в низине
      else if (d.k === 'vent') { P.use('metal'); P.cyl(0.35, 1.3, 0, 0, 0, '#6a6e66', 10); P.add(new THREE.ConeGeometry(0.75, 0.45, 10), '#5a5e56', 0, 1.55, 0); P.cyl(0.5, 0.2, 0, 0, 0, '#7a7a72', 10); }   // вентоголовка-«грибок»
      else if (d.k === 'cupola') { P.use('concrete'); P.cyl(1.4, 0.5, 0, 0, 0, '#86827a', 14); P.use('metal'); P.add(new THREE.SphereGeometry(1.0, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#6a6e62', 0, 0.5, 0); for (let k = 0; k < 4; k++) P.box(0.4, 0.12, 0.05, Math.sin(k * 1.57) * 0.97, 0.85, Math.cos(k * 1.57) * 0.97, '#141412', k * 1.57); }   // бронеколпак
      else if (d.k === 'periscope') { P.use('metal'); P.cyl(0.14, 2.6, 0, 0, 0, '#4a4e48', 8); P.box(0.3, 0.3, 0.55, 0, 2.6, 0.12, '#3a3e38'); P.box(0.22, 0.16, 0.05, 0, 2.68, 0.41, '#9ad0e8'); }
      else if (d.k === 'fire') { const Rt = rng(((d.x * 7 + d.z * 3) | 0) + 1); for (let k = 0; k < 6; k++) P.add(new THREE.ConeGeometry(0.4 + Rt() * 0.4, 1.0 + Rt() * 1.4, 7), Rt() < 0.5 ? '#ff9a40' : '#ff8a3a', (Rt() - 0.5) * 3, 2.6 + Rt() * 0.6, (Rt() - 0.5) * 1.6);   // огонь на сгоревшей машине + дым
        P.use('rock'); for (let k = 0; k < 4; k++) P.add(new THREE.SphereGeometry(0.9 + k * 0.35, 8, 6), '#3a3634', (Rt() - 0.5) * 1.2, 4.2 + k * 1.4, (Rt() - 0.5) * 1.2); }
      else if (d.k === 'shade') { const W2 = d.w / 2, D2 = d.d / 2; P.use('wood'); for (const [a2, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) P.cyl(0.08, b2 < 0 ? 3.0 : 2.5, a2 * (W2 - 0.3), 0, b2 * (D2 - 0.3), '#6a5236', 6);   // тент-навес на жердях
        P.use('canvas'); P.add(new THREE.BoxGeometry(d.w, 0.05, d.d), d.col || '#c4ac7a', 0, 2.75, 0, 0, 0, -0.06); if (d.col) for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(d.w * 0.9, 0.06, 0.25), k % 2 ? '#e8c060' : '#3a2a5a', 0, 2.78, -d.d / 3 + k * d.d / 3, 0, 0, -0.06); P.add(new THREE.BoxGeometry(d.w * 0.4, 1.2, 0.04), '#b49c6a', -W2 * 0.55, 2.2, -D2 + 0.25, 0, 0, 0); }
      else if (d.k === 'tarpc') { const W2 = d.w / 2, D2 = d.d / 2, TC = d.col || '#5a5e40'; P.use('metal'); for (let x = -W2 + 0.2; x <= W2 - 0.19; x += Math.max(2, (d.w - 0.4) / Math.round((d.w - 0.4) / 3))) for (const s of [-1, 1]) P.cyl(0.06, s < 0 ? 3.1 : 2.6, x, 0, s * (D2 - 0.2), '#3a3c38', 6);   // армейский навес: стальные стойки, брезент с провисом, боковой полог
        P.use('canvas'); const n = Math.max(2, Math.round(d.w / 1.5)); for (let k = 0; k < n; k++) { const x = -W2 + (k + 0.5) * d.w / n; P.add(new THREE.BoxGeometry(d.w / n + 0.03, 0.05, d.d + 0.3), k % 2 ? TC : C(TC).multiplyScalar(0.9).getStyle(), x, 2.85 - 0.12 * Math.abs(Math.sin((k + 0.5) / n * Math.PI * 3)), 0, 0, 0.08, 0); }
        P.add(new THREE.BoxGeometry(d.w + 0.3, 0.9, 0.04), C(TC).multiplyScalar(0.85).getStyle(), 0, 2.7, -D2 - 0.12, 0, 0.12, 0); for (let x = -W2; x < W2; x += 1.5) P.beam([x, 2.9, D2 + 0.1], [x + 0.3, 0, D2 + 1.0], 0.02, '#8a8060'); }
      else if (d.k === 'flagpole') { const Hf = d.h || 12, FC = d.col || '#8a1a1a'; P.use('metal'); P.cyl(0.1, Hf, 0, 0, 0, '#9a9a96', 8); P.cyl(0.4, 0.5, 0, 0, 0, '#6a6a66', 10); P.add(new THREE.SphereGeometry(0.18, 8, 6), '#c8a040', 0, Hf + 0.1, 0);   // флагшток с полотнищем «на ветру»
        P.use('canvas'); for (let k = 0; k < 6; k++) P.box(0.5, 1.9, 0.05, 0.3 + k * 0.48, Hf - 2.2 - k * 0.05, Math.sin(k * 1.1) * 0.22, FC); }
      else if (d.k === 'igate') { const W2 = (d.w || 8) / 2, Hg = 3.4, op = d.open == null ? 1.15 : d.open; P.use('metal');   // распахнутые кованые ворота: створки внутрь (к −z), рамы, прутья с пиками, золочёный венок
        for (const s of [-1, 1]) { const hx = s * W2, dx = -s * Math.cos(op), dz = -Math.sin(op), at = t => [hx + dx * t, hx + dx * t, 0, dz * t];
          for (const y of [0.15, 1.2, Hg - 0.2]) P.beam([hx, y, 0], [hx + dx * W2, y, dz * W2], 0.08, '#1e1e1c');
          for (let t = 0.1; t <= W2; t += 0.18) { const x = hx + dx * t, z = dz * t; P.box(0.04, Hg - 0.1 + Math.sin(t / W2 * Math.PI) * 0.5, 0.04, x, 0.1, z, '#1e1e1c'); P.add(new THREE.ConeGeometry(0.05, 0.16, 4), '#b8903a', x, Hg + Math.sin(t / W2 * Math.PI) * 0.5 + 0.05, z); }
          const tm = W2 * 0.5, g = new THREE.TorusGeometry(0.45, 0.06, 5, 16); g.rotateY(Math.atan2(-dz, dx)); P.add(g, '#b8903a', hx + dx * tm, 2.1, dz * tm); } }
      else if (d.k === 'deadbush') { const Rb = rng(((d.x * 13 + d.z * 7) | 0) + 3); P.use('bark'); for (let k = 0; k < 7; k++) { const a = Rb() * 6.28, l = 0.6 + Rb() * 0.9, h = 0.5 + Rb() * 0.9; P.beam([0, 0, 0], [Math.cos(a) * l, h, Math.sin(a) * l], 0.035, '#5a4632');   // сухой куст-колючка
          P.beam([Math.cos(a) * l * 0.6, h * 0.6, Math.sin(a) * l * 0.6], [Math.cos(a + 0.7) * l * 1.1, h * 1.15, Math.sin(a + 0.7) * l * 1.1], 0.022, '#6a5438'); } }
      else if (d.k === 'pier') { const L = d.w, Wd = d.d, Rp = rng(((d.x * 9 + d.z * 5) | 0) + 1), y = 1.6; P.use('wood');   // причал на сваях: настил с пропусками, сваи в соли, перила-канат, кран-«виселица» с крюком на конце
        for (let k = 0; k < L / 0.55; k++) if (Rp() > 0.08) P.box(0.45, 0.12, Wd * (0.8 + Rp() * 0.25), -L / 2 + k * 0.55, y, (Rp() - 0.5) * 0.2, Rp() < 0.5 ? '#7a6248' : '#8a7052', (Rp() - 0.5) * 0.06);
        for (const s of [-1, 1]) { P.box(L, 0.2, 0.2, 0, y - 0.25, s * Wd * 0.45, '#5a4632'); for (let k = 0; k <= L / 2.4; k++) { const x = -L / 2 + k * 2.4; P.box(0.32, y + 0.6 + Rp() * 0.6, 0.32, x, -0.3, s * Wd * 0.5, '#5e4a36'); P.box(0.36, 0.5, 0.36, x, -0.1, s * Wd * 0.5, '#e8dcc4'); } P.beam([-L / 2, y + 1.0, s * Wd * 0.5], [L / 2, y + 1.0, s * Wd * 0.5], 0.03, '#8a7a5a'); }
        const xe = -L / 2 + 1; P.box(0.3, 4.2, 0.3, xe, y, Wd * 0.3, '#5e4a36'); P.box(2.6, 0.25, 0.25, xe + 1.1, y + 4.0, Wd * 0.3, '#5e4a36'); P.beam([xe, y + 2.6, Wd * 0.3], [xe + 1.2, y + 4.0, Wd * 0.3], 0.06, '#5e4a36');
        P.use('metal'); P.beam([xe + 2.2, y + 4.0, Wd * 0.3], [xe + 2.2, y + 2.2, Wd * 0.3], 0.025, '#3a3430'); P.add(new THREE.TorusGeometry(0.25, 0.05, 6, 10, 4.2), '#3a3430', xe + 2.2, y + 2.0, Wd * 0.3);
        P.use('canvas'); P.cyl(0.35, 0.6, L * 0.2, y + 0.06, 0, '#4a4238', 8); P.cyl(0.35, 0.6, L * 0.25, y + 0.06, 0.5, '#4a4238', 8); P.add(new THREE.TorusGeometry(0.35, 0.09, 6, 12), '#e04a2a', L * 0.1, y + 0.9, Wd * 0.52, 0, 0, 0); }
      else if (d.k === 'ribs') { const L = d.w || 10; P.use('wood'); P.box(L, 0.3, 0.4, 0, 0.1, 0, '#5a4632');   // скелет баркаса: киль и рёбра-шпангоуты из соли
        for (let k = 0; k < Math.round(L / 1.1); k++) { const x = -L / 2 + 0.5 + k * 1.1, s2 = 1 - Math.abs(x / (L / 2)) * 0.5, h = 2.2 * s2; for (const s of [-1, 1]) { P.beam([x, 0.2, 0], [x, h * 0.6, s * 1.4 * s2], 0.09, '#5a4632'); P.beam([x, h * 0.6, s * 1.4 * s2], [x + 0.1, h, s * 1.1 * s2], 0.08, '#4a3a28'); } } }
      else if (d.k === 'buoy') { P.use('rust'); P.add(new THREE.CylinderGeometry(1.0, 1.2, 1.4, 12), '#8a3a24', 0, 0.4, 0, 0, 0, 0.35); for (let k = 0; k < 4; k++) { const a = k * 1.57; P.beam([Math.sin(a) * 0.9 + 0.3, 1.1, Math.cos(a) * 0.9], [Math.sin(a) * 0.25 + 1.3, 3.6, Math.cos(a) * 0.25], 0.07, '#7a3220'); }   // бакен на боку
        P.add(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 8), '#c8b8a0', 1.35, 3.8, 0, 0, 0, 0.35); P.use('rock'); { const g = new THREE.SphereGeometry(1, 10, 5, 0, 6.28, 0, 1.57); g.scale(2, 0.5, 2); P.add(g, '#eae0cc', 0, -0.1, 0); } }
      else if (d.k === 'anchor') { P.use('rust'); P.beam([0, 0.3, 0], [0, 3.0, 0.9], 0.14, '#6a3a22'); P.add(new THREE.TorusGeometry(0.35, 0.08, 6, 12), '#6a3a22', 0, 3.3, 1.0, 0, 0, 0); P.beam([-0.9, 3.0, 0.9], [0.9, 3.0, 0.9], 0.09, '#6a3a22');   // якорь, воткнутый в дно, с цепью
        P.add(new THREE.TorusGeometry(1.2, 0.14, 6, 14, Math.PI), '#6a3a22', 0, 0.6, 0, 0, 0, Math.PI); for (let k = 0; k < 14; k++) P.add(new THREE.TorusGeometry(0.16, 0.045, 4, 8), '#5a3a26', -0.5 - k * 0.45 + Math.sin(k * 0.7) * 0.3, 0.12, 1 + k * 0.35, 0, (k % 2) * 1.57, 1.57); }
      else if (d.k === 'saltcrack') { const Rs = rng(((d.x * 17 + d.z * 5) | 0) + 7), W2 = (d.w || 12) / 2; P.use('plaster');   // соляная корка: сеть трещин-валиков (белые многоугольники)
        for (let k = 0; k < 18; k++) { const cx = (Rs() - 0.5) * 2 * W2, cz = (Rs() - 0.5) * 2 * W2 * 0.7, rr = 1.2 + Rs() * 1.4, m = 5 + (Rs() * 2 | 0), a0 = Rs() * 6.28; for (let i = 0; i < m; i++) { const a = a0 + i / m * 6.28, b = a0 + (i + 1) / m * 6.28;
          P.beam([cx + Math.cos(a) * rr, 0.03, cz + Math.sin(a) * rr], [cx + Math.cos(b) * rr, 0.03, cz + Math.sin(b) * rr], 0.07, Rs() < 0.5 ? '#f2ece0' : '#e4dccb'); } } }
      else if (d.k === 'stairs') { const L = d.w || 7, Hs = d.h || 6, N = Math.round(Hs / 0.3); P.use('wood');   // деревянная лестница с обрыва: косоуры, ступени, опоры, перила
        for (const s of [-1, 1]) { P.beam([0, 0.1, s * 0.75], [L, Hs, s * 0.75], 0.11, '#5a4430'); P.beam([0, 1.0, s * 0.8], [L, Hs + 0.9, s * 0.8], 0.05, '#6a5238'); for (let k = 0; k <= 4; k++) { const x = k * L / 4, y = k * Hs / 4; P.box(0.14, y + 0.9, 0.14, x, 0, s * 0.8, '#5a4430'); } }
        for (let k = 0; k < N; k++) P.box(0.32, 0.06, 1.5, (k + 0.5) * L / N, (k + 0.5) * Hs / N, 0, k % 3 ? '#7a6248' : '#6a5440'); P.box(1.4, 0.1, 1.7, L + 0.5, Hs, 0, '#6a5440'); }
      else if (d.k === 'net') { const Rn = rng(((d.x * 7 + d.z * 11) | 0) + 5); P.use('canvas'); for (let k = 0; k < 5; k++) P.add(new THREE.BoxGeometry(2 + Rn() * 2, 0.06, 1.2 + Rn()), Rn() < 0.5 ? '#5a6a5a' : '#6a7258', (Rn() - 0.5) * 2.5, 0.05 + k * 0.03, (Rn() - 0.5) * 1.6, Rn() * 3, 0, (Rn() - 0.5) * 0.2);   // рыбацкие сети кучей, поплавки
        for (let k = 0; k < 6; k++) P.add(new THREE.SphereGeometry(0.12, 6, 4), '#d06a2a', (Rn() - 0.5) * 3, 0.15, (Rn() - 0.5) * 2); }
      else if (d.k === 'shells') { const Rh = rng(((d.x * 3 + d.z * 13) | 0) + 2); P.use('plaster'); for (let k = 0; k < 14; k++) P.add(new THREE.ConeGeometry(0.12 + Rh() * 0.12, 0.3, 6), Rh() < 0.5 ? '#f0e6d4' : '#e8c8a8', (Rh() - 0.5) * 4, 0.08, (Rh() - 0.5) * 4, Rh() * 3, 1.4, 0); }
      else if (d.k === 'bigpipe') { const L = d.w, Y = 2.4, Rp = 0.95; P.use('rust'); P.add(new THREE.CylinderGeometry(Rp, Rp, L, 16), '#7a4428', 0, Y, 0, 0, 0, Math.PI / 2);   // старая труба большого диаметра на бетонных опорах: фланцы, ржавые пятна, лесенки
        for (let x = -L / 2 + 2; x < L / 2; x += 4) P.add(new THREE.CylinderGeometry(Rp + 0.12, Rp + 0.12, 0.35, 16), '#5a3220', x, Y, 0, 0, 0, Math.PI / 2);
        for (let k = 0; k < 5; k++) P.add(new THREE.CylinderGeometry(Rp + 0.02, Rp + 0.02, 0.8 + k * 0.3, 16, 1, false, k, 1.2), k % 2 ? '#9a5a30' : '#4a2a1a', -L / 2 + 1.5 + k * L / 5, Y, 0, 0, 0, Math.PI / 2);
        P.use('concrete'); for (const x of [-L / 4, L / 4]) { P.box(1.3, Y - 0.4, 2.0, x, 0, 0, '#9a8e7c'); P.box(1.5, 0.3, 2.3, x, Y - 0.9, 0, '#8a7e6c'); P.use('metal'); P.box(0.15, Y - 0.6, 0.12, x, 0.1, 0, '#4a3a2a'); P.use('concrete'); }
        P.use('metal'); for (let k = 0; k < 6; k++) P.box(0.5, 0.06, 0.08, L * 0.1, 0.3 + k * 0.45, Rp + 0.15, '#4a3a2a'); for (const s of [-1, 1]) P.box(0.05, 2.6, 0.05, L * 0.1 + s * 0.25, 0, Rp + 0.15, '#4a3a2a'); }
      else if (d.k === 'flare') { P.use('metal'); for (let k = 0; k < 4; k++) { const a = k * 1.57 + 0.78; P.beam([Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2], [Math.cos(a) * 0.4, 14, Math.sin(a) * 0.4], 0.09, '#5a4a3a'); }   // факел: решётчатая стойка, труба, огонь и чёрный дым
        for (let y = 2; y < 14; y += 2) P.add(new THREE.TorusGeometry(1.2 - y * 0.057, 0.05, 4, 4), '#5a4a3a', 0, y, 0, Math.PI / 2, 0, 0); P.cyl(0.35, 15, 0, 0, 0, '#7a5a3a', 8); P.cyl(0.5, 0.6, 0, 15, 0, '#3a3430', 8);
        const Rf = rng(((d.x * 5 + d.z * 7) | 0) + 3); for (let k = 0; k < 7; k++) P.add(new THREE.ConeGeometry(0.4 + Rf() * 0.5, 1.6 + Rf() * 2.2, 7), k < 3 ? '#ffb040' : '#ff6a1a', (Rf() - 0.5) * 0.8 + k * 0.12, 16.6 + Rf() * 1.2, (Rf() - 0.5) * 0.8);
        P.use('rock'); for (let k = 0; k < 6; k++) P.add(new THREE.SphereGeometry(1.0 + k * 0.45, 8, 6), '#2a2624', 1.2 + k * 1.4, 19 + k * 1.3, (Rf() - 0.5) * 1.5); }
      else if (d.k === 'oil') { const W2 = (d.w || 2.5); P.use('metal'); const g = new THREE.CylinderGeometry(1, 1, 0.04, 18); g.scale(W2, 1, W2 * 0.6); P.add(g, '#141210', 0, 0.02, 0); const g2 = new THREE.CylinderGeometry(1, 1, 0.05, 14); g2.scale(W2 * 0.5, 1, W2 * 0.3); P.add(g2, '#2a2a30', W2 * 0.3, 0.03, 0.2); }   // мазутная лужа
      else if (d.k === 'rockarch') { const L = d.w || 24, Ra = L / 2; P.use('rock'); const Rr = rng(((d.x * 3 + d.z * 7) | 0) + 1);   // природная каменная арка над руслом: дуга из глыб, ноги уходят в скалы
        for (let k = 0; k <= 18; k++) { const a = Math.PI * k / 18, x = -Math.cos(a) * Ra, y = Math.sin(a) * Ra * 0.8 + 4; P.rock(Rr, 2.6 + Rr() * 1.2, 2.2 + Rr() * 0.8, 3.2 + Rr(), x, y, 0, Rr() < 0.5 ? '#8a4a36' : '#7a4030', false, 1); }
        for (const s of [-1, 1]) P.rock(Rr, 4.5, 6, 5, s * Ra, 2, 0, '#7a4030', false, 1); }
      else if (d.k === 'deadtree') { const Rt = rng(((d.x * 13 + d.z * 3) | 0) + 9), h = 3 + Rt() * 2; P.use('bark'); P.beam([0, 0, 0], [0.3, h, 0.1], 0.18, '#3e3228');   // сухое дерево: ствол и голые ветки
        for (let k = 0; k < 7; k++) { const y = h * (0.45 + Rt() * 0.55), a = Rt() * 6.28, l = 1 + Rt() * 1.6; const b0 = [0.3 * y / h, y, 0.1 * y / h], b1 = [b0[0] + Math.cos(a) * l, y + 0.6 + Rt() * 1.2, b0[2] + Math.sin(a) * l];
          P.beam(b0, b1, 0.07, '#4a3a2e'); P.beam(b1, [b1[0] + Math.cos(a + 0.8) * 0.7, b1[1] + 0.5, b1[2] + Math.sin(a + 0.8) * 0.7], 0.035, '#4a3a2e'); } }
      else if (d.k === 'bones') { const Rb = rng(((d.x * 11 + d.z * 17) | 0) + 4); P.use('plaster'); P.beam([-1.4, 0.15, 0], [1.4, 0.2, 0], 0.09, '#d8ccb0');   // скелет: позвоночник, рёбра, череп; обглоданная туша рядом
        for (let k = 0; k < 8; k++) { const x = -1 + k * 0.28; for (const s of [-1, 1]) { P.beam([x, 0.2, 0], [x + 0.1, 0.75 - k * 0.04, s * 0.5], 0.04, '#e0d4b8'); P.beam([x + 0.1, 0.75 - k * 0.04, s * 0.5], [x + 0.15, 0.05, s * 0.75], 0.035, '#e0d4b8'); } }
        P.add(new THREE.SphereGeometry(0.3, 8, 6), '#e4d8bc', 1.7, 0.25, 0); for (let k = 0; k < 5; k++) P.beam([(Rb() - 0.5) * 4, 0.05, (Rb() - 0.5) * 3], [(Rb() - 0.5) * 4, 0.08, (Rb() - 0.5) * 3], 0.04, '#d8ccb0');
        if (Rb() < 0.6) { P.use('rock'); const g = new THREE.SphereGeometry(1, 8, 6); g.scale(0.9, 0.35, 0.5); P.add(g, '#6a2a22', -2.2, 0.15, 1.2); } }
      else if (d.k === 'skull') { P.use('plaster'); const g = new THREE.SphereGeometry(0.35, 8, 6); g.scale(1.4, 0.8, 1); P.add(g, '#e8dcc0', 0, 0.25, 0); for (const s of [-1, 1]) { P.beam([0.1, 0.35, s * 0.3], [0.1, 0.6, s * 0.9], 0.06, '#e0d4b8'); P.beam([0.1, 0.6, s * 0.9], [-0.2, 1.0, s * 1.2], 0.045, '#e0d4b8'); } }   // бычий череп с рогами
      else if (d.k === 'ashpit') { P.use('rock'); for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28; P.rock(rng(k + 5), 0.3, 0.25, 0.3, Math.cos(a) * 0.9, 0.12, Math.sin(a) * 0.9, '#6a5a50', false, 1); } P.cyl(0.75, 0.06, 0, 0, 0, '#1e1a18', 10); P.use('wood'); for (let k = 0; k < 3; k++) P.beam([Math.cos(k * 2) * 0.6, 0.08, Math.sin(k * 2) * 0.6], [-Math.cos(k * 2) * 0.3, 0.1, -Math.sin(k * 2) * 0.3], 0.07, '#2a2018'); }   // потухший костёр
      else if (d.k === 'minecart') { P.use('rust'); P.box(1.6, 0.9, 1.0, 0, 0.35, 0, '#6a4a32'); P.box(1.7, 0.1, 1.1, 0, 1.25, 0, '#4a3222'); P.use('rock'); for (let k = 0; k < 5; k++) P.add(new THREE.SphereGeometry(0.25, 6, 4), '#7a5a46', (k - 2) * 0.3, 1.3, (k % 2 - 0.5) * 0.3);   // вагонетка с породой
        P.use('metal'); for (const sx of [-0.5, 0.5]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 10), '#2a2a28', sx, 0.22, s * 0.55, 0, Math.PI / 2, 0); }
      else if (d.k === 'palm') { const Rp = rng(((d.x * 19 + d.z * 7) | 0) + 3), h = (7 + Rp() * 4) * (d.s || 1), lean = (Rp() - 0.5) * 0.5, la = Rp() * 6.28, N = 10; let pt = [0, -0.2, 0];   // финиковая пальма: круглый кольчатый изогнутый ствол, перистые листья с листочками, сухие поникшие листья, грозди фиников
        const seg = (p0, p1, r0, r1, col) => { const v = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), L = v.length(), g = new THREE.CylinderGeometry(r1, r0, L, 10, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize())); P.add(g, col, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2); };
        P.use('bark'); for (let k = 1; k <= N; k++) { const t0 = (k - 1) / N, t = k / N, ll = lean * h * t * t, nx = [Math.cos(la) * ll, h * t - 0.2, Math.sin(la) * ll];
          seg(pt, nx, 0.36 - t0 * 0.13, 0.36 - t * 0.13, k % 2 ? '#7a6248' : '#6e5840'); const r = 0.38 - t * 0.13; seg([nx[0], nx[1] - 0.12, nx[2]], [nx[0], nx[1] + 0.02, nx[2]], r + 0.03, r, '#5e4a36'); pt = nx; }
        P.add(new THREE.CylinderGeometry(0.5, 0.26, 1.0, 10), '#6a5232', pt[0], pt[1] + 0.2, pt[2]);   // «башмаки» старых черешков
        P.use('foliage'); const NF = 17;
        for (let f = 0; f < NF; f++) { const dry = f >= NF - 3, az = f / NF * 6.28 + Rp() * 0.35, inner = f % 3 === 0 && !dry, l = (dry ? 2.8 : inner ? 3.0 : 3.8) + Rp() * 1.2, e0 = dry ? -0.9 : inner ? 0.9 + Rp() * 0.3 : 0.35 + Rp() * 0.45, droop = dry ? 0.2 : 0.75 + Rp() * 0.5;
          const cx = Math.cos(az), cz = Math.sin(az), sx = -cz, sz = cx, NS = 11, P0 = [pt[0], pt[1] + 0.55, pt[2]], at = u => { const hd = l * u * Math.cos(e0 * (1 - u * 0.5)); return [P0[0] + cx * hd, P0[1] + Math.sin(e0) * l * u - droop * l * u * u * 0.85, P0[2] + cz * hd]; };
          const pos = [], tri = (A, B, C2) => pos.push(...A, ...B, ...C2, ...A, ...C2, ...B);
          for (let i = 0; i < NS; i++) { const u0 = i / NS, u1 = (i + 1) / NS, A = at(u0), B = at(u1), w = 0.05;
            tri([A[0] + sx * w, A[1], A[2] + sz * w], [A[0] - sx * w, A[1], A[2] - sz * w], B);   // черешок-рахис
            if (i === 0) continue;
            for (const uu of [u0, (u0 + u1) / 2]) { const c = at(uu), d1 = at(Math.min(1, uu + 0.04)), ln = (0.25 + 1.05 * Math.sin(Math.PI * Math.min(1, uu * 1.1))) * (dry ? 0.8 : 1);
              for (const sd of [-1, 1]) { const tip = [c[0] + sd * sx * ln * 0.85 + cx * ln * 0.45, c[1] - ln * (dry ? 0.7 : 0.38), c[2] + sd * sz * ln * 0.85 + cz * ln * 0.45];
                tri([c[0], c[1] + 0.03, c[2]], [d1[0], d1[1] + 0.03, d1[2]], tip); } } }
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
          P.add(g, dry ? ['#8a7848', '#9a8650'][f % 2] : ['#3e6e24', '#4e7e2c', '#5a8a34', '#46762a'][f % 4]); }
        for (let k = 0; k < 4; k++) { const a2 = k * 1.6 + Rp(); for (let j = 0; j < 5; j++) P.add(new THREE.SphereGeometry(0.16, 6, 4), j % 2 ? '#c8782a' : '#b0601e', pt[0] + Math.cos(a2) * (0.45 + j * 0.03), pt[1] - 0.1 - j * 0.18, pt[2] + Math.sin(a2) * (0.45 + j * 0.03)); } }
      else if (d.k === 'reeds') { const Rr = rng(((d.x * 5 + d.z * 3) | 0) + 1); P.use('foliage'); for (let k = 0; k < 22; k++) { const x = (Rr() - 0.5) * 4, z = (Rr() - 0.5) * 2.5, h = 1.2 + Rr() * 1.2; P.beam([x, -0.3, z], [x + (Rr() - 0.5) * 0.4, h, z + (Rr() - 0.5) * 0.4], 0.03, Rr() < 0.5 ? '#6a8a3a' : '#8a9a4a'); } }   // тростник у воды
      else if (d.k === 'shrub') { const Rs = rng(((d.x * 7 + d.z * 9) | 0) + 2); P.use('foliage'); for (let k = 0; k < 6; k++) { const g = new THREE.SphereGeometry(0.7 + Rs() * 0.6, 8, 6); g.scale(1, 0.7, 1); P.add(g, Rs() < 0.5 ? '#4a7a2a' : '#6a8a32', (Rs() - 0.5) * 3, 0.35, (Rs() - 0.5) * 2); } }   // куст у воды
      else if (d.k === 'table') { P.use('wood'); P.box(2.2, 0.1, 1.2, 0, 0.8, 0, '#6a4a30'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.08, 0.8, 0.08, a * 1.0, 0, b * 0.5, '#5a4030'); P.use('canvas'); P.box(1.4, 0.02, 0.9, 0, 0.9, 0, '#d8c89a'); for (const s of [-1, 1]) P.box(0.5, 0.45, 0.5, 0, 0, s * 1.0, '#5a4030'); }   // стол с картой, табуреты
      else if (d.k === 'targets') { P.use('wood'); P.box(6, 0.15, 0.15, 0, 2.2, 0, '#5a4030'); for (const s of [-1, 1]) P.box(0.15, 2.3, 0.15, s * 3, 0, 0, '#5a4030'); for (let k = 0; k < 3; k++) { P.box(0.7, 1.4, 0.05, -1.8 + k * 1.4, 0.6, 0, '#a07850'); P.cyl(0.18, 0.05, -1.8 + k * 1.4, 2.0, 0, '#a07850', 8); }   // стрельбище: силуэты и мишень
        P.use('plaster'); P.add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), '#e8e0d0', 2.4, 1.3, 0, 0, Math.PI / 2, 0); P.add(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 16), '#c83a2a', 2.4, 1.3, 0.01, 0, Math.PI / 2, 0); }
      else if (d.k === 'genset') { P.use('metal'); P.box(1.6, 1.0, 0.9, 0, 0, 0, '#d8b020'); P.box(1.7, 0.08, 1.0, 0, 1.0, 0, '#2a2a28'); for (const s of [-1, 1]) P.box(0.08, 1.1, 1.0, s * 0.8, 0, 0, '#2a2a28'); P.cyl(0.08, 0.5, 0.5, 1.0, 0, '#3a3a36', 6); P.use('rubber'); P.add(new THREE.TorusGeometry(0.5, 0.04, 4, 14), '#1a1a18', -1.3, 0.05, 0.4, Math.PI / 2, 0, 0); }   // генератор с кабелем
      else if (d.k === 'rug') { P.use('canvas'); const c = ['#a8302a', '#8a2a4a', '#2a4a8a'][((d.x * 3) | 0) % 3]; P.box(3, 0.03, 2, 0, 0.01, 0, c); P.box(2.6, 0.04, 1.6, 0, 0.012, 0, '#d8a040'); P.box(2.2, 0.05, 1.2, 0, 0.014, 0, c); }   // ковёр на песке
      else if (d.k === 'fgatehouse') { const gw = d.w || 6; P.use('plaster'); for (const s of [-1, 1]) { P.box(2.8, 10, 4.2, s * (gw / 2 + 1.4), 0, 0, '#c8a46c'); for (let k = 0; k < 2; k++) P.box(0.9, 1, 0.8, s * (gw / 2 + 1.4) + (k - 0.5) * 1.4, 10, 1.6, '#c8a46c'); }   // ворота: башни-пилоны, арка, поднятая решётка, фонари
        P.box(gw + 0.2, 3.4, 4.2, 0, 6.0, 0, '#c09c64'); P.use('rock'); for (let k = 0; k < 9; k++) { const a = Math.PI * k / 8; P.box(0.7, 0.5, 4.3, -Math.cos(a) * gw / 2, 5.0 + Math.sin(a) * 1.0, 0, '#a88a5a', 0); }
        P.use('metal'); for (let k = 0; k < 7; k++) P.box(0.12, 2.0, 0.12, -gw / 2 + 0.4 + k * (gw - 0.8) / 6, 4.6, 2.2, '#3a3430'); for (let k = 0; k < 3; k++) P.box(gw - 0.4, 0.12, 0.12, 0, 4.8 + k * 0.6, 2.2, '#3a3430'); for (let k = 0; k < 7; k++) P.add(new THREE.ConeGeometry(0.1, 0.4, 4), '#3a3430', -gw / 2 + 0.4 + k * (gw - 0.8) / 6, 4.4, 2.2, 0, Math.PI, 0);
        for (const s of [-1, 1]) { P.box(0.3, 0.5, 0.3, s * (gw / 2 + 0.6), 3.8, 2.3, '#ffd27a'); P.box(0.4, 0.1, 0.6, s * (gw / 2 + 0.6), 3.7, 2.1, '#2a2a28'); } }
      else if (d.k === 'culvert') { const W2 = (d.w || 4.6) / 2, L = d.len || 30; P.use('concrete');   // водосток: бетонная рама в стене, отогнутая решётка, лоток со стенками и мутной водой, уходящий к зрителю (+z)
        P.box(W2 * 2 + 1.2, 3.2, 1.0, 0, 0, 2.1, '#9a968c'); P.box(W2 * 2, 2.4, 0.3, 0, 0, 1.6, '#1a1814');
        for (const s of [-1, 1]) P.box(0.5, 0.9, L, s * (W2 + 0.25), 0, 2.6 + L / 2, '#a09a8e'); P.box(W2 * 2, 0.04, L, 0, 0.01, 2.6 + L / 2, '#6a6a4a'); P.use('metal'); P.box(W2 * 2 - 0.6, 0.03, L - 1, 0, 0.05, 2.6 + L / 2, '#4a5a40');
        P.use('metal'); for (let k = 0; k < 6; k++) P.add(new THREE.BoxGeometry(0.1, 2.2, 0.1), '#3a3430', -W2 + 0.5 + k * (W2 * 2 - 1) / 5, 1.0, 3.4, 0.9, 0, 0); P.add(new THREE.BoxGeometry(W2 * 2 - 0.6, 0.1, 0.1), '#3a3430', 0, 0.4, 4.1, 0, 0, 0);
        for (let k = 1; k < 6; k++) P.box(W2 * 2 + 1.0, 0.15, 0.4, 0, 0.75, 2.6 + k * L / 6, '#8a867c'); }
      else if (d.k === 'willow') { const s = d.s || 1, rng2 = rng(((d.x * 13 + d.z * 5) | 0) + 9), H0 = 4.2 * s;   // плакучая ива: наклонный ствол с развилкой, купол из дуг-ветвей, ниспадающих почти до земли лентами листвы
        P.use('bark'); P.beam([0, -0.2, 0], [0.3 * s, H0 * 0.6, 0.1 * s], 0.55 * s, '#4e4234'); P.beam([0.3 * s, H0 * 0.6, 0.1 * s], [-0.5 * s, H0, 0.3 * s], 0.34 * s, '#544636'); P.beam([0.3 * s, H0 * 0.6, 0.1 * s], [1.0 * s, H0 * 0.95, -0.4 * s], 0.3 * s, '#544636');
        P.use('foliage'); for (let k = 0; k < 6; k++) { const a = k * 1.05 + rng2(); P.add(new THREE.SphereGeometry((1.1 + rng2() * 0.4) * s, 7, 5).scale(1.2, 0.6, 1.2), ['#5e6e30', '#6a7a38'][k % 2], Math.cos(a) * 0.9 * s, H0 + 0.6 * s, Math.sin(a) * 0.9 * s); }
        const pos = [], cols = ['#6e7e3a', '#7e8e46', '#62722e', '#889848'];
        for (let k = 0; k < 80; k++) { const az = k / 80 * 6.283 + rng2() * 0.2, ca = Math.cos(az), sa = Math.sin(az), R1 = (1.6 + rng2() * 1.0) * s, R2 = R1 + (0.6 + rng2() * 0.7) * s, top = H0 + (0.6 + rng2() * 0.8) * s, bot = (0.5 + rng2() * 1.3) * s, wd = (0.1 + rng2() * 0.06) * s, NS = 7, pts = [];
          for (let i = 0; i <= NS; i++) { const t = i / NS, r = t < 0.35 ? R1 * (t / 0.35) : R1 + (R2 - R1) * (t - 0.35) / 0.65, y = t < 0.35 ? H0 + (top - H0) * Math.sin(t / 0.35 * Math.PI / 2) : top - (top - bot) * Math.pow((t - 0.35) / 0.65, 1.3); pts.push([ca * r, y, sa * r]); }
          for (let i = 0; i < NS; i++) { const A = pts[i], B2 = pts[i + 1], w0 = wd * (i < 2 ? 0.5 : 1), ox = -sa, oz = ca, a1 = [A[0] - ox * w0, A[1], A[2] - oz * w0], a2 = [A[0] + ox * w0, A[1], A[2] + oz * w0], b1 = [B2[0] - ox * wd, B2[1], B2[2] - oz * wd], b2 = [B2[0] + ox * wd, B2[1], B2[2] + oz * wd];
            pos.push(...a1, ...b1, ...a2, ...a2, ...b1, ...b2, ...a1, ...a2, ...b1, ...a2, ...b2, ...b1); } }
        for (let c = 0; c < 4; c++) { const part = pos.slice(c * pos.length / 4 - (c * pos.length / 4) % 9, (c + 1) * pos.length / 4 - ((c + 1) * pos.length / 4) % 9); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(part, 3)); g.computeVertexNormals(); P.add(g, cols[c]); } }
      else if (d.k === 'charges') { P.use('wood'); for (let k = 0; k < 3; k++) P.box(1.0, 0.6, 0.7, k * 1.1 - 1.1, k === 1 ? 0.6 : 0, 0, '#5a6a3a'); P.use('metal'); for (let k = 0; k < 4; k++) P.box(0.3, 0.22, 0.6, -1.4 + k * 0.35, 0.6, 0.6, '#b8241e');   // ящики с взрывчаткой, шашки, катушки кабеля
        for (const x of [1.8, 2.8]) { P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.6, 12), '#6a4a30', x, 0.55, -0.4, 0, Math.PI / 2, 0); P.add(new THREE.CylinderGeometry(0.4, 0.4, 0.62, 10), '#1a1a18', x, 0.55, -0.4, 0, Math.PI / 2, 0); } P.beam([2.2, 0.1, -0.2], [-6, 0.05, -2], 0.03, '#1a1a18'); }
      else if (d.k === 'grail') { const w = d.w || 6; P.use('metal'); P.box(w, 0.32, 0.08, 0, 0.45, 0, '#b0b4b0'); P.box(w, 0.06, 0.1, 0, 0.58, 0, '#c4c8c4'); for (let x = -w / 2 + 0.3; x < w / 2; x += 2) P.box(0.12, 0.75, 0.12, x, -0.15, -0.08, '#7a7e7a'); }   // дорожный отбойник (волна) на стойках
      else if (d.k === 'chev') { P.use('metal'); for (const x of [-0.5, 0.5]) P.box(0.08, 1.6, 0.08, x, 0, 0, '#6a6e6a'); P.box(1.6, 0.7, 0.06, 0, 1.4, 0, '#f2f2ee'); for (let k = 0; k < 3; k++) { P.add(new THREE.BoxGeometry(0.16, 0.42, 0.07), '#c8241e', -0.4 + k * 0.4 - 0.06, 1.75, 0, 0, 0, 0.55); P.add(new THREE.BoxGeometry(0.16, 0.42, 0.07), '#c8241e', -0.4 + k * 0.4 - 0.06, 1.55, 0, 0, 0, -0.55); } }   // знак-шеврон крутого поворота
      else if (d.k === 'agallery') { const w = d.w || 20, D = d.d || 10; P.use('concrete');   // противолавинная галерея: задняя стена к склону (−z), колонны со стороны обрыва (+z), плита-крыша с камнями и осыпью сверху
        P.box(w, 6.2, 1.2, 0, -0.3, -D / 2, '#8e8a80'); P.box(w + 0.6, 0.9, D + 1.6, 0, 5.6, 0, '#9a968c'); P.box(w + 0.6, 0.25, 0.5, 0, 5.4, D / 2 + 0.6, '#7a766c');
        for (let x = -w / 2 + 0.6; x <= w / 2 - 0.5; x += 3.4) { P.box(0.8, 5.7, 0.9, x, -0.3, D / 2, '#94908a'); P.add(new THREE.BoxGeometry(0.8, 1.3, 0.5), '#8a867c', x, 4.6, D / 2 - 0.6, 0, -0.6, 0); P.box(0.85, 0.6, 1.1, x, -0.3, D / 2, '#6a665e'); }
        for (let k = 0; k < 4; k++) P.box(0.12, 5.4, 0.04, -w / 2 + 2 + k * (w - 4) / 3, 0, -D / 2 + 0.62, '#6a665a');
        P.use('rock'); const R2r = rng(((d.x * 3 + d.z * 11) | 0) + 4); for (let k = 0; k < 18; k++) P.rock(R2r, 0.5 + R2r() * 0.9, 0.3 + R2r() * 0.5, 0.5 + R2r() * 0.8, (R2r() - 0.5) * (w - 1), 6.1, -D / 2 + R2r() * D * 0.7, '#7a7a74', false, 1);
        P.use('metal'); for (let k = 0; k < 3; k++) P.box(0.5, 0.3, 0.4, -w / 3 + k * w / 3, 5.15, 0, '#ffe8b0'); }
      else if (d.k === 'prack') { const w = d.w || 30, Y0 = d.lo ? 3.2 : 5.0; P.use('metal');   // трубная эстакада: П-рамы, трубы разных цветов, мостик с перилами (lo — низкая, проход под ней)
        for (let x = -w / 2; x <= w / 2 + 0.1; x += 6) { for (const z of [-1.1, 1.1]) P.box(0.25, Y0, 0.25, x, 0, z, '#5a5e62'); P.box(0.25, 0.3, 2.8, x, Y0 - 0.3, 0, '#5a5e62'); }
        for (const [z, r, c] of [[-0.75, 0.28, '#b8bcc0'], [-0.15, 0.22, '#a83a2a'], [0.35, 0.2, '#c8a020'], [0.8, 0.16, '#8a8e92']]) P.add(new THREE.CylinderGeometry(r, r, w, 10), c, 0, Y0 + r, z, 0, 0, Math.PI / 2);
        if (!d.lo) { P.box(w, 0.06, 0.9, 0, Y0 + 0.9, 0, '#4a4e50'); P.box(w, 0.05, 0.05, 0, Y0 + 1.9, 0.45, '#d0a828'); for (let x = -w / 2; x < w / 2; x += 1.5) P.box(0.04, 1.0, 0.04, x, Y0 + 0.9, 0.45, '#d0a828'); } }
      else if (d.k === 'pportal') { const W2 = (d.w || 6) / 2; P.use('concrete'); for (const s of [-1, 1]) P.box(0.7, 4.2, 1.0, s * (W2 + 0.05), 0, 0, '#7e7a72'); P.box(W2 * 2 + 0.9, 0.7, 1.1, 0, 3.6, 0, '#8a867e');   // бетонная рама прохода под забором: слева труба, справа проход
        P.use('metal'); for (let k = 0; k < 6; k++) P.add(new THREE.TorusGeometry(0.22, 0.05, 4, 8), '#8a8e90', -W2 + 0.6 + k * (W2 * 2 - 1.2) / 5, 4.35, 0, 0, 0, 0); }
      else if (d.k === 'cables') { const w = d.w || 12; P.use('rubber'); for (const z of [-0.25, 0.1, 0.4]) { let pv = null; for (let i = 0; i <= 12; i++) { const x = -w / 2 + i * w / 12, c = [x, 0.06, z + Math.sin(i * 0.9 + z * 5) * 0.5]; if (pv) P.beam(pv, c, 0.09, '#1a1a18'); pv = c; } } }   // кабели по земле от генераторов
      else if (d.k === 'flowerbed') { const w = d.w || 6, dd = d.d || 3, Rf = rng(((d.x * 3 + d.z * 13) | 0) + 6); P.use('rock'); for (const s of [-1, 1]) { P.box(w, 0.4, 0.25, 0, 0, s * dd / 2, '#b4ac98'); P.box(0.25, 0.4, dd, s * w / 2, 0, 0, '#b4ac98'); } P.use('foliage'); P.box(w - 0.4, 0.3, dd - 0.4, 0, 0, 0, '#3a2e22');   // клумба: каменный бортик, кусты в цвету
        for (let k = 0; k < w * dd * 1.2; k++) P.add(new THREE.SphereGeometry(0.28 + Rf() * 0.2, 7, 5), ['#e8e4dc', '#c83a3a', '#e8e4dc', '#4a6a2a', '#d86a8a'][(Rf() * 5) | 0], (Rf() - 0.5) * (w - 0.8), 0.45, (Rf() - 0.5) * (dd - 0.8)); }
      else if (d.k === 'bench') { P.use('wood'); P.box(1.8, 0.08, 0.5, 0, 0.45, 0, '#6a4a30'); P.box(1.8, 0.4, 0.06, 0, 0.55, -0.24, '#6a4a30'); P.use('metal'); for (const s of [-1, 1]) P.box(0.08, 0.45, 0.5, s * 0.8, 0, 0, '#2a2a28'); }   // скамья
      else if (d.k === 'fern') { const Rf = rng(((d.x * 17 + d.z * 5) | 0) + 11), s = d.s || 1, NF = 8; P.use('foliage');   // папоротник: розетка изогнутых перистых вай
        for (let f = 0; f < NF; f++) jFrond(P, [0, 0.05, 0], f / NF * 6.28 + Rf() * 0.5, (1.2 + Rf() * 0.7) * s, 0.75 + Rf() * 0.45, 0.55 + Rf() * 0.3, 7, 0.32 * s, ['#3e7424', '#4a8228', '#356a20'][f % 3]); }
      else if (d.k === 'banana') { const Rb = rng(((d.x * 13 + d.z * 11) | 0) + 5), s = d.s || 1, h = (1.6 + Rb() * 1.0) * s; P.use('bark'); jTube(P, [0, -0.1, 0], [0, h, 0], 0.17 * s, 0.11 * s, '#6a7a3a', 8);   // банан: ложный стебель, крупные рваные листья-вёсла
        P.use('foliage'); for (let k = 0; k < 7; k++) jLeaf(P, [0, h, 0], k / 7 * 6.28 + Rb() * 0.4, (1.6 + Rb() * 0.8) * s, 0.9 + Rb() * 0.5, 0.45 + Rb() * 0.25, 0.34 * s, k % 2 ? '#4e8a2c' : '#5a9632', k % 3 === 0); }
      else if (d.k === 'brom') { const Rb = rng(((d.x * 7 + d.z * 13) | 0) + 9); P.use('foliage');   // бромелия: розетка жёстких листьев, красная сердцевина
        for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28 + Rb() * 0.3, inner = k % 2 === 0; jLeaf(P, [0, 0.05, 0], a, inner ? 0.55 : 0.8, inner ? 1.1 : 0.7, 0.3, 0.09, inner ? '#c8283a' : '#3e7a2a', false); } }
      else if (d.k === 'stakes') { const w = d.w || 8, N = Math.round(w / 0.42); P.use('wood');   // бамбуковые колья: ряд заострённых стволиков с узлами, две обвязки
        for (let k = 0; k <= N; k++) { const x = -w / 2 + k * w / N, h = 1.7 + ((k * 7) % 5) * 0.12, lz = 0.12 * ((k % 2) * 2 - 1); jTube(P, [x, -0.1, 0], [x, h, lz], 0.075, 0.07, '#b8a060', 7); P.add(new THREE.ConeGeometry(0.075, 0.35, 7), '#c8b070', x, h + 0.17, lz); for (const y of [0.6, 1.2]) P.add(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 7), '#8a7840', x, y, lz * y / h); }
        for (const y of [0.55, 1.15]) P.beam([-w / 2, y, 0], [w / 2, y, 0], 0.07, '#9a8a50'); }
      else if (d.k === 'skullpole') { P.use('wood'); jTube(P, [0, -0.2, 0], [0, 3.6, 0], 0.1, 0.08, '#6a5a3a', 7); P.beam([0, 3.0, -0.6], [0, 3.0, 0.6], 0.07, '#6a5a3a'); P.use('plaster');   // шест с рогатыми черепами
        for (const [y, z] of [[3.7, 0], [2.2, 0.15]]) { P.add(new THREE.SphereGeometry(0.22, 8, 6).scale(1, 0.9, 1.5), '#e4dcc4', 0.12, y, z); P.box(0.18, 0.12, 0.5, 0.22, y - 0.12, z + 0.08, '#d8d0b8'); for (const s2 of [-1, 1]) { P.beam([0.1, y + 0.1, z + s2 * 0.15], [0.15, y + 0.45, z + s2 * 0.55], 0.06, '#d0c8b0'); P.beam([0.15, y + 0.45, z + s2 * 0.55], [0.2, y + 0.75, z + s2 * 0.45], 0.05, '#d0c8b0'); } } }
      else if (d.k === 'tripwire') { const w = d.w || 8; P.use('wood'); for (const s2 of [-1, 1]) jTube(P, [s2 * w / 2, -0.1, 0], [s2 * w / 2, 0.5, 0], 0.05, 0.04, '#6a5a3a', 5);   // растяжка: колышки, тонкий трос, банка с камешками
        P.use('rubber'); P.beam([-w / 2, 0.35, 0], [w / 2, 0.35, 0], 0.025, '#c8b890'); P.use('metal'); P.cyl(0.07, 0.15, w / 2 - 0.2, 0.25, 0, '#8a7a5a', 8); }
      else if (d.k === 'hnet') { const w = d.w || 6, H2 = 4.2; P.use('wood'); for (const s2 of [-1, 1]) jTube(P, [s2 * w / 2, -0.2, 0], [s2 * w / 2, H2 + 0.4, 0], 0.11, 0.09, '#6a5a3a', 6);   // сеть-ловушка, подвешенная между жердями
        P.use('canvas'); const sag = (x, y) => [x, y - 0.5 * (1 - Math.pow(2 * x / w, 2)) * (y / H2), 0.15 * Math.sin(x * 1.3)]; for (let k = 0; k <= 12; k++) { const x = -w / 2 + 0.2 + k * (w - 0.4) / 12; P.beam(sag(x, H2), sag(x, 1.4), 0.03, '#8a7a5a'); }
        for (let j = 0; j <= 8; j++) { const y = 1.4 + j * (H2 - 1.4) / 8; let pv = sag(-w / 2 + 0.2, y); for (let k = 1; k <= 10; k++) { const c = sag(-w / 2 + 0.2 + k * (w - 0.4) / 10, y); P.beam(pv, c, 0.03, '#8a7a5a'); pv = c; } } P.beam([-w / 2, H2 + 0.2, 0], [w / 2, H2 + 0.2, 0], 0.05, '#a89870'); }
      else if (d.k === 'mudtrack') { }   // метка развилки
      else if (d.k === 'baskets') { const Rb = rng(((d.x * 3 + d.z * 7) | 0) + 4); P.use('canvas'); for (let k = 0; k < 3; k++) { const x = (Rb() - 0.5) * 1.6, z = (Rb() - 0.5) * 1.2; P.add(new THREE.CylinderGeometry(0.35, 0.26, 0.4, 10, 1, true), '#a08a5a', x, 0.2, z); P.add(new THREE.TorusGeometry(0.34, 0.03, 4, 12), '#8a7448', x, 0.4, z, 0, Math.PI / 2, 0); } }   // плетёные корзины
      else if (d.k === 'fruit') { const Rb = rng(((d.x * 5 + d.z * 3) | 0) + 8); P.use('foliage'); for (let k = 0; k < 9; k++) P.add(new THREE.SphereGeometry(0.13, 6, 5), k % 3 ? '#8a6a2a' : '#6a7a2a', (Rb() - 0.5) * 1.6, 0.1, (Rb() - 0.5) * 1.2); }   // рассыпанные плоды
      else if (d.k === 'pavers') { const w = d.w || 10, dd = d.d || 4, Rp = rng(((d.x * 11 + d.z * 7) | 0) + 13), S = 1.15, br = d.broken || 0; P.use('rock');   // мостовая из плит: щели, сколы, мох, выпавшие плиты, лужи
        for (let x = -w / 2; x < w / 2 - 0.3; x += S) for (let z = -dd / 2; z < dd / 2 - 0.3; z += S * (0.8 + Rp() * 0.4)) { if (Rp() < br) continue; const cw = S * (0.82 + Rp() * 0.12), cd = S * (0.7 + Rp() * 0.2); P.add(new THREE.BoxGeometry(cw, 0.14, cd), ['#7e7e6c', '#8a8a78', '#747462', '#909080'][(Rp() * 4) | 0], x + S / 2, 0.06 + (Rp() - 0.5) * 0.04, z + cd / 2, (Rp() - 0.5) * 0.1, (Rp() - 0.5) * 0.04, (Rp() - 0.5) * 0.04); }
        if (d.puddles) for (let k = 0; k < 6; k++) { Rp(); Rp(); Rp(); Rp(); }   // лужи — отдельной сеткой (addPuddle в buildWorld)
        P.use('foliage'); for (let k = 0; k < w * dd * 0.04; k++) P.box(0.3 + Rp() * 0.6, 0.05, 0.3 + Rp() * 0.6, (Rp() - 0.5) * w, 0.14, (Rp() - 0.5) * dd, '#4e6e2c'); }
      else if (d.k === 'jarch') { const w = d.w || 6; P.use('rock'); for (let k = 0; k <= 10; k++) { const a = Math.PI * k / 10; P.add(new THREE.BoxGeometry(0.9, 0.7, 1.5), k % 2 ? '#86866e' : '#949482', -Math.cos(a) * w / 2, 5.6 + Math.sin(a) * w / 2 * 0.9, 0, 0, 0, a - Math.PI / 2); }   // арка: свод из клиньев, резной замковый камень, лианы
        P.box(w + 2, 1.0, 1.6, 0, 5.6 + w / 2 * 0.9 + 0.3, 0, '#7e7e6c'); P.box(1.2, 1.4, 1.7, 0, 5.6 + w / 2 * 0.9 - 0.4, 0, '#a2a290'); P.box(0.6, 0.3, 1.8, 0, 5.6 + w / 2 * 0.9 + 0.1, 0, '#3a3a32');
        P.use('foliage'); for (let k = 0; k < 8; k++) { const x = (k / 7 - 0.5) * w * 1.1, y0 = 5.6 + Math.sin(Math.PI * (k / 7)) * w / 2 * 0.9; P.beam([x, y0, 0.8], [x + 0.2, y0 - 1.5 - (k % 3), 0.85], 0.05, '#4e5a2a'); P.add(new THREE.IcosahedronGeometry(0.4, 0).scale(1, 0.6, 0.6), '#3e6a24', x, y0 + 0.3, 0.6); } }
      else if (d.k === 'roots') { const w = d.w || 12, Rr = rng(((d.x * 9 + d.z * 5) | 0) + 3); P.use('bark');   // корни дерева, сползающие по склону храма
        for (let k = 0; k < 9; k++) { let pv = [(Rr() - 0.5) * 3, 14 + Rr() * 2, (Rr() - 0.5) * 3]; const dx = -1 - Rr() * 1.5, dz = (Rr() - 0.5) * w * 0.9; for (let i = 1; i <= 8; i++) { const t = i / 8, c = [pv[0] + dx * 1.4 + Math.sin(i + k) * 0.5, 14 * (1 - t) + 0.2, dz * t + (Rr() - 0.5) * 0.6]; P.beam(pv, c, 0.45 - t * 0.25, '#5e5040'); pv = c; } } }
      else if (d.k === 'bwalk') { const L = d.w || 6, Wd = d.d || 2.4, Rb = rng(((d.x * 7 + d.z * 13) | 0) + 5), br = d.broken || 0.07, wc = ['#7a6448', '#6e5a40', '#86704e', '#5e4c36']; P.use('wood');   // мостки на сваях: прогоны, доски с щелями и провалами, сваи, верёвочные перила с провисом, мох
        for (const s of [-1, 1]) P.box(L, 0.14, 0.16, 0, 0.0, s * (Wd / 2 - 0.3), '#4e4030');
        for (let x = -L / 2; x < L / 2 - 0.2; x += 0.36) { if (Rb() < br) continue; const tl = Rb() < 0.07; P.add(new THREE.BoxGeometry(0.3, 0.06, Wd + (Rb() - 0.5) * 0.3), wc[(Rb() * 4) | 0], x + 0.18, 0.18 + (tl ? -0.05 : 0), (Rb() - 0.5) * 0.12, tl ? (Rb() - 0.5) * 0.25 : 0, (Rb() - 0.5) * 0.06, (Rb() - 0.5) * 0.03); }
        const PX = []; for (let x = -L / 2 + 0.4; x < L / 2; x += 2.0) PX.push(x);
        for (const s of [-1, 1]) { for (const x of PX) { const hp = 1.05 + Rb() * 0.25; P.add(new THREE.CylinderGeometry(0.09, 0.11, hp + 1.3, 6), '#4a3c2c', x, (hp - 1.3) / 2, s * (Wd / 2 - 0.05), (Rb() - 0.5) * 0.08, 0, (Rb() - 0.5) * 0.08); }
          for (let i = 0; i + 1 < PX.length; i++) { const x0 = PX[i], x1 = PX[i + 1], xm = (x0 + x1) / 2, z = s * (Wd / 2 - 0.05); P.beam([x0, 1.0, z], [xm, 0.82, z], 0.025, '#8a7a5a'); P.beam([xm, 0.82, z], [x1, 1.0, z], 0.025, '#8a7a5a'); }
          P.use('foliage'); for (let k = 0; k < L / 2.5; k++) { const Lm = 0.3 + Rb() * 0.5; P.box(0.08, Lm, 0.05, (Rb() - 0.5) * L, -Lm + 0.05, s * (Wd / 2 - 0.25), '#5e6e3a'); } P.use('wood'); } }
      else if (d.k === 'canoe') { P.use('wood'); const g = new THREE.CylinderGeometry(0.5, 0.5, 4.2, 14, 1, true, Math.PI, Math.PI); g.rotateZ(Math.PI / 2); g.scale(1, 0.75, 1); P.add(g, '#5e4a34', 0, 0.42, 0, 0.12, 0, 0.04);   // долблёнка у берега
        P.box(3.9, 0.04, 0.72, 0, 0.1, 0, '#2e2418'); for (const s of [-1, 1]) { P.beam([-2.1, 0.44, s * 0.48], [2.1, 0.44, s * 0.48], 0.05, '#6a5438'); const c = new THREE.ConeGeometry(0.42, 0.7, 10); c.rotateZ(-s * Math.PI / 2); P.add(c, '#5e4a34', s * 2.4, 0.3, 0); }
        P.beam([0.6, 0.15, -0.2], [1.8, 0.5, 2.2], 0.05, '#6a5438'); P.box(0.3, 0.04, 0.9, 1.9, 0.42, 2.4, '#6a5438'); }
      else if (d.k === 'lily') { const Rl = rng(((d.x * 13 + d.z * 7) | 0) + 9), y = d.yo || 0.5; P.use('foliage'); for (let k = 0; k < 10; k++) { const x = (Rl() - 0.5) * 3.6, z = (Rl() - 0.5) * 2.8, r = 0.22 + Rl() * 0.3;   // кувшинки
          P.add(new THREE.CylinderGeometry(r, r, 0.02, 10, 1, false, 0.4, 5.9), Rl() < 0.5 ? '#4a7a2e' : '#3e6a28', x, y + 0.012, z, 0, Rl() * 6.28, 0); if (Rl() < 0.3) { P.add(new THREE.ConeGeometry(0.12, 0.14, 7), '#ece4ea', x, y + 0.09, z, Math.PI, 0, 0); P.add(new THREE.SphereGeometry(0.045, 5, 4), '#e8c040', x, y + 0.12, z); } } }
      else if (d.k === 'duckweed') { const Rl = rng(((d.x * 3 + d.z * 11) | 0) + 2), y = d.yo || 0.5; P.use('canvas'); for (let k = 0; k < 9; k++) { const g = new THREE.CircleGeometry(0.3 + Rl() * 0.7, 8); g.rotateX(-Math.PI / 2); g.scale(1, 1, 0.6 + Rl() * 0.6); P.add(g, Rl() < 0.5 ? '#4a6428' : '#3e5a24', (Rl() - 0.5) * 3.6, y + 0.008, (Rl() - 0.5) * 3, 0, Rl() * 6.28, 0); } }   // ряска
      else if (d.k === 'knees') { const Rl = rng(((d.x * 5 + d.z * 17) | 0) + 6), y = d.yo || 0.5; P.use('bark'); for (let k = 0; k < 6; k++) { const h = 0.5 + Rl() * 0.9, r = 0.1 + Rl() * 0.14; P.add(new THREE.ConeGeometry(r, h + 0.6, 6), '#5e5446', (Rl() - 0.5) * 2.6, y + (h - 0.6) / 2, (Rl() - 0.5) * 2.2, (Rl() - 0.5) * 0.2, 0, (Rl() - 0.5) * 0.2); } }   // «колени» корней из воды
      else if (d.k === 'spit') { P.use('wood'); for (const s of [-1, 1]) { P.beam([s * 1.3, -0.1, 0], [s * 1.3, 1.2, 0], 0.06, '#5e4830'); P.beam([s * 1.3, 1.0, 0], [s * 1.5, 1.4, 0.15], 0.04, '#5e4830'); P.beam([s * 1.3, 1.0, 0], [s * 1.1, 1.4, -0.15], 0.04, '#5e4830'); }   // вертел над костром: рогатины, прут, мясо
        P.use('metal'); P.beam([-1.6, 1.18, 0], [1.7, 1.18, 0], 0.025, '#3a3430'); P.use('canvas'); for (const x of [-0.4, 0.35]) P.add(new THREE.SphereGeometry(0.28, 8, 6).scale(1.4, 0.8, 0.8), '#6a3a22', x, 1.18, 0); }
      else if (d.k === 'logseat') { const w = d.w || 2.6; P.use('bark'); const g = new THREE.CylinderGeometry(0.26, 0.28, w, 10); g.rotateZ(Math.PI / 2); P.add(g, '#5e4a34', 0, 0.55, 0); P.use('wood'); for (const s of [-1, 1]) { P.add(new THREE.CylinderGeometry(0.22, 0.24, 0.32, 8), '#6a5438', s * (w / 2 - 0.4), 0.16, 0); P.add(new THREE.CircleGeometry(0.26, 10), '#a08460', s * w / 2 + s * 0.005, 0.55, 0, 0, s * Math.PI / 2, 0); } P.box(w - 0.4, 0.03, 0.22, 0, 0.8, 0, '#7a6448'); }   // бревно-скамья на чурбаках
      else if (d.k === 'stump') { P.use('bark'); P.add(new THREE.CylinderGeometry(0.42, 0.5, 0.55, 10), '#5e4a34', 0, 0.27, 0); P.use('wood'); P.add(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 10), '#a08460', 0, 0.56, 0); }
      else if (d.k === 'hiderack') { const w = d.w || 4; P.use('wood'); for (const s of [-1, 1]) jTube(P, [s * w / 2, -0.2, 0], [s * w / 2, 2.3, 0], 0.07, 0.06, '#6a5a3a', 6); P.beam([-w / 2 - 0.2, 2.15, 0], [w / 2 + 0.2, 2.15, 0], 0.05, '#6a5a3a'); P.beam([-w / 2, 0.4, 0], [w / 2, 0.4, 0], 0.04, '#6a5a3a');   // рама со шкурами
        const nH = Math.max(1, Math.round(w / 1.6)); P.use('canvas'); for (let k = 0; k < nH; k++) { const x = -w / 2 + (k + 0.5) * w / nH, g = new THREE.CircleGeometry(0.75, 9); g.scale(0.85, 1.15, 1); P.add(g, ['#8a6a44', '#a07a4a', '#6e5236'][k % 3], x, 1.25, 0.03); const g2 = g.clone(); g2.rotateY(Math.PI); P.add(g2, '#5e4630', x, 1.25, 0.01); for (const s of [-1, 1]) P.beam([x + s * 0.5, 2.15, 0.02], [x + s * 0.55, 1.85, 0.03], 0.015, '#8a7a5a'); } }
      else if (d.k === 'weaprack') { P.use('wood'); P.beam([-1.2, 1.4, 0], [1.2, 1.4, 0], 0.05, '#6a5a3a'); P.beam([-1.2, 0.3, 0.25], [1.2, 0.3, 0.25], 0.05, '#6a5a3a'); for (const s of [-1, 1]) P.beam([s * 1.2, -0.1, 0], [s * 1.2, 1.6, 0], 0.06, '#6a5a3a');   // стойка с копьями и луками
        for (let k = 0; k < 6; k++) { const x = -1.0 + k * 0.4; P.beam([x, 0.05, 0.3], [x + 0.05, 2.6, -0.05], 0.025, '#8a7448'); P.use('metal'); P.add(new THREE.ConeGeometry(0.05, 0.3, 4), '#9a9a90', x + 0.05, 2.75, -0.05); P.use('wood'); }
        for (const x of [0.7, 1.0]) { const g = new THREE.TorusGeometry(0.7, 0.025, 4, 12, Math.PI * 0.9); g.rotateZ(-Math.PI * 0.45); P.add(g, '#5e4228', x, 1.0, -0.15, 0, Math.PI / 2, 0); } }
      else if (d.k === 'spikepit') { const r = d.r || 3.5, Rp = rng(((d.x * 3 + d.z * 7) | 0) + 1); P.use('rock'); const ring = new THREE.TorusGeometry(r, 0.5, 5, 20); ring.rotateX(Math.PI / 2); ring.scale(1, 0.5, 1); P.add(ring, '#5a4630', 0, 0.05, 0);   // яма с кольями: тёмное дно, земляной вал, торчащие колья
        const g = new THREE.CircleGeometry(r - 0.2, 22); g.rotateX(-Math.PI / 2); P.add(g, '#1e1610', 0, 0.03, 0); P.use('wood'); for (let k = 0; k < 26; k++) { const a = Rp() * 6.28, rr = Math.sqrt(Rp()) * (r - 0.6), h = 0.5 + Rp() * 0.5; P.add(new THREE.ConeGeometry(0.07, h, 5), '#9a8050', Math.cos(a) * rr, h / 2 - 0.05, Math.sin(a) * rr, (Rp() - 0.5) * 0.3, 0, (Rp() - 0.5) * 0.3); } }
      else if (d.k === 'beartrap') { P.use('metal'); const g = new THREE.TorusGeometry(0.4, 0.04, 4, 16); g.rotateX(Math.PI / 2); P.add(g, '#4a4440', 0, 0.06, 0); for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28; P.add(new THREE.ConeGeometry(0.03, 0.14, 4), '#6a6460', Math.cos(a) * 0.4, 0.14, Math.sin(a) * 0.4); }   // капкан с цепью
        P.box(0.2, 0.04, 0.2, 0, 0.02, 0, '#5a5450'); for (let k = 0; k < 6; k++) P.add(new THREE.TorusGeometry(0.07, 0.015, 4, 8), '#4a4440', 0.5 + k * 0.13, 0.03, 0.05 * Math.sin(k), k % 2 ? Math.PI / 2 : 0, 0, 0); }
      else if (d.k === 'hpad') { const r = d.r || 9; P.use('concrete'); const g = new THREE.CylinderGeometry(r, r + 0.3, 0.22, 8); g.rotateY(Math.PI / 8); P.add(g, '#55585a', 0, 0.11, 0);   // вертолётная площадка: восьмиугольник, жёлтое кольцо, белая «H», огни по краю
        const ring = new THREE.RingGeometry(r * 0.6, r * 0.67, 40); ring.rotateX(-Math.PI / 2); P.add(ring, '#d8b020', 0, 0.23, 0);
        P.box(0.8, 0.02, 4.6, -1.5, 0.22, 0, '#e8e8e4'); P.box(0.8, 0.02, 4.6, 1.5, 0.22, 0, '#e8e8e4'); P.box(2.2, 0.02, 0.8, 0, 0.22, 0, '#e8e8e4');
        for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28, x = Math.cos(a) * r * 0.92, z = Math.sin(a) * r * 0.92; for (let j = -2; j <= 2; j++) P.box(0.5, 0.02, 0.22, x - Math.sin(a) * j * 0.7, 0.22, z + Math.cos(a) * j * 0.7, j % 2 ? '#1a1a1a' : '#d8b020'); }
        P.use('metal'); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28 + 0.39, x = Math.cos(a) * (r - 0.3), z = Math.sin(a) * (r - 0.3); P.add(new THREE.CylinderGeometry(0.14, 0.18, 0.25, 8), '#2a2a28', x, 0.34, z); P.add(new THREE.SphereGeometry(0.13, 8, 6), '#ff2a1a', x, 0.52, z); } }
      else if (d.k === 'chemdrums') { P.use('metal'); const pos = [[-0.7, -0.4], [0, -0.45], [0.7, -0.4], [-0.35, 0.3], [0.35, 0.32]], Rc = rng(((d.x * 5 + d.z * 9) | 0) + 3);   // бочки с химикатами: синие и жёлтые, знак опасности
        for (const [x, z] of pos) { const col = Rc() < 0.55 ? '#2a4a8a' : '#c8a820'; P.add(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12), col, x, 0.45, z); for (const y of [0.3, 0.6]) P.add(new THREE.TorusGeometry(0.3, 0.02, 4, 12), '#1e1e1e', x, y, z, Math.PI / 2, 0, 0); P.box(0.3, 0.3, 0.02, x, 0.3, z + 0.3, '#e8d020'); P.add(new THREE.CircleGeometry(0.08, 8), '#1a1a1a', x, 0.45, z + 0.315); } }
      else if (d.k === 'woodpile') { const w = d.w || 4, Rw = rng(((d.x * 7 + d.z * 5) | 0) + 2); P.use('bark');   // поленница под снегом: торцы поленьев рядами, стойки, снежная шапка
        for (let y = 0; y < 5; y++) for (let x = -w / 2 + 0.17; x < w / 2 - 0.1; x += 0.32) { const g = new THREE.CylinderGeometry(0.15, 0.15, 1.0, 7); g.rotateX(Math.PI / 2); P.add(g, Rw() < 0.5 ? '#6a5236' : '#5e4830', x + (y % 2) * 0.08, 0.16 + y * 0.29, 0); P.use('wood'); P.add(new THREE.CircleGeometry(0.13, 7), Rw() < 0.5 ? '#c8a878' : '#b89868', x + (y % 2) * 0.08, 0.16 + y * 0.29, 0.505); P.use('bark'); }
        P.use('wood'); for (const s of [-1, 1]) P.box(0.12, 1.7, 0.12, s * (w / 2 + 0.05), 0, 0, '#4a3a28'); P.use('plaster'); P.box(w + 0.3, 0.22, 1.2, 0, 1.6, 0, '#eef3f7'); P.add(new THREE.SphereGeometry(0.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(w / 1.2, 0.25, 1), '#f2f6f9', 0, 1.8, 0); }
      else if (d.k === 'fkitchen') { P.use('metal'); P.box(2.6, 0.1, 1.5, 0, 0.7, 0, '#3a3e30'); for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(0.42, 0.42, 0.18, 14); g.rotateX(Math.PI / 2); P.add(g, '#2a2a28', -0.3, 0.42, s * 0.85); }   // полевая кухня: прицеп, котёл, топка, труба, дышло, снег
        P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.9, 14), '#4e5636', -0.4, 1.25, 0); P.add(new THREE.CylinderGeometry(0.6, 0.6, 0.1, 14), '#3a3e30', -0.4, 1.75, 0); P.box(0.9, 0.8, 1.1, 0.8, 0.8, 0, '#4e5636'); P.box(0.3, 0.25, 0.04, 0.8, 0.95, 0.57, '#ff8a3a');
        P.add(new THREE.CylinderGeometry(0.1, 0.1, 1.6, 8), '#2a2a28', 1.0, 2.4, 0); P.beam([1.3, 0.75, 0], [2.6, 0.3, 0], 0.05, '#3a3e30'); P.use('plaster'); P.add(new THREE.CylinderGeometry(0.58, 0.6, 0.08, 14), '#f2f6f9', -0.4, 1.84, 0); P.box(0.95, 0.06, 1.15, 0.8, 1.6, 0, '#f2f6f9'); }
      else if (d.k === 'shelter') { const W2 = (d.w || 5) / 2, D2 = (d.d || 3.4) / 2; P.use('wood'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.1, b < 0 ? 2.5 : 2.1, 0.1, a * W2, 0, b * D2, '#5a4630');   // навес-брезент со снегом, стол и лавки
        P.use('canvas'); const g = new THREE.BoxGeometry(W2 * 2 + 0.4, 0.05, D2 * 2 + 0.5); g.rotateX(Math.atan2(0.4, D2 * 2)); P.add(g, '#8a8a78', 0, 2.33, 0); P.use('plaster'); const g2 = g.clone(); P.add(g2, '#f2f6f9', 0, 2.4, 0);
        P.use('wood'); P.box(W2 * 1.4, 0.06, 0.8, 0, 0.75, 0, '#6a5236'); for (const s of [-1, 1]) { P.box(W2 * 1.4, 0.05, 0.3, 0, 0.42, s * 0.75, '#6a5236'); for (const x of [-W2 * 0.6, W2 * 0.6]) P.box(0.08, 0.75, 0.08, x, 0, s * 0.3, '#5a4630'); } }
      else if (d.k === 'snownet') { const W2 = (d.w || 6) / 2, D2 = (d.d || 5) / 2, Rn = rng(((d.x * 3 + d.z * 11) | 0) + 4); P.use('wood'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.box(0.1, 2.2, 0.1, a * W2, 0, b * D2, '#5a4630'); P.box(0.12, 2.7, 0.12, 0, 0, 0, '#5a4630');   // белая масксеть: провисающая сетка-шатёр с лоскутами
        P.use('canvas'); { const NX = 14, NZ = 12, pos = [], idx = []; for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { const x = -W2 * 1.08 + 2.16 * W2 * i / NX, z = -D2 * 1.08 + 2.16 * D2 * j / NZ, e = Math.max(Math.abs(x) / W2, Math.abs(z) / D2);   // белая масксеть: сплошное полотно, провисает между жердями, края свисают
            pos.push(x, 2.65 - 0.55 * Math.min(1, e) - (e > 1 ? (e - 1) * 9 : 0) - 0.12 * Math.sin(i * 1.3) * Math.sin(j * 1.1), z); }
          for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = j * (NX + 1) + i; idx.push(k, k + NX + 1, k + 1, k + 1, k + NX + 1, k + NX + 2); }
          const uv = []; for (let k = 0; k < pos.length; k += 3) uv.push(pos[k] / W2, pos[k + 2] / D2); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); P.add(g, '#d6dad6', 0, 0, 0); }
        for (let k = 0; k < 70; k++) { const x = (Rn() - 0.5) * 2 * W2, z = (Rn() - 0.5) * 2 * D2, y = 2.65 - 0.55 * Math.max(Math.abs(x) / W2, Math.abs(z) / D2); P.add(new THREE.BoxGeometry(0.35 + Rn() * 0.3, 0.03, 0.2 + Rn() * 0.2), Rn() < 0.5 ? '#eef1ee' : '#bfc4bf', x, y + 0.03, z, (Rn() - 0.5) * 0.4, Rn() * 3, (Rn() - 0.5) * 0.4); } }
      else if (d.k === 'icelake') { const W2 = (d.w || 30) / 2, D2 = (d.d || 20) / 2, Ri = rng(((d.x * 9 + d.z * 5) | 0) + 3), Y = d.yo || 0;   // замёрзшее озеро: лёд, полыньи, сеть трещин, льдины у берега, снег пятнами
        P.use('metal'); const g = new THREE.CircleGeometry(1, 48); g.scale(W2, D2, 1); g.rotateX(-Math.PI / 2); P.add(g, '#a8c4d4', 0, Y + 0.06, 0);
        for (const [x, z, a, b] of [[-W2 * 0.3, D2 * 0.2, 3.2, 2.0], [W2 * 0.25, -D2 * 0.25, 2.4, 1.6], [-W2 * 0.05, D2 * 0.55, 1.6, 1.1]]) { const pg = new THREE.CircleGeometry(1, 20); pg.scale(a, b, 1); pg.rotateX(-Math.PI / 2); P.add(pg, '#1e3846', x, Y + 0.075, z); }
        P.use('rock'); for (let k = 0; k < 90; k++) { const a = Ri() * 6.28, rr = Math.sqrt(Ri()) * 0.7, x = Math.cos(a) * rr * W2, z = Math.sin(a) * rr * D2, L = 1.2 + Ri() * 3.4, an = Ri() * 6.28; P.add(new THREE.BoxGeometry(L, 0.012, 0.05), '#6e8a9c', x, Y + 0.08, z, 0, an, 0); }
        P.use('plaster'); for (let k = 0; k < 14; k++) { const a = Ri() * 6.28, rr = 0.2 + Ri() * 0.45, x = Math.cos(a) * rr * W2, z = Math.sin(a) * rr * D2, s = 0.45 + Ri() * 0.8; const fg = new THREE.CylinderGeometry(s, s * 1.05, 0.14, 5 + ((Ri() * 3) | 0)); P.add(fg, Ri() < 0.5 ? '#dde8ef' : '#c8dae6', x, Y + 0.1, z, 0, Ri() * 3, 0); }
        for (let k = 0; k < 14; k++) { const a = Ri() * 6.28, rr = Math.sqrt(Ri()) * 0.8, s = 1 + Ri() * 2.5; P.add(new THREE.CircleGeometry(s, 9).scale(1, 0.6, 1).rotateX(-Math.PI / 2), '#e8eef3', Math.cos(a) * rr * W2, Y + 0.085, Math.sin(a) * rr * D2, 0, Ri() * 3, 0); } }
      else if (d.k === 'tline') { const w = d.w || 10, hp = 5.2; P.use('wood'); P.add(new THREE.CylinderGeometry(0.11, 0.14, hp, 7), '#5a4630', -w / 2, hp / 2 - 0.2, 0); P.box(0.08, 0.08, 1.3, -w / 2, hp - 0.7, 0, '#4e3c28');   // телефонная линия: столб, перекладина, изоляторы, два провода с провисом
        P.use('plaster'); for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.05, 0.06, 0.14, 6), '#e4e8ea', -w / 2, hp - 0.55, s * 0.55); P.add(new THREE.SphereGeometry(0.16, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#eef3f7', -w / 2, hp - 0.2, 0);
        P.use('metal'); for (const s of [-1, 1]) { let pv = [-w / 2, hp - 0.5, s * 0.55]; for (let k = 1; k <= 8; k++) { const t = k / 8, c = [-w / 2 + w * t, hp - 0.5 - 0.7 * Math.sin(Math.PI * t), s * 0.55]; P.beam(pv, c, 0.015, '#2a2a2a'); pv = c; } } }
      else if (d.k === 'avfence') { const w = d.w || 10, Ra = rng(((d.x * 5 + d.z * 7) | 0) + 5); P.use('bark');   // противолавинный забор: наклонные стойки с подпорками, горизонтальные брёвна, снег сверху
        for (let x = -w / 2; x <= w / 2 + 0.01; x += w / Math.round(w / 2.5)) { P.beam([x, -0.3, 0.5], [x, 2.6, -0.4], 0.1, '#5a4630'); P.beam([x, 1.6, -0.1], [x, -0.3, -1.6], 0.08, '#4e3c28'); }
        for (let k = 0; k < 5; k++) { const t = (k + 0.5) / 5, y = -0.3 + 2.9 * t, z = 0.5 - 0.9 * t; const g = new THREE.CylinderGeometry(0.12, 0.12, w + 0.6, 7); g.rotateZ(Math.PI / 2); P.add(g, Ra() < 0.5 ? '#6a543a' : '#5e4a34', (Ra() - 0.5) * 0.3, y, z + 0.14); }
        P.use('plaster'); P.add(new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(w / 2 + 0.2, 0.25, 0.4), '#eef3f7', 0, 2.65, -0.3); }
      else if (d.k === 'brazier') { P.use('metal'); for (let k = 0; k < 3; k++) { const a = k / 3 * 6.28; P.beam([Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45], [Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3], 0.03, '#2a2622'); }   // жаровня: бочка-корзина на ножках, угли, языки огня
        for (let k = 0; k < 10; k++) { const a = k / 10 * 6.28; P.beam([Math.cos(a) * 0.38, 0.85, Math.sin(a) * 0.38], [Math.cos(a) * 0.46, 1.45, Math.sin(a) * 0.46], 0.025, '#2a2622'); }
        P.add(new THREE.TorusGeometry(0.46, 0.03, 4, 14).rotateX(Math.PI / 2), '#2a2622', 0, 1.45, 0); P.add(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 12), '#ff6a1e', 0, 1.0, 0);
        for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28; P.add(new THREE.ConeGeometry(0.13, 0.55, 5), k % 2 ? '#ffb040' : '#ff7a28', Math.cos(a) * 0.15, 1.3, Math.sin(a) * 0.15); } }
      else if (d.k === 'scaffold') { const W2 = (d.w || 7) / 2, D2 = (d.d || 5) / 2, Hs = 1.5, pl = ['#7a6448', '#6e5a40', '#86704e'];   // деревянный помост: сваи, настил, перила, лестница, снег, стол
        P.use('wood'); for (const x of [-W2, 0, W2]) for (const z of [-D2, 0, D2]) P.box(0.2, Hs, 0.2, x, 0, z, '#5a4630'); for (const z of [-D2, D2]) P.box(W2 * 2, 0.18, 0.18, 0, Hs - 0.3, z, '#5a4630');
        for (let x = -W2 + 0.15; x < W2; x += 0.3) P.box(0.28, 0.08, D2 * 2 + 0.3, x, Hs, 0, pl[Math.abs((x * 7) | 0) % 3]);
        for (const [a, b, c, e] of [[-W2, -D2, W2, -D2], [-W2, -D2, -W2, D2], [W2, -D2, W2, D2], [W2 * 0.0, D2, W2, D2]]) { P.beam([a, Hs + 1.0, b], [c, Hs + 1.0, e], 0.05, '#5a4630'); P.beam([a, Hs + 0.5, b], [c, Hs + 0.5, e], 0.04, '#5a4630'); }
        for (const [x, z] of [[-W2, -D2], [W2, -D2], [-W2, D2], [W2, D2], [0, D2], [0, -D2]]) P.box(0.12, 1.05, 0.12, x, Hs, z, '#5a4630');
        for (let k = 0; k < 5; k++) P.box(1.5, 0.07, 0.34, -W2 * 0.5, Hs * (k + 1) / 6, D2 + 0.25 + (4 - k) * 0.33, pl[k % 3]); for (const s of [-1, 1]) P.beam([-W2 * 0.5 + s * 0.75, 0, D2 + 1.85], [-W2 * 0.5 + s * 0.75, Hs, D2], 0.07, '#5a4630');
        P.box(1.6, 0.8, 0.8, W2 * 0.3, Hs + 0.08, -D2 * 0.3, '#6a5236'); P.use('plaster'); P.box(W2 * 1.2, 0.05, D2 * 0.8, -W2 * 0.3, Hs + 0.09, D2 * 0.3, '#eef3f7'); P.box(1.6, 0.06, 0.8, W2 * 0.3, Hs + 0.89, -D2 * 0.3, '#eef3f7'); }
      else if (d.k === 'pshield') { const t = 1.05, ct = Math.cos(t), st = Math.sin(t), at = (px, py, off) => [px, 0.12 + py * ct + off * st, -py * st + off * ct];   // брошенный щит Пикми: большой щит наклонно в снегу, кант, кошачья лапа, розовые огни по краю
        P.use('metal'); { const [x, y, z] = at(0, 1.15, 0); P.add(new THREE.BoxGeometry(1.6, 2.4, 0.12), '#6a6e74', x, y, z, -t, 0, 0); }
        for (const [px, py, w2, h2] of [[0, 2.33, 1.7, 0.1], [0, -0.03, 1.7, 0.1], [-0.82, 1.15, 0.1, 2.4], [0.82, 1.15, 0.1, 2.4]]) { const [x, y, z] = at(px, py, 0.05); P.add(new THREE.BoxGeometry(w2, h2, 0.1), '#3a3e42', x, y, z, -t, 0, 0); }
        for (const [px, py, r] of [[0, 0.95, 0.34], [-0.33, 1.42, 0.13], [-0.11, 1.56, 0.13], [0.11, 1.56, 0.13], [0.33, 1.42, 0.13]]) { const [x, y, z] = at(px, py, 0.08); P.add(new THREE.CylinderGeometry(r, r, 0.04, 16).rotateX(Math.PI / 2), '#ff6ab4', x, y, z, -t, 0, 0); }
        for (let k = 0; k < 10; k++) { const py = 0.15 + k * 0.22; for (const s of [-1, 1]) { const [x, y, z] = at(s * 0.82, py, 0.1); P.add(new THREE.BoxGeometry(0.08, 0.1, 0.06), '#ff8ad0', x, y, z, -t, 0, 0); } }
        P.use('plaster'); P.add(new THREE.SphereGeometry(0.7, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.4, 0.3, 0.8), '#eef3f7', 0, 0.02, 0.4); }
      else if (d.k === 'sgate') { const gw = (d.w || 6.4) / 2, Hg = 10.5, D = 4.6, ra = gw, yc = 4.2, BC = ['#8c8982', '#7f7c75', '#98958d', '#73706a'];   // надвратная башня: пилоны, арка из клинчатых камней, створки распахнуты во двор (−z), герб, зубцы, снег
        P.use('rock'); for (const s of [-1, 1]) { P.box(2.8, Hg, D, s * (gw + 1.4), 0, 0, '#6e6b65'); for (let y = 0.4; y < Hg - 0.4; y += 0.68) for (const z of [D / 2 + 0.04, -D / 2 - 0.04]) P.box(2.7, 0.6, 0.1, s * (gw + 1.4) + (((y * 3) | 0) % 2 ? 0.2 : -0.2), y, z, BC[((y * 3) | 0) % 4]); }
        for (let x = -gw; x < gw; x += 0.5) { const yb = yc + Math.sqrt(Math.max(0, ra * ra - (x + 0.25) * (x + 0.25))); P.box(0.5, Hg - yb, D, x + 0.25, yb, 0, '#6e6b65'); }
        for (let k = 0; k <= 10; k++) { const t = k / 10 * Math.PI; for (const z of [D / 2 + 0.06, -D / 2 - 0.06]) P.add(new THREE.BoxGeometry(0.62, 1.1, 0.14), k % 2 ? '#8c8982' : '#98958d', Math.cos(t) * (ra + 0.5), yc + Math.sin(t) * (ra + 0.5), z, 0, 0, t - Math.PI / 2); }
        for (let y = 7.4; y < Hg - 0.3; y += 0.68) P.box(gw * 2, 0.6, 0.1, 0, y, D / 2 + 0.04, BC[((y * 3) | 0) % 4]);
        const nM = 7, Wt = gw * 2 + 5.6; for (const z of [D / 2 - 0.35, -D / 2 + 0.35]) for (let k = 0; k < nM; k++) P.box(Wt / nM * 0.56, 1.2, 0.7, -Wt / 2 + (k + 0.5) * Wt / nM, Hg, z, BC[k % 4]);
        P.use('metal'); P.box(1.2, 1.5, 0.1, 0, 8.3, D / 2 + 0.12, '#7a7e82'); P.box(0.8, 1.0, 0.06, 0, 8.55, D / 2 + 0.18, '#a6aaae');
        P.use('wood'); for (const s of [-1, 1]) { const hx = s * gw, ang = s * 1.25, cx = hx - s * Math.cos(1.25) * gw / 2, cz = -D / 2 - Math.sin(1.25) * gw / 2;
          P.add(new THREE.BoxGeometry(gw, 5.6, 0.22), '#4a3626', cx, 2.8, cz, 0, ang, 0); P.use('metal'); for (const y of [0.8, 2.8, 4.8]) P.add(new THREE.BoxGeometry(gw, 0.18, 0.26), '#2a2a2a', cx, y, cz, 0, ang, 0); P.use('wood'); }
        P.use('plaster'); P.box(Wt, 0.1, D - 1.4, 0, Hg + 0.02, 0, '#eef3f7'); for (const z of [D / 2 - 0.35, -D / 2 + 0.35]) for (let k = 0; k < nM; k++) P.box(Wt / nM * 0.58, 0.14, 0.74, -Wt / 2 + (k + 0.5) * Wt / nM, Hg + 1.2, z, '#eef3f7');
        for (let x = -Wt / 2; x < Wt / 2; x += 0.35) if (Math.abs(Math.sin(x * 12.99)) < 0.5) P.add(new THREE.ConeGeometry(0.05, 0.3 + Math.abs(Math.sin(x * 7.1)) * 0.8, 4), '#d6ecf6', x, Hg - 0.3, D / 2 + 0.14, Math.PI); }
      else if (d.k === 'bhatch') { const r = d.r || 8, ch = 1.0;   // гермоворота бункера: бетонный воротник с наклонной кромкой, рельс по кругу, две полукруглые створки разъехались, в щели — ступени шахты вниз и свет, жёлто-чёрная разметка
        const ring = [new THREE.Vector2(r, 0.1), new THREE.Vector2(r, ch), new THREE.Vector2(r + 1.4, ch), new THREE.Vector2(r + 3.2, 0)];
        P.use('concrete'); P.add(new THREE.LatheGeometry(ring, 40), '#8a8a86', 0, 0, 0); P.add(new THREE.LatheGeometry(ring.slice().reverse(), 40), '#5a5a56', 0, 0, 0);
        P.use('metal'); P.add(new THREE.TorusGeometry(r + 0.7, 0.12, 4, 48).rotateX(Math.PI / 2), '#3a3c3e', 0, ch + 0.05, 0);
        for (const [y, r0, r1, c, cw] of [[0.8, r - 1.3, r, '#4a4c4e', '#6a6c6e'], [0.55, r - 2.6, r - 1.3, '#3a3c3e', '#c8a060'], [0.32, r - 3.9, r - 2.6, '#2e3032', '#d8b070']]) { P.add(new THREE.RingGeometry(r0, r1, 36).rotateX(-Math.PI / 2), c, 0, y, 0); }
        P.cyl(r - 3.9, 0.05, 0, 0.06, 0, '#f0c878', 32); for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; P.box(0.4, 0.1, 0.12, Math.cos(a) * (r - 2.0), 0.6, Math.sin(a) * (r - 2.0), '#fff0c0', -a - Math.PI / 2); }
        for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; P.box(0.5, 0.3, 0.2, Math.cos(a) * (r - 0.5), 0.55, Math.sin(a) * (r - 0.5), '#ffd890', -a - Math.PI / 2); }
        for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(r - 0.1, r - 0.1, 0.55, 32, 1, false, s > 0 ? 0 : Math.PI, Math.PI); P.add(g, '#6a6e72', s * r * 0.46, ch + 0.28, 0);
          for (let k = 0; k < 4; k++) P.box(0.3, 0.12, r * 1.6, s * (r * 0.46 + 1.2 + k * 1.5), ch + 0.56, 0, '#5a5e62');
          for (let k = 0; k < 9; k++) P.add(new THREE.BoxGeometry(0.5, 0.05, (r * 1.9) / 9 * 0.55), k % 2 ? '#1a1a1a' : '#e0b020', s * (r * 0.46 + 0.4), ch + 0.57, -r * 0.95 + (k + 0.5) * r * 1.9 / 9); }
        for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283; if (k % 4 === 1) continue; P.add(new THREE.BoxGeometry(1.4, 0.04, 0.5), k % 2 ? '#1a1a1a' : '#e0b020', Math.cos(a) * (r + 4.2), 0.03, Math.sin(a) * (r + 4.2), 0, -a - Math.PI / 2 + 0.5, 0); } }
      else if (d.k === 'chkfloor') { const W2 = (d.w || 40) / 2, D2 = (d.d || 30) / 2, T = d.t || 2.5, fc = [['#e4dccb', '#d8cfbc'], ['#4a4640', '#56514a']]; P.use('rock');   /* мраморный пол «в шахматку» тронного зала */
        for (let x = -W2, i = 0; x < W2 - 0.1; x += T, i++) for (let z = -D2, j = 0; z < D2 - 0.1; z += T, j++) { const a = Math.min(T, W2 - x), b = Math.min(T, D2 - z); P.box(a - 0.04, 0.05, b - 0.04, x + a / 2, 0.04, z + b / 2, fc[(i + j) & 1][(i * 3 + j * 5) % 2]); } }
      else if (d.k === 'lfloor') { const W2 = (d.w || 40) / 2, D2 = (d.d || 30) / 2, fc = ['#3c3b37', '#42403c', '#383733', '#46443f']; P.use('concrete'); for (let x = -W2; x < W2 - 0.1; x += 4) for (let z = -D2; z < D2 - 0.1; z += 4) P.box(Math.min(3.92, W2 - x - 0.04), 0.05, Math.min(3.92, D2 - z - 0.04), x + Math.min(4, W2 - x) / 2, 0.04, z + Math.min(4, D2 - z) / 2, fc[(((x + z) / 4) & 3) ^ (((x * 7) | 0) & 1)] || fc[0]); }   /* бетонная плитка пола подземелья */
      else if (d.k === 'rtg') { const L = d.w || 16, D = d.d || 7, Hh = 11, Or = '#e08a1a'; P.use('metal');   /* козловой кран на пневмоходу: две рамы-ноги с тележками, верхние балки, тележка с кабиной, спредер на тросах */
        for (const sx of [-1, 1]) { for (const sz of [-1, 1]) { P.box(0.7, Hh, 0.7, sx * L / 2, 0.9, sz * D / 2, Or); P.use('rubber'); for (const k of [-0.7, 0.7]) P.add(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 12).rotateZ(Math.PI / 2), '#1a1a1a', sx * L / 2 + k, 0.55, sz * D / 2); P.use('metal'); P.box(2.4, 0.5, 0.9, sx * L / 2, 0.6, sz * D / 2, Or); }
          P.box(0.6, 0.8, D + 0.7, sx * L / 2, Hh * 0.45, 0, Or); P.beam([sx * L / 2, 1.0, -D / 2], [sx * L / 2, Hh * 0.45, D / 2], 0.18, Or); }
        for (const sz of [-1, 1]) { P.box(L + 1.4, 1.2, 0.8, 0, Hh + 0.9, sz * D / 2, Or); for (let x = -L / 2; x <= L / 2; x += 1.2) P.box(0.05, 0.8, 0.05, x, Hh + 2.1, sz * (D / 2 + 0.3), '#c8a020'); }
        P.box(3.2, 1.2, D + 0.8, 2, Hh + 2.1, 0, '#d0d0cc'); P.box(1.8, 1.6, 1.6, 2, Hh - 0.9, D / 2 - 1.2, Or); P.box(1.6, 0.8, 0.05, 2, Hh - 0.5, D / 2 - 0.38, '#3a4a54');
        for (const sz of [-1, 1]) P.beam([2, Hh + 0.9, sz * 0.8], [2, 4.6, sz * 0.8], 0.04, '#222'); P.box(6.2, 0.5, 2.5, 2, 4.2, 0, Or); }
      else if (d.k === 'rstacker') { P.use('metal'); const Rd = '#c02a22';   /* ричстакер: корпус, кабина, телескопическая стрела, спредер с контейнером */
        P.box(6, 1.4, 3, 0, 0.7, 0, Rd); P.box(1.8, 1.8, 1.6, -0.6, 2.1, 0.6, '#3a3c3e'); P.box(1.6, 1.0, 0.05, -0.6, 2.6, 1.42, '#3a4a54'); P.box(1.6, 1.6, 2.8, -2.4, 1.4, 0, Rd);
        P.use('rubber'); for (const x of [-2.2, 2.2]) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.85, 0.85, 0.7, 14).rotateX(Math.PI / 2), '#1a1a1a', x, 0.85, s * 1.5); P.use('metal');
        P.beam([-2.0, 2.4, 0], [4.4, 7.6, 0], 0.45, '#2a2c2e'); P.beam([0.6, 1.4, 0], [1.8, 4.4, 0], 0.2, '#3a3c3e'); P.box(1.0, 0.5, 6.4, 4.6, 6.9, 0, '#2a2c2e');
        P.box(2.2, 2.55, 6.0, 4.6, 4.2, 0, '#d8d8d0'); for (const s of [-1, 1]) P.box(0.04, 0.42, 5.4, 4.6 + s * 1.12, 5.3, 0, '#22a046'); }
      else if (d.k === 'wrail') { const L = d.w || 6, nP = Math.max(2, Math.round(L / 2.2)); P.use('wood');   /* деревянные перила тропы: столбы и две жерди */
        for (let k = 0; k < nP; k++) P.box(0.14, 1.1, 0.14, -L / 2 + k * L / (nP - 1), 0, 0, '#5a4430'); for (const y of [0.55, 1.0]) P.box(L, 0.08, 0.1, 0, y, 0, '#6a5038'); }
      else if (d.k === 'larm') { P.use('metal'); const Y = '#d8d6d0', Bl = '#2e5a8a';   /* наливной стояк на пирсе: колонна, шарнирные плечи-трубы, противовес, шланг вниз к танкеру (−z) */
        P.box(1.4, 0.4, 1.4, 0, 1.6, 0, '#5a5a56'); P.cyl(0.35, 6.5, 0, 2.0, 0, Y, 10); P.beam([0, 8.3, 0], [0, 10.6, -3.6], 0.22, Y); P.beam([0, 10.6, -3.6], [0, 4.6, -6.6], 0.2, Y); P.beam([0, 8.3, 0], [0, 9.2, 1.8], 0.16, Y); P.box(1.0, 1.0, 1.0, 0, 8.8, 2.0, '#3a3c3e');
        P.cyl(0.42, 0.4, 0, 8.1, 0, Bl, 10); P.cyl(0.36, 0.3, 0, 10.45, -3.6, Bl, 10); P.cyl(0.3, 1.0, 0, 3.6, -6.6, Bl, 10); }
      else if (d.k === 'ctree') { const Rt = rng(((d.x * 7 + d.z * 11) | 0) + 3); P.use('concrete'); P.cyl(0.9, 0.35, 0, 0, 0, '#9a968c', 12); P.use('bark'); P.cyl(0.14, 2.2, 0, 0, 0, '#4a3a2a', 7);   /* стриженое дерево в приствольном круге */
        P.use('foliage'); for (let k = 0; k < 7; k++) P.add(new THREE.IcosahedronGeometry(0.9 + Rt() * 0.4, 1), ['#4e6a2a', '#5a7a32', '#46622a'][k % 3], (Rt() - 0.5) * 1.1, 3.0 + Rt() * 1.0, (Rt() - 0.5) * 1.1); }
      else if (d.k === 'cypress') { P.use('bark'); P.cyl(0.1, 0.6, 0, 0, 0, '#3a2e22', 6); P.use('foliage'); P.add(new THREE.ConeGeometry(0.75, 4.2, 9), '#2e4a24', 0, 2.6, 0); P.add(new THREE.ConeGeometry(0.6, 2.6, 9), '#36542a', 0, 3.6, 0); }   /* кипарис-туя */
      else if (d.k === 'rcarpet') { const L = d.w || 20, Wc = d.d || 3.4; P.use('canvas'); P.box(L, 0.3, Wc, 0, 0, 0, '#9a1e1e'); for (const s of [-1, 1]) P.box(L, 0.31, 0.12, 0, 0, s * (Wc / 2 - 0.25), '#c8a040');   /* красная дорожка со стойками и канатом */
        P.use('metal'); if (!d.plain) for (let x = -L / 2 + 1; x <= L / 2; x += 2.4) for (const s of [-1, 1]) {   /* plain — без стоек с канатом */ P.cyl(0.05, 1.0, x, 0, s * (Wc / 2 + 0.4), '#c8a040', 8); P.cyl(0.18, 0.06, x, 0, s * (Wc / 2 + 0.4), '#c8a040', 10); if (x + 2.4 <= L / 2) P.beam([x, 0.85, s * (Wc / 2 + 0.4)], [x + 1.2, 0.65, s * (Wc / 2 + 0.4)], 0.03, '#7a1a1a'), P.beam([x + 1.2, 0.65, s * (Wc / 2 + 0.4)], [x + 2.4, 0.85, s * (Wc / 2 + 0.4)], 0.03, '#7a1a1a'); } }
      else if (d.k === 'gangway') { const L = d.w || 7, Hg = d.h || 4; P.use('metal'); const n2 = Math.round(L / 0.45);   /* трап на борт: наклонная лестница вдоль +x с перилами и фонариками */
        for (let k = 0; k < n2; k++) P.box(0.42, 0.06, 1.6, k * L / n2, 0.3 + k * Hg / n2, 0, '#6a6458'); for (const s of [-1, 1]) { P.beam([0, 0.3, s * 0.8], [L, Hg + 0.3, s * 0.8], 0.06, '#5a5e62'); P.beam([0, 1.3, s * 0.85], [L, Hg + 1.3, s * 0.85], 0.04, '#b8a060'); for (let k = 0; k <= 4; k++) P.beam([k * L / 4, 0.3 + k * Hg / 4, s * 0.85], [k * L / 4, 1.3 + k * Hg / 4, s * 0.85], 0.03, '#b8a060'); }
        P.beam([L * 0.5, 0, 0], [L * 0.5, 0.3 + Hg * 0.5, 0], 0.1, '#3a3c3e'); }
      else if (d.k === 'bflag') { P.use('metal'); P.cyl(0.07, 8, 0, 0, 0, '#c8a040', 8); P.add(new THREE.SphereGeometry(0.14, 8, 6), '#d8b040', 0, 8.1, 0); P.use('canvas'); P.box(0.04, 1.8, 2.6, 0, 6.0, 1.32, '#8a1c1c'); P.box(0.05, 0.7, 0.6, 0, 6.5, 1.3, '#d8b040'); }   /* флаг флотилии: красное полотнище с золотым якорем */
      else if (d.k === 'clamp') { P.use('metal'); const K = '#1e2022'; P.cyl(0.12, 4.2, 0, 0, 0, K, 8); P.cyl(0.25, 0.6, 0, 0, 0, K, 8); P.box(1.4, 0.08, 0.08, 0, 4.0, 0, K); for (const s of [-1, 1]) { P.box(0.36, 0.5, 0.36, s * 0.7, 3.6, 0, '#ffd890'); P.add(new THREE.ConeGeometry(0.3, 0.25, 4), K, s * 0.7, 4.0, 0, 0, Math.PI / 4, 0); } }   /* кованый фонарь на два плафона */
      else if (d.k === 'trails') { const L = d.w || 12; P.use('metal'); for (const s of [-0.72, 0.72]) { P.box(L, 0.06, 0.1, 0, 0.04, s, '#8a8a86'); P.box(L, 0.05, 0.3, 0, 0.02, s, '#4a4a46'); } P.use('concrete'); P.box(L, 0.03, 1.2, 0, 0.02, 0, '#5a5852'); }   /* трамвайный путь в асфальте */
      else if (d.k === 'zebra') { const L = d.w || 20, D = d.d || 4; P.use('concrete'); for (let x = -L / 2 + 0.4; x < L / 2; x += 1.0) P.box(0.55, 0.03, D, x, 0.03, 0, '#d8d6cc'); }   /* пешеходный переход */
      else if (d.k === 'lanes') { const L = d.w || 12; P.use('concrete'); for (let x = -L / 2 + 1; x < L / 2; x += 4) P.box(2.2, 0.03, 0.16, x, 0.03, 0, '#d8d6cc'); }   /* разметка: прерывистая */
      else if (d.k === 'twire') { const L = d.w || 30; P.use('metal'); for (const s of [-1, 1]) P.cyl(0.14, 7.5, s * L / 2, 0, 0, '#3a3c3e', 8); P.beam([-L / 2, 7.0, 0], [L / 2, 7.0, 0], 0.025, '#1a1a1a'); for (const x of [-2.2, 2.2]) P.box(0.04, 0.04, 16, x, 6.4, 0, '#1a1a1a'); }   /* опоры и поперечина контактной сети, провода над путями */
      else if (d.k === 'tlight') { P.use('metal'); P.cyl(0.1, 4.2, 0, 0, 0, '#2a2c2e', 8); P.box(0.4, 1.1, 0.35, 0, 3.4, 0, '#1e2022'); for (let k = 0; k < 3; k++) P.cyl(0.12, 0.06, 0, 3.55 + k * 0.32, 0.19, ['#2a8a3a', '#8a7a20', '#c02a1a'][k], 10); P.box(2.6, 0.08, 0.08, 1.3, 4.1, 0, '#2a2c2e'); P.box(0.35, 0.9, 0.3, 2.5, 3.3, 0, '#1e2022'); }   /* светофор с консолью */
      else if (d.k === 'shog') { P.use('rust'); for (const [ax, ay] of [[0.7, 0], [-0.7, 0.9], [0, -0.9]]) P.add(new THREE.BoxGeometry(2.4, 0.22, 0.22), '#5a3a28', 0, 0.75, 0, ax, ay, 0.62); }   /* стальной противотанковый ёж */
      else if (d.k === 'mfloor') { const W2 = (d.w || 60) / 2, D2 = (d.d || 18) / 2, T = 3, fc = ['#c8bca2', '#b8aa8e', '#8a4a3a', '#d4c8b0']; P.use('plaster'); const Rt = rng(((d.x * 3 + d.z * 5) | 0) + 9);   /* мраморный пол платформы: шахматка, розетки, трещины, жёлтая кромка */
        for (let x = -W2; x < W2 - 0.1; x += T) for (let z = -D2 + 1; z < D2 - 1.1; z += T) { const cx = x + T / 2, cz = z + T / 2, ix = Math.round(x / T), iz = Math.round(z / T), star = Math.abs(cz) < 2 && (ix % 4 === 0);
          P.box(T - 0.06, 0.08, Math.min(T, D2 - 1 - z) - 0.06, cx, 0.1, Math.min(cz, z + Math.min(T, D2 - 1 - z) / 2), star ? fc[2] : fc[((ix + iz) & 1) ? 0 : 1]); if (Rt() < 0.35) P.box(0.05, 0.02, 1 + Rt() * 2, cx + (Rt() - 0.5) * 2, 0.19, cz, '#4a4238'); }
        for (const s of [-1, 1]) { P.box(W2 * 2, 0.1, 0.5, 0, 0.1, s * (D2 - 0.75), '#c8a830'); P.box(W2 * 2, 0.16, 0.5, 0, 0.05, s * (D2 - 0.25), '#6a6458'); } }
      else if (d.k === 'tbed') { const L = d.w || 60, D = d.d || 6; P.use('rock'); P.box(L, 0.08, D, 0, 0.02, 0, '#262420'); for (const s of [-1, 1]) P.box(L, 0.5, 0.3, 0, 0, s * (D / 2 - 0.15), '#4a4640'); }   /* путевое корыто */
      else if (d.k === 'chand') { P.use('metal'); const G = '#b8903a'; P.beam([0, 5.0, 0], [0, 11, 0], 0.04, '#2a2620');   /* люстра на цепи: два кольца со свечами-плафонами */
        for (const [rr, y, nn] of [[1.3, 5.0, 10], [0.7, 4.4, 6]]) { P.add(new THREE.TorusGeometry(rr, 0.07, 6, 24).rotateX(Math.PI / 2), G, 0, y, 0); for (let k = 0; k < nn; k++) { const a = k * 6.283 / nn; P.box(0.14, 0.26, 0.14, Math.cos(a) * rr, y + 0.1, Math.sin(a) * rr, '#ffe6a0'); P.beam([Math.cos(a) * rr, y, Math.sin(a) * rr], [0, y + 1.3, 0], 0.025, G); } }
        P.add(new THREE.SphereGeometry(0.3, 8, 6), G, 0, 4.0, 0); }
      else if (d.k === 'gslime') { const r = d.r || 1.4, Rt = rng(((d.x * 11 + d.z * 3) | 0) + 7); P.use('concrete'); for (let k = 0; k < 6; k++) P.add(new THREE.CylinderGeometry(r * (0.3 + Rt() * 0.5), r * (0.35 + Rt() * 0.5), 0.05, 9), k % 2 ? '#6ad43a' : '#3a8a22', (Rt() - 0.5) * r * 1.4, 0.12 + k * 0.004, (Rt() - 0.5) * r * 1.4); }   /* светящаяся зелёная слизь */
      else if (d.k === 'yline') { const L = d.w || 12; P.use('concrete'); for (const s of [-0.15, 0.15]) P.box(L, 0.03, 0.12, 0, 0.03, s, '#d8b030'); }   /* двойная сплошная */
      else if (d.k === 'esteps') { const W = d.w || 12, D = d.d || 5, N = 5; P.use('concrete'); for (let i = 0; i < N; i++) P.box(W, (N - i) * 0.14, D / N + 0.02, 0, 0, -D / 2 + (i + 0.5) * D / N, i % 2 ? '#b8a890' : '#c4b49c');   /* парадные ступени (вверх к −z), щёки с перилами, площадка */
        P.box(W + 4, 0.7, 3.2, 0, 0, -D / 2 - 1.6, '#c4b49c'); for (const s of [-1, 1]) { P.box(0.8, 1.0, D, s * (W / 2 + 0.4), 0, 0, '#a89a84'); P.use('metal'); P.beam([s * (W / 2 + 0.4), 1.9, D / 2], [s * (W / 2 + 0.4), 1.9, -D / 2], 0.04, '#2a2a2a'); P.use('concrete'); } }
      else if (d.k === 'pring') { const r = d.r || 10; P.use('concrete'); for (const [rr, c] of [[r, '#7a6e62'], [r - 0.6, '#9a8e7e'], [r - 2.4, '#7a6e62'], [r - 3.0, '#8e8272']]) P.add(new THREE.RingGeometry(rr - 0.5, rr, 48).rotateX(-Math.PI / 2), c, 0, 0.1, 0); }   /* круговая мостовая вокруг фонтана */
      else if (d.k === 'sbarr') { const L = d.w || 2.5; P.use('metal'); const S = '#8a8c8e'; for (const sx of [-1, 1]) { P.box(0.06, 1.1, 0.06, sx * L / 2, 0.05, 0, S); P.box(0.06, 0.04, 0.7, sx * (L / 2 - 0.15), 0.02, 0, S); }   /* стальной барьер-ограждение */
        for (const y of [0.25, 1.1]) P.box(L, 0.05, 0.05, 0, y, 0, S); for (let x = -L / 2 + 0.2; x < L / 2; x += 0.2) P.box(0.025, 0.85, 0.025, x, 0.27, 0, S); }
      else if (d.k === 'gstair') { const W = d.w || 24, D = d.d || 8, N = 8; P.use('concrete'); for (let i = 0; i < N; i++) P.box(W, (i + 1) * 0.13, D / N + 0.02, 0, 0, -D / 2 + (i + 0.5) * D / N, i % 2 ? '#8a8884' : '#9a9894');   /* парадная лестница вниз к −z: ступени, балюстрады, тумбы с шарами */
        for (const sx of [-1, 1]) { P.box(1.2, 1.2, D, sx * (W / 2 + 0.6), 0, 0, '#7e7c78'); for (let z = -D / 2 + 0.3; z < D / 2; z += 0.5) P.cyl(0.1, 0.6, sx * (W / 2 + 0.6), 1.2, z, '#a4a29c', 6); P.box(1.3, 0.15, D, sx * (W / 2 + 0.6), 1.8, 0, '#8e8c88');
          for (const z of [-D / 2, D / 2]) { P.box(1.6, 2.2, 1.6, sx * (W / 2 + 0.6), 0, z, '#8e8c88'); P.add(new THREE.SphereGeometry(0.45, 10, 8), '#a4a29c', sx * (W / 2 + 0.6), 2.65, z); } } }
      else if (d.k === 'balus') { const L = d.w || 20; P.use('concrete'); P.box(L, 0.4, 0.8, 0, 0, 0, '#7e7c78'); for (let x = -L / 2 + 0.3; x < L / 2; x += 0.5) P.cyl(0.1, 0.6, x, 0.4, 0, '#a4a29c', 6); P.box(L, 0.15, 0.9, 0, 1.0, 0, '#8e8c88'); for (let x = -L / 2; x <= L / 2; x += 6.5) { P.box(0.9, 1.4, 0.9, x, 0, 0, '#8e8c88'); P.add(new THREE.SphereGeometry(0.32, 8, 6), '#a4a29c', x, 1.7, 0); } }   /* балюстрада террасы */
      else if (d.k === 'bollard') { P.use('metal'); P.cyl(0.28, 0.5, 0, 0, 0, '#2a2a2a', 10); P.cyl(0.4, 0.12, 0, 0.5, 0, '#2a2a2a', 10); P.cyl(0.32, 0.08, 0, 0, 0, '#3a3a3a', 10); }   /* кнехт */
      else if (d.k === 'spool') { P.use('wood'); for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(1.0, 1.0, 0.12, 16).rotateX(Math.PI / 2), '#8a6a44', 0, 1.0, s * 0.6); P.use('rubber'); P.add(new THREE.CylinderGeometry(0.7, 0.7, 1.1, 16).rotateX(Math.PI / 2), '#1a1a1a', 0, 1.0, 0); }   /* катушка кабеля */
      else if (d.k === 'catwalk') { const L = d.w || 20, Hc = d.hh || 4, Y = '#c8a020'; P.use('metal');   /* мостки на стойках: решётчатый настил, жёлтые перила, опоры через 3 м, лестница с одного конца (st: ±1) */
        P.box(L, 0.1, 1.4, 0, Hc, 0, '#4a4e52'); for (let x = -L / 2 + 0.4; x < L / 2; x += 0.5) P.box(0.04, 0.03, 1.3, x, Hc + 0.1, 0, '#2a2c2e');
        for (const s of [-1, 1]) { P.box(L, 0.06, 0.06, 0, Hc + 1.05, s * 0.68, Y); P.box(L, 0.05, 0.05, 0, Hc + 0.55, s * 0.68, Y); for (let x = -L / 2; x <= L / 2; x += 1.5) P.box(0.06, 1.05, 0.06, x, Hc, s * 0.68, Y); }
        for (let x = -L / 2 + 1; x < L / 2; x += 3) for (const s of [-1, 1]) P.box(0.16, Hc, 0.16, x, 0, s * 0.55, '#3a3e42');
        if (d.st) { const sg = d.st, x0 = sg * L / 2, n2 = Math.ceil(Hc / 0.3); for (let k = 0; k < n2; k++) P.box(0.3, 0.06, 1.2, x0 + sg * (k + 0.5) * 0.32, Hc - (k + 1) * Hc / n2, 0, '#4a4e52'); for (const s of [-1, 1]) P.beam([x0, Hc + 1.0, s * 0.62], [x0 + sg * n2 * 0.32, 1.0, s * 0.62], 0.04, Y); } }
      else if (d.k === 'tgate') { const gw = d.w || 12; P.use('concrete');   /* открытые гермоворота тоннеля: бетонная рама, створки отведены к стенам, жёлто-чёрные полосы, красный маяк */
        for (const s of [-1, 1]) { P.box(1.6, 6, 1.6, s * gw / 2, 0, 0, '#5a5752'); } P.box(gw + 1.6, 1.2, 1.6, 0, 6, 0, '#4e4b46'); P.use('metal');
        for (const s of [-1, 1]) { P.box(0.4, 5.2, gw * 0.3, s * (gw / 2 - 1.0), 0, gw * 0.15 + 0.8, '#5e6266'); for (let y = 0.6; y < 5; y += 1.2) P.box(0.08, 0.14, gw * 0.28, s * (gw / 2 - 1.25), y, gw * 0.15 + 0.8, '#3a3e42'); }
        for (let k = 0; k < 10; k++) P.box(gw / 10 * 0.5, 0.36, 0.06, -gw / 2 + (k + 0.5) * gw / 10, 6.4, 0.84, k % 2 ? '#1a1a1a' : '#e0b020'); P.box(0.7, 0.25, 0.25, 0, 7.3, 0.6, '#ff2a20');
        for (const s of [-1, 1]) for (let k = 0; k < 6; k++) P.box(0.06, 0.4, 0.5, s * (gw / 2 - 0.82), 0.3 + k * 0.9, 0.84, k % 2 ? '#1a1a1a' : '#e0b020'); }
      else if (d.k === 'adit') { P.use('wood'); const T = '#5a4228';   /* устье штольни в крепи: стойки, верхняк, подкосы, затяжки, чёрный провал, рельсы уходят внутрь, фонарь */
        P.box(4.6, 4.4, 0.6, 0, 0, -0.6, '#020202'); for (const s of [-1, 1]) { P.box(0.42, 4.2, 0.42, s * 2.3, 0, 0, T); P.beam([s * 2.3, 3.0, 0], [s * 1.5, 4.0, 0], 0.16, T); P.beam([s * 2.3, 0.4, 0.6], [s * 2.9, 0.0, 1.6], 0.16, T); }
        P.box(5.6, 0.5, 0.5, 0, 4.1, 0, T); P.box(6.2, 0.3, 1.2, 0, 4.6, -0.2, '#4a3826'); for (let k = -3; k <= 3; k++) P.box(0.18, 0.18, 1.6, k * 0.8, 4.85, -0.2, '#3a2c1e');
        P.use('metal'); for (const s of [-1, 1]) P.box(0.1, 0.12, 4, s * 0.72, 0.1, -0.6, '#6b6560'); P.box(0.3, 0.3, 0.3, 1.8, 3.4, 0.3, '#2a2a2a'); P.box(0.2, 0.2, 0.06, 1.8, 3.4, 0.46, '#ffd27a'); }
      else if (d.k === 'gcrack') { }   /* светящаяся трещина — в огнях карты (свечение) */
      else if (d.k === 'wlamp') { P.use('metal'); P.box(0.5, 0.5, 0.12, 0, 2.95, 0.06, '#2a2a2a'); P.box(0.36, 0.22, 0.3, 0, 3.1, 0.25, '#3a3a38'); P.box(0.3, 0.06, 0.24, 0, 3.0, 0.27, '#ffe6a8'); }   /* бра на стене (к +z) */
      else if (d.k === 'flamp') { P.use('metal'); P.cyl(0.12, 1.1, 0, 0, 0, '#2a2a2a', 8); P.cyl(0.16, 0.2, 0, 1.1, 0, '#ffd27a', 8); P.cyl(0.2, 0.05, 0, 1.3, 0, '#2a2a2a', 8); }   /* фонарь-столбик */
      else if (d.k === 'ymark') { const W2 = (d.w || 10) / 2, D2 = (d.d || 10) / 2; P.use('plaster'); for (const s of [-1, 1]) { P.box(W2 * 2, 0.02, 0.16, 0, 0.1, s * D2, '#c8a020'); P.box(0.16, 0.02, D2 * 2, s * W2, 0.1, 0, '#c8a020'); } for (let x = -W2 + 1; x < W2; x += 2) P.add(new THREE.BoxGeometry(0.16, 0.02, 0.9), '#c8a020', x, 0.1, D2 + 0.6, 0, 0.6, 0); }   /* жёлтая разметка зоны с косой штриховкой */
      else if (d.k === 'orail') { const L = d.w || 60; P.use('metal'); P.box(L, 0.5, 0.3, 0, 6.7, 0, '#4a4442'); P.box(L, 0.08, 0.7, 0, 6.65, 0, '#3a3634'); P.box(L, 0.08, 0.7, 0, 7.15, 0, '#3a3634');   /* подвесной рельс с тельферами: цепи и крюки */
        for (let x = -L / 2 + 6; x < L / 2; x += 9) { P.box(0.8, 0.5, 0.9, x, 6.1, 0, '#c8a020'); P.beam([x, 6.1, 0], [x, 3.6 + ((x * 3) & 1) * 0.8, 0], 0.04, '#2a2a2a'); P.add(new THREE.TorusGeometry(0.22, 0.06, 6, 12, Math.PI * 1.4), '#3a3a38', x, 3.4 + ((x * 3) & 1) * 0.8, 0, 0, 0, Math.PI * 0.8); } }
      else if (d.k === 'bdoor') { const gw = d.w || 7; P.use('concrete'); P.box(gw + 1.6, 6, 0.6, 0, 0, 0, '#4a4844'); P.use('metal'); P.box(gw, 5, 0.3, 0, 0, 0.3, '#5e6266'); P.box(0.08, 5, 0.32, 0, 0, 0.32, '#2a2a2a');   /* заваренные гермоворота на стене (к +z) */
        for (const s of [-1, 1]) { P.add(new THREE.BoxGeometry(Math.hypot(gw / 2 - 0.4, 4.4), 0.24, 0.12), '#44484c', s * gw / 4, 2.5, 0.5, 0, 0, s * Math.atan2(4.4, gw / 2 - 0.4)); P.box(gw / 2 - 0.3, 0.24, 0.12, s * gw / 4, 2.5, 0.5, '#44484c'); }
        for (let k = 0; k < 8; k++) P.box(gw / 8 * 0.5, 0.3, 0.06, -gw / 2 + (k + 0.5) * gw / 8, 0.15, 0.5, k % 2 ? '#1a1a1a' : '#e0b020'); P.box(0.7, 0.25, 0.2, 0, 5.4, 0.4, '#ff2a20'); for (let y = 0.5; y < 4.8; y += 0.35) P.box(0.12, 0.2, 0.1, 0.06, y, 0.5, '#8a6a4a'); }
      else if (d.k === 'redlamp') { P.use('metal'); P.box(0.6, 0.36, 0.24, 0, 2.9, 0, '#2a2a2a'); P.box(0.5, 0.26, 0.06, 0, 2.95, 0.13, '#ff2a20'); P.box(0.18, 0.06, 0.06, 0, 3.32, 0, '#2a2a2a'); }   // аварийная лампа на стене (к +z)
      else if (d.k === 'drain') { P.use('metal'); P.box(1.3, 0.03, 2.6, 0, 0.085, 0, '#1a1a1a'); for (let k = 0; k < 9; k++) P.box(1.2, 0.04, 0.1, 0, 0.095, -1.2 + k * 0.3, '#4a4a48'); }   // сток в полу
      else if (d.k === 'puddle') { }   // лужа — отдельной сеткой (addPuddle в buildWorld)
      else if (d.k === 'claw') { P.use('rock'); for (let k = 0; k < 4; k++) P.add(new THREE.BoxGeometry(0.1, 0.02, 1.8 - Math.abs(k - 1.5) * 0.3), '#3a1010', -0.45 + k * 0.3, 0.1, 0, 0, 0.15, 0); }   // следы когтей
      else if (d.k === 'hdoor') { const gw = d.w || 7, hw = gw / 2; P.use('concrete'); for (const s of [-1, 1]) P.box(0.9, 4.2, 1.8, s * (hw - 0.3), 0, 0, '#4a4844'); P.box(gw + 0.4, 0.8, 1.8, 0, 3.4, 0, '#4a4844');   // гермодверь в проёме: рама с жёлто-чёрными полосами, створка откатилась вбок вдоль стены
        P.use('metal'); for (let k = 0; k < 8; k++) for (const s of [-1, 1]) P.box(0.1, 0.4, 0.06, s * (hw - 0.75), 0.3 + k * 0.42, 0.92, k % 2 ? '#1a1a1a' : '#e0b020'); P.box(gw * 0.48, 3.2, 0.3, hw + gw * 0.2, 0, 1.0, '#5e6266'); P.box(gw * 0.4, 0.2, 0.34, hw + gw * 0.2, 1.4, 1.0, '#3a3e42'); P.cyl(0.35, 0.1, hw + gw * 0.2, 2.2, 1.18, '#3a3e42', 10); }
      else if (d.k === 'wpipes') { const L = d.w || 8; P.use('metal'); for (const [y, rr, c] of [[0.5, 0.18, '#4a3a30'], [0.95, 0.12, '#5a5e60'], [3.2, 0.2, '#5a4636']]) P.add(new THREE.CylinderGeometry(rr, rr, L, 8).rotateZ(Math.PI / 2), c, 0, y, 0.3); for (let x = -L / 2 + 1; x < L / 2; x += 2.4) P.box(0.1, 3.3, 0.3, x, 0.1, 0.15, '#2a2a2a'); }   // трубы вдоль стены
      else if (d.k === 'cellbed') { P.use('wood'); P.box(1.9, 0.14, 0.95, 0, 0, 0, '#5a4a38'); P.box(1.4, 0.12, 0.9, 0.2, 0.14, 0.05, '#4a3a2c'); P.use('metal'); P.cyl(0.18, 0.08, -1.4, 0, 0.6, '#6a6a66', 10); for (let k = 0; k < 6; k++) P.box(0.12, 0.08, 0.12, -1.6 + k * 0.25, 0, -0.8 + (k % 2) * 0.1, '#4a4a46'); }   // подстилка в клетке, миска, цепь
      else if (d.k === 'carpet') { P.use('wood'); P.box(d.w || 7, 0.02, d.d || 5, 0, 0.09, 0, '#8a6a3a'); P.box((d.w || 7) - 0.6, 0.025, (d.d || 5) - 0.6, 0, 0.092, 0, '#5a1e1a'); }   // ковёр
      else if (d.k === 'ivstand') { P.use('metal'); P.cyl(0.3, 0.04, 0, 0, 0, '#6a7074', 6); P.beam([0, 0, 0], [0, 2.0, 0], 0.03, '#9aa0a4'); P.box(0.22, 0.32, 0.08, 0.18, 1.6, 0, '#d8e8e0'); P.beam([0.18, 1.6, 0], [0.4, 0.9, 0.3], 0.01, '#c8d8d0'); }   // капельница
      else if (d.k === 'trough') { const L = d.w || 6; P.use('concrete'); P.box(L, 0.5, 1.2, 0, 0, 0, '#3a3430'); P.box(L, 0.08, 0.6, 0, 0.44, 0, '#ff6a1a'); P.box(L * 0.6, 0.04, 0.3, 0, 0.53, 0, '#ffb040'); }   // желоб с расплавом
      else if (d.k === 'slag') { P.use('rock'); const Rt = rng(((d.x * 11 + d.z * 5) | 0) + 9); P.add(new THREE.ConeGeometry(3.2, 2.4, 10), '#3a3634', 0, 1.2, 0); for (let k = 0; k < 7; k++) P.rock(Rt, 0.4 + Rt() * 0.6, 0.3 + Rt() * 0.4, 0.4 + Rt() * 0.6, (Rt() - 0.5) * 5, 0, (Rt() - 0.5) * 5, Rt() < 0.5 ? '#4a4440' : '#5a524a', false, 1); }
      else if (d.k === 'hgate') { const W2 = (d.w || 12) / 2; P.use('metal');   // створки ворот цеха распахнуты внутрь (−z)
        for (const s of [-1, 1]) { P.add(new THREE.BoxGeometry(W2 * 0.95, 4.6, 0.16), '#3e5a44', s * (W2 - W2 * 0.48 * Math.cos(1.25)), 2.3, -W2 * 0.48 * Math.sin(1.25), s * 1.25); P.add(new THREE.BoxGeometry(W2 * 0.9, 0.12, 0.2), '#2e4434', s * (W2 - W2 * 0.48 * Math.cos(1.25)), 2.3, -W2 * 0.48 * Math.sin(1.25), s * 1.25); } }
      else if (d.k === 'ohcrane') { const L = d.w || 60, Y = '#c8a020', Hh = d.hh || 10.4; P.use('metal');   // мостовой кран: две балки, концевые тележки, тележка с кабиной, тросы, ковш с расплавом, искры
        for (const z of [-1.3, 1.3]) P.box(L, 1.3, 0.9, 0, Hh, z, Y); for (const s of [-1, 1]) P.box(1.4, 1.0, 4.2, s * L / 2, Hh - 0.2, 0, '#a88a1a');
        P.box(3.4, 1.4, 3.6, 0, Hh + 1.3, 0, '#b8961e'); P.box(1.8, 1.6, 1.6, 2.6, Hh - 1.6, 1.8, '#a88a1a'); P.box(1.6, 0.8, 0.05, 2.6, Hh - 1.2, 2.61, '#ffd27a');
        for (const x of [-0.5, 0.5]) P.beam([x, Hh, 0], [x * 1.6, 6.6, 0], 0.05, '#222'); P.box(2.4, 0.3, 0.4, 0, 6.4, 0, '#3a3a38');
        P.use('rust'); P.add(new THREE.CylinderGeometry(1.5, 1.2, 2.4, 16), '#4a3428', 0, 4.4, 0); P.add(new THREE.CylinderGeometry(1.35, 1.35, 0.1, 16), '#ffb040', 0, 5.62, 0);
        for (const s of [-1, 1]) P.beam([s * 1.2, 6.4, 0], [s * 1.55, 4.6, 0], 0.12, '#3a2a22');
        for (let k = 0; k < 10; k++) P.box(0.08, 0.08, 0.08, Math.sin(k * 2.3) * 1.6, 3.0 - k * 0.25, Math.cos(k * 1.7) * 1.6, '#ffb040'); }
      else if (d.k === 'catpole') { const L = d.arm || 7; P.use('metal');   // опора контактной сети: решётчатая мачта, консоль над путями (+z), изоляторы, провода
        for (const [x, z] of [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25]]) P.box(0.08, 8, 0.08, x, 0, z, '#5a5e62'); for (let k = 0; k < 8; k++) P.beam([-0.25, k, -0.25], [0.25, k + 1, 0.25], 0.025, '#5a5e62');
        P.beam([0, 7.4, 0], [0, 7.4, L], 0.07, '#5a5e62'); P.beam([0, 8, 0], [0, 7.4, L * 0.7], 0.04, '#5a5e62'); for (const z of [3.4, 7.8]) { P.box(0.08, 0.5, 0.08, 0, 6.9, z, '#7a5a3a'); P.box(10, 0.03, 0.03, 0, 6.85, z, '#2a2a28'); } }
      else if (d.k === 'semaphore') { P.use('metal'); P.cyl(0.1, 4.2, 0, 0, 0, '#3a3c40', 8); P.box(0.6, 1.3, 0.35, 0, 3.4, 0.2, '#1e1e1c'); P.box(0.3, 0.3, 0.05, 0, 4.25, 0.39, '#2aff6a'); P.box(0.3, 0.3, 0.05, 0, 3.7, 0.39, '#3a1010'); P.box(0.8, 0.06, 0.5, 0, 4.7, 0.2, '#1e1e1c'); }
      else if (d.k === 'gravel') { P.use('rock'); P.add(new THREE.ConeGeometry(2.6, 1.6, 12), '#7a7670', 0, 0.8, 0); P.add(new THREE.ConeGeometry(1.6, 1.0, 10), '#6e6a64', 1.6, 0.5, 1.0); }
      else if (d.k === 'xing') { P.use('concrete'); P.box(d.w || 7, 0.42, d.dd || 9, 0, 0, 0, '#8a867c'); for (let k = 0; k < 5; k++) P.box(0.04, 0.02, d.dd || 9, -(d.w || 7) / 2 + (k + 0.5) * (d.w || 7) / 5, 0.42, 0, '#6a665e'); }   // настил переезда из плит
      else if (d.k === 'rails') { const L = d.w || 10; P.use('metal'); P.box(L, 0.16, 0.1, 0, 0.3, -0.72, '#6b6560'); P.box(L, 0.16, 0.1, 0, 0.3, 0.72, '#6b6560');   // кусок ж/д пути: рельсы, шпалы, щебень
        P.use('wood'); for (let x = -L / 2 + 0.3; x < L / 2; x += 0.75) P.box(0.24, 0.14, 2.5, x, 0.16, 0, '#4a3a2a'); P.use('rock'); P.box(L, 0.2, 3.2, 0, 0, 0, '#6a6660'); }
      else if (d.k === 'gantry') { const L = d.w || 20, Y = '#d8b02a', Hh = 9; P.use('metal');   // козловой кран: пролётная балка, перила, тележка с кабиной, трос и магнит
        P.box(L + 3, 1.3, 1.6, 0, Hh, 0, Y); P.box(L + 3, 0.06, 0.06, 0, Hh + 2.2, -0.85, Y); P.box(L + 3, 0.06, 0.06, 0, Hh + 2.2, 0.85, Y);
        for (let x = -L / 2 - 1.5; x <= L / 2 + 1.5; x += 1.5) for (const s of [-1, 1]) P.box(0.05, 0.9, 0.05, x, Hh + 1.3, s * 0.85, Y);
        P.box(2.4, 1.4, 2.4, -2, Hh + 1.3, 0, '#c8a020'); P.box(1.8, 1.6, 1.6, 2.5, Hh - 1.6, 0.9, '#c8a020'); P.box(1.6, 0.8, 0.05, 2.5, Hh - 1.2, 1.71, '#3a4a54');
        P.cyl(0.03, Hh - 3.8, -2, 3.8, 0, '#222', 4); P.cyl(1.1, 0.4, -2, 3.4, 0, '#3a3a38', 16); }
      else if (d.k === 'turnstile') { P.use('metal');   // турникет-вертушка в клетке из прутьев
        for (const x of [-1.2, 1.2]) for (const z of [-1, 1]) P.box(0.08, 2.4, 0.08, x, 0, z, '#5a5e62'); P.box(2.5, 0.08, 2.1, 0, 2.4, 0, '#5a5e62');
        for (let k = 0; k < 9; k++) for (const x of [-1.2, 1.2]) P.box(0.03, 2.3, 0.03, x, 0, -1 + k * 0.25, '#6a6e72'); P.cyl(0.08, 1.2, 0, 0, 0, '#3a3e42', 8);
        for (let k = 0; k < 3; k++) P.add(new THREE.BoxGeometry(0.04, 0.04, 0.9), '#8a8e92', 0, 0.9, 0, k * 2.09); }
      else if (d.k === 'rubble') { P.use('concrete'); const Rt = rng(((d.x * 13 + d.z * 7) | 0) + 5);   // пролом: обломки плиты, куски бетона, арматура
        P.add(new THREE.BoxGeometry(2.6, 1.8, 0.18), '#9a968c', 0, 0.6, 0.4, 0.3, -1.1, 0.2); for (let k = 0; k < 9; k++) P.rock(Rt, 0.3 + Rt() * 0.5, 0.25 + Rt() * 0.3, 0.3 + Rt() * 0.4, (Rt() - 0.5) * 3, 0, (Rt() - 0.5) * 2, Rt() < 0.5 ? '#9a968c' : '#86827a', false, 1);
        P.use('metal'); for (let k = 0; k < 4; k++) P.beam([(Rt() - 0.5) * 1.5, 0.3, 0.3], [(Rt() - 0.5) * 2.5, 1.2 + Rt(), (Rt() - 0.5) * 1.5], 0.02, '#5a3a2a'); }
      else if (d.k === 'fgate') { const W2 = (d.w || 6) / 2; P.use('wood');   // ворота форта: створки распахнуты внутрь (−z), перекидной мостик между башнями
        for (const s2 of [-1, 1]) { P.box(W2 * 0.95, 3.4, 0.16, s2 * (W2 - 0.2) + s2 * 0.0, 0, -W2 * 0.48, '#5a442e', Math.PI / 2 * s2 * 0.9); }
        P.use('concrete'); P.box(W2 * 2 + 1.0, 0.5, 1.6, 0, 4.6, 0, '#7e7a70'); P.use('metal'); for (const s of [-1, 1]) P.box(W2 * 2 + 1.0, 0.05, 0.05, 0, 5.6, s * 0.75, '#2a2c28'); }
      else if (d.k === 'teeth') { P.use('concrete'); const Rt = rng(((d.x * 13 + d.z * 7) | 0) + 3), s = 0.9 + Rt() * 0.25;   // надолб «зуб дракона»: бетонная пирамида на подушке, сколы
        P.add(new THREE.ConeGeometry(0.85 * s, 1.5 * s, 4), Rt() < 0.5 ? '#9a968c' : '#8e8a80', 0, 0.75 * s, 0, Math.PI / 4 + (Rt() - 0.5) * 0.2); P.box(1.3 * s, 0.18, 1.3 * s, 0, -0.05, 0, '#7e7a70', Math.PI / 4); }
      else if (d.k === 'czech') { P.use('wood');   // деревянный противотанковый «ёж»: три бруса крест-накрест
        P.beam([-0.75, 0, -0.45], [0.75, 1.25, 0.45], 0.09, '#5a4430'); P.beam([0.75, 0, -0.45], [-0.75, 1.25, 0.45], 0.09, '#4e3a28'); P.beam([0, 0, 0.85], [0, 1.25, -0.85], 0.09, '#5e4832'); }
      else if (d.k === 'boards') { const L = d.w || 4; P.use('wood');   // дощатый настил-трап через грязь
        for (const s2 of [-1, 1]) P.box(L, 0.08, 0.1, 0, 0, s2 * 0.42, '#4a3826');
        for (let x = -L / 2 + 0.16, k = 0; x < L / 2; x += 0.34, k++) P.box(0.26, 0.05, 1.05, x, 0.08, 0, ['#7a6248', '#6e583e', '#84694c'][k % 3]); }
      else if (d.k === 'drums') { for (const [x, z, c] of [[0, 0, '#3e5a34'], [0.62, 0.2, '#6a3a26'], [0.2, 0.62, '#3e5a34']]) { P.use('metal'); P.cyl(0.29, 0.88, x, 0, z, c, 12); P.cyl(0.3, 0.05, x, 0.3, z, C(c).multiplyScalar(0.7).getStyle(), 12); P.cyl(0.3, 0.05, x, 0.6, z, C(c).multiplyScalar(0.7).getStyle(), 12); } }
      for (const gg of P.g) { gg.applyMatrix4(new THREE.Matrix4().makeRotationY(-(d.a || 0)).setPosition(d.x, y, d.z)); PP.g.push(gg); } }
    const pm = PP.mesh(VC); if (pm) scene.add(pm); }
  if (M.dirt && ((M.props || []).some(d => d.k === 'lot' || d.k === 'square' || d.k === 'ropeway') || M.hwy || M.drives)) buildPave(scene, M, H, mob, VC);
  nightLights(scene, M, H, mob);   // асфальт площадки и шоссе
  // «Железный раскол» по сюжету миссии: стена из клёпаных стальных плит и бетона со сторожевыми башнями за дальним краем карты
  if (M.divide) {
    const D = M.divide, P = new Parts(), seg = 12;
    for (let z = D.z0; z < D.z1; z += seg) {
      const zc = z + seg / 2, y = H(D.x, zc) - 3, h = D.h + ((Math.floor(z / seg) % 5) === 0 ? 0 : 0);
      P.box(7, h, seg + 0.05, D.x, y, zc, '#5d6064');                                     // бетонное тело
      P.box(0.4, h - 4, seg - 0.6, D.x - 3.6, y + 2, zc, (Math.floor(z / seg) % 2) ? '#6b6e72' : '#63666a');   // стальные плиты
      P.box(0.5, 0.5, seg, D.x - 3.8, y + h * 0.33, zc, '#4a4c50'); P.box(0.5, 0.5, seg, D.x - 3.8, y + h * 0.66, zc, '#4a4c50');   // пояса заклёпок
      P.box(8, 1.2, seg + 0.05, D.x, y + h, zc, '#4f5256');                                // парапет
      if ((Math.round(z / seg) % 6) === 0) { P.box(10, h + 10, 10, D.x, y, zc, '#56595d'); P.box(11, 3, 11, D.x, y + h + 10, zc, '#3e4044'); P.box(0.3, 4, 2, D.x - 5.6, y + h + 13, zc, '#9c1f1f'); }   // башня с прожектором и флагом режима
    }
    const wm = P.mesh(VC); if (wm) { wm.castShadow = false; wm.receiveShadow = true; scene.add(wm); }
  }
  // за краем: лес и скалы (одна сетка)
  const EB2 = ENV && ENV.veg_pine && ENV.veg_birch && ENV.veg_deadtree && look.weather !== 'snow' ? new EnvBatch(ENV) : null;
  const EBM = vegTree(look, ENV) && (look.weather !== 'snow' || look.tree) ? new EnvBatch(ENV) : null, EBT = vegTree(look, ENV);
  const edge = new Parts(), pineP ={ 3: 0, 11: 0, 5: 0.12, 8: 0.25, 12: 0.2, 2: 0.35, 9: 0.35, 10: 0.4 }[M.region] ?? 0.6;   // в пустыне и среди вулканов — только скалы
  for (let i = 0; i < (mob ? 50 : 110); i++) {
    const side = (R() * 4) | 0, t = R(), x = side < 2 ? B.x0 + t * (B.x1 - B.x0) : side === 2 ? B.x0 - 3 - R() * 16 : B.x1 + 3 + R() * 16, z = side === 0 ? B.z0 - 3 - R() * 16 : side === 1 ? B.z1 + 3 + R() * 12 : B.z0 + t * (B.z1 - B.z0);
    const y = H(x, z);
    const wetE = M.river && H.riverD(x, z) < M.river.w / 2 + 2; if (M.river && H.riverD(x, z) < M.river.w / 2 - 0.5) continue;   // не в воде (море подковой)
    if (look.jungle) {   // джунгли: за краем — тропические деревья с рваной кроной и банановые заросли (не ели)
      if (R() < 0.75) { const h = 10 + R() * 7, lean = (R() - 0.5) * 1.2, top = [x + lean, y + h, z + lean * 0.6]; edge.use('bark'); jTube(edge, [x, y - 0.3, z], top, 0.55, 0.3, '#625440', 7);
        edge.use('foliage'); for (let k = 0; k < 12; k++) { const a = R() * 6.28, rr = Math.sqrt(R()) * 4, g = new THREE.IcosahedronGeometry(1.2 + R() * 0.9, 0); g.scale(1, 0.6, 1); edge.add(g, ['#2c5a1c', '#376a22', '#25501a', '#40782a'][k % 4], top[0] + Math.cos(a) * rr, top[1] + (R() - 0.4) * 1.6, top[2] + Math.sin(a) * rr); } }
      else edge.rock(R, 2 + R() * 2, 1.5 + R() * 2, 2 + R() * 2, x, y + 0.8, z, '#4e5a3a');
      continue; }
    if (look.city) {   // город: за краем — не валуны, а мелкий бетонный бой и обломки плит
      edge.use('concrete'); edge.rock(R, 1.4 + R() * 1.6, 0.5 + R() * 0.8, 1.2 + R() * 1.4, x, y + 0.2, z, R() < 0.5 ? '#7a766e' : '#8a847a');
      if (R() < 0.35) edge.add(new THREE.BoxGeometry(2 + R() * 2, 0.22, 1.5 + R() * 1.5), '#7a7670', x + 1, y + 0.4, z, R() * 3, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5); continue; }
    if (EBM) {   // 2026-12-18 осенние карты: за краем — клёны (одной пачкой, без теней) и валуны
      if (R() < 0.7) { if (!wetE) { const k = ENV[EBT + '_lo'] ? EBT + '_lo' : EBT; EBM.add(k, new THREE.Matrix4().makeTranslation(x, y - 0.1, z), 0, 0, 0, R() * 6.28, ((look.treeH || 7.5) + 0.5 + R() * 5) / ENV[k].size.y); } }
      else edge.rock(R, 3 + R() * 3, 2 + R() * 3, 3 + R() * 2, x, y + 1, z, C(look.ground[1]).lerp(C('#6d6a62'), 0.5).getStyle()); continue;
    }
    if (EB2) {   // модели деревьев (Meshy): берёзы, сосны, сухие — в пустыне и на пустошах только сухие среди скал
      const u = R(), at = (k, h) => (k = ENV[k + '_lo'] ? k + '_lo' : k, EB2.add(k, new THREE.Matrix4().makeTranslation(x, y - 0.1, z), 0, 0, 0, R() * 6.28, h / ENV[k].size.y));
      if (look.decid && u < look.decid * 0.6) { if (!wetE) at('veg_birch', 7 + R() * 4); continue; }
      if (pineP < 0.2 && u < 0.3 && !wetE) { at('veg_deadtree', 5 + R() * 3); continue; }
      if (R() < pineP) { if (R() < 0.08) at('veg_deadtree', 6 + R() * 2); else at('veg_pine', 9 + R() * 6); continue; }
      edge.rock(R, 3 + R() * 3, 2 + R() * 3, 3 + R() * 2, x, y + 1, z, C(look.ground[1]).lerp(C('#6d6a62'), 0.5).getStyle()); continue;
    }
    if (look.decid && R() < look.decid * 0.6) { if (!wetE) leafTree(edge, R, x, y, z, 5 + R() * 3.5); }
    else if (R() < pineP) { const h = 6 + R() * 5; edge.pine(R, x, y, z, h, 2 + R(), C(look.grass).multiplyScalar(0.55).getStyle(), C(look.grass).multiplyScalar(0.45).getStyle(), look.weather === 'snow'); }
    else edge.rock(R, 3 + R() * 3, 2 + R() * 3, 3 + R() * 2, x, y + 1, z, C(look.ground[1]).lerp(C('#6d6a62'), 0.5).getStyle());
  }
  const em = edge.mesh(VC); if (em) { em.castShadow = false; scene.add(em); }
  if (EB2) { EB2.decor = false; for (const k of Object.keys(EB2.L)) EB2.noShadow.add(k); EB2.flush(scene); }
  if (EBM) { for (const k of Object.keys(EBM.L)) EBM.noShadow.add(k); EBM.flush(scene); }   // деревья за краем — без теней (дешевле)
  return { H, tall, FADE, VC, update, gate: gateRef, lights: LCTX.list };
}

/* высокие объекты между камерой и бойцами — полупрозрачные (не меняя управления камерой) */
// «призрак» без наложения слоёв: невидимый проход пишет только глубину (после бойцов), затем видна лишь ближняя оболочка —
// окна, балконы и задние стены не просвечивают друг через друга
const _ray = new THREE.Ray(), _v = new THREE.Vector3(), _hit = new THREE.Vector3(), PRE = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true });
export function fadeOccluders(world, camera, points) {
  for (const t of world.tall) {
    let hide = false;
    for (const p of points) {
      _v.copy(p).sub(camera.position); const L = _v.length(); _ray.set(camera.position, _v.normalize());
      if (_ray.intersectBox(t.box, _hit) && camera.position.distanceTo(_hit) < L - 0.5) { hide = true; break; }
    }
    if (t.orig === undefined) t.orig = t.m.material !== world.VC && t.m.material !== world.FADE ? t.m.material : null;   // фотомодели (Poly Haven) возвращают свой материал
    const want = hide ? world.FADE : (t.orig || world.VC);
    if (t.m.material !== want) {
      t.m.material = want; t.m.renderOrder = hide ? 2 : 0;
      if (hide && !t.pre && t.m.isMesh) { t.pre = new THREE.Mesh(t.m.geometry, PRE); t.pre.renderOrder = 1; t.m.add(t.pre); }
      if (t.pre) t.pre.visible = hide;
    }
  }
}

/* профиль погоды и света для арены */
export function atmosphere(M) {
  const w = M.weather || {}, todK = { day: 1, morning: 0.8, evening: 0.75, overcast: 0.7, night: 0.5 }[w.tod] || 1;
  const todTint = { morning: '#ffd8b0', evening: '#ffb27a', overcast: '#c8ccd2', night: '#9db4ec' }[w.tod];
  const light = todTint ? C(w.light).lerp(C(todTint), w.tod === 'night' ? 0.7 : 0.5) : C(w.light);
  const particles = { haze: 'dust', smog: 'fog', sand: 'dust', forestfog: 'fog', dust: 'dust', mist: 'fog', snow: 'snow', rain: 'rain', toxic: 'fog', wind: 'wind', ash: 'ash', storm: 'rain' }[w.kind] || null;
  // небо и туман по времени суток (сюжетные миссии: ночные штурмы, закаты)
  const skyT = { night: ['#16223a', 0.72], evening: ['#e0946a', 0.32], morning: ['#f0d0b0', 0.2], overcast: ['#8c939a', 0.3] }[w.tod];
  const fogT = { night: ['#1c2638', 0.66], evening: ['#c99070', 0.28], morning: ['#e8d8c4', 0.2], overcast: ['#959ba0', 0.3] }[w.tod];
  // световая схема: hk — доля заполняющего света, hs — цвет неба для него, sc — цвет солнца/луны, off — откуда светит (ниже солнце — длиннее тени), env — сила отражений, exp — экспозиция
  const RIG = { evening: { hk: 0.88, hs: '#9aa2d0', sc: '#ffb070', off: [-30, 13, 17], env: 0.45, exp: 1.22, hk2: 1, lit: 0.6 }, morning: { hk: 0.85, hs: '#b8c4e8', sc: '#ffd6a8', off: [-28, 15, -12], env: 0.5, exp: 1.06 },
    night: { hk: 1.0, hs: '#8a9ad0', sc: '#b8c8ff', off: [-12, 26, -14], env: 0.32, exp: 1.32, sunK: 1.0, lit: 1 }, overcast: { hk: 1.12, env: 0.62, exp: 1.04 } }[w.tod] || { hk: 1, env: 0.55, exp: 1.05 };
  return { sky: skyT ? C(w.sky).lerp(C(skyT[0]), skyT[1]) : C(w.sky), fog: fogT ? C(w.fog).lerp(C(fogT[0]), fogT[1]) : C(w.fog), fogD: w.fogD || [60, 180], light, sun: (w.sun || 2.4) * todK * (RIG.sunK || 1), particles, storm: w.kind === 'storm', ember: w.kind === 'ash', density: w.density || 1,
    tod: w.tod || 'day', hemiK: RIG.hk, hemiSky: RIG.hs || null, sunCol: RIG.sc || null, sunOff: RIG.off || [-17, 23, 12], envI: RIG.env, exp: RIG.exp, lit: RIG.lit || (w.tod === 'overcast' ? 0.2 : w.tod === 'morning' ? 0.1 : 0) };
}
