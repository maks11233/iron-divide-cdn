/* ---------- Освещение 3D-локаций (единая система для всех боёв: PvE, PvP, «Битва сильнейших», Зона) ----------
   Профили света (утро, день, пасмурно, закат, сумерки, ночь, дождь, зима, гроза) + уровни качества (низкое…ультра).
   Состав:
   • небо и рассеянный свет: полусферический свет (небо/отражение от земли), отражённый «заполняющий» свет с теневой стороны,
     окружение PMREM из градиента неба с ореолом солнца (блики на металле и мягкая подсветка);
   • солнце/луна: направленный свет с мягкими тенями, теневая камера «привязана» к текселям — без мерцания при движении камеры;
   • фонари, костры, прожекторы — запечённая карта света (lightmap) по всей карте: плавное физическое затухание
     (обратный квадрат с мягким окном), направление к источнику (освещены обращённые к свету стороны стен, деревьев, техники, бойцов),
     заслонение стенами зданий; в той же текстуре — контактные тени (AO) у подножия зданий, камней, мешков, деревьев;
   • туман: дымка по расстоянию (за пределами поля боя) + низовой туман по высоте (аналитически по лучу) + рассеивание к солнцу;
   • дождь/гроза — мокрые поверхности (меньше шероховатость, темнее), гроза — вспышки молний (свет сверху + небо).
   Карта света и туман встраиваются во все освещаемые материалы сцены (sweep) — единые униформы на весь бой.
   Геометрию карт, расстановку объектов и правила боя не трогает. */
import * as THREE from 'three';

const C = c => new THREE.Color(c);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/* ---- уровни качества освещения (Настройки → «Освещение») ---- */
export const LIGHT_Q = [{ id: 'low', name: 'Низкое' }, { id: 'med', name: 'Среднее' }, { id: 'high', name: 'Высокое' }, { id: 'ultra', name: 'Ультра' }];
const QL = {
  // sh — тени солнца (размер карты теней, 0 — без), shA — половина стороны теневой области, м; soft — множитель размытия; post — HDR-пост (ACES, свечение);
  // bloomLv — уровней свечения; lm — метров на тексель карты света; occ — заслонение ламп стенами; dyn — живых источников (костры); ssao — экранное затенение; halo — ореолы в дымке
  low: { sh: 0, shA: 22, soft: 0, post: 0, bloomLv: 3, lm: 1.0, occ: 0, dyn: 0, ssao: 0, halo: 0 },
  med: { sh: 1024, shA: 22, soft: 1, post: 1, bloomLv: 3, lm: 0.7, occ: 1, dyn: 1, ssao: 0, halo: 1 },
  high: { sh: 2048, shA: 24, soft: 1.25, post: 1, bloomLv: 5, lm: 0.5, occ: 1, dyn: 3, ssao: 0, halo: 1 },
  ultra: { sh: 4096, shA: 28, soft: 1.5, post: 1, bloomLv: 5, lm: 0.4, occ: 1, dyn: 6, ssao: 1, halo: 1 }
};
export const lightQ = id => QL[id] ? id : 'high';
export const qualityOf = id => QL[lightQ(id)];
// по умолчанию — от «Графики боя»: очень низкое/низкое → низкое, среднее → среднее, высокое → высокое, авто → высокое (телефон — среднее)
export function lightDefault(gfx, mob) { return gfx === 'vlow' || gfx === 'low' ? 'low' : gfx === 'med' ? 'med' : gfx === 'high' ? 'high' : mob ? 'med' : 'high'; }

/* ---- профили света ----
   elev/azim — высота и направление солнца (луны), °; sunCol/sunI — цвет и сила; sky/hor — зенит и горизонт; gndK — доля отражения от земли;
   amb — цвет рассеянного света неба; hemiI — его сила; fill — отражённый свет с теневой стороны; env — блики окружения; exp — экспозиция;
   fog — цвет дымки; haze — плотность дымки вдали; gfog — низовой туман; gfH — его высота, м; scat — рассеивание к солнцу;
   shI — сила теней; shR — мягкость теней; lamp — сила фонарей/костров; lit — горящие окна; halo — ореолы фонарей;
   wet — мокрые поверхности; sat/con/sh/hi/lift — цветокоррекция; bloom — свечение (мягкое); reg — доля цвета региона карты */
