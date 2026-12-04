/* RZ: New Era — реалистичная картинка 3D-боя.
   1) Материалы объектов: фото-текстуры (assets/tex, tools/ai2d/tex-art.js) накладываются «трипланарно» — по мировым координатам,
      без UV-развёртки, с картами нормалей. Цвет даёт палитра региона (цвет вершин), текстура — фактуру и рельеф.
   2) Земля: две текстуры региона, смешанные по шуму (без видимых повторов), на крутых склонах проступает скала.
   3) Пост-обработка: сцена в HDR-буфер со сглаживанием → свечение ярких мест (вспышки, взрывы, огонь, лава) →
      тональная компрессия ACES, цветокоррекция, виньетка. */
import * as THREE from 'three';

/* слои текстур материалов (порядок = номер слоя; в атрибуте вершин mt хранится слой + 1, 0 — без текстуры) */
export const MATS = ['rock', 'concrete', 'metal', 'rust', 'wood', 'canvas', 'bark', 'foliage', 'plaster', 'brick', 'rubber', 'snow'];
const FILE = { snow: 'g_snow' };
// плотность (повторов на метр), сила фактуры, доля собственного цвета фото (остальное — палитра игры), сила рельефа
const LAYER = {
  rock:     [0.21, 1.0, 0.35, 1.0], concrete: [0.42, 0.9, 0.15, 0.8], metal:   [0.5, 0.8, 0.0, 0.6], rust:   [0.5, 1.0, 0.55, 0.9],
  wood:     [0.75, 1.0, 0.45, 0.9], canvas:   [1.1, 1.0, 0.4, 1.0],   bark:    [0.9, 1.0, 0.55, 1.0], foliage: [0.7, 1.0, 0.35, 1.0],
  plaster:  [0.33, 0.9, 0.1, 0.7],  brick:    [0.55, 1.0, 0.5, 1.0],  rubber:  [1.3, 0.8, 0.2, 0.8], snow:   [0.22, 0.8, 0.5, 0.6]
};
export const MI = Object.fromEntries(MATS.map((m, i) => [m, i + 1]));

/* текстуры земли по регионам (js/mapgen.js REGIONS): основная, вторая (пятнами), доля второй, покрытие дороги */
const GROUND = {
  1: ['g_grass', 'g_dirt', 0.55, 'g_asphalt'], 2: ['g_asphalt', 'g_dirt', 0.5, 'g_asphalt'], 3: ['g_sand', 'g_gravel', 0.3, 'g_dirt'], 4: ['g_grass', 'g_dirt', 0.4, 'g_dirt'],
  5: ['g_dirt', 'g_mud', 0.55, 'g_gravel'], 6: ['g_gravel', 'g_grass', 0.45, 'g_asphalt'], 7: ['g_snow', 'g_gravel', 0.18, 'g_snow'], 8: ['g_asphalt', 'g_gravel', 0.5, 'g_asphalt'],
  9: ['g_mud', 'g_asphalt', 0.5, 'g_asphalt'], 10: ['g_gravel', 'g_asphalt', 0.5, 'g_asphalt'], 11: ['g_ash', 'g_gravel', 0.4, 'g_gravel'], 12: ['g_asphalt', 'g_dirt', 0.45, 'g_asphalt']
};
/* цветокоррекция по региону: насыщенность, контраст, тон теней и светов */
const GRADE = {
  def: { sat: 0.94, con: 1.07, sh: [0.0, 0.01, 0.025], hi: [0.02, 0.012, -0.01] },
  3: { sat: 0.86, con: 1.08, sh: [0.0, 0.0, 0.02], hi: [0.025, 0.012, -0.015] },
  7: { sat: 0.9, con: 1.06, sh: [0.0, 0.012, 0.035], hi: [0.0, 0.005, 0.012] },
  8: { sat: 0.86, con: 1.09, sh: [0.0, 0.012, 0.03], hi: [0.012, 0.01, 0.0] },
  9: { sat: 0.88, con: 1.08, sh: [0.005, 0.02, 0.0], hi: [0.02, 0.02, -0.01] },
  11: { sat: 0.95, con: 1.1, sh: [0.025, 0.0, 0.0], hi: [0.03, 0.01, -0.01] },
  12: { sat: 0.9, con: 1.09, sh: [0.02, 0.005, 0.0], hi: [0.03, 0.012, -0.012] }
};

