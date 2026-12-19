/* RZ: New Era — генератор тактических карт кампании (обычный скрипт, глобальный объект RZMAP).
   Используется правилами боя (детерминированно: одна миссия — одна и та же карта) и 3D-ареной (вид).

   Карта = композиция, а не шум:
     1) форма территории и маршруты задаются типом миссии (разведка, продвижение, укреплённая позиция, обход,
        ключевой объект, финал) — опорные точки + сглаживание Catmull-Rom;
     2) вдоль маршрутов — коридоры, на маршруте — открытые площадки (здесь стоят волны врагов);
     3) всё остальное заполняется КРУПНЫМИ препятствиями набора региона (склады, штабеля контейнеров, вагоны,
        скалы, лес...) — они режут карту на зоны и закрывают обзор: волны не видят друг друга;
     4) у дороги и на площадках — низкие укрытия; ориентир миссии — уникальное крупное сооружение;
     5) рельеф (высоты) — платформы, насыпи, холмы: для вида и передвижения в 3D.

   Препятствие: круг {x,z,r} или прямоугольник {x,z,w,d,a} (a — поворот, рад). h=1 — высокое (закрывает линию огня),
   h=0 — низкое укрытие (через него стреляют, но цель за ним прикрыта). t — тип (для вида), s — «этажей» (штабель). */
(function (G) {
  'use strict';
  const rng = n => { let r = n | 0; return () => { r = (r + 0x6D2B79F5) | 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const r2 = v => Math.round(v * 100) / 100;

  /* ---------- геометрия препятствий (общая для правил боя и вида) ---------- */
  const isRect = o => o.w != null;
  function local(o, x, z) { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), dx = x - o.x, dz = z - o.z; return [dx * c + dz * s, -dx * s + dz * c]; }
  function world(o, lx, lz) { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0); return [o.x + lx * c - lz * s, o.z + lx * s + lz * c]; }
  /* расстояние от точки до препятствия (0 — внутри) */
  function dist(o, x, z) {
    if (!isRect(o)) return Math.max(0, Math.hypot(x - o.x, z - o.z) - o.r);
    const [lx, lz] = local(o, x, z), dx = Math.max(0, Math.abs(lx) - o.w / 2), dz = Math.max(0, Math.abs(lz) - o.d / 2); return Math.hypot(dx, dz);
  }
  function segDist(ax, az, bx, bz, px, pz) { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)); return Math.hypot(ax + dx * t - px, az + dz * t - pz); }
  /* пересекает ли отрезок препятствие, «раздутое» на pad (pad < 0 — ужатое) */
  function hitsSeg(o, ax, az, bx, bz, pad) {
    { const R = (isRect(o) ? (o.w + o.d) * 0.5 : o.r) + Math.abs(pad) + 0.01;   /* 2026-12-12: быстрая точная отсечка — препятствие вне прямоугольника отрезка (результат тот же) */
      if (o.x - R > (ax > bx ? ax : bx) || o.x + R < (ax < bx ? ax : bx) || o.z - R > (az > bz ? az : bz) || o.z + R < (az < bz ? az : bz)) return false; }
    if (!isRect(o)) return segDist(ax, az, bx, bz, o.x, o.z) < o.r + pad;
    if (segDist(ax, az, bx, bz, o.x, o.z) > (o.w + o.d) * 0.5 + Math.abs(pad) + 0.01) return false;
    const [x1, z1] = local(o, ax, az), [x2, z2] = local(o, bx, bz), hw = o.w / 2 + pad, hd = o.d / 2 + pad;
    let t0 = 0, t1 = 1; const dx = x2 - x1, dz = z2 - z1;
    for (const [p, d, lo, hi] of [[x1, dx, -hw, hw], [z1, dz, -hd, hd]]) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; }
      else { let ta = (lo - p) / d, tb = (hi - p) / d; if (ta > tb) { const q = ta; ta = tb; tb = q; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t0 > t1) return false; }
    }
    return true;
  }
  /* вытолкнуть точку из препятствия (с запасом pad) */
  function pushOut(o, x, z, pad) {
    if (!isRect(o)) { const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), rr = o.r + pad; if (d >= rr) return null; const k = rr / (d || 1); return [o.x + dx * k, o.z + dz * k]; }
    { const R = (o.w + o.d) * 0.5 + Math.abs(pad) + 0.01; if (x - o.x > R || o.x - x > R || z - o.z > R || o.z - z > R) return null; }   /* быстрая отсечка (результат тот же) */
    const [lx, lz] = local(o, x, z), hw = o.w / 2 + pad, hd = o.d / 2 + pad;
    if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) return null;
    const px = hw - Math.abs(lx), pz = hd - Math.abs(lz);
    return px < pz ? world(o, Math.sign(lx || 1) * hw, lz) : world(o, lx, Math.sign(lz || 1) * hd);
  }
  const radius = o => isRect(o) ? Math.hypot(o.w, o.d) / 2 : o.r;

  /* ---------- 12 регионов ---------- */
  // kit — что заполняет территорию (вес, тип); cover — низкие укрытия; sky/fog/light — атмосфера; ground/road — палитра
  const REGIONS = {
    1: { name: 'Заброшенный пригород', kit: [[3, 'house'], [2, 'trees'], [2, 'garage'], [1, 'cars'], [1, 'cont']], cover: ['block', 'car', 'bags', 'crates'],
      ground: ['#9d9a6a', '#7f7d52', '#b3ad7d'], road: '#6d6352', grass: '#6f7a3a', sky: '#bcd2e4', fog: '#c9d2cf', fogD: [70, 190], light: '#fff3dc', sun: 3.0, weather: 'haze', lift: 'hills' },
    2: { name: 'Промышленная окраина', kit: [[4, 'cont'], [2, 'warehouse'], [2, 'wagons'], [1, 'tanks'], [1, 'pipes']], cover: ['block', 'crates', 'barrels', 'bags'],
      ground: ['#8d8a80', '#6f6c64', '#a39f94'], road: '#4f4c47', grass: '#6a6d45', sky: '#9aa3ab', fog: '#9da29f', fogD: [45, 150], light: '#e8e4da', sun: 2.2, weather: 'smog', lift: 'platforms' },
    3: { name: 'Пустыня и каньоны', kit: [[5, 'cliff'], [2, 'ruin'], [1, 'derrick']], cover: ['bags', 'block', 'rocks'],
      ground: ['#d8b47c', '#c39b62', '#e6c896'], road: '#a8835a', grass: '#9a8a4a', sky: '#e8d2a8', fog: '#e2c99c', fogD: [50, 170], light: '#ffe6c0', sun: 3.4, weather: 'sand', lift: 'mesas' },
    4: { name: 'Лес и секретные объекты', kit: [[5, 'forest'], [2, 'bunker'], [1, 'tower']], cover: ['logs', 'bags', 'rocks'],
      ground: ['#5e6b3c', '#4c5a30', '#6f7c48'], road: '#5a4a34', grass: '#4f6a2a', sky: '#a9b8b0', fog: '#a7b2a8', fogD: [22, 95], light: '#e6efe0', sun: 1.6, weather: 'forestfog', lift: 'hills' },
    5: { name: 'Пустошь-свалка', kit: [[4, 'scrap'], [2, 'carstack'], [2, 'cont'], [1, 'hangar']], cover: ['tires', 'barrels', 'crates'],
      ground: ['#8a6f52', '#6c5440', '#a0836a'], road: '#5a4535', grass: '#7a6a3a', sky: '#c99a6a', fog: '#b98f68', fogD: [40, 150], light: '#ffd2a0', sun: 2.6, weather: 'dust', lift: 'mounds' },
    6: { name: 'Плотина и горная инфраструктура', kit: [[4, 'cliff'], [2, 'substation'], [1, 'pylon'], [1, 'building']], cover: ['block', 'bags'],
      ground: ['#7b8466', '#646c52', '#8f977a'], road: '#5d5a52', grass: '#5a6e3a', sky: '#aab8c6', fog: '#b4bec6', fogD: [45, 160], light: '#e8eef4', sun: 2.0, weather: 'mist', lift: 'ledges' },
    7: { name: 'Заснеженные земли', kit: [[4, 'icecliff'], [3, 'snowforest'], [1, 'hut'], [1, 'cont']], cover: ['bags', 'block', 'logs'],
      ground: ['#e8eef2', '#cfd8e0', '#f6f8fa'], road: '#a9a39a', grass: '#c8d4dc', sky: '#cdd8e4', fog: '#d6e0ea', fogD: [25, 110], light: '#eef4ff', sun: 2.0, weather: 'snow', lift: 'hills' },
    8: { name: 'Разрушенный мегаполис', kit: [[5, 'tower'], [2, 'ruin'], [2, 'cars']], cover: ['car', 'block', 'bags'],
      ground: ['#77757a', '#5f5e63', '#8a888c'], road: '#3e3d40', grass: '#5b6040', sky: '#6f7884', fog: '#7a8088', fogD: [35, 140], light: '#cfd8e4', sun: 1.5, weather: 'rain', lift: 'platforms' },
    9: { name: 'Загрязнённая промзона', kit: [[3, 'tanks'], [2, 'pipes'], [2, 'building'], [1, 'cont']], cover: ['barrels', 'block'],
      ground: ['#7d806a', '#62654f', '#8f9378'], road: '#4b4c42', grass: '#6c7a3a', sky: '#9aa892', fog: '#9fae8f', fogD: [25, 110], light: '#d8ecc8', sun: 1.7, weather: 'toxic', lift: 'pits' },
    10: { name: 'Аэродром и укреплённая база', kit: [[3, 'hangar'], [2, 'bunker'], [2, 'cont'], [1, 'plane']], cover: ['bags', 'block', 'crates'],
      ground: ['#8b8c78', '#707260', '#9e9f8c'], road: '#55554f', grass: '#6f7a44', sky: '#a6b4c2', fog: '#b0b8be', fogD: [55, 190], light: '#f0f2ee', sun: 2.6, weather: 'wind', lift: 'berms' },
    11: { name: 'Вулканические горы', kit: [[5, 'lavarock'], [2, 'fortress'], [1, 'mine']], cover: ['rocks', 'block'],
      ground: ['#3d3633', '#2c2624', '#4c4440'], road: '#5a4a40', grass: '#4a3a2a', sky: '#4a2e28', fog: '#5a3a30', fogD: [30, 120], light: '#ffb08a', sun: 1.8, weather: 'ash', lift: 'ledges' },
    12: { name: 'Столица в огне', kit: [[4, 'gov'], [2, 'tower'], [2, 'ruin'], [1, 'monument']], cover: ['block', 'bags', 'car'],
      ground: ['#6f6a66', '#57534f', '#827c77'], road: '#3a3734', grass: '#4f5038', sky: '#4f4a52', fog: '#6a5f5c', fogD: [35, 140], light: '#ffc8a0', sun: 1.9, weather: 'storm', lift: 'platforms' }
  };

  /* ---------- 6 типов миссий: композиция маршрутов (опорные точки в долях карты; x — вглубь, z — поперёк) ---------- */
  const LAYOUTS = {
    1: { name: 'Разведка', size: [72, 50], routes: [[[0.04, 0.5], [0.3, 0.25], [0.55, 0.6], [0.8, 0.35], [0.96, 0.55]], [[0.3, 0.25], [0.45, 0.85], [0.8, 0.35]]], plazas: [0.45, 0.85] },
    2: { name: 'Продвижение', size: [84, 64], routes: [[[0.04, 0.12], [0.5, 0.1], [0.92, 0.22], [0.86, 0.48], [0.25, 0.5], [0.12, 0.72], [0.5, 0.9], [0.96, 0.86]]], plazas: [0.33, 0.62, 0.88] },
    3: { name: 'Укреплённая позиция', size: [86, 56], routes: [[[0.04, 0.5], [0.28, 0.2], [0.5, 0.55], [0.7, 0.4], [0.94, 0.5]], [[0.28, 0.2], [0.42, 0.88], [0.7, 0.4]]], plazas: [0.5, 0.92], fort: 0.85 },
    4: { name: 'Обходной манёвр', size: [94, 64], routes: [[[0.04, 0.5], [0.22, 0.5], [0.4, 0.14], [0.68, 0.16], [0.86, 0.5], [0.97, 0.5]], [[0.22, 0.5], [0.4, 0.86], [0.68, 0.84], [0.86, 0.5]]], plazas: [0.25, 0.6, 0.95], block: [0.54, 0.5] },
    5: { name: 'Ключевой объект', size: [96, 72], routes: [[[0.04, 0.3], [0.3, 0.12], [0.6, 0.18], [0.82, 0.5], [0.6, 0.82], [0.3, 0.8], [0.4, 0.5], [0.96, 0.62]]], plazas: [0.3, 0.55, 0.9], landmark: [0.52, 0.5] },
    6: { name: 'Финальная операция', size: [116, 84], routes: [[[0.03, 0.1], [0.35, 0.08], [0.55, 0.3], [0.2, 0.45], [0.3, 0.72], [0.62, 0.62], [0.8, 0.88], [0.97, 0.6]], [[0.55, 0.3], [0.85, 0.32], [0.97, 0.6]]], plazas: [0.25, 0.5, 0.75, 0.95], fort: 0.9 }
  };

  /* ---------- карты, собранные вручную по картинке (2026-12-01): spec.hand = ключ ----------
     Координаты в метрах: x — вглубь (от старта к финишу), z — поперёк. Объекты — те же правила, что у генератора:
     h=1 закрывает обзор, h=0 низкое укрытие, h=-1 непроходимо, но простреливается (забор-сетка). props — только вид. */
  const A0 = -0.5;   // постройки развёрнуты вдоль диагонали дороги (как на картинке)
  const HAND = {
    // гл. 1, миссия 1: блокпост у моста — дорога из леса к КПП, палаточный лагерь, штаб за забором, мост через реку
    s1m1: { W: 80, H: 56, look: { ground: ['#7e8a4c', '#66733c', '#929c5a'], grass: '#5d7834', road: '#8a7458' }, dirt: 1,
      routes: [[[8.1, 30], [10, 22], [12.4, 17.2], [20.1, 7.7], [29.6, 1.8], [39.2, -3.6], [47.8, -8.4], [56.4, -13.1], [62.2, -16.7], [68.8, -21.5], [76.5, -26.2]],
        [[39.2, -3.6], [45.5, -1.2], [51, 1]]],
      plazas: [{ x: 22, z: 6, r: 8 }, { x: 49.5, z: -8.5, r: 9 }],
      river: { pts: [[30, -34], [47.8, -26.8], [62.2, -21.5], [74.1, -17.9], [86, -11.5]], w: 9 },
      lm: { k: 'checkpoint', x: 47, z: -10 },
      obs: [
        // лагерь у реки (слева сверху)
        { t: 'tent', x: 16.7, z: -15.2, w: 7, d: 5, a: A0, h: 1 }, { t: 'cabin', x: 25.4, z: -18.6, w: 6.5, d: 4.2, a: A0, h: 1 },
        { t: 'mast', x: 20.2, z: -23, r: 1.6, h: 1 }, { t: 'wtower', x: 33, z: -21.6, w: 3, d: 3, a: A0, h: 1 },
        { t: 'tent', x: 41.6, z: -15.2, w: 7.5, d: 5, a: A0, h: 1 }, { t: 'truck', x: 33.6, z: -10.8, w: 7, d: 2.6, a: -0.55, h: 1 },
        { t: 'booth', x: 45.6, z: -11.4, w: 2.4, d: 2.4, a: A0, h: 1 },
        { t: 'bags', x: 14.2, z: -9.4, w: 5, d: 0.9, a: A0, h: 0 }, { t: 'bags', x: 49.6, z: -13.8, w: 4, d: 0.9, a: A0, h: 0 }, { t: 'bags', x: 53, z: -16.6, w: 3.4, d: 0.9, a: A0, h: 0 },
        // у моста: будки охраны
        { t: 'booth', x: 57.4, z: -9.6, w: 2.4, d: 2.4, a: A0, h: 1 }, { t: 'booth', x: 66.6, z: -13.2, w: 2.4, d: 2.4, a: A0, h: 1 },
        // противотанковые ежи и бетонные блоки у дороги
        { t: 'hedge', x: 36.8, z: -6, r: 0.9, h: 0 }, { t: 'hedge', x: 46.6, z: -4.4, r: 0.9, h: 0 }, { t: 'hedge', x: 39.6, z: 4.4, r: 0.9, h: 0 }, { t: 'hedge', x: 27, z: 8.6, r: 0.9, h: 0 },
        { t: 'block', x: 34, z: -5, w: 2.4, d: 0.7, a: A0, h: 0 }, { t: 'block', x: 41.4, z: -7.2, w: 2.4, d: 0.7, a: A0, h: 0 }, { t: 'block', x: 30.6, z: 8.4, w: 2.4, d: 0.7, a: A0, h: 0 },
        { t: 'block', x: 52.4, z: -5.6, w: 2.4, d: 0.7, a: A0, h: 0 }, { t: 'block', x: 24.2, z: 13.6, w: 2.4, d: 0.7, a: A0, h: 0 },
        // остановка и разрушенная стена (слева)
        { t: 'busstop', x: 18.2, z: -1.2, w: 9, d: 4.5, a: A0, h: 1 }, { t: 'ruinwall', x: 8, z: 0.4, w: 5.5, d: 4.4, a: A0, h: 1 },
        { t: 'bags', x: 14, z: 6.2, w: 4, d: 0.9, a: A0, h: 0 },
        // штаб за забором (справа)
        { t: 'hq', x: 64.8, z: 0.4, w: 12, d: 9, a: A0, h: 1 }, { t: 'wtower', x: 74.6, z: -9.6, w: 3, d: 3, a: A0, h: 1 },
        { t: 'shed', x: 55.8, z: 3.4, w: 4, d: 3, a: A0, h: 1 }, { t: 'cont', x: 67, z: 10.6, w: 6.1, d: 2.44, a: A0, h: 1, s: 1 },
        { t: 'camo', x: 50.7, z: 10, w: 8, d: 5, a: A0, h: 1 }, { t: 'cpipes', x: 39.8, z: 12.2, w: 3.6, d: 2.6, a: A0, h: 0 },
        { t: 'crates', x: 58.6, z: 15.6, w: 2.2, d: 1.2, a: A0, h: 0 }, { t: 'crates', x: 48.8, z: 16.4, w: 2.2, d: 1.2, a: A0, h: 0 }, { t: 'barrels', x: 61.4, z: 9.6, r: 0.9, h: 0 },
        // лес и скалы по краям
        { t: 'forest', x: 4.4, z: -8.4, r: 4, h: 1 }, { t: 'forest', x: 3, z: 9.6, r: 3.4, h: 1 }, { t: 'forest', x: 12, z: -24.4, r: 4, h: 1 }, { t: 'forest', x: 28.8, z: -26.4, r: 3, h: 1 },
        { t: 'forest', x: 26.6, z: 20.4, r: 2.6, h: 1 }, { t: 'forest', x: 34.6, z: 25, r: 3.4, h: 1 }, { t: 'forest', x: 45.4, z: 25.4, r: 3, h: 1 }, { t: 'forest', x: 78.2, z: 3.4, r: 3, h: 1 },
        { t: 'forest', x: 71.4, z: 17.6, r: 3.4, h: 1 }, { t: 'forest', x: 76, z: 25, r: 3, h: 1 }, { t: 'forest', x: 15.4, z: 25.6, r: 2.6, h: 1 }, { t: 'forest', x: 9.4, z: 12, r: 2.4, h: 1 },
        { t: 'cliff', x: 2.8, z: -19.6, r: 4.5, h: 1 }, { t: 'cliff', x: 77, z: 13.4, r: 3, h: 1 }
      ],
      // заборы двора штаба: секции по 3 м, простреливаются, но не проходятся
      fences: [[[27.8, 10.4], [57.9, 22.8]], [[77.8, -4.6], [58.6, 22.2]]],
      props: [{ k: 'barrier', x: 39.6, z: -7.4, a: A0 + 1.57, up: 1 }, { k: 'barrier', x: 58.3, z: -17.9, a: A0 + 1.57, up: 1 }, { k: 'lamp', x: 59.6, z: -18.8 }, { k: 'lamp', x: 65.2, z: -16.4 }, { k: 'lamp', x: 63.4, z: -3.6 },
        { k: 'sign', x: 23.4, z: -3.8, a: A0 }, { k: 'drums', x: 46.8, z: -11.2 }, { k: 'drums', x: 61.2, z: -11.4 }]
    },
    // гл. 1, миссия 2: склад у старой мельницы — двор за частоколом, ворота (их ломают выстрелами), открытые склады с зерном, мельница у ручья
    s1m2: (() => {
      // раскладка в «координатах картинки»: u — вправо по экрану, v — вглубь; на карту — поворотом (камера смотрит вдоль F)
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h });
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      return { W: 96, H: 72, look: { ground: ['#7a7246', '#655e38', '#8a8256'], grass: '#66682f', road: '#7a6248' }, dirt: 1, noDeco: 1, noRats: 1,
        routes: [[p(-24, -33), p(-15, -27), p(-6, -21), p(0, -15), p(0, -7), p(1.5, 1), p(5, 8)]],
        plazas: [Object.assign(q(0.5, 1), { r: 7 }), Object.assign(q(5, 8.5), { r: 6 })],
        river: { src: 1, pts: [p(31.6, 23.5), p(31.6, 14), p(31.6, 2), p(32.2, -12), p(35, -26), p(39, -40), p(41, -50)], w: 6 },   // ручей вплотную к мельнице: колесо — в воде
        lm: Object.assign({ k: 'mill' }, q(24, 14)),
        mount: { o: p(0, 25.5), dir: [Fx, Fz], h: 26, run: 24 },   // гора за частоколом (только рельеф; проход закрыт obs 'mount')
        gate: Object.assign(q(0, -10), { w: 6.2, a: A1 }),
        obs: [
          B('storeshed', -6, 15.2, 15, 6.5, 1), B('storeshed', 10, 15.2, 12.5, 6.5, 1), B('mill', 24.3, 14, 9, 7, 1),
          B('hayshed', 23, 1.5, 5, 3.4, 1), B('cabin', -11, -5, 5, 3.6, 1), B('truck', -12, 4.5, 7, 2.6, 1, Math.PI / 2),
          B('wtower', 9, -7.2, 3, 3, 1), B('wtower', -19, 23, 3, 3, 1),
          B('tarpstack', -3, 6, 4, 2.4, 0), B('tarpstack', 9.5, 6.5, 4.4, 2.6, 0, 0.15), B('cart', 15, 1.5, 2.6, 1.4, 0, 0.6), B('cart', -12.5, 10, 2.6, 1.4, 0, -0.4),
          B('crates', 4.5, -6.5, 2.2, 1.2, 0), Cc('barrels', -5, -6.5, 0.9, 0),
          // перед воротами: бетонные блоки, ящики и бочки
          B('block', -7, -14.5, 2.4, 0.7, 0, 0.2), B('block', 6, -15.5, 2.4, 0.7, 0, -0.15), B('crates', 11, -14, 2.2, 1.2, 0), B('crates', 15, -13.6, 2.2, 1.2, 0, 0.3), Cc('barrels', 8.5, -17, 0.9, 0),
          B('bags', -11, -17, 4, 0.9, 0, 0.3),
          // лес, скалы и камни вокруг
          Cc('forest', -29, -14, 4, 1), Cc('forest', -31, 4, 4, 1), Cc('forest', -25, 20, 3.5, 1), Cc('forest', -9, 28, 3.5, 1), Cc('forest', 9, 28, 3, 1), Cc('forest', 17, 30, 3, 1), Cc('millhill', 31.8, 27.5, 5.5, 1), B('mount', 8, 34, 170, 16, 1),
          Cc('forest', 46, 12, 3.5, 1), Cc('forest', 46, -10, 3.5, 1), Cc('forest', 30, -27, 3, 1), Cc('forest', 13, -29, 3.5, 1), Cc('forest', -36, -30, 3, 1),
          Cc('cliff', -36, -18, 3.5, 1), Cc('rocks', 27, -16, 1.1, 0), Cc('rocks', -20, -22, 1.0, 0), Cc('rocks', 39, -6, 0.9, 0)
        ],
        // частокол двора (глухой: не простреливается и не проходится); в разрыве переднего — ворота
        walls: [[p(-16, -10), p(-3.25, -10)], [p(3.25, -10), p(28.3, -10)], [p(28.3, -10), p(28.3, 10.2)], [p(28.3, 20), p(-16, 20)], [p(-16, 20), p(-16, -10)]],   // справа за мельницей двор замыкает ручей
        props: [{ k: 'lamp', x: q(-3, 0).x, z: q(-3, 0).z, a: A1 }, { k: 'lamp', x: q(15, -3).x, z: q(15, -3).z, a: A1 }, { k: 'drums', x: q(18, 6).x, z: q(18, 6).z }, { k: 'drums', x: q(-14, -12.5).x, z: q(-14, -12.5).z }]
      };
    })(),
    // гл. 1, миссия 3: горный перевал — КПП со шлагбаумом внизу, дорога петляет вверх к Стене между скальных гряд; на уступах — лагеря под маскировочными сетями
    s1m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h });
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const pr = (k, u, v, da) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) });
      return { W: 96, H: 72, look: { ground: ['#6f7446', '#5c6238', '#7f8452'], grass: '#5f6a2e', road: '#7f6c54', granite: 1 }, dirt: 1, noDeco: 1, noRats: 1, rocky: 1,
        routes: [[p(-27, -33), p(-17, -25), p(-9, -17), p(-3, -9), p(1.5, -1), p(0, 7), p(2, 15), p(9, 21.5), p(19, 26.5), p(30, 30)]],
        plazas: [Object.assign(q(3, -2), { r: 7 }), Object.assign(q(12, 23), { r: 6 })],
        lm: Object.assign({ k: 'checkpoint' }, q(-13, -20)),
        // рельеф: скальные гряды (купола) по сторонам дороги, ровные уступы под лагеря
        hills: [Hh(-27, -4, 12, 8), Hh(-25, 18, 12, 10), Hh(-9, 28, 10, 9), Hh(-35, -17, 10, 7), Hh(27, -12, 11, 6), Hh(31, -27, 9, 5), Hh(37, 7, 10, 7), Hh(16, -29, 8, 4), Hh(-38, 6, 9, 8), Hh(40, 24, 9, 6)],
        plates: [Hh(-14, 10, 8, 2.6), Hh(22, 10, 7, 2.4)],
        obs: [
          // КПП внизу: будка, ящики, блоки, ежи
          B('booth', -16, -19.5, 2.4, 2.4, 1), B('crates', -18.5, -16, 2.2, 1.2, 0), B('crates', -5.5, -24, 2.2, 1.2, 0, 0.4),
          B('block', -19.5, -13, 2.4, 0.7, 0, 0.8), B('block', -6, -21.5, 2.4, 0.7, 0, 0.8), B('block', -12.5, -8.5, 2.4, 0.7, 0, 0.6), B('block', -2.5, -14, 2.4, 0.7, 0, 0.9),
          Cc('hedge', -9.5, -12, 0.9, 0), Cc('hedge', -4, -18, 0.9, 0), Cc('hedge', -14.5, -5, 0.9, 0), Cc('hedge', 4.5, -6, 0.9, 0), Cc('hedge', -17, -28, 0.9, 0), Cc('hedge', 6, 9, 0.9, 0),
          // середина подъёма: ржавый фургон, грузовик, пулемётное гнездо из мешков
          B('carwreck', 8.5, -14, 4.6, 2.2, 1, 0.3), B('truck', 9, 4, 7, 2.6, 1, 0.9),
          B('bags', 10.5, -3, 4, 0.9, 0, 0.3), B('bags', 12.5, 0.5, 3.4, 0.9, 0, 1.6), B('bags', -5, 3, 3.6, 0.9, 0, 1.3), B('crates', 10, 6.5, 2.2, 1.2, 0, 0.5),
          // левый уступ: лагерь под сетью, палатки, вышка
          B('camo', -14, 11, 8, 5, 1), B('tent', -19, 6.5, 5.5, 4, 1), B('tent', -10, 5.5, 5.5, 4, 1, 0.2), B('wtower', -21.5, 14.5, 3, 3, 1), B('crates', -8, 12, 2.2, 1.2, 0),
          // верх дороги: вышка, грузовик, мешки
          B('wtower', 7.5, 15.5, 3, 3, 1), B('truck', 16.5, 18.5, 7, 2.6, 1, 0.45), B('bags', 4, 11, 4, 0.9, 0, 0.5), B('truck', 23, 36, 7, 2.6, 1, 0.3),
          // правый уступ: сеть со штабелем ящиков, вышка, тарелка связи
          B('camo', 22, 8.5, 7, 5, 1), B('crates', 20, 7.5, 2.2, 1.2, 0), B('crates', 24.5, 9.5, 2.2, 1.2, 0, 0.3), B('wtower', 27.5, 13.5, 3, 3, 1), Cc('dish', 18, 14.5, 1.3, 1),
          // скалы на грядах
          Cc('cliff', -27, -4, 4, 1), Cc('cliff', -25, 18, 4.5, 1), Cc('cliff', -31, 5, 3.5, 1), Cc('cliff', -9, 28, 4, 1), Cc('cliff', -35, -17, 3.5, 1), Cc('cliff', 27, -12, 4, 1),
          Cc('cliff', 37, 7, 4, 1), Cc('cliff', 30, -25, 3.5, 1), Cc('cliff', 16, -28, 3, 1), Cc('cliff', -4, -30, 3, 1), Cc('cliff', 12.5, -8, 2.5, 1), Cc('cliff', 18, -18, 3, 1), Cc('cliff', 40, 23, 3.5, 1),
          // сосны
          Cc('forest', -20, -8, 3, 1), Cc('forest', -5.5, 18.5, 2.6, 1), Cc('forest', 15.5, 3.5, 2.6, 1), Cc('forest', 31, -3, 3, 1), Cc('forest', -37, -1, 3.5, 1), Cc('forest', -17, 29, 3.5, 1),
          Cc('forest', 5, 30, 2.6, 1), Cc('forest', 24, -31, 3, 1), Cc('forest', 0, -27, 3, 1), Cc('forest', 8, -24, 2.6, 1), Cc('forest', 33, 18, 3, 1), Cc('forest', -28, -26, 3, 1),
          Cc('rocks', -11, -2, 1.0, 0), Cc('rocks', 14, -9, 1.0, 0), Cc('rocks', -1, 22, 0.9, 0)
        ],
        props: [Object.assign(pr('barrier', -11.5, -17, -0.8), { up: 1 }), pr('lamp', -14.5, -15.5, 0), pr('lamp', -8, -19.5, 0), pr('lamp', 11, 3, 0), pr('lamp', 25, 5, 0),
          pr('drums', -17.5, -22.5), pr('drums', 9, -10), pr('drums', -16, 9), pr('sign', -20, -21, 0.8)]
      };
    })(),
    // гл. 1, миссия 4: ретранслятор на вершине — красно-белая вышка с тарелками, бетонный бункер связи, посты из габионов и мешков, сеть со складом, скалистый край
    s1m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h });
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const pr = (k, u, v, da) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) });
      return { W: 96, H: 72, look: { ground: ['#6e6a44', '#5a5636', '#7e7650'], grass: '#5f6a2e', road: '#7a5e46', granite: 1 }, dirt: 1, noDeco: 1, noRats: 1, rocky: 1,
        routes: [[p(-1, -34), p(2, -22), p(4.5, -12), p(3, -3), p(-1.5, 5), p(-7, 13), p(-11, 22), p(-13, 33)]],
        plazas: [Object.assign(q(6, -2), { r: 8 }), Object.assign(q(-5, 12), { r: 6 })],
        lm: Object.assign({ k: 'pylon' }, q(17, 9)),
        hills: [Hh(-27, -12, 11, 5), Hh(-29, 8, 10, 6), Hh(-22, -28, 9, 4), Hh(-30, 24, 9, 5), Hh(33, 22, 9, 5), Hh(34, -6, 8, 4), Hh(28, -28, 9, 4)],
        plates: [Hh(16, 6, 9, 0.6)],
        obs: [
          // вышка связи и бункер справа
          Object.assign(Cc('pylon', 17, 10, 3.4, 1), { big: 1 }), B('relay', 19, -2.5, 8, 6, 1, 0.05),
          B('crates', 12.5, -5.5, 2.2, 1.2, 0), B('crates', 13, -9, 2.2, 1.2, 0, 0.3), Cc('barrels', 15.5, -8.5, 0.9, 0), B('crates', 9.5, 3.5, 2.2, 1.2, 0, 0.2),
          // сеть над складом ящиков в центре
          B('camo', 6, 10.5, 9, 6, 1, 0.1), B('crates', 4, 9.5, 2.2, 1.2, 0), B('crates', 8.5, 11.5, 2.2, 1.2, 0, 0.4), Cc('barrels', 2.5, 13, 0.9, 0),
          // посты: габионы, мешки, навес, прожектор
          B('gpost', -10, -6, 4.2, 3.6, 1, 0.3), B('gpost', -13.5, 6.5, 4, 3.4, 1, -0.2), B('gpost', 21, -14.5, 4.4, 3.6, 1, -0.1), B('gpost', -4, 22, 4, 3.4, 1, 0.5),
          // грузовик у дороги
          B('truck', -10.5, 13.5, 7, 2.6, 1, 1.0),
          // ежи и бетонные блоки вдоль дороги
          B('block', -4.5, -16, 2.4, 0.7, 0, 1.2), B('block', -2, -24, 2.4, 0.7, 0, 1.3), B('block', 9, -16, 2.4, 0.7, 0, 1.1), B('block', -6, -2, 2.4, 0.7, 0, 1.0), B('block', 10.5, -26, 2.4, 0.7, 0, 1.2),
          Cc('hedge', -6, -9.5, 0.9, 0), Cc('hedge', -3, -20, 0.9, 0), Cc('hedge', 8, -21, 0.9, 0), Cc('hedge', 0, -29, 0.9, 0), Cc('hedge', 3, 18, 0.9, 0),
          B('bags', 5, 1.5, 4, 0.9, 0, 0.4), B('bags', -16, -14, 4, 0.9, 0, 0.8),
          // скалистый край слева и камни
          Cc('cliff', -27, -12, 4, 1), Cc('cliff', -29, 8, 4.5, 1), Cc('cliff', -22, -28, 3.5, 1), Cc('cliff', -20, -4, 2.6, 1), Cc('cliff', 33, 22, 3.5, 1), Cc('cliff', 34, -6, 3, 1), Cc('cliff', 28, -28, 3, 1),
          Cc('rocks', -15, 18, 1.0, 0), Cc('rocks', 12, -18, 1.0, 0), Cc('rocks', 24, 20, 1.1, 0),
          // сосны
          Cc('forest', -20, 16, 3, 1), Cc('forest', -18, -20, 3, 1), Cc('forest', -34, -2, 3.5, 1), Cc('forest', 29, 9, 3, 1), Cc('forest', 31, -17, 3, 1), Cc('forest', 6, 28, 3, 1),
          Cc('forest', -24, 30, 3, 1), Cc('forest', 20, 28, 3, 1), Cc('forest', 16, -30, 3, 1), Cc('forest', -10, -30, 2.6, 1)
        ],
        props: [pr('lamp', -1, -4, 0), pr('lamp', 11, 4, 0), pr('lamp', -9, 9, 0), pr('drums', 14, -12), pr('drums', -8, 18), pr('sign', 7, -30, 0.4)]
      };
    })(),
    // гл. 1, миссия 5: колонна снабжения — засада на просёлке: горящие грузовики с бронеплитами, плиты в кювете, поле с изгородью и руины, скалы с позицией отряда
    s1m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const pr = (k, u, v, da) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) });
      const RD = [[17, -35], [11, -25], [5, -14], [-1, -4], [-6, 6], [-12, 16], [-18, 26], [-24, 36]], DA = -Math.atan2(10, -6);   // ось дороги; DA — поворот «вдоль дороги»
      const on = (t, off) => { const k = Math.min(RD.length - 2, Math.floor(t)), f = t - k, a = RD[k], b = RD[k + 1], du = b[0] - a[0], dv = b[1] - a[1], l = Math.hypot(du, dv);
        return [a[0] + du * f + dv / l * off, a[1] + dv * f - du / l * off]; };   // точка на дороге: t — по отрезкам, off — вправо (+) / влево (−)
      const posts = []; for (let t = 0.2; t < 6.9; t += 0.42) for (const sd of [-1, 1]) { const [u, v] = on(t + (sd > 0 ? 0.2 : 0), sd * 3.6); posts.push(pr('post', u, v, DA)); }
      const fence = []; for (let k = 0; k < 9; k++) { const [u, v] = on(1.2 + k * 0.62, 13); fence.push(B('woodfence', u, v, 6.6, 0.3, 0, DA)); }
      for (let k = 0; k < 4; k++) fence.push(B('woodfence', 19 + k * 6.4, 1.5 + k * 0.4, 6.6, 0.3, 0, 0.06));
      return { W: 96, H: 72, look: { ground: ['#77784a', '#646638', '#888a58'], grass: '#6a7334', road: '#6e5a46', granite: 1, wet: 1 }, dirt: 1, noDeco: 1, noRats: 1, rocky: 1,
        routes: [[0, 1, 2, 3, 4, 5, 6, 7].map(t => p(...on(t, -1.7)))],   // отряд идёт левой обочиной, колонна — правой
        plazas: [Object.assign(q(1, -8), { r: 7 }), Object.assign(q(-10, 13), { r: 6 })],
        lm: Object.assign({ k: 'church' }, q(22, 16)),
        hills: [Hh(-20, -24, 10, 3.2), Hh(-27, -8, 9, 3.6), Hh(-30, 12, 10, 4.5), Hh(-26, 30, 9, 4)],
        obs: [
          // колонна: впереди (у нас) — два тягача с бронеплитами, за ними тентованный, дальний — целый; первые три горят
          B('platetruck', ...on(1.15, 1.9), 10, 2.7, 1, DA, { burnt: 1, fire: 1 }), B('platetruck', ...on(2.45, 1.9), 10, 2.7, 1, DA, { burnt: 1, fire: 1 }),
          B('truck', ...on(3.55, 1.9), 7, 2.6, 1, DA, { burnt: 1, fire: 1 }), B('truck', ...on(4.7, 1.9), 7, 2.6, 1, DA),
          // плиты в кювете и на дороге
          B('plates', ...on(0.85, 4.8), 2.6, 1.8, 0, DA + 0.5), B('plates', ...on(1.45, -3.2), 2.6, 1.8, 0, DA - 0.3), B('plates', ...on(2.2, 4.6), 2.6, 1.8, 0, DA + 0.9), B('plates', ...on(2.9, -3.4), 2.4, 1.6, 0, DA + 0.2),
          B('crates', ...on(1.8, -4.4), 2.2, 1.2, 0, DA + 0.4), B('crates', ...on(3.1, 4.4), 2.2, 1.2, 0, DA - 0.5), Cc('barrels', ...on(4.0, -4.3), 0.9, 0),
          // позиция отряда слева: скалы, маскировочная сеть с ящиками, мешки
          B('camo', -17, -21, 6.5, 4.5, 1, 0.3), B('crates', -21, -19, 2.2, 1.2, 0, 0.2), B('bags', -12, -18, 4, 0.9, 0, 0.6),
          Cc('cliff', -20, -27, 3.5, 1), Cc('cliff', -25, -14, 3, 1), Cc('cliff', -10, -27, 2.4, 1), Cc('rocks', -7, -21, 1.1, 0), Cc('rocks', -14, -12, 1.0, 0),
          // руины деревни справа, за изгородью
          B('ruin', 24, 18, 8, 6.5, 1, 0.1), B('ruin', 15, 24, 6, 5, 1, -0.1), B('ruin', 30, 8, 6, 5, 1, 0.2), B('ruin', 33, 26, 5, 5, 1, 0),
          // деревья и кусты
          Cc('forest', -31, -24, 3.5, 1), Cc('forest', -33, 0, 3.5, 1), Cc('forest', -24, 19, 3, 1), Cc('forest', 6, 30, 3, 1), Cc('forest', 36, -6, 3.5, 1), Cc('forest', 24, -26, 3, 1),
          Cc('forest', 40, 16, 3, 1), Cc('forest', -2, -32, 2.6, 1), Cc('forest', 12, 34, 3, 1)
        ].concat(fence),
        props: posts.concat([pr('drums', ...on(1.6, 4.6)), pr('drums', ...on(3.9, -4.6)), pr('sign', ...on(0.3, -4.4), DA)])
      };
    })(),
    // гл. 1, миссия 6: мост через бурную реку в скалистом каньоне — бункер у нашего конца, башня с флагом у вражеского
    s1m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const pr = (k, u, v, da) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) });
      const wr = [[-3, 24], [4, 19], [-6, 13], [6, 30], [-5, -14], [3, -20], [-2, -27], [7, -10], [-7, 30], [2, 9]].map(([u, v]) => pr('wrock', u, v));
      return { W: 96, H: 72, look: { ground: ['#6f7044', '#5e6236', '#7e7a50'], grass: '#62702e', road: '#6e5a46', granite: 1 }, dirt: 1, noDeco: 1, noRats: 1, rocky: 1, bridge: 'arch', plateau: 3,
        river: { pts: [p(1, 46), p(-1, 30), p(1.5, 14), p(0, 0), p(-1.5, -14), p(1, -30), p(-1, -46)], w: 22, rapid: 1 },
        routes: [[p(-47, 2.5), p(-38, 1.5), p(-28, 0.5), p(-16, 0.5), p(16, 0.5), p(26, 0.5), p(33, 10), p(38, 22), p(44, 32)],   // путь отряда: с левого края через мост
                 [p(-44, -32), p(-38, -18), p(-34, -6), p(-28, 0.5)], [p(26, 0.5), p(32, -10), p(36, -22), p(42, -34)]],
        plazas: [Object.assign(q(24, 1), { r: 5 }), Object.assign(q(37, 19), { r: 6 })],   // волны врагов: у вражеского конца моста и дальше по дороге
        lm: Object.assign({ k: 'canyon' }, q(-40, 30)),   // не «блокпост»: без сетки-рабицы по краям
        hills: [Hh(-22, 22, 11, 3.6), Hh(-21, -20, 11, 3.4), Hh(21, 22, 11, 3.8), Hh(22, -20, 11, 3.4), Hh(-40, 10, 7, 2.6), Hh(40, -6, 7, 2.6)]
          .concat([-44, -33, -22, 22, 33, 44].flatMap(v => [Hh(-15.5, v, 7.5, 4.2 + (v % 3 ? 0.6 : 0)), Hh(15.5, v + 4, 7.5, 4.4 + (v % 2 ? 0.5 : 0))])),   // высокие скалистые берега каньона
        obs: [
          // наш берег: бункер с тарелкой, антенна, мешки и ящики у въезда на мост
          B('relay', -17, 6.5, 7, 6, 1, 0), Cc('mast', -15, 9.5, 0.8, 1), Cc('dish', -19.5, 9, 1.2, 1),
          B('bags', -16, -3.5, 4, 0.9, 0, 0), B('bags', -21, -3.2, 3, 0.9, 0, 0.2), B('crates', -21, 4.5, 2.2, 1.2, 0, 0),
          // маскировочная сеть с грузовиком и стенка из мешков (верх слева)
          B('camo', -30, 21, 8, 6, 1, 0.1), B('truck', -29, 20.5, 6.4, 2.5, 1, 0.15), B('bags', -36, 13, 5, 0.9, 0, 1.1), B('bags', -24, 14, 4, 0.9, 0, -0.3), B('crates', -33, 25, 2.2, 1.2, 0, 0),
          Cc('hedge', -36, -4, 0.9, 0), Cc('hedge', -37, -16, 0.9, 0), Cc('hedge', -30, -26, 0.9, 0), Cc('hedge', -34, -30, 0.9, 0),
          // вражеский берег: башня-пост, мешки, ящики, бочки
          B('wtower', 17, 6, 3.2, 3.2, 1), B('bags', 17, -3.5, 4, 0.9, 0, 0), B('bags', 21, 3, 3, 0.9, 0, 1.5), B('crates', 21, 7, 2.2, 1.2, 0, 0), B('crates', 20, -5, 2.2, 1.2, 0, 0.3),
          Cc('hedge', 34, 2, 0.9, 0), Cc('hedge', 30, -14, 0.9, 0),
          // руины внизу справа
          B('ruin', 34, -22, 7, 6, 1, 0.1), B('ruinwall', 26, -30, 8, 0.6, 1, 0.3), B('ruinwall', 40, -30, 6, 0.6, 1, -0.2),
          // скалы у воды и леса
          Cc('cliff', -15, 26, 3, 1), Cc('cliff', -14, -24, 3, 1), Cc('cliff', 14, 25, 3, 1), Cc('cliff', 14, -26, 3, 1), Cc('cliff', -18, 38, 3, 1), Cc('cliff', 16, -38, 3, 1),
          Cc('rocks', -13, 16, 1.1, 0), Cc('rocks', 13, -14, 1.1, 0), Cc('rocks', 14, 14, 1.0, 0), Cc('rocks', -13, -12, 1.0, 0),
          Cc('forest', -42, 24, 3.5, 1), Cc('forest', -26, 34, 3, 1), Cc('forest', -44, -6, 3, 1), Cc('forest', -24, -32, 3, 1), Cc('forest', 26, 34, 3, 1), Cc('forest', 44, 12, 3, 1),
          Cc('forest', 22, -36, 3, 1), Cc('forest', 44, -18, 3, 1), Cc('forest', -20, 46, 3, 1), Cc('forest', 20, 46, 3, 1)
        ],
        props: wr.concat([pr('lamp', -24, 4, 0), pr('lamp', -24, -3.5, 0), pr('lamp', 24, 4, Math.PI), pr('lamp', 24, -3.5, Math.PI), pr('drums', 23, -4), pr('flag', 19, 9), pr('sign', -36, -9, 0.3)])
      };
    })(),
    // гл. 2, миссия 1: ферма — перекрёсток у дома и амбара; враги во дворе амбара
    s2m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const SW = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B('stonewall', (u0 + u1) / 2, (v0 + v1) / 2, r2(L), 0.7, 0, r2(-Math.atan2(v1 - v0, u1 - u0))); };   // каменная изгородь от точки до точки
      const WF = (u0, v0, u1, v1) => { const out = [], L = Math.hypot(u1 - u0, v1 - v0), nS = Math.max(1, Math.round(L / 6.5)); for (let k = 0; k < nS; k++) { const t = (k + 0.5) / nS; out.push(B('woodfence', u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, r2(L / nS), 0.3, 0, r2(-Math.atan2(v1 - v0, u1 - u0)))); } return out; };
      return { W: 96, H: 72, look: { ground: ['#7a7a44', '#6a6c3a', '#8c8a52'], grass: '#6e7a32', road: '#7e6448', decid: 1 }, dirt: 1, noDeco: 1, noFence: 1,   // крысиные норы — как на прежней карте (сложность)
        routes: [[p(-47, -9), p(-32, -7), p(-16, -4), p(0, -2), p(14, 0), p(26, 2), p(36, 3), p(47, 4)],   // путь отряда: слева через перекрёсток во двор амбара
                 [p(0, -2), p(-3, 8), p(-7, 18), p(-10, 26), p(-12, 36)], [p(0, -2), p(3, -14), p(6, -24), p(8, -36)]],
        plazas: [Object.assign(q(20, 6), { r: 6 }), Object.assign(q(34, 7), { r: 5 })],   // волны врагов — у амбара
        lm: Object.assign({ k: 'farm' }, q(-40, 30)),
        obs: [
          // дом, амбар с навесом, сарай
          B('farmhouse', -21, 24, 12, 7, 1, 0), B('barn', 31, 21, 17, 11, 1, 0), B('storeshed', 16, 15, 8, 6, 1, 0), B('farmshed', 39, -6, 7, 5, 1, 0),
          // грузовик с мешками, телега с сеном, мешки и ящики
          B('truck', 13, 8, 7, 2.6, 1, 0.35), B('cart', 28, -5, 3.4, 1.6, 0, 0, { hay: 1 }), B('crates', -12, 18, 2.2, 1.2, 0, 0.1), B('crates', 22, 12, 2.2, 1.2, 0, 0),
          // каменные изгороди сада и вдоль дороги к дому
          SW(-47, 3, -30, 4), SW(-30, 4, -14, 5), SW(-14, 5, -9, 14), SW(-9, 14, -12, 22), SW(-20, -12, -6, -10),
          // жердевой забор пшеничного поля
          ...WF(12, -10, 46, -10), ...WF(12, -10, 12, -36),
          // сад, деревья, кусты, камни
          Cc('orchard', -38, 22, 6, 1), Cc('orchard', -24, 34, 5, 1), Cc('orchard', -42, 8, 4, 1), Cc('orchard', 6, 30, 4, 1),
          Cc('orchard', -24, -20, 4, 1), Cc('orchard', -8, -22, 4, 1), Cc('orchard', -38, -26, 4, 1), Cc('orchard', 16, 34, 4, 1), Cc('orchard', 46, 30, 4, 1),
          Cc('rocks', -16, -26, 1.2, 0), Cc('rocks', -30, -16, 1.1, 0), Cc('rocks', -2, -30, 1.0, 0), Cc('rocks', -44, -14, 1.2, 0)
        ],
        props: [pr('wheat', 29, -23, 0, { w: 32, d: 24 }),
          pr('hive', -31, 14, 0.2), pr('hive', -27, 15, 0), pr('hive', -33, 10, 0.1), pr('hive', -28, 10.5, -0.1), pr('hive', -24, 11.5, 0.2),
          pr('hay', 44, -6, 0.3), pr('hay', 42, -2, 1.2), pr('sacks', -14, 21), pr('sacks', 19, 14), pr('sacks', 23, 16), pr('sacks', 12, 12)]
      };
    })(),
    // гл. 2, миссия 2: элеватор — двор перед силосами; дорога изгибом уходит к Стене
    s2m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 40, CZ = -2, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const WF = (u0, v0, u1, v1) => { const out = [], L = Math.hypot(u1 - u0, v1 - v0), nS = Math.max(1, Math.round(L / 6.5)); for (let k = 0; k < nS; k++) { const t = (k + 0.5) / nS; out.push(B('woodfence', u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, r2(L / nS), 0.3, 0, r2(-Math.atan2(v1 - v0, u1 - u0)))); } return out; };
      const SW = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B('stonewall', (u0 + u1) / 2, (v0 + v1) / 2, r2(L), 0.7, 0, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      return { W: 96, H: 72, look: { ground: ['#7c7842', '#6c6a38', '#8e8850'], grass: '#727a32', road: '#7e6448', decid: 1 }, dirt: 1, noDeco: 1, noFence: 1,
        routes: [[p(-32, -36), p(-27, -24), p(-19, -13), p(-6, -7), p(8, -5), p(20, -1), p(29, 7), p(35, 19), p(39, 32), p(41, 38)]],
        plazas: [Object.assign(q(-3, -1), { r: 6 }), Object.assign(q(22, 7), { r: 5 })],   // волны врагов: двор элеватора и у амбара
        lm: Object.assign({ k: 'farm' }, q(-40, 34)),
        obs: [
          // элеватор: силосы, надстройка над ними, склад с террасой, навес с мешками, амбар, домики
          B('silos', 2, 9, 13, 3.6, 1), B('whouse', 2, 14.5, 7, 5.5, 1, 0, { tall: 1 }), B('whouse', -16, 13, 12, 9, 1, 0, { flat: 1 }), B('storeshed', -12, 4, 10, 6, 1, 0),
          B('barn', 17, 12, 9, 8, 1, 0), B('farmshed', 26, 11, 6, 5, 1, 0), B('farmshed', -32, 0, 6, 5, 1, 0.1), B('farmshed', -30, 8, 5, 4, 1, 0),
          B('farmhouse', -36, 32, 9, 6, 1, 0.1),
          // повозки, ящики
          B('cart', -6, 1.5, 3.6, 1.7, 0, 0.1, { hay: 1 }), B('cart', 6, 1, 3.6, 1.7, 0, 0.1, { cover: 1 }), B('cart', 27, 0.5, 3.6, 1.7, 0, 0.8, { cover: 1 }),
          B('crates', 7, 6, 2.4, 1.3, 0, 0), B('crates', 12, 5.5, 2.2, 1.2, 0, 0.2), B('crates', -24, 4, 2.2, 1.2, 0, 0), B('crates', -28, -6, 2.2, 1.2, 0, 0.4),
          // заборы вдоль дороги и полей, камень у дороги
          ...WF(-14, -15, 8, -11), ...WF(8, -11, 22, -7), ...WF(22, -7, 32, 3), ...WF(32, 3, 38, 16), ...WF(-6, 2.5, 14, -1.5).slice(0, 0), ...WF(36, 0, 46, -4),
          ...WF(-2, -15, -2, -36), SW(-36, -14, -26, -8), SW(-40, -26, -36, -14),
          // сад и деревья
          Cc('orchard', -24, 28, 5, 1), Cc('orchard', -8, 30, 4, 1), Cc('orchard', 8, 26, 4, 1), Cc('orchard', 22, 26, 4, 1), Cc('orchard', 42, 26, 4, 1), Cc('orchard', -44, 16, 4, 1),
          Cc('orchard', -40, -4, 3.5, 1), Cc('orchard', -16, -22, 3, 1), Cc('orchard', 2, -20, 3, 1), Cc('orchard', 20, -12, 3, 1), Cc('orchard', 44, -14, 3, 1), Cc('orchard', -44, -30, 3.5, 1),
          Cc('rocks', -36, -20, 1.1, 0), Cc('rocks', -22, -32, 1.0, 0)
        ],
        props: [pr('wheat', 22, -24, -0.1, { w: 34, d: 20 }), pr('wheat', -14, -29, 0, { w: 20, d: 12 }),
          pr('stook', 30, -18), pr('stook', 35, -22), pr('stook', 14, -28),
          pr('sacks', -12, 3), pr('sacks', -9, 6), pr('sacks', 14, 9), pr('sacks', 19, 8), pr('sacks', -3, 4)]
      };
    })(),
    // гл. 2, миссия 3: заправка у шоссе — отряд идёт по шоссе издалека, сворачивает на площадку АЗС; враги на площадке и за зданием
    s2m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const blocks = (u0, v0, u1, v1, gap) => { const out = [], L = Math.hypot(u1 - u0, v1 - v0), nB = Math.max(1, Math.floor(L / (2.6 + (gap || 0.4)))), da = -Math.atan2(v1 - v0, u1 - u0);
        for (let k = 0; k < nB; k++) { const t = (k + 0.5) / nB; out.push(B('block', u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, 2.4, 0.7, 0, r2(da + (k % 3 - 1) * 0.06))); } return out; };
      return { W: 130, H: 84, look: { ground: ['#6e6c42', '#5e5e36', '#7c7848'], grass: '#687232', road: '#7a6448', decid: 0.7 }, dirt: 1, noDeco: 1, noFence: 1,
        hwy: { w: 8.5, pts: [p(-110, -36), p(-60, -34), p(-30, -34), p(0, -31), p(18, -23), p(30, -10), p(38, 6), p(42, 24), p(44, 42), p(46, 80)] },
        routes: [[p(-62, -34), p(-46, -34), p(-30, -34), p(-14, -33), p(0, -30), p(12, -24), p(11, -15), p(7, -6), p(2, 3), p(-1, 9)]],   // по шоссе → съезд → площадка (дальше дороги нет)
        drives: [{ w: 7, pts: [p(16, -26), p(12, -19), p(10, -13), p(8, -8)] }], noRouteExt: 1,
        plazas: [Object.assign(q(-4, 4), { r: 15 }), Object.assign(q(-3, 9), { r: 5 }), Object.assign(q(5, -2), { r: 6 })],   // [0] — площадка АЗС (без травы); волны: солдаты за зданием, мутопсы (последние враги) — на площадке, как на картинке
        lm: Object.assign({ k: 'tankfarm' }, q(-50, 30)),
        obs: [
          // здание, пристройка, цистерна в загородке, колонки
          B('gstation', -12, 13, 15, 7.5, 1, 0), B('rustshed', -24, 6, 6.5, 5, 1, 0.05), B('tankpen', -22, 24, 10, 6.5, 1, 0), B('pumps', -1, 6.5, 5, 1.4, 0, 0),
          // техника, позиция, щит
          B('truck', 13, 20, 7, 2.6, 1, 0.05), B('carwreck', -6, -11, 4.6, 2.2, 1, 0.5), B('bags', 17, 0, 4, 0.9, 0, 1.3), B('bags', 15, -3.5, 3, 0.9, 0, 0.3),
          B('crates', 18, 3, 2.2, 1.2, 0, 0.2), B('crates', -14, -5, 2.4, 1.3, 0, 0), B('crates', -6, 9.5, 2.2, 1.2, 0, 0),
          Cc('barrels', -10, -4, 0.9, 0), Cc('barrels', -28, 0, 0.9, 0), Cc('barrels', 21, -10, 0.8, 0), Cc('barrels', 4, 21, 0.8, 0),
          // бетонные блоки по краям площадки
          ...blocks(-22, -6, -12, -7), ...blocks(-4, -14, 4, -15, 0.2), ...blocks(4, 18, 18, 18.5), ...blocks(18, 16, 22, 8), ...blocks(14, -16, 18, -18),
          // скалы, деревья
          Cc('cliff', -30, -16, 3.2, 1), Cc('cliff', -18, -22, 2.6, 1), Cc('cliff', -40, -6, 3, 1), Cc('rocks', -8, -20, 1.2, 0), Cc('rocks', 26, -28, 1.1, 0),
          Cc('orchard', -36, 14, 4, 1), Cc('orchard', -34, 30, 4, 1), Cc('orchard', -14, 36, 4, 1), Cc('orchard', 22, 32, 4, 1), Cc('orchard', 30, 18, 3.5, 1), Cc('orchard', 52, 10, 4, 1),
          Cc('orchard', -24, -26, 3.5, 1), Cc('orchard', 8, -40, 3.5, 1), Cc('orchard', 30, -34, 3.5, 1), Cc('orchard', -50, -20, 4, 1), Cc('orchard', -56, 4, 4, 1), Cc('orchard', -46, 26, 4, 1),
          Cc('orchard', 56, 30, 4, 1), Cc('orchard', 50, -16, 3.5, 1), Cc('orchard', -70, -14, 4, 1)
        ],
        props: [pr('lot', -4, 4, 0, { w: 36, d: 28 }), pr('canopy', -1, 7, 0, { w: 11, d: 7.5 }), pr('billboard', 20, 9, -0.2), pr('drums', 1, -12), pr('drums', 24, -14), pr('sign', 26, -18, 0.6)]
      };
    })(),
    // гл. 2, миссия 4: площадь в деревне — колодец в кольце баррикад; отряд входит по дороге с холмов
    s2m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const SW = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B('stonewall', (u0 + u1) / 2, (v0 + v1) / 2, r2(L), 0.7, 0, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      const ring = [45, 75, 115, 145, 235, 265, 300, 330].map((deg, i) => { const t = deg * Math.PI / 180, rr = 8.5; return B('barric', r2(rr * Math.cos(t)), r2(rr * Math.sin(t)), 4.6, 1.2, 0, r2(-(t + Math.PI / 2)), { k: i % 4 }); });   // баррикады кольцом (проходы к улочкам)
      const R0 = [p(62, 44), p(52, 37), p(44, 28), p(34, 20), p(24, 12), p(14, 6), p(7, 4)];
      return { W: 130, H: 84, look: { ground: ['#6e7040', '#5e6236', '#7c7a48'], grass: '#68722e', road: '#7e6448', decid: 1 }, dirt: 1, noDeco: 1, noFence: 1, cover: ['bags', 'crates'], softRoads: 2.8,
        routes: [R0, [p(7, 4), p(3, -3), p(0, -13), p(-2, -28), p(-4, -44)], [p(7, 4), p(-1, 2), p(-13, -3), p(-30, -10), p(-58, -15)]],
        plazas: [Object.assign(q(0, 0), { r: 13 }), Object.assign(q(-11, 7), { r: 4 }), Object.assign(q(0.5, 0.5), { r: 5 })],   // [0] площадь; волны: у кузницы и в кольце баррикад
        lm: Object.assign({ k: 'village' }, q(-50, 30)),
        obs: [Cc('well', 0, 0, 1.7, 1)].concat(ring, [
          // кузница и дома
          B('forge', -16, 11, 9, 7, 1, 0.1, { hearth: 1 }), B('farmhouse', 15, 18, 12, 7, 1, -0.15, { stone: 1 }), B('farmhouse', -31, 6, 9, 7, 1, -1.3, { stone: 1 }),
          B('farmhouse', -21, -16, 8, 7, 1, 0.5, { stone: 1 }), B('farmhouse', -11, -26, 9, 7, 1, 0.1, { stone: 1 }), B('farmhouse', 13, -27, 9, 7, 1, -0.1, { stone: 1 }),
          B('farmhouse', 32, 3, 10, 7, 1, 1.45, { stone: 1 }), B('farmhouse', 30, -21, 10, 8, 1, 0.05, { stone: 1 }), B('farmhouse', -36, 24, 9, 7, 1, 0.2, { stone: 1 }), B('farmhouse', 22, 34, 9, 7, 1, 0.1, { stone: 1 }),
          B('farmshed', -27, 18, 6, 5, 1, 0.3), B('farmshed', 41, 14, 6, 5, 1, 0.6),
          // телеги, бочки, ящики
          B('cart', -8, 19, 3.6, 1.7, 0, 0.2, { hay: 1 }), B('cart', 14, -12, 3.6, 1.7, 0, -0.3), B('crates', -10, -16, 2.2, 1.2, 0, 0.3), B('crates', 8, 16, 2.2, 1.2, 0, 0), Cc('barrels', -6, -18, 0.9, 0), Cc('barrels', 6, 19, 0.8, 0), Cc('barrels', -22, 4, 0.8, 0),
          // огород в каменной ограде
          SW(16, -2, 28, -2), SW(28, -2, 28, -12), SW(16, -12, 28, -12), SW(16, -2, 16, -8),
          // каменные ограды дворов
          SW(20, 12, 28, 11), SW(-26, -8, -16, -9), SW(-6, 13, 4, 12),
          // деревья
          Cc('orchard', -24, 0, 3, 1), Cc('orchard', 8, 24, 3, 1), Cc('orchard', 38, -10, 3.5, 1), Cc('orchard', -44, -4, 4, 1), Cc('orchard', -42, 36, 4, 1), Cc('orchard', 2, 38, 4, 1),
          Cc('orchard', 36, 40, 4, 1), Cc('orchard', 52, 16, 4, 1), Cc('orchard', 46, -28, 4, 1), Cc('orchard', 22, -38, 4, 1), Cc('orchard', -24, -36, 4, 1), Cc('orchard', -52, -30, 4, 1), Cc('orchard', 60, 30, 3.5, 1)
        ]),
        props: [pr('square', 0, 0, 0, { r: 13, streets: 46 }), pr('garden', 22, -7, 0, { w: 11, d: 9 }), pr('laundry', -26, -6, 0.3), pr('laundry', 4, 14, -0.1), pr('hay', -12, 20, 0.4), pr('sacks', 16, -14), pr('sacks', 3, -7)]
      };
    })(),
    // гл. 3, миссия 1: окопы на холме (по картинке) — рассвет, вершина с окопами и блиндажами по краю, грунтовка снизу слева с грузовиком,
    // навес под сетью с ящиками, палатка, мачта связи, дощатые настилы, деревянные «ежи», камни, лиственные деревья
    /* Битвы 2.0, «Три высоты» (по картинке tools/art/maps/pv_cap.png): дорога из лагеря синих (слева снизу) в лагерь красных (справа сверху),
       три высоты с кольцом мешков, окопы, бетонные блоки, разбитая техника. Карта точечно-симметрична относительно средней высоты: стороны равны */
    pv_cap: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 66, CZ = 0, A1 = r2(Math.atan2(Rz, Rx)), C = [0, -9];
      const p = (u, v) => [r2(CX + (u + C[0]) * Rx - (v + C[1]) * Fx), r2(CZ + (u + C[0]) * Rz - (v + C[1]) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const obs = [], props = [];
      /* каждый объект — парой: (u, v) и (−u, −v) с поворотом на π */
      const B2 = (t, u, v, w, d, h, da, ex) => { for (const s of [1, -1]) obs.push(Object.assign({ t }, q(s * u, s * v), { w, d, a: r2(A1 - (da || 0) + (s < 0 ? Math.PI : 0)), h }, ex || {})); };
      const C2 = (t, u, v, r, h) => { for (const s of [1, -1]) obs.push(Object.assign({ t }, q(s * u, s * v), { r, h })); };
      const P2 = (k, u, v, da, ex) => { for (const s of [1, -1]) props.push(Object.assign({ k }, q(s * u, s * v), da == null ? {} : { a: r2(A1 - da + (s < 0 ? Math.PI : 0)) }, ex || {})); };
      const H = [[-28, 22], [0, 0], [28, -22]];
      /* кольцо мешков вокруг каждой высоты (r 7.2), проходы — вдоль дороги */
      const ring = (cu, cv, k) => { for (let i = 0; i < 8; i++) { if (i === 1 || i === 5) continue; const t = i / 8 * Math.PI * 2 + 0.25, u = cu + Math.cos(t) * 7.4, v = cv + Math.sin(t) * 7.4;
        obs.push(Object.assign({ t: 'bags' }, q(u, v), { w: 3.6, d: 0.9, a: r2(A1 + Math.atan2(Math.cos(t), -Math.sin(t))), h: 0 })); } props.push(Object.assign({ k: 'bflag' }, q(cu, cv + 2.2))); void k; };
      H.forEach(([u, v], k) => ring(u, v, k));
      B2('block', -20, 6, 2.4, 0.7, 0, 0.7); B2('block', -8, 16, 2.4, 0.7, 0, 0.7); B2('block', -14, -3, 2.4, 0.7, 0, 0.7); B2('block', -36, 18, 2.4, 0.7, 0, 0.7);
      B2('apcwreck', -20, -20, 7, 3, 1, 0.4); B2('carwreck', 12, 22, 4.6, 2.2, 1, 0.9); B2('crates', -40, 32, 2.2, 1.2, 0, 0.3); B2('tarpstack', -24, 32, 5, 3, 1, 0.2);
      B2('tent', -52, 36, 8, 5, 1, 0.1); B2('tent', -40, 44, 7, 5, 1, 0.1); B2('truck', -55, 25, 7, 2.6, 1, 0.6);
      C2('barrels', -45, 40, 0.8, 0); C2('barrels', -58, 30, 0.8, 0);
      C2('rocks', -36, -14, 2.6, 1), C2('rocks', -6, -30, 2.4, 1), C2('rocks', 20, 34, 2.6, 1), C2('rocks', -44, 6, 2.2, 1), C2('rocks', 4, 18, 1.6, 1);
      C2('orchard', -30, -24, 3.5, 1); C2('orchard', -48, -6, 3.5, 1); C2('orchard', -14, -36, 3.5, 1); C2('orchard', 2, 32, 3, 1); C2('orchard', 30, 30, 3.5, 1); C2('forest', -58, 8, 4, 1); C2('forest', -12, 42, 3.5, 1);
      P2('teeth', -12, 8, 0.7); P2('crater', -6, 10, 0, { r: 1.8 }); P2('crater', -22, -10, 0, { r: 2.2 }); P2('crater', 16, 12, 0, { r: 1.6 }); P2('drums', -48, 30); P2('sacks', -36, 38);
      const T = [[-46, 34], [-38, 28], [-28, 22], [-18, 14], [-9, 7], [0, 0], [9, -7], [18, -14], [28, -22], [38, -28], [46, -34]];
      return { W: 140, H: 88, look: { ground: ['#7a7040', '#6a6236', '#8a7e4a'], grass: '#8a7a34', road: '#7a6048', decid: 1, flatPl: 1 }, softRoads: 2.2, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: H.map(([u, v], i) => Object.assign(q(u, v), { r: i === 1 ? 16 : 13, h: i === 1 ? 4 : 3.2 })).concat([Object.assign(q(-50, -30), { r: 16, h: 6 }), Object.assign(q(50, 30), { r: 16, h: 6 })]),
        plates: H.map(([u, v]) => Object.assign(q(u, v), { r: 7.5, h: 0.4 })),
        routes: [T.map(([u, v]) => p(u, v))],
        trenches: [[p(-20, -6), p(-16, -9), p(-12, -8), p(-8, -11), p(-4, -14)], [p(20, 6), p(16, 9), p(12, 8), p(8, 11), p(4, 14)],
          [p(-6, 26), p(-2, 22), p(4, 24), p(8, 19)], [p(6, -26), p(2, -22), p(-4, -24), p(-8, -19)]],
        plazas: H.map(([u, v]) => Object.assign(q(u, v), { r: 6 })),
        lm: Object.assign({ k: 'hill' }, q(-20, -35)),
        capPts: H.map(([u, v]) => q(u, v)), capSpawn: { A: q(-46, 34), E: q(46, -34) },
        obs, props };
    })(),
    /* Битвы 2.0, «Смена» (по картинке tools/art/maps/pv_duo.png): разрушенная площадь на закате — диагональная улица с трамвайными путями,
       в центре разбитый фонтан, сгоревший автобус, кирпичные стены, бетонные блоки, остовы машин; по краям руины домов.
       У каждого конца улицы — баррикада из мешков, за ней выходит боец. Карта точечно-симметрична относительно фонтана: стороны равны */
    pv_duo: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 60, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      /* s — вдоль улицы (−50 … 50, от синих к красным), o — поперёк (+ — левая сторона по ходу синих) */
      const DX = 0.8, DZ = -0.6, S = (s, o) => [r2(s * DX - o * DZ), r2(s * DZ + o * DX)], ST = r2(-Math.atan2(DZ, DX));
      const obs = [], props = [];
      const B2 = (t, s, o, w, d, h, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { w, d, a: r2(A1 - ST - (da || 0) + (k < 0 ? Math.PI : 0)), h }, ex || {})); };
      const C2 = (t, s, o, r, h) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { r, h })); };
      const P2 = (k0, s, o, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) props.push(Object.assign({ k: k0 }, q(k * u, k * v), da == null ? {} : { a: r2(A1 - ST - da + (k < 0 ? Math.PI : 0)) }, ex || {})); };
      const at = (s, o) => { const [u, v] = S(s, o); return q(u, v); }, V = Math.PI / 2;
      /* центр: фонтан и кольцо мостовой */
      obs.push(Object.assign({ t: 'fountain' }, at(0, 0), { r: 4.2, h: 1 })); props.push(Object.assign({ k: 'pring' }, at(0, 0), { r: 9 }));
      /* автобус поперёк улицы у площади, остовы машин, кирпичные стены, бетонные блоки (полосатые — у баррикад), ящики */
      B2('buswreck', 10, -4, 11, 2.7, 1, 0.12, { burnt: 1 });
      B2('carwreck', -16, 9, 4.4, 1.9, 1, 0.5); B2('carwreck', -30, -7, 4.4, 1.9, 1, -0.3); B2('oldcar', 14, 11, 4.6, 1.9, 1, 0.2);
      B2('ruinwall', -12, -8, 6, 0.6, 1, V - 0.2); B2('ruinwall', -24, 9, 5, 0.6, 1, 0.1); B2('ruinwall', 6, 12, 5, 0.6, 1, 0);
      B2('block', -22, 2, 2.4, 0.7, 0, V); B2('block', -26, -3, 2.4, 0.7, 0, V - 0.3); B2('block', -34, 4, 2.4, 0.7, 0, V + 0.2); B2('block', -8, 4, 2.4, 0.7, 0, 0.3);
      B2('crates', -20, -10, 2.2, 1.2, 0, 0.2); B2('crates', -36, 9, 2.2, 1.2, 0, -0.3); B2('crates', 4, -9, 2.2, 1.2, 0, 0.4);
      /* баррикады из мешков у концов улицы — дугой; за ними места выхода */
      B2('bags', -40, -5, 3.6, 0.9, 0, V - 0.35); B2('bags', -40.5, 0, 3.6, 0.9, 0, V); B2('bags', -40, 5, 3.6, 0.9, 0, V + 0.35);
      /* руины домов по краям, скверы с деревьями */
      B2('ruin', -38, 22, 14, 9, 1, 0.05); B2('ruin', -16, 23, 12, 8, 1, -0.05); B2('ruin', 8, 23, 12, 8, 1, 0.08); B2('ruin', 32, 22, 13, 9, 1, -0.04);
      B2('ruinwall', -27, 17, 6, 0.6, 1, 0); B2('ruinwall', 20, 17, 5, 0.6, 1, 0.1);
      C2('orchard', -28, 14, 3, 1); C2('orchard', 0, 17, 3, 1); C2('orchard', 26, 15, 3, 1); C2('orchard', -48, 14, 3.5, 1);
      /* мостовая, трамвайные пути, фонари, обломки, ежи, лужи, клумбы, скамейки */
      for (let s = -48; s <= 48; s += 16) for (const o of [-6, 6]) props.push(Object.assign({ k: 'pavers' }, at(s, o), { a: r2(A1 - ST), w: 16.05, d: 12.05 }));
      P2('rails', -26, 1.6, 0, { w: 48 }); P2('rails', -26, -1.6, 0, { w: 48 });
      for (const s of [-44, -32, -20, -8]) { P2('lamp', s, 12, 0); P2('lamp', s + 6, -12, 0); }
      P2('rubble', -14, 14); P2('rubble', -30, 16); P2('rubble', 4, -14); P2('rubble', -42, 12);
      P2('czech', -44, -10, 0.3); P2('czech', -36, -13, 0.8); P2('puddle', -10, -6, 0, { r: 1.4 }); P2('puddle', -34, 1, 0, { r: 1.2 });
      P2('flowerbed', -6, 9, 0, { w: 7, d: 3 }); P2('bench', -9, 11, 0); P2('crater', -18, 3, 0, { r: 1.6 });
      const T = [-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50].map(s => { const [u, v] = S(s, 0); return p(u, v); });
      return { W: 120, H: 80, look: { flatPl: 1, ground: ['#6e6258', '#625850', '#7a6c60'], grass: '#6a6a34', road: '#4a4440', sky: '#e09060', fog: '#c88a64', light: '#ffc488', decid: 1, weather: 'dust' }, softRoads: 0.8, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [], routes: [T],
        plazas: [Object.assign(at(0, 0), { r: 9 }), Object.assign(at(-45, 0), { r: 3 }), Object.assign(at(45, 0), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, at(0, -60)),
        pvSpawn: { A: at(-45, 0), E: at(45, 0) },
        obs, props };
    })(),
    /* 2026-12-18 БС 4.0, дуэль/стычка «Заброшенный полигон» (по картинке tools/art/maps/pv_poly.png): осеннее поле, грунтовка по диагонали,
       лагеря синих и красных далеко друг от друга (110 м) — отряды идут навстречу. Пожелание игроков: бойцы на виду — в поле только низкие
       укрытия (мешки, блоки, ящики, воронки, подбитая БМП), высокое (ангар, вышка, лес, скалы) — только по краям. Точечная симметрия: стороны равны */
    /* 2026-12-18 БС 4.0, «Рейд на цитадель» (по картинке tools/art/maps/pv_cit.png): осенний вечер, высадка внизу слева (грузовик, палатка, ящики),
       длинная грунтовка через поле вдоль реки к цитадели: блокпост с будкой и шлагбаумом, подбитый БТР, окопы, мешки. В поле только низкие укрытия;
       стена с двумя башнями и воротами, за ней двор с плацем и комендантом; главный корпус и ангары — за двором и по краю. Отряды идут ~110 м */
    /* 2026-12-18 БС 4.0, дуэль/стычка «Деревня у моста» (по картинке tools/art/maps/pv_vil.png): лето, день. Поперёк поля — речка с камнями,
       через неё по центру — каменный мост, по бокам ещё два брода-мостка. Лагеря синих и красных — в противоположных углах (~110 м).
       В поле — каменные оградки, стога, телеги, ящики, мешки, поваленные заборы; дома, мельница, сады и лес — по краям. Точечная симметрия */
    pv_vil: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 75, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const DX = 0.8, DZ = -0.6, S = (s, o) => [r2(s * DX - o * DZ), r2(s * DZ + o * DX)], ST = r2(-Math.atan2(DZ, DX));
      const obs = [], props = [], V = Math.PI / 2;
      const B2 = (t, s, o, w, d, h, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { w, d, a: r2(A1 - ST - (da || 0) + (k < 0 ? Math.PI : 0)), h }, ex || {})); };
      const C2 = (t, s, o, r, h, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { r, h }, ex || {})); };
      const P2 = (k0, s, o, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) props.push(Object.assign({ k: k0 }, q(k * u, k * v), da == null ? {} : { a: r2(A1 - ST - da + (k < 0 ? Math.PI : 0)) }, ex || {})); };
      const at = (s, o) => { const [u, v] = S(s, o); return q(u, v); }, xy = (s, o) => { const c = at(s, o); return [c.x, c.z]; };
      const SW = (s0, o0, s1, o1) => B2('stonewall', r2((s0 + s1) / 2), r2((o0 + o1) / 2), r2(Math.hypot(s1 - s0, o1 - o0)), 0.7, 0, r2(-Math.atan2(o1 - o0, s1 - s0)));
      const FN = (s0, o0, s1, o1) => B2('woodfence', r2((s0 + s1) / 2), r2((o0 + o1) / 2), r2(Math.hypot(s1 - s0, o1 - o0)), 0.3, 0, r2(-Math.atan2(o1 - o0, s1 - s0)));
      /* лагерь: дуга мешков, палатка, навес, ящики, прожекторы, флаг (у красных — зеркально) */
      B2('bags', -50, -7, 4.6, 1, 0, V - 0.4); B2('bags', -49, -1.5, 4, 1, 0, V - 0.1); B2('bags', -49, 4, 4, 1, 0, V + 0.15); B2('bags', -50.5, 9, 4.6, 1, 0, V + 0.45);
      B2('tent', -61, -14, 7.5, 5.5, 1, 0.1); B2('camo', -60, 14, 8, 5.5, 1, -0.05); B2('crates', -55, -10, 2.4, 1.3, 0, 0.2); B2('crates', -56, 10, 2.4, 1.3, 0, -0.3); C2('barrels', -63, -5, 0.9, 0);
      P2('lamp', -53, -9, 0); P2('lamp', -54, 12, 0); P2('wflag', -58, 3, 0);
      /* поле: оградки, стога, телеги, мешки, ящики, заборы, воронки — всё по пояс */
      SW(-40, -14, -34, -16); SW(-30, 10, -24, 12); SW(-20, -6, -16, -9); SW(-38, 22, -32, 24); SW(-12, 16, -7, 13); SW(-26, -24, -20, -26);
      B2('bags', -34, 4, 4.4, 1, 0, V); B2('bags', -18, 22, 4, 1, 0, V + 0.2); B2('bags', -10, -16, 4.4, 1, 0, V - 0.2); B2('bags', -44, -22, 4, 1, 0, 0.6);
      B2('crates', -28, -6, 2.2, 1.2, 0, 0.3); B2('crates', -22, 2, 2.2, 1.2, 0, -0.2); B2('crates', -14, 26, 2.2, 1.2, 0, 0.1); C2('barrels', -36, -8, 0.9, 0); C2('barrels', -16, 6, 0.8, 0);
      B2('cart', -26, 18, 2.6, 1.4, 0, 0.6); B2('cart', -8, -26, 2.6, 1.4, 0, -0.4);
      P2('hay', -30, -20, 0.3); P2('hay', -42, 12, 0.9); P2('hay', -20, 12, 0.2); P2('hay', -14, 33, 1.1);
      FN(-46, 26, -38, 30); FN(-14, -30, -6, -32); FN(-36, 34, -28, 36);   /* был поперёк боковой дороги у моста */
      P2('crater', -24, -14, 0, { r: 1.6 }); P2('crater', -38, 6, 0, { r: 1.4 }); P2('crater', -12, 2, 0, { r: 1.5 });
      /* речка поперёк, у воды камни */
      for (const [s, o, r] of [[-8, -12, 1.2], [6, -20, 1.4], [-6, 30, 1.2], [4, 10, 1.1], [-5, -36, 1.3]]) C2('rocks', s, o, r, 0);
      /* края: дома, мельница, сады, лес, скалы */
      B2('house', -30, 40, 10, 7, 1, 0.1); B2('ruin', -12, 42, 8, 6.5, 1, 0); B2('mill', 20, 40, 8, 7, 1, 0); B2('ruin', -58, 34, 7, 6, 1, 0.2);
      for (const [s, o, r] of [[-66, 36, 4], [-46, 44, 3.6], [0, 46, 3.6], [36, 44, 3.4], [-70, 20, 3.4], [-72, -6, 3.2], [-60, -40, 3.6], [-36, -46, 3.4], [-10, -46, 3.6]]) C2('forest', s, o, r, 1);
      for (const [s, o, r] of [[-50, -40, 3], [-22, -44, 3], [10, -44, 2.8]]) C2('cliff', s, o, r, 1);
      const T = [-62, -50, -38, -26, -14, -2, 2, 14, 26, 38, 50, 62].map(s => xy(s, s <= -26 ? 2 : s >= 26 ? -2 : 0));   /* у реки дорога прямая — мост поперёк */
      const F1 = [-44, -32, -20, -8, 4, 16].map(s => xy(s, 24)), F2 = [-16, -4, 8, 20, 32, 44].map(s => xy(s, -24));
      const river = { pts: [xy(-4, -60), xy(-2, -36), xy(2, -18), xy(0, 0), xy(-2, 18), xy(2, 36), xy(4, 60)], w: 7 };
      return { W: 150, H: 100, look: { flatPl: 1, ground: ['#6e7440', '#5e6636', '#7c7e4a'], grass: '#6c8030', road: '#7a6446', tree: 'oak', treeH: 8, shrub: 'shrubg' }, scrub: 50, softRoads: 3.2, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [], routes: [T, F1, F2], river, bridge: 'stone',
        plazas: [Object.assign(at(0, 0), { r: 6 }), Object.assign(at(-56, 0), { r: 3 }), Object.assign(at(56, 0), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, at(0, -75)),
        pvSpawn: { A: at(-56, 0), E: at(56, 0) },
        obs, props };
    })(),
    /* 2026-12-18 БС 4.0, дуэль/стычка «Заснеженный лесозавод» (по картинке tools/art/maps/pv_snow.png): зима, снегопад. Вырубка между лагерями (~110 м):
       штабеля брёвен, пни, поваленные ели, ящики и бочки — только низкие укрытия; в центре открытая поляна. Пилорама, бараки, вышка,
       лесовоз и густой ельник — по краям. Точечная симметрия */
    pv_snow: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 75, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const DX = 0.8, DZ = -0.6, S = (s, o) => [r2(s * DX - o * DZ), r2(s * DZ + o * DX)], ST = r2(-Math.atan2(DZ, DX));
      const obs = [], props = [], V = Math.PI / 2;
      const B2 = (t, s, o, w, d, h, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { w, d, a: r2(A1 - ST - (da || 0) + (k < 0 ? Math.PI : 0)), h }, ex || {})); };
      const C2 = (t, s, o, r, h, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { r, h }, ex || {})); };
      const P2 = (k0, s, o, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) props.push(Object.assign({ k: k0 }, q(k * u, k * v), da == null ? {} : { a: r2(A1 - ST - da + (k < 0 ? Math.PI : 0)) }, ex || {})); };
      const at = (s, o) => { const [u, v] = S(s, o); return q(u, v); }, xy = (s, o) => { const c = at(s, o); return [c.x, c.z]; };
      /* штабель брёвен: три бревна рядом (укрытие по пояс) */
      const LOGS = (s0, o0, da) => { for (const k of [-1, 0, 1]) B2('logs', r2(s0 - Math.sin(da) * k * 0.75), r2(o0 + Math.cos(da) * k * 0.75), 5, 0.75, 0, da); };
      /* лагерь */
      B2('bags', -50, -7, 4.6, 1, 0, V - 0.4); B2('bags', -49, -1.5, 4, 1, 0, V - 0.1); B2('bags', -49, 4, 4, 1, 0, V + 0.15); B2('bags', -50.5, 9, 4.6, 1, 0, V + 0.45);
      B2('tent', -61, -14, 7.5, 5.5, 1, 0.1); B2('camo', -60, 14, 8, 5.5, 1, -0.05); B2('crates', -55, -10, 2.4, 1.3, 0, 0.2); B2('crates', -56, 10, 2.4, 1.3, 0, -0.3); C2('barrels', -63, -5, 0.9, 0);
      P2('lamp', -53, -9, 0); P2('lamp', -54, 12, 0); P2('wflag', -58, 3, 0);
      /* вырубка: брёвна, пни, ящики, бочки, поваленные ели */
      LOGS(-38, -10, 0.2); LOGS(-30, 14, -0.3); LOGS(-22, -20, 0.5); LOGS(-14, 8, 0.1); LOGS(-40, 22, 0.9); LOGS(-8, -12, -0.4); LOGS(-26, 0, V);
      B2('crates', -34, 4, 2.2, 1.2, 0, 0.3); B2('crates', -18, 20, 2.2, 1.2, 0, -0.2); B2('crates', -12, -24, 2.2, 1.2, 0, 0.1); C2('barrels', -36, -18, 0.9, 0); C2('barrels', -20, -6, 0.8, 0);
      B2('bags', -44, -22, 4, 1, 0, 0.6); B2('bags', -6, 20, 4, 1, 0, V + 0.3);
      for (const [s, o] of [[-42, 4], [-32, -26], [-24, 24], [-16, -14], [-10, 28], [-46, -12], [-4, -4], [-28, 30], [-36, 12], [-18, 0]]) P2('stump', s, o, 0);
      P2('crater', -24, -10, 0, { r: 1.5 }); P2('crater', -10, 16, 0, { r: 1.3 });
      /* края: пилорама (ангар), бараки, вышка, лесовоз, ельник и валуны */
      B2('barracks', -30, 38, 15, 6.5, 1, 0); B2('qhangar', -6, 40, 14, 9, 1, 0); B2('wtower', -18, 34, 3, 3, 1, 0); B2('truck', 10, 34, 7, 2.6, 1, 0.2);
      for (const [s, o, r] of [[-66, 36, 4.4], [-52, 46, 3.8], [-70, 18, 3.6], [-72, -6, 3.4], [-62, -38, 4.2], [-40, -46, 3.8], [-18, -44, 3.6], [4, -46, 3.8], [26, -44, 3.4], [-44, 30, 3.2], [-60, -24, 3.4], [-30, -42, 3], [-6, -40, 3.2], [20, 48, 3.4]]) C2('forest', s, o, r, 1);
      for (const [s, o, r] of [[-54, -40, 2.8], [-28, -40, 2.6], [12, -40, 2.6]]) C2('rocks', s, o, r, 1);
      const T = [-62, -50, -38, -26, -14, -2, 2, 14, 26, 38, 50, 62].map(s => xy(s, Math.round(Math.sin(s / 14) * 3)));
      return { W: 150, H: 100, look: { flatPl: 1, weather: 'snow', ground: ['#e6ecf0', '#cfd8e0', '#f4f6f8'], grass: '#c8d4dc', road: '#a9a39a', tree: 'fir', treeH: 10 }, softRoads: 3.2, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [], routes: [T],
        plazas: [Object.assign(at(0, 0), { r: 11 }), Object.assign(at(-56, 0), { r: 3 }), Object.assign(at(56, 0), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, at(0, -75)),
        pvSpawn: { A: at(-56, 0), E: at(56, 0) },
        obs, props };
    })(),
    /* 2026-12-18 БС 4.0, дуэль/стычка «Пыльная степь» (по картинке tools/art/maps/pv_dust.png): жаркий полдень, пыль, выжженная трава. Лагеря в углах (~110 м),
       в центре — брошенная заправка: только низкое (бетонные островки с колонками, лежащая цистерна, покрышки). В поле — мешки, блоки, покрышки, бочки,
       сухие кусты; сухие корявые деревья, скалы, будка заправки, сарай, водонапорная башня и остов автобуса — по краям. Точечная симметрия */
    pv_dust: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 75, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const DX = 0.8, DZ = -0.6, S = (s, o) => [r2(s * DX - o * DZ), r2(s * DZ + o * DX)], ST = r2(-Math.atan2(DZ, DX));
      const obs = [], props = [], V = Math.PI / 2;
      const B2 = (t, s, o, w, d, h, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { w, d, a: r2(A1 - ST - (da || 0) + (k < 0 ? Math.PI : 0)), h }, ex || {})); };
      const C2 = (t, s, o, r, h, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { r, h }, ex || {})); };
      const P2 = (k0, s, o, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) props.push(Object.assign({ k: k0 }, q(k * u, k * v), da == null ? {} : { a: r2(A1 - ST - da + (k < 0 ? Math.PI : 0)) }, ex || {})); };
      const at = (s, o) => { const [u, v] = S(s, o); return q(u, v); }, xy = (s, o) => { const c = at(s, o); return [c.x, c.z]; };
      const NEST = (s0, o0, rot) => { const a0 = V + (rot || 0); B2('bags', s0, o0, 4.6, 1, 0, a0); B2('bags', s0 - 1.6, o0 - 2.9, 2.8, 1, 0, a0 - 0.9); B2('bags', s0 - 1.6, o0 + 2.9, 2.8, 1, 0, a0 + 0.9); };
      const BLK = (s0, o0, da) => { B2('block', s0, o0, 2.4, 0.8, 0, da); B2('block', s0 + Math.cos(da) * 2.5, o0 + Math.sin(da) * 2.5, 2.4, 0.8, 0, da); };
      /* лагерь */
      B2('bags', -50, -7, 4.6, 1, 0, V - 0.4); B2('bags', -49, -1.5, 4, 1, 0, V - 0.1); B2('bags', -49, 4, 4, 1, 0, V + 0.15); B2('bags', -50.5, 9, 4.6, 1, 0, V + 0.45);
      B2('tent', -61, -14, 7.5, 5.5, 1, 0.1); B2('camo', -60, 14, 8, 5.5, 1, -0.05); B2('crates', -55, -10, 2.4, 1.3, 0, 0.2); B2('crates', -56, 10, 2.4, 1.3, 0, -0.3); C2('barrels', -63, -5, 0.9, 0);
      P2('lamp', -53, -9, 0); P2('lamp', -54, 12, 0); P2('wflag', -58, 3, 0);
      /* центр: заправка — островки колонок, лежащая цистерна, покрышки, блоки */
      B2('pumps', -5, 5, 5, 1.4, 0, 0); B2('tanker', -9, -9, 8.4, 2.6, 1, 0.3); C2('tires', -12, 4, 1, 0); BLK(-4, 14, 0);
      /* поле */
      NEST(-36, 10, 0.1); NEST(-30, -14, -0.15); NEST(-18, 20, 0.2); NEST(-22, -2, 0);
      BLK(-42, -3, V); BLK(-26, -24, 0.3); BLK(-14, -18, V + 0.25); BLK(-44, 20, 0.1);
      C2('tires', -32, 2, 1, 0); C2('tires', -16, 28, 1, 0); C2('tires', -38, -22, 1, 0); C2('barrels', -40, 6, 0.9, 0); C2('barrels', -24, 12, 0.8, 0); C2('barrels', -12, -26, 0.9, 0);
      B2('crates', -28, 24, 2.2, 1.2, 0, 0.3); B2('crates', -20, -12, 2.2, 1.2, 0, -0.2);
      for (const [s, o] of [[-44, -12], [-34, 26], [-26, -8], [-10, 22], [-40, 30], [-20, 30], [-6, -24], [-48, 16], [-30, -30], [-14, 8]]) P2('deadbush', s, o, 0);
      P2('crater', -24, 6, 0, { r: 1.5 }); P2('crater', -36, -6, 0, { r: 1.3 });
      /* края: будка заправки, сарай, водонапорная башня, автобус, сухие деревья, скалы */
      B2('ruin', -20, 40, 9, 7, 1, 0); B2('farmshed', -44, 40, 8, 6, 1, 0.1); B2('wtank', -32, 42, 3, 3, 1, 0); B2('buswreck', -58, 34, 11, 2.7, 1, 0.3, { burnt: 1 });
      for (const [s, o, r] of [[-68, 22, 2.6], [-6, 46, 2.4], [16, 44, 2.6], [-70, -8, 2.4], [-56, -42, 2.6], [-30, -46, 2.4], [-8, -44, 2.6], [12, -46, 2.2]]) C2('forest', s, o, r, 1);
      for (const [s, o, r] of [[-64, -30, 3.6], [-40, -42, 3.2], [-18, -46, 3], [2, -48, 3.4], [-66, 40, 3.4], [6, 46, 3]]) C2('cliff', s, o, r, 1);
      const T = [-62, -50, -38, -26, -14, -2, 2, 14, 26, 38, 50, 62].map(s => xy(s, Math.round(Math.sin(s / 16) * 5)));
      return { W: 150, H: 100, look: { flatPl: 1, ground: ['#b89660', '#a6844e', '#c4a46c'], grass: '#b09048', road: '#a8835a', tree: 'dry', treeH: 6, shrub: 'none' }, softRoads: 3.4, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [], routes: [T],
        plazas: [Object.assign(at(0, 0), { r: 9 }), Object.assign(at(-56, 0), { r: 3 }), Object.assign(at(56, 0), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, at(0, -75)),
        pvSpawn: { A: at(-56, 0), E: at(56, 0) },
        obs, props };
    })(),
    /* 2026-12-18 БС 4.0, «Оборона лагеря» (по картинке tools/art/maps/pv_camp.png): осенний вечер. В центре — лагерь наёмников: штабной шатёр,
       мачта с тарелкой и флаг, навесы под сетью, генератор, костёр, ящики и бочки; кругом — низкий вал из мешков и бетонные блоки с проходами
       на три дороги (вверх-влево, вверх-вправо, вниз). По полям — только низкие укрытия; машины, руины, сарай, скалы и лес — по краям.
       Штаб (боец «Штаб лагеря») — в центре, festC; мародёры волнами кругом (core festArena) */
    pv_camp: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 60, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const obs = [], props = [];
      /* вал: мешки по кругу r 11, проходы на дороги (вверх-влево −2.3 рад, вверх-вправо −0.85, вниз +1.57) и бетонные блоки у проходов */
      const GAP = [-2.36, -0.82, 1.57];
      for (let k = 0; k < 26; k++) { const a = -Math.PI + (k + 0.5) / 26 * Math.PI * 2; if (GAP.some(g => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.3)) continue;
        const bl = GAP.some(g => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.5);
        obs.push(B(bl ? 'block' : 'bags', r2(Math.cos(a) * 14), r2(Math.sin(a) * 14 * 0.92), bl ? 2.6 : 3.4, bl ? 0.8 : 1, 0, r2(-a - Math.PI / 2))); }
      /* внутри: шатёр, мачта, тарелка, флаг, навесы, ящики, бочки, генератор, костёр, прожекторы */
      obs.push(B('tent', 1, -9.5, 8.5, 5.5, 1, 0, { col: '#6a6448' }), B('mast', -5, -10.5, 1.4, 1.4, 1, 0), Cc('dish', -8, -8, 1.2, 1),
        B('camo', -10.5, 1, 4.5, 4, 1, 0.9), B('camo', 10.5, 0, 4.5, 4, 1, -0.9),
        B('crates', -8, 8, 2.2, 1.2, 0, 0.2), B('crates', 8.5, 7.5, 2.2, 1.2, 0, -0.3), B('crates', 9, -7.5, 2.2, 1.2, 0, 1.2), Cc('barrels', -11, 5.5, 0.9, 0), Cc('barrels', 11, 5, 0.8, 0),
        Cc('campfire', 0, 7.5, 0.7, 0));
      props.push(pr('genset', -10, -4, 0.4), pr('wflag', 6, -12, 0), pr('lamp', -12, -6, 0), pr('lamp', 12, -6, 0), pr('lamp', -7, 11, 0), pr('lamp', 7, 11, 0));
      /* поле: гнёзда мешков, пары блоков, ящики, воронки — всё по пояс */
      const NEST = (u, v, da) => { obs.push(B('bags', u, v, 4.4, 1, 0, da), B('bags', u + Math.cos(da) * 2.6, v - Math.sin(da) * 2.6, 2.6, 1, 0, da + 0.8)); };
      { NEST(-24, -16, 0.2); NEST(22, -18, -0.3); NEST(-30, 8, 1.2); NEST(28, 10, -1.1); NEST(-14, 20, 0.1); NEST(16, 22, -0.1); NEST(-6, -26, 0); NEST(36, -6, 1.4); }
      for (const [u, v, da] of [[-36, -10, 0.4], [-20, 2, 1.4], [20, 0, -1.3], [34, 18, 0.2], [-30, 24, -0.3], [8, -22, 0.1], [-18, -30, 0.5], [40, -22, -0.4]]) obs.push(B('block', u, v, 2.6, 0.8, 0, da), B('block', r2(u + Math.cos(da) * 2.7), r2(v - Math.sin(da) * 2.7), 2.6, 0.8, 0, da));
      for (const [u, v, da] of [[-26, -4, 0.2], [24, -10, 0.5], [-10, 28, 0.1], [12, 30, -0.3], [-40, 14, 0.3], [30, -26, 0.4], [-14, -18, 1.1]]) obs.push(B('crates', u, v, 2.2, 1.2, 0, da));
      for (const [u, v, r] of [[-20, 12, 1.6], [24, 26, 1.5], [-34, -24, 1.4], [30, -16, 1.4], [6, 18, 1.2]]) props.push(pr('crater', u, v, 0, { r }));
      /* края: машины у дорог (места мародёров), руины и сарай вверху, скалы и лес по краям */
      obs.push(B('truck', -46, -28, 7, 2.6, 1, 0.6), B('truck', 47, -26, 7, 2.6, 1, -0.6), B('carwreck', -18, 34, 4.6, 2.2, 1, 0.3), B('carwreck', 40, 30, 4.6, 2.2, 1, -0.4),
        B('ruin', -40, -38, 8, 6.5, 1, 0.1), B('ruinwall', -30, -40, 7, 0.6, 1, 0.2), B('barn', 36, -40, 14, 9, 1, 0));
      for (const [u, v, r] of [[-56, -10, 3.8], [-54, 22, 3.6], [-6, -42, 3.4], [12, -44, 3.6], [56, 4, 3.8], [54, -20, 3.4], [-36, 38, 3.6], [26, 40, 3.4], [56, 32, 3.2], [-58, -34, 3.4]]) obs.push(Cc('forest', u, v, r, 1));
      for (const [u, v, r] of [[-48, 4, 3.4], [-44, 30, 3], [48, 14, 3.2], [-22, -42, 3], [50, 36, 3.4], [-8, 42, 2.8]]) obs.push(Cc('cliff', u, v, r, 1));
      const R1 = [[-56, -38], [-44, -30], [-32, -22], [-20, -14], [-9, -6], [0, 0]], R2 = [[56, -36], [44, -28], [32, -20], [20, -13], [9, -6], [0, 0]], R3 = [[0, 42], [0, 32], [1, 22], [0, 12], [0, 0]];
      return { W: 120, H: 84, look: { flatPl: 1, decid: 1, maple: 1, ground: ['#7e6a40', '#6e5c36', '#8a7646'], grass: '#8a722e', road: '#7a5e40' },
        scrub: 40, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [Object.assign(q(0, 0), { r: 13, h: 0.25 })],
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v)), R3.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(0, 0), { r: 12 })],
        lm: Object.assign({ k: 'hill' }, q(0, -90)),
        festC: q(0, 1), obs, props };
    })(),
    pv_cit: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 75, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const DX = 0.8, DZ = -0.6, S = (s, o) => [r2(s * DX - o * DZ), r2(s * DZ + o * DX)], ST = r2(-Math.atan2(DZ, DX));
      const obs = [], props = [], V = Math.PI / 2;
      const at = (s, o) => { const [u, v] = S(s, o); return q(u, v); }, xy = (s, o) => { const c = at(s, o); return [c.x, c.z]; };
      /* o: + — дальний от камеры край (внутри берём −o) */
      const B1 = (t, s, o, w, d, h, da, ex) => obs.push(Object.assign({ t }, at(s, -o), { w, d, a: r2(A1 - ST - (da || 0)), h }, ex || {}));
      const C1 = (t, s, o, r, h, ex) => obs.push(Object.assign({ t }, at(s, -o), { r, h }, ex || {}));
      const P1 = (k0, s, o, da, ex) => props.push(Object.assign({ k: k0 }, at(s, -o), da == null ? {} : { a: r2(A1 - ST - da) }, ex || {}));
      const NEST = (s0, o0, rot) => { const a0 = V + (rot || 0); B1('bags', s0, o0, 4.6, 1, 0, a0); B1('bags', s0 - 1.6, o0 - 2.9, 2.8, 1, 0, a0 - 0.9); B1('bags', s0 - 1.6, o0 + 2.9, 2.8, 1, 0, a0 + 0.9); };
      const BLK = (s0, o0, da) => { B1('block', s0, o0, 2.4, 0.8, 0, da); B1('block', s0 + Math.cos(da) * 2.5, o0 + Math.sin(da) * 2.5, 2.4, 0.8, 0, da); };
      /* высадка */
      B1('truck', -58, -8, 7, 2.6, 1, 0.25); B1('tent', -66, -18, 7.5, 5.5, 1, 0.1); B1('camo', -62, 14, 9, 6, 1, -0.05); B1('camo', -52, -20, 6, 4.4, 1, 0.3);
      B1('bags', -48, -4, 4.6, 1, 0, V - 0.2); B1('bags', -48, 3, 4.6, 1, 0, V + 0.1); B1('bags', -50, 10, 4, 1, 0, V + 0.5);
      B1('crates', -55, 6, 2.4, 1.3, 0, 0.2); B1('crates', -57, 9, 2.4, 1.3, 0, 1.3); B1('crates', -64, -4, 2.4, 1.3, 0, 0.1); B1('crates', -54, -15, 2.4, 1.3, 0, -0.3);
      C1('barrels', -63, 4, 0.9, 0); C1('barrels', -60, -14, 0.9, 0); P1('lamp', -51, -11, 0); P1('lamp', -52, 15, 0); P1('wflag', -58, 2, 0);
      /* поле до блокпоста */
      NEST(-36, 12, 0.1); NEST(-30, -14, -0.2); NEST(-20, 22, 0.15); BLK(-40, -2, V); BLK(-26, 4, V + 0.3); BLK(-44, 20, 0.1); BLK(-14, -24, -0.2);
      B1('crates', -32, 22, 2.2, 1.2, 0, 0.3); B1('crates', -18, -10, 2.2, 1.2, 0, -0.2); C1('barrels', -24, -4, 0.9, 0); C1('barrels', -38, -18, 0.8, 0);
      B1('apcwreck', -22, 14, 6.4, 2.6, 0, -0.35, { burnt: 1 });
      P1('czech', -12, 16, 0.4); P1('czech', -34, -24, 0.9); P1('crater', -28, -6, 0, { r: 1.8 }); P1('crater', -12, 6, 0, { r: 1.5 }); P1('crater', -40, 8, 0, { r: 1.4 });
      /* блокпост: будка, мешки в два ряда, шлагбаум, бетонные блоки, ящики */
      B1('booth', -2, 9, 3, 3, 1, 0.1); B1('bags', 0, 4.5, 4.6, 1, 0, 0); B1('bags', -4, 14, 5, 1, 0, 0.1); B1('bags', 2, -6, 4.6, 1, 0, 0); B1('bags', 6, -10, 4.4, 1, 0, V);
      P1('barrier', 0, 0, V); BLK(4, 16, 0); BLK(8, -18, 0.2); B1('crates', -6, 18, 2.4, 1.3, 0, 0.2); C1('barrels', 3, 11, 0.9, 0); P1('lamp', -4, 4, 0); P1('lamp', 6, -4, 0);
      /* поле за блокпостом: окопы, гнёзда, ежи */
      NEST(16, 12, 0); NEST(22, -14, 0.2); NEST(30, 22, -0.1); BLK(18, 0, V); BLK(28, 6, V - 0.2); BLK(32, -24, 0.4);
      B1('crates', 12, 24, 2.2, 1.2, 0, 0.1); B1('crates', 26, -4, 2.2, 1.2, 0, 0.4); C1('barrels', 14, -6, 0.9, 0);
      P1('czech', 20, 26, 0.2); P1('czech', 34, 12, 0.7); P1('czech', 34, -10, 1.1); P1('crater', 10, -14, 0, { r: 1.6 }); P1('crater', 24, 16, 0, { r: 1.4 });
      /* стена цитадели (вдоль o) с проёмом ворот 12 м и двумя башнями у ворот */
      for (const [o0, o1] of [[-34, -7], [7, 34]]) { const N = 3, L = (o1 - o0) / N; for (let k = 0; k < N; k++) B1('citwall', 42, r2(o0 + (k + 0.5) * L), r2(L + 0.06), 3, 1, 0, k === 1 ? { rust: 1 } : {}); }
      B1('cittower', 42, -9, 6, 6.6, 1, 0); B1('cittower', 42, 9, 6, 6.6, 1, 0); P1('lamp', 38, -6, 0); P1('lamp', 38, 6, 0);
      /* двор: плац, ящики, мешки у штаба, пулемётное гнездо; комендант — в глубине (конец дороги) */
      NEST(52, 10, 0); NEST(54, -10, 0); BLK(48, 20, 0); BLK(48, -22, 0); B1('crates', 58, 18, 2.4, 1.3, 0, 0.2); B1('crates', 58, -18, 2.4, 1.3, 0, -0.2); C1('barrels', 50, 0, 0.9, 0);
      B1('citadel', 74, 0, 28, 14, 1, V); B1('qhangar', 60, 34, 14, 9, 1, 0); B1('qhangar', 60, -34, 14, 9, 1, 0);
      /* края: лес и скалы; дальний край слева — река */
      for (const [s, o, r] of [[-70, 30, 4], [-46, 44, 3.4], [-6, 40, 3.6], [10, 46, 3.4], [26, 40, 3.8], [-72, -28, 4], [-40, -40, 3.6], [-16, -44, 3.4], [6, -42, 3.8], [28, -40, 3.4], [44, -46, 3.6], [72, 30, 3.4], [72, -30, 3.4]]) C1('forest', s, o, r, 1);
      for (const [s, o, r] of [[-56, -38, 3.6], [-28, -46, 3], [18, -48, 3.2], [-22, 46, 3]]) C1('cliff', s, o, r, 1);
      const T = [-62, -50, -38, -26, -14, -2, 10, 22, 34, 46, 58].map((s, i) => xy(s, [0, 2, 3, 2, 0, 0, -2, -2, 0, 0, 0][i]));
      const river = { pts: [xy(-90, -36), xy(-64, -30), xy(-40, -34), xy(-20, -42), xy(0, -52), xy(10, -64)], w: 10 };
      return { W: 150, H: 100, look: { flatPl: 1, ground: ['#7e6c40', '#6e6038', '#8a7a46'], grass: '#86742f', road: '#7e6040', decid: 1, maple: 1 }, scrub: 45, softRoads: 3.2, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [], routes: [T], river,
        plazas: [Object.assign(at(-56, 0), { r: 4 }), Object.assign(at(0, 0), { r: 6 }), Object.assign(at(54, 0), { r: 7 })],
        lm: Object.assign({ k: 'hill' }, at(0, -75)),
        obs, props };
    })(),
    pv_poly: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 75, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      /* s — вдоль дороги (−62 … 62, от синих к красным), o — поперёк (+ — дальний от камеры край) */
      const DX = 0.8, DZ = -0.6, S = (s, o) => [r2(s * DX - o * DZ), r2(s * DZ + o * DX)], ST = r2(-Math.atan2(DZ, DX));
      const obs = [], props = [];
      const B2 = (t, s, o, w, d, h, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { w, d, a: r2(A1 - ST - (da || 0) + (k < 0 ? Math.PI : 0)), h }, ex || {})); };
      const C2 = (t, s, o, r, h, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) obs.push(Object.assign({ t }, q(k * u, k * v), { r, h }, ex || {})); };
      const P2 = (k0, s, o, da, ex) => { const [u, v] = S(s, o); for (const k of [1, -1]) props.push(Object.assign({ k: k0 }, q(k * u, k * v), da == null ? {} : { a: r2(A1 - ST - da + (k < 0 ? Math.PI : 0)) }, ex || {})); };
      const at = (s, o) => { const [u, v] = S(s, o); return q(u, v); }, V = Math.PI / 2;
      /* края: o здесь — «вглубь от камеры» (в кадре +o смотрит на зрителя, поэтому внутри берём −o) */
      const B1 = (t, s, o, w, d, h, da, ex) => obs.push(Object.assign({ t }, at(s, -o), { w, d, a: r2(A1 - ST - (da || 0)), h }, ex || {}));
      const C1 = (t, s, o, r, h, ex) => obs.push(Object.assign({ t }, at(s, -o), { r, h }, ex || {}));
      const P1 = (k0, s, o, da, ex) => props.push(Object.assign({ k: k0 }, at(s, -o), da == null ? {} : { a: r2(A1 - ST - da) }, ex || {}));
      /* гнездо из мешков: дуга из 3 рядов (лицом к противнику по знаку f), рядом ящики и бочки */
      const NEST = (s0, o0, f, rot, ex) => { const a0 = V + (rot || 0); B2('bags', s0, o0, 4.6, 1, 0, a0); B2('bags', s0 - f * 1.6, o0 - 2.9, 2.8, 1, 0, a0 - 0.9); B2('bags', s0 - f * 1.6, o0 + 2.9, 2.8, 1, 0, a0 + 0.9);
        if (ex !== 0) { B2('crates', s0 - f * 2.4, o0 + (ex > 0 ? 4.6 : -4.6), 2.2, 1.2, 0, 0.3); C2('barrels', s0 - f * 3.2, o0 + (ex > 0 ? -4.4 : 4.4), 0.9, 0); } };
      const BLK = (s0, o0, da) => { B2('block', s0, o0, 2.4, 0.8, 0, da); B2('block', s0 + Math.cos(da) * 2.5, o0 + Math.sin(da) * 2.5, 2.4, 0.8, 0, da); };
      /* лагерь (у синих; у красных — зеркально): дуга мешков к полю, палатка, навес под сетью, штабеля ящиков, прожекторы, флаг */
      B2('bags', -50, -7, 4.6, 1, 0, V - 0.4); B2('bags', -49, -1.5, 4, 1, 0, V - 0.1); B2('bags', -49, 4, 4, 1, 0, V + 0.15); B2('bags', -50.5, 9, 4.6, 1, 0, V + 0.45);
      B2('tent', -61, -16, 7.5, 5.5, 1, 0.1); B2('camo', -60, 15, 9, 6, 1, -0.05);
      B2('crates', -55, -10, 2.4, 1.3, 0, 0.2); B2('crates', -56.5, -8, 2.4, 1.3, 0, 1.4); B2('crates', -56, 10, 2.4, 1.3, 0, -0.3); B2('crates', -64, 6, 2.4, 1.3, 0, 0.1); C2('barrels', -63, -6, 0.9, 0);
      P2('lamp', -53, -8, 0); P2('lamp', -54, 11, 0); P2('wflag', -58, 3, 0);
      /* поле: гнёзда из мешков, пары бетонных блоков, ящики, воронки, подбитая БМП — всё по пояс */
      NEST(-36, 10, 1, 0.1, 1); NEST(-30, -13, 1, -0.15, -1); NEST(-18, 19, 1, 0.2, 1); NEST(-11, -9, 1, -0.1, 0); NEST(-2, 15, 1, 0, -1); NEST(-24, 3.5, 1, 0, 0);
      BLK(-42, -3, V); BLK(-26, -21, 0.3); BLK(-9, 5, V + 0.25); BLK(-45, 18, 0.1); BLK(-3, -22, -0.2); BLK(-16, -2.6, V);
      B2('crates', -33, 18, 2.2, 1.2, 0, 0.3); B2('crates', -19, -14, 2.2, 1.2, 0, -0.2); B2('crates', -7, 24, 2.2, 1.2, 0, 0.1); C2('barrels', -40, 6, 0.9, 0);
      B2('apcwreck', 9, 7, 6.4, 2.6, 0, 0.35, { burnt: 1 });
      P2('crater', -25, -7, 0, { r: 2 }); P2('crater', -13, 12, 0, { r: 1.7 }); P2('crater', -40, -16, 0, { r: 1.5 }); P2('crater', 2, -9, 0, { r: 1.8 }); P2('crater', -30, 26, 0, { r: 1.4 });
      P2('czech', -45, -24, 0.4); P2('czech', -32, 27, 0.9); P2('rubble', -16, 25); P2('rubble', -36, -22); P2('rubble', 6, 2);
      /* дальний край (не зеркально): ангар, вышка, мишени, бочки у ангара, лес; ближний край — только низкие скалы и редкие деревья */
      B1('qhangar', -30, 38, 16, 10, 1, 0); B1('wtower', -14, 37, 3, 3, 1, 0); C1('barrels', -21, 33, 1, 0); B1('crates', -36, 31, 2.4, 1.3, 0, 0.2);
      for (const s of [-4, 2, 8, 14, 20]) P1('targets', s, 33, 0);
      B1('qhangar', 38, 38, 14, 9, 1, 0); B1('wtower', 54, 34, 3, 3, 1, 0);
      for (const [s, o, r] of [[-66, 36, 4.4], [-52, 44, 4], [-44, 34, 3.2], [-6, 44, 3.6], [8, 42, 4], [24, 44, 3.8], [28, 34, 3], [62, 42, 4.4], [70, 30, 3.6], [-70, 22, 3.4], [72, 14, 3.4], [-72, -4, 3.2], [70, -12, 3]]) C1('forest', s, o, r, 1);
      for (const [s, o, r] of [[-56, -36, 3.4], [-34, -44, 3.8], [-12, -42, 3], [14, -44, 3.6], [36, -40, 3.2], [58, -38, 3.8]]) C1('cliff', s, o, r, 1);
      for (const [s, o, r] of [[-46, -40, 2.6], [2, -42, 2.4], [26, -42, 2.6], [70, -32, 3]]) C1('forest', s, o, r, 1);
      const T = [-62, -50, -38, -26, -14, -2, 10, 22, 34, 46, 58, 62].map(s => { const [u, v] = S(s, 0); return p(u, v); });
      return { W: 150, H: 100, look: { flatPl: 1, ground: ['#8a7a48', '#7a6c3e', '#96884e'], grass: '#8c7a3a', road: '#8a6c48', decid: 1, maple: 1 }, scrub: 55, softRoads: 3.2, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [], plates: [], routes: [T],
        plazas: [Object.assign(at(0, 0), { r: 10 }), Object.assign(at(-56, 0), { r: 3 }), Object.assign(at(56, 0), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, at(0, -70)),
        pvSpawn: { A: at(-56, 0), E: at(56, 0) },
        obs, props };
    })(),
    /* Битвы 2.0, «Узел связи» 2.0 (ЗБТ 2026-12-18, владелец: «похожа на Деда Мороза — сделай что-нибудь интересное»):
       осенний радиоцентр в холмах после дождя, закат. В центре — бетонный узел связи, белый купол радара, станция РЛС, мачта и тарелка,
       трансформаторная будка. Оборона — три дота и два окопа зигзагом, короткие гнёзда из мешков и ежи (без сплошного кольца).
       Впереди поперёк поля — железная дорога с сошедшим с рельсов бронепоездом (укрытие налётчиков), сзади — линия ЛЭП,
       по краям — осенний лес, камни, воронки и лужи. Узел (боец «Узел связи») — у ворот, festC; налётчики — кругом (core festArena) */
    pv_guard: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 60, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 120 - m && z > -42 + m && z < 42 - m; };
      const obs = [], props = [];
      /* радиоцентр: узел, купол, РЛС, мачта, тарелка, трансформатор, ящики */
      obs.push(B('relay', 0, -9, 11, 7, 1, 0), B('radome', -16, -14, 9, 9, 1, 0), B('radarst', 16, -16, 9, 9, 1, 0.2), B('mast', 6, -17, 1.8, 1.8, 1, 0), Cc('dish', -7, -16, 1.6, 1),
        B('substation', 22, -4, 6, 4, 1, 0.35), B('crates', -9, -4, 2.2, 1.2, 0, 0.2), B('crates', 9, -3, 2.2, 1.2, 0, -0.3), Cc('barrels', 12, -8, 0.8, 0));
      props.push(pr('genset', -11, -9, 0.4), pr('drums', 18, -9));
      /* оборона: доты, гнёзда из мешков, ежи */
      obs.push(B('pillbox', -15, 9, 5, 4, 1, -0.6), B('pillbox', 15, 10, 5, 4, 1, 0.6), B('pillbox', -24, -4, 5, 4, 1, -1.3));
      for (const [u, v, a] of [[-6, 14, 0.1], [6, 15, -0.1], [25, 2, 1.2], [-27, 7, -1.1]]) obs.push(B('bags', u, v, 3.6, 0.9, 0, a));
      for (const [u, v, a] of [[-20, 16, 0.4], [-2, 21, 0], [12, 20, 0.8], [27, 12, 1.1], [-30, 12, -0.5], [31, -8, 1.5]]) props.push(pr('czech', u, v, a));
      /* железная дорога впереди и бронепоезд, сошедший с рельсов */
      props.push(pr('rails', 0, 29.4, 0, { w: 150 }), pr('rails', 0, 31, 0, { w: 150 }));
      obs.push(B('armloco', -30, 31, 14, 3.2, 1, 0.16), B('flatcar', -15, 33, 11, 3.1, 1, 0.42), B('flatcar', 22, 30.5, 11, 3.1, 1, -0.08), B('tankwreck', 34, 18, 7, 3.4, 1, 0.5), B('carwreck', -38, 18, 4.6, 2.2, 1, -0.4));
      /* ЛЭП сзади */
      for (const u of [-48, -16, 16, 48]) if (inMap(u, -34, 3)) obs.push(Cc('pylon', u, -34, 3, 1));
      /* осенний лес и рощи по краям, камни; воронки, лужи после дождя, сухие кусты */
      for (const [u, v, r] of [[-58, -26, 4], [-52, -38, 3.5], [-60, 10, 3.5], [58, 26, 4], [52, 38, 3.5], [60, -14, 3.5], [-30, -44, 3.5], [30, 46, 3.5], [44, -36, 3.5], [-46, 40, 3.5], [0, -48, 3], [8, 48, 3]]) if (inMap(u, v, 2)) obs.push(Cc('forest', u, v, r, 1));
      for (const [u, v, r] of [[-36, -22, 3], [36, -26, 3], [-42, 2, 2.6], [44, 4, 2.6], [-8, 40, 3], [20, 42, 2.6]]) if (inMap(u, v, 2)) obs.push(Cc('orchard', u, v, r, 1));
      for (const [u, v, r] of [[-26, -30, 2.4], [28, 36, 2.2], [-46, 26, 2.2], [42, -12, 2.4]]) if (inMap(u, v, 2)) obs.push(Cc('rocks', u, v, r, 1));
      for (const [u, v, r] of [[-30, 22, 2], [24, 24, 1.8], [-10, 34, 2.2], [36, -2, 1.8], [-40, -10, 1.6], [10, -32, 1.8]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v, r] of [[-4, 24, 1.6], [18, 22, 1.3], [-22, 20, 1.4], [30, -16, 1.2], [-34, -2, 1.2]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v] of [[-32, 28], [26, 38], [38, -30], [-44, -16]]) props.push(pr('deadbush', u, v, 0));
      const RT = [[-58, 40], [-48, 32], [-38, 25], [-28, 18], [-19, 12], [-10, 7], [0, 4.5]];
      return { W: 120, H: 84, look: { decid: 1, ground: ['#6e5236', '#5e462e', '#7e603e'], grass: '#8e6a2c', road: '#4e3e30', sky: '#d08a5a', fog: '#9c7a68', light: '#ffbc80', weather: 'rain' },
        softRoads: 2.4, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1,
        hills: [Object.assign(q(-50, -34), { r: 14, h: 4 }), Object.assign(q(52, 34), { r: 14, h: 3.5 })], plates: [Object.assign(q(0, -2), { r: 12, h: 0.3 })],
        trenches: [[p(-24, 12), p(-19, 16), p(-13, 14), p(-8, 18)], [p(7, 19), p(12, 15), p(18, 17), p(23, 13)]],
        routes: [RT.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(0, 4.5), { r: 11 })],
        lm: Object.assign({ k: 'pylon' }, q(30, -90)),
        festC: q(0, 3.5), obs, props };
    })(),
    /* Новогодние групповые бои (2026-12-10), по картинкам tools/art/maps/ny_snow.png и ny_santa.png. Кадр как у pv_guard:
       u — вправо по картинке, v — к зрителю (вниз по картинке); центр арены (festC) — q(0, 0). */
    ny_snow: (() => {   /* «Снеговик-громила»: заснеженная площадь на закате — пять снежных валов по кругу (ставит core festArena),
       нарядная ёлка справа сзади, дворец с гирляндами слева сзади, руины, ярмарочные ларьки, чугунные фонари с венками и гирляндами между ними,
       грузовик и легковушка в снегу, внизу — обломки каменной ограды; улица из левого нижнего угла */
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 60, CZ = 0;
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const aU = r2(Math.atan2(Rz, Rx));   /* угол оси u в мире */
      const face = (u, v) => { const [x, z] = p(u, v), tx = CX - x, tz = CZ - z, l = Math.hypot(tx, tz) || 1; return r2(Math.atan2(-tx / l, tz / l)); };   /* перед (+z) — к центру */
      const B = (t, u, v, w, d, h, a, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(a), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, a, ex) => Object.assign({ k }, q(u, v), a == null ? {} : { a: r2(a) }, ex || {});
      const obs = [], props = [];
      obs.push(Cc('xtree', 17, -18, 2.8, 1, { fence: 1, hh: 12 }));
      obs.push(B('gov', -25, -31, 26, 12, 1, face(-25, -60)));
      obs.push(B('ruin', 4, -38, 12, 7, 1, face(4, -60)), B('ruin', 30, -33, 9, 7, 1, face(40, -50)), B('ruin', 40, -6, 9, 6, 1, face(60, -6)), B('ruin', -44, 2, 8, 6, 1, face(-60, 2)));
      obs.push(B('house', 42, 14, 10, 7, 1, face(42, 14)));
      for (const [u, v, c] of [[-24, -10, 0], [-3, -24, 1], [10, -22, 0], [27, 13, 1], [12, 24, 0]]) obs.push(B('xstall', u, v, 3.4, 2.4, 1, face(u, v), c ? { col: '#a82a3a' } : {}));
      obs.push(B('truck', -32, 4, 7, 2.6, 1, aU + 0.5), B('carwreck', 31, -1, 4.6, 2.2, 1, aU - 0.4));
      for (const [u, v, w] of [[-2, 30, 8], [11, 31, 7], [24, 30, 8]]) obs.push(B('ruinwall', u, v, w, 0.6, 1, aU));
      for (const [u, v, r] of [[52, -30, 4], [-52, 30, 3.5], [56, 24, 3.5], [-56, -22, 3.5]]) obs.push(Cc('snowforest', u, v, r, 1));
      /* фонари кругом площади и гирлянды между ними */
      const L = [[-25, -7], [-20, 11], [-12, -19], [2, -21], [24, -8], [22, 8], [12, 17], [-6, 20]];
      for (const [u, v] of L) props.push(pr('xlamp', u, v, face(u, v)));
      for (let i = 0; i < L.length; i++) { const A = q(...L[i]), Bq = q(...L[(i + 1) % L.length]), w = Math.hypot(Bq.x - A.x, Bq.z - A.z); if (w > 22) continue;
        props.push({ k: 'garland', x: r2((A.x + Bq.x) / 2), z: r2((A.z + Bq.z) / 2), a: r2(Math.atan2(Bq.z - A.z, Bq.x - A.x)), w: r2(w), h: 3.95, sag: 0.8 }); }
      props.push(pr('garland', -25, -24.6, aU, { w: 22, h: 5.8, sag: 0.5 }), pr('garland', -25, -24.6, aU, { w: 22, h: 9.6, sag: 0.4 }));   /* гирлянды по фасаду дворца */
      for (const [u, v] of [[-21, -9], [14, -16], [20, -15], [26, 15], [-5, -22]]) props.push(pr('gifts', u, v, 0, { r: 0.9, n: 4 }));
      for (const [u, v] of [[-17, 4], [16, 5], [6, -16], [-8, 15]]) props.push(pr('snowballs', u, v, 0, { n: 3 }));
      const RT = [[-60, 40], [-48, 32], [-36, 24], [-26, 17], [-17, 11], [-8, 5], [0, 1]];
      return { W: 120, H: 84, look: { decid: 0 }, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1, noPostCover: 1, noRoad: 1,
        hills: [], plates: [Object.assign(q(0, 0), { r: 20, h: 0.15 })],
        routes: [RT.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(-44, 29), { r: 4 })],   /* площадь — утоптанный снег, не грунт: «площадка» маршрута — у въезда */
        lm: Object.assign({ k: 'church' }, q(10, -90)),
        festC: q(0, 0), obs, props };
    })(),
    ny_santa: (() => {   /* «Охрана Деда Мороза»: лагерь в снежной степи в метель — кольцо из мешков с гирляндами (проход к дороге слева спереди),
       сзади ёлка, штабной шатёр, вышка с прожектором и тарелка, ящики и подарки, пулемётное гнездо справа спереди, фонари на столбах;
       вокруг — равнина: воронки, колючка, ежи, камни, по краям ельник; грунтовка из левого нижнего угла */
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 60, CZ = 0;
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const aU = r2(Math.atan2(Rz, Rx));
      const face = (u, v) => { const [x, z] = p(u, v), tx = CX - x, tz = CZ - z, l = Math.hypot(tx, tz) || 1; return r2(Math.atan2(-tx / l, tz / l)); };
      const B = (t, u, v, w, d, h, a, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(a), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, a, ex) => Object.assign({ k }, q(u, v), a == null ? {} : { a: r2(a) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 120 - m && z > -42 + m && z < 42 - m; };
      const obs = [], props = [], R0 = 14;
      /* задняя часть лагеря: ёлка, шатёр, вышка, тарелка */
      obs.push(Cc('xtree', -2, -14, 2.4, 1, { hh: 10 }), B('tent', 9, -14, 8, 5.5, 1, aU, { col: '#5d6440' }), B('wtower', -15, -15, 3, 3, 1, aU), Cc('dish', 10, -21, 1.6, 1));
      obs.push(B('crates', -8, -13, 2.2, 1.2, 0, aU + 0.1), B('crates', 18, -11, 2.2, 1.2, 0, aU - 0.3));
      props.push(pr('gifts', 4, -10, 0, { r: 1.3, n: 6 }), pr('gifts', 14, -9.5, 0, { r: 0.9, n: 4 }), pr('gifts', -5, -10.5, 0, { r: 0.8, n: 3 }));
      /* 2026-12-11: сплошное кольцо мешков (r 9.5 м) вокруг охраны — Дед Мороз в центре, командиры в 5 м; гирлянды по мешкам */
      for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2, x = r2(CX + Math.cos(a) * 9.5), z = r2(CZ + Math.sin(a) * 9.5), t = r2(a + Math.PI / 2);
        obs.push({ t: 'bags', x, z, w: 3.1, d: 0.9, a: t, h: 0 }); if (k % 2 === 0) props.push({ k: 'garland', x, z, a: t, w: 3.1, h: 1.0, sag: 0.25 }); }
      const GAP = Math.atan2(10, -7);   /* направление на въезд в (u, v) */
      for (let k = 0; k < 0; k++) { const a = k / 28 * Math.PI * 2, d0 = Math.abs(((a - GAP + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (d0 < 0.3 || k % 7 === 3) continue;
        const u = Math.cos(a) * R0 * 1.15, v = Math.sin(a) * R0 * 0.95; if (v < -9 && Math.abs(u) < 12) continue;   /* сзади — шатёр и ёлка */
        const P0 = q(u, v), P1 = q(Math.cos(a + 0.01) * R0 * 1.15, Math.sin(a + 0.01) * R0 * 0.95), t = Math.atan2(P1.z - P0.z, P1.x - P0.x);   /* касательная в мире */
        obs.push(B('bags', r2(u), r2(v), 3.4, 0.9, 0, t));
        if (k % 2 === 0) props.push(pr('garland', r2(u), r2(v), t, { w: 3.4, h: 1.0, sag: 0.25 })); }
        for (const [u, v] of [[-14, 4], [-6, 9], [17, 4], [16, -6], [-17, -6], [5, 13]]) props.push(pr('lantern', u, v, face(u, v)));
      for (const [u, v, w, a] of [[-8, -18, 12, 0], [8, -19.5, 10, 0.1], [20, -2, 12, 1.4], [-20, -2, 12, -1.4]]) props.push(pr('garland', u, v, aU + a, { w, h: 3.4, sag: 0.7, posts: 1 }));
      /* колючая проволока кругом (проход у дороги), ежи и бетон */
      const RW = 24;
      for (let k = 0; k < 22; k++) { const a0 = k / 22 * Math.PI * 2, a1 = (k + 1) / 22 * Math.PI * 2, am = (a0 + a1) / 2; if (Math.abs(((am - GAP + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.25 || k % 5 === 2) continue;
        const u0 = Math.cos(a0) * RW * 1.2, v0 = Math.sin(a0) * RW, u1 = Math.cos(a1) * RW * 1.2, v1 = Math.sin(a1) * RW;
        const A = q(u0, v0), Bq = q(u1, v1); props.push(pr('wire', r2((u0 + u1) / 2), r2((v0 + v1) / 2), Math.atan2(Bq.z - A.z, Bq.x - A.x), { w: r2(Math.hypot(u1 - u0, v1 - v0)) })); }
      for (const a of [0.4, 1.3, 2.0, 3.1, 3.8, 4.7, 5.5]) props.push(pr('czech', r2(Math.cos(a) * (RW + 3) * 1.2), r2(Math.sin(a) * (RW + 3)), r2(a)));
      for (const [u, v, r] of [[-32, -8, 2], [28, 20, 1.8], [-14, 32, 2.2], [36, -20, 2], [-38, 18, 1.6], [14, -32, 1.8], [42, 4, 1.6]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v, r] of [[-38, -24, 2.6], [30, 30, 2.4], [-24, 34, 2.2], [44, -10, 2.4], [-46, 6, 2.2], [18, -38, 2.4], [-6, 30, 2]]) if (inMap(u, v, 2)) obs.push(Cc('rocks', u, v, r, 1));
      for (const [u, v, r] of [[-58, -30, 4], [-50, -40, 3.5], [-60, 14, 3.5], [58, 30, 4], [50, 40, 3.5], [60, -12, 3.5], [-20, -48, 3.5], [24, 48, 3.5], [44, -36, 3.5], [-44, 40, 3.5], [0, -50, 3], [8, 50, 3]]) if (inMap(u, v, 2)) obs.push(Cc('snowforest', u, v, r, 1));
      for (const [u, v] of [[-30, 26], [22, 36], [36, -30], [-40, -14]]) props.push(pr('deadbush', u, v, 0));
      for (const [u, v] of [[-26, 30], [-34, 36]]) obs.push(B('woodfence', u, v, 6.6, 0.3, 0, aU + 0.6));
      const RT = [[-58, 40], [-48, 32], [-38, 25], [-28, 19], [-19, 14], [-11, 9], [-4, 4], [0, 1]];
      return { W: 120, H: 84, look: { decid: 0, weather: 'snow' }, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, noRats: 1, noPostCover: 1, noRoad: 1,
        hills: [Object.assign(q(-50, -34), { r: 14, h: 3 }), Object.assign(q(52, 34), { r: 14, h: 3 })], plates: [Object.assign(q(0, 0), { r: 12, h: 0.3 })],
        routes: [RT.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(-44, 29), { r: 4 })],
        lm: Object.assign({ k: 'pylon' }, q(30, -90)),
        festC: q(0, 0), obs, props };
    })(),
    s3m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const bd = (u0, v0, u1, v1) => pr('boards', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(Math.hypot(u1 - u0, v1 - v0)) });
      return { W: 130, H: 84, look: { ground: ['#6a7040', '#5e6638', '#7a764a'], grass: '#6a7a30', road: '#7a6048', decid: 1 }, softRoads: 2.8, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(2, -6, 42, 7.5), Hh(-44, -30, 16, 5), Hh(44, -30, 16, 5), Hh(48, 20, 12, 3)], plates: [Hh(2, -6, 21, 0.9)],
        routes: [[p(-50, 29), p(-40, 24), p(-30, 19), p(-21, 14), p(-13, 9), p(-6, 4), p(0, 0), p(3, -4)]],   // грунтовка от подножия → на вершину
        trenches: [
          [p(-25, 0), p(-22, -3), p(-19, -2.5), p(-16, -6), p(-12, -9), p(-9, -8.5), p(-6, -12), p(-2, -15)],   // левый окоп по краю вершины (зигзаг)
          [p(8, -22), p(12, -21), p(15, -23), p(20, -22), p(24, -20)],   // дальний окоп
          [p(18, -9), p(22, -11), p(26, -10), p(29, -7)]   // правый окоп
        ],
        plazas: [Object.assign(q(4, -7), { r: 13 }), Object.assign(q(-14, -12), { r: 3.5 }), Object.assign(q(23, -15), { r: 3.5 })],   // [0] вершина; волны: у левого и правого окопов
        lm: Object.assign({ k: 'hill' }, q(-52, -34)),
        obs: [B('dugout', -21, -6.5, 5, 4, 1, 0.6), B('dugout', -7, -16, 5, 4, 1, 0.5), B('dugout', 26, -14, 5, 4, 1, -0.2),
          B('crates', 4, -5, 2.2, 1.2, 0, 0.2), B('crates', -18, 2, 2.2, 1.2, 0, 0.5), B('crates', 14, -14, 2.2, 1.2, 0, -0.3),
          B('tarpstack', -3, 11, 5, 3, 1, 0.05), B('camo', 11, 7, 8, 5.5, 1, 0.05), B('tent', 23, 3, 8, 5, 1, 0), B('mast', 31, 2, 1.6, 1.6, 1, 0),
          B('bags', 4, 3, 2.6, 0.9, 0, 0.1), B('bags', 33, -4, 2.6, 0.9, 0, -0.4),
          B('truck', -29, 11.5, 7, 2.6, 1, 0.45), B('crates', 17, 9, 2.2, 1.2, 0, 0.1), B('crates', 29, 7, 2.2, 1.2, 0, 0.3),
          Cc('barrels', 30, 6, 0.8, 0), Cc('barrels', 21, -8, 0.8, 0),
          Cc('rocks', -8, 21, 2.6, 1), Cc('rocks', 6, 18, 2.4, 1), Cc('rocks', 20, 22, 2.8, 1), Cc('rocks', -32, 26, 2.4, 1), Cc('rocks', -2, -2, 1.6, 1), Cc('rocks', 36, -10, 2.4, 1), Cc('rocks', -34, 6, 2.4, 1),
          Cc('orchard', -34, -8, 3.5, 1), Cc('orchard', -40, 14, 3.5, 1), Cc('orchard', -18, 30, 3.5, 1), Cc('orchard', 14, 32, 3.5, 1), Cc('orchard', 40, 6, 3.5, 1), Cc('orchard', 38, -22, 3.5, 1),
          Cc('orchard', 14, -32, 3.5, 1), Cc('orchard', -8, -30, 3.5, 1), Cc('orchard', -28, -24, 3.5, 1), Cc('orchard', -52, 0, 4, 1), Cc('orchard', 54, -6, 4, 1), Cc('orchard', 46, 30, 4, 1), Cc('orchard', -48, 36, 4, 1), Cc('orchard', 30, 34, 3.5, 1)],
        props: [bd(-11, 2, -15, -3), bd(-4, -1, -7, -6), bd(12, -6, 14, -11), bd(15, -4, 18, -8),
          pr('czech', -44, 18, 0.3), pr('czech', 36, 22, 0.8), pr('czech', 42, 14, 0.2), pr('czech', 30, 28, 1.1), pr('czech', -36, 30, 0.6),
          pr('lantern', -16, -1), pr('lantern', -3, -11), pr('lantern', 15, -19), pr('lantern', 9, 2), pr('lantern', 19, -6),
          pr('sacks', 7, 11), pr('drums', 27, 9)]
      };
    })(),
    // гл. 3, миссия 2: минное поле — тропа с флажками через огороженное поле, засада с флангов (дот, пулемёт под сетью), база на холме
    s3m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const SEG = (t, th, u0, v0, u1, v1, h) => { const L = Math.hypot(u1 - u0, v1 - v0); return B(t, (u0 + u1) / 2, (v0 + v1) / 2, r2(L + th), th, h == null ? 1 : h, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      const T = [[-58, 28], [-46, 24], [-36, 17], [-27, 15], [-18, 9], [-9, 11], [0, 4], [8, 6], [14, -2], [21, 0], [27, -9], [33, -14], [39, -20], [43, -24]];
      const props = [], seg = (u0, v0, u1, v1, da) => props.push(pr('ropefence', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(Math.hypot(u1 - u0, v1 - v0)) }));
      for (let i = 2; i < 11; i++) { const [au, av] = T[i], [bu, bv] = T[i + 1], L = Math.hypot(bu - au, bv - av), nu = -(bv - av) / L, nv = (bu - au) / L;
        for (const s of [-1, 1]) { const o = s * (5 + (i % 2) * 1.2); seg(au + nu * o, av + nv * o, bu + nu * o, bv + nv * o);
          if (i % 2 === 0) props.push(pr('minesign', r2((au + bu) / 2 + nu * (o + s * 0.3)), r2((av + bv) / 2 + nv * (o + s * 0.3)), r2(-Math.atan2(bv - av, bu - au) + (s > 0 ? Math.PI : 0)))); }
        for (const s of [-1, 1]) props.push(pr('wflag', r2(au + (bu - au) * (s > 0 ? 0.3 : 0.75) + nu * s * 1.7), r2(av + (bv - av) * (s > 0 ? 0.3 : 0.75) + nv * s * 1.7))); }
      return { W: 130, H: 84, look: { ground: ['#7a6e46', '#6e6440', '#857a50'], grass: '#8a7a40', road: '#6e5a44' }, softRoads: 1.5, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(52, -34, 22, 9), Hh(-30, -24, 18, 7), Hh(-42, -4, 14, 6), Hh(32, 24, 14, 6), Hh(-6, 30, 14, 4), Hh(10, -32, 14, 5)],
        routes: [T.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(3, 4), { r: 10 }), Object.assign(q(-25, 5), { r: 4 }), Object.assign(q(8, 16), { r: 4 }), Object.assign(q(44, -27), { r: 5 })],   // [0] середина поля; волны: дот слева, пулемёт справа, ворота базы
        lm: Object.assign({ k: 'base' }, q(58, -40)),
        obs: [B('pillbox', -26, 1, 5, 4, 1, 0.2), B('mgnest', 8.5, 17.5, 3.4, 3.4, 1, Math.PI + 0.3), B('camo', 10.5, 19.5, 6, 4.4, 1, 0.3), B('crates', -22, 0, 2.2, 1.2, 0, 0.4), B('crates', 12, 15, 2.2, 1.2, 0, -0.2),
          B('apcwreck', 17, 9, 7, 3, 1, 0.5), B('carwreck', -40, 8, 4.6, 2.2, 1, 1.0),
          SEG('basewall', 1, 30, -31, 40.5, -27.5), SEG('basewall', 1, 46.5, -25, 58, -20), SEG('basewall', 1, 58, -20, 62, -30), SEG('basewall', 1, 30, -31, 32, -40), B('wtower', 50, -31, 3, 3, 1, 0, { beam: q(40, -16) }), B('wtower', 33, -36, 3, 3, 1, 0),
          B('bags', 38.5, -24.5, 2.6, 0.9, 0, 0.4), B('bags', 48, -21.5, 2.6, 0.9, 0, 0.4),
          Cc('rocks', -34, 24, 2.6, 1), Cc('rocks', -16, 20, 2.4, 1), Cc('rocks', -30, 0, 2.6, 1), Cc('rocks', 2, 18, 2.4, 1), Cc('rocks', 4, 22, 2, 1), Cc('rocks', 24, 14, 2.6, 1), Cc('rocks', -50, 16, 2.8, 1), Cc('rocks', 22, -18, 2.4, 1), Cc('rocks', -12, -12, 2.2, 1), Cc('rocks', 30, 6, 2.2, 1),
          Cc('orchard', -36, -12, 3.5, 1), Cc('orchard', -48, 32, 3.5, 1), Cc('orchard', -20, 28, 3, 1), Cc('orchard', 20, 26, 3.5, 1), Cc('orchard', 40, 8, 3.5, 1), Cc('orchard', -4, -22, 3.5, 1), Cc('orchard', -56, -10, 4, 1), Cc('orchard', 60, 10, 4, 1),
          Cc('forest', -24, -34, 4, 1), Cc('forest', 16, -36, 4, 1), Cc('forest', 64, -6, 4, 1), Cc('forest', -64, 40, 4, 1)],
        props: props.concat([pr('crater', -4, -2, 0, { r: 2.2 }), pr('crater', 12, 0, 0, { r: 1.6 }), pr('crater', 20, -12, 0, { r: 2.4 }), pr('crater', -16, 2, 0, { r: 1.8 }), pr('crater', 2, 12, 0, { r: 2 }), pr('crater', 30, -6, 0, { r: 1.8 }), pr('crater', -30, 20, 0, { r: 1.6 }),
          pr('sacks', -24, -2), pr('drums', 44, -30)])
      };
    })(),
    // гл. 3, миссия 3: артиллерийская позиция (по картинке) — ночь, широкая вершина над скалами, серпантин снизу, три капонира с гаубицами,
    // ход сообщения, блиндаж, грузовик, навесы под сетью, радиопалатка с мачтой, прожектор. Кадр p(u, v): v > 0 — к зрителю (низ картинки)
    s3m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const ring = [];   // скалы по склону вокруг вершины (кроме серпантина спереди)
      for (let deg = 0; deg < 360; deg += 20) { const t = deg * Math.PI / 180, cu = Math.cos(t), cv = Math.sin(t); if (cv > 0.55 && cu > -0.45 && cu < 0.55) continue;
        ring.push(Cc('rocks', r2(30 * cu), r2(-4 + 24 * cv), r2(2.2 + (deg % 60) / 40), 1)); }
      const pines = []; for (let deg = 10; deg < 360; deg += 24) { const t = deg * Math.PI / 180, cu = Math.cos(t), cv = Math.sin(t); if (cv > 0.6 && cu > -0.4 && cu < 0.5) continue;
        pines.push(Cc('forest', r2(42 * cu), r2(-4 + 32 * cv), 4, 1)); }
      return { W: 130, H: 84, look: { ground: ['#4a5232', '#40482c', '#56553a'], grass: '#4a5628', road: '#6a5440' }, softRoads: 2.6, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(0, -4, 46, 8), Hh(-46, -30, 14, 5), Hh(46, -30, 14, 5), Hh(48, 26, 12, 4)], plates: [Hh(0, -5, 23, 2.2)],
        routes: [[p(-8, 44), p(-4, 38), p(2, 33), p(6, 28), p(3, 23), p(5, 18), p(7, 13), p(6, 8), p(4, 3)]],   // серпантин снизу → на вершину между капонирами
        trenches: [[p(-8, -3), p(-5, -6), p(-1, -5.5), p(2, -8), p(6, -7.5)]],   // ход сообщения между капонирами
        plazas: [Object.assign(q(1, -4), { r: 14 }), Object.assign(q(-14, -6), { r: 3 }), Object.assign(q(14, -1), { r: 3 }), Object.assign(q(-2, -17), { r: 3 })],   // [0] вершина; волны: у капониров и блиндажа
        lm: Object.assign({ k: 'hill' }, q(-50, -34)),
        obs: [B('gunpit', -14, -6, 9, 9, 1, 2.6), B('gunpit', -3, 6, 9, 9, 1, 3.0), B('gunpit', 14, -1, 9, 9, 1, 2.3),
          B('dugout', -3, -19, 7, 5, 1, 0), B('truck', -15, -19, 7, 2.6, 1, 0.15), B('camo', 6, -17, 6, 4.4, 1, 0.1), B('tent', 16, -15, 7, 4.6, 1, -0.1), B('mast', 20, -19, 1.4, 1.4, 1, 0),
          B('camo', -16, 6, 6, 4.4, 1, 0.1), B('slight', 24, -10, 1.4, 1.4, 1, 0, { beam: q(48, -4) }),
          B('crates', 21, -12, 2.2, 1.2, 0, 0.3), B('crates', -8, -16, 2.2, 1.2, 0, 0.1), B('crates', 9, 9, 2.2, 1.2, 0, 0.4), B('crates', -20, -14, 2.2, 1.2, 0, -0.2), B('crates', 3, -14, 2.2, 1.2, 0, 0),
          Cc('barrels', -11, -21, 0.9, 0), Cc('barrels', 12, -20, 0.8, 0)].concat(ring, pines),
        props: [pr('lantern', -9, -2), pr('lantern', 2, 1), pr('lantern', 9, -5), pr('lantern', -3, -14), pr('lantern', 9, 13), pr('lantern', -19, 2), pr('lantern', 19, -6),
          pr('sacks', -6, -12), pr('drums', 22, -15), pr('czech', -24, 18, 0.4), pr('czech', 22, 20, 0.9)]
      };
    })(),
    // гл. 3, миссия 4: склад боеприпасов (по картинке) — ночь, база в ельнике за сетчатым забором, КПП со шлагбаумом, арочный ангар,
    // обвалованные хранилища, штабели под сетями, грузовик, погрузчик, вышки с прожекторами. Кадр p(u, v): v > 0 — к зрителю
    s3m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const F = (a, b) => [p(...a), p(...b)];
      const trees = [[-44, -8], [-46, 10], [-42, 26], [-34, 42], [-52, -26], [-40, -38], [-20, -42], [0, -40], [20, -38], [40, -36], [50, -16], [48, 4], [44, 20], [30, 28], [56, 30], [-58, 36], [14, 34], [-6, 36]];
      return { W: 130, H: 84, look: { ground: ['#4a4e36', '#424630', '#55553e'], grass: '#46522a', road: '#6a5a46' }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-18, -22, 16, 2.5), Hh(-50, 30, 14, 4), Hh(50, 28, 12, 4)],
        routes: [[p(-40, 38), p(-30, 31), p(-19, 24), p(-9, 18), p(0, 12), p(2, 5), p(3, -1)]],   // грунтовка снизу слева → ворота КПП → двор
        fences: [F([-36, -4], [-9, 11.5]), F([11, 11.5], [36, 2]), F([36, 2], [38, -26]), F([38, -26], [-24, -32]), F([-24, -32], [-36, -4])],
        plazas: [Object.assign(q(3, -5), { r: 14 }), Object.assign(q(6, -11), { r: 3 }), Object.assign(q(-15, -12), { r: 3 }), Object.assign(q(26, -6), { r: 3 })],   // [0] двор; волны: у ангара, у хранилищ, у караулки
        lm: Object.assign({ k: 'base' }, q(-10, -46)),
        obs: [B('qhangar', 16, -14, 15, 22, 1, -0.1), B('igloo', -22, -12, 7, 9, 1, 0.55), B('igloo', -8, -24, 7, 9, 1, 0.55),
          B('booth', -6.5, 13, 3, 2.6, 1, 0.3), B('bags', -4, 16, 2.6, 0.9, 0, 0.3), B('bags', 13, 14.5, 2.6, 0.9, 0, -0.3),
          B('truck', 9, -6, 7, 2.6, 1, -0.1), B('camo', -12, -1, 7, 5, 1, 0.1), B('camo', -22, 4, 6, 4.4, 1, 0.4), B('camo', 13, 4, 7, 5, 1, -0.1), B('tarpstack', 22, 6, 5, 3, 1, -0.2),
          B('crates', -2, -12, 2.2, 1.2, 0, 0.3), B('crates', -16, -4, 2.2, 1.2, 0, 0.6), B('crates', 26, 2, 2.2, 1.2, 0, -0.2), B('crates', 8, -20, 2.2, 1.2, 0, 0.1), B('crates', -28, -6, 2.2, 1.2, 0, 0.5),
          B('wtower', -30, -24, 3, 3, 1, 0, { beam: q(-2, -42) }), B('wtower', 33, 3, 3, 3, 1, 0, { beam: q(50, 14) }), B('cabin', 28, -14, 5, 4, 1, -0.75), B('mast', 30, -20, 1.4, 1.4, 1, 0),
          Cc('barrels', -26, 0, 0.9, 0), Cc('barrels', -4, -18, 0.8, 0), Cc('barrels', -10, 6, 0.8, 0),
          Cc('rocks', -22, 18, 2.4, 1), Cc('rocks', -34, 14, 2.2, 1), Cc('rocks', 26, 18, 2.6, 1), Cc('rocks', 8, 26, 2.2, 1), Cc('rocks', -12, 30, 2.4, 1), Cc('rocks', 40, 12, 2.2, 1)]
          .concat(trees.map(([u, v]) => Cc('forest', u, v, 4, 1))),
        props: [pr('barrier', 1.5, 12, 0, { up: 1 }), pr('forklift', 20, -3, 0.9), pr('shells', 7, -9, 0.2), pr('shells', 9, -7, 0.4), pr('shells', 24, -2, 0.1),
          pr('czech', -12, 17, 0.4), pr('czech', -16, 20, 1.1), pr('czech', 16, 17, 0.8), pr('czech', 20, 20, 0.3),
          pr('lantern', -2.5, 10.5), pr('lantern', 9, 10.5), pr('lantern', 2, -12), pr('lantern', -14, -6), pr('lantern', 20, -8), pr('lantern', -2, -24), pr('lantern', 30, -10),
          pr('drums', -24, -2), pr('sacks', -8, -14)]
      };
    })(),
    // гл. 3, миссия 5: узел обороны (по картинке) — РЛС на вершине, доты и траншеи, противотанковый ров с проходом, надолбы, колючка, бункер, БТР в окопе.
    // Кадр p(u, v): v > 0 — к зрителю
    s3m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const props = [], wireRow = (u0, u1, v0, v1) => { const N = Math.max(1, Math.round(Math.abs(u1 - u0) / 6)); for (let k = 0; k < N; k++) { const a0 = u0 + (u1 - u0) * k / N, a1 = u0 + (u1 - u0) * (k + 1) / N, b0 = v0 + (v1 - v0) * k / N, b1 = v0 + (v1 - v0) * (k + 1) / N;
        props.push(pr('wire', r2((a0 + a1) / 2), r2((b0 + b1) / 2), r2(-Math.atan2(b1 - b0, a1 - a0)), { w: r2(Math.hypot(a1 - a0, b1 - b0)) })); } };
      wireRow(-44, -7, 6, 5.5); wireRow(10, 44, 4.5, 2); wireRow(-40, -8, 2, 1); wireRow(12, 40, 1, -1);
      for (let row = 0; row < 3; row++) for (let u = -44 + (row % 2) * 1.6; u <= 44; u += 3.2) { if (u > -6 && u < 9) continue; props.push(pr('teeth', r2(u), r2(15 + row * 3 - u * 0.04), 0.2 * (row - 1))); }
      return { W: 130, H: 84, look: { ground: ['#6a6644', '#5e5c3c', '#78704a'], grass: '#7a7034', road: '#6e5c46' }, softRoads: 2.8, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(6, -18, 48, 9), Hh(-48, 30, 12, 3), Hh(46, 32, 12, 3)], plates: [Hh(10, -24, 13, 1.2)],
        routes: [[p(-12, 44), p(-8, 36), p(-4, 28), p(-1, 20), p(1.5, 13), p(4, 8), p(9, 3), p(14, -2), p(18, -7), p(15, -13), p(11, -18)]],   // разбитая дорога снизу → проход в надолбах и рву → к бункеру → на вершину
        ditches: [[p(-46, 10), p(-30, 11), p(-14, 10.5), p(-5, 10)], [p(9, 9), p(20, 8), p(34, 6.5), p(46, 4.5)]],
        trenches: [[p(-28, -12), p(-24, -8), p(-19, -10), p(-15, -5), p(-10, -6)], [p(-22, -22), p(-16, -20), p(-10, -24), p(-4, -22)]],
        plazas: [Object.assign(q(10, -19), { r: 11 }), Object.assign(q(-12, -2), { r: 3 }), Object.assign(q(22, 1), { r: 3 }), Object.assign(q(2, -9), { r: 3 })],   // [0] вершина; волны: дот, бункер, БТР
        lm: Object.assign({ k: 'hill' }, q(-50, -36)),
        obs: [B('radarst', 12, -28, 10, 10, 1, 0), B('kung', -2, -27, 6.5, 2.6, 1, -0.2), B('kung', 26, -27, 6.5, 2.6, 1, 0.4), B('crates', 3, -31, 2.2, 1.2, 0, 0.2), B('crates', 22, -22, 2.2, 1.2, 0, 0.5),
          B('mast', -6, -32, 1.4, 1.4, 1, 0), B('mast', 30, -33, 1.4, 1.4, 1, 0), Cc('barrels', 19, -22, 0.8, 0),
          B('pillbox', -30, -17, 5, 4, 1, 0.3), B('pillbox', -12, -10, 5, 4, 1, 0.1), B('pillbox', -8, 1, 5, 4, 1, 0), B('pillbox', 36, -19, 5, 4, 1, -0.3),
          B('apcpit', 2, -3, 9, 7, 1, 0), B('igloo', 27, -3, 8, 9, 1, -0.4), B('mgnest', 33, 0, 3.6, 3.6, 1, 0.3), B('crates', 22, -8, 2.2, 1.2, 0, 0.2),
          Cc('rocks', -30, 30, 2.8, 1), Cc('rocks', -20, 37, 2.4, 1), Cc('rocks', 10, 40, 2.6, 1), Cc('rocks', 30, 34, 2.4, 1), Cc('rocks', -40, 20, 2.2, 1), Cc('rocks', 40, 22, 2.4, 1),
          Cc('orchard', -44, 28, 3.5, 1), Cc('orchard', -50, 14, 3.5, 1), Cc('orchard', 50, 14, 3.5, 1), Cc('orchard', -36, 40, 3.5, 1)],
        props: props.concat([pr('lantern', 6, 2), pr('lantern', 20, -10), pr('drums', -2, -24), pr('sacks', -6, -4), pr('shells', 6, -8, 0.3)])
      };
    })(),
    // гл. 3, миссия 6: форт «Серп» (по картинке) — закат, полукольцо вала с бастионами, ворота с башнями, двор с казармой и техникой, стальная стена сзади.
    // Кадр p(u, v): v > 0 — к зрителю. Объект B(…, da): местная +z смотрит в сторону угла t = π/2 − da (t = 90° — к зрителю)
    s3m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 3) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const FU = 0, FV = -10, FR = 22, D = Math.PI / 180, ring = [];
      const arc = (t0, t1) => { const N = Math.round((t1 - t0) * D * FR / 4); for (let k = 0; k < N; k++) { const t = (t0 + (t1 - t0) * (k + 0.5) / N) * D, L = 2 * FR * Math.sin((t1 - t0) * D / N / 2);
        ring.push(B('rampart', r2(FU + FR * Math.cos(t)), r2(FV + FR * Math.sin(t)), r2(L + 0.4), 4, 1, r2(Math.PI / 2 - t))); } };
      arc(-40, 70); arc(110, 220);
      const at = (t, rr = FR) => [r2(FU + rr * Math.cos(t * D)), r2(FV + rr * Math.sin(t * D))];
      for (const t of [-40, 15, 165, 220]) { const [u, v] = at(t); ring.push(B('bastion', u, v, 7, 7, 1, r2(Math.PI / 2 - t * D))); }
      const gv = r2(FV + Math.sqrt(FR * FR - 5.4 * 5.4));
      ring.push(B('gtower', -5.4, gv, 4.4, 4.4, 1, 0), B('gtower', 5.4, gv, 4.4, 4.4, 1, 0));
      const back = []; for (let u = -112; u <= 112; u += 8) back.push(B(u % 32 === 0 ? 'bwtower' : 'bigwall', u, -60, u % 32 === 0 ? 5 : 8.1, u % 32 === 0 ? 5 : 2, 1, 0));   // стальная стена далеко сзади, во всю ширину (за краем карты)
      const pines = []; for (let deg = 5; deg < 360; deg += 13) { const t = deg * D, rr = 33 + (deg % 3) * 3, u = r2(FU + rr * Math.cos(t)), v = r2(FV + 0.85 * rr * Math.sin(t));
        if (Math.sin(t) > 0.55 && Math.abs(Math.cos(t)) < 0.42) continue; if (v < -36 || !inMap(u, v)) continue; pines.push(Cc('forest', u, v, 3.5, 1)); }
      const props = [], wireRow = (u0, u1, v0, v1) => { const N = Math.max(1, Math.round(Math.abs(u1 - u0) / 6)); for (let k = 0; k < N; k++) { const a0 = u0 + (u1 - u0) * k / N, a1 = u0 + (u1 - u0) * (k + 1) / N, b0 = v0 + (v1 - v0) * k / N, b1 = v0 + (v1 - v0) * (k + 1) / N;
        props.push(pr('wire', r2((a0 + a1) / 2), r2((b0 + b1) / 2), r2(-Math.atan2(b1 - b0, a1 - a0)), { w: r2(Math.hypot(a1 - a0, b1 - b0)) })); } };
      wireRow(-22, -5, 13, 15.5); wireRow(5, 22, 15.5, 13);
      return { W: 130, H: 84, look: { ground: ['#6a6040', '#5e5636', '#7a6c48'], grass: '#7a6a30', road: '#7a6046' }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(0, -10, 42, 6.5), Hh(-50, 30, 12, 3), Hh(48, 30, 12, 3)], plates: [Hh(0, -10, 25, 1.5)],
        routes: [[p(-7, 44), p(-4, 37), p(-1, 30), p(1.5, 24), p(1, 18), p(0, 13), p(0, 6), p(0, -2)]],   // дорога снизу → ворота → двор
        plazas: [Object.assign(q(0, -9), { r: 14 }), Object.assign(q(-12, -4), { r: 3 }), Object.assign(q(12, -3), { r: 3 }), Object.assign(q(0, -17), { r: 3 })],   // [0] двор; волны
        lm: Object.assign({ k: 'hill' }, q(-52, -30)), backWall: Object.assign(q(0, -61.5), { nx: -0.78, nz: 0.62 }),
        obs: ring.concat(back, pines, [
          B('barracks', -6, -24, 15, 6.5, 1, 0), B('warehouse', 9, -24, 10, 7, 1, 0), B('hq', 15, -12, 7, 6, 1, -0.6),
          B('truck', -11, -13, 7, 2.6, 1, 0.5), B('truck', -7, -16, 7, 2.6, 1, 0.5), B('apc', 8, -7, 6.5, 2.7, 1, -0.3), B('aapit', 10, 1, 6, 6, 1, 0),
          B('camo', -14, -5, 6, 4.4, 1, 0.3), B('tent', -11, 2, 6, 4.4, 1, 0.2), B('tent', 16, -4, 5, 4, 1, -0.7),
          B('crates', -15, -11, 2.2, 1.2, 0, 0.4), B('crates', 4, -16, 2.2, 1.2, 0, 0), B('crates', 14, -18, 2.2, 1.2, 0, 0.2), B('crates', -4, -10, 2.2, 1.2, 0, 0.9), Cc('barrels', 17, -9, 0.8, 0),
          Cc('rocks', -24, 24, 3.4, 1), Cc('rocks', -14, 34, 2.8, 1), Cc('rocks', 16, 26, 3.6, 1), Cc('rocks', 26, 20, 2.8, 1), Cc('rocks', 12, 38, 2.6, 1), Cc('rocks', -32, 14, 2.6, 1), Cc('rocks', 34, 8, 2.6, 1)]),
        props: props.concat([pr('flag', 0, -9), pr('fgate', 0, gv, 0, { w: 6.4 }), pr('czech', -8, 17, 0.3), pr('czech', -12, 18, 0.9), pr('czech', 8, 17, -0.4), pr('czech', 12, 18.5, 0.6), pr('czech', -4, 19, 0.2), pr('czech', 5, 20, 1.1),
          pr('lantern', -3, 9), pr('lantern', 3, 9), pr('lantern', -8, -8), pr('lantern', 8, -13), pr('lantern', -2, -20), pr('lantern', 12, -20), pr('sacks', -6, 5), pr('drums', 18, -14), pr('shells', 13, 5, 0.3)])
      };
    })(),
    // гл. 4, миссия 1: завод № 4 (по картинке) — цех с будкой охраны над воротами, козловой кран, рельсы с думпкарами, штабели металла, проходная, забор с проломом.
    // Кадр p(u, v): v > 0 — к зрителю
    s4m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const fence = [], props = [];
      for (let u = -70; u <= 70; u += 6) { if (u > -1 && u < 11) continue; if (u > -36 && u < -24) continue; if (inMap(u, 30)) fence.push(B('pfence', u, 30, 6.05, 0.4, 1, 0)); }   // забор по низу: пролом под дорогу, разрыв под проходную
      for (let u = -70; u <= 70; u += 10) if (inMap(u, -7, -4)) props.push(pr('rails', u, -7, 0, { w: 10.1 }));   // ж/д ветка через двор (кусками — по рельефу)
      const trees = []; for (const [u, v] of [[40, 34], [46, 26], [52, 36], [-46, 36], [-56, 26], [30, 40], [-12, 40], [58, 14], [-62, 8], [-58, -24], [56, -10], [44, -34], [-20, -44], [8, -46]]) if (inMap(u, v, 3)) trees.push(Cc('orchard', u, v, 3.2, 1));
      return { W: 130, H: 84, look: { ground: ['#6e6a5e', '#625e54', '#77726a'], grass: '#7a7a3a', road: '#6a645a' }, softRoads: 2.4, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-56, -36, 14, 3), Hh(54, -38, 12, 3)], plates: [],
        routes: [[p(5, 44), p(5, 37), p(5, 30), p(4, 22), p(1, 14), p(4, 5), p(9, -2)]],   // через пролом в заборе → по двору → к воротам цеха
        plazas: [Object.assign(q(2, 4), { r: 13 }), Object.assign(q(-20, 0), { r: 3 }), Object.assign(q(24, 0), { r: 3 }), Object.assign(q(14, -11), { r: 3 })],
        lm: Object.assign({ k: 'chimney' }, q(-44, -44)),
        obs: fence.concat(trees, [
          B('workshop', 16, -23, 46, 16, 1, 0), B('kpp', -36, 24, 9, 6, 1, 0),
          B('dumpcars', -4, -7, 22, 3, 1, 0), B('gleg', -45, -15, 1.6, 6, 1, 0), B('gleg', -23, -15, 1.6, 6, 1, 0),
          B('steelstack', -38, -18, 6.5, 3, 0, 0), B('steelstack', -30, -13, 6.5, 3, 0, 0.1), B('steelstack', -34, -22, 6, 3, 0, -0.05),
          B('pipestack', -48, -2, 8, 4, 1, 0.15), B('pipestack', -40, 4, 7, 3.4, 1, 0.1), B('steelstack', 14, 9, 7, 3.6, 0, 0.05), B('pipestack', 22, 11, 7, 3.2, 1, 0),
          B('cont', 34, 8, 6.1, 4.9, 1, 0.1, { s: 1 }), B('cont', 35, 15, 6.1, 2.44, 1, 0.1), B('cont', 40, 2, 6.1, 2.44, 1, 0.5),
          B('landmark', -46, -38, 6, 6, 1, 0, { lm: 'chimney' }), B('landmark', -36, -42, 6, 6, 1, 0, { lm: 'chimney' }), B('pipes', -6, -38, 26, 3, 1, 0),
          Cc('barrels', 20, 2, 0.9, 0), Cc('barrels', -18, 26, 0.8, 0), B('crates', 26, 3, 2.2, 1.2, 0, 0.1), B('crates', 29, -3, 2.2, 1.2, 0, 0.3), B('crates', -14, -12, 2.2, 1.2, 0, 0), Cc('tires', -12, 27, 0.8, 0)]),
        props: props.concat([pr('lot', 0, -2, 0, { w: 96, d: 44 }), pr('gantry', -34, -15, 0, { w: 22 }), pr('turnstile', -28, 24, 0),
          pr('rubble', -1, 30, 0.3), pr('rubble', 12, 30, -0.4), pr('lamp', -20, 18), pr('lamp', 18, 16), pr('lamp', -6, -12), pr('lamp', 30, -12), pr('drums', 8, 18), pr('sacks', -10, 20)])
      };
    })(),
    // гл. 4, миссия 2: бронепоезд (по картинке) — два пути по диагонали, бронепоезд у переезда, будка стрелочника, контактная сеть, водокачка, ворота в стене.
    // Кадр p(u, v): v > 0 — к зрителю. Путь: T(s, off) — точка на оси между путями (s вдоль, off к зрителю)
    s4m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const PH = 0.5, cs = Math.cos(PH), sn = Math.sin(PH), DA = -PH, T = (s, off) => [r2(12 + s * cs - off * sn), r2(4 + s * sn + off * cs)];
      const TB = (t, s, off, w, d, h, ex) => { const [u, v] = T(s, off); return B(t, u, v, w, d, h, DA, ex); }, TP = (k, s, off, ex, da = DA) => { const [u, v] = T(s, off); return pr(k, u, v, da, ex); };
      const props = [], obs = [];
      for (let s = -110; s <= 90; s += 10) for (const off of [-2.2, 2.2]) { const [u, v] = T(s, off), [x, z] = p(u, v); if (z > -45 && x > -20 && x < 150 && z < 60) props.push(TP('rails', s, off, { w: 10.1 })); }
      for (let s = -60; s <= 60; s += 20) { const [u, v] = T(s, -5.6); if (inMap(u, v, 2)) props.push(TP('catpole', s, -5.6, { arm: 7.8 })); }
      // бронепоезд на дальнем пути: локомотив передом к переезду
      obs.push(TB('armloco', 5, -2.2, 14, 3.2, 1), TB('armplat', -8.5, -2.2, 11, 3.2, 1), TB('dumpcars', -23, -2.2, 16, 3.1, 1), TB('flatcar', -37, -2.2, 11, 3.1, 1));
      // стальная стена вдоль заднего (z = −44) края карты, ворота там, где в неё уходят пути
      const gx = r2(p(...T(-56.5, 0))[0]);
      for (let x = -40; x <= 190; x += 8) { if (Math.abs(x - gx) < 9) continue; obs.push({ t: (x % 32 === 0) ? 'bwtower' : 'bigwall', x, z: -46, w: (x % 32 === 0) ? 5 : 8.1, d: 2, a: 0, h: 1 }); }
      { const xs = obs.filter(o => o.z === -46 && o.t !== 'wgate').map(o => o.x), xl = Math.max(...xs.filter(x => x < gx)), xr = Math.min(...xs.filter(x => x > gx)); obs.push({ t: 'wgate', x: r2((xl + xr) / 2), z: -46, w: r2(xr - xl - 8 + 0.3), d: 2.4, a: 0, h: 1 }); }   // ворота точно в пролом между секциями
      const trees = []; for (const [u, v] of [[-40, 30], [-48, 20], [-30, 40], [36, 40], [50, 32], [58, 20], [-56, 2], [52, -8], [30, -22], [44, -16], [-6, -22], [8, -30]]) if (inMap(u, v, 3)) trees.push(Cc('orchard', u, v, 3.2, 1));
      const [nbU, nbV] = T(13, 5.2), [fbU, fbV] = T(19, -5.6);
      return { W: 130, H: 84, look: { ground: ['#6e6a48', '#625e40', '#77704e'], grass: '#7a7a34', road: '#7a6448' }, softRoads: 3, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-46, 34, 12, 2.5), Hh(52, 36, 12, 2.5)], plates: [],
        backWall: { x: gx, z: -45.5, nx: 0, nz: 1, depth: 7 },
        routes: [[p(-6, 44), p(-2, 37), p(4, 31), p(10, 25), p(15, 20), p(18, 16.5)]],   // грунтовка снизу к переезду (не на рельсы)
        plazas: [Object.assign(q(10, 18), { r: 10 }), Object.assign(q(-14, 8), { r: 3 }), Object.assign(q(32, 22), { r: 3 }), Object.assign(q(2, 12), { r: 3 })],
        lm: Object.assign({ k: 'watertower' }, q(44, 2)),
        obs: obs.concat(trees, [
          B('landmark', 44, 2, 6, 6, 1, 0, { lm: 'watertower' }), B('booth', 8, 13, 4, 3.4, 1, DA), B('kpp', -34, 22, 10, 7, 1, -0.2), B('kpp', 22, -12, 7, 6, 1, 0.05),
          B('sleepers', -16, 6, 6, 3, 0, DA), B('sleepers', -22, 2, 6, 3, 0, DA), B('sleepers', -10, 0, 6, 3, 0, DA), B('cblocks', 40, 34, 7, 5, 0, 0.3), B('cblocks', 54, 12, 6, 4, 0, -0.2),
          Cc('barrels', -27, 26, 0.8, 0), B('crates', -28, 30, 2.2, 1.2, 0, 0.1), Cc('rocks', -50, 40, 2.4, 1), Cc('rocks', 20, 42, 2.2, 1)]),
        props: props.concat([TP('xing', 14.5, 0, { w: 7, dd: 9.4 }), pr('barrier', nbU, nbV, DA, { up: 1 }), pr('barrier', fbU, fbV, DA + Math.PI),
          TP('semaphore', 12, -5, {}), TP('semaphore', -40, 5.2, {}), pr('gravel', -4, 6), pr('gravel', -28, -4), pr('gravel', 30, 26),
          pr('lamp', 4, 20), pr('lamp', 26, 28), pr('drums', 26, -6), pr('sacks', 30, 30)])
      };
    })(),
    // гл. 4, миссия 3: литейный цех (по картинке) — цех без крыши: стены, печи, кран с ковшом, желоба расплава, формы, слитки, контора, ворота снизу.
    // Кадр p(u, v): v > 0 — к зрителю
    s4m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const walls = [], seg = (u0, v0, u1, v1, hh, ex) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; walls.push(B('hallwall', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.05 + (k === 0 || k === N - 1 ? 0.8 : 0)), 0.8, 1, da, Object.assign({ hh }, ex || {}))); } };
      seg(-36, 18, -7, 18, 4.5); seg(7, 18, 36, 18, 4.5); seg(-36, -32, 36, -32, 13, { win: 1 }); seg(-36, 18, -36, -32, 11, { win: 1, rail: 1 }); seg(36, -32, 36, 18, 11, { win: 1, rail: 1 });
      const props = [], tr = (u0, v0, u1, v1) => props.push(pr('trough', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(Math.hypot(u1 - u0, v1 - v0) + 1) }));
      tr(0, -23, 0, -16); tr(16, -23, 16, -16); tr(0, -16, 16, -16); tr(16, -16, 24, -16);
      for (let v = -12; v <= 18; v += 10) props.push(pr('rails', 9, v, -Math.PI / 2, { w: 10.1 }));
      const trees = []; for (const [u, v] of [[-44, 26], [-52, 10], [46, 26], [52, 8], [-30, 38], [32, 40], [-48, -20], [50, -24]]) if (inMap(u, v, 3)) trees.push(Cc('orchard', u, v, 3.2, 1));
      return { W: 130, H: 84, look: { ground: ['#4e4a44', '#46423c', '#58524a'], grass: '#5a5a34', road: '#5a524a' }, softRoads: 2.6, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        gate: Object.assign(q(0, 18), { w: 13.6, a: A1, st: 'steel' }),   // стальные ворота цеха — их ломают, враги внутри ждут
        routes: [[p(-2, 44), p(-1, 35), p(0, 26), p(0, 18), p(0, 10), p(-2, 4)]],   // снаружи → в ворота → в цех
        plazas: [Object.assign(q(-1, 6), { r: 6 }), Object.assign(q(-12, -6), { r: 3 }), Object.assign(q(14, -9), { r: 3 }), Object.assign(q(26, 2), { r: 3 })],
        lm: Object.assign({ k: 'chimney' }, q(-50, -40)),
        obs: walls.concat(trees, [
          B('furnace', 0, -27, 8, 7, 1, 0), B('furnace', 16, -27, 8, 7, 1, 0), B('pipes', -18, -29, 18, 2.5, 1, 0),
          B('molds', -18, -18, 7, 3, 0, 0), B('molds', -6, -18, 7, 3, 0, 0, { hot: 1 }), B('molds', -18, -10, 7, 3, 0, 0), B('molds', -6, -10, 7, 3, 0, 0, { hot: 1 }), B('molds', -18, -2, 7, 3, 0, 0), B('molds', -8, -2, 7, 3, 0, 0),
          B('molds', 5, -7, 6, 3, 0, 0, { hot: 1 }), B('molds', 4, 1, 6, 3, 0, 0, { hot: 1 }),
          B('ingots', 22, -3, 8, 9, 0, 0, { hot: 1 }), B('ingots', 22, 9, 7, 6, 0, 0), B('dumpcars', 9, 7, 4.6, 2.2, 1, -Math.PI / 2), B('dumpcars', 30, 10, 4.6, 2.2, 1, -Math.PI / 2), B('dumpcars', 28, -16, 5, 3, 1, 0),
          B('office2', -31, -7, 13, 6, 1, Math.PI / 2), B('moldrack', -27, 12, 9, 2.6, 1, 0), B('crates', -24, -14, 2.2, 1.2, 0, 0.1), B('crates', -27, 2, 2.2, 1.2, 0, 1.6), Cc('barrels', -30, 8, 0.8, 0), Cc('barrels', 32, -26, 0.8, 0)]),
        props: props.concat([pr('lot', 0, -7, 0, { w: 72, d: 50 }), pr('ohcrane', 0, -20, 0, { w: 72.4, hh: 11.2 }), pr('slag', 30, -22), pr('slag', 31, -8), pr('slag', 26, -28),
          pr('lamp', -9, 21), pr('lamp', 9, 21), pr('lamp', -20, 6), pr('lamp', 16, 12), pr('lamp', -28, -24)])
      };
    })(),
    // гл. 4, миссия 4: дамба (по картинке) — дамба ГЭС поперёк долины, водосбросы, бурная река, машинный зал, трансформаторы, водохранилище за дамбой.
    // Кадр p(u, v): v > 0 — к зрителю
    s4m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const dam = []; for (let u = -76; u <= 76; u += 8) { const sp = u >= -8 && u <= 8, ex = { spill: sp ? 1 : 0, crane: u === 0 ? 1 : 0, booth: u === 16 ? 1 : 0 }; dam.push(B('damwall', u, -15, 8.05, 8, 1, 0, ex)); }
      const pines = [], rocks = []; const Rr = (u, v, r) => rocks.push(Cc('rocks', u, v, r, 1));
      for (const [u, v] of [[-44, 30], [-50, 16], [-42, 4], [-52, -4], [-36, 40], [-14, 40], [-6, 30], [44, 30], [54, 20], [40, 40], [58, 4], [-58, 28]]) if (inMap(u, v, 3)) pines.push(Cc('forest', u, v, 3.6, 1));
      for (const [u, v, r] of [[-12, 26, 2.6], [-8, 16, 2.2], [-18, 34, 2.8], [-2, 40, 2.4], [26, 18, 2.6], [32, 26, 2.4], [40, 18, 2.8], [-36, 22, 2.4], [-40, 10, 2.2], [24, 40, 2.6]]) Rr(u, v, r);
      return { W: 130, H: 84, look: { ground: ['#3e4636', '#363e2e', '#46483a'], grass: '#3e4a2a', road: '#5a4c3e', granite: 1 }, softRoads: 2.2, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, rocky: 1,
        hills: [Hh(-46, 22, 16, 4), Hh(48, 26, 16, 4), Hh(-56, -2, 12, 5), Hh(58, -4, 12, 5)], plates: [Hh(0, -47, 26, -5), Hh(-40, -46, 24, -5), Hh(40, -46, 24, -5), Hh(-76, -46, 22, -5), Hh(76, -46, 22, -5)],
        river: { src: 1, pts: [p(1, -11), p(2, -4), p(5, 4), p(9, 12), p(14, 20), p(20, 28), p(27, 36), p(33, 46)], w: 14, rapid: 1 },
        fences: [[p(-30, -10), p(-32, 2)], [p(-32, 2), p(-36, 14)], [p(-36, 14), p(-40, 26)]],
        routes: [[p(-24, 44), p(-26, 35), p(-28, 26), p(-27, 16), p(-24, 7), p(-18, 1)]],   // тропа левого берега → к подножию дамбы
        plazas: [Object.assign(q(-14, -2), { r: 7 }), Object.assign(q(-22, -8), { r: 3 }), Object.assign(q(-6, -6), { r: 3 }), Object.assign(q(-10, 10), { r: 3 })],
        lm: Object.assign({ k: 'dam' }, q(0, -50)),
        obs: dam.concat(pines, rocks, [
          B('powerhouse', 24, -5, 20, 12, 1, 0), B('tyard', 44, 2, 14, 10, 1, -0.1), B('landmark', 54, -8, 5, 5, 1, 0, { lm: 'pylon' }),
          B('wtower', 40, -24, 3.4, 3.4, 1, 0, { beam: q(90, -10) }), B('wtower', -36, -6, 3.4, 3.4, 1, 0, { beam: q(-80, 50) }), B('booth', -24, -7.5, 4, 3.4, 1, 0),
          B('bags', -30, 0, 3, 1.2, 0, -1.3), B('bags', -20, -3, 3, 1.2, 0, 0.1), B('crates', -14, -8, 2.2, 1.2, 0, 0.2), Cc('barrels', -28, -6, 0.8, 0), B('crates', 18, 4, 2.2, 1.2, 0, 0), Cc('barrels', 32, 4, 0.8, 0)]),
        props: [pr('lake', 0, -46, 0, { w: 190, d: 44, yo: 3.6 }), pr('lantern', -27, 4), pr('lantern', -30, 18), pr('lantern', -16, -6), pr('lantern', 30, 3), pr('sacks', -26, 10), pr('drums', 16, 2)]
      };
    })(),
    // гл. 4, миссия 5: командный бункер (по картинке) — холм с порталом и пандусом между стенами, траншеи, ДОТ, гнёзда, капониры, КПП, дорога из плит.
    // Кадр p(u, v): v > 0 — к зрителю. Пандус (u −7…7, v −12…5) свободен от холмов — холмы стоят вокруг
    s4m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const props = [], wireRow = (u0, u1, v0, v1) => { const N = Math.max(1, Math.round(Math.abs(u1 - u0) / 6)); for (let k = 0; k < N; k++) { const a0 = u0 + (u1 - u0) * k / N, a1 = u0 + (u1 - u0) * (k + 1) / N, b0 = v0 + (v1 - v0) * k / N, b1 = v0 + (v1 - v0) * (k + 1) / N;
        props.push(pr('wire', r2((a0 + a1) / 2), r2((b0 + b1) / 2), r2(-Math.atan2(b1 - b0, a1 - a0)), { w: r2(Math.hypot(a1 - a0, b1 - b0)) })); } };
      wireRow(-40, -12, 16, 13); wireRow(14, 44, 12, 8); wireRow(20, 46, -2, -8);
      const walls = []; for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const v = -10 + k * 4; walls.push(B('rwall', s * 7.4, v, 4.05, 1, 1, -Math.PI / 2 * s, { hh: r2(4.2 - k * 0.9) })); }   // подпорные стены пандуса (+z — внутрь)
      const pines = []; for (const [u, v] of [[-46, 30], [-54, 16], [-40, 40], [-20, 42], [24, 42], [40, 34], [52, 24], [-58, -6], [-50, -26], [48, -30], [30, -40], [-28, -42]]) if (inMap(u, v, 3)) pines.push(Cc('forest', u, v, 3.6, 1));
      return { W: 130, H: 84, look: { ground: ['#56603e', '#4c5636', '#626648'], grass: '#5a6a30', road: '#6a6860' }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-4, -36, 24, 10), Hh(-22, -22, 16, 7), Hh(16, -25, 14, 7), Hh(0, -24, 11, 8), Hh(-14, -6, 7.5, 4), Hh(14, -6, 7.5, 4), Hh(-12, -14, 7, 5), Hh(12, -14, 7, 5)], plates: [],
        trenches: [[p(-38, -6), p(-34, -2), p(-30, -5), p(-26, 0), p(-22, -2), p(-18, 3)], [p(-40, 8), p(-34, 6)]],
        routes: [[p(-6, 44), p(-3, 33), p(1, 22), p(2, 12), p(1, 2), p(0, -6)]],   // дорога из плит → КПП → пандус к гермодверям
        plazas: [Object.assign(q(0, -4), { r: 5 }), Object.assign(q(-16, 8), { r: 3 }), Object.assign(q(20, -4), { r: 3 }), Object.assign(q(12, 4), { r: 3 })],
        lm: Object.assign({ k: 'chimney' }, q(58, -44)),
        obs: walls.concat(pines, [
          B('bportal', 0, -14, 13, 5, 1, 0), B('kpp', -11, 8, 6, 4, 1, 0), B('pillbox', -30, -15, 5, 4, 1, 0.4), B('mgnest', -22, 11, 3.6, 3.6, 1, 0.2), B('mgnest', 30, 2, 3.6, 3.6, 1, -0.3),
          B('apcpit', 26, -12, 9, 7, 1, 0.3), B('apcpit', 38, -22, 9, 7, 1, 0.6), B('slight', 44, -2, 1.4, 1.4, 1, 0, { beam: q(90, 30) }),
          B('mast', -8, -36, 1.4, 1.4, 1, 0), B('mast', 2, -32, 1.4, 1.4, 1, 0), B('dish', 10, -30, 2.4, 2.4, 1, 0.4),
          B('crates', 5, -8, 2.2, 1.2, 0, 0), B('crates', 5, -2, 2.2, 1.2, 0, 0.05), B('bags', -14, 12, 3, 1.2, 0, 0.1), B('crates', -8, 12, 2.2, 1.2, 0, 0.3), Cc('barrels', 34, -4, 0.8, 0),
          Cc('rocks', -18, 30, 2.4, 1), Cc('rocks', 14, 32, 2.6, 1), Cc('rocks', 30, 22, 2.2, 1)]),
        props: props.concat([pr('lot', 1, 2, 0, { w: 13, d: 34 }), pr('barrier', 5.5, 8.5, Math.PI, { up: 1 }), pr('vent', -14, -24), pr('vent', -6, -28), pr('vent', 8, -24), pr('vent', -18, -30), pr('cupola', -2, -26), pr('cupola', 12, -30), pr('cupola', -12, -36),
          pr('periscope', 4, -27), pr('czech', -6, 18, 0.3), pr('czech', 12, 17, 0.8), pr('czech', 22, 14, 0.2), pr('czech', -20, 18, 1.0), pr('lantern', -4, 6), pr('lantern', 5, 0)])
      };
    })(),
    // гл. 4, миссия 6: цитадель (по картинке) — главный корпус буквой П, площадь с баррикадами, рельсы дугой, ограда с воротами, трубы и градирня сзади.
    // Кадр p(u, v): v > 0 — к зрителю
    s4m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const fence = [], props = [];
      for (let u = -50; u <= 50; u += 6) { if (u > -7 && u < 7) continue; fence.push(B('pfence', u, 18, 6.05, 0.4, 1, 0)); }
      for (let k = 0; k <= 22; k++) { const t = Math.PI * k / 22, t2 = Math.PI * (k + 1) / 22, u0 = 37 * Math.cos(t), v0 = -6 + 21 * Math.sin(t), u1 = 37 * Math.cos(t2), v1 = -6 + 21 * Math.sin(t2);
        if (k < 22 && Math.abs((u0 + u1) / 2) > 4) props.push(pr('rails', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(Math.hypot(u1 - u0, v1 - v0) + 0.3) })); }
      return { W: 130, H: 84, look: { ground: ['#5a544a', '#4e4840', '#645c50'], grass: '#6a6234', road: '#5e564c' }, softRoads: 2.6, cover: ['bags', 'crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], backWall: Object.assign(q(0, -44), { nx: -0.78, nz: 0.62 }),
        routes: [[p(2, 44), p(2, 31), p(1, 18), p(0, 8), p(0, -2)]],   // дорога снизу → ворота ограды → на площадь
        plazas: [Object.assign(q(0, -4), { r: 9 }), Object.assign(q(-22, -8), { r: 3 }), Object.assign(q(24, -6), { r: 3 }), Object.assign(q(0, -18), { r: 3 })],
        lm: Object.assign({ k: 'citadel' }, q(0, -31)),
        obs: fence.concat([
          B('citadel', 0, -32, 28, 14, 1, 0), B('wing', -27, -29, 20, 12, 1, 0), B('wing', 27, -29, 20, 12, 1, 0), B('wing', -40, -9, 26, 11, 1, Math.PI / 2), B('wing', 40, -9, 26, 11, 1, -Math.PI / 2),
          B('landmark', -30, -54, 6, 6, 1, 0, { lm: 'chimney' }), B('landmark', 16, -58, 6, 6, 1, 0, { lm: 'chimney' }), B('landmark', 50, -54, 12, 12, 1, 0, { lm: 'reactor' }),
          B('jbarr', -24, -2, 8, 1, 0, 0.3), B('jbarr', -13, 6, 6, 1, 0, 0), B('jbarr', 15, 6, 6, 1, 0, -0.2), B('jbarr', 25, -3, 8, 1, 0, -0.3), B('jbarr', -7, -14, 6, 1, 0, 0), B('jbarr', 8, -14, 6, 1, 0, 0),
          B('mgnest', -20, 3, 3.6, 3.6, 1, 0.2), B('mgnest', 21, 1, 3.6, 3.6, 1, -0.2), B('mgnest', -12, -18, 3.6, 3.6, 1, 0), B('mgnest', 13, -18, 3.6, 3.6, 1, 0),
          B('truck', -27, -15, 7, 2.6, 1, 0.35), B('truck', -14, -21, 7, 2.6, 1, -0.1), B('apc', 28, -13, 6.5, 2.7, 1, -0.2), B('camo', 30, 4, 6, 4.4, 1, -0.1),
          B('crates', 12, -22, 2.2, 1.2, 0, 0), B('crates', 18, -21, 2.2, 1.2, 0, 0.1), Cc('barrels', -18, -10, 0.9, 0), Cc('barrels', -8, 4, 0.8, 0), Cc('barrels', 22, -9, 0.9, 0), Cc('barrels', 34, -4, 0.8, 0),
          Cc('orchard', -30, 30, 3, 1), Cc('orchard', 30, 32, 3, 1), Cc('orchard', -50, 26, 3, 1)]),
        props: props.concat([pr('lot', 0, -6, 0, { w: 74, d: 40 }), pr('hgate', 0, 18, 0, { w: 12 }), pr('fire', -27, -15), pr('fire', -14, -21),
          pr('lamp', -12, 21), pr('lamp', 12, 21), pr('lamp', -36, 12), pr('lamp', 36, 12), pr('lamp', -6, -24), pr('lamp', 6, -24), pr('sacks', -4, 9), pr('drums', 8, 10)])
      };
    })(),
    // гл. 5, миссия 1: караван в дюнах (по картинке) — колонна на колее по диагонали, лагерь под навесом, автобус в песке, красные скалы, стена вдали.
    // Кадр p(u, v): v > 0 — к зрителю. Колонна идёт к +u (вправо-вниз), угол колеи θ ≈ 0.41
    s5m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const TH = 0.41, back = []; for (let u = -128; u <= 128; u += 8) back.push(B(u % 32 === 0 ? 'bwtower' : 'bigwall', u, -74, u % 32 === 0 ? 5 : 8.1, u % 32 === 0 ? 5 : 2, 1, 0));
      const rocks = []; for (const [u, v, r] of [[-56, -16, 9], [-58, 4, 8], [-50, -32, 8], [-46, 24, 7], [52, -26, 9], [58, -8, 7], [48, 34, 8], [30, 41, 6], [-24, -42, 7], [8, -44, 6], [-36, 40, 6]]) if (inMap(u, v, -4)) rocks.push(Cc('cliff', u, v, r, 1, { red: 1 }));
      const bush = []; for (const [u, v] of [[-30, 30], [-18, 22], [-6, 26], [6, 18], [16, 28], [30, 16], [40, 4], [-40, 10], [-34, -12], [-4, -28], [14, -24], [36, -18], [24, 34], [-14, 38], [44, 22], [-48, -4]]) if (inMap(u, v, 2)) bush.push(pr('deadbush', u, v));
      return { W: 130, H: 84, look: { ground: ['#d8b47c', '#c39b62', '#e6c896'], grass: '#9a8a4a', road: '#a8835a' }, softRoads: 3.4, cover: ['crates', 'barrels'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-30, 32, 15, 4.5), Hh(-6, 36, 14, 3.5), Hh(18, 34, 10, 2.5), Hh(36, 22, 9, 2.4), Hh(24, -30, 16, 5), Hh(-8, -36, 15, 5), Hh(-34, -32, 10, 3.5), Hh(36, -10, 6, 1.6), Hh(42, -2, 7, 2)],
        plates: [], backWall: Object.assign(q(0, -76), { nx: -0.78, nz: 0.62, depth: 14 }),
        routes: [[p(-64, -30), p(-40, -17), p(-16, -5), p(8, 4), p(30, 13), p(64, 26)], [p(-36, 42), p(-26, 22), p(-16, 6), p(-8, -4)]],   // колея каравана + тропа отряда из-за дюны
        plazas: [Object.assign(q(-16, -2), { r: 6 }), Object.assign(q(12, 8), { r: 3 }), Object.assign(q(-34, 8), { r: 3 }), Object.assign(q(30, -6), { r: 3 })],
        lm: Object.assign({ k: 'arch' }, q(46, -40)),
        obs: back.concat(rocks, [
          B('truck', -42, -28, 8, 2.6, 1, -TH, { sand: 1 }), B('tanker', -27, -21.5, 8.4, 2.6, 1, -TH), B('truck', -12, -15, 8, 2.6, 1, -TH, { sand: 1 }), B('truck', 3, -8, 8, 2.6, 1, -TH, { sand: 1 }),
          B('apc', 19, -1, 2.7, 6.5, 1, Math.PI / 2 - TH, { sand: 1 }), B('buswreck', 32, -15, 11, 2.7, 1, -0.25),
          B('crates', -30, -6, 2.2, 1.2, 0, 0), B('crates', -25, -9, 2.2, 1.2, 0, 0.1), B('crates', -20, -4, 2.2, 1.2, 0, -0.2), B('crates', -8, 2, 2.2, 1.2, 0, 0.4), B('crates', -2, -2, 2.2, 1.2, 0, 0.1),
          Cc('barrels', -14, -6, 1.0, 0), Cc('barrels', -10, -2, 0.9, 0), Cc('barrels', -34, -2, 0.8, 0), Cc('tires', -16, 2, 1, 0),
          B('jbarr', -36, 2, 4, 1, 0, 0.2), B('jbarr', -24, 6, 4, 1, 0, -0.1), B('jbarr', 12, 12, 4, 1, 0, 0.1), B('jbarr', 22, 16, 6, 1, 0, -0.2), B('jbarr', 40, 10, 4, 1, 0, 0.3), B('jbarr', 0, 14, 4, 1, 0, 0)]),
        props: bush.concat([pr('shade', -26, -5, -0.15, { w: 13, d: 8 }), pr('drums', -6, 0), pr('sacks', -22, 0), pr('drums', 26, 4), pr('rubble', 6, 20), pr('rubble', -40, -18)])
      };
    })(),
    // гл. 5, миссия 2: маяк у высохшего моря (по картинке) — мыс-плато справа с маяком и постом, слева сухое дно с кораблём, причал на сваях.
    // Кадр p(u, v): v > 0 — к зрителю. За краем ровно (сухое море до горизонта)
    s5m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const props = [], wireRow = (u0, u1, v0, v1) => { const N = Math.max(1, Math.round(Math.hypot(u1 - u0, v1 - v0) / 6)); for (let k = 0; k < N; k++) { const a0 = u0 + (u1 - u0) * k / N, a1 = u0 + (u1 - u0) * (k + 1) / N, b0 = v0 + (v1 - v0) * k / N, b1 = v0 + (v1 - v0) * (k + 1) / N;
        props.push(pr('wire', r2((a0 + a1) / 2), r2((b0 + b1) / 2), r2(-Math.atan2(b1 - b0, a1 - a0)), { w: r2(Math.hypot(a1 - a0, b1 - b0)) })); } };
      wireRow(40, 58, -6, -30); wireRow(26, 40, 2, -4);
      const crag = []; for (let t = 20; t <= 250; t += 10) { if (t > 126 && t < 154) continue; const a = t * Math.PI / 180; for (const [rr, r] of [[22.5, 3.6 + (t % 20 ? 0.6 : 0)], [25.8, 2.6]]) { if (rr > 25 && t % 20) continue; const u = r2(30 + Math.cos(a) * rr), v = r2(-22 + Math.sin(a) * rr); if (inMap(u, v, -3)) crag.push(Cc('cliff', u, v, r, 1)); } }   // сплошной скальный обрыв мыса (проход наверх — 126…154°)
      const SW = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B('stonewall', (u0 + u1) / 2, (v0 + v1) / 2, r2(L + 0.7), 0.7, 0, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      const rim = []; for (const t of [100, 84, 68, 52, 172, 190]) { const a = t * Math.PI / 180; rim.push(B('bags', r2(30 + Math.cos(a) * 19.5), r2(-22 + Math.sin(a) * 19.5), 3, 1.2, 0, r2(Math.PI / 2 - a))); }   // мешки по кромке обрыва
      const cracks = []; for (const [u, v, w] of [[-30, 26, 16], [-8, 30, 14], [-40, 0, 14], [-24, -18, 14], [-52, 24, 12], [8, 34, 12], [-4, -24, 10], [-56, -14, 12], [-14, 12, 10]]) if (inMap(u, v, 0)) cracks.push(pr('saltcrack', u, v, r2(u * 0.37 % 1.5), { w }));   // скалы по обрыву мыса (проход наверх — у 140°)
      return { W: 130, H: 84, look: { ground: ['#dccaa8', '#cab48e', '#ece0c8'], grass: '#b8a072', road: '#b09670' }, softRoads: 3, cover: ['crates', 'barrels'], dirt: 0, rocky: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-50, -36, 10, 1.2)], plates: [Hh(30, -22, 22, 6.5)],
        routes: [[p(-40, 42), p(-26, 26), p(-10, 14), p(4, 6), p(12, -4), p(16, -12)], [p(16, -12), p(30, -16), p(44, -20), p(58, -34)]],   // по дну к подножию мыса и наверх; дорога по мысу
        plazas: [Object.assign(q(16, -12), { r: 5 }), Object.assign(q(-20, 16), { r: 4 }), Object.assign(q(-30, -10), { r: 3 }), Object.assign(q(38, -14), { r: 3 })],
        lm: Object.assign({ k: 'arch' }, q(56, -48)),
        obs: crag.concat(rim, [SW(5, -12, 9, -24), SW(9, -24, 17, -26), SW(5, -12, 9, -8), B('camo', 34, -6, 4.4, 4.4, 0, -0.2), B('shipwreck', -2, -46, 18, 5, 1, 0.5), B('crates', -36, -22, 2.2, 1.2, 0, 0.4), Cc('barrels', -30, -26, 0.9, 0), B('crates', 2, 10, 2.2, 1.2, 0, 0.2),
          B('lhouse', 13, -18, 5, 5, 1, 0), B('house', 24, -30, 10, 6.5, 1, 0.1), B('mgnest', 30, -32, 3.6, 3.6, 1, 0.2), B('mgnest', 8, 21, 3.6, 3.6, 1, -0.2), B('camo', 30, -32, 4.4, 4.4, 0, 0.2),
          B('slight', 26, -20, 1.4, 1.4, 1, 0, { beam: q(-90, -60) }), B('mast', 14, -32, 1.4, 1.4, 1, 0), B('truck', 40, -28, 5.6, 2.3, 1, 0.9, { sand: 1 }),
          B('bags', 14, -16, 3, 1.2, 0, 0), B('bags', 24, -14, 3, 1.2, 0, 0.1), B('crates', 28, -24, 2.2, 1.2, 0, 0), Cc('barrels', 40, -18, 1, 0), Cc('barrels', 36, -28, 0.9, 0),
          B('shipwreck', -42, -30, 28, 7.5, 1, -0.3), B('boat', -22, 2, 5, 1.8, 1, 0.3), B('boat', 0, 24, 5.5, 1.9, 1, -0.2), B('boat', 22, 16, 6, 2.2, 1, 0.35, { flip: 1 }), B('boat', 12, 18, 5, 1.8, 1, 0.1)]),
        props: props.concat(cracks, [pr('stairs', 11.2, -6.3, 0.7, { w: 3.6, h: 6.6 }), pr('net', -16, 6, 0.3), pr('net', 18, 12, -0.4), pr('net', -46, -20, 0.8), pr('rubble', -34, -36), pr('rubble', -18, 24), pr('shells', -8, 30), pr('shells', -40, 20), pr('pier', -6, 0, 0.42, { w: 28, d: 3 }), pr('ribs', -12, -36, 0.2, { w: 12 }), pr('buoy', -40, -6), pr('anchor', -46, 16, 0.6), pr('ribs', -54, 4, -0.5, { w: 8 }),
          pr('flag', 16, -12), pr('flag', 30, -30), pr('flag', 36, -4), pr('drums', 18, -20), pr('sacks', 10, -22), pr('lantern', 12, -10)])
      };
    })(),
    // гл. 5, миссия 3: нефтяная качалка (по картинке) — промысел за забором, качалки, буровая, резервуары, факел, заправка; ржавая труба на опорах снаружи.
    // Кадр p(u, v): v > 0 — к зрителю. Забор сплошной (секции 6 м с нахлёстом), единственный въезд — ворота справа спереди
    s5m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const fence = [], run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));   // сплошной забор: секции ровно по длине + нахлёст на углах
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t; if (inMap(u, v, -4)) fence.push(B('fence', r2(u), r2(v), r2(L / N + (k === 0 || k === N - 1 ? 0.25 : 0.05)), 0.3, 1, da)); } };
      run(-48, 14, 31, 14); run(43, 14, 48, 14); run(-48, 14, -48, -50); run(48, 14, 48, -50);
      const PA = [-70, 2], PB = [62, 48], pipe = [], PL = Math.hypot(PB[0] - PA[0], PB[1] - PA[1]), Pda = r2(-Math.atan2(PB[1] - PA[1], PB[0] - PA[0]));   // ржавая труба: куски по 16 м с нахлёстом — без зазоров
      for (let k = 0; k < Math.ceil(PL / 16); k++) { const t = (k + 0.5) * 16 / PL; pipe.push(pr('bigpipe', r2(PA[0] + (PB[0] - PA[0]) * t), r2(PA[1] + (PB[1] - PA[1]) * t), Pda, { w: 16.3 })); }
      const pOil = []; for (const [u, v, s] of [[-30, 26, 3], [-14, 34, 2.4], [4, 6, 2.6], [18, 8, 2], [-12, -2, 3], [26, -8, 2.2], [36, 22, 2.6], [-36, -6, 2]]) pOil.push(pr('oil', u, v, u * 0.3, { w: s }));
      return { W: 130, H: 84, look: { ground: ['#a87a52', '#946a46', '#b88a60'], grass: '#8a7040', road: '#7a5a40' }, softRoads: 3, cover: ['barrels', 'crates'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-52, 36, 9, 1.6), Hh(50, 36, 8, 1.4), Hh(-56, -40, 12, 3)], plates: [],
        routes: [[p(-42, 44), p(-22, 36), p(0, 30), p(20, 24), p(34, 20), p(37, 12), p(35, -4), p(22, -7), p(10, -10)], [p(37, 12), p(46, 22), p(60, 28)]],   // вдоль трубы → в ворота → к качалкам
        plazas: [Object.assign(q(8, -10), { r: 6 }), Object.assign(q(-30, 2), { r: 3 }), Object.assign(q(26, -14), { r: 3 }), Object.assign(q(-10, 32), { r: 3 })],
        lm: Object.assign({ k: 'derrick' }, q(-40, -58)),
        obs: fence.concat([
          B('pumpjack', -24, -12, 8, 2.6, 1, 0.15), B('pumpjack', -6, -4, 8, 2.6, 1, 0.15), Cc('derrick', 4, -30, 3.2, 1), Cc('tank', 22, -30, 5, 1, { v: 18 }), Cc('tank', 34, -27, 4.4, 1, { v: 9 }),
          B('rustshed', -4, 8, 7, 5, 1, 0), B('pumps', 22, -2, 4, 1.4, 1, 0), B('tanker', 21, 4, 8.4, 2.6, 1, 0), B('apc', 44, -8, 2.7, 6.5, 1, 0.1, { sand: 1 }), B('apc', -36, -16, 2.7, 6.5, 1, 1.4, { sand: 1 }),
          B('pipes', -26, -28, 14, 3, 1, 0.1), B('pipes', 24, -19, 14, 3, 1, 0), B('pipes', 8, -18, 8, 3, 1, Math.PI / 2),
          B('wtower', -45, 11, 3, 3, 1, 0, { beam: q(-90, 50) }), B('wtower', 28, 11, 3, 3, 1, 0, { beam: q(50, 70) }), B('wtower', 45, -24, 3, 3, 1, 0, { beam: q(100, -40) }), B('wtower', -30, -36, 3, 3, 1, 0, { beam: q(-90, -60) }),
          B('bags', 28, 17, 4, 1.2, 0, 0), B('bags', 44, 17, 4, 1.2, 0, 0), B('bags', -40, -2, 3, 1.2, 0, 0.6), B('crates', 2, 10, 2.2, 1.2, 0, 0.1), B('crates', -14, 8, 2.2, 1.2, 0, 0.3), B('crates', 12, -22, 2.2, 1.2, 0, 0),
          Cc('barrels', 6, 4, 1, 0), Cc('barrels', 14, 10, 0.9, 0), Cc('barrels', -18, 4, 0.9, 0), Cc('barrels', 36, -10, 1, 0),
          Cc('cliff', -54, 28, 5, 1, { red: 1 }), Cc('cliff', -28, 47, 4.5, 1, { red: 1 }), Cc('cliff', 44, 40, 5, 1, { red: 1 }), Cc('cliff', 58, 22, 4, 1, { red: 1 }), Cc('cliff', -58, 6, 4, 1, { red: 1 })]),
        props: pipe.concat([pr('canopy', 22, -2, 0, { w: 10, d: 7 }), pr('hgate', 37, 14, 0, { w: 12 }), pr('flare', 44, -36), pr('lamp', -20, 16), pr('lamp', 10, 16), pr('lamp', 22, -8), pr('lamp', -14, -20),
          pr('deadbush', -26, 32), pr('deadbush', 8, 38), pr('deadbush', 30, 34), pr('deadbush', -44, 20), pr('drums', 18, 6), pr('sacks', 34, 18)])
      };
    })(),
    // гл. 5, миссия 4: каньон теней (по картинке) — скалы-холмы везде, кроме извилистого русла; шахта на левом плато, логово справа, арка над руслом.
    // Кадр p(u, v): v > 0 — к зрителю
    s5m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const CL = [[-56, 60], [-40, 38], [-24, 22], [-6, 12], [10, 4], [22, -8], [28, -20], [32, -32], [38, -48], [44, -70]], HW = [7, 7, 8, 11, 13, 11, 9, 7, 7, 7];   // русло и полуширина
      const dCL = (u, v) => { let best = 1e9, hw = 8; for (let i = 0; i < CL.length - 1; i++) { const [a, b] = CL[i], [c, e] = CL[i + 1], dx = c - a, dy = e - b, t = Math.max(0, Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy))), d = Math.hypot(u - a - dx * t, v - b - dy * t);
        if (d < best) { best = d; hw = HW[i] + (HW[i + 1] - HW[i]) * t; } } return best - hw; };
      const top = []; for (const [u, v, r] of [[-46, 4, 4], [-20, -30, 5], [8, -44, 4.5], [-50, -30, 5], [40, 20, 5], [54, -6, 4.5], [20, 36, 4], [52, 40, 5], [-10, 42, 4], [62, -40, 4]]) if (dCL(u, v) > 6) top.push(Cc('cliff', u, v, r, 1, { red: 1 }));   // глыбы на плато
      const hills = [], canyon = { pts: CL.map(([u, v]) => p(u, v)), hw: HW, h: 11, edge: 5 };
      const trees = []; for (const [u, v] of [[-30, 30], [-12, 20], [2, 12], [16, -2], [24, -16], [6, 0], [30, -28]]) trees.push(pr('deadtree', u, v, u * 0.2));
      const bould = []; for (const [u, v, r] of [[-30, 40, 1.6], [-14, 26, 1.8], [2, 18, 1.4], [16, 10, 1.6], [28, -2, 1.8], [14, -10, 1.5], [-8, 4, 1.3]]) bould.push(Cc('rocks', u, v, r, 1));
      return { W: 130, H: 84, look: { ground: ['#8a5a44', '#7a4c3a', '#9a6a52'], grass: '#6a5a3a', road: '#a08066', rock: ['#8a4a36', '#9a5a42'], strata: 1 }, softRoads: 3.4, cover: ['rocks', 'crates'], dirt: 0, rocky: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills, plates: [], canyon,
        routes: [[p(-46, 48), p(-34, 32), p(-20, 20), p(-4, 12), p(10, 4), p(20, -6), p(27, -20), p(32, -34), p(37, -46)]],
        plazas: [Object.assign(q(10, 6), { r: 6 }), Object.assign(q(-22, 21), { r: 3 }), Object.assign(q(26, -16), { r: 3 }), Object.assign(q(32, -36), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, q(-60, -60)),
        obs: bould.concat(top, [
          B('cart', -6, 8, 3.6, 1.8, 1, 0.5), B('carwreck', 8, 1, 4.2, 2, 1, -0.4, { burnt: 1 }), B('crates', 14, 16, 2.2, 1.2, 0, 0.3), B('crates', 22, 12, 2.2, 1.2, 0, -0.2),
          B('mineadit', -34, -12, 7, 5, 1, -0.7), B('mineadit', -2, -32, 6, 4, 1, 0.2)]),
        props: trees.concat([pr('rockarch', 32, -34, -0.42, { w: 26 }), pr('tarp', 16, 18, 0.2), pr('ashpit', 12, 14), pr('bones', 24, 0, 0.3), pr('bones', 30, -8, 1.2), pr('bones', 28, 4, 2.2), pr('bones', -16, 16, 0.8),
          pr('skull', -24, 26, 0.4), pr('skull', 20, -4, 2), pr('rails', -24, -10, -0.75, { w: 12 }), pr('rails', -16, -18, -0.75, { w: 12 }), pr('minecart', -26, -8, -0.75), pr('lantern', -34, -8), pr('sacks', 10, 16)])
      };
    })(),
    // гл. 5, миссия 5: оазис наёмников (по картинке) — озеро в котловине сзади по центру, дома слева и сзади, лагерь перед озером, дюны спереди.
    // Кадр p(u, v): v > 0 — к зрителю
    s5m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const palms = []; for (const [u, v] of [[-20, -16], [-14, -32], [-6, -36], [8, -38], [20, -34], [28, -26], [26, -12], [-24, -26], [-4, -10], [12, -8], [-30, -40], [-44, -30], [-48, -10], [-40, 2], [34, -44], [44, -34], [52, -20], [48, 2], [18, -46], [-16, -46], [0, -48], [-52, 18], [-36, 22], [56, -6], [6, 2], [-26, 10]]) if (inMap(u, v, 0)) palms.push(pr('palm', u, v, u * 0.7));
      const reeds = []; for (const [u, v] of [[-16, -20], [-12, -28], [16, -28], [20, -18], [-6, -12], [10, -12], [4, -32]]) reeds.push(pr('reeds', u, v, u));
      for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28, u = r2(2 + Math.cos(a) * 23), v = r2(-22 + Math.sin(a) * 13.5); if (Math.abs(u - 16) + Math.abs(v + 14) > 5) reeds.push(pr('shrub', u, v)); }   // кусты по берегу
      return { W: 130, H: 84, look: { ground: ['#d8b47c', '#c39b62', '#e6c896'], grass: '#7a8a3a', road: '#b08a5c' }, softRoads: 3, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-30, 38, 14, 4), Hh(-4, 40, 12, 3), Hh(26, 36, 14, 4.5), Hh(50, 26, 10, 3), Hh(-56, 30, 10, 3), Hh(-56, -40, 14, 4), Hh(56, -44, 14, 4)],
        plates: [Hh(2, -22, 12, -1.1), Hh(-9, -21, 8, -0.6), Hh(13, -23, 8, -0.6)],
        routes: [[p(-40, 46), p(-28, 32), p(-14, 20), p(0, 10), p(14, 2), p(30, 0)]],
        plazas: [Object.assign(q(0, 8), { r: 7 }), Object.assign(q(-28, -2), { r: 3 }), Object.assign(q(32, 0), { r: 3 }), Object.assign(q(-14, 24), { r: 3 })],
        lm: Object.assign({ k: 'watertower' }, q(60, -60)),
        obs: [
          B('adobe', -34, -30, 10, 8, 1, 0.1, { fl: 2 }), B('adobe', -22, -40, 9, 7, 1, 0, { fl: 1 }), B('adobe', -42, -16, 8, 8, 1, 0.2, { fl: 1, arch: 1 }), B('adobe', 4, -48, 10, 7, 1, 0, { fl: 2 }), B('adobe', 40, -22, 9, 7, 1, -0.2, { fl: 1 }),
          B('landmark', 34, -34, 6, 6, 1, 0, { lm: 'watertower' }), B('well', 26, -4, 3, 3, 1, 0),
          B('pavilion', -36, -4, 7, 7, 1, 0, { col: '#a8302a' }), B('tent', -24, -8, 6, 4, 1, 0.1), B('pavilion', 48, 6, 6, 6, 1, 0, { col: '#e8e0d0', col2: '#a8302a' }), B('tent', 14, 16, 6, 4.5, 1, -0.1), B('pavilion', -48, 8, 6, 6, 1, 0, { col: '#3a5a3a' }),
          B('jeep', -18, 8, 4.6, 2.2, 1, 0.3, { mg: 1 }), B('jeep', 38, -10, 4.6, 2.2, 1, -0.5, { mg: 1 }), B('jeep', 42, -4, 5, 2.2, 1, 0.4),
          Cc('campfire', -28, 12, 1.2, 1), B('bags', 4, 22, 5, 1.2, 0, 0), B('bags', -8, 16, 4, 1.2, 0, 0.3), B('crates', 2, 16, 2.2, 1.2, 0, 0), B('crates', -10, 0, 2.2, 1.2, 0, 0.4), B('crates', 22, 12, 2.2, 1.2, 0, 0.2),
          Cc('barrels', 46, 14, 1, 0), Cc('barrels', 8, 14, 0.9, 0), Cc('barrels', -30, -14, 0.9, 0),
          Cc('cliff', 44, 30, 5, 1), Cc('cliff', 58, 18, 4.5, 1), Cc('cliff', -58, 4, 4.5, 1), Cc('cliff', -52, -26, 5, 1), Cc('cliff', 54, -30, 4.5, 1)],
        props: palms.concat(reeds, [pr('lake', 2, -22, 0.1, { w: 40, d: 22, yo: 0.75, col: '#2a9aa6' }), pr('pier', 16, -15, 0.45, { w: 10, d: 2.4 }),
          pr('shade', -6, 4, 0, { w: 9, d: 6, col: '#b83a2a' }), pr('shade', 6, -2, 0.1, { w: 7, d: 5, col: '#c8a040' }), pr('shade', 34, 6, 0.2, { w: 6, d: 4, col: '#2a4a8a' }),
          pr('table', -6, 4, 0.1), pr('table', 14, 10, 0.3), pr('targets', 44, 12, 0.2), pr('genset', 28, 10, 0.4), pr('rug', -20, 0, 0.3), pr('rug', 0, 12, -0.2),
          pr('drums', 30, 14), pr('sacks', -4, 18), pr('flag', -10, 8), pr('flag', 18, 2), pr('deadbush', -30, 28), pr('deadbush', 20, 30)])
      };
    })(),
    // гл. 5, миссия 6: крепость песков (по картинке) — прямоугольная крепость, ворота по центру спереди, водосток справа спереди, стальная стена сзади.
    // Кадр p(u, v): v > 0 — к зрителю. Стены крепости сплошные: проходы только в воротах (u −9…−3) и в водостоке (u 22…27)
    s5m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const walls = [], run = (u0, v0, u1, v1, out) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(L / 8)), da = r2(-Math.atan2(v1 - v0, u1 - u0) + (out ? Math.PI : 0));   // секции ровно по длине (+нахлёст 0.05)
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; walls.push(B('fwall', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.05), 3, 1, da)); } };
      run(-31, 6, -9, 6); run(-3, 6, 22, 6); run(27, 6, 31, 6); run(-31, -36, 31, -36, 1); run(-34, 3, -34, -33); run(34, 3, 34, -33, 1);   // перед (ворота, водосток), зад, бока — концы уходят в башни
      const back = []; for (let u = -120; u <= 120; u += 8) back.push(B(u % 32 === 0 ? 'bwtower' : 'bigwall', u, -50, u % 32 === 0 ? 5 : 8.1, u % 32 === 0 ? 5 : 2, 1, 0));
      const props = [], wireRow = (u0, u1, v0, v1) => { const N = Math.max(1, Math.round(Math.hypot(u1 - u0, v1 - v0) / 6)); for (let k = 0; k < N; k++) { const a0 = u0 + (u1 - u0) * k / N, a1 = u0 + (u1 - u0) * (k + 1) / N, b0 = v0 + (v1 - v0) * k / N, b1 = v0 + (v1 - v0) * (k + 1) / N;
        props.push(pr('wire', r2((a0 + a1) / 2), r2((b0 + b1) / 2), r2(-Math.atan2(b1 - b0, a1 - a0)), { w: r2(Math.hypot(a1 - a0, b1 - b0)) })); } };
      wireRow(-52, -16, 16, 18); wireRow(4, 24, 20, 22);
      return { W: 130, H: 84, look: { ground: ['#d8b47c', '#c39b62', '#e6c896'], grass: '#9a8a4a', road: '#a8835a' }, softRoads: 3, cover: ['bags', 'crates'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-40, 34, 12, 3), Hh(-12, 40, 10, 2.5), Hh(50, 30, 10, 2.5), Hh(-56, 12, 9, 2.4), Hh(54, 8, 8, 2)], plates: [],
        backWall: Object.assign(q(0, -51.5), { nx: -0.78, nz: 0.62 }),
        routes: [[p(-14, 46), p(-10, 30), p(-7, 16), p(-6, 6), p(-4, -6), p(0, -14)], [p(36, 46), p(30, 26), p(25, 12), p(24, 6), p(20, -4), p(8, -12)]],   // дорога в ворота; водосток
        plazas: [Object.assign(q(0, -16), { r: 7 }), Object.assign(q(-20, -26), { r: 3 }), Object.assign(q(20, -26), { r: 3 }), Object.assign(q(-26, 26), { r: 3 })],
        lm: Object.assign({ k: 'hill' }, q(-70, -70)),
        obs: walls.concat(back, [
          B('ftower', -34, 6, 9, 9, 1, 0), B('ftower', 34, 6, 9, 9, 1, 0), B('ftower', -34, -36, 9, 9, 1, 0), B('ftower', 34, -36, 9, 9, 1, 0),
          B('adobe', -20, -31, 12, 6, 1, 0, { fl: 1 }), B('adobe', 4, -31, 10, 6, 1, 0, { fl: 1 }), B('adobe', 22, -30, 12, 7, 1, 0, { fl: 1 }),
          B('truck', -10, -22, 7, 2.6, 1, -0.3, { sand: 1 }), B('truck', 14, -20, 7, 2.6, 1, 0.4, { sand: 1 }), B('truck', 24, -12, 7, 2.6, 1, 1.4, { sand: 1 }),
          B('tarpstack', -22, -18, 5, 3.5, 1, 0.1), B('tarpstack', -24, -8, 5, 3.5, 1, -0.1), B('tarpstack', 18, -4, 5, 3.5, 1, 0.2), B('shed', -20, -2, 7, 4, 1, 0), B('shed', 26, -24, 6, 4, 1, -0.2),
          Cc('barrels', -12, -8, 1.2, 0), Cc('barrels', -8, -10, 1, 0), Cc('barrels', 8, -26, 1, 0), B('crates', 6, -6, 2.2, 1.2, 0, 0.2), B('crates', -26, -28, 2.2, 1.2, 0, 0), B('crates', 28, -2, 2.2, 1.2, 0, 0.1),
          B('mast', 4, -22, 1.4, 1.4, 1, 0),
          B('mgnest', -20, 12, 3.6, 3.6, 1, 0.2), B('mgnest', 8, 14, 3.6, 3.6, 1, -0.2), B('bags', -14, 10, 4, 1.2, 0, 0), B('bags', 2, 10, 4, 1.2, 0, 0), B('crates', -24, 11, 2.2, 1.2, 0, 0.2),
          Cc('cliff', 44, 36, 4.5, 1), Cc('cliff', -50, 30, 4, 1), Cc('cliff', 52, -12, 4, 1), Cc('cliff', -52, -18, 4, 1)]),
        props: props.concat([pr('fgatehouse', -6, 6, 0, { w: 6 }), pr('culvert', 24.5, 6, -0.3, { w: 4.6, len: 34 }), pr('czech', -12, 20, 0.3), pr('czech', -2, 21, 0.9), pr('czech', 2, 18, 0.2), pr('czech', -30, 19, 1.1),
          pr('lot', 0, -16, 0, { w: 62, d: 38 }), pr('flag', -8, -4), pr('flag', 2, -2), pr('lamp', -16, -14), pr('lamp', 12, -10), pr('lamp', -10, 2), pr('lamp', 0, 2), pr('drums', -4, -28), pr('sacks', 16, -30), pr('deadbush', -30, 32), pr('deadbush', 20, 34), pr('deadbush', 46, 18)])
      };
    })(),
    // гл. 6, миссия 1: порт Северный (по картинке) — река вдоль задника, набережная сплошной стенкой, баржи на воде, кран на рельсах, склад, контейнеры.
    // Кадр p(u, v): v > 0 — к зрителю
    s6m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const quay = []; for (let u = -88; u < 88; u += 8) quay.push(B('quay', u + 4, -20.5, 8.05, 1.6, 1, 0, { y0: -0.05 }));   // набережная сплошной стенкой
      const rails = []; for (const v of [-13, -7]) for (let u = -70; u < 70; u += 12) if (inMap(u + 6, v, -6)) rails.push(pr('rails', u + 6, v, 0, { w: 12.2 }));
      const barrels = []; for (const [u, v, r] of [[-16, -6, 1.3], [-12, -9, 1.2], [-6, -6, 1.3], [-2, -9, 1.2], [-10, 4, 1.3], [-6, 6, 1.2], [-20, -2, 1.1], [26, -10, 1.2]]) barrels.push(Cc('barrels', u, v, r, 0));
      return { W: 130, H: 84, look: { ground: ['#7a7a74', '#6a6a64', '#8a8a82'], grass: '#5a6a3a', road: '#5a5a56' }, softRoads: 2.4, cover: ['crates', 'barrels'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-110, -42), p(-40, -41), p(0, -42), p(40, -41), p(110, -42)], w: 42 },
        routes: [[p(-4, 46), p(-4, 30), p(-2, 18), p(0, 6), p(4, -4), p(8, -10)], [p(46, 40), p(46, 24), p(36, 12), p(20, 2), p(4, -4)]],
        plazas: [Object.assign(q(4, -2), { r: 6 }), Object.assign(q(-22, 10), { r: 3 }), Object.assign(q(30, 2), { r: 3 }), Object.assign(q(-14, 30), { r: 3 })],
        lm: Object.assign({ k: 'crane' }, q(70, -60)),
        obs: quay.concat(barrels, [
          B('barge', -18, -29, 26, 8, 1, 0, { float: 0.9 }), B('barge', 20, -29, 28, 8.5, 1, 0, { float: 0.9, load: 1 }), B('pboat', -40, -42, 7, 2.4, 1, 0.1, { float: 0.5 }), B('pboat', 2, -44, 7, 2.4, 1, -0.1, { float: 0.5 }),
          B('pcrane', 26, -14, 9, 7, 1, 0), B('qhangar', -38, -4, 16, 24, 1, Math.PI / 2), B('office2', -36, 14, 12, 8, 1, 0.05), B('wagons', 34, 0, 28, 3, 1, 0), B('wtower', -46, -16, 3, 3, 1, 0, { beam: q(-90, -60) }),
          B('slight', 52, -16, 1.4, 1.4, 1, 0, { beam: q(100, -50) }), B('booth', 48, 22, 4, 3.4, 1, 0), B('bags', 44, 26, 4, 1.2, 0, 0.1), B('bags', -42, -12, 4, 1.2, 0, 0),
          B('cont', -38, 32, 12.2, 2.44, 1, 0.05, { s: 2 }), B('cont', -26, 38, 12.2, 2.44, 1, 0.1), B('cont', -18, 26, 12.2, 4.9, 1, 0.05, { s: 2 }), B('cont', 14, 24, 12.2, 4.9, 1, -0.05, { s: 2 }), B('cont', 18, 34, 12.2, 2.44, 1, 0),
          B('cont', 28, 16, 12.2, 2.44, 1, 0.05), B('cont', 36, 30, 12.2, 2.44, 1, 0.1, { s: 2 }), B('cont', 56, 10, 12.2, 2.44, 1, 1.5), B('cont', -52, 22, 12.2, 2.44, 1, 1.5, { s: 2 }),
          B('crates', -20, 4, 2.2, 1.2, 0, 0), B('crates', 8, 10, 2.2, 1.2, 0, 0.2), B('crates', -28, -12, 2.2, 1.2, 0, 0)]),
        props: rails.concat([pr('lot', 0, -8, 0, { w: 150, d: 24 }), pr('lot', 0, 14, 0, { w: 110, d: 22 }), pr('forklift', -2, 2, 0.3), pr('barrier', 44, 20, Math.PI / 2, { up: 1 }), pr('tarp', 2, -14, 0), pr('tarp', 30, 8, 0.1), pr('lamp', -24, -16), pr('lamp', 0, -16), pr('lamp', 40, -16), pr('lamp', -28, 20), pr('lamp', 22, 10),
          pr('drums', 12, -12), pr('sacks', -30, 4)])
      };
    })(),
    // гл. 6, миссия 2: мост Дружбы (по картинке) — река вдоль u, дорога по u = −4 через мост (стиль 'camel'), гарнизон у въезда, деревня за рекой.
    // Кадр p(u, v): v > 0 — к зрителю
    s6m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const V = -Math.PI / 2;   // грузовик длиной вдоль v
      const props = []; for (const [u, v] of [[22, 2], [30, 4], [38, 1], [46, 5], [-40, 3], [-50, 0], [14, -2], [-30, -41], [10, -42], [30, -43], [50, -42], [-14, -42], [-46, -40]]) if (inMap(u, v, 2)) props.push(pr('willow', u, v, null, { s: 0.9 + ((u * 7 + v) % 5) / 10 }));
      for (const [u, v] of [[8, 0], [18, 0], [26, -1], [34, -2], [42, -1], [-20, -1], [-34, -2], [-46, -2], [-24, -38], [4, -39], [26, -40], [44, -41]]) props.push(pr('reeds', u, v));
      const village = []; for (const [u, v, w, d, da] of [[-30, -48, 9, 6, 0.1], [-16, -50, 10, 7, -0.1], [14, -48, 9, 6, 0.2], [28, -52, 10, 7, 0], [42, -48, 9, 6, -0.2], [-44, -52, 9, 6, 0.3]]) if (inMap(u, v, 4)) village.push(B('farmhouse', u, v, w, d, 1, da, { stone: (u | 0) % 2 ? 1 : 0 }));
      return { W: 130, H: 84, look: { ground: ['#6a6e48', '#5a6040', '#7a7a56'], grass: '#5e6c34', road: '#55524c' }, softRoads: 2.6, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-40, 34, 12, 2.5), Hh(36, 38, 12, 2), Hh(-56, 20, 9, 2), Hh(0, -60, 22, 5), Hh(-40, -56, 14, 4), Hh(44, -58, 16, 4)], plates: [],
        river: { pts: [p(-120, -17), p(-60, -18), p(-20, -19), p(20, -20), p(60, -21), p(120, -23)], w: 36 },
        bridge: 'camel',
        routes: [[p(-4, 46), p(-4, 30), p(-4, 14), p(-4, 2), p(-4, -18), p(-4, -40), p(-2, -54)], [p(44, 40), p(36, 26), p(24, 14), p(10, 8), p(0, 4)]],
        plazas: [Object.assign(q(-2, 6), { r: 5 }), Object.assign(q(16, 18), { r: 3 }), Object.assign(q(-22, 24), { r: 3 }), Object.assign(q(-6, -44), { r: 4 })],
        lm: Object.assign({ k: 'church' }, q(-6, -70)),
        obs: village.concat([
          B('booth', -10, 6, 3.4, 3, 1, 0), B('booth', 2, 9, 3.4, 3, 1, 0), B('bags', -10, 9.5, 4, 1.2, 0, 0), B('bags', 3, 4, 4, 1.2, 0, 0.1), B('block', 4, 14, 3, 1, 0, -0.2), B('block', -11, 16, 3, 1, 0, 0.2),
          B('truck', -15, 16, 7, 2.6, 1, V), B('truck', -15, 25, 7, 2.6, 1, V), B('truck', -15, 34, 7, 2.6, 1, V), B('truck', -20, 42, 7, 2.6, 1, V), B('apc', -11, 24, 3, 6.5, 1, 0.1),
          B('aapit', -28, 6, 7, 7, 1, 0), B('pillbox', -36, -2, 6, 5, 1, 0.2), B('camo', 8, 22, 7, 5, 1, 0.1), B('camo', -26, 18, 7, 5, 1, -0.1), B('crates', 6, 18, 2.2, 1.2, 0, 0.1), B('crates', -24, 13, 2.2, 1.2, 0, 0),
          Cc('barrels', 6, 4, 1.1, 0), Cc('barrels', -30, 12, 1, 0), B('crates', 8, 6, 2.2, 1.2, 0, 0.3), B('cblocks', -18, 2, 10, 1.4, 1, 0), B('cblocks', 16, 2, 10, 1.4, 1, 0),
          Cc('cliff', 28, 40, 4, 1), Cc('cliff', -48, 36, 4, 1), Cc('forest', -52, 22, 4, 1), Cc('forest', 50, 22, 4, 1), Cc('forest', -50, -36, 4, 1), Cc('forest', 52, -42, 4, 1)]),
        props: props.concat([pr('barrier', -4, 8, 0, { up: 1 }), pr('teeth', 12, 4, 0), pr('teeth', 16, 7, 0.2), pr('teeth', 20, 10, 0.1), pr('lamp', -8, 2), pr('lamp', 1, 2), pr('lamp', -8, 30),
          pr('charges', 3, 1.5, 0), pr('drums', 8, 1), pr('sacks', -22, 20), pr('net', -12, 4, 0)])
      };
    })(),
    // гл. 6, миссия 3: перевал Орла (по картинке) — дорога слева сверху вниз-вправо, ручей сверху вниз через мост (u ≈ −3), галерея справа.
    // Кадр p(u, v): v > 0 — к зрителю
    s6m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const ROAD = [[-70, -40], [-52, -38], [-38, -30], [-26, -20], [-14, -10], [-3, -4], [10, 0], [24, 3], [38, 6], [52, 9], [72, 12]];
      const props = [], rail = (pts, off, skip) => { for (let i = 0; i + 1 < pts.length; i++) { const [u0, v0] = pts[i], [u1, v1] = pts[i + 1], L = Math.hypot(u1 - u0, v1 - v0), nu = -(v1 - v0) / L, nv = (u1 - u0) / L, da = r2(-Math.atan2(v1 - v0, u1 - u0));
        const um = (u0 + u1) / 2 + nu * off, vm = (v0 + v1) / 2 + nv * off; if (skip && skip(um, vm)) continue; if (inMap(um, vm, 2)) props.push(pr('grail', r2(um), r2(vm), da, { w: r2(L + 0.3) })); } };
      rail(ROAD, 4.2, (u, v) => (u > -22 && u < -6) || (u > -8 && u < 2) || (u > 24 && u < 48)); rail(ROAD.slice(0, 5), -4.2);
      const pines = []; for (const [u, v, r] of [[-56, -10, 4], [-46, 2, 4.5], [-34, 14, 3.5], [-58, 20, 4], [-22, 30, 3.5], [16, 24, 3.5], [30, 30, 4], [50, 26, 4], [-38, -46, 4], [-6, -40, 3.5], [8, -34, 3.5], [20, -26, 3], [62, -6, 4], [-60, 4, 4], [-44, 36, 4], [-30, 28, 3.5], [0, 32, 3.5], [40, 24, 3.5], [24, 44, 4], [-26, -40, 3.5], [44, -26, 4], [-2, -54, 4], [56, -24, 3.5]]) if (inMap(u, v, 3)) pines.push(Cc('forest', u, v, r, 1));
      const rocks = []; for (const [u, v, r] of [[-30, -6, 1.4], [-4, -12, 1.2], [14, 8, 1.3], [-56, -44, 1.2], [44, 0, 1.1], [-10, 2, 1.2]]) if (inMap(u, v, 2)) rocks.push(Cc('rocks', u, v, r, 0));
      return { W: 130, H: 84, look: { ground: ['#6e6a58', '#5e6048', '#7c786a'], grass: '#5a6a32', road: '#4a4a48', rock: ['#6e6c66', '#9a968c'], strata: 1 }, softRoads: 3.4, cover: ['rocks', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1, rocky: 1,
        canyon: { pts: ROAD.map(([u, v]) => p(u, v)), hw: [9, 10, 11, 15, 16, 14, 13, 12.5, 12, 11, 10], h: 10, edge: 5 },
        hills: [], plates: [],
        river: { src: 1, pts: [p(-12, -44), p(-9, -30), p(-6, -18), p(-3, -4), p(0, 8), p(4, 20), p(6, 32), p(10, 46)], w: 7, rapid: 1 },
        bridge: 'stone',
        /* 2026-12-06: маршруты начинаются в видимой части каньона — начало дороги (u −70…−38) за краем карты, отряд появлялся там и застревал у стены */
        routes: [[[-30, -23]].concat(ROAD.filter(([u]) => u > -30 && u < 44), [[44, 7]]).map(([u, v]) => p(u, v)), [p(-32, -20), p(-24, -14), p(-16, -6)]],
        plazas: [Object.assign(q(-18, -14), { r: 5 }), Object.assign(q(-44, -32), { r: 3 }), Object.assign(q(20, 0), { r: 3 }), Object.assign(q(56, 8), { r: 3 })],
        lm: Object.assign({ k: 'pylon' }, q(30, -70)),
        obs: pines.concat(rocks, [
          B('booth', -22, -24, 3.6, 3.2, 1, 0.6), B('slight', -16, -24, 1.4, 1.4, 1, 0, { beam: q(10, 0) }), B('jbarr', -26, -12, 9, 1, 0, 0.75), B('jbarr', -10, -18, 8, 1, 0, 0.5),
          B('bags', -30, -14, 4, 1.2, 0, 0.75), B('bags', -12, -21, 4, 1.2, 0, 0.5), B('crates', -28, -18, 2.2, 1.2, 0, 0.6), Cc('barrels', -24, -28, 1.1, 0),
          B('tanker', -46, -44.5, 9, 2.8, 1, 0.15, { sand: 0 }), B('tanker', 60, 4.2, 9, 2.8, 1, -0.18), B('truck', 14, -6, 7, 2.6, 1, -0.25, { sand: 0 }),
          B('camo', 30, -36, 8, 6, 1, 0.1), B('crates', 26, -34, 2.2, 1.2, 0, 0.2)]),
        props: props.concat([pr('agallery', 36, 3.2, r2(-Math.atan2(3, 14)), { w: 22, d: 10.5 }), pr('barrier', -18, -15, r2(-Math.atan2(10, 12)) + Math.PI / 2, { up: 1 }), pr('czech', -20, -6, 0.4), pr('czech', -14, -20, 1.1),
          pr('chev', -40, -26, 0.6), pr('chev', 4, 6, -0.2), pr('chev', 54, 14, -0.2), pr('chev', -58, -44, 0.2), pr('net', 34, -34, 0)])
      };
    })(),
    // гл. 6, миссия 4: склад горючего (по картинке) — резервуары 3×2, двойной забор (внутр. u −38…50, v −42…18; внешн. +4), ворота u 30…36,
    // труба входит под забор у u −24…−20. Кадр p(u, v): v > 0 — к зрителю
    s6m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const fence = [], run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));   // секции ровно по длине + нахлёст на углах
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t; if (inMap(u, v, -4)) fence.push(B('fence', r2(u), r2(v), r2(L / N + (k === 0 || k === N - 1 ? 0.25 : 0.05)), 0.3, 1, da)); } };
      run(-38, 18, -26, 18); run(-20, 18, 30, 18); run(36, 18, 50, 18); run(-38, -42, -38, 18); run(-38, -42, 50, -42); run(50, -42, 50, 18);
      run(-42, 22, -26, 22); run(-20, 22, 30, 22); run(36, 22, 54, 22); run(-42, -46, -42, 22); run(-42, -46, 54, -46); run(54, -46, 54, 22);
      const tanks = []; let ti = 0; for (const v of [-30, -10]) for (const u of [-24, 0, 24]) tanks.push(B('ftank', u, v, 16, 16, 1, 0, { grey: (ti++ % 3 === 1) ? 1 : 0, th: 10 + (ti % 2) * 1.5 }));
      const PA = [-66, 46], PB = [-25, 20], pipe = []; { const L = Math.hypot(PB[0] - PA[0], PB[1] - PA[1]), N = Math.ceil(L / 16), da = r2(-Math.atan2(PB[1] - PA[1], PB[0] - PA[0]));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; pipe.push(pr('bigpipe', r2(PA[0] + (PB[0] - PA[0]) * t), r2(PA[1] + (PB[1] - PA[1]) * t), da, { w: r2(L / N + 0.3) })); } }
      const lamps = []; for (const [u, v] of [[-36, -12], [-36, 8], [12, 4], [-12, -40], [12, -40], [36, -40], [36, 4], [-24, 4], [24, 14], [40, 28], [-30, 28]]) lamps.push(pr('lamp', u, v));
      return { W: 130, H: 84, look: { ground: ['#5a5a54', '#4e4e48', '#66665e'], grass: '#4a5a2e', road: '#3e3e3c' }, softRoads: 2.6, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(-58, 44), p(-44, 35.5), p(-32, 28), p(-22, 22.5), p(-21.5, 18), p(-20, 10), p(-14, 3.5), p(0, 3)], [p(40, 46), p(34, 32), p(33, 20), p(31, 8), p(20, 3.5), p(6, 3)]],
        plazas: [Object.assign(q(2, 3), { r: 3 }), Object.assign(q(-50, 30), { r: 3 }), Object.assign(q(30, 32), { r: 3 })],
        lm: Object.assign({ k: 'tankfarm' }, q(30, -80)),
        obs: fence.concat(tanks, [
          B('pumpshed', -5, 11, 12, 7, 1, 0), B('loadrack', 44, -18, 36, 9, 1, -Math.PI / 2), B('brickwt', -56, 0, 7, 7, 1, 0), B('kpp', 42, 12, 7, 5, 1, 0),
          B('wtower', -34, -38, 3, 3, 1, 0, { beam: q(-10, -20) }), B('wtower', -34, 14, 3, 3, 1, 0, { beam: q(-50, 40) }), B('wtower', 47, 15, 3, 3, 1, 0, { beam: q(30, 40) }),
          B('tanker', 46, 32, 9, 2.8, 1, 0.3), B('tanker', 50, 40, 9, 2.8, 1, 0.3), B('crates', -30, 8, 2.2, 1.2, 0, 0.1), Cc('barrels', 16, 10, 1.1, 0), Cc('barrels', -34, -20, 1, 0),
          Cc('forest', -58, 32, 4.5, 1), Cc('forest', -40, 40, 4, 1), Cc('forest', -64, 16, 4, 1), Cc('forest', -12, 40, 4, 1), Cc('forest', 12, 36, 3.5, 1), Cc('forest', -54, -28, 4, 1)]),
        props: pipe.concat(lamps, [pr('pportal', -23, 18, 0, { w: 6.2 }), pr('pportal', -23, 22, 0, { w: 6.2 }), pr('hgate', 33, 18, 0, { w: 6 }), pr('hgate', 33, 22, 0, { w: 6 }), pr('barrier', 30.6, 26, 0, { up: 1 }),
          pr('prack', 0, -20, 0, { w: 74 }), pr('prack', -12, -12, -Math.PI / 2, { w: 32 }), pr('prack', 12, -12, -Math.PI / 2, { w: 32 }), pr('prack', 0, 0, 0, { w: 60, lo: 1 }),
          pr('lot', 6, -12, 0, { w: 92, d: 62 }), pr('shrub', -44, 30), pr('shrub', -30, 36), pr('shrub', -52, 40), pr('shrub', -26, 30), pr('shrub', -48, 24)])
      };
    })(),
    // гл. 6, миссия 5: радарная станция (по картинке) — вершина в (4, −14), плато r 32, забор r 27, ворота КПП на луче к (−0.6, 0.8).
    // Кадр p(u, v): v > 0 — к зрителю
    s6m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const OU = 4, OV = -14, RF = 27, GA = Math.atan2(0.8, -0.6);
      const fence = [], run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t; if (inMap(u, v, -4)) fence.push(B('fence', r2(u), r2(v), r2(L / N + (k === 0 || k === N - 1 ? 0.25 : 0.05)), 0.3, 1, da)); } };
      const V = k => { const a = GA + (10 + k * 20) * Math.PI / 180; return [OU + Math.cos(a) * RF, OV + Math.sin(a) * RF]; };
      for (let k = 0; k < 17; k++) { const [a0, b0] = V(k), [a1, b1] = V(k + 1); run(a0, b0, a1, b1); }   // 17 сплошных пролётов
      { const [a0, b0] = V(17), [a1, b1] = V(0), mu = (a0 + a1) / 2, mv = (b0 + b1) / 2, du = (a1 - a0), dv = (b1 - b0), L = Math.hypot(du, dv), eu = du / L, ev = dv / L;   // пролёт с воротами: забор до створок
        run(a0, b0, mu - eu * 3, mv - ev * 3); run(mu + eu * 3, mv + ev * 3, a1, b1); }
      const G = [OU + Math.cos(GA) * RF, OV + Math.sin(GA) * RF], GD = r2(-Math.atan2(Math.cos(GA), -Math.sin(GA)));
      const plates = []; for (let k = 0; k < 6; k++) plates.push(Object.assign(q(OU, OV), { r: 32 + k * 2.6, h: 1.35 }));   // террасы-кольца: плато с ровной вершиной
      const bags = []; for (const a of [40, 75, 110, 200, 245, 300, 335]) { const r = a * Math.PI / 180, u = OU + Math.cos(r) * (RF - 2.2), v = OV + Math.sin(r) * (RF - 2.2); bags.push(B('bags', r2(u), r2(v), 4.2, 1.2, 0, r2(-r + Math.PI / 2))); }
      const rocks = []; for (const [u, v, r] of [[40, 40, 1.6], [33, 30, 1.4], [26, 34, 1.8], [38, 22, 1.3], [20, 26, 1.4], [28, 18, 1.2], [44, 30, 1.8], [-50, 30, 1.6], [-30, 46, 1.6], [10, 40, 1.4]]) if (inMap(u, v, 2)) rocks.push(Cc('rocks', u, v, r, 0));
      const trees = []; for (const [u, v, r] of [[-56, 20, 4.5], [-58, 0, 4], [-48, -26, 4], [56, 6, 4], [60, -20, 4], [52, 34, 3.5], [-4, 44, 3.5], [-56, 40, 4]]) if (inMap(u, v, 3)) trees.push(Cc('forest', u, v, r, 1));
      return { W: 130, H: 84, look: { ground: ['#7a7a4a', '#6a6c3e', '#8a8656'], grass: '#7a8a3a', road: '#8a6e4e' }, softRoads: 2.8, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates,
        trenches: [[p(36, -6), p(38, -12), p(37, -18), p(39, -24)], [p(-24, -2), p(-27, -8), p(-26, -14)]],
        routes: [[p(-46, 44), p(-28, 38), p(-38, 28), p(-24, 22), p(G[0] - 3, G[1] + 6), p(G[0], G[1]), p(-4, -2), p(2, -8)], [p(36, 46), p(31, 34), p(24, 24), p(12, 19), p(-2, 16), p(G[0] + 1, G[1] + 4), p(G[0], G[1])]],
        plazas: [Object.assign(q(2, -8), { r: 4 }), Object.assign(q(-30, 32), { r: 3 }), Object.assign(q(26, 28), { r: 3 })],
        lm: Object.assign({ k: 'radar' }, q(-60, -80)),
        obs: fence.concat(bags, rocks, trees, [
          B('radarst', 14, -26, 12, 12, 1, 0), B('radome', 22, -12, 10, 10, 1, 0), B('mast', 26, -26, 1.8, 1.8, 1, 0), B('relay', -10, -24, 16, 8, 1, 0.1),
          B('kung', 2, 0, 6.5, 2.6, 1, 0.3), B('kung', 12, -4, 6.5, 2.6, 1, 0.1), B('kpp', G[0] - 1.6, G[1] - 6.2, 5, 4, 1, GD),
          Cc('barrels', 20, 0, 1.2, 0), Cc('barrels', -2, -14, 1, 0), B('tankpen', 28, -2, 6, 3, 1, 0.2), B('crates', -16, -12, 2.2, 1.2, 0, 0.2), B('camo', -18, -14, 7, 5, 1, 0.1)]),
        props: [pr('barrier', G[0] - 2.6, G[1], GD, { up: 1 }), pr('czech', -18, 18, 0.3), pr('czech', -10, 20, 1.1), pr('czech', -4, 19, 0.6),
          pr('genset', 8, -16, 0.2), pr('genset', 4, -18, 0.2), pr('genset', 0, -20, 0.2), pr('cables', 6, -14, 0.4, { w: 18 }), pr('cables', 14, -14, 1.4, { w: 14 }), pr('cables', -2, -18, -0.3, { w: 12 }),
          pr('lot', OU, OV - 1, 0, { w: 38, d: 34 }), pr('lamp', -6, 6), pr('lamp', 18, 4), pr('lamp', -16, -6), pr('lamp', 24, -22), pr('lamp', G[0] - 4, G[1] + 3),
          pr('shrub', 30, 38), pr('shrub', 18, 30), pr('shrub', 40, 16), pr('shrub', -40, 18), pr('shrub', -20, 32), pr('shrub', 0, 30), pr('shrub', -46, 6)]
      };
    })(),
    // гл. 6, миссия 6: штаб у гавани (по картинке) — море слева сзади (кромка v ≈ −22 при u < −14), штаб (30, −22), ограда по v = 8 (ворота u 14…22)
    // и по u = −14 до набережной. Кадр p(u, v): v > 0 — к зрителю
    s6m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const fence = [], run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 5)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t; fence.push(B('ironfence', r2(u), r2(v), r2(L / N + 0.05), 0.6, 1, da)); } };
      run(-14, 8, 14, 8); run(22, 8, 48, 8); run(-14, -21, -14, 8);
      const quay = []; for (let u = -96; u < -14; u += 8) quay.push(B('quay', u + 4, -21, 8.05, 1.6, 1, 0, { y0: -0.05 }));
      const crates = []; for (const [u, v, w, d, da] of [[-14, 26, 2.2, 1.2, 0.1], [-12, 30, 2.2, 1.2, -0.2], [-16, 34, 2.2, 1.2, 0], [30, 24, 2.2, 1.2, 0.2], [28, 28, 2.2, 1.2, 0], [-20, -14, 2.2, 1.2, 0.3], [-30, -14, 2.2, 1.2, 0]]) crates.push(B('crates', u, v, w, d, 0, da));
      return { W: 130, H: 84, look: { ground: ['#6e6c66', '#62605a', '#7a7872'], grass: '#5a6a3a', road: '#55534e' }, softRoads: 2.4, cover: ['crates', 'barrels'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-150, -56), p(-60, -56), p(-24, -58), p(-6, -80), p(6, -126)], w: 68 },
        routes: [[p(8, 46), p(10, 30), p(14, 18), p(18, 8), p(22, -2), p(28, -6)], [p(-56, 40), p(-52, 16), p(-30, 12), p(-6, 13), p(12, 12), p(18, 8)]],
        plazas: [Object.assign(q(26, -4), { r: 4 }), Object.assign(q(-30, 4), { r: 3 }), Object.assign(q(10, 30), { r: 3 })],
        lm: Object.assign({ k: 'hangar' }, q(80, -80)),
        obs: fence.concat(quay, crates, [
          B('admhq', 30, -22, 40, 26, 1, 0), B('sentry', 12.4, 10, 1.5, 1.5, 1, 0), B('sentry', 23.6, 10, 1.5, 1.5, 1, 0),
          B('warship', -44, -33, 36, 7, 1, 0, { float: 0.35 }), B('pboat', -74, -27, 7, 2.4, 1, 0.05, { float: 0.5 }), B('pboat', -66, -27.5, 7, 2.4, 1, -0.05, { float: 0.5 }),
          B('mole', -40, -52, 40, 5, 1, 0.08), B('lhouse', -62, -54, 4.5, 4.5, 1, 0), B('pcrane', -22, -14, 9, 7, 1, 0),
          B('pakhaus', -36, 26, 24, 13, 1, 0), B('pakhaus', 34, 19, 16, 10, 1, 0), B('pakhaus', -46, -6, 16, 11, 1, Math.PI / 2),
          B('oldcar', 2, 19, 4.6, 1.9, 1, 0.3), B('oldcar', 46, -2, 4.6, 1.9, 1, -0.2), B('truck', 36, 12, 7, 2.6, 1, 0.1, { sand: 0 }), B('tarpstack', -22, 22, 5, 3.5, 1, 0.1), Cc('barrels', -8, 40, 1.1, 0), Cc('barrels', -28, -16, 1, 0)]),
        props: [pr('lot', 22, -2, 0, { w: 74, d: 22 }), pr('lot', 12, 26, 0, { w: 30, d: 44 }), pr('lot', -40, -14, 0, { w: 60, d: 16 }),
          pr('flowerbed', 6, -4, 0, { w: 8, d: 4 }), pr('flowerbed', 42, -4, 0, { w: 8, d: 4 }), pr('flowerbed', 24, 2, 0, { w: 6, d: 3 }),
          pr('lamp', 2, 2), pr('lamp', 14, -6), pr('lamp', 34, 2), pr('lamp', 48, -8), pr('lamp', 12, 22), pr('lamp', -6, 20), pr('lamp', -40, -18), pr('lamp', -60, -18),
          pr('bench', 0, -6, 0), pr('bench', 50, 0, 0), pr('bench', 38, 6, Math.PI), pr('hgate', 18, 8, 0, { w: 8 }), pr('net', -26, 30, 0), pr('drums', -20, -18)]
      };
    })(),
    // гл. 7, миссия 1: тропа в чаще (по картинке) — развилка у (4, 0), ручей справа (u ≈ 34…74), настил на дереве (−14, −20)
    // Кадр p(u, v): v > 0 — к зрителю
    /* 2026-12-19 «Снабжение» — нарисованные карты по картинкам tools/art/maps/d_*.png. Кадр как у s7m1: p(u, v), v > 0 — к зрителю */
    // «Лесной конвой» (d_les): лесовозка снизу слева вверх направо, колонна из трёх лесовозов, передний упёрся в поваленное дерево;
    // лагерь мародёров с костром за дорогой, вагончик и штабеля на вырубке у зрителя, ручей слева, стена тропического леса по краям
    d_les: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const RD = 0.65;   // направление дороги (в кадре u, v)
      const R1 = [[-50, 40], [-36, 30], [-22, 19], [-8, 8], [6, -2], [20, -13], [34, -24], [46, -33]], R2 = [[-8, 8], [-14, -6], [-12, -18]];   // R2 — тропа к лагерю
      const ST = [[-26, -58], [-36, -40], [-46, -24], [-56, -10], [-68, 4], [-80, 16]];
      const TREES = [[-44, -6, 3.2, 1.15, 1], [-30, -40, 3, 1.1], [-12, -44, 3, 1.05], [8, -46, 3.2, 1.1], [26, -50, 3, 1], [-58, 22, 3, 1.1], [64, 12, 3, 1], [70, -10, 3, 1.05], [44, -52, 3, 1], [-52, 8, 2.8, 0.95], [-62, -22, 3, 1], [58, -40, 3, 1.05]];   // у зрителя (v > 20) больших деревьев нет — не закрывают обзор
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s, hide]) => Cc('jtree', u, v, r, 1, hide ? { s, hide: 1 } : { s }));
      const obs = [
        B('truck', 9, 1, 9, 2.6, 1, RD, { logs: 1 }), B('truck', 24, -10.5, 9, 2.6, 1, RD, { logs: 1 }), B('truck', 39, -22, 9, 2.6, 1, RD, { logs: 1 }),   // у обочины — путь отряда свободен
        B('jlog', 56, -42, 18, 1.8, 1, RD - Math.PI / 2 + 0.25),
        // лагерь за дорогой: костёр, навес, бочки, ящики, полукольцо мешков
        Cc('campfire', -12, -24, 1.2, 0), B('tent', -2, -32, 6.5, 4.5, 1, RD - 0.2), B('crates', -20, -28, 2.2, 1.2, 0, 0.3), Cc('barrels', -24, -22, 0.9, 0), Cc('barrels', -6, -36, 0.8, 0),
        B('bags', -16, -14, 4.2, 1, 0, RD + 0.2), B('bags', -4, -16, 4.2, 1, 0, RD - 0.1), B('jbarr', 10, -18, 3.2, 0.7, 0, RD), B('jbarr', 28, -36, 3.2, 0.7, 0, RD + 0.1),
        // штабеля брёвен (по пояс — укрытия)
        B('logpile', -28, -8, 8, 3.2, 0, RD + 0.15, { hh: 1.4 }), B('logpile', 14, 22, 9, 3.4, 0, RD - 0.1, { hh: 1.4 }), B('logpile', 48, -8, 8, 3, 0, RD + 0.3, { hh: 1.3 }),
        // у зрителя: мешки, бочки, ящики у колонны
        B('bags', -14, 10, 4.4, 1, 0, RD), B('bags', 4, 12, 4.2, 1, 0, RD + 0.1), Cc('barrels', 10, 6, 0.9, 0), B('crates', 18, 2, 2.2, 1.2, 0, 0.2), B('jbarr', -18, 2, 3.2, 0.7, 0, RD - 0.2),
        // вырубка справа: вагончик, ящики, шины, навес
        B('kung', 46, 8, 8, 3, 1, RD - 0.35), B('crates', 38, 12, 2.2, 1.2, 0, 0.4), B('crates', 40, 15, 1.6, 1.1, 0, 0.1), Cc('barrels', 52, 16, 0.8, 0), B('camo', 58, 22, 6, 4.5, 1, RD - 0.3)];
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m * 0.7 || dseg(ST, u, v) < 6.5 || TREES.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 0.6) || obs.some(o => { const c = o.r || Math.max(o.w, o.d) / 2; const [x, z] = [o.x, o.z]; const [ox, oz] = p(u, v); return Math.hypot(ox - x, oz - z) < c + 2.2; });
      const under = []; let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let u = -70; u <= 80; u += 3.6) for (let v = -60; v <= 52; v += 3.6) { const uu = u + (rnd() - 0.5) * 2.6, vv = v + (rnd() - 0.5) * 2.6; if (!inMap(uu, vv, 1) || busy(uu, vv, 3.4) || dseg(R1, uu, vv) < 24 && !(vv > 30) || rnd() < 0.25) continue;   // вырубка вдоль дороги — открытая
        const k = rnd(); if (k < 0.45) under.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.1 + rnd() * 0.8 })); else if (k < 0.62) under.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.72) under.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.8) under.push(pr('shrub', uu, vv)); else if (k < 0.86) under.push(pr('stump', uu, vv, rnd() * 6.28)); }
      const rocks = []; for (const [u, v, r] of [[-40, -30, 2], [-50, -16, 1.8], [-34, 20, 2.2], [-60, 2, 1.6], [-44, -40, 1.6], [26, 34, 2.2], [-4, 30, 1.8]]) if (inMap(u, v, 2)) rocks.push(Cc('rocks', u, v, r, 0, { moss: 1 }));
      const stumps = [[-6, -10], [-24, 4], [24, 8], [30, 20], [44, 0], [-30, 14], [8, -24], [54, -18], [36, 4]].map(([u, v]) => pr('stump', u, v, (u * 7 + v) % 6));
      return { W: 130, H: 84, look: { ground: ['#4e4826', '#423e20', '#5a5230'], grass: '#3e6a20', road: '#7c5432', wet: 1, jungle: 1 }, softRoads: 3.4, cover: ['logs', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: ST.map(([u, v]) => p(u, v)), w: 8, src: 1 },
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(12, -6), { r: 9 }), Object.assign(q(-10, -22), { r: 3.5 }), Object.assign(q(30, -22), { r: 4 })],
        lm: Object.assign({ k: 'bunker' }, q(40, -90)),
        obs: trees.concat(rocks, obs),
        props: under.concat(stumps, [pr('mudtrack', 6, -2), pr('mudtrack', 30, -20), pr('drums', -22, -26), pr('palm', -36, 34, 0, { s: 1.3 }), pr('palm', 58, -24, 0, { s: 1.2 }), pr('palm', -2, 24, 0, { s: 1.2 }), pr('lantern', 44, 4)])
      };
    })(),
    // «Угольный разрез» (d_ugol): дорога снизу слева спускается в карьер и уходит направо к экскаватору; транспортёр с будкой слева,
    // кучи угля в центре и справа, самосвал на развороте, будка учётчика с маскировочной сетью справа, уступы карьера по краям
    d_ugol: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const R1 = [[-52, 44], [-40, 32], [-26, 20], [-12, 10], [2, 2], [16, -4], [30, -10], [42, -14]], R2 = [[2, 2], [-4, -12], [-2, -28]];
      const props = [];
      for (const [u, v, r] of [[-18, 16, 1.6], [10, 0, 1.8], [24, -8, 1.2], [-34, 26, 1.4], [36, -12, 1.2]]) props.push(pr('puddle', u, v, 0, { r, col: '#3a3a3a' }));
      for (const [u, v] of [[-8, -2], [20, -16], [36, 6], [-22, -18], [12, 14]]) props.push(pr('lantern', u, v, 0));
      props.push(pr('mudtrack', 0, 4), pr('mudtrack', 26, -8));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, ground: ['#2e2c2a', '#383532', '#27252a'], grass: '#3a3832', road: '#4a4440' }, softRoads: 3, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(6, -2), { r: 8 }), Object.assign(q(-2, -26), { r: 4 }), Object.assign(q(36, -14), { r: 4.5 })],
        lm: Object.assign({ k: 'headframe' }, q(20, -100)),
        obs: [
          // уступы карьера: задний борт, левый склон, правый нижний обрыв
          B('rockmass', 4, -52, 150, 22, 1, 0, { hh: 9 }), B('rockmass', 20, -38, 50, 8, 1, 0, { hh: 3.5 }), B('rockmass', -60, -16, 20, 40, 1, 0.2, { hh: 7 }), B('rockmass', -56, 18, 14, 22, 1, 0.3, { hh: 5 }),
          B('rockmass', 40, 40, 50, 14, 1, -0.1, { hh: 4 }), B('rockmass', 6, 46, 26, 10, 1, 0.2, { hh: 3.5 }), B('rockmass', 64, 16, 14, 22, 1, -0.3, { hh: 6 }),
          B('conveyor', -27, -12, 40, 2.6, 1, 0.82, { h0: 1.2, h1: 8, house: 1 }),
          B('excav', 44, -28, 14, 7, 1, 2.4), B('haul', 12, -10, 10, 5, 1, 2.6),
          Cc('spoil', 26, -20, 6.5, 1), Cc('spoil', -10, -26, 5, 1), Cc('spoil', 48, -6, 4.2, 1), Cc('spoil', -2, -40, 4, 1), Cc('spoil', 30, 30, 3.2, 1), Cc('spoil', -34, -26, 4.4, 1), Cc('rocks', -36, 22, 2.4, 0), Cc('rocks', 8, 30, 2, 0), Cc('rocks', 50, 28, 2.2, 0),
          B('shed', 40, 18, 7, 5, 1, 0.65), B('camo', 30, 18, 6, 4, 1, 0.65), B('crates', 46, 24, 2.2, 1.2, 0, 0.3), Cc('barrels', 34, 24, 0.9, 0),
          // укрытия бандитов
          B('jbarr', -6, 8, 3.2, 0.7, 0, 0.3), B('jbarr', 14, 6, 3.2, 0.7, 0, -0.2), B('jbarr', 4, -16, 3.2, 0.7, 0, 0.6), B('jbarr', 30, -2, 3.2, 0.7, 0, 0.1), B('jbarr', -20, 26, 3.2, 0.7, 0, 0.4),
          B('bags', -16, 2, 4.2, 1, 0, 0.4), B('bags', 20, 4, 4.2, 1, 0, -0.1), B('bags', -8, -14, 4.2, 1, 0, 0.7), B('bags', 24, 12, 4.4, 1, 0, 0.6), B('bags', 36, -2, 4, 1, 0, 0.2),
          B('crates', -24, 8, 2.2, 1.2, 0, 0.3), B('crates', 8, -22, 2.2, 1.2, 0, 0.6), B('crates', 18, -26, 2.4, 1.4, 0, 0.1), Cc('barrels', -30, 12, 1, 0), Cc('barrels', -12, -18, 0.9, 0), Cc('barrels', 22, -4, 0.9, 0),
          B('fmast', -4, -4, 3, 3, 1, 0.6), B('fmast', 34, -22, 3, 3, 1, -0.6), B('fmast', 52, 10, 3, 3, 1, -1)],
        props
      };
    })(),
    // «Эшелон с рудой» (d_ruda): путь по диагонали от переезда (внизу слева) к тоннелю (вверху справа), стрелка у переезда, состав из
    // тепловоза и думпкаров с рудой, будка стрелочника с семафором слева, штабели шпал и рельсов, лагерь бандитов под сетью справа
    d_ruda: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const PH = -0.56, cs = Math.cos(PH), sn = Math.sin(PH), DA = -PH, T = (s, off) => [r2(6 + s * cs - off * sn), r2(-6 + s * sn + off * cs)];
      const TB = (t, s, off, w, d, h, ex) => { const [u, v] = T(s, off); return B(t, u, v, w, d, h, DA, ex); }, TP = (k, s, off, ex, da = DA) => { const [u, v] = T(s, off); return pr(k, u, v, da, ex); };
      const props = [], obs = [];
      for (let s = -120; s <= 110; s += 10) { const [u, v] = T(s, 0), [x, z] = p(u, v); if (z > -48 && x > -20 && x < 150 && z < 60) props.push(TP('rails', s, 0, { w: 10.1 })); }
      for (let s = -14; s <= 110; s += 10) { const [u, v] = T(s, -4.6), [x, z] = p(u, v); if (z > -48 && x < 150) props.push(TP('rails', s, -4.6, { w: 10.1 })); }   // запасной путь за стрелкой
      props.push(TP('rails', -21, -2.3, { w: 9.4 }, DA + 0.25));   // стрелочный перевод
      // состав на запасном пути: тепловоз передом к переезду, думпкары с рудой к тоннелю
      obs.push(TB('armloco', 4, -4.6, 14, 3.2, 1), TB('dumpcars', 19, -4.6, 15, 3.1, 1), TB('dumpcars', 35, -4.6, 15, 3.1, 1), TB('dumpcars', 51, -4.6, 15, 3.1, 1));
      // переезд: дорога поперёк пути при s = −30
      const [xu, xv] = T(-30, 0), nU = -sn, nV = cs;   // нормаль к пути — к зрителю
      const RD = [[xu + nU * 50, xv + nV * 50], [xu + nU * 24, xv + nV * 24], [xu + nU * 8, xv + nV * 8], [xu, xv], [xu - nU * 10, xv - nV * 10], [xu - nU * 22 + 6, xv - nV * 22]];
      const R2 = [[xu + nU * 14, xv + nV * 14], [xu + nU * 14 + 20, xv + nV * 14 - 6], [xu + nU * 14 + 46, xv + nV * 14 - 16]];   // проезд вдоль путей к лагерю
      const trees = []; for (const [u, v] of [[-48, -14], [-56, 4], [-40, -30], [-22, -40], [-60, 22], [58, 30], [64, 8], [30, 44], [-4, 44], [44, -46], [64, -20]]) if (inMap(u, v, 3)) trees.push(Cc('orchard', u, v, 3.2, 1));
      return { W: 130, H: 84, look: { ground: ['#6e5e40', '#625238', '#786848'], grass: '#8a7a34', road: '#7a6448', decid: 1 }, softRoads: 3, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [RD.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(...T(-24, 9)), { r: 8 }), Object.assign(q(...T(14, 10)), { r: 4 }), Object.assign(q(...T(40, 11)), { r: 5 })],
        lm: Object.assign({ k: 'headframe' }, q(30, -100)),
        obs: obs.concat(trees, [
          B('rockmass', 70, -40, 30, 18, 1, 0.3, { hh: 9 }), B('rockmass', -36, 46, 22, 10, 1, 0.1, { hh: 3 }), B('rockmass', 52, 44, 24, 10, 1, -0.2, { hh: 3.5 }), B('rockmass', -64, -30, 20, 18, 1, 0.3, { hh: 6 }),
          // будка стрелочника, бочки, шпалы слева от переезда
          B('shed', ...T(-40, -12), 7, 5, 1, DA), Cc('barrels', ...T(-32, -14), 1, 0), B('crates', ...T(-46, -8), 2.2, 1.2, 0, DA), B('sleepers', ...T(-46, 8), 7, 3, 0, DA), B('sleepers', ...T(-52, 4), 6, 3, 0, DA),
          B('jbarr', ...T(-38, 9), 3.2, 0.7, 0, DA), B('jbarr', ...T(-8, -12), 3.2, 0.7, 0, DA),
          // штабель рельсов и блоки у зрителя справа от переезда
          B('sleepers', ...T(-10, 12), 9, 3, 0, DA), B('cblocks', ...T(4, 18), 6, 3, 0, DA), Cc('barrels', ...T(-18, 14), 0.9, 0), B('jbarr', ...T(-22, 18), 3.2, 0.7, 0, DA + 0.3),
          // лагерь бандитов под сетью: мешки, ящики
          B('camo', ...T(28, 14), 9, 6, 1, DA), B('bags', ...T(14, 6), 4.4, 1, 0, DA), B('bags', ...T(24, 6), 4.4, 1, 0, DA), B('crates', ...T(36, 18), 2.4, 1.4, 0, DA), B('crates', ...T(20, 18), 2.2, 1.2, 0, DA + 0.3),
          B('jbarr', ...T(38, 7), 3.2, 0.7, 0, DA), B('bags', ...T(48, 8), 4.4, 1, 0, DA), Cc('barrels', ...T(44, 16), 0.9, 0),
          B('camo', ...T(2, -15), 7, 5, 1, DA), B('bags', ...T(-6, -10), 4.2, 1, 0, DA), Cc('barrels', ...T(8, -16), 0.9, 0)]),
        props: props.concat([TP('xing', -30, 0, { w: 7, dd: 5 }), TP('semaphore', -26, -8, {}), TP('semaphore', 62, 5, {}), pr('gravel', ...T(-30, 8)), pr('gravel', ...T(10, 8)),
          pr('lamp', ...T(-34, -9)), pr('lamp', ...T(30, 20)), pr('drums', ...T(26, 20)), pr('sacks', ...T(32, 8))])
      };
    })(),
    // «Склад радиодеталей» (d_radio): двор склада за забором; кирпичный ангар с рампой сзади, фургон и бочки слева, штабели коробок
    // и электроники посередине, катушки кабеля справа; отряд входит через пролом в переднем заборе (внизу слева)
    d_radio: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const obs = [], L = (t, u0, v0, u1, v1, d, step, ex) => { const Ln = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(Ln / step)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t2 = (k + 0.5) / N, u = r2(u0 + (u1 - u0) * t2), v = r2(v0 + (v1 - v0) * t2); if (inMap(u, v, 0)) obs.push(B(t, u, v, r2(Ln / N + 0.05), d, 1, da, ex)); } };
      // забор двора: передний (рабица) с проломом u −30…−16, левый — бетонные плиты, правый — рабица
      L('fence', -70, 26, -30, 26, 0.3, 4); L('fence', -16, 26, 90, 26, 0.3, 4); L('pfence', -48, -60, -48, 26, 0.4, 4); L('fence', 66, -60, 66, 26, 0.3, 4);
      obs.push(B('ruinwall', -32, 27, 3, 1, 1, 0.2), B('ruinwall', -14, 27, 2.6, 1, 1, -0.3));   // обломки плит по краям пролома
      const props = [];
      for (const [u, v, r] of [[-20, 10, 1.8], [4, -4, 1.4], [30, 6, 1.6], [-36, -8, 1.4], [12, 18, 1.2], [44, -14, 1.2]]) props.push(pr('puddle', u, v, 0, { r, col: '#4a4a44' }));
      for (const [u, v] of [[-40, -28], [-6, -30], [30, -30], [50, 0], [-30, 12]]) props.push(pr('lamp', u, v));
      return { W: 130, H: 84, look: { decid: 1, noGrass: 1, city: 1, ground: ['#4e4a44', '#46423c', '#57534c'], grass: '#4e4a44', road: '#3e3c38' }, softRoads: 1.6, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(-40, 50), p(-30, 40), p(-24, 26), p(-18, 12), p(-6, 0), p(8, -12), p(18, -22)], [p(-6, 0), p(-30, -10), p(-44, -18)]],
        plazas: [Object.assign(q(6, -10), { r: 8 }), Object.assign(q(36, -20), { r: 4.5 }), Object.assign(q(-38, -16), { r: 4 })],
        lm: Object.assign({ k: 'skyscraper' }, q(-30, -100)),
        obs: obs.concat([
          // ангар с открытыми воротами и рампой
          B('warehouse', 20, -46, 54, 18, 1, 0, { brick: 1 }), B('tvpile', 4, -34, 6, 2.4, 0, 0), B('tvpile', 36, -34, 6, 2.4, 0, 0),
          // фургон, бочки и навес с электроникой слева
          B('kung', -36, -6, 7, 2.6, 1, 0.3), Cc('barrels', -42, 4, 1.1, 0), Cc('barrels', -42, -18, 0.9, 0), B('camo', -32, -30, 10, 6, 1, 0.1), B('tvpile', -30, -24, 7, 2.4, 0, 0.1),
          // штабели коробок посередине
          B('tvpile', -12, -16, 7, 2.4, 0, 0.2, { hh: 1 }), B('tvpile', 6, -24, 8, 2.4, 0, 0, { hh: 1 }), B('tvpile', 22, -24, 7, 2.4, 0, 0.1, { hh: 1 }),
          B('bags', -20, -4, 4.2, 1, 0, 0.3), B('jbarr', -14, -2, 3.2, 0.7, 0, 0.3), B('tvpile', -4, -6, 6, 2.4, 0, 0.3),
          B('bags', 26, -6, 4.4, 1, 0, 0.1), B('tvpile', 32, -2, 6, 2.4, 0, 0.1), B('tvpile', 40, -8, 6, 2.4, 0, 0.4),
          B('jbarr', 8, 8, 3.2, 0.7, 0, 0.1), B('bags', 14, 10, 4.4, 1, 0, 0.1), B('tvpile', 22, 12, 6, 2.4, 0, 0),
          // катушки кабеля и навес справа
          Cc('spool', 48, 8, 1.4, 1), Cc('spool', 52, 14, 1.2, 1), Cc('spool', 44, 16, 1.1, 1), B('camo', 52, 22, 8, 5, 1, 0), B('tvpile', 40, 20, 6, 2.4, 0, 0.1), B('jbarr', 34, 20, 3.2, 0.7, 0, 0),
          B('fmast', 58, -24, 3, 3, 1, 0), B('crates', 48, -22, 2.4, 1.4, 0, 0.2), B('crates', -2, -30, 2.2, 1.2, 0, 0.1), B('crates', 36, -30, 2.2, 1.2, 0, 0),
          // ещё штабели и поддоны — двор плотный, как на картинке
          B('tvpile', -24, -36, 6, 2.4, 0, 0, { hh: 1 }), B('tvpile', 12, -38, 6, 2.4, 0, 0), B('tvpile', 46, -36, 6, 2.4, 0, 0, { hh: 1 }), B('tvpile', -26, 4, 5, 2.4, 0, 0.3),
          B('tvpile', 0, 16, 6, 2.4, 0, 0.1, { hh: 1 }), B('tvpile', 30, 14, 5, 2.4, 0, 0), B('tvpile', 50, -2, 5, 2.4, 0, 0.3), B('tvpile', -8, -40, 5, 2.4, 0, 0), B('bags', -4, 18, 4.4, 1, 0, 0.1),
          B('crates', -16, 14, 2.4, 1.4, 0, 0.3), B('crates', 18, 0, 2.4, 1.4, 0, 0.2), B('crates', 44, 4, 2.4, 1.4, 0, 0.5), Cc('barrels', 14, -32, 0.9, 0), Cc('barrels', 28, 20, 0.9, 0),
          // за забором — заросли и щебень
          Cc('rocks', -40, 34, 2, 0), Cc('rocks', 0, 36, 2.2, 0), Cc('orchard', -62, 30, 3, 1), Cc('orchard', -64, -10, 3, 1), Cc('orchard', 20, 40, 3, 1)]),
        props
      };
    })(),
    // «Лесопильня» (d_saw): цех с пилорамой под навесом в глубине, транспортёр к бункеру и горы опилок справа сзади, водокачка, трактор с
    // прицепом брёвен; штабели досок и брёвен во дворе, конторка слева, ручей с мостиком внизу справа, хвойный лес по краям
    d_saw: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const ST = [[80, -4], [60, 12], [44, 24], [30, 30], [16, 40], [4, 56]];   // ручей внизу справа
      const R1 = [[-50, 44], [-38, 32], [-26, 20], [-14, 8], [-2, -2], [10, -10], [24, -16]], R2 = [[-2, -2], [16, 6], [30, 14], [42, 26], [52, 40]], R3 = [[10, -10], [30, -22], [46, -30]];
      const trees = []; for (const [u, v, r] of [[-56, -6, 3.2], [-60, 12, 3], [-48, -26, 3.2], [-36, -40, 3], [-16, -48, 3.2], [8, -54, 3], [34, -50, 3.2], [58, -40, 3], [70, -20, 3], [-62, 28, 3], [-30, 40, 2.8], [70, 34, 3], [-44, 44, 2.8]]) if (inMap(u, v, 2)) trees.push(Cc('forest', u, v, r, 1));
      const props = [];
      for (const [u, v] of [[-22, -6], [8, 4], [26, -6], [-4, -24]]) props.push(pr('lamp', u, v));
      for (const [u, v] of [[-30, 26], [0, 26], [8, 30], [-12, 34], [-40, 18]]) props.push(pr('stump', u, v, (u + v) % 6));
      props.push(pr('mudtrack', -14, 8), pr('mudtrack', 14, -12), pr('fern', -20, 34), pr('fern', 20, 38), pr('fern', 36, 40));
      return { W: 130, H: 84, look: { ground: ['#6a5a3c', '#5e5034', '#766646'], grass: '#4e6a2a', road: '#7a5e3e', tree: 'pine', treeH: 12 }, softRoads: 3, cover: ['logs', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: ST.map(([u, v]) => p(u, v)), w: 6, src: 1 },
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v)), R3.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(2, -6), { r: 9 }), Object.assign(q(30, -22), { r: 4 }), Object.assign(q(-22, -18), { r: 3.5 })],
        lm: Object.assign({ k: 'watertower' }, q(40, -100)),
        obs: trees.concat([
          // цех и навес с пилорамой, транспортёр к бункеру, опилки, водокачка
          B('barn', -14, -36, 24, 12, 1, 0), B('hayshed', 4, -28, 14, 9, 1, 0), B('logpile', 4, -26, 8, 1.4, 0, 0, { hh: 0.8 }),
          B('conveyor', 22, -40, 26, 2.2, 1, 0, { h0: 1, h1: 9, house: 1, load: '#c8a060' }), Cc('spoil', 30, -30, 5, 1, { col: '#c8a060' }), Cc('spoil', 40, -36, 4.4, 1, { col: '#d0aa6a' }), Cc('spoil', 20, -30, 3.4, 1, { col: '#c09858' }),
          B('landmark', 52, -40, 6, 6, 1, 0, { lm: 'watertower' }),
          B('truck', 44, -16, 6, 2.4, 1, 0.2, { burnt: 0 }), B('logpile', 54, -12, 10, 3, 0, 0.2, { hh: 1.6 }), B('logpile', 60, -26, 9, 3.2, 0, 0, { hh: 1.6 }),
          // конторка, бочки слева
          B('cabin', -40, -12, 9, 6, 1, 0.1), Cc('barrels', -30, -6, 1, 0), B('logpile', -42, 4, 8, 3, 0, 0.3, { hh: 1.4 }),
          // штабели досок и брёвен во дворе
          B('logpile', -26, -18, 8, 2.8, 0, 0.1, { hh: 1.3 }), B('logpile', 16, -18, 9, 3, 0, 0, { planks: 1, hh: 1.3 }), B('logpile', 22, -10, 8, 3, 0, 0, { planks: 1, hh: 1 }),
          B('logpile', -6, -12, 8, 3, 0, 0, { planks: 1, hh: 1.3 }), B('logpile', -12, 0, 8, 3, 0, 0.1, { planks: 1, hh: 1 }), B('logpile', 34, 2, 10, 3.2, 0, 0.2, { hh: 1.5 }), B('logpile', 46, 4, 9, 3, 0, 0.3, { hh: 1.4 }),
          B('jbarr', 2, 4, 3.2, 0.7, 0, 0.2), B('bags', 10, 8, 4.4, 1, 0, 0.2), B('jbarr', 22, 6, 3.2, 0.7, 0, 0.1), B('camo', 30, -6, 5, 4, 1, 0.2), B('crates', 26, -2, 2.4, 1.4, 0, 0.2),
          B('crates', -18, -8, 2.2, 1.2, 0, 0.2), Cc('barrels', 6, -18, 0.9, 0), B('bags', -2, 12, 4.4, 1, 0, 0.3), B('crates', 18, 16, 2.2, 1.2, 0, 0.1),
          B('woodfence', 12, 22, 18, 0.3, 1, 0.5), B('woodfence', 46, 16, 14, 0.3, 1, 0.6),
          Cc('rocks', 30, 38, 2.2, 0, { moss: 1 }), Cc('rocks', 56, 22, 2, 0, { moss: 1 }), Cc('rocks', 10, 46, 2, 0, { moss: 1 }), Cc('rocks', -16, 42, 1.8, 0, { moss: 1 })]),
        props
      };
    })(),
    // «Заброшенная шахта» (d_mine): горный шахтный двор — скала со штольней сзади, копёр в центре, узкоколейка с вагонетками от штольни
    // к отвалам, полуразрушенные бараки слева, ржавые цистерны справа; горная дорога снизу слева
    d_mine: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const props = [];
      const RL = (u0, v0, u1, v1) => props.push(pr('rails', (u0 + u1) / 2, (v0 + v1) / 2, -Math.atan2(v1 - v0, u1 - u0), { w: r2(Math.hypot(u1 - u0, v1 - v0)) }));
      RL(40, -40, 30, -26); RL(30, -26, 14, -8); RL(8, -24, 14, -8); RL(14, -8, 30, 0); RL(30, 0, 46, 4); RL(8, -24, -6, -18); RL(-6, -18, -22, -16);
      for (const [u, v, da] of [[35, -33, 2.2], [22, -17, 2.3], [24, -3, 0.4], [38, 2, 0.25], [-14, -17, 3.05]]) props.push(pr('minecart', u, v, da));
      for (const [u, v] of [[-8, 4], [6, 10], [-20, -30], [24, -16], [36, 14]]) props.push(pr('lantern', u, v, 0));
      for (const [u, v, r] of [[-30, 22, 1.6], [16, 24, 1.8], [-4, 0, 1.0]]) props.push(pr('puddle', u, v, 0, { r, col: '#3a4a44' }));
      props.push(pr('adit', 40, -41, 0));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, ground: ['#4a4640', '#423e38', '#524c44'], grass: '#4a5038', road: '#5a5046' }, softRoads: 2.6, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(-50, 46), p(-38, 34), p(-26, 22), p(-14, 12), p(-2, 4), p(8, -4)], [p(-2, 4), p(-18, -6), p(-30, -16)], [p(8, -4), p(30, -14), p(42, -24)]],
        plazas: [Object.assign(q(4, -4), { r: 8 }), Object.assign(q(-28, -16), { r: 4 }), Object.assign(q(40, -24), { r: 4.5 })],
        lm: Object.assign({ k: 'minehead' }, q(0, -100)),
        obs: [B('rockmass', 6, -54, 150, 24, 1, 0, { hh: 12 }), B('rockmass', -60, -30, 22, 24, 1, 0.3, { hh: 8 }), B('rockmass', 62, -26, 20, 22, 1, -0.3, { hh: 8 }),
          B('rockmass', -66, 30, 20, 14, 1, 0.2, { hh: 4 }), B('rockmass', 52, 40, 26, 14, 1, -0.2, { hh: 4 }), B('rockmass', 4, 50, 24, 10, 1, 0, { hh: 3 }),
          B('headframe', -4, -24, 9, 9, 1, 0, { dark: 1 }),
          // бараки и сараи слева, цистерны справа
          Cc('tank', -38, -10, 3.4, 1, { rust: 1 }), Cc('tank', -40, 2, 3.0, 1, { rust: 1 }), B('shack', -20, -34, 10, 7, 1, 0), B('shack', -32, -26, 8, 6, 1, 0.1),
          B('ruin', 40, 14, 10, 7, 1, -0.2), B('ruin', 30, 30, 9, 6, 1, -0.1), B('shack', 46, -2, 8, 6, 1, -0.2), B('camo', 50, 22, 6, 4, 1, -0.2),
          // отвалы пустой породы
          Cc('spoil', 18, -32, 6, 1, { col: '#4a4640' }), Cc('spoil', 56, -16, 4.4, 1, { col: '#5e5850' }), Cc('spoil', -48, -22, 4, 1, { col: '#6a645a' }),
          // укрытия бандитов
          B('bags', -10, 6, 4.2, 1, 0, 0.4), B('bags', 14, 6, 4.4, 1, 0, -0.1), B('bags', 0, -14, 4.2, 1, 0, 0.2), B('bags', 28, -8, 4.2, 1, 0, 0.3), B('bags', -24, 18, 4.2, 1, 0, 0.6),
          B('crates', -18, -4, 2.4, 1.4, 0, 0.2), B('crates', 18, -18, 2.2, 1.2, 0, 0.5), B('crates', 32, 10, 2.4, 1.4, 0, 0.2), B('crates', -6, 22, 2.2, 1.2, 0, 0.4),
          Cc('barrels', -28, 0, 1.1, 0), Cc('barrels', 20, 14, 1.0, 0), Cc('barrels', 36, -18, 1.0, 0),
          B('fmast', -30, -24, 3, 3, 1, 0.6), B('fmast', 30, -26, 3, 3, 1, -0.6),
          Cc('forest', -62, 18, 3, 1), Cc('forest', 64, 14, 3, 1), Cc('forest', -40, 46, 2.8, 1), Cc('forest', 30, 48, 2.8, 1)],
        props
      };
    })(),
    // «Литейный двор» (d_found): двор завода — кирпичный цех с трубами и печами у открытых ворот сзади, мостовой кран над двором,
    // штабели слитков и формы, кучи шлака, узкоколейка с думпкарами; въезд через ворота в заборе снизу слева
    d_found: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const obs = [], L = (t, u0, v0, u1, v1, d, step, ex) => { const Ln = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(Ln / step)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t2 = (k + 0.5) / N, u = r2(u0 + (u1 - u0) * t2), v = r2(v0 + (v1 - v0) * t2); if (inMap(u, v, 0)) obs.push(B(t, u, v, r2(Ln / N + 0.05), d, 1, da, ex)); } };
      L('pfence', -80, 28, -34, 28, 0.4, 4); L('pfence', -14, 28, 90, 28, 0.4, 4); L('pfence', -60, -60, -60, 28, 0.4, 4);   // забор, ворота u −34…−14
      obs.push(B('ruinwall', -36, 29, 2.6, 1, 1, 0.2), B('ruinwall', -12, 29, 2.6, 1, 1, -0.2));
      const props = [];
      const RL = (u0, v0, u1, v1) => props.push(pr('rails', (u0 + u1) / 2, (v0 + v1) / 2, -Math.atan2(v1 - v0, u1 - u0), { w: r2(Math.hypot(u1 - u0, v1 - v0)) }));
      RL(-40, 6, -10, 6); RL(-10, 6, 20, 6); RL(20, 6, 50, 6); RL(50, 6, 70, 6);
      for (const [u, v] of [[-30, -6], [0, 18], [30, -14], [44, 18], [-12, -26]]) props.push(pr('lamp', u, v));
      for (const [u, v, r] of [[-20, 16, 1.6], [12, -4, 1.4], [34, 22, 1.2]]) props.push(pr('puddle', u, v, 0, { r, col: '#3a3a38' }));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, city: 1, ground: ['#4a4640', '#423e38', '#524c44'], grass: '#4a4640', road: '#3e3a36' }, softRoads: 2.2, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(-30, 50), p(-26, 38), p(-24, 28), p(-18, 16), p(-6, 2), p(6, -10), p(14, -22)], [p(-6, 2), p(20, -2), p(44, -6)]],
        plazas: [Object.assign(q(2, -6), { r: 8 }), Object.assign(q(40, -8), { r: 4.5 }), Object.assign(q(-30, -12), { r: 4 })],
        lm: Object.assign({ k: 'chimney' }, q(10, -100)),
        obs: obs.concat([
          // цех: кирпичная коробка, трубы, печи с жаром у ворот
          B('warehouse', 4, -48, 70, 16, 1, 0, { brick: 1 }), B('chimney', -20, -46, 4, 4, 1, 0), B('chimney', 22, -46, 4, 4, 1, 0),
          B('furnace', -4, -34, 8, 6, 1, 0), B('furnace', 14, -34, 8, 6, 1, 0),
          B('pcrane', 34, -30, 14, 8, 1, 0), B('ingots', 2, -26, 6, 4, 0, 0, { hot: 1 }),
          // слитки и формы во дворе
          B('ingots', -24, -22, 7, 5, 0, 0), B('ingots', 24, -20, 7, 5, 0, 0, { hot: 1 }), B('ingots', -8, 14, 6, 5, 0, 0.1), B('ingots', 30, 16, 6, 5, 0, 0),
          B('molds', -14, -10, 7, 3, 0, 0), B('molds', 8, -22, 7, 3, 0, 0, { hot: 1 }), B('molds', 26, -4, 6, 3, 0, 0),
          // шлак, вагонетки на узкоколейке
          Cc('spoil', 48, -24, 5, 1, { col: '#3a3836' }), Cc('spoil', 56, -10, 4, 1, { col: '#44403c' }), Cc('spoil', -44, -24, 4.4, 1, { col: '#3a3836' }),
          B('dumpcars', -28, 6, 10, 2.6, 1, 0), B('dumpcars', 40, 6, 10, 2.6, 1, 0),
          // укрытия
          B('bags', -18, 0, 4.2, 1, 0, 0.2), B('bags', 14, 10, 4.4, 1, 0, 0), B('jbarr', -2, 12, 3.2, 0.7, 0, 0.1), B('jbarr', 22, -10, 3.2, 0.7, 0, 0), B('bags', 44, -2, 4.2, 1, 0, 0.2),
          B('office2', -46, 4, 12, 6, 1, Math.PI / 2), B('crates', -36, -4, 2.4, 1.4, 0, 0.2), B('crates', 52, 18, 2.4, 1.4, 0, 0.1), Cc('barrels', -40, 14, 1, 0), Cc('barrels', 50, 0, 1, 0), Cc('barrels', 8, 20, 0.9, 0),
          B('moldrack', 50, 22, 9, 2.6, 1, 0)]),
        props
      };
    })(),
    // «Радиоцентр связи» (d_comm): площадка на холме за сеткой с колючкой — аппаратная с тарелками, мачты, генераторная; КПП со шлагбаумом
    // на дороге снизу слева
    d_comm: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const obs = [], L = (t, u0, v0, u1, v1, d, step, ex) => { const Ln = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(Ln / step)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t2 = (k + 0.5) / N, u = r2(u0 + (u1 - u0) * t2), v = r2(v0 + (v1 - v0) * t2); if (inMap(u, v, 0)) obs.push(B(t, u, v, r2(Ln / N + 0.05), d, 1, da, ex)); } };
      L('fence', -80, 24, -30, 24, 0.3, 4); L('fence', -18, 24, 90, 24, 0.3, 4); L('fence', -58, -60, -58, 24, 0.3, 4); L('fence', 62, -60, 62, 24, 0.3, 4);   // сетка, проезд u −30…−18
      const props = [pr('barrier', -24, 25, 0, { up: 1 })];
      for (const [u, v] of [[-40, -10], [-8, -30], [30, -30], [44, 6], [-20, 12], [10, 14]]) props.push(pr('lamp', u, v));
      for (const [u, v, r] of [[-12, 4, 1.6], [20, -6, 1.4], [36, 14, 1.2]]) props.push(pr('puddle', u, v, 0, { r, col: '#3a4048' }));
      return { W: 130, H: 84, look: { decid: 0, ground: ['#4e5444', '#465040', '#58604c'], grass: '#4a5a34', road: '#4a4a46' }, softRoads: 2.4, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Object.assign(q(-50, 40), { r: 14, h: 3 }), Object.assign(q(50, 40), { r: 14, h: 3 })], plates: [],
        routes: [[p(-40, 50), p(-30, 38), p(-24, 24), p(-18, 12), p(-6, 0), p(6, -12), p(12, -24)], [p(-6, 0), p(18, -2), p(40, -8)]],
        plazas: [Object.assign(q(2, -6), { r: 8 }), Object.assign(q(38, -10), { r: 4.5 }), Object.assign(q(-32, -16), { r: 4 })],
        lm: Object.assign({ k: 'mast' }, q(0, -100)),
        obs: obs.concat([
          B('kpp', -40, 18, 8, 6, 1, 0), B('relay', 6, -36, 18, 10, 1, 0), B('dish', -6, -24, 4, 4, 1, 0.4), B('dish', 20, -26, 4, 4, 1, -0.4), B('radome', 40, -32, 9, 9, 1, 0),
          B('mast', -34, -34, 5, 5, 1, 0), B('mast', 48, -14, 5, 5, 1, 0), B('mast', -46, 0, 4, 4, 1, 0),
          B('bigen', 30, 4, 6, 3, 1, 0.2), B('shed', 42, 12, 6, 4.5, 1, 0), Cc('spool', 22, 12, 1.2, 1), Cc('spool', 26, 16, 1, 1), Cc('barrels', 36, 18, 1, 0),
          B('cblocks', -12, 10, 6, 3, 0, 0.2), B('bags', -2, 6, 4.4, 1, 0, 0.2), B('bags', 14, 2, 4.4, 1, 0, -0.1), B('cblocks', 10, -18, 6, 3, 0, 0), B('bags', -20, -8, 4.2, 1, 0, 0.4),
          B('bags', 28, -14, 4.2, 1, 0, 0.2), B('crates', -28, 4, 2.4, 1.4, 0, 0.2), B('crates', 2, -20, 2.2, 1.2, 0, 0.3), B('crates', 48, 0, 2.4, 1.4, 0, 0.1), Cc('barrels', -36, -4, 1, 0),
          B('fmast', -46, 16, 3, 3, 1, 0.6), B('fmast', 54, 18, 3, 3, 1, -0.6),
          Cc('rocks', -44, 34, 2.4, 0), Cc('rocks', 8, 36, 2.2, 0), Cc('forest', -66, 30, 3, 1), Cc('forest', 64, 30, 3, 1), Cc('forest', -70, -20, 3, 1)]),
        props
      };
    })(),
    // «Груз Состава Р» (d_pr): портовая дорога вдоль причала — колонна Корвина с бочками остановлена у контейнерного двора,
    // портальные краны сзади, контейнеры и штабели бочек; отряд подходит снизу слева
    d_pr: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const obs = [], L = (t, u0, v0, u1, v1, d, step, ex) => { const Ln = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(Ln / step)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t2 = (k + 0.5) / N, u = r2(u0 + (u1 - u0) * t2), v = r2(v0 + (v1 - v0) * t2); if (inMap(u, v, 0)) obs.push(B(t, u, v, r2(Ln / N + 0.05), d, 1, da, ex)); } };
      const RD = 0.6, props = [];
      for (const [u, v] of [[-30, 0], [-4, -16], [24, -30], [40, 6], [8, 14]]) props.push(pr('lamp', u, v));
      for (const [u, v, r] of [[-16, 12, 1.8], [10, -2, 1.4], [32, -14, 1.2]]) props.push(pr('puddle', u, v, 0, { r, col: '#3a4450' }));
      for (const [u, v] of [[-24, 10], [4, -6], [20, 4], [36, -12], [-8, 20]]) props.push(pr('drums', u, v));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, city: 1, ground: ['#545450', '#4c4c48', '#5c5c56'], grass: '#545450', road: '#44444a' }, softRoads: 3, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(-52, 44), p(-38, 32), p(-24, 20), p(-10, 9), p(4, -2), p(18, -12), p(32, -22), p(46, -32), p(60, -42)], [p(4, -2), p(18, 10), p(30, 20)]],
        plazas: [Object.assign(q(8, -4), { r: 9 }), Object.assign(q(-22, -18), { r: 4 }), Object.assign(q(30, 18), { r: 4.5 })],
        lm: Object.assign({ k: 'pcrane' }, q(0, -100)),
        obs: obs.concat([
          B('truck', 11, -2.5, 9, 2.6, 1, RD), B('truck', 27, -13.5, 9, 2.6, 1, RD), B('kung', -5, 10, 8, 2.8, 1, RD), Cc('barrels', 14, -2, 1.1, 0), Cc('barrels', 30, -12, 1, 0), Cc('barrels', -2, 12, 1, 0),
          B('cont', -30, -24, 12, 2.6, 1, 0), B('cont', -30, -28, 12, 2.6, 1, 0), B('cont', -14, -34, 12, 2.6, 1, 0.05), B('cont', 6, -38, 12, 2.6, 1, 0), B('cont', 40, -44, 12, 2.6, 1, 0),
          B('pcrane', -6, -48, 14, 8, 1, 0), B('pcrane', 26, -50, 14, 8, 1, 0),
          Cc('barrels', -18, -14, 1.4, 0), Cc('barrels', -14, -18, 1.2, 0), Cc('barrels', 40, -22, 1.4, 0), Cc('barrels', 44, -16, 1.2, 0), Cc('barrels', 36, 10, 1.3, 0),
          B('bags', -14, 0, 4.2, 1, 0, RD), B('bags', 0, -16, 4.2, 1, 0, RD), B('jbarr', 18, 2, 3.2, 0.7, 0, RD), B('jbarr', 34, -6, 3.2, 0.7, 0, RD), B('bags', 44, -30, 4.2, 1, 0, RD),
          B('cblocks', -30, 14, 6, 3, 0, 0.2), B('cblocks', 20, 18, 6, 3, 0, 0.1), B('crates', -24, -6, 2.4, 1.4, 0, 0.2), B('crates', 12, -24, 2.4, 1.4, 0, 0.1), B('crates', 48, -4, 2.4, 1.4, 0, 0.3),
          B('shed', 46, 20, 7, 5, 1, 0), B('cont', 54, 6, 12, 2.6, 1, -0.4), B('cont', -42, 6, 12, 2.6, 1, 0.5),
          B('fmast', -36, -8, 3, 3, 1, 0.6), B('fmast', 52, -20, 3, 3, 1, -0.6)]),
        props
      };
    })(),
    s7m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[-44, 42], [-34, 30], [-20, 18], [-6, 8], [4, 0], [14, -8], [26, -14], [40, -22], [52, -34], [60, -46]], R2 = [[4, 0], [6, -12], [9, -22], [12, -36], [14, -50]];
      const ST = [[78, -16], [62, -4], [50, 8], [42, 22], [36, 38], [32, 56]];
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const TREES = [[-14, -20, 3.2, 1.15, 1], [-30, 0, 3, 1.1], [-40, 20, 3, 1], [-52, -6, 3.2, 1.1], [-28, -30, 3, 1.05], [-6, -40, 3, 1.1], [24, -44, 3, 1], [38, -44, 3.2, 1.1], [-10, 30, 3, 1.05], [66, -30, 3, 1],
        [-56, 30, 3, 1], [-22, 40, 2.6, 0.9], [-44, -26, 2.8, 1], [72, -44, 3, 1.05], [-64, 14, 3, 1], [56, 26, 2.8, 0.95], [-36, 44, 2.8, 1]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s, hide]) => Cc('jtree', u, v, r, 1, hide ? { s, hide: 1 } : { s }));
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m || dseg(ST, u, v) < 6.5 || TREES.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 0.6);
      const under = []; let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let u = -66; u <= 80; u += 3.0) for (let v = -60; v <= 52; v += 3.0) { const uu = u + (rnd() - 0.5) * 2.6, vv = v + (rnd() - 0.5) * 2.6; if (!inMap(uu, vv, 1) || busy(uu, vv, 3.0)) continue;
        const k = rnd(); if (k < 0.5) under.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.1 + rnd() * 0.8 })); else if (k < 0.72) under.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.84) under.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.92) under.push(pr('shrub', uu, vv)); }
      const rocks = []; for (const [u, v, r] of [[64, -8, 1.8], [56, 2, 2.2], [48, 14, 1.6], [44, 26, 2], [40, 36, 1.8], [52, 18, 1.4], [60, 8, 1.6], [34, 46, 1.8], [70, -12, 1.6], [46, 4, 1.4], [38, 30, 1.2]]) if (inMap(u, v, 2)) rocks.push(Cc('rocks', u, v, r, 0, { moss: 1 }));
      return { W: 130, H: 84, look: { ground: ['#4a4a24', '#3c421e', '#56542c'], grass: '#3e6a20', road: '#7c4e2a', wet: 1, jungle: 1 }, softRoads: 3.2, cover: ['logs', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: ST.map(([u, v]) => p(u, v)), w: 10, src: 1 },
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(4, 0), { r: 4.5 }), Object.assign(q(-30, 26), { r: 3 })],
        lm: Object.assign({ k: 'bunker' }, q(40, -90)),
        obs: trees.concat(rocks, [
          B('truck', -12, 0, 7, 2.6, 1, 0.55, { burnt: 1 }), B('crates', -5, 1, 2.2, 1.2, 0, 0.4), B('crates', -4, 3.2, 1.6, 1.1, 0, 0.6),
          B('jlog', 36, -31, 20, 1.7, 1, 0.42), B('crates', 32, -24, 2.2, 1.2, 0, 0.3), B('crates', 35, -22, 1.6, 1.1, 0, 0.1), Cc('barrels', -18, 9, 0.9, 0)]),
        props: under.concat([pr('stakes', -4, -12, -0.6, { w: 12 }), pr('stakes', 19, -21, 1.15, { w: 13 }), pr('skullpole', 3, -21), pr('tripwire', 9, -21, 0, { w: 12 }),
          pr('hnet', 20, -34, 0, { w: 7 }), pr('drums', -18, 13), pr('fire', 30, -50), pr('mudtrack', 4, 0), pr('palm', 12, 22, 0, { s: 1.4 }), pr('palm', 26, 10, 0, { s: 1.2 }), pr('palm', 44, -6, 0, { s: 1.3 }), pr('palm', 28, -32, 0, { s: 1.1 }), pr('palm', -8, 26, 0, { s: 1.3 })])
      };
    })(),
    // гл. 7, миссия 2: мёртвая деревня (по картинке) — канава по v ≈ 30, улица u ≈ 0…6, церковь (14, −44)
    // Кадр p(u, v): v > 0 — к зрителю
    s7m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[-2, 50], [0, 38], [1, 30], [2, 20], [0, 8], [2, -6], [6, -18], [12, -28], [14, -31]], R2 = [[-56, 24], [-40, 22], [-24, 26], [-10, 26], [1, 22]];
      const DT = [[-90, 31], [-40, 30], [-10, 31], [20, 29], [50, 32], [100, 30]];
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const HOUSES = [[-30, 10, 12, 9], [-18, -14, 13, 9], [-6, -32, 11, 8], [26, -12, 15, 10], [42, -26, 16, 10], [14, -44, 15, 24], [-4, 8, 4, 4], [32, 8, 30, 16]];
      const TREES = [[-44, -36, 3.4, 1.3], [-56, 0, 3, 1.1], [56, -46, 3, 1.1], [-30, -48, 3, 1.15], [62, 0, 3, 1.05], [-58, 36, 2.8, 1], [40, 44, 2.8, 1], [-26, 44, 2.6, 0.95], [70, 22, 3, 1]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s]) => Cc('jtree', u, v, r, 1, { s }));
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m || dseg(DT, u, v) < 3.2 || TREES.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 0.6) || HOUSES.some(([a, b, w, d]) => Math.abs(u - a) < w / 2 + 1.5 && Math.abs(v - b) < d / 2 + 1.5);
      const under = []; let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let u = -70; u <= 80; u += 3.2) for (let v = -64; v <= 52; v += 3.2) { const uu = u + (rnd() - 0.5) * 2.6, vv = v + (rnd() - 0.5) * 2.6; if (!inMap(uu, vv, 1) || busy(uu, vv, 4.5)) continue;
        const edge = Math.abs(uu) > 40 || vv < -40 || vv > 34, k = rnd(); if (!edge && k < 0.45) continue;
        if (k < 0.55) under.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.75) under.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.83) under.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.9) under.push(pr('palm', uu, vv, 0, { s: 1.1 + rnd() * 0.4 })); }
      const pen = []; const run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 5)), da = r2(-Math.atan2(v1 - v0, u1 - u0)); for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; pen.push(B('woodfence', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.1), 0.3, 0, da)); } };
      run(20, 2, 48, 2); run(48, 2, 48, 16); run(48, 16, 22, 16);
      return { W: 130, H: 84, look: { ground: ['#4e4c2e', '#44462a', '#5a5636'], grass: '#46682a', road: '#76543a', wet: 1, jungle: 1 }, softRoads: 3.4, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], bridge: 'plank',
        river: { pts: DT.map(([u, v]) => p(u, v)), w: 5 },
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(2, -2), { r: 6 }), Object.assign(q(8, -24), { r: 4 })],
        lm: Object.assign({ k: 'church' }, q(-60, -110)),
        obs: trees.concat(pen, [
          B('jchurch', 14, -46, 15, 24, 1, 0), B('stilthut', -30, 10, 12, 9, 1, 0.1), B('shack', -18, -14, 13, 9, 1, -0.05, { chalk: 1 }), B('shack', -6, -33, 11, 8, 1, 0.12),
          B('market', 26, -12, 15, 10, 1, 0.08), B('stilthut', 42, -26, 16, 10, 1, -0.06, { big: 1 }), B('well', -8, 6, 3, 3, 1, 0),
          B('cart', 20, 6, 3.6, 1.8, 1, 0.8, { tip: 1 }), Cc('barrels', 30, 0, 1.2, 0), Cc('barrels', -12, -6, 1, 0), Cc('barrels', 20, -20, 1, 0), B('crates', -20, 20, 2.2, 1.2, 0, 0.2)]),
        props: under.concat([pr('laundry', -12, 14, 0.3), pr('laundry', -6, -22, -0.2), pr('laundry', 12, -24, 0.1), pr('drums', 26, 10), pr('sacks', -22, 18, 0.4), pr('baskets', -14, 20), pr('baskets', 18, 2), pr('rubble', 18, -30), pr('fruit', 16, 4)])
      };
    })(),
    // гл. 7, миссия 3: храм в лианах (по картинке) — пирамида (8, −40) 40×30, площадь (4, −8), арка (−36, −10)
    // Кадр p(u, v): v > 0 — к зрителю
    s7m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[-6, 50], [-5, 36], [-3, 22], [0, 10], [6, -2], [10, -12], [8, -22]], R2 = [[-62, -30], [-44, -17], [-36, -10], [-26, -5], [-12, -5], [6, -2]];
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const walls = [], wrun = (u0, v0, u1, v1, hh) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 5)), da = r2(-Math.atan2(v1 - v0, u1 - u0)); for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; walls.push(B('jwall', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.1), 1.4, 1, da, { hh: hh || 3.2, k: walls.length })); } };
      const AD = [0.68, -0.73], AN = [0.73, 0.68], AC = [-36, -10];
      wrun(-48, 4, AC[0] - AD[0] * 3.6, AC[1] - AD[1] * 3.6, 3.6); wrun(AC[0] + AD[0] * 3.6, AC[1] + AD[1] * 3.6, -22, -24, 3.6); wrun(32, -24, 46, -6, 3.4); wrun(46, -6, 50, 8, 2.6); wrun(-34, 12, -14, 16, 2.2); wrun(14, 16, 36, 12, 2.2);
      const TREES = [[-54, -30, 3.4, 1.3], [-60, 8, 3.2, 1.2], [34, -46, 3.4, 1.5], [60, -14, 3.2, 1.2], [-30, -48, 3, 1.1], [58, 26, 3, 1.1], [-50, 34, 3, 1.1], [44, -50, 3, 1.1], [-22, 42, 2.6, 0.95], [28, 42, 2.8, 1]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s]) => Cc('jtree', u, v, r, 1, { s }));
      const SOLID = [[8, -40, 44, 34], [4, -8, 52, 32]];
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m || TREES.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 0.6) || SOLID.some(([a, b, w, d]) => Math.abs(u - a) < w / 2 && Math.abs(v - b) < d / 2) || walls.some(o => { const [x, z] = p(u, v); return Math.hypot(x - o.x, z - o.z) < o.w / 2 + 1.2; });
      const under = []; let sd = 23; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let u = -70; u <= 80; u += 3.0) for (let v = -64; v <= 52; v += 3.0) { const uu = u + (rnd() - 0.5) * 2.4, vv = v + (rnd() - 0.5) * 2.4; if (!inMap(uu, vv, 1) || busy(uu, vv, 3.2)) continue;
        const k = rnd(); if (k < 0.52) under.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.8 })); else if (k < 0.74) under.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.84) under.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.9) under.push(pr('shrub', uu, vv)); }
      const path = []; for (let i = 0; i + 1 < 4; i++) { const [a0, b0] = R1[i], [a1, b1] = R1[i + 1]; path.push(pr('pavers', (a0 + a1) / 2, (b0 + b1) / 2, -Math.atan2(b1 - b0, a1 - a0), { w: Math.hypot(a1 - a0, b1 - b0) + 1, d: 4.2, broken: 0.25 })); }
      return { W: 130, H: 84, look: { ground: ['#4a4c2e', '#40442a', '#565634'], grass: '#44682a', road: '#6e6a5a', wet: 1, jungle: 1 }, softRoads: 2.6, cover: ['rocks', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(2, -6), { r: 6 })],
        lm: Object.assign({ k: 'arch' }, q(-70, -100)),
        obs: trees.concat(walls, [
          B('jpyramid', 8, -40, 40, 30, 1, 0), B('altar', 2, -10, 6, 4.5, 1, 0), B('idolhead', -15, -13, 5.5, 4.5, 1, 0.5), B('idolfall', 22, 1, 10, 3.4, 1, 0.25),
          Cc('jpillar', AC[0] - AD[0] * 3.3, AC[1] - AD[1] * 3.3, 0.9, 1), Cc('jpillar', AC[0] + AD[0] * 3.3, AC[1] + AD[1] * 3.3, 0.9, 1),
          Cc('stela', -8, -20, 0.7, 1), Cc('stela', 17, -20, 0.7, 1), Cc('stela', -20, 2, 0.7, 1, { broken: 1 }), Cc('stela', 27, -16, 0.7, 1), Cc('stela', -6, 5, 0.6, 1, { broken: 1 }), Cc('stela', 12, 6, 0.6, 1, { broken: 1 }),
          Cc('rocks', -40, 30, 1.8, 0, { moss: 1 }), Cc('rocks', 40, 30, 1.6, 0, { moss: 1 })]),
        props: under.concat(path, [pr('pavers', 4, -8, 0, { w: 50, d: 30, broken: 0.12, puddles: 1 }), pr('jarch', AC[0], AC[1], -Math.atan2(AD[1], AD[0]), { w: 6.6 }),
          pr('rubble', -10, -24), pr('rubble', 20, -24), pr('rubble', -24, 6), pr('rubble', 30, -2)])
      };
    })(),
    // гл. 7, миссия 4: болотная переправа (по картинке) — мостки R1 (спереди → влево назад), R2 (развилка → остров (6, −14) → вправо назад)
    // Кадр p(u, v): v > 0 — к зрителю. Рельеф: plateau −0.8, насыпи dykes (маршруты, остров, берега) поднимают до 0; вода — lake yo 0.5
    s7m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[16, 40], [8, 28], [-6, 18], [-14, 6], [-16, -6], [-26, -18], [-40, -28], [-52, -38]], R2 = [[-14, 6], [-2, -6], [10, -12], [24, -20], [38, -28], [50, -40]];
      const dseg = (pts, u, v) => { if (pts.length === 1) return Math.hypot(u - pts[0][0], v - pts[0][1]); let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const ISL = [6, -15, 9], DY = [{ pts: R1, r: 1.1 }, { pts: R2, r: 1.1 }, { pts: [ISL.slice(0, 2)], r: ISL[2] }, { pts: [[-42, 32]], r: 13 }, { pts: [[-56, -6]], r: 9 }, { pts: [[46, 36]], r: 10 }, { pts: [[62, 2]], r: 8 }, { pts: [[-8, -58]], r: 13 }, { pts: [[30, -58]], r: 11 },
        { pts: [[30, 6]], r: 2.6 }, { pts: [[-30, 12]], r: 2.4 }, { pts: [[40, -8]], r: 2.2 }];
      const landD = (u, v) => Math.min(...DY.map(o => dseg(o.pts, u, v) - o.r)), onIsl = (u, v) => DY.slice(2).some(o => dseg(o.pts, u, v) < o.r - 1.5);
      const TREES = [[-44, 32, 3.4, 1.3], [-56, -6, 3, 1.1], [46, 37, 3, 1.1], [-8, -59, 3.2, 1.2], [30, -59, 3, 1.1], [62, 2, 3, 1], [-34, 38, 2.8, 1]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s]) => Cc('jtree', u, v, r, 1, { s }));
      const MG = [[38, 10, 1.2], [52, -18, 1.1], [-34, 2, 1], [20, 30, 1], [-22, 32, 1.05], [-6, -34, 1.1], [56, 20, 1]], mangs = MG.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, s]) => Cc('mangrove', u, v, 2.6 * s, 1, { s }));
      const SN = [[24, 10], [-4, 32], [-30, -36], [14, -34], [-40, -12], [56, -4], [32, 22], [-18, 46], [-48, 14], [44, -40]], snags = SN.filter(([u, v]) => inMap(u, v, 2)).map(([u, v], i) => Cc('snag', u, v, 0.6, 1, { s: 0.8 + (i % 4) * 0.15 }));
      const solid = TREES.map(([u, v, r]) => [u, v, r + 0.6]).concat(MG.map(([u, v, s]) => [u, v, 2.8 * s]), SN.map(([u, v]) => [u, v, 1.2]), [[6, -21, 3.6], [0, -17, 1.6]]);
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m || solid.some(([a, b, r]) => Math.hypot(u - a, v - b) < r);
      const walk = []; for (const R of [R1, R2]) for (let i = 0; i + 1 < R.length; i++) { const [a0, b0] = R[i], [a1, b1] = R[i + 1], L = Math.hypot(a1 - a0, b1 - b0), N = Math.max(1, Math.ceil(L / 8)), da = -Math.atan2(b1 - b0, a1 - a0);
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = a0 + (a1 - a0) * t, v = b0 + (b1 - b0) * t; if (!inMap(u, v, -4) || onIsl(u, v)) continue; walk.push(pr('bwalk', r2(u), r2(v), da, { w: r2(L / N + 0.5), d: 2.4, broken: 0.07 })); } }
      const deco = []; let sd = 31; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (const R of [R1, R2]) for (let i = 0; i + 1 < R.length; i++) { const [a0, b0] = R[i], [a1, b1] = R[i + 1], L = Math.hypot(a1 - a0, b1 - b0), nu = (b1 - b0) / L, nv = -(a1 - a0) / L;   // фонари и обереги у края мостков
        const s = (i % 2 ? 1 : -1) * 2.0, u = a0 + (a1 - a0) * 0.5 + nu * s, v = b0 + (b1 - b0) * 0.5 + nv * s; if (!inMap(u, v, 1) || onIsl(u, v)) continue; deco.push(i % 3 === 1 ? pr('skullpole', r2(u), r2(v), rnd() * 6.28) : pr('lantern', r2(u), r2(v), -Math.atan2(-nv * s, -nu * s))); }
      for (let u = -70; u <= 80; u += 2.8) for (let v = -64; v <= 52; v += 2.8) { const uu = u + (rnd() - 0.5) * 2.4, vv = v + (rnd() - 0.5) * 2.4; if (!inMap(uu, vv, 0.5) || busy(uu, vv, 2.6)) continue; const ld = landD(uu, vv), k = rnd();
        if (ld < -2) { if (k < 0.5) deco.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.68) deco.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.6 })); else if (k < 0.78) deco.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.84) deco.push(pr('palm', uu, vv, 0, { s: 1.1 + rnd() * 0.4 })); }
        else if (ld < 1.2) { if (k < 0.45) deco.push(pr('reeds', uu, vv, rnd() * 6.28)); }
        else if (ld > 3.2) { if (k < 0.16) deco.push(pr('lily', uu, vv, rnd() * 6.28, { yo: 0.5 })); else if (k < 0.3) deco.push(pr('duckweed', uu, vv, rnd() * 6.28, { yo: 0.5 })); else if (k < 0.36) deco.push(pr('reeds', uu, vv, rnd() * 6.28)); else if (k < 0.42) deco.push(pr('knees', uu, vv, rnd() * 6.28, { yo: 0.5 })); } }
      return { W: 130, H: 84, look: { ground: ['#3c3a26', '#34331f', '#46422a'], grass: '#4a6224', road: '#5a4632', wet: 1, jungle: 1 }, softRoads: 1.2, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], plateau: -0.8, relief: 0.15, dykes: DY.map(o => ({ pts: o.pts.map(([u, v]) => p(u, v)), r: o.r, h: 0.8 })),
        walk: DY.map(o => ({ pts: o.pts.map(([u, v]) => p(u, v)), r: o.r < 2 ? 1.8 : o.r + 0.3 })),   /* 2026-12-06: отряд идёт по мосткам, в трясину не сходит */
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(-14, 6), { r: 3 }), Object.assign(q(4, -12), { r: 5 }), Object.assign(q(-30, -21), { r: 3 })],
        lm: Object.assign({ k: 'watertower' }, q(-80, -96)),
        obs: trees.concat(mangs, snags, [B('wtank', 6, -21, 5.2, 5.2, 1, 0.1), Cc('barrels', 0, -17, 1.1, 0), B('crates', 12, -19, 2, 1.2, 0, 0.4)]),
        props: [pr('lake', 4, 22, 0, { w: 260, d: 200, yo: 0.5, col: '#1e2820' })].concat(walk, deco, [pr('canoe', 13, -9, 0.5), pr('sacks', -1, -22, 0.2), pr('drums', 2, -11)])
      };
    })(),
    // гл. 7, миссия 5: логово егерей (по картинке) — частокол вокруг поляны (−34…38, −36…18), вход (−2…8, 18), пролом справа (38, −2…−12)
    // Кадр p(u, v): v > 0 — к зрителю
    s7m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[2, 50], [2, 32], [2, 18], [3, 6], [2, -6]], R2 = [[70, -8], [50, -7], [38, -7], [26, -8], [16, -8], [6, -8], [2, -6]];
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const fence = []; const run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 4.5)), da = r2(-Math.atan2(v1 - v0, u1 - u0)); for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; fence.push(B('stakewall', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.35), 0.6, 1, da, { k: fence.length })); } };
      run(-30, 18, -3, 18); run(7, 18, 34, 18); run(34, 18, 38, -2); run(38, -12, 36, -36); run(36, -36, -34, -36); run(-34, -36, -36, -10); run(-36, -10, -30, 18);
      const TREES = [[-46, -14, 3.6, 1.4], [-50, 26, 3, 1.1], [50, 30, 3, 1.1], [-20, -52, 3.2, 1.2], [26, -52, 3, 1.1], [56, -30, 3, 1.1], [-58, -40, 3, 1], [60, 10, 2.8, 1], [-24, 40, 2.6, 0.95], [28, 42, 2.6, 0.95]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s]) => Cc('jtree', u, v, r, 1, { s }));
      const inside = (u, v) => u > -37 && u < 39 && v > -37 && v < 19;
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m || TREES.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 0.6) || inside(u, v);
      const under = []; let sd = 47; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let u = -70; u <= 80; u += 2.9) for (let v = -64; v <= 52; v += 2.9) { const uu = u + (rnd() - 0.5) * 2.4, vv = v + (rnd() - 0.5) * 2.4; if (!inMap(uu, vv, 0.5) || busy(uu, vv, 3.0)) continue;
        const k = rnd(); if (k < 0.5) under.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.8 })); else if (k < 0.74) under.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.84) under.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.9) under.push(pr('palm', uu, vv, 0, { s: 1.1 + rnd() * 0.4 })); }
      return { W: 130, H: 84, look: { ground: ['#5e4a32', '#524028', '#6a543a'], grass: '#4a6a26', road: '#86603c', wet: 0, jungle: 1 }, softRoads: 2.6, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0.5,
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(2, 26), { r: 3 }), Object.assign(q(46, -7), { r: 3 }), Object.assign(q(2, -6), { r: 22 })],
        lm: Object.assign({ k: 'watertower' }, q(-80, -96)),
        obs: trees.concat(fence, [
          B('btower', -27, -28, 4.6, 4.6, 1, 0.05), B('btower', 31, -27, 4.6, 4.6, 1, -0.05), B('stilthut', 14, -27, 16, 10, 1, 0, { big: 1 }),
          B('bcage', -21, -18, 4.2, 4.2, 1, 0.04, { open: 1 }), B('bcage', -16.4, -18.3, 4.2, 4.2, 1, 0.02), B('bcage', -11.8, -18.5, 4.2, 4.2, 1, 0), B('bcage', -7.2, -18.6, 4.2, 4.2, 1, -0.03),
          Cc('campfire', 10, -1, 1.2, 1),
          Cc('barrels', -27, -14, 1.1, 0), Cc('barrels', 24, -18, 0.9, 0), B('crates', 28, -12, 2, 1.2, 0, 0.3)]),
        props: under.concat([pr('spit', 10, -1, 0.1), pr('logseat', 10, 3.0, 0.1, { w: 2.8 }), pr('logseat', 14.4, -1.4, 1.4, { w: 2.6 }), pr('logseat', 6.8, -3.8, -0.6, { w: 2.4 }), pr('stump', 15, 2.6), pr('hiderack', -29, -4, 1.45, { w: 4.6 }), pr('hiderack', 24, -16, 0.1, { w: 3.6 }), pr('weaprack', 4, -21, 0),
          pr('spikepit', -24, 8, 0, { r: 3.6 }), pr('beartrap', 21, 3, 0.4), pr('tripwire', 20, 12, 0.05, { w: 12 }), pr('tripwire', -14, 13, -0.08, { w: 10 }), pr('hnet', -42, -2, 1.3, { w: 5 }),
          pr('skullpole', -3.6, 20), pr('skullpole', 8.6, 20), pr('skullpole', -4, -38), pr('skullpole', 6, -38), pr('skullpole', 16, -38), pr('skullpole', 39.6, 0), pr('skullpole', 39.6, -14)])
      };
    })(),
    // гл. 7, миссия 6: испытательная станция (по картинке) — ограда (−42…42, −42…16), ворота (−4…8, 16), пролом справа (42, −4…8)
    // Кадр p(u, v): v > 0 — к зрителю
    s7m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[2, 50], [2, 30], [2, 16], [2, 8], [1, 2]], R2 = [[66, 2], [48, 2], [42, 2], [30, 2], [16, 3], [1, 2]];
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const fence = []; const run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 5)), da = r2(-Math.atan2(v1 - v0, u1 - u0)); for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; fence.push(B('fence', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.1), 0.3, 1, da)); } };
      run(-42, 16, -4, 16); run(8, 16, 42, 16); run(42, 16, 42, 8); run(42, -4, 42, -42); run(42, -42, -26, -42); run(-26, -42, -42, -16); run(-42, -16, -42, 16);
      const TREES = [[-50, -12, 3.6, 1.4], [-54, 26, 3, 1.1], [52, 30, 3, 1.1], [-22, -54, 3.2, 1.2], [24, -54, 3, 1.1], [54, -30, 3, 1.1], [-56, -42, 3, 1], [-22, 36, 2.6, 0.95], [26, 38, 2.6, 0.95], [56, 14, 2.6, 0.95]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r, s]) => Cc('jtree', u, v, r, 1, { s }));
      const inside = (u, v) => u > -45 && u < 45 && v > -45 && v < 19;
      const busy = (u, v, m) => dseg(R1, u, v) < m || dseg(R2, u, v) < m || TREES.some(([a, b, r]) => Math.hypot(u - a, v - b) < r + 0.6) || inside(u, v);
      const under = []; let sd = 59; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let u = -70; u <= 80; u += 2.8) for (let v = -64; v <= 52; v += 2.8) { const uu = u + (rnd() - 0.5) * 2.4, vv = v + (rnd() - 0.5) * 2.4; if (!inMap(uu, vv, 0.5) || busy(uu, vv, 6.0)) continue;
        const k = rnd(); if (k < 0.5) under.push(pr('fern', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.8 })); else if (k < 0.74) under.push(pr('banana', uu, vv, rnd() * 6.28, { s: 1.0 + rnd() * 0.7 })); else if (k < 0.84) under.push(pr('brom', uu, vv, rnd() * 6.28)); else if (k < 0.9) under.push(pr('palm', uu, vv, 0, { s: 1.1 + rnd() * 0.4 })); }
      return { W: 130, H: 84, look: { ground: ['#3e4230', '#363a28', '#464a36'], grass: '#3e5e22', road: '#2e2e30', wet: 1, jungle: 1 }, softRoads: 1, cover: ['crates', 'barrels'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0.4,
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(2, 26), { r: 3 }), Object.assign(q(50, 2), { r: 3 }), Object.assign(q(4, -2), { r: 8 })],
        lm: Object.assign({ k: 'radar' }, q(-80, -96)),
        obs: trees.concat(fence, [
          B('labblock', -28, -8, 22, 18, 1, 0, { hh: 6, k: 1 }), B('labblock', -7, -33, 30, 14, 1, 0, { hh: 7.5, win: 1, garage: 1, k: 2 }), B('labblock', 15, -34, 11, 12, 1, 0, { hh: 12, ant: 1, dish: 1, k: 3 }),
          B('heli', 7, -8, 16, 4, 1, -0.35),
          B('mcage', 34, -36, 7, 6, 1, 0), B('mcage', 34, -29.6, 7, 6, 1, 0), B('mcage', 34, -23.2, 7, 6, 1, 0), B('mcage', 34, -16.8, 7, 6, 1, 0, { broken: 1 }),
          B('fmast', 37, -7, 2.4, 2.4, 1, 1.0), B('bigen', 27, 10, 4.6, 2.2, 1, 0.05), B('booth', 12, 20, 2.4, 2.4, 1, 0),
          B('jbarr', -8, 8, 5, 1, 1, 0.15), B('jbarr', 19, -15, 5, 1, 1, 0.5), B('jbarr', -6, 22, 4, 1, 1, 0.1), B('jbarr', 20, 9, 4, 1, 1, 0.05),
          B('crates', 15, 11, 2.4, 1.4, 0, 0.1), B('crates', -12, -20, 2.4, 1.4, 0, 0.3), B('crates', -14, 4, 2.4, 1.4, 0, -0.2), Cc('barrels', 22, -24, 1.0, 0)]),
        props: under.concat([pr('lot', 9, -13, 0, { w: 66, d: 58 }), pr('lot', -33, -1, 0, { w: 18.4, d: 34 }), pr('lot', 2, 34, 0, { w: 8, d: 38 }), pr('hpad', 7, -8, 0, { r: 9 }), pr('barrier', -3, 16, 0, { up: 1 }),
          pr('chemdrums', 21, 12, 0.2), pr('chemdrums', -10, -16, 0.6), pr('chemdrums', 26, -18, 0), pr('lamp', -6, 13, 0.5), pr('lamp', 10, 13, 2.6), pr('lamp', 24, -4, 2.2), pr('lamp', -14, -12, 0)])
      };
    })(),
    // гл. 8, миссия 1: горный блокпост (по картинке) — шлагбаум (1, 16), казармы (−12, −22) и (22, −34), гнездо (24, 2), окоп справа
    // Кадр p(u, v): v > 0 — к зрителю
    s8m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[-2, 52], [-1, 38], [1, 26], [1, 16], [2, 6], [-2, -6], [-6, -12]], R2 = [[66, -6], [48, -6], [36, -2], [22, -4], [8, -4], [-2, -6]];
      const dseg = (pts, u, v) => { let b = 1e9; for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const wire = []; const wrun = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = -Math.atan2(v1 - v0, u1 - u0); for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; wire.push(pr('wire', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), da, { w: r2(L / N + 0.2) })); } };
      wrun(-40, 22, -12, 16); wrun(6, 16, 30, 12); wrun(30, 12, 44, 4); wrun(44, -12, 52, -28);
      const ROCKS = [[-24, 34, 7], [-36, 24, 6], [24, 36, 8], [36, 26, 6], [-46, 40, 6], [48, 40, 6], [-12, 42, 4], [13, 44, 4], [-10, 32, 3], [12, 30, 3], [-46, 8, 4], [54, -17, 4], [-52, -30, 5], [-30, -48, 4], [58, -40, 4]];
      const TREES = [[-50, 10, 4.5], [-58, -16, 5], [-44, -42, 4.5], [-12, -54, 4], [44, -50, 4], [58, 20, 4.5], [-30, 48, 4], [32, 50, 4], [60, -30, 4], [-62, 34, 4], [-40, 4, 3.5], [-26, -40, 3.5], [6, -48, 4], [26, -50, 3.5], [52, 6, 3.5], [44, 22, 3.5], [-48, 22, 3.5], [-20, 50, 3], [22, 52, 3], [-62, -2, 4], [64, -14, 4]];
      const rocks = ROCKS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('icecliff', u, v, r, 1, { scan: 1 })), trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1));
      return { W: 130, H: 84, look: { road: '#e2e6ea', decid: 0 }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-30, 34, 14, 3.5), Hh(30, 36, 14, 4), Hh(-52, 30, 12, 3), Hh(54, 30, 12, 3), Hh(-6, -52, 22, 4.5), Hh(36, -52, 18, 4)], plates: [], relief: 0.8,
        trenches: [[[38, -14], [44, -22], [46, -32], [42, -42]].map(([u, v]) => p(u, v))],
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(1, 24), { r: 3 }), Object.assign(q(40, -4), { r: 3 }), Object.assign(q(0, -6), { r: 9 })],
        lm: Object.assign({ k: 'checkpoint' }, q(-80, -96)),
        obs: rocks.concat(trees, [
          B('hut', -12, -22, 20, 9, 1, 0, { long: 1 }), B('hut', 22, -35, 18, 8, 1, 0.05, { long: 1 }), B('hut', -38, -22, 8, 6, 1, 0.05), B('hut', -9, 15, 3.4, 3, 1, 0, { long: 1 }),
          B('truck', -30, -6, 8, 3, 1, 0.35), B('mgnest', 24, 3, 4, 4, 1, 0.2), B('wtower', 40, -46, 4, 4, 1, 0.1), B('bags', -13, 11, 3.2, 1.2, 0, 0), B('bags', 8, 13, 3.2, 1.2, 0, 0.1),
          B('crates', -18, 8, 2.4, 1.4, 0, 0.1), B('crates', 8, -28, 2.4, 1.4, 0, -0.2), Cc('barrels', -38, -12, 1.2, 0), Cc('barrels', -4, -32, 1, 0), Cc('barrels', 10, -18, 1, 0)]),
        props: wire.concat([Object.assign(pr('barrier', -3.6, 16, 0), { up: 1 }), pr('lamp', -6, 18, 0.3), pr('czech', -10, 24, 0.4), pr('czech', -14, 31, 1.1), pr('czech', 11, 24, 0.9), pr('czech', 14, 31, 0.2), pr('czech', -6, 30, 0.7), pr('czech', 8, 34, 1.3),
          pr('woodpile', -1, -17, 0, { w: 5 }), pr('woodpile', 9, -30, 0.05, { w: 4 }), pr('woodpile', -26, -16, 0.1, { w: 3.5 }), pr('fkitchen', 14, -12, 0.3), pr('shelter', 22, -16, 0.1, { w: 5, d: 3.4 }), pr('snownet', 24, 3, 0.2, { w: 7, d: 6 }),
          pr('drums', -34, -14), pr('drums', 4, -26), pr('drums', -22, -2)])
      };
    })(),
    // гл. 8, миссия 2: ущелье ветров (по картинке) — пропасть CH по диагонали, мосты у (−1, −5) и (−17, −30), блиндаж (34, −36)
    // Кадр p(u, v): v > 0 — к зрителю
    s8m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const CH = [[-34, -70], [-24, -44], [-15, -25], [-8, -14], [6, 4], [16, 22], [26, 44], [34, 66]], CW = 13;
      const SP = [[[-9.7, 1.8], [7.7, -11.8]], [[-27.2, -25.0], [-7.3, -34.5]]];   // концы мостов (u, v)
      const R1 = [[-40, 40], [-26, 24], [-15, 8], [-11.7, 3.3], [-9.7, 1.8], [7.7, -11.8], [9.7, -13.3], [20, -18], [34, -22], [44, -24]];
      const R2 = [[-52, 16], [-42, 2], [-36, -14], [-29.5, -24.0], [-27.2, -25.0], [-7.3, -34.5], [-5.0, -35.5], [8, -34], [24, -28], [44, -24]];
      // верёвочные перила по ближнему краю пропасти (кроме подходов к мостам)
      const props = [];
      for (let i = 0; i + 1 < CH.length; i++) { const [a0, b0] = CH[i], [a1, b1] = CH[i + 1], L = Math.hypot(a1 - a0, b1 - b0), du = (a1 - a0) / L, dv = (b1 - b0) / L, nu = -dv, nv = du, off = CW / 2 + 5.2, N = Math.round(L / 3.2);
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = r2(a0 + (a1 - a0) * t + nu * off), v = r2(b0 + (b1 - b0) * t + nv * off);
          if (!inMap(u, v, 2) || SP.some(([A]) => Math.hypot(A[0] - u, A[1] - v) < 4.5)) continue; props.push(pr('ropefence', u, v, r2(-Math.atan2(dv, du)), { w: r2(L / N + 0.1) })); } }
      const PINES = [[-46, 30, 3.5], [-20, 38, 3], [-4, 32, 3], [-40, 52, 3], [-56, 30, 3], [-30, 2, 2.6], [24, -42, 3.5], [48, -12, 3], [40, 4, 3], [54, -26, 3], [14, -46, 3], [30, 16, 3], [46, -40, 3], [-2, -44, 2.6], [56, 14, 3]];
      const ROCKS = [[-44, 44, 5], [-14, 46, 4], [52, 2, 4], [34, 28, 5], [-58, 2, 4], [-6, 46, 3], [20, -50, 4], [58, -38, 4], [-36, 10, 2.2]];
      const pines = PINES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1)), rocks = ROCKS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('icecliff', u, v, r, 1, { scan: 1 }));
      return { W: 130, H: 84, look: { decid: 0 }, softRoads: 2.6, cover: ['rocks', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-50, 42, 14, 3), Hh(-60, 10, 12, 2.5), Hh(50, -40, 14, 3), Hh(56, 0, 12, 2.5), Hh(30, 34, 12, 2.5)], plates: [], relief: 0.7,
        chasms: [{ pts: CH.map(([u, v]) => p(u, v)), w: CW, depth: 9, mist: 1, rim: 3 }],
        spans: SP.map(([A, Bq]) => ({ a: p(A[0], A[1]), b: p(Bq[0], Bq[1]), ww: 1.5, st: 'rope' })),
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(-34, 28), { r: 4 }), Object.assign(q(30, -26), { r: 6 }), Object.assign(q(-20, 6), { r: 3 })],
        lm: Object.assign({ k: 'pylon' }, q(40, -92)),
        obs: pines.concat(rocks, [
          B('sbunker', 34, -37, 7, 5, 1, 0.1), B('snest', 14, -24, 4, 4, 1, 0.3), B('snest', 30, -10, 4, 4, 1, 0.2), B('snest', 2, -24, 4, 4, 1, -0.2), B('snest', 16, -4, 4, 4, 1, 0.5),
          B('crates', 28, -38, 2.2, 1.2, 0, 0.1), B('crates', 41, -32, 2.2, 1.2, 0, -0.2), B('crates', 22, -32, 2.2, 1.2, 0, 0.3), B('bags', -16, 2, 3.2, 1.2, 0, 0.7), B('bags', -30, -20, 3.2, 1.2, 0, 0.9)]),
        props: props.concat([pr('cairn', -30, 14, 0.3), pr('bwalk', -4, 22, -0.9, { w: 4, d: 3 }), pr('bwalk', -20, -10, -1.1, { w: 3.5, d: 3 }), pr('snownet', 44, -33, 0.1, { w: 6, d: 5 }), pr('drums', 38, -30)])
      };
    })(),
    // гл. 8, миссия 3: батарея на склоне (по картинке) — капониры (−30, −20), (−12, −10), (8, −2); землянка (−6, −34); озеро (−40, 32)
    // Кадр p(u, v): v > 0 — к зрителю
    s8m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[14, 40], [20, 28], [24, 14], [22, 0], [16, -12], [6, -20], [-4, -22]], R2 = [[-52, 3], [-40, -3], [-28, -6], [-20, -14], [-12, -24], [-4, -22]];
      // телефонная линия: столб в начале каждого пролёта, провода до следующего
      const props = [], line = pts => { for (let i = 0; i + 1 < pts.length; i++) { const [u0, v0] = pts[i], [u1, v1] = pts[i + 1], L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 11));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; if (inMap(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, 2)) props.push(pr('tline', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(L / N) })); } } };
      line([[-44, -26], [-30, -36], [-12, -42], [8, -40], [28, -32], [42, -22], [46, -4], [42, 14], [34, 30]]);
      const TREES = [[-54, -12, 3.5], [-6, 22, 3], [6, 30, 3], [34, 6, 3], [44, 26, 3], [48, -8, 3], [-44, -36, 3], [24, -46, 3], [-2, 44, 2.6], [30, 40, 2.6], [-30, 44, 2.6]];
      const ROCKS = [[-34, 8, 3.5], [-14, 6, 3], [4, 12, 3.5], [32, -2, 3], [-44, -8, 3], [-24, -46, 4], [4, -52, 4], [38, -40, 4], [8, 24, 2.4], [44, 40, 3], [-24, 10, 4.5], [-12, 9, 4], [-2, 12, 3.5], [36, -6, 3.5]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1)), rocks = ROCKS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('icecliff', u, v, r, 1, { scan: 1 }));
      return { W: 130, H: 84, look: { decid: 0 }, softRoads: 2.2, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-4, -44, 46, 9), Hh(-30, -50, 26, 4), Hh(36, -46, 26, 4.5), Hh(50, 20, 16, 2.5), Hh(-44, 19, 16, -2.8), Hh(-35, 23, 11, -2.2), Hh(-53, 15, 11, -2.2), Hh(-30, 28, 10, -1.0)], plates: [], relief: 0.6,
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(16, 36), { r: 4 }), Object.assign(q(-38, -4), { r: 3 }), Object.assign(q(-4, -22), { r: 7 })],
        lm: Object.assign({ k: 'bunker' }, q(-40, -90)),
        obs: trees.concat(rocks, [
          B('gunpit', -30, -20, 6, 6, 1, 0.5), B('gunpit', -12, -10, 6, 6, 1, 0.4), B('gunpit', 8, -2, 6, 6, 1, 0.3),
          B('hut', -6, -36, 10, 6, 1, 0.05, { long: 1 }), B('tent', 16, -30, 5, 4, 1, -0.1, { col: '#a89c7c' }), B('tent', 27, -24, 5, 4, 1, -0.3, { col: '#9c9072' }), B('wtower', 37, -14, 4, 4, 1, 0.2),
          B('crates', -20, -32, 2.4, 1.4, 0, 0.2), B('crates', -2, -26, 2.4, 1.4, 0, 0.5), B('crates', 14, -18, 2.4, 1.4, 0, 0.4), B('crates', -36, -12, 2.4, 1.4, 0, 0.6), B('crates', 34, -30, 2.4, 1.4, 0, 0.1),
          B('bags', 28, 8, 3.2, 1.2, 0, 0.3), B('bags', -30, 2, 3.2, 1.2, 0, 0.8)]),
        props: props.concat([pr('icelake', -44, 19, 0.2, { w: 34, d: 24, yo: 1.5 }),
          pr('snownet', -30, -20, 0.5, { w: 7.5, d: 6.5 }), pr('snownet', -12, -10, 0.4, { w: 7.5, d: 6.5 }), pr('snownet', 8, -2, 0.3, { w: 7.5, d: 6.5 }),
          pr('shells', -24, -24, 0.4), pr('shells', -6, -14, 0.3), pr('shells', 14, -6, 0.2), pr('woodpile', 2, -36, 0.05, { w: 4 }), pr('brazier', 33, -10),
          pr('avfence', -10, -52, 0.1, { w: 10 }), pr('avfence', 10, -54, -0.05, { w: 12 }), pr('avfence', 30, -48, -0.2, { w: 10 }), pr('avfence', -24, -44, 0.2, { w: 8 })])
      };
    })(),
    // гл. 8, миссия 4: канатная дорога (по картинке) — станция (−2, −26), опоры (26, −34), (44, −46), (60, −58); ворота (−4, 24); помост (12, 2)
    // Кадр p(u, v): v > 0 — к зрителю
    s8m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const fence = [], run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t; if (inMap(u, v, -4)) fence.push(B('fence', r2(u), r2(v), r2(L / N + (k === 0 || k === N - 1 ? 0.25 : 0.05)), 0.3, 1, da)); } };
      run(-40, 24, -9, 24); run(1, 24, 32, 24); run(32, 24, 46, 8); run(46, 8, 46, -38); run(46, -38, -22, -38); run(-22, -38, -40, -12); run(-40, -12, -40, 24);
      // канатная дорога: опоры по линии, трос стартует с горизонтального шкива станции
      const TW = [[26, -34, 12], [44, -46, 13], [60, -58, 14]], CP = [[7.4, -26, 6.5]].concat(TW.map(([u, v, h]) => [u, v, h + 0.75]));
      const towers = TW.map(([u, v, h], i) => { const [u0, v0] = CP[i], [u1, v1] = CP[i + 2] || CP[i + 1]; return B('ctower', u, v, 3, 3, 1, r2(-Math.atan2(v1 - v0, u1 - u0)), { hh: h }); });
      const R1 = [[-4, 46], [-4, 34], [-4, 24], [-3, 12], [-2, -4], [-2, -12]], R2 = [[-24, 44], [-14, 34], [-6, 26], [-4, 24], [-12, 10], [-14, -6], [-8, -12]];
      const TREES = [[-50, 30, 3.5], [-56, 6, 3.5], [-50, -20, 3.5], [16, 40, 3], [30, 34, 3], [-30, 40, 3], [52, 0, 3.5], [52, -24, 3.5], [36, -48, 3], [12, -46, 3], [-14, -48, 3], [56, 20, 3]];
      const ROCKS = [[-46, 40, 4], [8, 44, 3.5], [-56, -6, 4], [60, -14, 4.5], [26, -50, 4]];
      const trees = TREES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1)), rocks = ROCKS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('icecliff', u, v, r, 1, { scan: 1 }));
      return { W: 130, H: 84, look: { decid: 0 }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(44, -50, 30, 9), Hh(20, -54, 20, 5), Hh(-40, 44, 14, 2.5), Hh(60, 10, 16, 3)], plates: [], relief: 0.5,
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(-6, 38), { r: 4 }), Object.assign(q(-2, -8), { r: 8 }), Object.assign(q(-22, 8), { r: 3 })],
        lm: Object.assign({ k: 'tower' }, q(-30, -92)),
        obs: fence.concat(trees, rocks, towers, [
          B('cstation', -2, -27, 22, 13, 1, 0), B('barracks', -27, -24, 16, 8, 1, 0.05), B('wtower', -34, 16, 4, 4, 1, 0.1), B('slight', -28, 14, 1.4, 1.4, 1, 0, { beam: q(4, 2) }),
          B('bigen', -26, 2, 4.4, 2.2, 1, 0.1), B('truck', 30, 8, 7, 2.6, 1, -0.35), B('mgnest', 30, 18, 4, 4, 1, 0.3), Cc('barrels', -20, 6, 1.1, 0), Cc('barrels', 36, -8, 1, 0),
          B('crates', 38, -2, 2.4, 1.4, 0, 0.2), B('crates', 16, -18, 2.4, 1.4, 0, 0.1), B('crates', -16, -14, 2.4, 1.4, 0, 0.3), B('bags', -22, -12, 3.2, 1.2, 0, 0), B('bags', 24, -26, 3.2, 1.2, 0, 0.4)]),
        props: [Object.assign(pr('barrier', -4, 24, 0), { up: 1 }), pr('lamp', -10, 22, 0.3), pr('lamp', 3, 22, 0.3), pr('lamp', -14, -16, 0), pr('lamp', 14, -14, 0), pr('lamp', 36, 14, 0),
          pr('scaffold', 12, 2, 0.1, { w: 7, d: 5 }), pr('pshield', 20, 7, 0.5), pr('drums', -18, 0), pr('drums', 40, -14), pr('woodpile', -36, -20, 0.05, { w: 3.5 }),
          pr('charges', 24, -31, 0.4), pr('charges', 28, -37, 0.4), pr('cables', 18, -30, 0.4, { w: 10 }),
          Object.assign({ k: 'ropeway' }, q(CP[0][0], CP[0][1]), { pts: CP.map(([u, v, h]) => p(u, v).concat([h])), cars: [[0, 0.55, 1], [1, 0.4, -1], [1, 0.75, 1], [2, 0.5, -1]] })]
      };
    })(),
    // гл. 8, миссия 5: вершина дозора (по картинке) — кольцо стены вокруг (10, −30) r 16, серпантин R1 снизу слева, тропа R2 справа
    // Кадр p(u, v): v > 0 — к зрителю
    s8m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[-40, 42], [-22, 40], [-34, 30], [-16, 25], [-30, 15], [-12, 9], [-20, -2], [-4, -10], [2, -18]], R2 = [[34, 22], [40, 10], [33, 0], [40, -10], [28, -18], [16, -22]], RTS = [R1, R2];
      const dR = (u, v) => { let b = 1e9; for (const pts of RTS) for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      // каменные стенки вдоль серпантина (с обеих сторон) и кольцо бруствера на вершине; где стенка легла бы на соседний виток — пропуск
      const walls = [], along = (pts, off, n0, n1) => { for (let i = n0; i < n1; i++) { const [u0, v0] = pts[i], [u1, v1] = pts[i + 1], L = Math.hypot(u1 - u0, v1 - v0), nu = -(v1 - v0) / L, nv = (u1 - u0) / L, N = Math.max(1, Math.round(L / 3)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t + nu * off, v = v0 + (v1 - v0) * t + nv * off; if (!inMap(u, v, 2) || dR(u, v) < Math.abs(off) - 0.4) continue; walls.push(B('stonewall', r2(u), r2(v), r2(L / N + 0.15), 0.8, 1, da)); } } };
      along(R1, 3.4, 0, R1.length - 2); along(R1, -3.4, 0, R1.length - 2);
      const SC = [10, -30], SR = 16; for (let k = 0; k < 26; k++) { const a0 = k / 26 * 6.283, a1 = (k + 1) / 26 * 6.283, am = (a0 + a1) / 2, u = SC[0] + Math.cos(am) * SR, v = SC[1] + Math.sin(am) * SR;
        if (!inMap(u, v, 2) || dR(u, v) < 4.5) continue; walls.push(B('stonewall', r2(u), r2(v), r2(SR * (a1 - a0) + 0.3), 0.9, 1, r2(-(am + Math.PI / 2)))); }
      const PINES = [[-48, 30, 2.4], [-6, 30, 2.4], [22, 14, 2.4], [-24, -10, 2.6], [46, -24, 2.6], [-2, 40, 2.4], [-44, 8, 2.6], [30, -48, 2.6]];
      const ROCKS = [[-4, 18, 4], [8, 6, 3.5], [20, 26, 4], [-28, 2, 3.5], [52, 8, 4], [52, -10, 4], [24, -4, 3], [-12, -20, 3.5], [-36, -6, 4], [44, 30, 4], [-52, 18, 4], [-8, 46, 3], [10, 30, 3.5], [36, -36, 3.5], [-14, -40, 3.5]];
      const pines = PINES.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1)), rocks = ROCKS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('icecliff', u, v, r, 1, { scan: 1 }));
      return { W: 130, H: 84, look: { decid: 0 }, softRoads: 2.6, cover: ['bags', 'rocks'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(8, -28, 50, 9), Hh(10, -30, 20, 3), Hh(-30, -30, 24, 5), Hh(50, -20, 20, 4)], plates: [], relief: 0.9,
        trenches: [[[25, -24], [27, -31], [24, -38]].map(([u, v]) => p(u, v))],
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(-38, 40), { r: 3 }), Object.assign(q(32, 20), { r: 3 }), Object.assign(q(8, -26), { r: 7 })],
        lm: Object.assign({ k: 'radar' }, q(60, -92)),
        obs: walls.concat(pines, rocks, [
          B('relay', 14, -37, 8, 7, 1, 0.1), B('radarst', 0, -38, 6, 6, 1, 0.2), B('pylon', -6, -30, 3, 3, 1, 0), B('slight', 20, -32, 1.4, 1.4, 1, 0, { beam: q(40, 20) }),
          B('bigen', -2, -22, 4.4, 2.2, 1, 0.3), Cc('barrels', 4, -22, 1.1, 0), B('crates', 6, -34, 2.4, 1.4, 0, 0.1), B('crates', 18, -26, 2.2, 1.2, 0, 0.4), B('bags', 22, -18, 3.2, 1.2, 0, 0.6)]),
        props: [pr('shelter', 4, -30, 0.1, { w: 6, d: 4 }), pr('flag', 24, -34, 0), pr('wflag', 26, -30, 0), pr('cairn', 10, 6, 0.4), pr('drums', 0, -26)]
      };
    })(),
    // гл. 8, миссия 6: перевал Вердикта (по картинке) — стена v = 0 от u −30 до 30, ворота u −3..3, башни (±33, 0); двор до v −34
    // Кадр p(u, v): v > 0 — к зрителю
    s8m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const R1 = [[0, 46], [0, 30], [0, 14], [0, 4], [0, -4], [0, -14]], R2 = [[-34, 40], [-26, 26], [-12, 14], [-3, 6], [0, 0], [-4, -10], [-10, -18]], RTS = [R1, R2];
      const dR = (u, v) => { let b = 1e9; for (const pts of RTS) for (let i = 0; i + 1 < pts.length; i++) { const [a0, b0] = pts[i], [a1, b1] = pts[i + 1], du = a1 - a0, dv = b1 - b0, L2 = du * du + dv * dv, t = Math.max(0, Math.min(1, ((u - a0) * du + (v - b0) * dv) / L2)); b = Math.min(b, Math.hypot(u - a0 - du * t, v - b0 - dv * t)); } return b; };
      const walls = [], run = (u0, v0, u1, v1, out) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(L / 8)), da = r2(-Math.atan2(v1 - v0, u1 - u0) + (out ? Math.PI : 0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; walls.push(B('swall', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + 0.05), 3, 1, da)); } };
      run(-29, 0, -3.2, 0); run(3.2, 0, 29, 0); run(-33, -4, -31, -34, 1); run(33, -4, 31, -34);   // фасад (ворота) и боковые стены к скалам
      const back = []; for (let k = 0; k < 10; k++) { const u = -27 + k * 6; back.push(B('stonewall', u, -36, 6.15, 0.9, 1, 0)); }   // низкий парапет над обрывом
      const CR = [[-13, 9, 2.4], [12, 24, 2.6], [-9, 33, 2.2], [17, 7, 2], [-22, 18, 2]], props = [];
      for (let v = 8; v <= 34; v += 5) for (const s of [-1, 1]) for (let j = 0; j < 3; j++) { const u = s * (5.5 + j * 4.2 + ((v / 5) % 2) * 2.1), vv = v + ((j * 7) % 3) - 1;   // надолбы рядами вдоль дороги
        if (!inMap(u, vv, 3) || dR(u, vv) < 3.6 || CR.some(([a, b, r]) => Math.hypot(u - a, vv - b) < r + 1.6)) continue; props.push(pr('teeth', r2(u), r2(vv), r2((u * 0.7 + vv) % 1.5))); }
      for (const [u, v, r] of CR) if (dR(u, v) > r + 1) props.push(pr('crater', u, v, 0, { r }));
      const FIRS = [[-44, 36, 3], [-38, 14, 3], [-24, 38, 2.6], [22, 40, 2.6], [30, 30, 3], [40, 14, 3], [-46, 2, 3], [46, 0, 3], [-40, -40, 3], [44, -40, 3], [14, 40, 2.4], [-30, 46, 2.6], [-50, -30, 3], [50, -30, 3], [-38, 26, 2.6], [40, 26, 2.6], [-18, 44, 2.4], [26, 46, 2.4], [-52, 40, 3], [52, 36, 3], [-44, -24, 2.6], [44, -24, 2.6], [-40, -2, 2.6], [38, 4, 2.6]];
      const ROCKS = [[-46, -14, 6], [-42, -28, 5.5], [-48, 18, 5], [46, -16, 6], [42, -30, 5.5], [48, 18, 5], [-38, -48, 5], [38, -48, 5], [-56, 30, 5], [56, 4, 5], [-56, -2, 5]];
      const firs = FIRS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1)), rocks = ROCKS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('icecliff', u, v, r, 1, { scan: 1 }));
      return { W: 130, H: 84, look: { decid: 0 }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-54, -12, 24, 11), Hh(54, -14, 24, 11), Hh(-50, 26, 14, 5), Hh(50, 24, 14, 5), Hh(0, -60, 26, -6)], plates: [], relief: 0.6,
        trenches: [[[-40, 34], [-32, 22], [-34, 12], [-24, 6]].map(([u, v]) => p(u, v)), [[34, 38], [26, 26], [32, 16], [24, 6]].map(([u, v]) => p(u, v))],
        routes: [R1.map(([u, v]) => p(u, v)), R2.map(([u, v]) => p(u, v))],
        plazas: [Object.assign(q(0, -16), { r: 7 }), Object.assign(q(0, 38), { r: 3 }), Object.assign(q(-30, 32), { r: 3 })],
        lm: Object.assign({ k: 'fort' }, q(0, -92)),
        obs: walls.concat(back, firs, rocks, [
          B('stower', -33, 0, 10, 10, 1, 0), B('stower', 33, 0, 10, 10, 1, 0),
          B('pillbox', -16, -26, 6, 5, 1, 0.1), B('pillbox', 14, -10, 6, 5, 1, -0.2), B('gunpit', -16, -8, 6, 6, 1, 0.2), B('gunpit', 20, -4, 5, 5, 1, -0.3),
          B('hut', 20, -27, 12, 7, 1, 0, { long: 1 }), B('truck', 8, -24, 7, 2.6, 1, 0.4), B('truck', -24, -16, 7, 2.6, 1, -1.2), B('truck', 26, -14, 7, 2.6, 1, 1.0),
          B('crates', -8, -24, 2.4, 1.4, 0, 0.2), B('crates', -22, -4, 2.2, 1.2, 0, 0), B('crates', 6, -6, 2.2, 1.2, 0, 0.5), Cc('barrels', -6, -30, 1.1, 0), Cc('barrels', 28, -22, 1, 0),
          B('bags', -10, -4, 3.4, 1.2, 0, 0), B('bags', 9, -2, 3.4, 1.2, 0, 0)]),
        props: props.concat([pr('sgate', 0, 0, 0, { w: 6.4 }), pr('flag', -33, -1), pr('drums', -26, -26), pr('drums', 26, -32), pr('woodpile', 10, -32, 0, { w: 3 }), pr('lamp', -16, -12, 0), pr('lamp', 7, -16, 0)])
      };
    })(),
    // гл. 9, миссия 1: вход в «Омегу» (по картинке) — стена v −48, ангар (−24, −30), гермоворота (10, −16) r 8, забор v 14 с воротами u −4..9
    // Кадр p(u, v): v > 0 — к зрителю
    s9m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const Hh = (u, v, r, h) => Object.assign(q(u, v), { r, h });
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const fence = [], run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t; if (inMap(u, v, -4)) fence.push(B('fence', r2(u), r2(v), r2(L / N + (k === 0 || k === N - 1 ? 0.25 : 0.05)), 0.3, 1, da)); } };
      run(-60, 14, -9.3, 14); run(9.3, 14, 60, 14);
      const back = []; for (let u = -128; u <= 128; u += 8) back.push(B(u % 32 === 0 ? 'bwtower' : 'bigwall', u, -48, u % 32 === 0 ? 5 : 8.1, u % 32 === 0 ? 5 : 2, 1, 0));
      const FIRS = [[-30, 24, 2.6], [-44, 30, 3], [-32, 42, 2.6], [22, 26, 2.6], [36, 34, 3], [16, 42, 2.4], [-52, 18, 2.6], [48, 22, 2.6], [-8, 44, 2.4]];
      const firs = FIRS.filter(([u, v]) => inMap(u, v, 2)).map(([u, v, r]) => Cc('snowforest', u, v, r, 1)), bush = [[-36, 20], [-14, 24], [12, 22], [28, 20], [-26, 34], [30, 44], [-48, 40], [8, 32]].filter(([u, v]) => inMap(u, v, 2)).map(([u, v]) => pr('deadbush', u, v));
      return { W: 130, H: 84, look: { decid: 0 }, softRoads: 3, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [Hh(-40, 36, 12, 2), Hh(40, 38, 12, 2)], plates: [], backWall: Object.assign(q(0, -49.5), { nx: -0.78, nz: 0.62 }),
        routes: [[p(3, 46), p(3, 30), p(2, 14), p(2, 4), p(0, -2)], [p(-22, 46), p(-12, 30), p(-2, 18), p(1, 14), p(-8, 2), p(-20, -10)]],
        plazas: [Object.assign(q(0, -2), { r: 6 }), Object.assign(q(-22, -11), { r: 4 }), Object.assign(q(3, 36), { r: 3 })],
        lm: Object.assign({ k: 'bunker' }, q(0, -92)),
        obs: fence.concat(back, firs, [
          B('qhangar', -24, -32, 22, 28, 1, 0), Cc('ravine', 10, -16, 9.6, -1), Cc('ravine', 4, -16, 7, -1), Cc('ravine', 16, -16, 7, -1),
          B('wunit', 16, -42, 9, 5, 1, 0), B('wunit', 38, -42, 9, 5, 1, 0), B('pipes', 27, -44, 10, 3, 1, 0), B('pipes', -2, -44, 8, 3, 1, 0),
          B('fmast', -40, -14, 2.4, 2.4, 1, 0.3), B('fmast', 4, -38, 2.4, 2.4, 1, 0), B('fmast', 42, -8, 2.4, 2.4, 1, -0.4),
          B('apc', -30, -6, 2.6, 6.6, 1, 1.3, { black: 1 }), B('apc', -34, 3, 2.6, 6.6, 1, 1.5, { black: 1 }), B('apc', 38, -18, 2.6, 6.6, 1, -1.4, { black: 1 }),
          B('mgnest', -38, 10, 4, 4, 1, 0.2), B('mgnest', 36, 8, 4, 4, 1, -0.3), B('mgnest', 36, -28, 4, 4, 1, 0),
          B('tarpstack', -6, -9, 5, 3.5, 1, 0.1), B('crates', -18, 2, 2.4, 1.4, 0, 0.2), B('crates', -40, -26, 2.4, 1.4, 0, 0), B('tarpstack', -40, -34, 5, 3.5, 1, 0),
          B('tarpstack', 24, 6, 5, 3.5, 1, -0.1), B('crates', 28, 0, 2.4, 1.4, 0, 0.3), B('crates', 26, -34, 2.4, 1.4, 0, 0), B('tarpstack', -4, -36, 5, 3.5, 1, 0), B('crates', 44, -30, 2.4, 1.4, 0, 0.2),
          B('kpp', -6.6, 14, 5, 4, 1, 0), B('bags', -20, 8, 3.4, 1.2, 0, 0), B('bags', 16, 10, 3.4, 1.2, 0, 0)]),
        props: bush.concat([Object.assign(pr('barrier', -3.8, 14, 0), { up: 1 }), pr('bhatch', 10, -16, 0, { r: 8 }), pr('lot', 0, -17, 0, { w: 100, d: 62 }),
          pr('lamp', -10, 10, 0), pr('lamp', 12, 10, 0), pr('drums', -44, -20), pr('drums', 30, -38), pr('vent', -10, -42), pr('vent', 46, -40)])
      };
    })(),
    // гл. 9, миссия 2: лаборатория «Омеги» (по картинке) — коробка u −48..48, v −40..34; вход снизу (0, 34) и (−42, 34)
    // Кадр p(u, v): v > 0 — к зрителю. Комнаты: коридор A (u < −36), клетки (−36..−10, v < 8), предбанник (−36..−10, v > 8), зал колб (−10..18, v < 8),
    // холл (−10..16, v > 8), операционная (18..48, v < −14), лаборатория (18..48, −14..8), кабинет (16..48, v > 8)
    s9m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const walls = [], W = (u0, v0, u1, v1, pipes) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(L / 10)), da = r2(-Math.atan2(v1 - v0, u1 - u0)), du = (u1 - u0) / L, dv = (v1 - v0) / L;   // стена со стыками внахлёст 0.6 на концах
        const a0 = [u0 - du * 0.6, v0 - dv * 0.6], a1 = [u1 + du * 0.6, v1 + dv * 0.6], LL = L + 1.2;
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; walls.push(B('lwall', r2(a0[0] + (a1[0] - a0[0]) * t), r2(a0[1] + (a1[1] - a0[1]) * t), r2(LL / N + 0.04), 1.2, 1, da, pipes ? { pipes } : {})); } };
      W(-48, -40, 48, -40, 1); W(-48, -40, -48, 34, -1); W(48, -40, 48, 34, 1); W(-48, 34, -45.5, 34); W(-38.5, 34, -3.5, 34, -1); W(3.5, 34, 48, 34, -1);   // внешний контур, два входа
      W(-36, -40, -36, 17.5, 1); W(-36, 24.5, -36, 34, 1); W(-10, -40, -10, 17.5); W(-10, 24.5, -10, 34);   // коридор A, клетки/зал
      W(-36, 8, -26, 8); W(-20, 8, -10, 8); W(-36, -24, -26, -24); W(-36, -8, -26, -8); W(-20, -24, -10, -24); W(-20, -8, -10, -8);   // клетки
      W(-10, 8, -1.5, 8); W(5.5, 8, 48, 8); W(18, -40, 18, -30.5); W(18, -23.5, 18, -6.5); W(18, 0.5, 18, 8); W(18, -14, 29.5, -14); W(36.5, -14, 48, -14); W(16, 8, 16, 19.5); W(16, 26.5, 16, 34);
      const cages = []; for (const [v0, v1, bk] of [[-40, -24, 0.4], [-24, -8, 0], [-8, 8, 0.6]]) { cages.push(B('cage', -26, (v0 + v1) / 2, v1 - v0 - 0.6, 0.3, 0, -Math.PI / 2, bk ? { broken: 1, bk, side: 1 } : {})); cages.push(B('cage', -20, (v0 + v1) / 2, v1 - v0 - 0.6, 0.3, 0, Math.PI / 2, bk !== 0.4 ? { broken: 1, bk: 0.5, side: 1 } : {})); }
      const rock = [B('rockmass', -63, -6, 29, 116, 1, 0), B('rockmass', 63, -6, 29, 116, 1, 0), B('rockmass', 0, -53, 98, 25, 1, 0), B('rockmass', -21, 44, 34, 19, 1, 0), B('rockmass', 26, 44, 44, 19, 1, 0), B('rockmass', -47.2, 44, 3, 19, 1, 0)];
      const props = [], lamp = (u, v, da) => props.push(pr('redlamp', u, v, da));
      for (const [u, v, da] of [[-47.2, -20, -Math.PI / 2], [-47.2, 12, -Math.PI / 2], [-36.8, -30, Math.PI / 2], [-26.6, -32, Math.PI / 2], [-19.4, -16, -Math.PI / 2], [-26.6, 0, Math.PI / 2], [-30, 33.2, Math.PI], [-9.2, -30, -Math.PI / 2],
        [4, -39.2, 0], [17.2, -16, Math.PI / 2], [-8, 33.2, Math.PI], [8, 8.8, 0], [30, -39.2, 0], [47.2, -2, Math.PI / 2], [30, 33.2, Math.PI], [12, 33.2, Math.PI]]) lamp(u, v, da);
      for (const [u, v, w, da] of [[0, 34, 7, 0], [-42, 34, 7, 0], [2, 8, 7, 0], [-36, 21, 7, -Math.PI / 2], [-10, 21, 7, -Math.PI / 2], [18, -27, 7, -Math.PI / 2], [18, -3, 7, -Math.PI / 2], [33, -14, 7, 0], [16, 23, 7, -Math.PI / 2]]) props.push(pr('hdoor', u, v, da, { w }));
      for (const [u, v, da] of [[-42, -10, 0], [-42, 16, 0], [-23, -16, 0], [6, -22, 0.2], [-2, -10, 1.4], [0, 22, 0], [-23, 20, 0]]) props.push(pr('drain', u, v, da));
      for (const [u, v, r, c] of [[4, -28, 2.6, '#2e7a44'], [10, -22, 2.0, '#2e7a44'], [-4, -24, 1.6, '#2e7a44'], [-42, 4, 2.0, '#1e2a30'], [-22, -30, 1.2, '#4a1414'], [32, -24, 1.0, '#4a1414'], [-4, 26, 2.2, '#1e2a30'], [-30, 16, 1.6, '#1e2a30'], [6, 14, 1.4, '#1e2a30']]) props.push(pr('puddle', u, v, 0, { r, col: c }));
      for (const [u, v, da] of [[-42, -22, 0.4], [-44, 24, -0.3], [-23, 2, 0.2], [-6, 18, 0.8], [2, -6, -0.3], [-30, -28, 0.6], [-14, -16, 1.2]]) props.push(pr('claw', u, v, da));
      for (const [u, v] of [[-31, -34], [-31, -16], [-15, -34], [-15, 0]]) props.push(pr('cellbed', u, v, 0.2));
      for (const [u, v, w, da] of [[-42, -38.8, 10, 0], [-46.8, -6, 20, -Math.PI / 2], [-37.2, 0, 20, Math.PI / 2], [-14, 32.8, 6, Math.PI], [30, 6.8, 10, Math.PI], [-23, 32.8, 18, Math.PI]]) props.push(pr('wpipes', u, v, da, { w }));
      return { W: 130, H: 84, look: { decid: 0, ground: ['#3a3936', '#34332f', '#403e3a'], grass: '#3a3936', road: '#3e3d39' }, softRoads: 2, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(0, 46), p(0, 30), p(2, 16), p(2, 8), p(2, -2), p(2, -16)], [p(-42, 46), p(-42, 30), p(-42, 21), p(-36, 21), p(-28, 18), p(-23, 10), p(-23, -6), p(-23, -30)]],
        plazas: [Object.assign(q(2, -18), { r: 6 }), Object.assign(q(-23, -32), { r: 2.5 }), Object.assign(q(0, 22), { r: 4 })],
        lm: Object.assign({ k: 'reactor' }, q(0, -92)),
        obs: walls.concat(cages, rock, [
          B('vat', -6, -35, 3.4, 3.4, 1, 0, { broken: 1 }), B('vat', 0, -36, 3.4, 3.4, 1, 0), B('vat', 6, -35, 3.4, 3.4, 1, 0, { broken: 1 }), B('vat', 12, -36, 3.4, 3.4, 1, 0), B('vat', 11, -27, 6.4, 3.0, 1, 0.5, { fall: 1 }),
          B('lconsole', -6, -18, 3.4, 1.4, 0, 0.3), B('lbench', 9, -14, 4.4, 1.6, 0, 0.1), B('lbench', -4, -4, 3.6, 1.4, 0, 0.2), B('lconsole', 14, -6, 2.4, 1.2, 0, -0.4),
          B('optable', 32, -28, 2.6, 1.0, 0, 0.1), B('lcab', 22, -38.4, 2.4, 0.8, 1, 0), B('lcab', 25, -38.4, 2.4, 0.8, 1, 0), B('lcab', 46.4, -30, 2.4, 0.8, 1, Math.PI / 2), B('lbench', 41, -21, 2.6, 1.2, 0, 0),
          B('lbench', 28, -6, 6, 1.6, 0, 0), B('lbench', 38, 2, 6, 1.6, 0, 0), B('lcab', 46.4, -8, 2.4, 0.8, 1, Math.PI / 2), B('lcab', 46.4, -4.6, 2.4, 0.8, 1, Math.PI / 2), B('lcab', 22, -12.6, 2.4, 0.8, 1, Math.PI),
          B('odesk', 34, 22, 3.4, 1.6, 0, Math.PI), B('fcab', 22, 9.6, 3, 0.9, 1, 0), B('bshelf', 27, 9.6, 3.4, 0.6, 1, 0), B('bshelf', 46.6, 20, 3.4, 0.6, 1, Math.PI / 2),
          B('lcab', -33, 32.6, 2.4, 0.8, 1, Math.PI), B('lcab', -29.8, 32.6, 2.4, 0.8, 1, Math.PI), B('crates', -16, 30, 2.4, 1.4, 0, 0.1), B('crates', -14, 12, 2.2, 1.2, 0, 0.4), B('crates', 12, 30, 2.2, 1.2, 0, 0.3), B('lcab', -46.6, -30, 2.4, 0.8, 1, -Math.PI / 2),
          B('lconsole', -6, 28, 3.6, 1.4, 0, Math.PI), B('lbench', 11, 15, 3.6, 1.4, 0, 0.3), B('optable', -7, 15, 2.6, 1.0, 0, 1.2), B('lcab', 14.8, 28, 2.4, 0.8, 1, -Math.PI / 2), B('lcab', 14.8, 31, 2.4, 0.8, 1, -Math.PI / 2),
          B('lcab', -32, 9.4, 2.4, 0.8, 1, 0), B('lcab', -29, 9.4, 2.4, 0.8, 1, 0), B('optable', -20, 28, 2.6, 1.0, 0, 0.4), Cc('barrels', -13, 27, 1.1, 0), B('crates', -46, -26, 2.2, 1.2, 0, 0.2), Cc('barrels', -45.6, -2, 1, 0), B('crates', -45.6, 28, 2.2, 1.2, 0, 0),
          B('lconsole', -6, -28, 2.6, 1.2, 0, 0.6), B('lbench', 14, -12, 3, 1.2, 0, 1.4), B('lcab', 46.4, -36, 2.4, 0.8, 1, Math.PI / 2), B('lconsole', 44, -2, 2.4, 1.2, 0, Math.PI / 2)]),
        props: props.concat([pr('lfloor', 0, -3, 0, { w: 96, d: 74 }), pr('drums', -45, -14), pr('drums', -16, 32), pr('drums', 44, 30), pr('carpet', 34, 22, 0, { w: 8, d: 6 }), pr('ivstand', 30, -25.6), pr('ivstand', 35, -31), pr('cables', 6, -30, 0.2, { w: 8 })])
      };
    })(),
    // гл. 9, миссия 3: склад образцов (по картинке) — зал u −48..48, v −40..20; гермоворота (−10, 20) — цель, заваренные (26, 20); перед стеной площадка до v 34
    // Кадр p(u, v): v > 0 — к зрителю
    s9m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const walls = [], W = (u0, v0, u1, v1, pipes) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(L / 10)), da = r2(-Math.atan2(v1 - v0, u1 - u0)), du = (u1 - u0) / L, dv = (v1 - v0) / L;
        const a0 = [u0 - du * 0.6, v0 - dv * 0.6], a1 = [u1 + du * 0.6, v1 + dv * 0.6], LL = L + 1.2;
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; walls.push(B('lwall', r2(a0[0] + (a1[0] - a0[0]) * t), r2(a0[1] + (a1[1] - a0[1]) * t), r2(LL / N + 0.04), 1.2, 1, da, pipes ? { pipes } : {})); } };
      W(-48, -40, 48, -40, 1); W(-48, -40, -48, 20, -1); W(48, -40, 48, 20, 1); W(-48, 20, -14.6, 20, -1); W(-5.4, 20, 48, 20, -1);
      const rock = [B('rockmass', -63, -6, 29, 116, 1, 0), B('rockmass', 63, -6, 29, 116, 1, 0), B('rockmass', 0, -53, 98, 25, 1, 0), B('rockmass', -40, 32, 18, 24, 1, 0), B('rockmass', 42, 34, 14, 28, 1, 0)];
      const cages = [[-40, -32, 1], [-28, -32, 0], [-15, -32, 1], [-40, -19, 0], [-28, -19, 1], [-40, -6, 1], [-28, -6, 0], [-38, 9, 1], [-22, 7, 1]].map(([u, v, m]) => B('bigcage', u, v, 9, 7, 1, 0, m ? { mon: 1 } : {}));
      const vats = []; for (const v of [-34, -22]) for (const u of [16, 26, 36, 44]) vats.push(B('vat', u, v, 4.6, 4.6, 1, 0, { blue: 1, big: 1, mon: 1 })); vats.push(B('vat', 36, -10, 4.6, 4.6, 1, 0, { blue: 1, big: 1, mon: 1 }), B('vat', 44, -10, 4.6, 4.6, 1, 0, { blue: 1, big: 1 }));
      const props = [];
      for (const [u, v, da] of [[-47.2, -20, -Math.PI / 2], [-47.2, 6, -Math.PI / 2], [47.2, -2, Math.PI / 2], [-30, -39.2, 0], [20, -39.2, 0], [-30, 19.2, Math.PI], [12, 19.2, Math.PI], [40, 19.2, Math.PI]]) props.push(pr('redlamp', u, v, da));
      for (const [u, v] of [[-4, -30], [-4, -12], [8, -30], [8, -12], [8, 4], [-34, 1], [-22, -26], [-24, -13], [-34, -13], [-46, -13], [-16, 12], [30, 2], [-20, 14], [16, 14], [12, -16], [12, -28], [21, -16], [21, -28], [31, -28], [40, -16], [40, -28], [28, 14], [36, 14], [-18, 18], [6, 18]]) props.push(pr('flamp', u, v));
      for (let u = -42; u <= 44; u += 8) props.push(pr('wlamp', u, -39.4, 0)); for (let v = -34; v <= 16; v += 8) { props.push(pr('wlamp', -47.4, v, -Math.PI / 2)); props.push(pr('wlamp', 47.4, v, Math.PI / 2)); } for (const u of [-44, -36, -28, -20, -1, 6, 14, 20, 32, 40, 46]) props.push(pr('wlamp', u, 19.4, Math.PI));
      for (const [u, v, w, d] of [[-34, -19, 26, 40], [30, -22, 34, 30], [2, -4, 12, 50]]) props.push(pr('ymark', u, v, 0, { w, d }));
      for (const [u, v, da] of [[-34, -26, 0], [-34, -13, 0], [2, -22, 0], [2, 4, 0], [-30, 15, 0], [20, 10, 0.3]]) props.push(pr('drain', u, v, Math.PI / 2 + da));
      for (const [u, v, r] of [[-6, 8, 1.8], [14, -4, 1.4], [-18, -24, 1.2], [30, 12, 1.6], [-12, 28, 2.0]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, da] of [[-24, 0, 0.4], [-34, 14, -0.3]]) props.push(pr('claw', u, v, da));
      return { W: 130, H: 84, look: { decid: 0, ground: ['#3a3936', '#34332f', '#403e3a'], grass: '#3a3936', road: '#3e3d39' }, softRoads: 2, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        gate: Object.assign(q(-10, 20), { w: 9.4, a: A1, st: 'blast' }),
        routes: [[p(-14, 46), p(-12, 32), p(-10, 26), p(-10, 20), p(-6, 12), p(0, 2), p(2, -14)], [p(20, 46), p(14, 32), p(0, 26), p(-8, 22), p(-10, 20), p(-12, 14), p(-12, -2), p(-20, -12)]],
        plazas: [Object.assign(q(2, -16), { r: 6 }), Object.assign(q(-20, -13), { r: 2.6 }), Object.assign(q(-4, 30), { r: 4 })],
        lm: Object.assign({ k: 'tankfarm' }, q(0, -92)),
        obs: walls.concat(rock, cages, vats, [
          B('lpillar', -4, -24, 1.6, 1.6, 1, 0), B('lpillar', 8, -24, 1.6, 1.6, 1, 0), B('lpillar', -4, -38, 1.6, 1.6, 1, 0), B('lpillar', 8, -38, 1.6, 1.6, 1, 0), B('lpillar', 30, -16, 1.6, 1.6, 1, 0), B('lpillar', -34, -26, 1.6, 1.6, 1, 0), B('lpillar', -46.4, -26, 1.2, 1.2, 1, 0), B('lpillar', -46.4, 0, 1.2, 1.2, 1, 0), B('lpillar', 46.4, -28, 1.2, 1.2, 1, 0), B('lpillar', 46.4, 2, 1.2, 1.2, 1, 0), B('lpillar', -14, -38.6, 1.2, 1.2, 1, 0), B('lpillar', 26, -38.6, 1.2, 1.2, 1, 0),
          B('gbooth', 24, 6, 8, 6, 1, 0), B('cont', 42, 8, 6.4, 7.4, 1, Math.PI / 2, { col: '#3e4a3a', bio: 1, s: 2 }), B('cont', 42, -1, 6.4, 5, 1, Math.PI / 2, { col: '#4a3a32', bio: 1 }),
          B('crates', 10, 4, 2.4, 1.4, 0, 0.1), B('crates', 14, 8, 2.4, 1.4, 0, 0.4), B('crates', 34, -2, 2.2, 1.2, 0, 0), B('crates', -6, -20, 2.2, 1.2, 0, 0.3), Cc('barrels', 46, 16, 1.1, 0), B('lcab', -46.6, -36, 2.4, 0.8, 1, -Math.PI / 2)]),
        props: props.concat([pr('lfloor', 0, -10, 0, { w: 96, d: 60 }), pr('lot', 0, 27, 0, { w: 60, d: 14 }), pr('forklift', 4, -6, 0.4), pr('orail', 2, -24, 0, { w: 94 }), pr('bdoor', 26, 20.7, 0, { w: 8 }),
          pr('wpipes', -30, 20.8, 0, { w: 14 }), pr('wpipes', 36, -39.2, 0, { w: 18 })])
      };
    })(),
    // гл. 9, миссия 4: шахта (по картинке) — копёр (−4, −16), скала со штольнями v < −40, пропасти слева (A) и справа внизу (B, мостки)
    s9m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const CHA = [[-64, -4], [-46, 2], [-34, 8], [-26, 18], [-22, 32], [-24, 48]], CHB = [[6, 48], [12, 34], [22, 26], [36, 22], [52, 20], [66, 16]];
      const props = [];
      // рельсы: от штолен к площадке у копра и кольцо вокруг цехов
      const RL = (u0, v0, u1, v1) => props.push(pr('rails', (u0 + u1) / 2, (v0 + v1) / 2, -Math.atan2(v1 - v0, u1 - u0), { w: r2(Math.hypot(u1 - u0, v1 - v0)) }));
      RL(14, -38, 12, -24); RL(12, -24, 4, -8); RL(30, -40, 20, -22); RL(20, -22, 12, -24); RL(44, -40, 34, -20); RL(34, -20, 20, -22); RL(4, -8, -14, 2); RL(-14, 2, -30, 0);
      for (const [u, v, da] of [[13, -30, 1.65], [8, -16, 1.1], [26, -28, 0.95], [-20, 1.4, 3.05]]) props.push(pr('minecart', u, v, da));
      for (const [u, v] of [[-8, 4], [6, 8], [-12, -30], [18, -8], [-28, -20], [26, 18], [18, 22], [32, 30], [-14, 28], [2, 30]]) props.push(pr('lantern', u, v, 0));
      for (const [u, v, w, d, da] of [[-40, 14, 7, 1.2, 0.5], [-30, 30, 9, 1.4, 1.3], [36, 28, 8, 1.2, -0.2], [-2, 40, 6, 1, 0.3], [-36, -2, 6, 1, -0.4]]) props.push(pr('gcrack', u, v, da, { w, d }));
      for (const [u, v, r] of [[-34, 22, 1.6], [24, 38, 1.8], [-6, 2, 1.0], [40, 6, 1.2]]) props.push(pr('puddle', u, v, 0, { r, col: '#2e7a44' }));
      for (const [u, v, da] of [[14, -39.4, 0], [30, -39.4, 0], [44, -39.4, 0]]) props.push(pr('adit', u, v, da));
      return { W: 130, H: 84, look: { decid: 0, ground: ['#3a3630', '#423c34', '#34302a'], grass: '#3a3630', road: '#4a4238' }, softRoads: 2, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(-6, 50), p(-6, 34), p(-4, 20), p(-8, 8), p(-16, -2), p(-20, -14)], [p(36, 50), p(30, 38), p(25.2, 32.2), p(18.8, 19.8), p(14, 8), p(8, -4)]],
        plazas: [Object.assign(q(-18, -14), { r: 5 }), Object.assign(q(8, -6), { r: 4 }), Object.assign(q(-4, 40), { r: 4 })],
        chasms: [{ pts: CHA.map(([u, v]) => p(u, v)), w: 9, depth: 10, mist: 1, rim: 2, glow: 1 }, { pts: CHB.map(([u, v]) => p(u, v)), w: 8, depth: 10, mist: 1, rim: 2, glow: 1 }],
        spans: [{ a: p(25.2, 32.2), b: p(18.8, 19.8), ww: 1.6, st: 'rope' }],
        lm: Object.assign({ k: 'minehead' }, q(0, -100)),
        obs: [B('rockmass', 0, -54, 140, 26, 1, 0, { hh: 11 }), B('rockmass', -58, -34, 22, 20, 1, 0.3), B('rockmass', 60, -30, 20, 20, 1, -0.3), B('rockmass', -46, 44, 30, 16, 1, 0.2), B('rockmass', 52, 42, 22, 14, 1, -0.2),
          B('headframe', -4, -16, 9, 9, 1, 0),
          B('shack', -18, -27, 10, 7, 1, 0), B('shack', 8, -29, 12, 8, 1, 0), B('shack', 6, -17.5, 5, 4.4, 1, 0), B('shack', -14, -8, 5, 4, 1, 0.1),
          Cc('tank', -36, -20, 3.4, 1, { rust: 1 }), Cc('tank', -30, -10, 3.0, 1, { rust: 1 }), Cc('spoil', 26, -12, 5.2, 1), Cc('spoil', 36, -2, 4.4, 1), Cc('spoil', 40, -16, 3.6, 1),
          B('fmast', -46, -28, 3, 3, 1, 0.6), B('fmast', -44, -6, 3, 3, 1, 0.9), B('fmast', 46, -24, 3, 3, 1, -0.6), B('fmast', 48, 6, 3, 3, 1, -1.0),
          B('crates', -24, -6, 2.4, 1.4, 0, 0.2), B('crates', 0, -2, 2.2, 1.2, 0, 0.5), B('crates', 16, -14, 2.2, 1.2, 0, 0.1), B('crates', -8, 18, 2.2, 1.2, 0, 0.4), B('crates', 10, 12, 2.4, 1.4, 0, 0.2),
          Cc('barrels', -26, -14, 1.1, 0), Cc('barrels', 20, -4, 1.0, 0), Cc('barrels', -12, 26, 1.0, 0), Cc('barrels', 30, 6, 1.1, 0)],
        props
      };
    })(),
    // гл. 9, миссия 5: командный узел (по картинке) — двор u −48..48, v −40..24 за двойным забором; бункер (0, −20); пролом в заборе u −12..4
    s9m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const obs = [], L = (t, u0, v0, u1, v1, d, step, ex) => { const Ln = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(Ln / step)), da = r2(-Math.atan2(v1 - v0, u1 - u0));
        for (let k = 0; k < N; k++) { const t2 = (k + 0.5) / N; obs.push(B(t, r2(u0 + (u1 - u0) * t2), r2(v0 + (v1 - v0) * t2), r2(Ln / N + 0.05), d, 1, da, ex)); } };
      // двойной забор: внешний и внутренний (через 2.6 м), пролом u −12..4 внизу
      for (const o of [0, 2.6]) { const u0 = -48 + o, u1 = 48 - o, v0 = -40 + o, v1 = 24 - o; L('fence', u0, v0, u1, v0, 0.4, 4); L('fence', u0, v0, u0, v1, 0.4, 4); L('fence', u1, v0, u1, v1, 0.4, 4); L('fence', u0, v1, -12 - o * 0.6, v1, 0.4, 4); L('fence', 4 + o * 0.6, v1, u1, v1, 0.4, 4); }
      // трубопроводы
      L('bpipe', -45, -4, -22, -4, 1.8, 7.5, { valve: 1 }); L('bpipe', -40, -30, -40, -6, 1.8, 8); L('bpipe', 20, -8, 42, -8, 1.8, 7.5, { valve: 1 }); L('bpipe', 42, -32, 42, -10, 1.8, 7.5); L('bpipe', 42, -6, 42, 12, 1.8, 6, { valve: 1 }); L('bpipe', -26, -34, -10, -34, 1.6, 8);
      const props = [];
      for (const [u, v] of [[-30, 14], [26, 14], [-34, -24], [34, -26], [-8, -38], [14, -38]]) props.push(pr('lamp', u, v, 0));
      for (const [u, v, r] of [[-6, 10, 1.8], [12, 4, 1.4], [-22, 6, 1.2], [24, -2, 1.6], [2, 18, 1.4]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, w, d] of [[0, -6.5, 10, 3], [30, 0, 10, 8]]) props.push(pr('ymark', u, v, 0, { w, d }));
      return { W: 130, H: 84, look: { decid: 0, ground: ['#4a4a46', '#44443f', '#4e4d48'], grass: '#4a4a46', road: '#3e3e3a' }, softRoads: 2, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(-6, 48), p(-5, 30), p(-6, 22), p(-12, 12), p(-16, 2), p(-14, -6)], [p(-2, 48), p(-1, 30), p(0, 22), p(8, 12), p(14, 4), p(16, -4)]],
        plazas: [Object.assign(q(-15, -5), { r: 4 }), Object.assign(q(16, -4), { r: 4 }), Object.assign(q(-4, 36), { r: 4 })],
        lm: Object.assign({ k: 'radar' }, q(0, -100)),
        obs: obs.concat([B('cbunker', 0, -21, 30, 20, 1, 0),
          B('wtower', -46, -38, 3.6, 3.6, 1, 0.8), B('wtower', 46, -38, 3.6, 3.6, 1, -0.8), B('wtower', -46, 22, 3.6, 3.6, 1, 2.4), B('wtower', 46, 22, 3.6, 3.6, 1, -2.4),
          B('vat', -34, -18, 3.8, 3.8, 1, 0), B('vat', -28.5, -18, 3.8, 3.8, 1, 0), B('vat', -23, -18, 3.8, 3.8, 1, 0), Cc('ftank', 26, -30, 3.6, 1), Cc('ftank', 34, -30, 3.6, 1),
          B('bigen', 30, 10, 6.4, 3.4, 1, 0), B('substation', 18, 12, 6, 4, 1, 0), B('lconsole', -34, -8, 2.6, 1.0, 1, 0), B('lconsole', 34, -14, 2.6, 1.0, 1, 0), B('lconsole', -20, -10, 2.2, 0.9, 1, 0.3),
          B('apc', 6, 4, 7, 3.2, 1, -0.3),
          B('bags', -10, -2, 5, 1.2, 1, 0), B('bags', 10, -2, 4, 1.2, 1, 0), B('bags', -24, 8, 5, 1.2, 1, 0.4), B('bags', 22, 2, 4, 1.2, 1, -0.3), B('bags', -4, 14, 3.4, 1.2, 1, 0.2),
          B('crates', -30, 2, 2.6, 1.6, 0, 0.1), B('crates', -36, 6, 2.4, 1.4, 0, 0.5), B('crates', 12, -8, 2.4, 1.4, 0, 0.2), B('crates', 34, 4, 2.2, 1.4, 0, 0), B('crates', -14, -12, 2.2, 1.2, 0, 0.4),
          Cc('barrels', -40, 14, 1.1, 0), Cc('barrels', 38, -20, 1.0, 0),
          Cc('snowforest', -58, -30, 6, 1), Cc('snowforest', -60, -8, 5, 1), Cc('snowforest', -58, 14, 6, 1), Cc('snowforest', 58, -30, 6, 1), Cc('snowforest', 60, -6, 5, 1), Cc('snowforest', 58, 16, 6, 1), Cc('snowforest', -36, 40, 5, 1), Cc('snowforest', 34, 40, 5, 1), Cc('snowforest', -18, -54, 6, 1), Cc('snowforest', 20, -54, 6, 1),
          Cc('rocks', -54, 30, 2.4, 1), Cc('rocks', 54, 30, 2.2, 1), Cc('rocks', -24, 44, 2.0, 1), Cc('rocks', 22, 46, 2.2, 1), Cc('rocks', 0, -50, 2.4, 1),
          B('jbarr', -16, 30, 3, 0.8, 1, 0.3), B('jbarr', 8, 30, 3, 0.8, 1, -0.4), Cc('rocks', -14, 26, 1.6, 0), Cc('rocks', 6, 27, 1.4, 0)]),
        props: props.concat([pr('lot', 0, -8, 0, { w: 92, d: 60 })])
      };
    })(),
    // гл. 9, миссия 6: хранилище «Состава Р» (по картинке) — зал u −48..48, v −40..10; тоннель u −8..8, v 10..40 с двумя гермоворотами
    s9m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const vats = []; for (const v of [-34, -22]) for (const u of [-40, -30, -20, 20, 30, 40]) vats.push(B('vat', u, v, 7, 7, 1, 0, { pink: 1, huge: 1 })); vats.push(B('vat', -40, -4, 7, 7, 1, 0, { pink: 1, huge: 1 }), B('vat', 40, -4, 7, 7, 1, 0, { pink: 1, huge: 1 }));
      const props = [];
      for (const [u, v, w, st] of [[-30, -28, 30, 1], [30, -28, 30, -1]]) props.push(pr('catwalk', u, v, 0, { w, hh: 4.2, st }));
      for (const [u, v, w] of [[-40, -13, 9], [40, -13, 9]]) props.push(pr('catwalk', u, v, Math.PI / 2, { w, hh: 4.2 }));
      for (const [u, v] of [[-6, -2], [6, -2], [-6, -18], [6, -18], [-28, -9], [28, -9], [-14, 4], [14, 4], [-46, -16], [46, -16]]) props.push(pr('flamp', u, v));
      for (const [u, v, da] of [[-47, -30, -Math.PI / 2], [-47, 0, -Math.PI / 2], [47, -30, Math.PI / 2], [47, 0, Math.PI / 2], [-26, -39.5, 0], [26, -39.5, 0], [-7.2, 22, -Math.PI / 2], [7.2, 22, Math.PI / 2]]) props.push(pr('redlamp', u, v, da));
      for (const [u, v, r] of [[-8, -10, 1.6], [10, -14, 1.4], [-24, -2, 1.2], [22, 2, 1.6], [0, 16, 1.4], [-2, 30, 1.2], [34, -14, 1.2]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, w, d] of [[0, -27, 14, 8], [-12, -34, 6, 5], [12, -34, 6, 5]]) props.push(pr('ymark', u, v, 0, { w, d }));
      for (const [u, v] of [[-4, -1], [4, -1]]) props.push(pr('drain', u, v, Math.PI / 2));
      return { W: 130, H: 84, look: { decid: 0, ground: ['#3a3936', '#34332f', '#403e3a'], grass: '#3a3936', road: '#3e3d39' }, softRoads: 2, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(-1, 50), p(-1, 34), p(-1, 20), p(-3, 10), p(-9, 2), p(-12, -8), p(-11, -14)], [p(1, 50), p(1, 34), p(1, 20), p(3, 10), p(9, 2), p(12, -8), p(11, -14)]],
        plazas: [Object.assign(q(-11, -13), { r: 4 }), Object.assign(q(11, -13), { r: 4 }), Object.assign(q(0, 40), { r: 4 })],
        lm: Object.assign({ k: 'reactor' }, q(0, -100)),
        obs: vats.concat([
          B('rockmass', 0, -54, 130, 28, 1, 0, { hh: 12 }), B('rockmass', -62, -16, 60, 28, 1, -Math.PI / 2, { hh: 12 }), B('rockmass', 62, -16, 60, 28, 1, Math.PI / 2, { hh: 12 }),
          B('rockmass', -31, 26, 46, 32, 1, Math.PI, { hh: 9 }), B('rockmass', 31, 26, 46, 32, 1, Math.PI, { hh: 9 }),
          B('lpillar', -35, -13, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }), B('lpillar', -25, -13, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }), B('lpillar', 25, -13, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }), B('lpillar', 35, -13, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }),
          B('lpillar', 0, -8, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }), B('lpillar', -10, -38, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }), B('lpillar', 10, -38, 3.4, 3.4, 1, 0, { hh: 11, charge: 1 }),
          B('lconsole', -2.4, -27, 2.6, 1.0, 1, 0), B('lconsole', 2.4, -27, 2.6, 1.0, 1, 0), B('lcab', 0, -30.4, 4, 0.8, 1, 0),
          B('rpump', -12, -34, 3.4, 2, 1, 0), B('rpump', 12, -34, 3.4, 2, 1, Math.PI), B('rpump', -30, -2, 3.4, 2, 1, 0.3), B('rpump', 30, 2, 3.4, 2, 1, -0.3),
          B('crates', -20, -6, 2.6, 1.6, 0, 0.1), B('crates', -44, 6, 2.4, 1.4, 0, 0.5), B('crates', 20, -6, 2.4, 1.4, 0, 0.2), B('crates', 44, 6, 2.2, 1.4, 0, 0), B('crates', -16, 6, 2.2, 1.2, 0, 0.4), B('crates', 18, 7, 2.2, 1.2, 0, -0.3),
          Cc('barrels', -36, 6, 1.2, 0), Cc('barrels', 36, 6, 1.1, 0), Cc('barrels', -6, -34, 1.0, 0), Cc('barrels', 6, -34, 1.0, 0), Cc('barrels', -44, -22, 1.0, 0), Cc('barrels', 44, -24, 1.0, 0)]),
        props: props.concat([pr('lfloor', 0, -15, 0, { w: 96, d: 52 }), pr('lfloor', 0, 25, 0, { w: 16, d: 32 }), pr('tgate', 0, 30, 0, { w: 15 }), pr('tgate', 0, 12, 0, { w: 15 }),
          pr('wpipes', -7.6, 24, -Math.PI / 2, { w: 18 }), pr('wpipes', 7.6, 24, Math.PI / 2, { w: 18 })])
      };
    })(),
    // гл. 10, миссия 1: доки (по картинке) — река вдоль задника (v < −22), набережная v −20.5, ограда v 26 с воротами u −8..2
    s10m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const quay = []; for (let u = -88; u < 88; u += 8) quay.push(B('quay', u + 4, -20.5, 8.05, 1.6, 1, 0, { y0: -0.05 }));
      const fence = []; for (let u = -74; u + 6 <= -8; u += 6) fence.push(B('ironfence', u + 3, 26, 6.05, 0.6, 1, 0)); for (let u = 2; u < 70; u += 6) fence.push(B('ironfence', u + 3, 26, 6.05, 0.6, 1, 0));
      const props = [];
      for (const v of [-13, -7]) for (let u = -70; u < 70; u += 12) if (inMap(u + 6, v, -6)) props.push(pr('rails', u + 6, v, 0, { w: 12.2 }));
      for (let u = -60; u <= 60; u += 10) if (inMap(u, -19, -2)) props.push(pr('bollard', u, -19.2, 0));
      for (const [u, v] of [[-30, -16], [6, -16], [30, -16], [-14, 18], [10, 18], [26, 4], [-6, 4], [44, 18]]) props.push(pr('lamp', u, v, 0));
      for (const [u, v, r] of [[-8, 10, 1.8], [8, -2, 1.6], [20, 14, 1.4], [-16, 0, 1.2], [32, -4, 1.4], [0, 20, 1.6], [-30, 18, 1.2], [44, 6, 1.4]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, da] of [[44, 14, 0.2], [46, 18, 1.4], [42, 19, 0]]) props.push(pr('spool', u, v, da));
      return { W: 130, H: 84, look: { ground: ['#4a4a46', '#42423e', '#52524c'], grass: '#3a4a2a', road: '#3e3e3a' }, softRoads: 2.4, cover: ['crates', 'barrels'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-110, -42), p(-40, -41), p(0, -42), p(40, -41), p(110, -42)], w: 42 },
        gate: Object.assign(q(-3, 26), { w: 10, a: A1, st: 'steel' }),
        routes: [[p(-4, 48), p(-3, 32), p(-3, 26), p(-2, 14), p(0, 2), p(4, -6)], [p(-2, 48), p(-3, 32), p(-3, 26), p(8, 16), p(18, 6), p(24, -4)]],
        plazas: [Object.assign(q(4, -5), { r: 5 }), Object.assign(q(24, -4), { r: 3 }), Object.assign(q(-3, 36), { r: 4 })],
        lm: Object.assign({ k: 'crane' }, q(70, -60)),
        obs: quay.concat(fence, [
          B('barge', -34, -29, 30, 8.5, 1, 0, { float: 0.9, load: 'cont' }), B('barge', 12, -30, 30, 8.5, 1, -0.03, { float: 0.9, load: 'cont' }), B('pboat', 44, -36, 10, 3.2, 1, -0.1, { float: 0.5 }),
          B('pcrane', -10, -12, 9, 7, 1, 0, { yel: 1 }), B('pakhaus', -46, 6, 30, 18, 1, Math.PI / 2), B('galley', 38, -8, 12, 8, 1, 0, { smoke: 1 }), B('booth', 6, 28.5, 3.4, 3, 1, 0),
          B('fmast', -30, -18, 3, 3, 1, 0.4), B('fmast', 54, -16, 3, 3, 1, -0.4),
          B('cont', -24, -2, 12.2, 4.9, 1, 0, { s: 2 }), B('cont', -26, 10, 6.1, 4.9, 1, 0.05, { s: 2 }), B('cont', 12, -2.5, 12.2, 4.9, 1, 0), B('cont', 32, 12, 12.2, 4.9, 1, 0, { s: 2 }), B('cont', 38, 6, 12.2, 2.44, 1, 0.02, { s: 2 }),
          B('cont', 52, 2, 12.2, 4.9, 1, Math.PI / 2, { s: 2 }), B('cont', -18, 20, 6.1, 2.44, 1, 0),
          B('crates', -12, -2, 2.6, 1.6, 0, 0.1), B('crates', -8, 14, 2.6, 1.6, 0, 0.4), B('crates', 4, 10, 2.4, 1.4, 0, 0.1), B('crates', 14, 18, 2.4, 1.4, 0, -0.2), B('crates', 24, 18, 2.4, 1.4, 0, 0.1), B('crates', -30, 22, 2.2, 1.2, 0, 0),
          Cc('barrels', 10, 6, 1.2, 0), Cc('barrels', -34, 20, 1.1, 0), Cc('barrels', 48, -12, 1.1, 0), Cc('barrels', 28, -14, 1.0, 0)]),
        props: props.concat([pr('lot', 0, -8, 0, { w: 150, d: 24 }), pr('lot', 0, 12, 0, { w: 130, d: 26 }), pr('forklift', 4, -10, 0.3), pr('forklift', -4, 8, -0.6), pr('tarp', -12, -8, 0), pr('drums', 26, -10)])
      };
    })(),
    // гл. 10, миссия 2: контейнерный терминал (по картинке) — причал v −20.5, ряды штабелей v −13/−3/7/17, проходы u ≈ −3 и u ≈ 32, въезд u −4..6 на v 28
    s10m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const quay = []; for (let u = -88; u < 88; u += 8) quay.push(B('quay', u + 4, -20.5, 8.05, 1.6, 1, 0, { y0: -0.05 }));
      const fence = []; for (let u = -70; u + 6 <= -4; u += 6) fence.push(B('fence', u + 3, 28, 6.05, 0.4, 1, 0)); for (let u = 6; u < 70; u += 6) fence.push(B('fence', u + 3, 28, 6.05, 0.4, 1, 0));
      // штабели: [u, v, ярусов, зелёная полоса, поворот]
      const C = []; for (const [u, v, s, g, da] of [[-44, -13, 3, 0, 0], [-28, -13, 2, 0, 0], [-12, -13, 3, 1, 0], [8, -13, 2, 0, 0], [22, -13, 3, 0, 0], [40, -13, 2, 1, 0],
        [-40, -3, 2, 0, 0], [-24, -3, 3, 0, 0], [10, -3, 2, 1, 0], [24, -3, 3, 0, 0], [42, -3, 2, 1, 0],
        [-46, 7, 3, 0, 0], [-30, 7, 2, 0, 0], [-14, 7, 3, 0, 0], [10, 7, 2, 0, 0], [22, 7, 2, 1, 0], [44, 7, 3, 0, 0],
        [-38, 17, 2, 1, 0], [-20, 17, 3, 0, 0], [14, 17, 2, 0, 0], [40, 17, 2, 0, 0]]) if (inMap(u, v, -4)) C.push(B('cont', u, v, 12.2, 4.9, 1, da, Object.assign({ s }, g ? { green: 1 } : {})));
      const props = [];
      for (let u = -60; u <= 60; u += 10) if (inMap(u, -19, -2)) props.push(pr('bollard', u, -19.2, 0));
      for (const [u, v, r] of [[-3, 0, 1.2], [32, 4, 1.0], [-20, 12, 1.0], [18, -8, 1.0]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, w, d] of [[-3, 2, 5, 30], [32, 2, 4, 30], [0, 22, 12, 6]]) props.push(pr('ymark', u, v, 0, { w, d }));
      return { W: 130, H: 84, look: { ground: ['#5a5a56', '#525250', '#62625c'], grass: '#4a6a3a', road: '#4a4a46' }, softRoads: 2.4, cover: ['crates', 'barrels'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-110, -42), p(-40, -41), p(0, -42), p(40, -41), p(110, -42)], w: 42 },
        routes: [[p(0, 48), p(1, 30), p(-2, 20), p(-3, 6), p(-3, -6), p(-4, -17)], [p(2, 48), p(1, 30), p(14, 24), p(30, 22), p(32, 10), p(32, 0), p(32, -8)]],
        plazas: [Object.assign(q(-4, -17), { r: 3 }), Object.assign(q(32, -8), { r: 3 }), Object.assign(q(1, 36), { r: 4 })],
        lm: Object.assign({ k: 'crane' }, q(70, -60)),
        obs: quay.concat(fence, C, [
          B('ctruck', -52, -8, 15, 2.6, 1, Math.PI / 2 + 0.05, { col: '#8a2e24' }), B('ctruck', 54, 13, 15, 2.6, 1, -Math.PI / 2, { col: '#2e4a7a' }), B('ctruck', -54, 22, 15, 2.6, 1, Math.PI / 2, { col: '#3a7a44' }),
          B('dbooth', 50, 23, 5, 4, 1, 0), B('booth', -7, 30.5, 3, 2.6, 1, 0), B('fmast', -56, -16, 2.6, 2.6, 1, 0.4), B('fmast', 56, -18, 2.6, 2.6, 1, -0.4), B('fmast', 4, 12, 2.4, 2.4, 1, 0),
          B('jbarr', -8, 12, 3, 0.8, 1, 0), B('jbarr', 4, -8, 3, 0.8, 1, 0.1), B('jbarr', 26, 12, 3, 0.8, 1, 0), B('jbarr', -32, 12, 3, 0.8, 1, 0), B('jbarr', 36, -8, 3, 0.8, 1, 0), B('jbarr', -20, -8, 3, 0.8, 1, 0)]),
        props: props.concat([pr('lot', 0, 2, 0, { w: 150, d: 46 }), pr('rtg', -28, -13, 0, { w: 16, d: 7.5 }), pr('rtg', -30, 7, 0, { w: 16, d: 7.5 }), pr('rstacker', 18, 2, -0.5),
          pr('barrier', 1, 28, 0, { up: 1 })])
      };
    })(),
    // гл. 10, миссия 3: маяк-крепость на мысу (по картинке) — море подковой (слева u<−50, сверху v<−26, справа u>50), стены: фронт v 6, бока u ±38, тыл v −20; вход — лестница u −3..3
    s10m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const W = [];   // стены: местная +z наружу; углы перекрываются на толщину (без щелей)
      W.push(B('mwall', -20.5, 6, 32, 2.4, 1, 0), B('mwall', 20.5, 6, 32, 2.4, 1, 0));                 // фронт, проход u −4.5..4.5 (лестница)
      W.push(B('mwall', -24, -20, 30, 2.4, 1, Math.PI), B('mwall', 24, -20, 30, 2.4, 1, Math.PI), B('mwall', 0, -20, 18.2, 2.4, 1, Math.PI));   // тыл
      W.push(B('mwall', -38, -10.5, 21.4, 2.4, 1, Math.PI / 2), B('mwall', 38, -10.5, 21.4, 2.4, 1, -Math.PI / 2));   // бока до барбетов
      const guns = [Cc('cgun', -36, 4, 7, 1, { a: r2(A1 + 0.75) }), Cc('cgun', 36, 4, 7, 1, { a: r2(A1 - 0.75) })];
      const shore = []; for (const [u, v, r] of [[-48, 30, 6], [-52, 18, 5], [-44, 40, 5], [-30, 44, 4.5], [-50, 6, 4], [-46, -8, 4], [-44, -22, 5], [-30, -28, 4], [-12, -30, 4.5], [8, -30, 4], [26, -29, 4.5], [42, -24, 5], [48, -10, 4], [50, 6, 4], [52, 18, 5], [48, 30, 6], [44, 42, 5], [30, 44, 4.5],
        [-24, 36, 3.5], [24, 36, 3.5], [-20, 24, 3], [20, 26, 3], [-34, 26, 3.5], [34, 24, 3.5], [-16, 44, 3], [16, 46, 3.2], [-40, 16, 3.5], [40, 14, 3.5], [-12, 36, 2.4], [14, 38, 2.6]]) shore.push(Cc('cliff', u, v, r, 1));
      const props = [];
      for (const [u, v] of [[-60, 30], [-64, 10], [-58, -18], [-40, -36], [-14, -38], [12, -40], [38, -36], [58, -16], [64, 8], [60, 30], [-66, 40], [66, 42], [-56, -2], [56, -4], [-26, -36], [28, -40]]) props.push(pr('wrock', u, v, 0));
      // тропа: перила с обеих сторон, фонари на столбах, мокрая брусчатка с лужами
      const path = [[0, 46], [-5, 38], [3, 28], [-1, 18], [0, 9]];
      for (let i = 0; i + 1 < path.length; i++) { const [u1, v1] = path[i], [u2, v2] = path[i + 1], du = u2 - u1, dv = v2 - v1, L = Math.hypot(du, dv), da = -Math.atan2(dv, du), nu = -dv / L, nv = du / L;
        for (const s of [-1, 1]) props.push(pr('wrail', (u1 + u2) / 2 + nu * 3.6 * s, (v1 + v2) / 2 + nv * 3.6 * s, da, { w: L - 0.6 }));
        props.push(pr('pavers', (u1 + u2) / 2, (v1 + v2) / 2, da, { w: L + 1, d: 5.6, puddles: 1 }));
        props.push(pr('lantern', u1 + nu * 3.6 * (i % 2 ? 1 : -1), v1 + nv * 3.6 * (i % 2 ? 1 : -1), 0)); }
      props.push(pr('pavers', 0, 6, 0, { w: 9, d: 6, puddles: 1 })); for (const [u, v] of [[-14, 30], [12, 32], [-10, 16], [10, 18], [-22, 40], [20, 42], [-30, 14], [30, 14], [-40, 32], [40, 30], [-6, 42], [8, 24]]) props.push(pr('shrub', u, v, 0));
      for (const [u, v] of [[-6, 8], [6, 8], [-14, -4], [12, -4], [-26, -14], [28, -14], [4, -15]]) props.push(pr('lantern', u, v, 0));
      for (const [u, v, r] of [[0, 0, 1.4], [-10, -6, 1.2], [16, 0, 1.2], [-22, 0, 1.0], [26, -8, 1.1], [2, 34, 1.2], [-2, 22, 1.0]]) props.push(pr('puddle', u, v, 0, { r }));
      return { W: 130, H: 84, look: { ground: ['#4a4c46', '#42443e', '#545650'], grass: '#3e4c2c', road: '#4e4e48', granite: 1 }, softRoads: 2.0, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-110, 60), p(-98, 12), p(-88, -40), p(-40, -72), p(0, -74), p(40, -72), p(88, -40), p(98, 12), p(110, 60)], w: 94, rapid: 1 },
        routes: [[p(0, 50), p(-5, 38), p(3, 28), p(-1, 18), p(0, 9), p(0, 0), p(4, -6)], [p(0, 50), p(-5, 38), p(3, 28), p(-1, 18), p(0, 9), p(-8, 0), p(-24, -2), p(-30, -6)]],
        plazas: [Object.assign(q(4, -6), { r: 3 }), Object.assign(q(-30, -6), { r: 3 }), Object.assign(q(0, 44), { r: 3.5 })],
        lm: Object.assign({ k: 'tower' }, q(70, -60)),
        obs: W.concat(guns, shore, [
          B('lhouse', 4, -12, 9, 9, 1, 0, { base: 1, beam: 1 }), B('shouse', -18, -12, 16, 7, 1, 0), B('magaz', 22, -12, 12, 8, 1, 0),
          B('sltower', -38, -24, 3, 3, 1, 0.6), B('sltower', 38, -24, 3, 3, 1, -0.6),
          B('bags', -10, 2, 4, 1.2, 0, 0), B('bags', 14, 2, 4, 1.2, 0, 0.2), B('bags', -30, -2, 3.5, 1.2, 0, Math.PI / 2), B('bags', 30, -2, 3.5, 1.2, 0, Math.PI / 2),
          B('crates', -6, -4, 2.4, 1.4, 0, 0.1), B('crates', 14, -6, 2.4, 1.4, 0, -0.2), B('crates', -28, -8, 2.2, 1.2, 0, 0.3), B('crates', 30, -8, 2.2, 1.2, 0, 0),
          Cc('barrels', -12, -2, 1.1, 0), Cc('barrels', 20, -4, 1.1, 0)]),
        props: props.concat([pr('lot', 0, -7, 0, { w: 74, d: 25, wet: 1 }), pr('shells', 16, -6, 0.2), pr('shells', 28, -6, -0.3), pr('tarp', -26, -4, 0)])
      };
    })(),
    // гл. 10, миссия 4: нефтеналивной терминал (по картинке) — вода v < −24, пирс v −27, забор v 30 с въездом u −2..8
    s10m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const quay = []; for (let u = -88; u < 88; u += 8) quay.push(B('quay', u + 4, -22.5, 8.05, 1.6, 1, 0, { y0: -0.05 }));
      const fence = []; for (let u = -70; u + 6 <= -2; u += 6) fence.push(B('fence', u + 3, 30, 6.05, 0.4, 1, 0)); for (let u = 8; u < 70; u += 6) fence.push(B('fence', u + 3, 30, 6.05, 0.4, 1, 0));
      const props = [];
      for (let u = -76; u < -4; u += 12) if (inMap(u + 6, 16, -6)) props.push(pr('rails', u + 6, 16, 0, { w: 12.2 }));
      for (let u = -76; u < -4; u += 12) if (inMap(u + 6, 21, -6)) props.push(pr('rails', u + 6, 21, 0, { w: 12.2 }));
      for (const [u, v] of [[-50, -20], [-24, -20], [0, -20], [24, -20], [48, -20], [-30, 8], [-4, 8], [22, 8], [44, 20], [-20, 26], [14, 26], [-52, 2], [52, 0], [16, -30], [36, -30], [56, -30]]) props.push(pr('lamp', u, v, 0));
      for (const [u, v, w] of [[-30, 4, 3.2], [8, 12, 2.4], [30, 20, 3], [-6, -14, 2.2], [46, 10, 2.6], [-46, 24, 2.0], [18, -16, 1.8]]) props.push(pr('oil', u, v, 0, { w }));
      for (const [u, v, r] of [[0, 22, 1.4], [6, 4, 1.2], [-14, 18, 1.0], [24, -6, 1.2], [38, 24, 1.1]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const u of [30, 38, 46]) props.push(pr('larm', u, -26.5, 0));
      return { W: 130, H: 84, look: { ground: ['#4a4a46', '#42423e', '#52524c'], grass: '#3a4a2a', road: '#3e3e3a' }, softRoads: 2.4, cover: ['crates', 'barrels'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-120, -60), p(-40, -59), p(0, -60), p(40, -59), p(120, -60)], w: 72 },
        routes: [[p(2, 50), p(3, 32), p(4, 22), p(4, 10), p(14, -6), p(22, -16)], [p(2, 50), p(3, 32), p(-6, 24), p(-14, 8), p(-26, -2), p(-30, -8)]],
        plazas: [Object.assign(q(22, -16), { r: 3.5 }), Object.assign(q(-30, -8), { r: 3 }), Object.assign(q(3, 38), { r: 4 })],
        lm: Object.assign({ k: 'tankfarm' }, q(70, -60)),
        obs: quay.concat(fence, [
          B('ftank', -46, -10, 17, 17, 1, 0, { th: 11 }), B('ftank', -16, -12, 17, 17, 1, 0, { th: 12 }), B('ftank', 40, -10, 16, 16, 1, 0, { th: 10.5 }),
          B('pipes', -30, 4, 14, 3, 1, 0),
          B('tcars', -40, 21, 40, 3.2, 1, 0), B('pumpshed', 34, 14, 16, 9, 1, 0), B('bpipe', 14, 18, 10, 2.2, 1, 0, { valve: 1 }),
          B('otanker', 26, -40, 62, 11, 1, 0, { float: 0.6 }), B('booth', -6, 33, 3.4, 3, 1, 0),
          B('fmast', -58, 24, 2.6, 2.6, 1, 0.4), B('fmast', 58, 24, 2.6, 2.6, 1, -0.4), B('fmast', -60, -18, 2.6, 2.6, 1, 0.4),
          Cc('barrels', -2, -4, 1.1, 0), Cc('barrels', 52, 14, 1.0, 0), B('crates', -22, 12, 2.4, 1.4, 0, 0.2), B('crates', 50, -18, 2.4, 1.4, 0, -0.1)]),
        props: props.concat([pr('lot', 0, 4, 0, { w: 150, d: 50 }), pr('pier', 36, -27.5, 0, { w: 40, d: 5 }), pr('flare', 46, 2), pr('barrier', 3, 30, 0, { up: 1 }), pr('prack', -6, -19, 0, { w: 100 }), pr('prack', 27, -4, Math.PI / 2, { w: 28 }), pr('prack', -46, 7, Math.PI / 2, { w: 14, lo: 1 }), pr('prack', 10, 6, 0, { w: 30, lo: 1 }), pr('drums', 30, 26)])
      };
    })(),
    // гл. 10, миссия 5: штаб флотилии (по картинке) — вода v < −32, причал v −31, штаб u −28..28 v −33..−7, ограда v 30 с воротами u −5..5
    s10m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const quay = []; for (let u = -96; u < 96; u += 8) quay.push(B('quay', u + 4, -31.5, 8.05, 1.6, 1, 0, { y0: -0.05 }));
      const fence = []; for (let u = -76; u + 6 <= -5; u += 6) fence.push(B('ironfence', u + 3, 30, 6.05, 0.6, 1, 0)); for (let u = 5; u < 76; u += 6) fence.push(B('ironfence', u + 3, 30, 6.05, 0.6, 1, 0));
      const props = [];
      for (const [u, v] of [[-14, 4], [14, 4], [-14, 17], [14, 17]]) props.push(pr('flowerbed', u, v, 0, { w: 8, d: 4 }));
      for (const [u, v] of [[-22, -2], [-22, 18], [22, -2], [22, 18], [-12, 25], [14, 25]]) props.push(pr('ctree', u, v, 0));
      for (const u of [-24, -20, -12, 12, 20, 24]) props.push(pr('cypress', u, -5.5, 0));
      for (const [u, v, da] of [[-18, 4, Math.PI / 2], [18, 4, -Math.PI / 2], [-18, 16, Math.PI / 2], [18, 16, -Math.PI / 2], [-10, -4, 0], [10, -4, 0]]) props.push(pr('bench', u, v, da));
      for (const [u, v] of [[-8, 0], [8, 0], [-8, 22], [8, 22], [-26, 26], [26, 26], [-34, -6], [34, -6]]) props.push(pr('lamp', u, v, 0));
      for (const [u, v, r] of [[-4, 14, 1.4], [6, -2, 1.2], [-28, 10, 1.2], [30, 4, 1.0], [2, 26, 1.2]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, w, d] of [[-38, 8, 14, 22], [38, 8, 14, 22]]) props.push(pr('ymark', u, v, 0, { w, d }));
      return { W: 130, H: 84, look: { ground: ['#6e6c66', '#62605a', '#7a7872'], grass: '#4e6a34', road: '#5a5852' }, softRoads: 2.4, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-130, -76), p(-40, -75), p(0, -76), p(40, -75), p(130, -76)], w: 84 },
        gate: Object.assign(q(0, 30), { w: 10, a: A1, st: 'steel' }),
        routes: [[p(0, 50), p(0, 36), p(0, 30), p(-5, 20), p(-5, 4), p(0, -3)], [p(0, 50), p(0, 36), p(0, 30), p(6, 22), p(6, 10), p(26, 10), p(30, -2)]],
        plazas: [Object.assign(q(0, -3), { r: 3.5 }), Object.assign(q(30, -2), { r: 3 }), Object.assign(q(0, 40), { r: 4 })],
        lm: Object.assign({ k: 'tower' }, q(70, -60)),
        obs: quay.concat(fence, [
          B('admhq', 0, -20, 56, 26, 1, 0), Cc('aplinth', 0, 10, 3.2, 1),
          B('warship', 40, -40, 40, 7.5, 1, 0, { float: 0.35 }), B('pcrane', -42, -27, 9, 7, 1, 0),
          B('sentry', -8, 32.5, 1.6, 1.6, 1, 0), B('sentry', 8, 32.5, 1.6, 1.6, 1, 0),
          B('truck', -38, 0, 7, 2.6, 1, 0.02), B('truck', -38, 5, 7, 2.6, 1, 0), B('truck', -38, 10, 7, 2.6, 1, -0.02), B('jeep', -38, 17, 4.4, 2, 1, 0.1),
          B('truck', 38, -2, 7, 2.6, 1, Math.PI), B('truck', 38, 3, 7, 2.6, 1, Math.PI), B('jeep', 38, 10, 4.4, 2, 1, Math.PI), B('jeep', 38, 15, 4.4, 2, 1, Math.PI + 0.1),
          B('mgnest', -28, 24, 3.6, 3.6, 1, 0.2), B('mgnest', 30, 22, 3.6, 3.6, 1, -0.3), B('bags', -20, 26, 5, 1.2, 0, 0), B('bags', 20, 26, 5, 1.2, 0, 0),
          B('crates', -46, 22, 2.4, 1.4, 0, 0.1), B('crates', 46, 20, 2.4, 1.4, 0, -0.2), B('crates', -34, -26, 2.4, 1.4, 0, 0), B('tarpstack', 34, -26, 5, 3.5, 1, 0.1)]),
        props: props.concat([pr('lot', 0, 8, 0, { w: 110, d: 40 }), pr('pavers', -15, 2.5, 0, { w: 30.5, d: 15, puddles: 1 }), pr('pavers', 15, 2.5, 0, { w: 30.5, d: 15 }), pr('pavers', -15, 17.5, 0, { w: 30.5, d: 15 }), pr('pavers', 15, 17.5, 0, { w: 30.5, d: 15, puddles: 1 }), pr('pavers', 0, 27, 0, { w: 12, d: 5 }), pr('flag', 30, -34, 0)])
      };
    })(),
    // гл. 10, миссия 6: адмиральский причал (по картинке) — вода v < −16, набережная v −15.5, крейсер v −29, трап u 0, дорога v 30
    s10m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const quay = []; for (let u = -96; u < 96; u += 8) quay.push(B('quay', u + 4, -15.5, 8.05, 1.6, 1, 0, { y0: -0.05 }));
      const props = [];
      for (const u of [-40, -24, -10, 14, 30, 44]) props.push(pr('bollard', u, -14, 0, { rope: 1 }));
      for (const [u, v] of [[-8, -7], [-8, 1], [12, -9], [12, -1]]) props.push(pr('bflag', u, v, 0));
      for (let u = -30; u <= 50; u += 10) if (inMap(u, 19, 2)) props.push(pr('clamp', u, 19, 0));
      for (let u = -25; u <= 45; u += 10) if (inMap(u, 22, 2)) props.push(pr('ctree', u, 22.5, 0));
      for (const [u, v, r] of [[-14, 12, 1.3], [20, 14, 1.2], [36, -6, 1.1], [-26, -10, 1.0], [8, 26, 1.6], [30, 28, 1.4]]) props.push(pr('puddle', u, v, 0, { r }));
      return { W: 130, H: 84, look: { ground: ['#7a7064', '#6e665a', '#857a6c'], grass: '#4e6a34', road: '#3e3c3a' }, softRoads: 2.0, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        river: { pts: [p(-130, -64), p(-40, -63), p(0, -64), p(40, -63), p(130, -64)], w: 96 },
        routes: [[p(0, 50), p(1, 32), p(4, 18), p(6, 6), p(7, -2), p(8, -9)], [p(-10, 46), p(-10, 30), p(-8, 18), p(-24, 4), p(-30, -8)]],
        plazas: [Object.assign(q(8, -9), { r: 3 }), Object.assign(q(-30, -8), { r: 3 }), Object.assign(q(-4, 38), { r: 4 })],
        lm: Object.assign({ k: 'crane' }, q(70, -60)),
        obs: quay.concat([
          B('cruiser', 6, -29, 76, 12, 1, Math.PI, { float: 0.4 }), B('mterm', -44, 10, 26, 15, 1, 0), B('pcrane', 50, -9, 9, 7, 1, 0),
          B('apc', -18, 3, 2.6, 6.6, 1, Math.PI / 2 + 0.3, { black: 1 }), B('apc', 34, -3, 2.6, 6.6, 1, Math.PI / 2 - 0.1, { black: 1 }), B('apc', 42, 5, 2.6, 6.6, 1, Math.PI / 2 + 0.2, { black: 1 }),
          B('bags', -22, -8, 5, 1.2, 0, 0.2), B('bags', -26, -5, 4, 1.2, 0, Math.PI / 2), B('bags', 26, -10, 6, 1.2, 0, 0), B('bags', 30, 10, 6, 1.2, 0, 0),
          B('jbarr', -12, 9, 3, 0.8, 1, 0), B('jbarr', -6, 10, 3, 0.8, 1, 0.1), B('jbarr', 22, 4, 3, 0.8, 1, -0.3), B('jbarr', 25, 7, 3, 0.8, 1, -0.3),
          B('crates', 44, -4, 2.4, 1.4, 0, 0.1), B('crates', 48, 2, 2.4, 1.4, 0, -0.1), B('crates', -16, -10, 2.4, 1.4, 0, 0.2), Cc('barrels', 54, 6, 1.0, 0)]),
        props: props.concat([pr('lot', 0, 2, 0, { w: 150, d: 34 }), pr('lot', 0, 30, 0, { w: 160, d: 11 }), pr('rcarpet', 2, -1, Math.PI / 2, { w: 15, d: 3.4 }), pr('gangway', 2, -14.6, Math.PI / 2, { w: 7.4, h: 3.0 }),
          pr('pavers', -14, 2, 0, { w: 26, d: 14 }), pr('pavers', 20, 2, 0, { w: 32, d: 14 }), pr('pavers', -14, -9, 0, { w: 26, d: 8 }), pr('pavers', 20, -9, 0, { w: 32, d: 8 }),
          pr('shells', 46, -2, 0.2), pr('bench', -30, 18, 0), pr('bench', 16, 20, 0), pr('bench', 36, 20, 0), pr('flowerbed', -20, 27, 0, { w: 8, d: 3 }), pr('flowerbed', 20, 27, 0, { w: 8, d: 3 }), pr('flowerbed', 38, 27, 0, { w: 8, d: 3 }), pr('pavers', -18, 21, 0, { w: 28, d: 6 }), pr('pavers', 26, 21, 0, { w: 40, d: 6 })])
      };
    })(),
    // гл. 11, миссия 1: улицы столицы (по картинке) — проспект u −13..13 вдоль v, тротуары до ±24, дома u ±32, боковая улица справа v −14..−4, баррикада v −2
    s11m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const V = Math.PI / 2, blocks = [], props = [];
      let k = 0; for (let v = -54; v <= 54; v += 18) { if (inMap(-32, v, -10)) blocks.push(B('cblock', -32, v, 17.6, 14, 1, V, { st: k % 3 === 2 ? 1 : 0, sh: k })); k++;
        if ((v < -24 || v > 6) && inMap(32, v, -10)) blocks.push(B('cblock', 32, v, 17.6, 14, 1, -V, { st: k % 2, sh: k })); k++; }
      for (let v = -56; v <= 56; v += 12) if (inMap(0, v, -8)) { props.push(pr('trails', -2.2, v, V, { w: 12.05 }), pr('trails', 2.2, v, V, { w: 12.05 }), pr('lanes', -9, v, V, { w: 12 }), pr('lanes', 9, v, V, { w: 12 })); }
      for (let v = -48; v <= 48; v += 16) if (inMap(0, v, -4)) props.push(pr('twire', 0, v, 0, { w: 30 }));
      for (let v = -40; v <= 44; v += 10) { if (inMap(-19, v, 2) && Math.abs(v + 2) > 3) props.push(pr('ctree', -19, v, 0)); if (inMap(19, v, 2) && (v < -18 || v > 0)) props.push(pr('ctree', 19, v, 0)); }
      for (const v of [-34, -22, 8, 20, 32]) { if (inMap(-15, v, 2)) props.push(pr('clamp', -15, v, V)); if (inMap(15, v, 2) && (v < -16 || v > 0)) props.push(pr('clamp', 15, v, V)); }
      for (const [u, v] of [[-14, -6], [14, -2], [24, -16], [24, -2]]) props.push(pr('tlight', u, v, 0));
      for (const [u, v, w] of [[-8, -1, 0], [12, 8, 0.6], [-12, 5, 1.2], [0, -8, 0.3], [-1, 6, 0.9], [9, -6, 2.0]]) props.push(pr('shog', u, v, w));
      for (const [u, v, r] of [[-2, 20, 2.6], [6, 30, 2.0], [-6, -20, 2.2]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v, r] of [[-10, 26, 1.4], [8, 16, 1.2], [4, -14, 1.3], [-12, -26, 1.0], [10, 36, 1.2]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v] of [[-6, 12], [10, 22], [-16, 18], [16, 30], [4, -24], [-8, 34]]) props.push(pr('rubble', u, v, 0));
      return { W: 130, H: 84, look: { flatPl: 1, ground: ['#55534f', '#4c4a46', '#5c5a55'], grass: '#4e6a34', road: '#3a3a38' }, softRoads: 0.8, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(0, 52), p(0, 30), p(-2, 14), p(0, 4), p(0, -3), p(-2, -14), p(-4, -30)], [p(0, 52), p(8, 32), p(18, 12), p(21, -2), p(22, -10), p(32, -9)]],
        plazas: [Object.assign(q(-4, -30), { r: 3.5 }), Object.assign(q(32, -9), { r: 3 }), Object.assign(q(0, 42), { r: 4 })],
        lm: Object.assign({ k: 'skyscraper' }, q(80, -70)),
        obs: blocks.concat([
          B('ybus', -7.5, -2.4, 11.5, 2.6, 1, 0.12, { side: 1 }), B('ybus', 7.2, -1.6, 11.5, 2.6, 1, -0.1, { side: 1 }), B('ybus', -16, -3.2, 10.5, 2.6, 1, 0.25),
          B('bags', 15.5, -2.5, 5, 1.2, 0, -0.1), B('bags', -22, -2, 3.4, 1.2, 0, 0), B('jbarr', -4, 2.6, 3, 0.8, 1, 0.1), B('jbarr', 4, 3.2, 3, 0.8, 1, -0.15), B('jbarr', 12, 2.4, 3, 0.8, 1, 0),
          B('carwreck', -6, 9, 4.4, 1.9, 1, V + 0.4), B('carwreck', 10, 12, 4.4, 1.9, 1, V - 0.3), B('carwreck', -8, 36, 4.4, 1.9, 1, V + 0.2), B('carwreck', 8, -20, 4.4, 1.9, 1, V + 0.6), B('carwreck', -9, -34, 4.4, 1.9, 1, V - 0.2),
          B('busstop', -17, 26, 6, 2.4, 1, -V), B('kiosk', 17, 22, 3.2, 2.6, 1, V), B('billboard2', 26, 2, 4.4, 0.5, 1, -V + 0.3), B('cblock', 40, -16, 12, 14, 1, -V, { st: 1, sh: 7 }), B('billboard2', -20, -16, 4.4, 0.5, 1, V)]),
        props: props.concat([pr('lot', 0, 0, V, { w: 140, d: 26 }), pr('pavers', -19, -24, V, { w: 40, d: 9 }), pr('pavers', -19, 22, V, { w: 46, d: 9 }), pr('pavers', 19, -34, V, { w: 28, d: 9 }), pr('pavers', 19, 24, V, { w: 46, d: 9 }),
          pr('fire', 9, -20, 0), pr('fire', -8, 36, 0), pr('zebra', 0, -11, 0, { w: 26, d: 4 }), pr('zebra', 26, -9, V, { w: 10, d: 4 }), pr('sacks', -20, 4, 0.3)])
      };
    })(),
    // гл. 11, миссия 2: метро (по картинке) — зал u −34..34, v −36..36; платформа u −9..9, пути u ±13, стены станции u ±19; тоннели в толще v < −36 и v > 36
    s11m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, walls = [], props = [];
      for (const [s, v0, v1] of [[-1, -36, 8], [-1, 16, 36], [1, -36, -12], [1, -4, 36]]) { const L = v1 - v0; walls.push(B('stwall', s * 19, (v0 + v1) / 2, L, 1.2, 1, s < 0 ? V : -V)); }
      for (const v of [-24, -12, 0, 12, 24]) for (const s of [-1, 1]) walls.push(Cc('mcol', s * 5, v, 1.0, 1));
      for (const u of [-13, 13]) for (let v = -60; v < 60; v += 12) props.push(pr('rails', u, v + 6, V, { w: 12.05 }));
      for (const v of [-30, -20, -10, 0, 10, 20, 30]) { if (v < 8 || v > 16) props.push(pr('wlamp', -18.3, v, V)); if (v < -12 || v > -4) props.push(pr('wlamp', 18.3, v, -V)); props.push(pr('wlamp', -33.3, v, V), pr('wlamp', 33.3, v, -V)); }
      for (const v of [-18, -6, 6, 18]) props.push(pr('chand', 0, v, 0));
      for (const [u, v, r] of [[-3, -14, 1.4], [4, 4, 1.2], [-13, 20, 1.6], [13, -22, 1.4], [-26, 26, 1.4], [27, 12, 1.8], [-2, 28, 1.0]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v, r] of [[-17, -2, 1.6], [-30, -6, 1.4], [30, -22, 1.8], [24, 16, 1.6], [6, -6, 1.0], [32, 4, 1.2], [-22, 30, 1.2], [17.6, 26, 1.4]]) props.push(pr('gslime', u, v, 0, { r }));
      for (const [u, v] of [[-26, 6], [-30, 14], [3, 30], [26, 28]]) props.push(pr('rubble', u, v, 0));
      for (const [u, v, da] of [[-2.6, -18, V], [2.6, 6, -V], [-2.6, 18, V]]) props.push(pr('bench', u, v, da));
      for (const u of [-13, 13]) props.push(pr('redlamp', u - 4.6, -35.6, 0), pr('redlamp', u + 4.6, -35.6, 0));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, ground: ['#2e2c29', '#34322e', '#2a2825'], grass: '#2e2c29', road: '#32302c' }, softRoads: 0.8, cover: ['crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(-13, 34), p(-13, 30), p(-13, 20), p(-9, 8), p(-1, -2), p(-1, -14), p(-8, -22), p(-8, -28)], [p(13, 34), p(13, 30), p(13, 22), p(8.4, 16), p(8.4, -4), p(12, -14), p(13, -28)]],
        plazas: [Object.assign(q(-8, -28), { r: 3.5 }), Object.assign(q(13, -28), { r: 3.5 }), Object.assign(q(0, 32), { r: 3 })],
        lm: Object.assign({ k: 'tower' }, q(0, -120)),
        obs: walls.concat([
          B('rockmass', -41, -50, 48, 28, 1, 0, { hh: 12 }), B('rockmass', 0, -50, 18, 28, 1, 0, { hh: 12 }), B('rockmass', 41, -50, 48, 28, 1, 0, { hh: 12 }),
          B('rockmass', -41, 45, 48, 16, 1, Math.PI), B('rockmass', 0, 45, 18, 16, 1, Math.PI), B('rockmass', 41, 45, 48, 16, 1, Math.PI),
          B('rockmass', -50, 0, 74, 30, 1, -V, { hh: 12 }), B('rockmass', 50, 0, 74, 30, 1, V, { hh: 12 }),
          B('ttube', -13, -50, 28, 8, 0, V, { f: -1 }), B('ttube', 13, -50, 28, 8, 0, V, { f: -1 }), B('ttube', -13, 44, 12, 8, 0, V, { f: 1, open: 1 }), B('ttube', 13, 44, 12, 8, 0, V, { f: 1, open: 1 }),
          B('escal', -27, -29, 14, 5.4, 1, V), B('mcar', 13, 4, 20, 3, 1, V),
          B('cont', -29, 22, 6.1, 2.44, 1, V + 0.05), B('cont', -24, 30, 6.1, 2.44, 1, 0.1), B('mcage', 27, -18, 6, 5, 1, 0), B('mcage', 27, -6, 6, 5, 1, 0, { broken: 1 }), B('mcage', 28, 22, 5, 5, 1, 0.1),
          B('bags', -5, 30, 4, 1.2, 0, 0), B('bags', 5, 30, 4, 1.2, 0, 0), B('bags', 0, -30, 4, 1.2, 0, 0), B('bags', 4, -8, 3, 1.2, 0, V),
          B('crates', -4, 22, 2.2, 1.4, 0, 0.2), B('crates', 3, -26, 2.2, 1.4, 0, -0.3), B('crates', -28, 0, 2.4, 1.4, 0, 0.4), B('crates', -24, -18, 2.2, 1.4, 0, 0), B('crates', 26, 6, 2.4, 1.4, 0, 0.3),
          Cc('barrels', 30, 12, 1.1, 0), Cc('barrels', -30, 30, 1.0, 0), Cc('barrels', 22, -28, 1.0, 0), Cc('barrels', -3, 10, 0.9, 0)]),
        props: props.concat([pr('lfloor', 0, 0, 0, { w: 70, d: 74 }), pr('mfloor', 0, 0, V, { w: 72, d: 18 }), pr('tbed', -13, 0, V, { w: 120, d: 6 }), pr('tbed', 13, 0, V, { w: 120, d: 6 }), pr('sacks', 30, -12, 0.2)])
      };
    })(),
    // гл. 11, миссия 3: башни-близнецы (по картинке) — башни u ±26 v −52..−26, вестибюль u −11..11 v −32..−22, ступени v −22..−17, площадь v −17..20 с фонтаном (0, 0), улица v 24..44
    s11m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const V = Math.PI / 2, props = [];
      for (let u = -56; u < 56; u += 16) for (let v = -20; v < 20; v += 10) if (inMap(u + 8, v + 5, -4)) props.push(pr('pavers', u + 8, v + 5, 0, { w: 16.05, d: 10.05 }));
      for (let u = -70; u < 70; u += 12) { if (inMap(u + 6, 29, -6)) props.push(pr('lanes', u + 6, 29, 0, { w: 12 })); if (inMap(u + 6, 39, -6)) props.push(pr('lanes', u + 6, 39, 0, { w: 12 })); if (inMap(u + 6, 34, -6)) props.push(pr('yline', u + 6, 34, 0, { w: 12.05 })); }
      for (let u = -48; u <= 48; u += 4) if (Math.abs(u) > 9 && inMap(u, 21, 1)) props.push(pr('bollard', u, 21, 0));
      for (const [u, v] of [[-40, 21.5], [-20, 21.5], [20, 21.5], [40, 21.5], [-36, -12], [36, -12]]) props.push(pr('lamp', u, v, 0));
      for (const [u, v] of [[-48, -14], [-50, 2], [-46, 14], [46, -16], [48, 0], [46, 14]]) if (inMap(u, v, 2)) props.push(pr('ctree', u, v, 0));
      for (const [u, v, r] of [[-12, 8, 2.6], [22, 10, 2.4], [-28, 36, 2.8], [10, 40, 2.0]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v] of [[-36, -22], [-30, -18], [34, -22], [38, -16], [-20, -18], [24, -18], [8, 6], [-4, 16]]) props.push(pr('rubble', u, v, 0));
      for (const [u, v, r] of [[-6, 10, 1.2], [14, -6, 1.4], [30, 30, 1.6], [-18, 32, 1.4]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const u of [-24, -21, -18]) props.push(pr('bflag', u, -10, 0)); for (const u of [18, 21, 24]) props.push(pr('bflag', u, -10, 0));
      return { W: 130, H: 84, look: { flatPl: 1, ground: ['#6a625a', '#5e5750', '#746c62'], grass: '#5a6a34', road: '#3c3a38', sky: '#d89868', fog: '#c08a68', light: '#ffc890', weather: 'dust' }, softRoads: 0.8, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(-30, 52), p(-30, 30), p(-26, 16), p(-14, 2), p(-14, -8), p(-18, -17)], [p(30, 52), p(30, 30), p(27, 14), p(13, 2), p(13, -8), p(18, -17)]],
        plazas: [Object.assign(q(-18, -17), { r: 3 }), Object.assign(q(18, -17), { r: 3 }), Object.assign(q(0, 44), { r: 3 })],
        lm: Object.assign({ k: 'skyscraper' }, q(70, -110)),
        obs: [
          B('gtwin', -27, -40, 30, 26, 1, 0, { sh: 1 }), B('gtwin', 27, -40, 30, 26, 1, 0, { sh: 2 }), B('lobby', 0, -27, 22, 10, 1, 0),
          Cc('fountain', 0, 0, 6.5, 1), B('mgnest', -9.5, -15, 4, 3.4, 1, 0), B('mgnest', 9.5, -15, 4, 3.4, 1, 0),
          B('planter', -24, -2, 9, 3, 1, 0), B('planter', 24, -2, 9, 3, 1, 0), B('planter', -7, 13, 8, 3, 1, 0), B('planter', 9, 13, 8, 3, 1, 0), B('planter', -34, -10, 7, 3, 1, V), B('planter', 34, -8, 7, 3, 1, V),
          B('planter', -16, 20, 5, 2.4, 1, 0), B('planter', 16, 20, 5, 2.4, 1, 0),
          B('ybus', -42, 9, 11.5, 2.6, 1, 0.25, { burnt: 1 }), B('carwreck', -32, 4, 4.4, 1.9, 1, 0.5), B('carwreck', 40, -4, 4.4, 1.9, 1, -0.2), B('carwreck', 38, 8, 4.4, 1.9, 1, 0.4, { col: '#d8a820' }), B('carwreck', 22, 30, 4.4, 1.9, 1, 0.1, { col: '#d8a820' }),
          B('carwreck', 44, 18, 4.4, 1.9, 1, -0.1), B('carwreck', -12, 38, 4.4, 1.9, 1, 0.15),
          B('upass', 0, 24, 13, 8, 1, 0), B('cblock', 0, -50, 20, 12, 1, 0, { st: 1, sh: 3 }), B('cblock', -60, -8, 18, 14, 1, V, { st: 0, sh: 1 }), B('cblock', -60, 12, 18, 14, 1, V, { st: 1, sh: 2 }), B('cblock', 60, -10, 18, 14, 1, -V, { st: 0, sh: 4 }), B('cblock', 60, 10, 18, 14, 1, -V, { st: 1, sh: 5 }), B('slabs', -38, -22, 7, 5, 1, 0.3), B('slabs', 38, -21, 7, 5, 1, -0.4), B('slabs', -14, -21, 4, 3, 1, 0.8)],
        props: props.concat([pr('lot', 0, 34, 0, { w: 150, d: 18 }), pr('esteps', 0, -19.5, 0, { w: 12, d: 5 }), pr('pring', 0, 0, 0, { r: 10.5 }), pr('zebra', -46, 34, V, { w: 16, d: 4 }), pr('zebra', 46, 34, V, { w: 16, d: 4 }),
          pr('fire', -42, 9, 0), pr('fire', -40, 11, 0), pr('fire', 38, -24, 0)])
      };
    })(),
    // гл. 11, миссия 4: площадь казней (по картинке) — стена v −34 u −40..40, министерства u ±46, памятник (0, 0), лестница v 32..40
    s11m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx - v * Fx), r2(CZ + u * Rz - v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const inMap = (u, v, m = 1) => { const [x, z] = p(u, v); return x > m && x < 130 - m && z > -42 + m && z < 42 - m; };
      const V = Math.PI / 2, wall = [], props = [];
      for (let u = -40; u < 40; u += 8) wall.push(B('xwall', u + 4, -34, 8.05, 1.2, 1, 0));
      for (let u = -56; u < 56; u += 16) for (let v = -32; v < 32; v += 10) if (inMap(u + 8, v + 5, -4)) props.push(pr('pavers', u + 8, v + 5, 0, { w: 16.05, d: 10.05 }));
      for (let u = -36; u < 36; u += 6) props.push(pr('wire', u + 3, -27, 0, { w: 6 }));
      for (const [u0, u1, v] of [[-34, -12, -14], [12, 34, -14]]) for (let u = u0; u < u1; u += 2.6) props.push(pr('sbarr', u + 1.3, v, 0, { w: 2.5 }));
      for (const [u, v0, v1] of [[-34, -26, -14], [34, -26, -14]]) for (let v = v0; v < v1; v += 2.6) props.push(pr('sbarr', u, v + 1.3, V, { w: 2.5 }));
      for (const [u, v, w] of [[-8, -12, 0.3], [-3, -15, 1.0], [4, -12, 0.6], [9, -15, 1.4], [-18, -10, 0.2], [20, -10, 0.9]]) props.push(pr('shog', u, v, w));
      for (const v of [-26, -22, 18, 22, 26, 30]) { props.push(pr('cypress', -37, v, 0), pr('cypress', 37, v, 0)); }
      for (const [u, v] of [[-32, -4], [32, -4], [-30, 22], [30, 22], [-12, 30], [12, 30]]) props.push(pr('lamp', u, v, 0));
      for (const [u, v, r] of [[-12, 14, 2.4], [14, 10, 2.0], [-4, 22, 1.6], [20, 22, 1.8], [-22, 4, 1.6], [6, -20, 1.4], [-16, -20, 1.2], [26, -2, 1.4], [2, 16, 2.2]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v] of [[-8, 26], [10, 26], [-26, -2]]) props.push(pr('drain', u, v, 0));
      for (const u of [16, 19, 22, 25]) props.push(pr('bflag', u, -30.5, 0));
      return { W: 130, H: 84, look: { flatPl: 1, ground: ['#5a5a5c', '#525254', '#626264'], grass: '#4a5a34', road: '#58585a' }, softRoads: 0.8, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [],
        routes: [[p(-6, 52), p(-6, 38), p(-12, 22), p(-15, 8), p(-15, -6), p(-10, -19)], [p(6, 52), p(6, 38), p(12, 22), p(15, 8), p(15, -6), p(10, -19)]],
        plazas: [Object.assign(q(-10, -19), { r: 3 }), Object.assign(q(10, -19), { r: 3 }), Object.assign(q(0, 46), { r: 3 })],
        lm: Object.assign({ k: 'tower' }, q(0, -110)),
        obs: wall.concat([
          B('leader', 0, 0, 15, 13, 1, 0), B('cblock', -26, -46, 22, 14, 1, 0, { st: 0, sh: 1 }), B('cblock', 0, -48, 22, 14, 1, 0, { st: 1, sh: 2 }), B('cblock', 26, -46, 22, 14, 1, 0, { st: 0, sh: 3 }), B('minist', -50, -2, 64, 14, 1, V), B('minist', 50, -2, 64, 14, 1, -V),
          B('sltower', -22, -30, 3, 3, 1, 0.2), B('sltower', 18, -30.5, 3, 3, 1, -0.3), B('gallows', -4, -29, 10, 5, 1, 0), B('tribune', 22, -24, 14, 5, 1, 0),
          B('kung', -28, -20, 8, 2.6, 1, 0.08), B('kung', -23, -20, 8, 2.6, 1, 0), B('kung', -18, -19.5, 8, 2.6, 1, -0.08), B('apc', 28, -12, 7, 2.8, 1, -0.4),
          B('bags', -28, -7, 4, 1.2, 0, 0.3), B('bags', 28, -7, 4, 1.2, 0, -0.3), B('bags', -30, 24, 4.5, 1.2, 0, 0), B('bags', 30, 24, 4.5, 1.2, 0, 0), B('crates', -24, -9, 2.2, 1.4, 0, 0.2), B('crates', 32, 26, 2, 1.4, 0, 0.1), B('bags', 26, -20, 4, 1.2, 0, 0)]),
        props: props.concat([pr('gstair', 0, 36, 0, { w: 26, d: 8 }), pr('balus', -27, 40, 0, { w: 26 }), pr('balus', 27, 40, 0, { w: 26 })])
      };
    })(),
    // гл. 11, миссия 5: городской арсенал (по картинке) — корпус с часовой башней (0, −32), двор u −40..42 v −26..4 за бетонной стеной с колючкой, ворота u −14..−6 (v 4),
    // улица v 8..22, трамвайные пути v 27 / 32, руины домов слева. Кадр p(u, v): v > 0 — к зрителю
    s11m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 7, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, wall = [], props = [];
      const run = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.round(L / 6)), da = r2(-Math.atan2(v1 - v0, u1 - u0));   // секции ровно по длине, нахлёст на концах
        for (let k = 0; k < N; k++) { const t = (k + 0.5) / N; wall.push(B('cwall', r2(u0 + (u1 - u0) * t), r2(v0 + (v1 - v0) * t), r2(L / N + (k === 0 || k === N - 1 ? 0.35 : 0.05)), 0.4, 1, da)); } };
      run(-30, -26, -40, -26); run(-40, -26, -40, 4); run(-40, 4, -14, 4); run(-6, 4, 42, 4); run(42, 4, 42, -26); run(42, -26, 30, -26);
      for (let u = -66; u < 66; u += 12) { props.push(pr('lanes', u + 6, 12, 0, { w: 12 }), pr('lanes', u + 6, 18, 0, { w: 12 })); for (const v of [27, 32]) props.push(pr('trails', u + 6, v, 0, { w: 12.05 })); }
      for (let u = -48; u <= 48; u += 16) props.push(pr('twire', u, 29.5, V, { w: 12 }));
      for (const [u, v] of [[-30, 8.5], [-2, 8.5], [24, 8.5], [-20, 23], [8, 23], [34, 23]]) props.push(pr('clamp', u, v, v < 15 ? -V : V));
      for (const [u, v, r] of [[-2, 14, 2.4], [18, 20, 2.0], [-30, 30, 2.2], [6, 36, 1.8]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v, r] of [[-22, -6, 1.4], [6, -2, 1.6], [-4, -16, 1.2], [26, -6, 1.4], [12, 14, 1.2], [-12, 26, 1.4]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v] of [[-44, 10], [-46, 20], [-36, 26], [-44, -8], [38, 24], [-14, 30]]) props.push(pr('rubble', u, v, 0));
      return { W: 130, H: 84, look: { flatPl: 1, ground: ['#7c776e', '#716c64', '#868076'], grass: '#5e6a34', road: '#77726a', sky: '#c8bfae', fog: '#bdb3a0', light: '#fff0d8', weather: 'dust', city: 1 }, softRoads: 0.8, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(-22, 45), p(-18, 36), p(-12, 20), p(-10, 9), p(-10, 0), p(-5, -12), p(0, -20)], [p(-22, 45), p(-14, 34), p(-6, 22), p(-9, 9), p(-8, -1), p(10, -1), p(18, -4), p(24, -8)]],
        plazas: [Object.assign(q(0, -20), { r: 3 }), Object.assign(q(24, -8), { r: 3 }), Object.assign(q(-21, 41), { r: 4 })],
        lm: Object.assign({ k: 'skyscraper' }, q(40, -110)),
        obs: wall.concat([
          B('arsenal', 0, -32.5, 60, 13, 1, 0), B('dock', 24, -21.5, 18, 8, 1, 0, { ex: 3.5 }), B('truck', 18.8, -14.2, 7, 2.6, 1, -V), B('truck', 29.2, -14.6, 7, 2.6, 1, -V + 0.05),
          B('kpp', -19, 0, 5, 4, 1, 0), B('ammo', -21, -6.5, 5, 3, 1, 0.05), B('wtower', 9, 7.6, 3.4, 3.4, 1, 0),
          B('bags', 6.4, 9.6, 3, 1.2, 0, 0), B('bags', 11.6, 9.6, 3, 1.2, 0, 0), B('bags', -5.5, -23.2, 4, 1.2, 0, 0), B('bags', 5.5, -23.2, 4, 1.2, 0, 0), B('bags', -16, 6.8, 3.4, 1.2, 0, 0.1),
          B('ammo', -32, -18, 6, 3.4, 1, 0), B('ammo', -24, -18, 5, 3.4, 1, 0, { tarp: 1 }), B('ammo', -32, -10, 6, 3.4, 1, 0), B('ammo', -16, -20, 4.4, 2.4, 1, 0.1),
          B('ammo', 7, -14, 5.4, 3.4, 1, 0), B('ammo', 12, -9, 4.4, 2.4, 1, 0.08), B('ammo', 34, -8, 5, 3.4, 1, 0), B('ammo', 36, -16, 4, 2.4, 1, 0, { tarp: 1 }), B('ammo', -30, -2, 4.4, 2.4, 1, -0.1),
          B('ammo', -34, -23.5, 4, 2.4, 1, 0), B('ammo', -28.5, -23.5, 4, 2.4, 1, 0, { tarp: 1 }), B('jbarr', -2, -6, 3, 0.8, 1, 0.3), B('jbarr', 24, 0.5, 3, 0.8, 1, 0), B('jbarr', -4, 6.8, 3, 0.8, 1, 0.1), B('jbarr', -26, 7.4, 3, 0.8, 1, -0.1),
          B('fmast', 38, 0, 1.6, 1.6, 1, 0), B('fmast', -36, -22, 1.6, 1.6, 1, 0),
          B('carwreck', -24, 15, 4.4, 1.9, 1, 0.4), B('carwreck', 6, 18, 4.4, 1.9, 1, -0.2), B('carwreck', 30, 13, 4.4, 1.9, 1, 0.1), B('carwreck', -34, 21, 4.4, 1.9, 1, -0.5), B('carwreck', 40, 18, 4.4, 1.9, 1, 0.3),
          B('tram', 14, 31.6, 14, 2.6, 1, 0.03),
          B('rblock', -56, -4, 20, 12, 1, 0, { sh: 0 }), B('rblock', -54, 18, 20, 12, 1, 0, { sh: 1 }), B('rblock', -58, 38, 18, 12, 1, 0, { sh: 2 }), B('rblock', -36, -48, 26, 12, 1, 0, { sh: 2 }), B('rblock', 52, 34, 22, 12, 1, Math.PI + V, { sh: 3 }), B('rblock', 56, -36, 22, 12, 1, -V, { sh: 1 })]),
        props: props.concat([pr('lot', 1, -11, 0, { w: 84, d: 32 }), pr('lot', 0, 15, 0, { w: 160, d: 15 }), pr('barrier', -10, 4.6, 0, { w: 8, up: 1 }), pr('sacks', -14, -4, 0.3), pr('tarpc', -21, -6.5, 0.05, { w: 7, d: 5 }), pr('tarpc', -31, -23.5, 0, { w: 11, d: 4.4 }), pr('tarpc', -28, -18, 0, { w: 14, d: 5, col: '#626448' }), pr('fire', 40, 18, 0)])
      };
    })(),
    // гл. 11, миссия 6: дворец префекта (по картинке) — дворец (0, −36) с крыльями u ±34, лестница v −26..−18 со львами, площадь v −18..18 с фонтаном (0, −2),
    // кованая ограда v 20 с воротами u −7..7, улица v 24..46, руины по бокам. Кадр p(u, v): v > 0 — к зрителю
    s11m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 10, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, fence = [], props = [];
      for (const s of [-1, 1]) { const P0 = [7.6, 22, 36, 50]; for (let k = 0; k < P0.length; k++) { fence.push(B('gpil', s * P0[k], 20, 1.6, 1.6, 1, 0)); if (k + 1 < P0.length) { const a = P0[k] + 0.8, b = P0[k + 1] - 0.8; fence.push(B('ironfence', s * (a + b) / 2, 20, r2(b - a + 0.1), 0.6, 1, 0)); } } }
      for (let u = -56; u < 56; u += 16) for (let v = -18; v < 18; v += 9) props.push(pr('pavers', u + 8, v + 4.5, 0, { w: 16.05, d: 9.05, puddles: 1 }));
      for (let u = -64; u < 64; u += 12) props.push(pr('lanes', u + 6, 31, 0, { w: 12 }));
      for (const [u, v] of [[-12, -18], [12, -18], [-34, -14], [34, -14], [-34, 12], [34, 12], [-14, 12], [14, 12]]) props.push(pr('lamp', u, v, u < 0 ? 0 : Math.PI));
      for (const [u, v] of [[-14, 27], [14, 27], [-36, 27], [36, 27]]) props.push(pr('clamp', u, v, -V));
      for (const [u, v, w, d] of [[-24, -7, 11, 5], [-28, 6, 9, 5], [24, -6, 11, 5], [28, 7, 9, 5]]) props.push(pr('flowerbed', u, v, 0, { w, d }));
      for (const [u, v, da] of [[-24, -3.6, 0], [24, -2.6, 0], [-17, 8, V], [33, 2, V]]) props.push(pr('bench', u, v, da));
      for (const [u, v] of [[-42, -10], [-40, 9], [42, -6], [44, 10], [-20, 32], [24, 36], [-44, 30]]) props.push(pr('deadtree', u, v, 0));
      for (const [u, v] of [[-46, 18], [-44, 36], [44, 24], [40, 42], [-8, 40], [30, 26]]) props.push(pr('rubble', u, v, 0));
      for (const [u, v, r] of [[16, 2, 2.0], [-6, 36, 1.8], [26, 40, 2.2]]) props.push(pr('crater', u, v, 0, { r }));
      return { W: 130, H: 84, look: { flatPl: 1, ground: ['#6e6a66', '#64605c', '#76726c'], grass: '#4a5a34', road: '#6a6660', sky: '#9a8890', fog: '#86797c', city: 1 }, softRoads: 0.8, cover: ['crates', 'bags'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(0, 42), p(-2, 32), p(-3, 22), p(-12, 10), p(-16, -4), p(-9, -15)], [p(0, 42), p(2, 32), p(3, 22), p(12, 9), p(9, -4), p(8, -15)]],
        plazas: [Object.assign(q(-9, -15), { r: 3 }), Object.assign(q(8, -15), { r: 3 }), Object.assign(q(0, 38), { r: 4 })],
        lm: Object.assign({ k: 'skyscraper' }, q(-60, -120)),
        obs: fence.concat([
          B('prefect', 0, -37, 34, 18, 1, 0), B('palwing', -34, -37, 34, 14, 1, 0, { dmg: -1 }), B('palwing', 34, -37, 34, 14, 1, 0),
          B('lion', -17.5, -21, 2.8, 3.4, 1, 0), B('lion', 17.5, -21, 2.8, 3.4, 1, 0), Cc('fountain', 0, -2, 6.5, 1),
          B('bags', -4, -11.5, 4.5, 1.2, 0, 0), B('bags', 4.5, -11.5, 4.5, 1.2, 0, 0), B('bags', -22, -14, 4, 1.2, 0, 0.1), B('bags', 21, -14, 4, 1.2, 0, -0.1),
          B('bags', -6, 9, 4, 1.2, 0, 0.2), B('jbarr', 18, 12, 3, 0.8, 1, 0.3), B('bags', 16, 14.4, 3.4, 1.2, 0, 0.3),
          B('bags', -11, 23, 4, 1.2, 0, 0), B('bags', 11, 23, 4, 1.2, 0, 0),
          B('apc', 21, -4, 7, 2.8, 1, Math.PI + 0.25), B('hedge', 18, 6, 1.6, 1.6, 0, 0.3), B('hedge', 26, 14, 1.6, 1.6, 0, 1.1), B('hedge', 30, -12, 1.6, 1.6, 0, 0.6), B('hedge', -30, 14, 1.6, 1.6, 0, 0.4),
          B('ybus', 38, 31, 11.5, 2.6, 1, 0.15, { burnt: 1 }), B('carwreck', -26, 33, 4.4, 1.9, 1, 0.4), B('carwreck', 20, 40, 4.4, 1.9, 1, -0.3), B('carwreck', -40, 40, 4.4, 1.9, 1, 0.1),
          B('rblock', -58, -10, 22, 12, 1, V, { sh: 2 }), B('rblock', -52, 32, 20, 12, 1, 0, { sh: 1 }), B('rblock', 58, -6, 22, 12, 1, -V, { sh: 3 }), B('rblock', 56, 30, 18, 12, 1, 0, { sh: 0 })]),
        props: props.concat([pr('gstair', 0, -22.5, Math.PI, { w: 30, d: 8 }), pr('igate', 0, 20, 0, { w: 13.6, open: -1.45 }), pr('flagpole', -30, 15, 0), pr('flagpole', 30, 15, 0), pr('flagpole', -26, -19, 0, { h: 10 }), pr('flagpole', 26, -19, 0, { h: 10 }),
          pr('lot', 0, 35, 0, { w: 160, d: 22 }), pr('fire', 38, 31, 0), pr('fire', -58, -6, 0)])
      };
    })(),
    // гл. 12, миссия 1: внешний периметр цитадели (по картинке) — стена v −30 через всю карту, ворота u −5..13, башни; колючка v −24 / −14 с проходами u −22..−16 и 6..12,
    // надолбы v −19, траншея v −4 с разрывами, дот, вышки; поле воронок, развалины КПП (−8, 18), подбитая техника. Кадр p(u, v): v > 0 — к зрителю
    s12m1: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 8, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const wall = [], props = [], gapR = u => (u > -23 && u < -15) || (u > 5 && u < 13);
      const run = (a, b, rust) => { const N = Math.max(1, Math.round((b - a) / 16)), L = (b - a) / N; for (let k = 0; k < N; k++) wall.push(B('citwall', r2(a + (k + 0.5) * L), -30, r2(L + 0.06), 3, 1, 0, rust && k === 0 ? { rust: 1 } : {})); };
      run(-84, -5); run(13, 84, 1); wall.push(B('citgate', 4, -30, 18, 3.6, 1, 0)); for (const u of [-48, -22, 30, 56]) wall.push(B('cittower', u, -29.6, 6, 6.6, 1, 0));
      for (const v of [-24, -14]) for (let u = -60; u < 60; u += 6) if (!gapR(u + 3)) props.push(pr('wire', u + 3, v, 0, { w: 6 }));
      for (let u = -58; u <= 58; u += 3.2) if (!gapR(u)) props.push(pr('teeth', u, -19 + ((u / 3.2 | 0) % 2) * 1.2, 0));
      for (const [u, v, r] of [[-30, 22, 2.6], [-8, 30, 2.2], [16, 34, 3.0], [-40, 30, 2.0], [24, 10, 2.4], [-28, 8, 2.2], [8, 2, 1.8], [36, 16, 2.6], [-2, 40, 2.0], [-36, -8, 1.6], [26, -12, 1.8]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v, r] of [[-22, 26, 1.4], [-6, 26, 1.2], [14, 30, 1.6], [26, 8, 1.2], [-30, 12, 1.0], [6, 36, 1.4]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v] of [[-44, 24], [-48, 40], [-36, 36], [40, 30], [44, 44], [-20, 44], [20, 46], [48, 8], [-50, 4]]) props.push(pr('deadtree', u, v, 0));
      for (const [u, v] of [[16, 12], [10, 20], [-14, 20]]) props.push(pr('rubble', u, v, 0));
      return { W: 130, H: 84, look: { ground: ['#5e5448', '#544b40', '#675c4e'], grass: '#5a5240', road: '#4e4436', city: 1, noGrass: 1 }, softRoads: 1.4, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0.4,
        trenches: [[p(-52, -5), p(-42, -3.5), p(-34, -5), p(-26, -4)], [p(-12, -4), p(-6, -5.5), p(-1, -4)], [p(15, -4), p(24, -5.5), p(32, -3.5), p(42, -5)]],
        routes: [[p(-26, 40), p(-24, 32), p(-18, 20), p(-19, 6), p(-19, -8), p(-19, -18), p(-16, -24)], [p(-26, 40), p(-16, 33), p(-4, 22), p(2, 10), p(6, -6), p(9, -16), p(6, -24)]],
        plazas: [Object.assign(q(-16, -24), { r: 3 }), Object.assign(q(6, -24), { r: 3 }), Object.assign(q(-26, 38), { r: 4 })],
        lm: Object.assign({ k: 'tower' }, q(10, -130)),
        obs: wall.concat([
          B('pillbox', 30, -8, 5, 4, 1, 0), B('wtower', -40, -10, 3.4, 3.4, 1, 0), B('wtower', 44, -2, 3.4, 3.4, 1, 0), B('bags', 26, -5, 4, 1.2, 0, 0), B('bags', -34, -1, 4, 1.2, 0, 0.1),
          B('hedge', -30, -17, 1.6, 1.6, 0, 0.4), B('hedge', -8, -16, 1.6, 1.6, 0, 1.0), B('hedge', 20, -17, 1.6, 1.6, 0, 0.2), B('hedge', 36, -16, 1.6, 1.6, 0, 0.8), B('hedge', -46, -15, 1.6, 1.6, 0, 0.6),
          B('booth', -11, 19, 2.4, 2.4, 1, 0.1), B('jbarr', -14, 14, 3, 0.8, 1, 0.3), B('jbarr', 7, 21, 3, 0.8, 1, -0.2), B('ruin', 14, 16, 10, 7, 1, 0.05),
          B('tankwreck', 30, 24, 7, 3.4, 1, 0.35), B('truck', 36, 38, 7, 2.6, 1, -0.3, { burnt: 1 }), B('apcwreck', -40, 14, 7, 3, 1, 0.6),
          Cc('rocks', -48, 30, 1.4, 0), Cc('rocks', 24, 40, 1.2, 0), Cc('rocks', -8, 44, 1.3, 0), Cc('barrels', 2, -9, 1.0, 0)]),
        props: props.concat([pr('barrier', -6, 18, 0.1, { w: 6, up: 1 }), pr('fire', 30, 24, 0)])
      };
    })(),
    // гл. 12, миссия 2: «Пушечный двор» (по картинке) — артиллерийский двор цитадели: стена с казематами v −34, четыре гаубицы в капонирах,
    // обвалованные погреба слева/справа, узкоколейка с вагонетками, тягач, маскосети, мачта и прожектор; снизу — каменные брустверы вдоль дороги. v > 0 — к зрителю
    s12m2: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 6, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const SW = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B('mwall', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(L + 1.4), 1.6, 1, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      const wall = [], props = [];
      { const N = 10, a = -84, b = 84, L = (b - a) / N; for (let k = 0; k < N; k++) wall.push(B('citwall', r2(a + (k + 0.5) * L), -36, r2(L + 0.06), 3, 1, 0, k === 7 ? { rust: 1 } : {})); }
      for (const u of [-40, 46]) wall.push(B('cittower', u, -35.6, 6, 6.6, 1, 0));
      const track = [[-34, 14], [-24, 9], [-14, 5], [-4, 2], [6, -1], [16, -2]];   // узкоколейка: от левого погреба к центру двора
      for (let k = 0; k + 1 < track.length; k++) { const [u0, v0] = track[k], [u1, v1] = track[k + 1]; props.push(pr('rails', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(Math.hypot(u1 - u0, v1 - v0) + 0.3) })); }
      for (const k of [1, 3, 4]) { const [u0, v0] = track[k], [u1, v1] = track[k + 1]; props.push(pr('minecart', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)))); }
      for (const [u, v, da] of [[-22, -8, 0.2], [-2, -10, 0.1], [24, -6, -0.2], [-30, 20, 0.5], [36, 6, 0.3], [6, 10, 0.4], [-44, -4, 0.1], [40, -22, 0.2]]) props.push(pr('shells', u, v, da));
      for (const [u, v, r] of [[-8, 18, 1.6], [12, 22, 1.4], [-18, 30, 1.2], [26, 12, 1.2]]) props.push(pr('puddle', u, v, 0, { r }));
      return { W: 130, H: 84, look: { ground: ['#5e5648', '#544c40', '#685e50'], grass: '#5c5640', road: '#544a3c', noGrass: 1 }, softRoads: 1.6, cover: ['crates', 'bags'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0.4,
        routes: [[p(-40, 42), p(-30, 34), p(-18, 26), p(-6, 18), p(0, 8), p(-2, -6), p(-4, -18), p(-2, -28)], [p(-6, 18), p(10, 12), p(22, 2), p(26, -10), p(30, -26)]],
        plazas: [Object.assign(q(-2, -28), { r: 3 }), Object.assign(q(30, -26), { r: 3 }), Object.assign(q(-40, 40), { r: 4 }), Object.assign(q(-26, -22), { r: 3 })],
        lm: Object.assign({ k: 'fort' }, q(0, -130)),
        obs: wall.concat([
          B('bportal', -20, -32.4, 7, 3, 1, 0), B('bportal', 4, -32.4, 7, 3, 1, 0), B('bportal', 26, -32.4, 7, 3, 1, 0),
          B('gunpit', -36, -18, 11, 11, 1, 2.9), B('gunpit', -14, -22, 11, 11, 1, 3.1), B('gunpit', 12, -20, 11, 11, 1, 3.2), B('gunpit', 36, -14, 11, 11, 1, 3.4),
          B('igloo', -44, 10, 9, 10, 1, 0), B('igloo', 40, 18, 9, 10, 1, 0),
          B('truck', 14, 4, 7, 2.6, 1, 0.35), B('camo', -22, -6, 8, 5.5, 1, 0.1), B('camo', 30, 2, 7, 5, 1, -0.1), B('camo', -50, -14, 6, 4.4, 1, 0.2),
          B('mast', -52, -26, 1.4, 1.4, 1, 0), B('wtower', 52, -4, 3, 3, 1, 0, { beam: q(90, -70) }),
          B('crates', -26, 4, 2.2, 1.2, 0, 0.3), B('crates', -10, -4, 2.2, 1.2, 0, 0.1), B('crates', 8, -8, 2.2, 1.2, 0, -0.2), B('crates', 24, 12, 2.2, 1.2, 0, 0.4), B('crates', 34, 22, 2.2, 1.2, 0, 0.1), B('crates', -32, 26, 2.2, 1.2, 0, 0.5),
          B('crates', 20, -12, 2.2, 1.2, 0, 0.2), B('crates', -30, -10, 2.2, 1.2, 0, -0.1),
          Cc('barrels', -38, 2, 0.9, 0), Cc('barrels', 30, -4, 0.8, 0), Cc('barrels', 8, -28, 0.8, 0),
          SW(-56, 34, -44, 30), SW(-44, 30, -34, 24), SW(-34, 24, -22, 17),
          SW(-12, 40, 0, 32), SW(0, 32, 10, 28), SW(16, 30, 28, 28), SW(28, 28, 40, 32), SW(40, 32, 54, 30),
          Cc('rocks', 20, 42, 2.6, 1), Cc('rocks', 44, 40, 2.4, 1), Cc('rocks', -56, 44, 2.2, 1), Cc('rocks', 56, 22, 2.2, 1), Cc('rocks', -58, 16, 2.0, 1)]),
        props: props.concat([pr('lantern', -20, -29), pr('lantern', 4, -29), pr('lantern', 26, -29), pr('lantern', -40, 4), pr('lantern', 40, 10), pr('lantern', 0, 2),
          pr('drums', -6, -30), pr('sacks', 18, -26), pr('deadtree', -50, 26), pr('deadtree', 50, 36), pr('deadtree', -26, 44)])
      };
    })(),
    // гл. 12, миссия 3: «Тронный зал» (по картинке) — зал без части крыши u −46..46 v −40..34: задняя стена со знамёнами и троном на возвышении (0, −32),
    // окна по бокам (левая стена обломана), два ряда колонн u ±14, красная дорожка по оси, баррикады из столов и мешков, пулемётное гнездо у трона; вход — разбитые двери внизу слева. v > 0 — к зрителю
    s12m3: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 7, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, walls = [], props = [];
      for (let k = 0; k < 6; k++) walls.push(B('pwall', r2(-48 + (k + 0.5) * 16), -41, 16.06, 1.4, 1, 0, { hh: 11, ban: 1 }));
      for (const [s, v0, v1] of [[-1, -41, -14], [-1, -14, 13], [-1, 13, 35], [1, -41, -14], [1, -14, 13], [1, 13, 35]]) walls.push(B('pwall', s * 47.3, r2((v0 + v1) / 2), r2(v1 - v0 + 0.06), 1.4, 1, s < 0 ? V : -V, { hh: 11, win: 1, broken: s < 0 && v0 > -20 ? 1 : 0 }));
      for (const [u0, u1] of [[-48, -6], [6, 48]]) { const N = Math.max(1, Math.round((u1 - u0) / 14)), L = (u1 - u0) / N; for (let k = 0; k < N; k++) walls.push(B('pwall', r2(u0 + (k + 0.5) * L), 35, r2(L + 0.06), 1.4, 1, Math.PI, { hh: 2.4, broken: 1 })); }
      for (const v of [-26, -14, -2, 10, 22]) for (const s of [-1, 1]) walls.push(Cc('mcol', s * 15, v, 1.3, 1));
      for (const v of [-20, -8, 4, 16]) props.push(pr('chand', 0, v, 0));
      for (const [u, v] of [[-38, 0], [-40, 12], [-30, 26], [-22, 30], [30, 30], [20, 26], [-36, -20], [8, 28], [-18, -4]]) props.push(pr('rubble', u, v, 0));
      for (const [u, v, da] of [[-6, 12, 0.3], [24, -4, -0.2], [-26, 6, 0.5], [22, 16, 0.1], [-8, -20, 0.2]]) props.push(pr('table', u, v, da));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, city: 1, flatPl: 1, ground: ['#5a524a', '#524a42', '#625a50'], grass: '#5a524a', road: '#5a524a' }, softRoads: 0.01, cover: ['bags', 'crates'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(0, 50), p(0, 38), p(-8, 26), p(-4, 14), p(-3, 0), p(-4, -12), p(-4, -24)], [p(-8, 26), p(6, 18), p(8, 4), p(8, -10), p(5, -24)]],
        plazas: [Object.assign(q(-4, -24), { r: 3 }), Object.assign(q(5, -24), { r: 3 }), Object.assign(q(0, 46), { r: 3 }), Object.assign(q(30, -14), { r: 3 })],
        lm: Object.assign({ k: 'palace' }, q(0, -130)),
        obs: walls.concat([
          B('throne', 0, -36, 14, 8, 1, 0), B('lion', -9.5, -33, 2.8, 3.4, 1, 0), B('lion', 9.5, -33, 2.8, 3.4, 1, 0),
          B('mgnest', 3, -27, 3.6, 3.6, 1, 0), B('bags', -6, -27, 5.6, 1.8, 0, 0), B('bags', 9, -26, 5.6, 1.8, 0, 0.1),
          B('bags', -8, 8, 5.6, 1.8, 0, 0.3), B('bags', 22, -6, 5.6, 1.8, 0, -0.2), B('bags', -26, 2, 5.6, 1.8, 0, 0.5), B('bags', 24, 14, 5.6, 1.8, 0, 0.1), B('bags', 8, -12, 5.6, 1.8, 0, 0),
          B('bags', -22, 18, 5.6, 1.8, 0, 0.2), B('bags', 30, 4, 5.6, 1.8, 0, -0.4),
          B('crates', -24, -26, 3.2, 2.2, 0, 0.1), B('crates', 22, -28, 3.2, 2.2, 0, -0.2), B('crates', 36, 22, 3.2, 2.2, 0, 0.3), B('crates', -36, 8, 3.2, 2.2, 0, 0.4), B('crates', 30, -22, 3.2, 2.2, 0, 0),
          Cc('rocks', -34, 22, 1.6, 0), Cc('rocks', -40, -4, 1.4, 0)]),
        props: props.concat([pr('chkfloor', 0, -3, 0, { w: 94, d: 76, t: 2.5 }), pr('rcarpet', 0, 0, V, { w: 64, d: 4.6, plain: 1 }),
          pr('flamp', -20, -36), pr('flamp', 20, -36), pr('lantern', -30, -10), pr('lantern', 30, 8), pr('sacks', 14, -30), pr('drums', -40, 26)])
      };
    })(),
    // гл. 12, миссия 4: «Казематы» (по картинке) — подземный бетонный комплекс без потолка u −48..48 v −40..36: пролом внизу (u −4..6), главный коридор вверх,
    // поперечный коридор v −6..8 с узкоколейкой; слева снизу арсенал, справа снизу казематы с пулемётами у амбразур; сверху генераторная, командный каземат с картой, выбитая стена справа. v > 0 — к зрителю
    s12m4: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 4, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, T = 1.4, walls = [], props = [];
      const H = (v, u0, u1, pp) => walls.push(B('lwall', r2((u0 + u1) / 2), v, r2(u1 - u0 + T), T, 1, 0, pp ? { pipes: pp } : {}));     // стена вдоль u
      const Vw = (u, v0, v1, pp) => walls.push(B('lwall', u, r2((v0 + v1) / 2), r2(v1 - v0 + T), T, 1, V, pp ? { pipes: pp } : {}));   // стена вдоль v
      H(-40, -48, 48, 1); H(36, -48, -4, -1); H(36, 6, 48, -1); Vw(-48, -40, 36, 1); Vw(48, -40, 36, -1);           // периметр, пролом внизу u −4..6
      H(-6, -48, -36); H(-6, -28, -6); H(-6, 6, 26); H(-6, 34, 48);                                                  // верхний ряд: двери u −36..−28, −6..6 (бронедверь выбита), 26..34
      Vw(-18, -40, -6, 1); Vw(18, -40, -6, -1);
      H(8, -48, -26, -1); H(8, -18, -8, -1); H(8, 10, 28, -1); H(8, 36, 48, -1);                                     // нижний ряд: двери u −26..−18 (арсенал), 28..36 (казематы)
      Vw(-8, 8, 18, 1); Vw(-8, 26, 36, 1); Vw(10, 8, 22, -1); Vw(10, 30, 36, -1);                                    // главный коридор: боковые двери v 18..26 и 22..30
      Vw(30, 18, 36, 0);                                                                                             // перегородка в казематах
      const track = [[-40, 1], [-24, 1], [-8, 1], [4, 2], [12, 6], [16, 14], [18, 24]];
      for (let k = 0; k + 1 < track.length; k++) { const [u0, v0] = track[k], [u1, v1] = track[k + 1]; props.push(pr('rails', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)), { w: r2(Math.hypot(u1 - u0, v1 - v0) + 0.3) })); }
      for (const k of [1, 4]) { const [u0, v0] = track[k], [u1, v1] = track[k + 1]; props.push(pr('minecart', r2((u0 + u1) / 2), r2((v0 + v1) / 2), r2(-Math.atan2(v1 - v0, u1 - u0)))); }
      for (const [u, v, r] of [[-2, 14, 1.6], [4, 28, 1.2], [-12, -2, 1.4], [24, 2, 1.8], [-36, 4, 1.2], [6, -14, 1.2], [36, -24, 1.4], [-30, 22, 1.0]]) props.push(pr('puddle', u, v, 0, { r }));
      for (const [u, v] of [[-2, 38], [6, 38], [2, 33], [30, -8], [33, -10], [0, -8]]) props.push(pr('rubble', u, v, 0));
      for (const [u, v, da] of [[-40, -39.2, 0], [-10, -39.2, 0], [10, -39.2, 0], [40, -39.2, 0], [-30, -6.8, 0], [-14, -6.8, 0], [14, -6.8, 0], [40, -6.8, 0], [-36, 8.8, Math.PI], [-12, 8.8, Math.PI], [20, 8.8, Math.PI], [42, 8.8, Math.PI],
        [-7.2, 12, -V], [-7.2, 32, -V], [9.2, 14, V], [9.2, 33, V], [-47.2, 22, -V], [47.2, 22, V], [-47.2, -24, -V], [47.2, -22, V]]) props.push(pr('wlamp', u, v, da));
      for (const [u, v, da] of [[-40, 14, 0], [-34, 14, 0.1], [-44, 22, V], [-40, 30, 0.2], [-30, 32, 0], [-20, 30, 0.3], [-14, 14, 0]]) props.push(pr('shells', u, v, da));
      return { W: 130, H: 84, look: { decid: 0, noGrass: 1, ground: ['#34322e', '#3a3833', '#2e2c29'], grass: '#34322e', road: '#34322e' }, softRoads: 0.01, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(1, 46), p(1, 30), p(1, 14), p(0, 1), p(0, -10), p(0, -24)], [p(0, 1), p(-22, 1), p(-32, -2), p(-32, -12), p(-32, -24)], [p(0, 1), p(22, 1), p(30, -2), p(30, -12), p(34, -24)]],
        plazas: [Object.assign(q(0, -24), { r: 3 }), Object.assign(q(-32, -24), { r: 3 }), Object.assign(q(34, -24), { r: 3 }), Object.assign(q(1, 44), { r: 3 }), Object.assign(q(-30, 22), { r: 3 }), Object.assign(q(38, 22), { r: 3 })],
        lm: Object.assign({ k: 'bunker' }, q(0, -130)),
        obs: walls.concat([
          B('rockmass', 0, -52, 130, 22, 1, 0, { hh: 6 }), B('rockmass', -62, -2, 26, 80, 1, 0), B('rockmass', 62, -2, 26, 80, 1, 0),
          B('rockmass', -36, 46, 42, 16, 1, 0), B('rockmass', 38, 46, 42, 16, 1, 0),
          B('bigen', -36, -28, 5, 2.4, 1, 0), B('bigen', -28, -20, 5, 2.4, 1, V), B('wunit', -44, -14, 4, 2.4, 1, V),
          B('odesk', 0, -30, 6, 3, 1, 0), B('lcab', -12, -37, 2.4, 1, 1, 0), B('lcab', -8, -37, 2.4, 1, 1, 0), B('lcab', 12, -37, 2.4, 1, 1, 0),
          B('bportal', 40, -37.6, 7, 3, 1, 0), B('cage', 22, 22, 7.6, 0.4, 1, V), B('cage', 26, 18.6, 8, 0.4, 1, 0, { broken: 1, side: 1 }),
          B('mgnest', 38, 14, 3.6, 3.6, 1, 0.2), B('mgnest', 42, 28, 3.6, 3.6, 1, -0.3), B('bags', 38, 20, 5, 1.6, 0, 0), B('bags', 40, 33, 6, 1.6, 0, 0),
          B('crates', -42, 12, 3, 2, 0, 0), B('crates', -36, 20, 3, 2, 0, 0.2), B('crates', -24, 24, 3, 2, 0, 0), B('crates', -42, 32, 3, 2, 0, 0.1), B('crates', -16, 32, 3, 2, 0, 0.3),
          B('crates', 14, -12, 2.6, 1.6, 0, 0.2), B('crates', 24, -26, 2.6, 1.6, 0, 0), B('crates', -10, -18, 2.6, 1.6, 0, 0.1), B('crates', 12, 30, 2.6, 1.6, 0, 0.2),
          B('bags', -2, -4, 5, 1.6, 0, 0), B('bags', 4, 20, 4, 1.6, 0, 0.1), B('bags', -30, -2, 4, 1.6, 0, V), B('bags', 26, 4, 4, 1.6, 0, V),
          Cc('barrels', 6, 12, 0.9, 0), Cc('barrels', -4, 26, 0.9, 0), Cc('barrels', -40, -10, 0.9, 0), Cc('barrels', 44, -2, 0.9, 0), Cc('barrels', -14, -30, 0.8, 0)]),
        props: props.concat([pr('lfloor', 0, -2, 0, { w: 96, d: 76 }), pr('drums', 16, -32), pr('sacks', -44, 4), pr('redlamp', -3, -7), pr('redlamp', 3, -7)])
      };
    })(),
    // гл. 12, миссия 5: «Личная гвардия» (по картинке) — внутренний двор цитадели u −50..50 v −40..34: вверху главный корпус с колоннадой и парадной лестницей,
    // в центре памятник с клумбами, по бокам флагштоки, бронемашины гвардии, гнёзда из мешков и блоков; стены с башнями, внизу выбитые ворота u −8..8. v > 0 — к зрителю
    s12m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 5, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, walls = [], props = [];
      const run = (v, u0, u1) => { const N = Math.max(1, Math.round((u1 - u0) / 14)), L = (u1 - u0) / N; for (let k = 0; k < N; k++) walls.push(B('mwall', r2(u0 + (k + 0.5) * L), v, r2(L + 0.06), 2.4, 1, 0)); };
      const side = (u, s) => { const N = 5, v0 = -36, v1 = 30, L = (v1 - v0) / N; for (let k = 0; k < N; k++) walls.push(B('citwall', u, r2(v0 + (k + 0.5) * L), r2(L + 0.06), 3, 1, -s * V)); };
      run(30, -48, -7); run(30, 7, 48); side(-48, 1); side(48, -1);
      for (const [u, v] of [[-48, 30], [48, 30], [-48, -12], [48, -12]]) walls.push(B('cittower', u, v, 6, 6.6, 1, 0));
      for (const [u, v] of [[-44, -24], [-40, -20], [-36, -16], [-32, -12], [-28, -8], [38, -24], [38, -18], [40, -12], [40, -6], [40, 0]]) props.push(pr('flagpole', u, v, 0, { h: 12 }));
      for (const [u, v, w, d] of [[-7, -2, 4, 6], [7, -2, 4, 6], [0, 5, 10, 3]]) props.push(pr('flowerbed', u, v, 0, { w, d }));
      for (const [u, v] of [[-14, -26], [14, -26], [-6, 24], [6, 24], [-30, 22], [32, 22]]) props.push(pr('lantern', u, v));
      for (const [u, v] of [[-2, 33], [4, 34], [-6, 29], [7, 28], [9, 32], [-9, 32]]) props.push(pr('rubble', u, v, 0));
      for (const [u, v, r] of [[-12, 14, 1.6], [16, 18, 1.4], [-24, -2, 1.2], [32, 2, 1.8], [0, 18, 1.2], [-36, 12, 1.4], [38, -14, 1.2]]) props.push(pr('puddle', u, v, 0, { r }));
      return { W: 130, H: 84, look: { ground: ['#6a6864', '#62605c', '#706e68'], grass: '#5e5c58', road: '#66645e', city: 1, noGrass: 1 }, softRoads: 0.01, cover: ['bags', 'crates'], dirt: 0, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(0, 42), p(0, 26), p(-6, 20), p(-18, 10), p(-24, -8), p(-22, -22)], [p(0, 26), p(8, 20), p(20, 12), p(24, -6), p(22, -22)]],
        plazas: [Object.assign(q(-22, -22), { r: 3 }), Object.assign(q(22, -22), { r: 3 }), Object.assign(q(0, 40), { r: 3 }), Object.assign(q(-34, 8), { r: 3 }), Object.assign(q(36, 10), { r: 3 })],
        lm: Object.assign({ k: 'citadel' }, q(0, -130)),
        obs: walls.concat([
          B('minist', 0, -42, 52, 14, 1, 0), B('leader', 0, -8, 12, 11, 1, 0),
          B('apc', -32, -18, 7, 3.2, 1, -0.25, { black: 1 }), B('apc', 32, -10, 7.4, 3.4, 1, 0.2),
          B('mgnest', -32, 2, 3.6, 3.6, 1, 0.3), B('mgnest', 34, 14, 3.6, 3.6, 1, -0.3), B('mgnest', -6, -20, 3.6, 3.6, 1, 0),
          B('bags', -28, 4, 5, 1.6, 0, 0.3), B('bags', 30, 16, 5, 1.6, 0, -0.2), B('bags', -11, -16, 4, 1.6, 0, 0.3), B('bags', 12, -20, 5, 1.6, 0, 0),
          B('jbarr', -38, 4, 6, 1, 0, 0.2), B('jbarr', 40, 12, 6, 1, 0, -0.2), B('jbarr', -18, -18, 4, 1, 0, 0), B('jbarr', 20, -18, 6, 1, 0, 0), B('jbarr', 4, 16, 6, 1, 0, 0.1), B('jbarr', -14, 26, 5, 1, 0, -0.2),
          B('crates', -40, -14, 2.6, 1.6, 0, 0.2), B('crates', 40, 26, 2.6, 1.6, 0, 0), B('crates', -44, 26, 2.6, 1.6, 0, 0.3), B('crates', 18, 28, 2.6, 1.6, 0, 0.1),
          B('slight', -44, 26, 1.4, 1.4, 1, 0, { beam: q(-90, 80) }), B('slight', 44, 26, 1.4, 1.4, 1, 0, { beam: q(90, 80) }), B('slight', -24, -28, 1.4, 1.4, 1, 0, { beam: q(-60, 90) }), B('slight', 26, -28, 1.4, 1.4, 1, 0, { beam: q(60, 90) })]),
        props: props.concat([pr('gstair', 0, -31.5, 0, { w: 34, d: 6 }), pr('sacks', -42, -4), pr('drums', 44, 20)])
      };
    })(),
    // гл. 12, миссия 6: «Генерал Корвин» (по картинке) — верхний бастион цитадели u −50..50 v −38..22 за зубчатым парапетом: вверху командный бункер генерала,
    // слева вертолётная площадка с подбитым вертолётом, справа зенитка; разбитые доты, мешки, ежи, воронки, пожары; снизу по пандусу (u −6..6, v 22..46) поднимается отряд. v > 0 — к зрителю
    s12m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const SV = 4, p = (u, v) => [r2(CX + u * Rx - (v + SV) * Fx), r2(CZ + u * Rz - (v + SV) * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 - (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h, ex) => Object.assign({ t }, q(u, v), { r, h }, ex || {});
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 - da) }, ex || {});
      const V = Math.PI / 2, walls = [], props = [];
      const H = (v, u0, u1, da) => { const N = Math.max(1, Math.round((u1 - u0) / 12)), L = (u1 - u0) / N; for (let k = 0; k < N; k++) walls.push(B('mwall', r2(u0 + (k + 0.5) * L), v, r2(L + 0.06), 1.8, 1, da || 0)); };
      const Vw = (u, v0, v1, s) => { const N = Math.max(1, Math.round((v1 - v0) / 12)), L = (v1 - v0) / N; for (let k = 0; k < N; k++) walls.push(B('mwall', u, r2(v0 + (k + 0.5) * L), r2(L + 0.06), 1.8, 1, s * V)); };
      H(-38, -51, 51, Math.PI); H(22, -51, -6.9); H(22, 6.9, 51); Vw(-51, -38, 22, 1); Vw(51, -38, 22, -1);   // парапет бастиона, проход пандуса u −6..6
      Vw(-6.9, 22, 48, 1); Vw(6.9, 22, 48, -1);                                                               // стенки пандуса
      for (const [u, v, r] of [[-6, -4, 2.2], [18, -12, 1.8], [-34, 10, 1.6], [24, 14, 1.4], [6, 10, 1.6], [-16, -24, 1.4], [38, 0, 1.6]]) props.push(pr('crater', u, v, 0, { r }));
      for (const [u, v] of [[-28, -12], [24, -2], [36, 8], [-40, -26], [26, -30], [-60, 30], [60, 26], [-48, 40], [52, 44]]) props.push(pr('fire', u, v));
      for (const [u, v, da] of [[-24, 12, 0.3], [-12, 16, 0.8], [12, 16, -0.4], [24, 10, 0.5], [40, 12, 0.2], [-36, -2, 0.6], [30, -6, 0.1], [-14, -12, 0.4]]) props.push(pr('czech', u, v, da));
      for (const [u, v] of [[-4, 30], [4, 38], [-3, 44], [3, 26]]) props.push(pr('lantern', u, v));
      return { W: 130, H: 84, look: { ground: ['#6a5c4e', '#625548', '#726454'], grass: '#5e5244', road: '#5e5448', city: 1, noGrass: 1 }, softRoads: 0.01, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        hills: [], plates: [], relief: 0,
        routes: [[p(0, 44), p(0, 30), p(0, 18), p(-10, 8), p(-14, -6), p(-10, -14)], [p(0, 18), p(12, 8), p(16, -6), p(12, -14)]],
        plazas: [Object.assign(q(-10, -14), { r: 3 }), Object.assign(q(12, -14), { r: 3 }), Object.assign(q(0, 42), { r: 3 }), Object.assign(q(-32, 6), { r: 3 }), Object.assign(q(34, -4), { r: 3 })],
        lm: Object.assign({ k: 'citadel' }, q(0, -130)),
        obs: walls.concat([
          B('rockmass', -36, 36, 56, 26, 1, 0), B('rockmass', 36, 36, 56, 26, 1, 0), B('rockmass', -64, -8, 22, 64, 1, 0), B('rockmass', 64, -8, 22, 64, 1, 0), B('rockmass', 0, -50, 130, 20, 1, 0),
          B('cbunker', 0, -29, 26, 13, 1, 0), B('heli', -30, -18, 16, 4, 1, 0.4), B('aapit', 32, -20, 8, 8, 1, 0),
          B('pillbox', -27, 0, 8, 5, 1, 0.1), B('pillbox', 30, 4, 8, 5, 1, -0.1),
          B('bags', -24, 16, 6, 1.6, 0, 0), B('bags', 24, 18, 6, 1.6, 0, 0), B('bags', -16, -18, 5, 1.6, 0, 0.2), B('bags', 18, -16, 5, 1.6, 0, 0), B('bags', 40, -6, 4, 1.6, 0, V), B('bags', -40, 4, 4, 1.6, 0, V),
          B('jbarr', -2, -10, 4, 1, 0, 0.1), B('jbarr', 4, 4, 5, 1, 0, -0.2), B('jbarr', -30, 18, 4, 1, 0, 0.3),
          B('crates', -12, -26, 2.6, 1.6, 0, 0.2), B('crates', 14, -26, 2.6, 1.6, 0, 0), B('crates', 42, -14, 2.6, 1.6, 0, 0.3), B('crates', -26, 8, 2.6, 1.6, 0, 0.1), B('crates', 18, 2, 2.6, 1.6, 0, 0.4),
          B('wtower', -46, -32, 3, 3, 1, 0, { beam: q(-90, -80) }), B('wtower', 46, -30, 3, 3, 1, 0, { beam: q(90, -80) }),
          Cc('barrels', 6, -20, 0.9, 0), Cc('barrels', -44, 14, 0.9, 0)]),
        props: props.concat([pr('hpad', -30, -16, 0, { r: 9 }), pr('flagpole', 0, -37, 0, { h: 14 }), pr('sacks', 44, 16), pr('drums', -44, -16)])
      };
    })(),
    // гл. 2, миссия 5: ночной лагерь контрабандистов в лесу — частокол овалом, ворота со шлагбаумом, две вышки с прожекторами, костёр в центре
    s2m5: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const SEG = (t, th, u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B(t, (u0 + u1) / 2, (v0 + v1) / 2, r2(L + 0.2), th, 1, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      const ru = 25, rv = 17, gA = 35, pal = [];
      for (let d0 = gA + 11; d0 < gA + 349; d0 += 18) { const d1 = Math.min(d0 + 18, gA + 349), a0 = d0 * Math.PI / 180, a1 = d1 * Math.PI / 180; pal.push(SEG('palisade', 0.5, r2(ru * Math.cos(a0)), r2(rv * Math.sin(a0)), r2(ru * Math.cos(a1)), r2(rv * Math.sin(a1)))); }
      return { W: 130, H: 84, look: { ground: ['#4e5634', '#454c2e', '#5a5c38'], grass: '#4e5a28', road: '#6a5440' }, softRoads: 2.6, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        routes: [[p(66, 40), p(56, 34), p(46, 28), p(36, 21), p(27, 14.5), p(19, 9.5), p(10, 5), p(3, 3)]],   // лесная дорога → ворота → к костру
        plazas: [Object.assign(q(0, 0), { r: 15 }), Object.assign(q(-7, 3.5), { r: 5 }), Object.assign(q(8, -4.5), { r: 5 })],   // [0] лагерь; волны: у костра, контрабандисты — у штабной палатки
        lm: Object.assign({ k: 'camp' }, q(-52, 34)),
        obs: pal.concat([
          Cc('campfire', 0, 1, 1.2, 1), B('logs', -2.8, 1, 2.4, 0.5, 0, 1.57), B('logs', 2.8, 1.3, 2.4, 0.5, 0, 1.57), B('logs', 0, -1.9, 2.4, 0.5, 0, 0),
          B('tent', 8, -9.5, 10, 6.5, 1, 0.1), B('tent', -14, -7.5, 6, 4.4, 1, 0.35), B('tent', -16, 5, 6, 4.4, 1, -0.45), B('tent', 9, 12.5, 6, 4.4, 1, -0.45),
          B('camo', -3, -13, 8, 5, 1, 0.05), B('truck', 19, -1.5, 7, 2.6, 1, 1.35),
          B('wtower', -21, -10, 3, 3, 1, 0, { beam: q(-36, -24) }), B('wtower', 26, 17.5, 3, 3, 1, 0, { beam: q(38, 26) }),
          B('bags', 18.4, 13.2, 2.6, 0.9, 0, -2.37), B('bags', 23.9, 7.8, 2.6, 0.9, 0, -2.37),
          B('crates', 10, -3, 2.2, 1.2, 0, 0.2), B('crates', -10.5, -1, 2.2, 1.2, 0, 0.5), B('crates', 16, -8, 2.2, 1.2, 0, 0.1), B('crates', -8, -12.5, 2.2, 1.2, 0, 0), B('crates', 2.5, 12, 2.2, 1.2, 0, -0.4),
          Cc('barrels', -18.5, -1, 0.9, 0), Cc('barrels', 3.5, -14, 0.8, 0), Cc('barrels', 17, 10.5, 0.8, 0), Cc('barrels', -4, 7.5, 0.8, 0),
          B('cart', -9.5, 9.5, 3.6, 1.7, 0, 0.2, { hay: 1 }),
          // лес вокруг
          Cc('forest', -34, -20, 4, 1), Cc('forest', -38, 0, 4, 1), Cc('forest', -34, 18, 4, 1), Cc('forest', -20, 27, 4, 1), Cc('forest', 0, 27, 4, 1), Cc('forest', 14, 30, 3.5, 1),
          Cc('forest', -50, -30, 4, 1), Cc('forest', -52, 20, 4, 1), Cc('forest', -56, -2, 4, 1), Cc('forest', -6, -28, 4, 1), Cc('forest', 12, -27, 4, 1), Cc('forest', 28, -21, 4, 1),
          Cc('forest', 40, -6, 4, 1), Cc('forest', 44, 9, 3.5, 1), Cc('forest', 32, 34, 4, 1), Cc('forest', 54, 14, 4, 1), Cc('forest', 58, -16, 4, 1), Cc('forest', -26, -32, 4, 1),
          Cc('forest', 20, -36, 4, 1), Cc('forest', 50, 44, 4, 1), Cc('forest', 64, 26, 3.5, 1), Cc('forest', -40, 34, 4, 1)
        ]),
        props: [pr('barrier', 23.1, 7.3, -2.37, { up: 1 }), pr('lantern', 18.2, 11.4), pr('lantern', 22.6, 7.2), pr('lantern', -11, -4.5), pr('lantern', -12.5, 2.5), pr('lantern', 5.5, 9.5),
          pr('lantern', 4, -6.5), pr('lantern', -1, -10), pr('lantern', 13, -5.5), pr('sacks', -6, -11), pr('drums', 21, -5)]
      };
    })(),
    // гл. 2, миссия 6: хутор старосты ночью — двор за изгородью, ворота с фонарями, амбар с сеном, каменный дом, колодец, огород; дорога вьётся через лес
    s2m6: (() => {
      const Fx = 0.78, Fz = -0.62, Rx = 0.62, Rz = 0.78, CX = 62, CZ = 0, A1 = r2(Math.atan2(Rz, Rx));
      const p = (u, v) => [r2(CX + u * Rx + v * Fx), r2(CZ + u * Rz + v * Fz)], q = (u, v) => { const [x, z] = p(u, v); return { x, z }; };
      const B = (t, u, v, w, d, h, da, ex) => Object.assign({ t }, q(u, v), { w, d, a: r2(A1 + (da || 0)), h }, ex || {});
      const Cc = (t, u, v, r, h) => Object.assign({ t }, q(u, v), { r, h });
      const pr = (k, u, v, da, ex) => Object.assign({ k }, q(u, v), da == null ? {} : { a: r2(A1 + da) }, ex || {});
      const SEG = (t, th, u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0); return B(t, (u0 + u1) / 2, (v0 + v1) / 2, r2(L + 0.2), th, 1, r2(-Math.atan2(v1 - v0, u1 - u0))); };
      const fen = [], FN = (u0, v0, u1, v1) => fen.push(SEG('woodfence', 0.3, u0, v0, u1, v1));
      FN(-24, -17, 0, -19); FN(0, -19, 24, -17); FN(24, -17, 26, 0); FN(26, 0, 24, 17); FN(24, 17, 2.4, 17); FN(-2.4, 17, -24, 17); FN(-24, 17, -26, 0); FN(-26, 0, -24, -17);
      return { W: 150, H: 96, look: { ground: ['#4e5632', '#46502c', '#5a5a36'], grass: '#52602a', road: '#6e5844', decid: 1 }, softRoads: 2.6, cover: ['bags', 'crates'], dirt: 1, noDeco: 1, noFence: 1, noRouteExt: 1,
        routes: [[p(-74, 36), p(-62, 40), p(-48, 38), p(-38, 30), p(-32, 22), p(-20, 23), p(-8, 23), p(0, 21), p(0, 14), p(-1, 6)], [p(0, 21), p(14, 24), p(30, 26), p(44, 30), p(60, 34)]],   // длинная лесная дорога → ворота хутора; дорога уходит дальше вправо
        plazas: [Object.assign(q(0, 0), { r: 15 }), Object.assign(q(-40, 30), { r: 5 }), Object.assign(q(-6, -6), { r: 5 }), Object.assign(q(8, 4), { r: 5 })],   // [0] двор; волны: засада у дороги, у грузовика, у дома
        lm: Object.assign({ k: 'farm' }, q(48, -40)),
        obs: fen.concat([
          B('farmhouse', 11, -5, 13, 8, 1, 0, { stone: 1 }), B('barn', -14, -7, 9, 8, 1, 0), B('farmshed', 2, -13, 4.5, 4, 1, 0), B('truck', -3.5, -11, 7, 2.6, 1, 0.15),
          Cc('well', 8, 9, 1.6, 1), B('cart', -9, 2, 3.6, 1.7, 0, 0.15), B('crates', 3.5, -2, 2.2, 1.2, 0, 0), B('crates', -19, -1, 2.2, 1.2, 0, 0.3), B('crates', -8, -14, 2.2, 1.2, 0, 0),
          Cc('barrels', 4.5, 1.5, 0.8, 0), Cc('barrels', -19, -12, 0.9, 0), B('logs', 19, 0, 2.4, 0.5, 0, 0),
          // вдоль дороги: брошенная техника, навес, руины
          B('hayshed', -50, 28, 5, 3.4, 1, 0.3), B('carwreck', -28, 30, 4.6, 2.2, 1, 0.4), B('cart', -60, 34, 3.6, 1.7, 0, -0.3), B('ruin', 36, 38, 6, 5, 1, 0.2), B('bags', -36, 25, 3, 0.9, 0, 0.5), B('bags', -43, 34, 3, 0.9, 0, 0.9),
          B('stonewall', 22, 32, 8, 0.7, 0, 0.1), B('stonewall', -16, 30, 7, 0.7, 0, -0.1),
          // лес и сады
          Cc('orchard', -32, 6, 3.5, 1), Cc('orchard', -34, -12, 4, 1), Cc('orchard', 33, 4, 3.5, 1), Cc('orchard', 34, -14, 4, 1), Cc('orchard', 0, -27, 4, 1), Cc('orchard', -18, -27, 3.5, 1), Cc('orchard', 18, -27, 3.5, 1),
          Cc('orchard', -50, 8, 4, 1), Cc('orchard', -60, 20, 4, 1), Cc('orchard', -66, 46, 4, 1), Cc('orchard', -40, 46, 4, 1), Cc('orchard', -24, 40, 4, 1), Cc('orchard', 0, 36, 4, 1), Cc('orchard', 20, 42, 4, 1),
          Cc('orchard', 50, 20, 4, 1), Cc('orchard', 52, -6, 4, 1), Cc('orchard', 46, -30, 4, 1), Cc('orchard', 22, -42, 4, 1), Cc('orchard', -20, -42, 4, 1), Cc('orchard', -46, -26, 4, 1), Cc('orchard', 64, 46, 4, 1),
          Cc('forest', -58, -8, 4, 1), Cc('forest', 64, 6, 4, 1), Cc('forest', -4, -44, 4, 1), Cc('forest', 38, -46, 4, 1)
        ]),
        props: [pr('garden', 17, 11, 0, { w: 9, d: 7 }), pr('hay', -6, 2.5, 0.3), pr('hay', -3.6, 1.2, 0.2), pr('hay', -15, -2, 0), pr('lantern', -3, 18), pr('lantern', 3, 18),
          pr('lantern', 6, 0.6), pr('lantern', -12, -2.5), pr('lantern', -46, 31), pr('wheat', -46, -12, 0.1, { w: 18, d: 12 }), pr('sacks', -17, -11)]
      };
    })()
  };

  /* Catmull-Rom через опорные точки -> плотная ломаная (шаг ~1 м) */
  function spline(P) {
    const out = [], n = P.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(n - 1, i + 2)], L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), steps = Math.max(2, Math.ceil(L));
      for (let k = 0; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        out.push({ x: r2(f(p0[0], p1[0], p2[0], p3[0])), z: r2(f(p0[1], p1[1], p2[1], p3[1])) });
      }
    }
    const e = P[n - 1]; out.push({ x: r2(e[0]), z: r2(e[1]) });
    return out;
  }

  /* 2026-12-18 владелец: стычка 4–5 на сторону — карта шире. Поле растягивается поперёк дороги между лагерями в k раз
     (путь между лагерями прежний), рамка карты — в k раз; предметы и укрытия — своего размера */
  function widenHand(HD, k) {
    const c = { x: HD.W / 2, z: 0 }, A = HD.pvSpawn.A, E = HD.pvSpawn.E, l = Math.hypot(E.x - A.x, E.z - A.z) || 1, dx = (E.x - A.x) / l, dz = (E.z - A.z) / l;
    const c2 = { x: HD.W * k / 2, z: 0 };
    const tf = (x, z) => { const rx = x - c.x, rz = z - c.z, al = rx * dx + rz * dz, pp = (-rx * dz + rz * dx) * k; return [r2(c2.x + al * dx - pp * dz), r2(c2.z + al * dz + pp * dx)]; };
    const P = o => { if (!o || o.x == null) return o; const [x, z] = tf(o.x, o.z); return Object.assign({}, o, { x, z }); }, PA = p => tf(p[0], p[1]);
    const W = Object.assign({}, HD, { W: Math.round(HD.W * k), H: Math.round(HD.H * k), wideK: k,
      obs: (HD.obs || []).map(P), props: (HD.props || []).map(P), routes: HD.routes.map(rt => rt.map(PA)), plazas: (HD.plazas || []).map(P),
      hills: (HD.hills || []).map(P), plates: (HD.plates || []).map(P), lm: P(HD.lm), pvSpawn: { A: P(A), E: P(E) } });
    if (HD.river) W.river = Object.assign({}, HD.river, { pts: HD.river.pts.map(PA) });
    if (HD.festC) W.festC = P(HD.festC);
    return W;
  }

  /* ---------- генерация ---------- */
  function generate(spec, nA, enemies) {
    const R = rng(spec.seed | 0), reg = REGIONS[spec.region] || REGIONS[1], lay = LAYOUTS[spec.type] || LAYOUTS[1], stage = spec.region || 1, depth = spec.stage || stage;   // stage — регион (вид), depth — этап кампании (размер)
    let HD = spec.hand ? HAND[spec.hand] || null : null;   // карта, собранная вручную по картинке
    if (HD && HD.pvSpawn && spec.wide > 1) HD = widenHand(HD, Math.min(1.6, +spec.wide));   // стычка 4–5 на сторону — шире
    const sc = 1 + Math.min(0.5, (depth - 1) * 0.045);                                      // дальше по кампании — крупнее
    const W = HD ? HD.W : Math.round(lay.size[0] * sc), H = HD ? HD.H : Math.round(lay.size[1] * sc), z0 = -H / 2;
    const flip = R() < 0.5, mir = z => flip ? 1 - z : z;                                       // зеркало — ещё больше разнообразия
    const jit = () => (R() - 0.5) * 0.07;
    const toW = ([u, v], j) => [r2(u * W + (j ? jit() * W : 0)), r2(z0 + mir(v + (j ? jit() : 0)) * H)];
    const routes = HD ? HD.routes.map(rt => spline(rt)) : lay.routes.map((rt, ri) => spline(rt.map((p, i) => toW(p, i > 0 && i < rt.length - 1))));
    const P = routes[0];
    const bounds = { x0: -10, x1: W + 10, z0: z0 - 6, z1: z0 + H + 6 };
    const M = { region: spec.region, layout: lay.name, regionName: reg.name, len: P.length, path: P, routes, bounds, obs: [], spawnA: [], posts: [], deco: [], plazas: [],
      terrain: { lift: reg.lift, plates: [], hills: [] }, look: HD && HD.look ? Object.assign({}, reg, HD.look) : reg, seed: spec.seed | 0 };
    if (HD && HD.dirt) M.dirt = 1;   // грунтовка без разметки
    if (HD && HD.scrub) M.scrub = HD.scrub;
    if (HD && HD.wideK) M.wide = HD.wideK;   // 2026-12-18: осенние кусты по полю (mapview)
    if (HD && HD.backWall) M.backWall = HD.backWall;
    if (HD && HD.capPts) { M.capPts = HD.capPts; M.capSpawn = HD.capSpawn; }
    if (HD && HD.festC) M.festC = HD.festC;
    if (HD && HD.noRoad) M.noRoad = 1;   /* 2026-12-11: новогодние арены — дорожка не рисуется */
    if (HD && HD.walk) M.walk = HD.walk;   /* 2026-12-06: где можно ходить (болотная переправа — мостки, насыпи, острова) */   /* Битвы 2.0, «Узел связи»: где стоит узел (ворота) — с картинки */   /* Битвы 2.0, «Три высоты»: точки и места сторон с картинки */
    if (HD && HD.canyon) M.canyon = HD.canyon;   // рельеф-каньон: { pts (мир), hw, h, edge }   // (depth — ширина ровной полосы перед стеной; по умолчанию до края карты)   // стена-задник: перед ней за краем ровно, горы только за ней
    const dRoute = (x, z) => { let b = 1e9; for (const rt of routes) for (let i = 0; i < rt.length; i += 2) { const d = Math.hypot(rt[i].x - x, rt[i].z - z); if (d < b) b = d; } return b; };
    const at = f => P[Math.max(0, Math.min(P.length - 1, Math.round(f * (P.length - 1))))];
    const normal = i => { const a = P[Math.max(0, i - 2)], c = P[Math.min(P.length - 1, i + 2)], dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l, dx / l, dz / l]; };
    // площадки (открытые места боя) на маршруте
    const plF = HD ? HD.plazas.map(q => nearestIdx(P, q.x, q.z) / (P.length - 1)) : lay.plazas;   // доли маршрута, где площадки
    if (HD) for (const q of HD.plazas) M.plazas.push({ x: q.x, z: q.z, r: q.r });
    else for (const f of lay.plazas) { const p = at(f); M.plazas.push({ x: p.x, z: p.z, r: r2(8 + R() * 3 + depth * 0.15) }); }
    const inPlaza = (x, z, pad) => M.plazas.some(p => Math.hypot(p.x - x, p.z - z) < p.r + (pad || 0));
    const free = (o, pad) => !M.obs.some(q => Math.hypot(q.x - o.x, q.z - o.z) < radius(q) + radius(o) + (pad || 0.4) && (isRect(q) || isRect(o) ? rectsOverlap(q, o, pad || 0.4) : true));
    const put = o => { o.x = r2(o.x); o.z = r2(o.z); if (o.r != null) o.r = r2(o.r); if (o.w != null) { o.w = r2(o.w); o.d = r2(o.d); o.a = r2(o.a || 0); } o.v = (R() * 1000) | 0; M.obs.push(o); return o; };
    const clearOf = (o, gap) => { for (const rt of routes) for (let i = 0; i < rt.length; i += 2) if (dist(o, rt[i].x, rt[i].z) < gap) return false; return true; };

    // старт и волны врагов
    for (let i = 0; i < nA; i++) { const [nx, nz] = normal(4 + (i >> 1) * 2), p = P[4 + (i >> 1) * 2], s = (i % 2 ? 1.4 : -1.4); M.spawnA.push({ x: r2(p.x + nx * s), z: r2(p.z + nz * s) }); }
    const order = enemies.map((u, i) => i).sort((a, c) => (enemies[a].boss ? 1 : 0) - (enemies[c].boss ? 1 : 0) || a - c);
    /* 2026-12-12: площадки у старта игроков (ближе 18 м) — не для волн: в гл. 9–12 враги появлялись прямо в отряде */
    const S0 = P[Math.min(P.length - 1, 4)], plW = plF.filter(f => { const p = at(f); return Math.hypot(p.x - S0.x, p.z - S0.z) > 18; }), plU = plW.length ? plW : plF;
    const nw = Math.max(1, Math.min(spec.waves || 1, enemies.length, plU.length)), sizes = Array(nw).fill(1);
    for (let left = enemies.length - nw, i = nw - 1; left > 0; i = (i - 1 + nw) % nw, left--) sizes[i]++;
    const wavePl = plU.slice(-nw);   // волны — на последних площадках (последняя — самая большая)
    let k = 0;
    for (let w = 0; w < nw; w++) {
      const f = wavePl[w], i0 = Math.round(f * (P.length - 1));
      for (let j = 0; j < sizes[w]; j++, k++) {
        const i = Math.max(0, Math.min(P.length - 1, i0 + Math.floor(j / 2) * 3 - 2)), [nx, nz] = normal(i), s = (j % 2 ? 1 : -1) * (1.6 + (j >> 1) % 2 * 1.4) + (R() - 0.5);
        M.posts[order[k]] = { x: r2(P[i].x + nx * s), z: r2(P[i].z + nz * s), wave: w };
      }
    }
    // декор: старт (площадка) и финиш (ворота базы)
    const pe = P[P.length - 1], pb = P[Math.max(0, P.length - 4)];
    if (!(HD && HD.noDeco)) M.deco.push({ k: 'pad', x: r2(P[0].x - 6), z: P[0].z }, { k: 'gate', x: pe.x, z: pe.z, a: r2(Math.atan2(pe.z - pb.z, pe.x - pb.x)) });
    const nearDeco = (x, z, r) => M.deco.some(d => Math.hypot(d.x - x, d.z - z) < r + 6) || M.spawnA.some(s => Math.hypot(s.x - x, s.z - z) < r + 3) || M.posts.some(p => p && Math.hypot(p.x - x, p.z - z) < r + 2);

    // река (в «водных» регионах): поперёк карты, непроходима, не закрывает обзор; где её пересекает дорога — мост
    const RIVER = spec.river != null ? (spec.river ? 1 : 0) : ({ 1: 0.45, 2: 0.35, 4: 0.7, 6: 1, 7: 0.75, 9: 0.65 }[stage] || 0);   // spec.river — река по сюжету миссии
    M.bridges = []; M.river = null;
    if (HD ? !!HD.river : R() < RIVER) {
      const rw = stage === 6 ? 7 + R() * 2 : 4 + R() * 2.5, amp = 3 + R() * 5, ph = R() * 6;
      if (HD) M.river = Object.assign({ line: spline(HD.river.pts).filter((p, i) => i % 1 === 0), w: HD.river.w, kind: 'water' }, HD.river.src ? { src: 1 } : {});   // src — исток в карте (родник/водопад)
      const nTry = HD ? 0 : spec.river ? 80 : 12;   // река по сюжету обязательна — ищем место дольше и шире по карте
      for (let tr = 0; tr < nTry && !M.river; tr++) {
        const xc = W * (tr < 12 ? 0.3 + R() * 0.4 : 0.15 + R() * 0.7), line = [];
        for (let z = bounds.z0 - 4; z <= bounds.z1 + 4; z += 1.2) line.push({ x: r2(xc + Math.sin(z * 0.07 + ph) * amp), z: r2(z) });
        if (line.some(p => inPlaza(p.x, p.z, rw / 2 + 3) || nearDeco(p.x, p.z, rw / 2 + 1))) continue;
        M.river = { line, w: r2(rw), kind: stage === 7 ? 'ice' : stage === 9 ? 'toxic' : 'water' };
      }
      if (M.river) {
        const { line, w: rw2 } = M.river, bridged = new Set();
        for (const rt of routes) for (let i = 0; i < rt.length; i++) {
          for (let k = 0; k < line.length; k++) if (Math.hypot(line[k].x - rt[i].x, line[k].z - rt[i].z) < rw2 / 2 + 2.6) bridged.add(k);
        }
        // мосты — по группам соседних «перекрытых» точек реки
        const ks = [...bridged].sort((a, c) => a - c); let g0 = null, prev = -9;
        const flush = () => { if (g0 == null) return; const a = line[g0], c = line[prev], mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2; M.bridges.push({ x: r2(mx), z: r2(mz), len: r2(rw2 + 3), wid: r2(Math.hypot(c.x - a.x, c.z - a.z) + 1.5), a: r2(Math.atan2(c.z - a.z, c.x - a.x)) }); };
        for (const kk of ks) { if (kk !== prev + 1) { flush(); g0 = kk; } prev = kk; } flush();
        for (let k = 0; k < line.length; k++) if (!bridged.has(k)) put({ x: line[k].x, z: line[k].z, r: rw2 / 2, h: -1, t: 'water' });
        // настил: вдоль дороги (косой мост длиннее), центр на дороге; вода по бокам настила — непроходима (сетка малых кругов)
        const rD = (x, z) => { let b = 1e9; for (const p of line) { const d = Math.hypot(p.x - x, p.z - z); if (d < b) b = d; } return b; };
        for (const bb of M.bridges) {
          let cx = bb.x, cz = bb.z, ux = -Math.sin(bb.a), uz = Math.cos(bb.a), best = 4;
          for (const rt of routes) for (let i = 1; i < rt.length - 1; i++) { const d = Math.hypot(rt[i].x - bb.x, rt[i].z - bb.z);
            if (d < best) { best = d; cx = rt[i].x; cz = rt[i].z; const dx = rt[i + 1].x - rt[i - 1].x, dz = rt[i + 1].z - rt[i - 1].z, l = Math.hypot(dx, dz) || 1; ux = dx / l; uz = dz / l; } }
          const sinT = Math.max(0.5, Math.abs(ux * Math.sin(bb.a) - uz * Math.cos(bb.a))), span = (rw2 + 3) / sinT, half = span / 2 + 2;
          const ww = sinT > 0.9 ? Math.max(2.6, Math.min(3.4, (bb.wid - rw2 + 1) / 2)) : 3.1;
          Object.assign(bb, { cx: r2(cx), cz: r2(cz), ux: +ux.toFixed(4), uz: +uz.toFixed(4), half: r2(half), span: r2(span), ww: r2(ww) });
          // перила над водой (+1.2 м на берег): с моста не сойти вбок в реку (только движение; стрелять через перила можно)
          // секциями по 1.5 м; где дорога на изгибе пересекает линию перил — секции нет
          const RLh = (span + 2.4) / 2, nSec = Math.ceil(2 * RLh / 1.5), sl = 2 * RLh / nSec;
          for (const s of [-1, 1]) for (let k = 0; k < nSec; k++) {
            const u = -RLh + sl * (k + 0.5), x = cx + ux * u - uz * s * (ww + 0.1), z = cz + uz * u + ux * s * (ww + 0.1);
            if (routes.some(rt => rt.some(p => Math.hypot(p.x - x, p.z - z) < 2.4))) continue;
            M.obs.push({ x: r2(x), z: r2(z), w: r2(sl + 0.05), d: 0.3, a: r2(Math.atan2(uz, ux)), h: -1, t: 'rail', v: 0 });
          }
          for (let u = -half - 3; u <= half + 3; u += 1) for (const s of [-1, 1]) for (let k = 0; k < 9; k++) {
            const v = s * (ww + 0.75 + k), x = cx + ux * u - uz * v, z = cz + uz * u + ux * v;
            if (rD(x, z) > rw2 / 2 + 0.3) continue;
            if (routes.some(rt => rt.some(p => Math.hypot(p.x - x, p.z - z) < 2.9))) continue;   // дорога на изгибе у моста остаётся проходимой
            if (M.obs.some(o => o.t === 'water' && Math.hypot(o.x - x, o.z - z) < o.r - 0.4)) continue;
            M.obs.push({ x: r2(x), z: r2(z), r: 0.75, h: -1, t: 'water', v: 0 });   // без R(): остальная карта не меняется
          }
        }
      }
    }
    // ориентир миссии (уникальное крупное сооружение)
    const LM = { 1: ['watertower', 'church', 'checkpoint'], 2: ['crane', 'chimney', 'silo'], 3: ['arch', 'derrick', 'fort'], 4: ['radar', 'bunker', 'tower'], 5: ['scrapmount', 'crane', 'hangar'], 6: ['dam', 'pylon', 'turbine'],
      7: ['station', 'radar', 'bridge'], 8: ['skyscraper', 'overpass', 'mall'], 9: ['reactor', 'tankfarm', 'chimney'], 10: ['hangar', 'tower', 'plane'], 11: ['volcano', 'fortress', 'minehead'], 12: ['citadel', 'monument', 'palace'] }[stage] || ['tower'];
    const lmPick = LM[(spec.type - 1 + Math.floor(R() * 3)) % LM.length], lmType = spec.lm || lmPick;   // spec.lm — ориентир по сюжету миссии
    let lm = HD ? null : lay.landmark ? toW(lay.landmark) : null;
    if (HD) M.landmark = { k: HD.lm.k, x: HD.lm.x, z: HD.lm.z };
    if (!lm && !HD) { const p = M.plazas[Math.min(M.plazas.length - 1, 1)] || at(0.5); const [nx, nz] = normal(Math.round(0.5 * P.length)); lm = [p.x + nx * (p.r + 9), p.z + nz * (p.r + 9)]; }
    // ориентир ставится там, где он не перекрывает дорогу (несколько попыток вокруг выбранной точки)
    for (let tr = 0; tr < (HD ? 0 : 24); tr++) {
      const ang = tr * 2.4, rr = tr ? 4 + tr * 1.5 : 0, o = { x: lm[0] + Math.cos(ang) * rr, z: lm[1] + Math.sin(ang) * rr, w: 12 + stage * 0.4, d: 10, a: R() * Math.PI, h: 1, t: 'landmark', lm: lmType };
      if (clearOf(o, 4) && !inPlaza(o.x, o.z, 7) && o.x > bounds.x0 + 8 && o.x < bounds.x1 - 8 && o.z > bounds.z0 + 8 && o.z < bounds.z1 - 8) { put(o); M.landmark = { k: lmType, x: o.x, z: o.z }; break; }
    }
    if (!M.landmark && !HD) {   // запасной вариант: ближайшее к задуманному свободное место по всей карте (у каждой миссии должен быть ориентир)
      let best = null, bd = 1e9;
      for (let x = bounds.x0 + 8; x <= bounds.x1 - 8; x += 3) for (let z = bounds.z0 + 8; z <= bounds.z1 - 8; z += 3) for (const a of [0, Math.PI / 2]) {
        const o = { x, z, w: 12 + stage * 0.4, d: 10, a, h: 1, t: 'landmark', lm: lmType }, d = Math.hypot(x - lm[0], z - lm[1]);
        if (d < bd && clearOf(o, 3.6) && !inPlaza(x, z, 7) && !nearDeco(x, z, 8) && free(o, 0.5)) { bd = d; best = o; } }
      if (best) { put(best); M.landmark = { k: lmType, x: best.x, z: best.z }; }
    }
    // центральный блок для «обхода»: массив, который нельзя простреливать насквозь
    if (lay.block) { const [bx, bz] = toW(lay.block); for (let i = 0; i < 6; i++) { const o = { x: bx + (R() - 0.5) * 14, z: bz + (R() - 0.5) * 10, w: 9 + R() * 6, d: 6 + R() * 4, a: R() * 3, h: 1, t: pickKit(reg, R) }; if (clearOf(o, 3.6) && free(o)) put(o); } }
    // укреплённая позиция: стены с воротами у финиша
    if (lay.fort && !HD) {   // на ручных картах укрепления — только с картинки
      const i0 = Math.round(lay.fort * (P.length - 1)), [nx, nz, tx, tz] = normal(i0), c = P[i0];
      for (const s of [-1, 1]) for (let q = 0; q < 3; q++) { const off = s * (4 + q * 5); const o = { x: c.x + nx * off, z: c.z + nz * off, w: 4.6, d: 1, a: Math.atan2(nz, nx), h: 1, t: 'wall' }; if (free(o, 0.2)) put(o); }
      for (const s of [-1, 1]) { const o = { x: c.x + nx * s * 2.6 - tx * 1.5, z: c.z + nz * s * 2.6 - tz * 1.5, r: 0.8, h: 0, t: 'bags' }; if (free(o, 0.2)) put(o); }
    }
    // овраги / разломы / каналы / траншеи — непроходимы (как вода: не закрывают линию огня), делят карту на зоны.
    // Ставятся до заполнения карты крупными объектами (те обходят их), вдали от площадок и постов; дорога может идти вдоль кромки.
    // Отдельный генератор случайных чисел: остальная раскладка карты от оврагов не меняется.
    M.relief = { amp: HD && HD.relief != null ? HD.relief : RELIEF[stage] || 1, seed: (spec.seed | 0) % 1000 };   // HD.relief — свой перепад (болото: почти плоско)
    M.ravines = [];
    const RV = HD ? null : RAVINE[stage];
    if (RV) {
      const Rv = rng(((spec.seed | 0) * 31 + 977) | 0), [kind, n0, n1, rw, dep] = RV, want = n0 + Math.floor(Rv() * (n1 - n0 + 1));
      for (let tr = 0; tr < 260 && M.ravines.length < want; tr++) {
        const w = rw * (0.85 + Rv() * 0.3), hw = w / 2, len = kind === 'sinkhole' ? 6 + Rv() * 9 : 18 + Rv() * 26, cand = [];
        let x = bounds.x0 + 8 + Rv() * (bounds.x1 - bounds.x0 - 16), z = bounds.z0 + 8 + Rv() * (bounds.z1 - bounds.z0 - 16), a = Rv() * 6.283;
        for (let s = 0; s <= len; s += 1.2) { cand.push({ x: r2(x), z: r2(z) }); a += (Rv() - 0.5) * 0.3; x += Math.cos(a) * 1.2; z += Math.sin(a) * 1.2; }
        const bad = p => p.x < bounds.x0 + 4 || p.x > bounds.x1 - 4 || p.z < bounds.z0 + 4 || p.z > bounds.z1 - 4 || dRoute(p.x, p.z) < hw + 3.5 || inPlaza(p.x, p.z, hw + 4) || nearDeco(p.x, p.z, hw + 1)
          || M.obs.some(o => o.t !== 'water' && o.t !== 'rail' && dist(o, p.x, p.z) < hw + 1.5)
          || (M.river && M.river.line.some(q => Math.hypot(q.x - p.x, q.z - p.z) < M.river.w / 2 + hw + 5))
          || M.ravines.some(rv => rv.line.some(q => Math.hypot(q.x - p.x, q.z - p.z) < rv.w / 2 + hw + 5));
        // самый длинный свободный участок пробной линии (не короче 9 м)
        let line = [], cur = [];
        for (const p of cand) { if (bad(p)) { if (cur.length > line.length) line = cur; cur = []; } else cur.push(p); }
        if (cur.length > line.length) line = cur;
        if (line.length < (kind === 'sinkhole' ? 5 : 8)) continue;
        M.ravines.push({ line, w: r2(w), depth: r2(dep * (0.85 + Rv() * 0.3)), kind });
        for (const p of line) M.obs.push({ x: p.x, z: p.z, r: r2(hw), h: -1, t: 'ravine', v: 0 });
      }
    }
    // тоннель: основная дорога проходит сквозь скальный массив (по бокам — непроходимые скалы, закрывают обзор).
    // Узкое место на маршруте; ставится на почти прямом участке вдали от площадок, постов, моста, оврагов и других дорог.
    M.tunnels = [];
    const TUN = HD ? null : { 3: ['rock', 0.5], 4: ['rock', 0.45], 6: ['tech', 0.7], 7: ['snow', 0.6], 8: ['under', 0.5], 11: ['mine', 0.6], 12: ['under', 0.5] }[stage];
    if (TUN) {
      const Rt = rng(((spec.seed | 0) * 13 + 7717) | 0);
      if (Rt() < TUN[1]) for (let tr = 0; tr < 120; tr++) {
        const n = 10 + Math.floor(Rt() * 5), i0 = Math.floor(P.length * (0.15 + Rt() * 0.7)), i1 = i0 + n; if (i1 >= P.length - 3) continue;
        const A = P[i0], Bq = P[i1], dx = Bq.x - A.x, dz = Bq.z - A.z, len = Math.hypot(dx, dz); if (len < n * 0.75) continue;   // почти прямо
        const ux = dx / len, uz = dz / len, cx = (A.x + Bq.x) / 2, cz = (A.z + Bq.z) / 2;
        let ok = true;
        for (let k = i0; k <= i1 && ok; k++) { const p = P[k], off = Math.abs(-(p.x - cx) * uz + (p.z - cz) * ux); if (off > 1.6 || inPlaza(p.x, p.z, 6) || nearDeco(p.x, p.z, 6) || M.posts.some(q => q && Math.hypot(q.x - p.x, q.z - p.z) < 11)) ok = false; }
        if (!ok) continue;
        const fw = tr < 60 ? 7 + Rt() * 3 : 4.5 + Rt() * 1.5, inner = 3.3, flanks = [-1, 1].map(s => ({ x: cx - uz * s * (inner + fw / 2), z: cz + ux * s * (inner + fw / 2), w: len + 2, d: fw, a: Math.atan2(uz, ux), h: 1, t: 'tunnelrock' }));
        // другие дороги, вода, овраги и объекты не должны попадать под скалы
        const others = routes.filter(rt => rt !== P);
        if (flanks.some(o => !free(o, 0.6) || others.some(rt => rt.some(p => dist(o, p.x, p.z) < 3)) || P.some((p, k) => (k < i0 - 2 || k > i1 + 2) && dist(o, p.x, p.z) < 3)
          || o.x < bounds.x0 + 2 || o.x > bounds.x1 - 2 || o.z < bounds.z0 + 2 || o.z > bounds.z1 - 2)) continue;
        for (const o of flanks) M.obs.push({ x: r2(o.x), z: r2(o.z), w: r2(o.w), d: r2(o.d), a: r2(o.a), h: 1, t: 'tunnelrock', v: (Rt() * 1000) | 0 });
        M.tunnels.push({ x: r2(cx), z: r2(cz), ux: +ux.toFixed(4), uz: +uz.toFixed(4), len: r2(len), inner, fw: r2(fw), kind: TUN[0] });
        break;
      }
    }
    // крупные препятствия набора региона — всё вне коридоров и площадок; волны отделены стенами из объектов
    const CORR = 4.2 + R() * 1.2, step = 5.5;
    const cand = [];
    for (let x = bounds.x0 + 4; x < bounds.x1 - 3; x += step) for (let z = bounds.z0 + 4; z < bounds.z1 - 3; z += step) cand.push([x + (R() - 0.5) * 2.4, z + (R() - 0.5) * 2.4]);
    for (let i = cand.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; const q = cand[i]; cand[i] = cand[j]; cand[j] = q; }   // порядок — случайный (детерминированно)
    if (HD) {   // ручная карта: объекты с картинки + заборы секциями
      for (const o of HD.obs) put(Object.assign({}, o));
      for (const [[ax, az], [bx, bz]] of HD.fences || []) { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 3)), a = Math.atan2(bz - az, bx - ax);
        for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; M.obs.push({ x: r2(ax + (bx - ax) * t), z: r2(az + (bz - az) * t), w: r2(L / n + 0.05), d: 0.3, a: r2(a), h: -1, t: 'fence', v: k }); } }
      for (const [[ax, az], [bx, bz]] of HD.walls || []) { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 3)), a = Math.atan2(bz - az, bx - ax);   // частокол: глухой (h=1)
        for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; M.obs.push({ x: r2(ax + (bx - ax) * t), z: r2(az + (bz - az) * t), w: r2(L / n + 0.05), d: 0.35, a: r2(a), h: 1, t: 'palisade', v: k }); } }
      if (HD.mount) M.mount = HD.mount;
      if (HD.rocky) M.rocky = 1;
      if (HD.bridge) M.bridgeStyle = HD.bridge;
      if (HD.plateau) M.terrain.base = HD.plateau;
      if (HD.noFence) M.noFence = 1;
      if (HD.drives) M.drives = HD.drives.map(d => ({ w: d.w, kind: d.kind, pts: d.pts.map(([x, z]) => ({ x, z })) }));   // асфальтовые съезды (вид)
      if (HD.noRouteExt) M.noRouteExt = 1;
      if (HD.softRoads) M.softRoads = HD.softRoads;   // грунтовые дороги рельефом (без полосы-сетки)   // дороги не продолжаются за край
      if (HD.hwy) M.hwy = { w: HD.hwy.w, pts: HD.hwy.pts.map(([x, z]) => ({ x, z })) };   // шоссе с разметкой (только вид; путь — по routes)   // без сетки-рабицы по краям (регион её ставит)   // вся карта — плато: дороги и мост на одном уровне, река в каньоне
      if (HD.river && HD.river.rapid && M.river) M.river.rapid = 1;   // бурная река (только вид)   // вид моста по картинке (арочный)
      for (const ln of HD.ditches || []) {   // противотанковый ров: широкий земляной ров с отвалом, непроходим
        const line = []; for (let i = 0; i < ln.length - 1; i++) { const [ax, az] = ln[i], [bx, bz] = ln[i + 1], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(L / 1.2)); for (let j = 0; j < k; j++) line.push({ x: r2(ax + (bx - ax) * j / k), z: r2(az + (bz - az) * j / k) }); }
        const [lx, lz] = ln[ln.length - 1]; line.push({ x: lx, z: lz });
        (M.ravines = M.ravines || []).push({ line, w: 3.4, depth: 2.0, kind: 'atditch' }); for (const pt of line) M.obs.push({ x: pt.x, z: pt.z, r: 1.7, h: -1, t: 'ravine', v: 0 }); }
      for (const ln of HD.trenches || []) {   // окопы: ров kind 'trench' по ломаной (шаг ~1.2 м), непроходим
        const line = []; for (let i = 1; i < ln.length; i++) { const [ax, az] = ln[i - 1], [bx, bz] = ln[i], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(L / 1.2)); for (let j = i === 1 ? 0 : 1; j <= k; j++) line.push({ x: r2(ax + (bx - ax) * j / k), z: r2(az + (bz - az) * j / k) }); }
        M.ravines.push({ line, w: 2.4, depth: 1.7, kind: 'trench' }); for (const pt of line) M.obs.push({ x: pt.x, z: pt.z, r: 1.2, h: -1, t: 'ravine', v: 0 }); }
      // висячие мосты (spans) и пропасти (chasms): настил идёт в M.bridges (высота — по краям), по бокам моста — перила-препятствия
      const spanG = S => { const [ax, az] = S.a, [bx, bz] = S.b, L = Math.hypot(bx - ax, bz - az); return { ax, az, L, ux: (bx - ax) / L, uz: (bz - az) / L, ww: S.ww || 1.5 }; };
      for (const S of HD.spans || []) { const g = spanG(S), cx = r2(g.ax + g.ux * g.L / 2), cz = r2(g.az + g.uz * g.L / 2);
        (M.bridges = M.bridges || []).push({ x: cx, z: cz, cx, cz, ux: +g.ux.toFixed(4), uz: +g.uz.toFixed(4), half: r2(g.L / 2), span: r2(g.L - 4), ww: g.ww, st: S.st || 'rope', len: r2(g.L), wid: r2(g.ww * 2), a: r2(Math.atan2(g.uz, g.ux)) });
        const RL = g.L - 1, nSec = Math.ceil(RL / 1.5), sl = RL / nSec;
        for (const s of [-1, 1]) for (let k = 0; k < nSec; k++) { const u = -RL / 2 + sl * (k + 0.5), x = cx + g.ux * u - g.uz * s * (g.ww + 0.1), z = cz + g.uz * u + g.ux * s * (g.ww + 0.1);
          M.obs.push({ x: r2(x), z: r2(z), w: r2(sl + 0.05), d: 0.3, a: r2(Math.atan2(g.uz, g.ux)), h: -1, t: 'rail', v: 0 }); } }
      const onSpan = (x, z, m) => (HD.spans || []).some(S => { const g = spanG(S), a = (x - g.ax) * g.ux + (z - g.az) * g.uz, b = Math.abs(-(x - g.ax) * g.uz + (z - g.az) * g.ux); return a > -m && a < g.L + m && b < g.ww + m; });
      for (const CQ of HD.chasms || []) {   // пропасть: ров kind 'gorge' глубиной depth; у мостов — сетка мелких кругов (настил свободен)
        const line = []; for (let i = 1; i < CQ.pts.length; i++) { const [ax, az] = CQ.pts[i - 1], [bx, bz] = CQ.pts[i], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(L / 1.2)); for (let j = i === 1 ? 0 : 1; j <= k; j++) line.push({ x: r2(ax + (bx - ax) * j / k), z: r2(az + (bz - az) * j / k) }); }
        const RR = CQ.w / 2 + (CQ.rim ? CQ.rim - 0.5 : 0); M.ravines.push(Object.assign({ line, w: CQ.w, depth: CQ.depth, kind: CQ.kind || 'gorge', mist: CQ.mist ? 1 : 0, rim: CQ.rim || 0 }, CQ.glow ? { glow: 1 } : {}));
        for (let i = 0; i < line.length; i++) { const pt = line[i];
          const near = (HD.spans || []).some(S => Math.hypot((S.a[0] + S.b[0]) / 2 - pt.x, (S.a[1] + S.b[1]) / 2 - pt.z) < RR + 7);
          if (!near) { M.obs.push({ x: pt.x, z: pt.z, r: r2(RR), h: -1, t: 'ravine', v: 0 }); continue; }
          const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
          for (let o = -RR + 0.6; o <= RR - 0.5; o += 1.2) { const x = pt.x + nx * o, z = pt.z + nz * o; if (!onSpan(x, z, 0.5)) M.obs.push({ x: r2(x), z: r2(z), r: 0.9, h: -1, t: 'ravine', v: 0 }); } } }
      if (HD.hills) M.terrain.hills = HD.hills.map(o => Object.assign({}, o));   // ручной рельеф: гряды и уступы
      if (HD.plates) M.terrain.plates = HD.plates.map(o => Object.assign({}, o));
      if (HD.dykes) M.terrain.dykes = HD.dykes;   // насыпи над низиной (болото): поднимают землю к маршрутам, островам и берегам
      if (HD.gate) { const G = HD.gate; M.obs.push(Object.assign({ x: G.x, z: G.z, w: G.w, d: 0.4, a: G.a, h: 1, t: 'gate', v: 1 }, G.st ? { st: G.st } : {})); M.gate = { x: G.x, z: G.z, a: G.a, w: G.w }; }   // ворота ломают выстрелами (core: боец fx 'gate')
      M.props = HD.props || [];
      if (HD.pvSpawn) { const ring = (c0, n, o0) => Array.from({ length: n }, (_, i) => { const a = i / Math.max(1, n) * Math.PI * 2 + o0; return { x: r2(c0.x + Math.cos(a) * 2), z: r2(c0.z + Math.sin(a) * 2) }; });
        M.spawnA = ring(HD.pvSpawn.A, Math.max(6, M.spawnA.length), 0); M.posts = ring(HD.pvSpawn.E, M.posts.length, Math.PI).map(p => Object.assign(p, { wave: 0 })); M.pvSym = 1; }   /* Битвы 2.0: места сторон с картинки */
      // старт и посты врагов не должны оказаться внутри объектов
      for (const p of M.spawnA.concat(M.posts.filter(Boolean))) for (const o of M.obs) { const q = pushOut(o, p.x, p.z, 0.7); if (q) { p.x = r2(q[0]); p.z = r2(q[1]); } }
    }
    if (!HD) for (const [x, z] of cand) {
      const t = pickKit(reg, R), o = shapeOf(t, x, z, R, stage); if (!o) continue;
      if (nearDeco(x, z, radius(o)) || inPlaza(x, z, radius(o) + 1) || !clearOf(o, CORR) || !free(o, 0.6)) {
        // не влезло крупное — пробуем поменьше того же типа
        const o2 = shapeOf(t, x, z, R, stage, true); if (!o2 || nearDeco(x, z, radius(o2)) || inPlaza(x, z, radius(o2) + 1) || !clearOf(o2, CORR) || !free(o2, 0.5)) continue; put(o2); continue;
      }
      put(o);
    }
    // волны не должны простреливать друг друга: если между их позициями прямая видимость — ставим экран (вне дороги)
    const firstOf = w => M.posts.find(p => p && p.wave === w), seesAny = (a, c) => !M.obs.some(o => o.h > 0 && hitsSeg(o, a.x, a.z, c.x, c.z, -0.2));
    if (!HD) for (let w1 = 0; w1 < nw; w1++) for (let w2 = w1 + 1; w2 < nw; w2++) {
      for (let pass = 0; pass < 4; pass++) {
        const A = firstOf(w1), Bp = firstOf(w2); if (!A || !Bp || !seesAny(A, Bp)) break;
        let done = false;
        for (let tt = 0.5, k2 = 0; k2 < 18 && !done; k2++, tt = 0.5 + (k2 % 2 ? 1 : -1) * Math.ceil(k2 / 2) * 0.04) {
          const x = A.x + (Bp.x - A.x) * tt, z = A.z + (Bp.z - A.z) * tt;
          for (const t of [pickKit(reg, R), 'cont', 'warehouse']) { const o = shapeOf(t, x, z, R, stage); o.a = Math.atan2(Bp.z - A.z, Bp.x - A.x) + Math.PI / 2;
            if (!inPlaza(x, z, 2) && clearOf(o, k2 < 9 ? 3.4 : 2.7) && free(o, 0.4) && !nearDeco(x, z, radius(o))) { put(o); done = true; break; } }
          // по линии не вышло — пробуем сбоку от неё (экран частично перекрывает прямую видимость)
          for (let sd = -1; sd <= 1 && !done; sd += 2) for (let off = 3; off <= 9 && !done; off += 3) {
            const dx = Bp.x - A.x, dz = Bp.z - A.z, l = Math.hypot(dx, dz) || 1, x = (A.x + Bp.x) / 2 - dz / l * off * sd, z = (A.z + Bp.z) / 2 + dx / l * off * sd;
            const o = shapeOf('cont', x, z, R, stage); o.w = 12.2; o.a = Math.atan2(dz, dx); if (!inPlaza(x, z, 2) && clearOf(o, 2.7) && free(o, 0.4) && !nearDeco(x, z, radius(o)) && hitsSeg(o, A.x, A.z, Bp.x, Bp.z, 0)) { put(o); done = true; }
          }
        }
        if (!done) break;
      }
    }
    // низкие укрытия вдоль маршрутов и на площадках
    if (!HD) for (const rt of routes) for (let i = 10; i < rt.length - 6; i += 8 + ((R() * 7) | 0)) {
      const a = rt[Math.max(0, i - 2)], c = rt[Math.min(rt.length - 1, i + 2)], dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1, s = (R() < 0.5 ? -1 : 1) * (2.6 + R() * 1.2);
      const CV = (HD && HD.cover) || reg.cover, t = CV[(R() * CV.length) | 0], o = coverOf(t, rt[i].x - dz / l * s, rt[i].z + dx / l * s, Math.atan2(dz, dx), R);
      if (!nearDeco(o.x, o.z, 1) && free(o, 0.3)) put(o);
    }
    if (!HD) for (const p of M.plazas) for (let q = 0; q < 3; q++) { const a = R() * 6.28, d = p.r * (0.45 + R() * 0.4), t = reg.cover[(R() * reg.cover.length) | 0], o = coverOf(t, p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, a + 1.57, R); if (!nearDeco(o.x, o.z, 1) && free(o, 0.3) && dRoute(o.x, o.z) > 1.8) put(o); }
    // укрытия у позиций врагов (со стороны, откуда придёт отряд)
    if (!(HD && (HD.capPts || HD.pvSpawn || HD.noPostCover))) for (const p of M.posts) if (p && R() < 0.75) {   /* «Три высоты»: карта симметрична — без случайных укрытий */ const i = nearestIdx(P, p.x, p.z), a = P[Math.max(0, i - 3)], dx = a.x - P[i].x, dz = a.z - P[i].z, l = Math.hypot(dx, dz) || 1; const o = coverOf(((HD && HD.cover) || reg.cover)[0], p.x + dx / l * 1.6, p.z + dz / l * 1.6, Math.atan2(dz, dx) + 1.57, R); if (free(o, 0.2) && (!HD || dRoute(o.x, o.z) > 2.2)) put(o); }
    // гнёзда крыс: небольшие свалки у дороги на перегонах между волнами (подальше от постов); нора — к дороге.
    // Свой генератор случайных чисел — остальная карта не меняется.
    M.nests = [];
    if (spec.rats && !(HD && HD.noRats)) {
      const Rn = rng(((spec.seed | 0) * 17 + 4243) | 0), want = [2, 3, 2, 3, 3, 4][(spec.type || 1) - 1] || 2;
      for (let k = 0; k < want; k++) {
        const f0 = 0.12 + (k + 0.5) / want * 0.8;
        for (let tr = 0; tr < 50; tr++) {
          const i = Math.max(5, Math.min(P.length - 6, Math.round((f0 + (Rn() - 0.5) * (0.12 + tr * 0.01)) * (P.length - 1))));
          const [nx, nz] = normal(i), s = Rn() < 0.5 ? -1 : 1, off = 5.4 + Rn() * 2.4, x = P[i].x + nx * s * off, z = P[i].z + nz * s * off;
          const o = { x, z, w: 2.8, d: 2.4, a: Math.atan2(-nz * s, -nx * s), h: 0, t: 'nest' };
          if (x < bounds.x0 + 3 || x > bounds.x1 - 3 || z < bounds.z0 + 3 || z > bounds.z1 - 3) continue;
          if (inPlaza(x, z, 6) || nearDeco(x, z, 3) || M.posts.some(p => p && Math.hypot(p.x - x, p.z - z) < 12) || !clearOf(o, 3.2) || !free(o, 0.4) || M.nests.some(q => Math.hypot(q.x - x, q.z - z) < 20)) continue;
          M.obs.push({ x: r2(x), z: r2(z), w: 2.8, d: 2.4, a: r2(o.a), h: 0, t: 'nest', v: (Rn() * 1000) | 0 });
          M.nests.push({ x: r2(x), z: r2(z), hx: r2(x - nx * s * 2.2), hz: r2(z - nz * s * 2.2), n: 5 + Math.floor(Rn() * 6) });
          break;
        }
      }
    }
    /* 2026-12-18 владелец (пожелание игроков): дуэль/стычка — бойцы на виду. Высокие постройки, деревья и всё, что закрывает обзор,
       только по краям карты (дальше 14 м от дороги); у дороги — лишь низкие укрытия (мешки, блоки, ящики) */
    if (spec.open) M.obs = M.obs.filter(o => o.h !== 1 || dRoute(o.x, o.z) > 14);
    // рельеф (вид): платформы/насыпи/холмы под темой региона — только вне маршрутов
    terrain(M, R, reg, dRoute, !!HD);
    M.weather = weatherOf(spec, reg, R);
    // стена «Железный раскол» за дальним краем карты (только вид: за границей боя, на правила не влияет)
    if (spec.divide) M.divide = { x: r2(bounds.x1 + 22), z0: r2(bounds.z0 - 90), z1: r2(bounds.z1 + 90), h: 34 };
    return M;
  }
  function nearestIdx(P, x, z) { let b = 0, bd = 1e9; for (let i = 0; i < P.length; i++) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < bd) { bd = d; b = i; } } return b; }
  function rectsOverlap(a, b, pad) {   // грубо: по углам прямоугольников и центрам
    const pts = o => isRect(o) ? [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([u, v]) => world(o, u * o.w / 2, v * o.d / 2)) : [[o.x, o.z]];
    for (const [x, z] of pts(a)) if (dist(b, x, z) < (isRect(a) ? pad : a.r + pad)) return true;
    for (const [x, z] of pts(b)) if (dist(a, x, z) < (isRect(b) ? pad : b.r + pad)) return true;
    return false;
  }
  function pickKit(reg, R) { const tot = reg.kit.reduce((s, k) => s + k[0], 0); let u = R() * tot; for (const [w, t] of reg.kit) { if ((u -= w) < 0) return t; } return reg.kit[0][1]; }
  /* размеры крупных объектов (в метрах) — они и есть тактическая геометрия */
  function shapeOf(t, x, z, R, stage, small) {
    const a = (R() * 4 | 0) * Math.PI / 2 + (R() - 0.5) * 0.25, k = small ? 0.6 : 1;
    switch (t) {
      case 'cont': return { x, z, w: 6.1 * (small ? 1 : 1 + (R() < 0.4 ? 1 : 0)), d: 2.44 * (small ? 1 : 1 + (R() * 2 | 0)), a, h: 1, t: 'cont', s: 1 + (R() * 3 | 0) };   // штабель / ряд контейнеров
      case 'warehouse': return { x, z, w: 16 * k, d: 11 * k, a, h: 1, t: 'warehouse' };
      case 'wagons': return { x, z, w: 13.5 * (small ? 1 : 2), d: 3.1, a: (R() < 0.5 ? 0 : Math.PI / 2), h: 1, t: 'wagons' };
      case 'tanks': return { x, z, r: (small ? 2.4 : 3.4 + R() * 1.5), h: 1, t: 'tank' };
      case 'pipes': return { x, z, w: 12 * k, d: 3, a, h: 1, t: 'pipes' };
      case 'house': return { x, z, w: 10 * k, d: 8 * k, a, h: 1, t: 'house' };
      case 'garage': return { x, z, w: 8 * k, d: 5, a, h: 1, t: 'garage' };
      case 'cars': return { x, z, w: 4.4, d: 2, a: R() * 3, h: 1, t: 'carwreck' };
      case 'trees': case 'forest': case 'snowforest': return { x, z, r: (small ? 2.6 : 4 + R() * 2.5), h: 1, t: t === 'snowforest' ? 'snowforest' : 'forest' };
      case 'cliff': case 'icecliff': case 'lavarock': return { x, z, r: (small ? 3 : 4.5 + R() * 3), h: 1, t };
      case 'ruin': return { x, z, w: 11 * k, d: 9 * k, a, h: 1, t: 'ruin' };
      case 'derrick': return { x, z, r: 3.2, h: 1, t: 'derrick' };
      case 'bunker': return { x, z, w: 9 * k, d: 7 * k, a, h: 1, t: 'bunker' };
      case 'tower': return { x, z, w: 13 * k, d: 11 * k, a, h: 1, t: 'tower' };
      case 'scrap': return { x, z, r: (small ? 3 : 4.5 + R() * 2.5), h: 1, t: 'scrap' };
      case 'carstack': return { x, z, w: 9 * k, d: 4.5, a, h: 1, t: 'carstack' };
      case 'hangar': return { x, z, w: 22 * k, d: 16 * k, a, h: 1, t: 'hangar' };
      case 'substation': return { x, z, w: 12 * k, d: 9 * k, a, h: 1, t: 'substation' };
      case 'pylon': return { x, z, r: 2.6, h: 1, t: 'pylon' };
      case 'building': case 'gov': return { x, z, w: 14 * k, d: 11 * k, a, h: 1, t: t === 'gov' ? 'gov' : 'building' };
      case 'hut': return { x, z, w: 7 * k, d: 6 * k, a, h: 1, t: 'hut' };
      case 'plane': return { x, z, w: 16, d: 14, a, h: 1, t: 'plane' };
      case 'fortress': return { x, z, w: 15 * k, d: 3, a, h: 1, t: 'wall' };
      case 'mine': return { x, z, w: 8, d: 8, a, h: 1, t: 'bunker' };
      case 'monument': return { x, z, r: 4, h: 1, t: 'monument' };
      default: return { x, z, r: 3, h: 1, t: 'cliff' };
    }
  }
  function coverOf(t, x, z, a, R) {
    switch (t) {
      case 'car': return { x, z, w: 4.2, d: 1.9, a: a + (R() - 0.5) * 0.6, h: 0, t: 'car' };
      case 'crates': return { x, z, w: 2.2, d: 1.2, a, h: 0, t: 'crates' };
      case 'barrels': return { x, z, r: 0.9, h: 0, t: 'barrels' };
      case 'tires': return { x, z, r: 0.9, h: 0, t: 'tires' };
      case 'logs': return { x, z, w: 3, d: 0.9, a, h: 0, t: 'logs' };
      case 'rocks': return { x, z, r: 1, h: 0, t: 'rocks' };
      case 'bags': return { x, z, w: 2.4, d: 0.8, a, h: 0, t: 'bags' };
      default: return { x, z, w: 2.4, d: 0.7, a, h: 0, t: 'block' };
    }
  }
  /* общий перепад высот по региону (м): город и аэродром почти ровные, пустыня, горы и вулкан — холмистые */
  const RELIEF = { 1: 1.5, 2: 0.6, 3: 2.6, 4: 2.0, 5: 1.4, 6: 2.4, 7: 2.2, 8: 0.35, 9: 0.7, 10: 0.45, 11: 2.8, 12: 0.4 };
  /* разрезы рельефа по региону: [вид, мин, макс штук, ширина м, глубина м] */
  const RAVINE = { 1: ['gully', 1, 2, 4, 2.2], 2: ['ditch', 1, 1, 3.4, 1.8], 3: ['canyon', 2, 3, 7, 4.8], 4: ['gully', 2, 2, 4.5, 2.6], 5: ['gully', 1, 2, 4, 2.2],
    6: ['gorge', 2, 2, 6, 4.4], 7: ['crevasse', 2, 2, 4, 3.6], 8: ['sinkhole', 2, 3, 6, 3.2], 9: ['canal', 1, 2, 5, 2.6], 10: ['trench', 2, 3, 2.6, 1.8], 11: ['lava', 2, 3, 5, 3.6],
    12: ['sinkhole', 3, 4, 6.5, 3.4] };   // город: провалы обрушенных улиц (короткие и широкие)
  /* рельеф для вида: поднятые платформы/насыпи и холмы вне маршрутов, без разрывов (плавные края) */
  function terrain(M, R, reg, dRoute, hand) {
    const B = M.bounds, T = M.terrain;
    for (let i = 0; i < (hand ? 0 : 9); i++) {
      const x = B.x0 + R() * (B.x1 - B.x0), z = B.z0 + R() * (B.z1 - B.z0), d = dRoute(x, z);
      if (d < 9) continue;
      T.hills.push({ x: r2(x), z: r2(z), r: r2(Math.min(d - 3, 7 + R() * 9)), h: r2((reg.lift === 'mesas' || reg.lift === 'ledges' ? 3 : 1.4) + R() * 2.2) });
    }
    if (!(M.look && M.look.flatPl) && (reg.lift === 'platforms' || reg.lift === 'berms')) for (const p of M.plazas) T.plates.push({ x: p.x, z: p.z, r: p.r + 2, h: 0.5 });
    // природные массивы стоят на возвышенностях (дороги остаются ровными): холмы под скалами, рощами, свалками
    const NAT = { cliff: 2.2, icecliff: 2.2, lavarock: 2.6, forest: 1.3, snowforest: 1.3, scrap: 1.5 };
    for (const o of M.obs) {
      const k = NAT[o.t]; if (!k || o.h !== 1) continue;
      const rr = radius(o) + 3, d = dRoute(o.x, o.z); if (d < rr * 0.6 + 2.5) continue;
      T.hills.push({ x: o.x, z: o.z, r: r2(Math.min(rr, d - 2)), h: r2(k * (0.7 + R() * 0.6) * (reg.lift === 'mesas' || reg.lift === 'ledges' ? 1.4 : 1)) });
    }
  }
  /* погода и свет: профиль региона + вариация по миссии (время суток, сила явлений) */
  function weatherOf(spec, reg, R) {
    const tod0 = ['day', 'morning', 'day', 'evening', 'overcast', 'day'][Math.floor(R() * 6)], tod = spec.tod || tod0;   // время суток и погода могут быть заданы сюжетом
    return { kind: spec.wx || reg.weather, tod, lp: spec.lp || null, sky: reg.sky, fog: reg.fog, fogD: reg.fogD, light: reg.light, sun: reg.sun, density: 0.7 + R() * 0.6 };   // lp — профиль света, заданный миссией
  }
  G.RZMAP = { generate, dist, hitsSeg, pushOut, radius, isRect, REGIONS, LAYOUTS, local, world };
})(typeof window !== 'undefined' ? window : globalThis);