export const PROFILES = {
  dawn: { name: 'Раннее утро', elev: 14, azim: -62, sunCol: '#ffcfa4', sunI: 2.2, sky: '#93acd0', hor: '#efcdb0', amb: '#c4cde6', gndK: 0.5, hemiI: 0.95, fill: 0.22, env: 0.45, exp: 1.06,
    fog: '#d8d0c8', haze: 0.0024, gfog: 0.008, gfH: 3.5, scat: 0.55, shI: 0.85, shR: 2.2, lamp: 0.22, lit: 0.18, halo: 0.6, wet: 0.12, sat: 0.97, con: 1.04, sh: [-0.004, 0.0, 0.012], hi: [0.018, 0.008, -0.01], lift: 0.02, bloom: 0.3, reg: 0.3 },
  day: { name: 'День', elev: 42, azim: -38, sunCol: '#fff3e2', sunI: 3.2, sky: '#7ea6d4', hor: '#cdd9e4', amb: '#cfdff2', gndK: 0.5, hemiI: 0.68, fill: 0.16, env: 0.42, exp: 1.02,
    fog: '#c6d2da', haze: 0.0014, gfog: 0.0015, gfH: 2.5, scat: 0.25, shI: 1.0, shR: 1.4, lamp: 0, lit: 0, halo: 0, wet: 0, sat: 1.08, con: 1.08, sh: [0, 0.002, 0.008], hi: [0.01, 0.006, 0], lift: 0.01, bloom: 0.25, reg: 0.55 },
  overcast: { name: 'Пасмурно', elev: 60, azim: -30, sunCol: '#e6e9ee', sunI: 1.1, sky: '#9aa2ab', hor: '#b5bbc0', amb: '#d4d9df', gndK: 0.45, hemiI: 1.5, fill: 0.15, env: 0.6, exp: 1.04,
    fog: '#a9b0b5', haze: 0.0028, gfog: 0.005, gfH: 3, scat: 0.05, shI: 0.55, shR: 4.5, lamp: 0.12, lit: 0.22, halo: 0.4, wet: 0.08, sat: 0.9, con: 1.04, sh: [0, 0.003, 0.01], hi: [0, 0.002, 0.006], lift: 0.02, bloom: 0.2, reg: 0.45 },
  sunset: { name: 'Закат', elev: 15, azim: -78, sunCol: '#ffa766', sunI: 3.3, sky: '#7b88b8', hor: '#f0a878', amb: '#a9b2d8', gndK: 0.42, hemiI: 0.7, fill: 0.22, env: 0.42, exp: 1.14,
    fog: '#c89a80', haze: 0.0021, gfog: 0.004, gfH: 2.5, scat: 0.6, shI: 0.92, shR: 1.6, lamp: 0.4, lit: 0.6, halo: 0.6, wet: 0, sat: 1.04, con: 1.06, sh: [0.004, -0.002, 0.016], hi: [0.03, 0.012, -0.012], lift: 0.02, bloom: 0.3, reg: 0.3 },
  dusk: { name: 'Сумерки', elev: 4, azim: -95, sunCol: '#9aa8e0', sunI: 0.75, sky: '#2c3a66', hor: '#a07c90', amb: '#8590c8', gndK: 0.35, hemiI: 1.4, fill: 0.2, env: 0.4, exp: 1.3,
    fog: '#4e5470', haze: 0.0031, gfog: 0.005, gfH: 2.5, scat: 0.35, shI: 0.65, shR: 3, lamp: 0.85, lit: 0.85, halo: 0.8, wet: 0, sat: 0.92, con: 1.05, sh: [-0.006, 0.0, 0.018], hi: [0.02, 0.01, -0.006], lift: 0.035, bloom: 0.32, reg: 0.18 },
  hall: { name: 'Зал', elev: 62, azim: 20, sunCol: '#ffe2b8', sunI: 1.25, sky: '#1a1812', hor: '#2e2a22', amb: '#d8c8a8', gndK: 0.45, hemiI: 1.9, fill: 0.3, env: 0.55, exp: 1.75,
    fog: '#2a2620', haze: 0.0022, gfog: 0.003, gfH: 2.5, scat: 0.05, shI: 0.6, shR: 2.6, lamp: 1.3, lit: 1, halo: 1, wet: 0.5, sat: 0.95, con: 1.06, sh: [-0.004, 0.0, 0.012], hi: [0.014, 0.008, -0.004], lift: 0.04, bloom: 0.38, reg: 0.05 },   // подземный зал под лампами (гл.9)
  night: { name: 'Ночь', elev: 40, azim: 35, sunCol: '#a9bdff', sunI: 0.9, sky: '#101a34', hor: '#27324e', amb: '#8a9cd6', gndK: 0.3, hemiI: 1.65, fill: 0.15, env: 0.4, exp: 1.7,
    fog: '#1d2638', haze: 0.0029, gfog: 0.005, gfH: 2.5, scat: 0.1, shI: 0.75, shR: 2.4, lamp: 1, lit: 1, halo: 1, wet: 0, sat: 0.88, con: 1.05, sh: [-0.008, 0.0, 0.02], hi: [0.016, 0.008, -0.004], lift: 0.03, bloom: 0.34, reg: 0.12 },
  rain: { name: 'Дождь', elev: 55, azim: -30, sunCol: '#d8dde6', sunI: 0.9, sky: '#7c848e', hor: '#98a0a8', amb: '#c0c6ce', gndK: 0.42, hemiI: 1.4, fill: 0.15, env: 0.9, exp: 1.06,
    fog: '#8e969e', haze: 0.0042, gfog: 0.01, gfH: 3, scat: 0.04, shI: 0.45, shR: 5, lamp: 0.3, lit: 0.35, halo: 0.6, wet: 1, sat: 0.84, con: 1.05, sh: [-0.004, 0.0, 0.012], hi: [0, 0.004, 0.01], lift: 0.025, bloom: 0.22, reg: 0.4 },
  winter: { name: 'Зима', elev: 24, azim: -50, sunCol: '#fff2e6', sunI: 2.4, sky: '#a9c0dc', hor: '#e2eaf4', amb: '#d6e2f2', gndK: 0.85, hemiI: 0.85, fill: 0.35, env: 0.6, exp: 0.94,
    fog: '#dbe4ee', haze: 0.0034, gfog: 0.007, gfH: 3, scat: 0.4, shI: 0.85, shR: 2, lamp: 0.12, lit: 0.2, halo: 0.5, wet: 0, sat: 0.92, con: 1.04, sh: [-0.006, 0.0, 0.016], hi: [0.004, 0.006, 0.012], lift: 0.01, bloom: 0.25, reg: 0.5 },
  storm: { name: 'Гроза', elev: 50, azim: -20, sunCol: '#c4cad8', sunI: 0.7, sky: '#4e5462', hor: '#6e7480', amb: '#9aa2b4', gndK: 0.38, hemiI: 1.25, fill: 0.14, env: 0.85, exp: 1.12,
    fog: '#5e6470', haze: 0.0045, gfog: 0.01, gfH: 3, scat: 0.04, shI: 0.45, shR: 5, lamp: 0.45, lit: 0.5, halo: 0.7, wet: 1, sat: 0.8, con: 1.07, sh: [-0.006, 0.0, 0.016], hi: [0, 0.004, 0.012], lift: 0.03, bloom: 0.25, reg: 0.35, bolts: 1 }
};
export const PROFILE_IDS = Object.keys(PROFILES);