/* ---------- загрузка ---------- */
let META = null, matSet = null;
const texCache = {};
const loadImg = u => new Promise((ok, no) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = no; i.src = u; });
const V = '?v=2';   // 2 — фото-текстуры CC0 с ambientCG (tools/tex-sources.md)
function meta() { return META || (META = fetch('assets/tex/tex.json' + V).then(r => r.ok ? r.json() : null).catch(() => null)); }
/* слои материалов → две текстуры-массива (цвет и нормали) одного размера */
export function materialTextures(renderer, lite) {
  if (matSet) return matSet;
  return (matSet = (async () => {
    const M = await meta(); if (!M) return null;
    const S = lite ? 256 : 512, n = MATS.length, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true });
    const alb = new Uint8Array(S * S * 4 * n), nor = lite ? null : new Uint8Array(S * S * 4 * n);
    const imgs = await Promise.all(MATS.map(m => { const f = FILE[m] || 'm_' + m; return Promise.all([loadImg('assets/tex/' + f + '.webp' + V), lite ? null : loadImg('assets/tex/' + f + '_n.webp' + V)]); }));
    imgs.forEach(([a, b], i) => {
      g.clearRect(0, 0, S, S); g.drawImage(a, 0, 0, S, S); alb.set(g.getImageData(0, 0, S, S).data, i * S * S * 4);
      if (nor) { g.clearRect(0, 0, S, S); g.drawImage(b, 0, 0, S, S); nor.set(g.getImageData(0, 0, S, S).data, i * S * S * 4); }
    });
    const mk = (data, srgb) => { const t = new THREE.DataArrayTexture(data, S, S, n); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
    const mean = MATS.map(m => (M[FILE[m] || 'm_' + m] || { mean: [0.5, 0.5, 0.5] }).mean).map(c => new THREE.Vector3(...c.map(v => Math.pow(Math.max(0.02, v), 2.2))));
    return { alb: mk(alb, true), nor: nor && mk(nor, false), mean, lite, prm: MATS.map(m => new THREE.Vector4(...LAYER[m])) };
  })().catch(e => { console.warn('[3D] текстуры материалов не загрузились', e); matSet = null; return null; }));
}
function tex2d(id, renderer, lite) {
  const k = id + (lite ? 'L' : '');
  return texCache[k] || (texCache[k] = Promise.all([loadImg('assets/tex/' + id + '.webp' + V), lite ? null : loadImg('assets/tex/' + id + '_n.webp' + V), meta()]).then(([a, b, M]) => {
    const t = new THREE.Texture(a), tn = b ? new THREE.Texture(b) : null;
    for (const x of [t, tn]) if (x) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); x.needsUpdate = true; }
    t.colorSpace = THREE.SRGBColorSpace;
    const m = (M && M[id] || { mean: [0.5, 0.5, 0.5] }).mean.map(v => Math.pow(Math.max(0.02, v), 2.2));
    return { t, tn, mean: new THREE.Vector3(...m) };
  }).catch(() => { delete texCache[k]; return null; }));
}
/* набор земли для региона (null — нет текстур: остаётся старая рисованная земля) */
export async function groundSet(region, renderer, lite, splat) {   // splat — ручная карта: ещё грунт и гравий по зонам (вытоптано, дворы)
  const G = GROUND[region] || GROUND[1];
  const [a, b, r, c, d] = await Promise.all([tex2d(G[0], renderer, lite), tex2d(G[1], renderer, lite), tex2d(G[3], renderer, lite), splat ? tex2d('g_mud', renderer, lite) : null, splat ? tex2d('g_gravel', renderer, lite) : null]);
  return a && b ? { a, b, r, c, d, mix: G[2] } : null;
}
/* дорога: к нарисованным колеям и разметке добавляется фактура покрытия (асфальт, грунт, гравий) */
export function patchRoad(mat, G) {
  if (!G || !G.r) return;
  const R = G.r;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { rzRT: { value: R.t }, rzRM: { value: R.mean } });
    if (R.tn) { shader.uniforms.rzRN = { value: R.tn }; shader.defines = Object.assign(shader.defines || {}, { RZ_NOR: '' }); }
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    shader.fragmentShader = VERT_HEAD + `uniform sampler2D rzRT; uniform vec3 rzRM;
#ifdef RZ_NOR
uniform sampler2D rzRN;
#endif
` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 ru = vRzP.xz / 6.0; vec3 rc = texture2D(rzRT, ru).rgb; vec3 rzWN = normalize(vRzN);
        diffuseColor.rgb *= mix(vec3(1.0), clamp(rc / rzRM, 0.0, 2.4), 0.85);