// профиль карты: задан миссией (MAP_STORY lp → M.weather.lp) или выводится из времени суток и погоды
export function profileId(M) {
  const w = (M && M.weather) || {}; if (w.lp && PROFILES[w.lp]) return w.lp;
  const t = w.tod || 'day', k = w.kind;
  if (k === 'storm') return t === 'night' ? 'night' : 'storm';
  if (k === 'snow') return t === 'night' ? 'night' : 'winter';
  if (k === 'rain') return t === 'night' ? 'night' : 'rain';
  return { morning: 'dawn', dawn: 'dawn', day: 'day', overcast: 'overcast', evening: 'sunset', sunset: 'sunset', dusk: 'dusk', night: 'night' }[t] || 'day';
}

// полный профиль: базовые значения + цвет региона карты + погода (мокро в дождь и ночью в дождь, снег — сильное отражение от земли)
export function lightProfile(M, q) {
  const id = profileId(M), B = PROFILES[id], w = (M && M.weather) || {}, P = Object.assign({ id, q: lightQ(q) }, B);
  const rk = B.reg, mixC = (a, b, k) => b ? C(a).lerp(C(b), k) : C(a);
  P.skyC = mixC(B.sky, w.sky, rk * 0.7); P.horC = mixC(B.hor, w.fog, rk); P.fogC = mixC(B.fog, w.fog, rk);
  P.sunC = C(B.sunCol); if (w.light) P.sunC.lerp(C(B.sunCol).multiply(C(w.light)), rk * 0.8);
  P.gndC = C((M && M.look && M.look.ground && M.look.ground[1]) || '#6a6a58');
  if (w.kind === 'rain' || w.kind === 'storm') P.wet = Math.max(P.wet, id === 'night' ? 0.8 : 1);
  if (w.kind === 'snow') { P.gndK = Math.max(P.gndK, 0.8); P.fill = Math.max(P.fill, 0.4); }
  if (w.kind === 'storm') P.bolts = 1;
  // плотность тумана: погода региона (смог, лесной туман, токсичный, пыль) и случайная густота карты
  const fogK = { smog: 1.5, forestfog: 1.8, mist: 1.6, toxic: 1.7, dust: 1.3, sand: 1.25, haze: 1.1, ash: 1.5, snow: 1.3, rain: 1.2, storm: 1.2 }[w.kind] || 1;
  P.haze *= fogK * (w.density ? 0.8 + 0.2 * w.density : 1); P.gfog *= w.kind === 'forestfog' || w.kind === 'mist' ? 1.5 : Math.min(1.25, fogK);   // лёгкий туман — не «молоко»
  P.particles = { haze: 'dust', smog: 'fog', sand: 'dust', forestfog: 'fog', dust: 'dust', mist: 'fog', snow: 'snow', rain: 'rain', toxic: 'fog', wind: 'wind', ash: 'ash', storm: 'rain' }[w.kind] || null;
  P.storm = w.kind === 'storm'; P.ember = w.kind === 'ash'; P.density = w.density || 1; P.tod = w.tod || 'day';
  // направление на солнце
  const el = B.elev * Math.PI / 180, az = B.azim * Math.PI / 180;
  P.sunDir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  return P;
}

/* ---- общие униформы (одни на весь бой; материалы держат ссылки на эти объекты) ---- */
const tex1 = (r, g, b, a) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
const U = {
  rzLM: { value: tex1(0, 0, 0, 255) }, rzLD: { value: tex1(128, 255, 128, 0) }, rzLMt: { value: new THREE.Vector4(0, 0, 0, 0) },
  rzLP: { value: new THREE.Vector4(0, 0, 0, 1) },   // x — сила фонарей, y — сила контактных теней, z — мин. высота земли, w — диапазон высот
  rzFg: { value: new THREE.Vector4(0, 0, 0.4, 0) },   // x — дымка, y — низовой туман, z — 1/высота слоя, w — уровень земли
  rzFn: { value: 0 },   // ближняя граница дымки (≈ расстояние камеры до поля боя)
  rzFs: { value: new THREE.Vector4(0, 1, 0, 0) },   // xyz — направление на солнце, w — сила рассеивания
  rzSc: { value: new THREE.Color(1, 1, 1) }, rzWet: { value: 0 },
  rzUF: { value: new THREE.Color(0, 0, 0) }   // подсветка бойцов (читаемость в темноте): цвет × сила
};
export const LIGHT_U = U;   // отладка: текущие униформы света
const PATCHED = new WeakSet();

const VERT_DECL = 'varying vec3 rzWP; varying vec2 rzFF; uniform vec4 rzFg; uniform float rzFn; uniform vec4 rzFs;\n';
const VERT_CODE = `
  { vec4 rzW = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    rzW = batchingMatrix * rzW;
  #endif
  #ifdef USE_INSTANCING
    rzW = instanceMatrix * rzW;
  #endif
    rzWP = (modelMatrix * rzW).xyz;
    // туман — по вершинам (экспоненты дорогие в каждом пикселе; меняется плавно): x — доля тумана, y — рассеивание к солнцу
    vec3 rzV = rzWP - cameraPosition; float rzDst = length(rzV);
    float rzH = max(rzDst - rzFn, 0.0) * rzFg.x, rzK = rzFg.z, rzY0 = cameraPosition.y - rzFg.w, rzDy = rzV.y;
    float rzT = abs(rzK * rzDy) > 1e-3 ? (exp(-rzK * rzY0) - exp(-rzK * (rzY0 + rzDy))) / (rzK * rzDy) : exp(-rzK * rzY0);
    rzFF = vec2(clamp(1.0 - exp(-(rzH + rzFg.y * rzDst * max(rzT, 0.0))), 0.0, 0.92), pow(max(dot(rzV / max(rzDst, 1e-3), rzFs.xyz), 0.0), 6.0) * rzFs.w); }`;
const FRAG_DECL = `varying vec3 rzWP; varying vec2 rzFF; uniform sampler2D rzLM; uniform sampler2D rzLD; uniform vec4 rzLMt; uniform vec4 rzLP; uniform vec3 rzSc; uniform float rzWet; uniform vec3 rzUF;\n`;
// мокрые поверхности: обращённые вверх — глаже (блики) и темнее
const FRAG_WET = `
  if (rzWet > 0.0) { vec3 rzWn = inverseTransformDirection(normal, viewMatrix); float rzUp = smoothstep(0.35, 0.85, rzWn.y) * rzWet;
    roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.22), rzUp * 0.85); diffuseColor.rgb *= 1.0 - 0.28 * rzUp; }`;
// карта света: фонари/костры (направленно, с затуханием по высоте над землёй) + контактные тени
const FRAG_LM = `
  if (rzLMt.z > 0.0) { vec2 rzU = (rzWP.xz - rzLMt.xy) * rzLMt.zw; vec4 rzA = texture2D(rzLM, rzU); vec4 rzD = texture2D(rzLD, rzU);
    float rzAh = max(rzWP.y - (rzLP.z + rzD.a * rzLP.w), 0.0);
    vec3 rzN = inverseTransformDirection(normal, viewMatrix), rzDl = normalize(rzD.xyz * 2.0 - 1.0 + vec3(0.0, 0.002, 0.0));
    float rzHl = max(rzAh - 2.0, 0.0);
    vec3 rzL = rzA.rgb * rzA.rgb * 4.0 * rzLP.x * clamp(dot(rzN, rzDl) * 0.7 + 0.3, 0.0, 1.0) / (1.0 + rzHl * rzHl * 0.07);
    reflectedLight.directDiffuse += rzL * BRDF_Lambert(material.diffuseColor);
    float rzAo = mix(1.0, rzA.a, rzLP.y * (1.0 - smoothstep(0.3, 2.6, rzAh)));
    reflectedLight.indirectDiffuse *= rzAo; reflectedLight.indirectSpecular *= rzAo; reflectedLight.directDiffuse *= mix(1.0, rzAo, 0.25); }
#ifdef RZ_UNIT
  { float rzRim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.0);   // бойцы: мягкий заполняющий свет + контур — силуэт читается ночью
    reflectedLight.indirectDiffuse += material.diffuseColor * rzUF * (0.55 + 1.8 * rzRim); }
#endif`;
// туман: дымка по расстоянию за пределами поля боя + низовой туман (интеграл экспоненты по высоте вдоль луча) + рассеивание к солнцу; доля — из вершин (VERT_CODE)
const FRAG_FOG = `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor + rzSc * rzFF.y, rzFF.x);
#endif`;