#ifdef RZ_NOR
        vec3 tn = texture2D(rzRN, ru).xyz * 2.0 - 1.0; rzWN = normalize(vec3(tn.x * 0.8 + rzWN.x, abs(tn.z) * rzWN.y, tn.y * 0.8 + rzWN.z));
#endif`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + setNormal);
  };
  mat.customProgramCacheKey = () => 'rz-road' + (R.tn ? 'n' : '');
  mat.needsUpdate = true;
}
// «сталкерская» гамма (2026-11-14): приглушённые цвета, тёплый желтовато-зелёный свет, холодные тени
export const gradeOf = region => { const g = Object.assign({}, GRADE.def, GRADE[region] || {}); return Object.assign(g, { sat: g.sat * 0.88, con: g.con * 1.02, hi: [g.hi[0] + 0.012, g.hi[1] + 0.016, g.hi[2] - 0.012], sh: [g.sh[0], g.sh[1] + 0.006, g.sh[2] + 0.006] }); };

/* ---------- шейдеры ---------- */
const NOISE = `
float rzH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rzN(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rzH(i), rzH(i + vec2(1, 0)), u.x), mix(rzH(i + vec2(0, 1)), rzH(i + vec2(1, 1)), u.x), u.y); }
float rzF(vec2 p){ return rzN(p) * 0.6 + rzN(p * 2.13 + 7.1) * 0.28 + rzN(p * 4.37 + 3.3) * 0.12; }`;
/* трипланарная выборка слоя L: цвет (отнесённый к среднему цвету слоя) и мировая нормаль (whiteout-смешение) */
const TRI = `
uniform sampler2DArray rzAlb;
#ifdef RZ_NOR
uniform sampler2DArray rzNor;
#endif
uniform vec3 rzMean[${MATS.length}];
uniform vec4 rzPrm[${MATS.length}];
vec3 rzTri(int L, vec3 P, vec3 N, out vec3 WN){
  vec4 pr = rzPrm[L]; float s = pr.x; float fl = float(L);
  vec3 w = pow(abs(N), vec3(4.0)); w /= (w.x + w.y + w.z);
  vec3 sg = sign(N); sg = mix(vec3(1.0), sg, abs(sg));
  vec2 ux = P.zy * s, uy = P.xz * s, uz = P.xy * s; ux.x *= sg.x; uy.x *= sg.y; uz.x *= -sg.z;
  vec3 c = vec3(0.0);
  if (w.x > 0.01) c += texture(rzAlb, vec3(ux, fl)).rgb * w.x;
  if (w.y > 0.01) c += texture(rzAlb, vec3(uy, fl)).rgb * w.y;
  if (w.z > 0.01) c += texture(rzAlb, vec3(uz, fl)).rgb * w.z;
  WN = N;
#ifdef RZ_NOR
  vec3 tx = texture(rzNor, vec3(ux, fl)).xyz * 2.0 - 1.0, ty = texture(rzNor, vec3(uy, fl)).xyz * 2.0 - 1.0, tz = texture(rzNor, vec3(uz, fl)).xyz * 2.0 - 1.0;
  tx.xy *= pr.w; ty.xy *= pr.w; tz.xy *= pr.w; tx.x *= sg.x; ty.x *= sg.y; tz.x *= -sg.z;
  tx = vec3(tx.xy + N.zy, abs(tx.z) * N.x); ty = vec3(ty.xy + N.xz, abs(ty.z) * N.y); tz = vec3(tz.xy + N.xy, abs(tz.z) * N.z);
  WN = normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
#endif
  return c;
}
/* цвет поверхности: палитра (base) × фактура; часть собственного цвета фото — при той же яркости */
vec3 rzApply(int L, vec3 base, vec3 c){
  vec4 pr = rzPrm[L]; vec3 m = rzMean[L];
  vec3 det = clamp(c / m, 0.0, 2.6);
  vec3 a = base * mix(vec3(1.0), det, pr.y);
  float lb = dot(base, vec3(0.2126, 0.7152, 0.0722)), lm = dot(m, vec3(0.2126, 0.7152, 0.0722));
  vec3 own = c * (lb / max(lm, 0.02));
  return mix(a, own, pr.z);
}
`;
const VERT_HEAD = `varying vec3 vRzP; varying vec3 vRzN;\n`;
const VERT_BODY = `vRzP = (modelMatrix * vec4(transformed, 1.0)).xyz; vRzN = normalize(mat3(modelMatrix) * objectNormal);\n`;
const setNormal = `normal = normalize((viewMatrix * vec4(rzWN, 0.0)).xyz);`;

function common(shader, T) {
  Object.assign(shader.uniforms, { rzAlb: { value: T.alb }, rzMean: { value: T.mean }, rzPrm: { value: T.prm } });
  if (T.nor) shader.uniforms.rzNor = { value: T.nor };
  shader.defines = shader.defines || {}; if (T.nor) shader.defines.RZ_NOR = '';
}
/* объекты карты (общий материал с цветами вершин): слой — атрибут mt */
export function patchObjects(mat, T, look) {
  if (!T) return;
  const GR = !!(look && look.splat);   // потёки и пятна грязи на стенах
  mat.onBeforeCompile = shader => {
    common(shader, T); if (GR) shader.defines.RZ_GRIME = ''; shader.uniforms.rzLit = (globalThis.RZ_LITU = globalThis.RZ_LITU || { value: 0 });
    shader.vertexShader = 'attribute float mt;\nvarying float vRzM;\n' + VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY + 'vRzM = mt;\n');
    shader.fragmentShader = 'varying float vRzM;\nuniform float rzLit;\n' + VERT_HEAD + NOISE + TRI + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 rzWN = normalize(vRzN); int rzL = int(vRzM + 0.5) - 1;
        float rzGl = 0.0; if (vRzM > 19.5) { rzGl = 1.0; vec3 bc = diffuseColor.rgb; diffuseColor.rgb = bc * mix(0.32, 0.12, rzLit); rzL = -1; }   // горящее окно/лампа
        if (rzL >= 0) { vec3 rzWN2; vec3 rc = rzTri(rzL, vRzP, rzWN, rzWN2); diffuseColor.rgb = rzApply(rzL, diffuseColor.rgb, rc); rzWN = rzWN2; }
#ifdef RZ_GRIME
        if (rzL >= 0 && rzL != 6 && rzL != 7 && rzL != 11) {   // не кора, не листва, не снег
          float vt = 1.0 - abs(normalize(vRzN).y), hz = vRzP.x * 0.83 + vRzP.z * 0.61;
          float st = rzN(vec2(hz * 2.6, vRzP.y * 0.32)) * 0.7 + rzN(vec2(hz * 7.0, vRzP.y * 0.9)) * 0.3;   // вертикальные потёки
          float bl = rzF(vec2(hz * 0.55, vRzP.y * 0.55) + vRzP.xz * 0.07);                              // крупные пятна
          diffuseColor.rgb *= 1.0 - vt * (0.2 * smoothstep(0.55, 0.85, st) + 0.14 * smoothstep(0.5, 0.8, bl));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.86, 0.74), vt * smoothstep(0.62, 0.9, bl) * 0.5);   // ржаво-земляной налёт
        }
#endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n if (rzGl > 0.5) totalEmissiveRadiance += vColor.rgb * vec3(1.05, 0.82, 0.6) * (2.6 * rzLit) * (0.8 + 0.4 * rzN(vRzP.xz * 1.7 + vRzP.y));').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n if (rzL >= 0) ' + setNormal);
  };
  mat.customProgramCacheKey = () => 'rz-obj' + (T.nor ? 'n' : '') + (GR ? 'g' : '');
  mat.needsUpdate = true;
}
/* земля: две текстуры региона по шуму + два масштаба против повторов + скала на склонах */
export function patchGround(mat, T, G, look, tint) {
  if (!T || !G) return;
  mat.map = null;
  if (tint) mat.color.copy(tint);   // тон прежней рисованной земли (без него ночь и пасмурные карты светлеют)
  const snowy = look && look.weather === 'snow', SP = !!(G.c && G.d && look && look.splat);
  mat.onBeforeCompile = shader => {
    common(shader, T);
    Object.assign(shader.uniforms, { rzGA: { value: G.a.t }, rzGB: { value: G.b.t }, rzMA: { value: G.a.mean }, rzMB: { value: G.b.mean }, rzMix: { value: G.mix } });
    if (T.nor) Object.assign(shader.uniforms, { rzGAn: { value: G.a.tn }, rzGBn: { value: G.b.tn } });
    const SPN = SP && T.nor && G.c.tn && G.d.tn;
    if (SP) { Object.assign(shader.uniforms, { rzGC: { value: G.c.t }, rzGD: { value: G.d.t }, rzMC: { value: G.c.mean }, rzMD: { value: G.d.mean } }); if (SPN) Object.assign(shader.uniforms, { rzGCn: { value: G.c.tn }, rzGDn: { value: G.d.tn } }); shader.defines.RZ_SPLAT = ''; if (SPN) shader.defines.RZ_SPN = ''; }
    shader.vertexShader = (SP ? 'attribute vec2 rzSp;\nvarying vec2 vRzSp;\n' : '') + VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY + (SP ? 'vRzSp = rzSp;\n' : ''));
    shader.fragmentShader = VERT_HEAD + NOISE + TRI + `
uniform sampler2D rzGA; uniform sampler2D rzGB; uniform vec3 rzMA; uniform vec3 rzMB; uniform float rzMix;
#ifdef RZ_NOR
uniform sampler2D rzGAn; uniform sampler2D rzGBn;
#endif
#ifdef RZ_SPLAT
varying vec2 vRzSp; uniform sampler2D rzGC; uniform sampler2D rzGD; uniform vec3 rzMC; uniform vec3 rzMD;
#endif
#ifdef RZ_SPN
uniform sampler2D rzGCn; uniform sampler2D rzGDn;
#endif
` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 rzP = vRzP, rzN0 = normalize(vRzN), rzWN = rzN0;
        float mac = rzF(rzP.xz * 0.045), m2 = rzF(rzP.xz * 0.12 + 17.0);
        vec2 u1 = rzP.xz / 7.5, u2 = mat2(0.8, -0.6, 0.6, 0.8) * rzP.xz / 19.0 + 0.37;
        float ka = smoothstep(0.25, 0.75, mac);
        vec3 ca = mix(texture2D(rzGA, u1).rgb, texture2D(rzGA, u2).rgb, ka * 0.6);
        vec3 cb = texture2D(rzGB, u1 * 1.17 + 0.5).rgb;
        float kb = smoothstep(0.5, 0.72, rzF(rzP.xz * 0.06 + 5.0) * 0.75 + m2 * 0.25 + (rzMix - 0.5) * 0.5);
        vec3 base = diffuseColor.rgb * (0.86 + 0.28 * mac);
        float lb = dot(base, vec3(0.2126, 0.7152, 0.0722));
        vec3 da = clamp(ca / rzMA, 0.0, 2.6), db = clamp(cb / rzMB, 0.0, 2.6);
        vec3 ga = mix(base * da, ca * lb / max(dot(rzMA, vec3(0.2126, 0.7152, 0.0722)), 0.02), 0.4);
        vec3 gb = mix(base * db, cb * lb / max(dot(rzMB, vec3(0.2126, 0.7152, 0.0722)), 0.02), 0.4);
        vec3 gc = mix(ga, gb, kb);
#ifdef RZ_NOR
        vec3 na = mix(texture2D(rzGAn, u1).xyz, texture2D(rzGAn, u2).xyz, ka * 0.6) * 2.0 - 1.0, nb = texture2D(rzGBn, u1 * 1.17 + 0.5).xyz * 2.0 - 1.0;
        vec3 tn = mix(na, nb, kb); rzWN = normalize(vec3(tn.x + rzN0.x, abs(tn.z) * rzN0.y, tn.y + rzN0.z));
#endif
#ifdef RZ_SPLAT
        {   // зоны ручной карты: x — вытоптанный грунт (обочины, лагерь, берег), y — гравий (дворы у построек); край рваный по шуму
          float nz = rzF(rzP.xz * 0.42 + 3.0), nz2 = rzF(rzP.xz * 1.3 + 11.0);
          vec2 uc = rzP.xz / 5.5 + 0.21, ud = rzP.xz / 3.2 + 0.63;
          vec3 cc = texture2D(rzGC, uc).rgb, cd = texture2D(rzGD, ud).rgb;
          float lmc = max(dot(rzMC, vec3(0.2126, 0.7152, 0.0722)), 0.02), lmd = max(dot(rzMD, vec3(0.2126, 0.7152, 0.0722)), 0.02);
          vec3 gw = mix(base * clamp(cc / rzMC, 0.0, 2.6), cc * lb / lmc, 0.72), gg = mix(base * clamp(cd / rzMD, 0.0, 2.6), cd * lb / lmd, 0.55);
          float kw = smoothstep(0.42, 0.66, vRzSp.x + (nz - 0.5) * 0.7 + (nz2 - 0.5) * 0.3), kg = smoothstep(0.45, 0.7, vRzSp.y + (nz - 0.5) * 0.8 + (nz2 - 0.5) * 0.35) * 0.9;
          gc = mix(gc, gw, kw); gc = mix(gc, gg, kg);
#ifdef RZ_SPN
          vec3 nw = texture2D(rzGCn, uc).xyz * 2.0 - 1.0, ng = texture2D(rzGDn, ud).xyz * 2.0 - 1.0;
          vec3 tn2 = mix(mix(vec3(0.0, 0.0, 1.0), nw, kw), ng, kg);
          if (kw + kg > 0.01) rzWN = normalize(mix(rzWN, normalize(vec3(tn2.x + rzN0.x, abs(tn2.z) * rzN0.y, tn2.y + rzN0.z)), max(kw, kg)));
#endif
        }
#endif
        float slope = 1.0 - rzN0.y, kr = smoothstep(${snowy ? '0.42, 0.7' : '0.3, 0.55'}, slope + (m2 - 0.5) * 0.18);
        if (kr > 0.0) { vec3 rn; vec3 rc = rzTri(0, rzP, rzN0, rn); vec3 rk = rzApply(0, base * 0.95, rc); gc = mix(gc, rk, kr); rzWN = normalize(mix(rzWN, rn, kr)); }
        diffuseColor.rgb = gc;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + setNormal);
  };
  mat.customProgramCacheKey = () => 'rz-ground' + (T.nor ? 'n' : '') + (snowy ? 's' : '') + (SP ? 'p' : '');
  mat.needsUpdate = true;
}