function patchMaterial(m, unit) {
  if (!m || PATCHED.has(m)) return;
  if (!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) return;
  PATCHED.add(m);
  const prev = m.onBeforeCompile, pk = m.customProgramCacheKey();
  m.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    Object.assign(sh.uniforms, U); if (unit) sh.defines = Object.assign(sh.defines || {}, { RZ_UNIT: '' });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_DECL).replace('#include <project_vertex>', '#include <project_vertex>' + VERT_CODE);
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_DECL);
    if (f.includes('#include <lights_physical_fragment>')) f = f.replace('#include <lights_physical_fragment>', FRAG_WET + '\n#include <lights_physical_fragment>');
    f = f.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>' + FRAG_LM).replace('#include <fog_fragment>', FRAG_FOG);
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => pk + '|rzL3' + (unit ? 'u' : '');
  m.needsUpdate = true;
}
// встроить свет во все освещаемые материалы под узлом (мир карты, бойцы, оружие)
export function sweep(root, unit) { if ((globalThis.RZ_LDBG || {}).nosweep) return; root.traverse(o => { if (o.material) for (const m of [].concat(o.material)) patchMaterial(m, unit); }); }

/* ---- запекание карты света и контактных теней ---- */
const LIGHT_KIND = {   // цвет (лин.), сила, радиус, высота над землёй
  lantern: { c: '#ffb46a', I: 30, r: 11, h: 1.75 }, lamp: { c: '#ffd8a0', I: 130, r: 17, h: 4.9 }, street: { c: '#ffd09a', I: 140, r: 18, h: 5.4 },
  fire: { c: '#ff8a3c', I: 42, r: 12, h: 1.0 }, hearth: { c: '#ff8a3c', I: 24, r: 9, h: 1.2 }, wreck: { c: '#ff7a30', I: 60, r: 14, h: 1.6 }, window: { c: '#ffc070', I: 3, r: 5, h: 1.6 }
};
const NO_OCC = new Set(['camo', 'gunpit', 'crater', 'wire', 'ravine', 'barric', 'bags', 'crates', 'barrels', 'rocks', 'forest', 'orchard', 'bush', 'tree']);
function rectHit(o, ax, az, bx, bz) {   // пересекает ли отрезок прямоугольник объекта (в его локальных осях)
  const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), hw = o.w / 2, hd = o.d / 2;
  const lx0 = (ax - o.x) * c + (az - o.z) * s, lz0 = -(ax - o.x) * s + (az - o.z) * c, lx1 = (bx - o.x) * c + (bz - o.z) * s, lz1 = -(bx - o.x) * s + (bz - o.z) * c;
  let t0 = 0, t1 = 1; const dx = lx1 - lx0, dz = lz1 - lz0;
  for (const [p, d, lo, hi] of [[lx0, dx, -hw, hw], [lz0, dz, -hd, hd]]) {
    if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) return false; continue; }
    let ta = (lo - p) / d, tb = (hi - p) / d; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return false;
  }
  return t1 > 0.02 && t0 < 0.98;
}
const inRect = (o, x, z) => { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), lx = (x - o.x) * c + (z - o.z) * s, lz = -(x - o.x) * s + (z - o.z) * c; return Math.abs(lx) <= o.w / 2 && Math.abs(lz) <= o.d / 2; };
const edgeDist = (o, x, z) => {
  if (o.w != null) { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), lx = (x - o.x) * c + (z - o.z) * s, lz = -(x - o.x) * s + (z - o.z) * c;
    const ex = Math.abs(lx) - o.w / 2, ez = Math.abs(lz) - o.d / 2; return ex > 0 || ez > 0 ? Math.hypot(Math.max(0, ex), Math.max(0, ez)) : Math.max(ex, ez); }
  return Math.hypot(x - o.x, z - o.z) - (o.r || 1);
};
// параметры контактной тени объекта: сила (0..1) и спад, м
function aoOf(o) {
  if (o.h < 0) return null; const t = o.t || '';
  if (t === 'forest' || t === 'orchard') return [0.3, (o.r || 3) * 0.55];
  if (t === 'rocks') return [0.42, 0.9];
  if (t === 'camo' || t === 'crater' || t === 'wire') return [0.22, 0.6];
  if (o.w == null) return [0.35, 0.8];
  const big = o.w * o.d; return o.h === 1 ? [big > 30 ? 0.6 : 0.5, big > 30 ? 1.7 : 1.1] : [0.42, 0.65];
}