/* ---------- пост-обработка ---------- */
const FS_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DOWN = `uniform sampler2D t; uniform vec2 px; uniform float thr; varying vec2 vUv;
void main(){ vec2 o = px * 0.5;
  vec3 c = texture2D(t, vUv).rgb * 4.0 + texture2D(t, vUv + vec2(-o.x, -o.y)).rgb + texture2D(t, vUv + vec2(o.x, -o.y)).rgb + texture2D(t, vUv + vec2(-o.x, o.y)).rgb + texture2D(t, vUv + vec2(o.x, o.y)).rgb;
  c /= 8.0;
  if (thr > 0.0) { float b = max(c.r, max(c.g, c.b)); float k = clamp(b - thr + 0.5, 0.0, 1.0); k = k * k * 0.5; c *= max(k, b - thr) / max(b, 1e-4); c = min(c, vec3(24.0)); }
  gl_FragColor = vec4(c, 1.0); }`;
const UP = `uniform sampler2D t; uniform sampler2D add; uniform vec2 px; varying vec2 vUv;
void main(){ vec2 o = px * 0.5; vec3 c = vec3(0.0);
  c += texture2D(t, vUv + vec2(-o.x * 2.0, 0.0)).rgb + texture2D(t, vUv + vec2(o.x * 2.0, 0.0)).rgb + texture2D(t, vUv + vec2(0.0, -o.y * 2.0)).rgb + texture2D(t, vUv + vec2(0.0, o.y * 2.0)).rgb;
  c += (texture2D(t, vUv + vec2(-o.x, o.y)).rgb + texture2D(t, vUv + vec2(o.x, o.y)).rgb + texture2D(t, vUv + vec2(-o.x, -o.y)).rgb + texture2D(t, vUv + vec2(o.x, -o.y)).rgb) * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(add, vUv).rgb, 1.0); }`;
const FINAL = `uniform sampler2D tScene; uniform sampler2D tBloom; uniform float bloom; uniform float expo; uniform float sat; uniform float con;
uniform vec3 shT; uniform vec3 hiT; uniform float vig; uniform float seed; uniform vec2 res; uniform float lift; uniform sampler2D tAO; uniform float aoK; uniform vec2 aoPx; varying vec2 vUv;
vec3 rrt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){ const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= expo / 0.6; c = I * c; c = rrt(c); c = O * c; return clamp(c, 0.0, 1.0); }
vec3 srgb(vec3 c){ return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308))); }
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  if (aoK > 0.0) { float ao = (texture2D(tAO, vUv).r * 2.0 + texture2D(tAO, vUv + aoPx).r + texture2D(tAO, vUv - aoPx).r + texture2D(tAO, vUv + vec2(aoPx.x, -aoPx.y)).r + texture2D(tAO, vUv + vec2(-aoPx.x, aoPx.y)).r) / 6.0; c *= mix(1.0, ao, aoK); }
  c += texture2D(tBloom, vUv).rgb * bloom;
  c = srgb(aces(c));
  c = mix(c, sqrt(c), lift);   // мягкий подъём глубоких теней — без провалов в черноту
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, sat);
  c = (c - 0.5) * con + 0.5;
  c += shT * (1.0 - smoothstep(0.0, 0.55, l)) + hiT * smoothstep(0.45, 1.0, l);
  vec2 q = vUv - 0.5; q.x *= res.x / res.y; c *= 1.0 - vig * smoothstep(0.35, 1.05, length(q));
  c += (fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`;

/* экранное затенение (SAO, «Ультра»): по глубине кадра, половинное разрешение, 12 выборок по спирали */
const SAO = `uniform sampler2D tD; uniform float cn; uniform float cf; uniform vec2 pj; uniform float rad; uniform float asp; varying vec2 vUv;
float vz(vec2 uv){ float d = texture2D(tD, uv).r; return (cn * cf) / ((cf - cn) * d - cf); }
vec3 vp(vec2 uv){ float z = vz(uv); return vec3((uv * 2.0 - 1.0) * pj * (-z), z); }
void main(){ vec3 P = vp(vUv); if (-P.z > cf * 0.95) { gl_FragColor = vec4(1.0); return; }
  vec3 N = normalize(cross(dFdx(P), dFdy(P))); float h = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
  float uvR = rad / (pj.y * 2.0 * (-P.z)), s = 0.0;
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996 + h, r = (float(i) + 0.5) / 12.0; vec2 o = vec2(cos(a) * asp, sin(a)) * r * uvR; vec3 v = vp(vUv + o) - P; float vv = dot(v, v);
    s += max(0.0, dot(v, N) - 0.03 * (-P.z) * 0.02) / (vv + 0.04) * (1.0 - smoothstep(rad * rad, rad * rad * 4.0, vv)); }
  gl_FragColor = vec4(vec3(clamp(1.0 - s * rad * 0.22, 0.0, 1.0)), 1.0); }`;