function bake(M, H, lights, q) {
  const B = M.bounds || { x0: -10, x1: 140, z0: -50, z1: 50 }, pad = 14, x0 = B.x0 - pad, z0 = B.z0 - pad, Wm = B.x1 - B.x0 + pad * 2, Hm = B.z1 - B.z0 + pad * 2;
  const res = q.lm, nx = Math.min(512, Math.ceil(Wm / res)), nz = Math.min(512, Math.ceil(Hm / res)), sx = Wm / nx, sz = Hm / nz;
  const L = new Float32Array(nx * nz * 3), D = new Float32Array(nx * nz * 3), AO = new Float32Array(nx * nz).fill(1), GH = new Float32Array(nx * nz);
  let hmin = 1e9, hmax = -1e9;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const h = H(x0 + (i + 0.5) * sx, z0 + (j + 0.5) * sz); GH[j * nx + i] = h; if (h < hmin) hmin = h; if (h > hmax) hmax = h; }
  const hr = Math.max(0.5, hmax - hmin);
  const occ = q.occ ? (M.obs || []).filter(o => o.h === 1 && o.w != null && o.w * o.d > 5 && !NO_OCC.has(o.t)) : [];
  // источники света
  for (const s of lights) {
    const K = LIGHT_KIND[s.kind] || LIGHT_KIND.lantern, col = C(s.c || K.c), I = (s.I || K.I) * (s.k == null ? 1 : s.k), r = s.r || K.r;
    const ly = s.y != null ? s.y : H(s.x, s.z) + K.h;
    if (s.spot) {   // пятно прожектора: вытянуто вдоль луча, направление — на вышку
      const { tx, tz, fx, fz } = s.spot, len = 1.6, i0 = Math.max(0, Math.floor((tx - 7 - x0) / sx)), i1 = Math.min(nx - 1, Math.ceil((tx + 7 - x0) / sx)), j0 = Math.max(0, Math.floor((tz - 7 - z0) / sz)), j1 = Math.min(nz - 1, Math.ceil((tz + 7 - z0) / sz));
      const ux = tx - fx, uz = tz - fz, ul = Math.hypot(ux, uz) || 1, ax = ux / ul, az = uz / ul;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = x0 + (i + 0.5) * sx, z = z0 + (j + 0.5) * sz, dx = x - tx, dz = z - tz, a = dx * ax + dz * az, b = -dx * az + dz * ax;
        const e = Math.exp(-(a * a) / (2 * 2.6 * 2.6 * len * len) - (b * b) / (2 * 2.2 * 2.2)); if (e < 0.01) continue; const k = j * nx + i, v = I * e;
        L[k * 3] += col.r * v; L[k * 3 + 1] += col.g * v; L[k * 3 + 2] += col.b * v; const vx = fx - x, vz = fz - z, vy = ly - GH[k], vl = Math.hypot(vx, vy, vz) || 1; D[k * 3] += vx / vl * v; D[k * 3 + 1] += vy / vl * v; D[k * 3 + 2] += vz / vl * v; }
      continue;
    }
    const i0 = Math.max(0, Math.floor((s.x - r - x0) / sx)), i1 = Math.min(nx - 1, Math.ceil((s.x + r - x0) / sx)), j0 = Math.max(0, Math.floor((s.z - r - z0) / sz)), j1 = Math.min(nz - 1, Math.ceil((s.z + r - z0) / sz));
    const near = occ.filter(o => Math.hypot(o.x - s.x, o.z - s.z) < r + Math.hypot(o.w, o.d) / 2);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * sx, z = z0 + (j + 0.5) * sz, k = j * nx + i, dx = s.x - x, dz = s.z - z, dy = ly - GH[k], d2 = dx * dx + dz * dz + dy * dy, dh = Math.sqrt(dx * dx + dz * dz);
      if (dh > r) continue;
      const w = Math.pow(clamp(1 - Math.pow(dh / r, 4), 0, 1), 2);   // мягкое окно — без резкой границы пятна
      let v = I * w / (d2 + 1);
      if (v < 0.004) continue;
      if (near.length) for (const o of near) if (!inRect(o, x, z) && !inRect(o, s.x, s.z) && rectHit(o, s.x, s.z, x, z)) { v *= 0.12; break; }
      L[k * 3] += col.r * v; L[k * 3 + 1] += col.g * v; L[k * 3 + 2] += col.b * v;
      const dl = Math.sqrt(d2) || 1; D[k * 3] += dx / dl * v; D[k * 3 + 1] += dy / dl * v; D[k * 3 + 2] += dz / dl * v;
    }
  }
  // контактные тени (AO)
  for (const o of M.obs || []) {
    const a = aoOf(o); if (!a) continue; const [st, fall] = a, ext = (o.w != null ? Math.hypot(o.w, o.d) / 2 : (o.r || 1)) + fall * 3;
    const i0 = Math.max(0, Math.floor((o.x - ext - x0) / sx)), i1 = Math.min(nx - 1, Math.ceil((o.x + ext - x0) / sx)), j0 = Math.max(0, Math.floor((o.z - ext - z0) / sz)), j1 = Math.min(nz - 1, Math.ceil((o.z + ext - z0) / sz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = edgeDist(o, x0 + (i + 0.5) * sx, z0 + (j + 0.5) * sz), k = j * nx + i;
      const v = d <= 0 ? st : st * Math.exp(-d / fall); if (v > 0.01) AO[k] *= 1 - v; }
  }
  for (const d of M.props || []) {   // мелочи: мешки, бочки, ящики у стен
    if (!['sacks', 'drums', 'stack', 'hay', 'garden', 'lantern'].includes(d.k)) continue; const rr = d.k === 'garden' ? 2 : 0.9, st = d.k === 'lantern' ? 0.15 : 0.35;
    const i0 = Math.max(0, Math.floor((d.x - 3 - x0) / sx)), i1 = Math.min(nx - 1, Math.ceil((d.x + 3 - x0) / sx)), j0 = Math.max(0, Math.floor((d.z - 3 - z0) / sz)), j1 = Math.min(nz - 1, Math.ceil((d.z + 3 - z0) / sz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dd = Math.hypot(x0 + (i + 0.5) * sx - d.x, z0 + (j + 0.5) * sz - d.z) - rr, k = j * nx + i; AO[k] *= 1 - (dd <= 0 ? st : st * Math.exp(-dd / 0.6)); }
  }
  // упаковка: RGB — √(свет/4), A — контактная тень; второй — направление на свет (0..1) и высота земли
  const A8 = new Uint8Array(nx * nz * 4), D8 = new Uint8Array(nx * nz * 4);
  for (let k = 0; k < nx * nz; k++) {
    for (let c = 0; c < 3; c++) A8[k * 4 + c] = Math.round(Math.sqrt(clamp(L[k * 3 + c] / 4, 0, 1)) * 255);
    A8[k * 4 + 3] = Math.round(clamp(Math.max(AO[k], 0.3), 0, 1) * 255);
    let vx = D[k * 3], vy = D[k * 3 + 1], vz = D[k * 3 + 2]; const vl = Math.hypot(vx, vy, vz); if (vl > 1e-5) { vx /= vl; vy /= vl; vz /= vl; } else { vx = 0; vy = 1; vz = 0; }
    D8[k * 4] = Math.round((vx * 0.5 + 0.5) * 255); D8[k * 4 + 1] = Math.round((vy * 0.5 + 0.5) * 255); D8[k * 4 + 2] = Math.round((vz * 0.5 + 0.5) * 255); D8[k * 4 + 3] = Math.round((GH[k] - hmin) / hr * 255);
  }
  const mk = a => { const t = new THREE.DataTexture(a, nx, nz, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false; t.needsUpdate = true; return t; };
  return { tA: mk(A8), tD: mk(D8), x0, z0, Wm, Hm, hmin, hr, nx, nz };
}

/* ---- окружение (блики, мягкий свет) из неба профиля ---- */
function envMap(renderer, P) {
  const es = new THREE.Scene(), g = new THREE.SphereGeometry(10, 64, 32), c = [], p = g.attributes.position, v = new THREE.Vector3();
  const gr = P.gndC.clone().multiply(P.sunC).multiplyScalar(P.gndK * 0.55 + 0.05);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const y = v.y;
    const cc = y > 0 ? P.horC.clone().lerp(P.skyC, Math.pow(y, 0.55)) : P.horC.clone().lerp(gr, Math.min(1, -y * 4));
    const sd = Math.max(0, v.dot(P.sunDir)); cc.add(P.sunC.clone().multiplyScalar(Math.pow(sd, 48) * 3 * Math.min(1, P.sunI / 2) + Math.pow(sd, 6) * 0.25 * P.scat));
    c.push(cc.r, cc.g, cc.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  es.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(es, 0.03).texture; pm.dispose(); g.dispose(); return t;
}

/* ---- сборка света сцены ----
   opt: { q — уровень качества, mob, world (из buildWorld: H, lights), lowGfx } → объект управления */
export function createLighting(renderer, scene, M, P, opt) {
  const q = qualityOf(P.q), mob = !!opt.mob, world = opt.world || {}, H = world.H || (() => 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = P.exp;
  renderer.shadowMap.enabled = !!q.sh; renderer.shadowMap.type = THREE.PCFShadowMap;   // PCF с радиусом — управляемая мягкость (пасмурно — размыто, закат — чётче)
  // небо и дымка
  scene.background = P.horC.clone().lerp(P.skyC, 0.35);
  scene.fog = new THREE.FogExp2(P.fogC.clone(), P.haze);
  if (q.post || !mob) { scene.environment = envMap(renderer, P); scene.environmentIntensity = P.env; }
  // рассеянный свет: небо сверху, отражение от земли снизу
  const gndBounce = P.gndC.clone().multiply(P.sunC).multiplyScalar(0.35 + P.gndK * 0.6);
  const hemi = new THREE.HemisphereLight(C(P.amb).lerp(P.skyC, 0.2), gndBounce, P.hemiI * (q.post ? 1 : 1.12)); scene.add(hemi);
  // солнце / луна
  const sun = new THREE.DirectionalLight(P.sunC.clone(), P.sunI); sun.castShadow = !!q.sh;
  if (q.sh) { const s = mob ? Math.min(q.sh, 1024) : q.sh; sun.shadow.mapSize.set(s, s); Object.assign(sun.shadow.camera, { left: -q.shA, right: q.shA, top: q.shA, bottom: -q.shA, near: 1, far: 140 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = P.shR * q.soft; sun.shadow.blurSamples = 12; sun.shadow.intensity = P.shI; }
  scene.add(sun, sun.target);
  // отражённый свет с теневой стороны (от земли и стен) — без теней
  const fill = new THREE.DirectionalLight(gndBounce.clone().lerp(P.skyC, 0.3), P.sunI * P.fill * 0.35); if (!(globalThis.RZ_LDBG || {}).nofill) scene.add(fill, fill.target);
  // молния: свет сверху для вспышек грозы
  const bolt = P.bolts ? new THREE.DirectionalLight(C('#dfe8ff'), 0) : null; if (bolt) scene.add(bolt, bolt.target);
  // горящие окна
  (globalThis.RZ_LITU = globalThis.RZ_LITU || { value: 0 }).value = P.lit;
  // карта света
  let bk = null;
  try { bk = bake(M, H, (world.lights || []).filter(l => !l.dyn), q); } catch (e) { console.warn('[свет] запекание', e); }
  if (bk) { U.rzLM.value = bk.tA; U.rzLD.value = bk.tD; U.rzLMt.value.set(bk.x0, bk.z0, 1 / bk.Wm, 1 / bk.Hm); U.rzLP.value.set(P.lamp, 0.85, bk.hmin, bk.hr); }
  else U.rzLMt.value.set(0, 0, 0, 0);
  // живые источники (костры с мерцанием) — сила по профилю, физическое затухание
  const dyn = (world.lights || []).filter(l => l.dyn && l.L); for (const l of dyn) { l.L.decay = 2; l.L.distance = (LIGHT_KIND[l.kind] || LIGHT_KIND.fire).r * 1.4; l.L.userData.base = (LIGHT_KIND[l.kind] || LIGHT_KIND.fire).I * 2.2 * Math.max(0.15, P.lamp); l.L.intensity = l.L.userData.base; }
  // туман и мокрость
  const gy = bk ? bk.hmin : 0;
  U.rzFg.value.set(P.haze, P.gfog, 1 / P.gfH, gy); U.rzFs.value.set(P.sunDir.x, P.sunDir.y, P.sunDir.z, P.scat * 0.35); U.rzSc.value.copy(P.sunC).multiplyScalar(0.5); U.rzWet.value = P.wet;
  U.rzUF.value.copy(C(P.amb)).multiplyScalar(0.06 + 0.6 * clamp(1 - P.sunI / 2.4, 0, 1));   // днём почти ноль, ночью и в дождь — заметнее
  sweep(scene);

  const snapV = new THREE.Vector3(), bx = new THREE.Vector3(), by = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let flash = 0, nextBolt = 4 + Math.random() * 8, t = 0;
  const bg0 = scene.background.clone(), hemi0 = hemi.intensity;
  const ctl = {
    P, q, sun, hemi, fill, bake: bk,
    post: { exp: P.exp, bloom: P.bloom, thr: 1.8, lv: q.bloomLv, grade: { sat: P.sat, con: P.con, sh: P.sh, hi: P.hi }, lift: P.lift, ssao: q.ssao && !mob },
    // каждый кадр: солнце следует за полем боя, теневая камера привязана к текселям (без мерцания); туман от камеры; вспышки грозы
    update(dt, tgt, cam) {
      t += dt;
      const D = 60; sun.position.copy(tgt).addScaledVector(P.sunDir, D); sun.target.position.copy(tgt);
      if (sun.castShadow) {   // привязка к сетке текселей теневой карты по осям света
        const tex = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x; bx.crossVectors(up, P.sunDir).normalize(); by.crossVectors(P.sunDir, bx).normalize();
        const a = Math.round(tgt.dot(bx) / tex) * tex - tgt.dot(bx), b = Math.round(tgt.dot(by) / tex) * tex - tgt.dot(by);
        snapV.copy(bx).multiplyScalar(a).addScaledVector(by, b); sun.position.add(snapV); sun.target.position.add(snapV);
      }
      fill.position.set(tgt.x - P.sunDir.x * 40, tgt.y + 18, tgt.z - P.sunDir.z * 40); fill.target.position.copy(tgt);
      if (cam) U.rzFn.value = Math.max(24, cam.position.distanceTo(tgt) * 1.3);
      if (bolt) {
        nextBolt -= dt; if (nextBolt <= 0) { flash = 1; nextBolt = 5 + Math.random() * 11; bolt.position.set(tgt.x + (Math.random() - 0.5) * 60, 80, tgt.z + (Math.random() - 0.5) * 60); bolt.target.position.copy(tgt); }
        const f = flash * (0.6 + 0.4 * Math.sin(t * 60) * Math.sin(t * 23));   // двойная-тройная вспышка
        bolt.intensity = f * 5; hemi.intensity = hemi0 * (1 + f * 1.2); scene.background.copy(bg0).lerp(C('#c8d0e8'), f * 0.5); flash *= Math.pow(0.02, dt);
      }
    },
    flash(k) { flash = Math.max(flash, k || 1); },
    // цветокоррекция: оттенок региона карты (gfx3d GRADE) + профиль времени суток
    grade(g) { g = g || { sat: 1, con: 1, sh: [0, 0, 0], hi: [0, 0, 0] }; return { sat: g.sat * P.sat / 0.95, con: 1 + (g.con - 1) * 0.6 + (P.con - 1), sh: g.sh.map((v, i) => v * 0.45 + P.sh[i]), hi: g.hi.map((v, i) => v * 0.5 + P.hi[i]) }; },
    sweep,
    dispose() { if (bk) { bk.tA.dispose(); bk.tD.dispose(); } U.rzLMt.value.set(0, 0, 0, 0); if (scene.environment) scene.environment.dispose(); }
  };
  return ctl;
}