export function makePost(renderer, opt) {
  const gl = renderer.getContext();
  if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) return null;
  const msaa = opt.msaa || 0, LV = Math.max(2, Math.min(5, opt.levels || 5));   // уровней свечения: «Среднее» — 3 (на 4 прохода меньше)
  const rtOpt = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Math.min(msaa, gl.getParameter(gl.MAX_SAMPLES) || 0), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const aoRT = opt.ssao ? new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null;
  if (aoRT) main.depthTexture = new THREE.DepthTexture(4, 4);
  const down = [], up = [];
  for (let i = 0; i < LV; i++) { down.push(new THREE.WebGLRenderTarget(4, 4, rtOpt)); if (i < LV - 1) up.push(new THREE.WebGLRenderTarget(4, 4, rtOpt)); }
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
  const sm = (fs, u) => new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
  const mDown = sm(DOWN, { t: { value: null }, px: { value: new THREE.Vector2() }, thr: { value: 0 } });
  const mUp = sm(UP, { t: { value: null }, add: { value: null }, px: { value: new THREE.Vector2() } });
  const g = opt.grade || GRADE.def;
  const mFin = sm(FINAL, { tScene: { value: main.texture }, tBloom: { value: black }, bloom: { value: opt.bloom == null ? 0.55 : opt.bloom }, expo: { value: 1 }, sat: { value: g.sat }, con: { value: g.con },
    shT: { value: new THREE.Vector3(...g.sh) }, hiT: { value: new THREE.Vector3(...g.hi) }, vig: { value: opt.vig == null ? 0.32 : opt.vig }, seed: { value: 0 }, res: { value: new THREE.Vector2(1, 1) },
    lift: { value: opt.lift || 0 }, tAO: { value: black }, aoK: { value: 0 }, aoPx: { value: new THREE.Vector2() } });
  const mAO = aoRT ? sm(SAO, { tD: { value: main.depthTexture }, cn: { value: 0.5 }, cf: { value: 260 }, pj: { value: new THREE.Vector2(1, 1) }, rad: { value: 0.9 }, asp: { value: 1 } }) : null;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qs.add(quad);
  const pass = (m, rt) => { quad.material = m; renderer.setRenderTarget(rt); renderer.render(qs, qc); };
  let W = 0, H = 0;
  const P = {
    thr: 1.0, ao: 0.75,
    setSize(w, h) {
      if (w === W && h === H) return; W = w; H = h;
      main.setSize(w, h); mFin.uniforms.res.value.set(w, h); if (aoRT) { aoRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1)); mFin.uniforms.aoPx.value.set(1.2 / Math.max(1, w >> 1), 1.2 / Math.max(1, h >> 1)); }
      let bw = Math.max(1, w >> 1), bh = Math.max(1, h >> 1);
      for (let i = 0; i < LV; i++) { down[i].setSize(bw, bh); if (i < LV - 1) up[i].setSize(bw, bh); bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1); }
    },
    render(scene, camera, expo) {
      const v = new THREE.Vector2(); renderer.getDrawingBufferSize(v); P.setSize(v.x, v.y);
      renderer.setRenderTarget(main); renderer.render(scene, camera);
      if (aoRT) { const u = mAO.uniforms, pm = camera.projectionMatrix.elements; u.cn.value = camera.near; u.cf.value = camera.far; u.pj.value.set(1 / pm[0], 1 / pm[5]); u.asp.value = pm[0] / pm[5]; pass(mAO, aoRT); mFin.uniforms.tAO.value = aoRT.texture; mFin.uniforms.aoK.value = P.ao; }
      // свечение: порог по яркости → цепочка уменьшений → обратно с накоплением
      let src = main.texture, sw = W, sh = H;
      for (let i = 0; i < LV; i++) { mDown.uniforms.t.value = src; mDown.uniforms.px.value.set(1 / sw, 1 / sh); mDown.uniforms.thr.value = i === 0 ? P.thr : 0; pass(mDown, down[i]); src = down[i].texture; sw = down[i].width; sh = down[i].height; }
      let cur = down[LV - 1];
      for (let i = LV - 2; i >= 0; i--) { mUp.uniforms.t.value = cur.texture; mUp.uniforms.add.value = down[i].texture; mUp.uniforms.px.value.set(1 / cur.width, 1 / cur.height); pass(mUp, up[i]); cur = up[i]; }
      mFin.uniforms.tBloom.value = cur.texture; mFin.uniforms.expo.value = expo; mFin.uniforms.seed.value = (mFin.uniforms.seed.value + 17.3) % 1000;
      pass(mFin, null);
    },
    grade(gr) { mFin.uniforms.sat.value = gr.sat; mFin.uniforms.con.value = gr.con; mFin.uniforms.shT.value.set(...gr.sh); mFin.uniforms.hiT.value.set(...gr.hi); },
    dispose() { if (aoRT) { aoRT.dispose(); mAO.dispose(); if (main.depthTexture) main.depthTexture.dispose(); } main.dispose(); down.forEach(r => r.dispose()); up.forEach(r => r.dispose()); [mDown, mUp, mFin].forEach(m => m.dispose()); quad.geometry.dispose(); black.dispose(); }
  };
  return P;
}
