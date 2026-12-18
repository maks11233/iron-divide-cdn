'use strict';
/* ===================== Режим «Зона» =====================
   Поход: зайти → исследовать клетки → рисковать в боях → вынести добычу. Правила общие для браузера и сервера
   (сервер грузит этот файл вместе с js/core.js — server/src/core-loader.js). Время — серверное (now).
   Карты 16×16, x слева направо, y сверху вниз. Числа баланса — ZONE_CFG (версия balance).
   Скрытое от клиента (содержимое контейнеров, настоящие тайники, ГСЧ похода) — s.zhid, сервер его не отдаёт. */

const ZONE_CFG = {
  balance: 1,
  supplies: 100, cost: { move: 0, search: 3, special: 5, flee: 2, fleeFail: 5 },   /* 2026-12-10: шаги без снабжения; «Убежать» −2 при удаче, −5 при неудаче */ entry: 0,   // вход без энергии (решение игрока 2026-11-16; было 3), плата — только Nexus по расписанию; за шаги энергия не тратится
  stepMs: 1000, hardMs: 2000, cap: 20, slowAt: 0.8, slowMul: 1.25,
  vis: 2, airVis: 2, detect: 0, patrolStepMs: 6750,   /* 2026-12-10: патрули в 1,5 раза медленнее (было 4500) */ patBack: [60000, 180000], reviveHp: 0.15,          // обзор 2 клетки (патруль виден только в нём); патруль делает шаг раз в 4,5 с
  nvg: { ms: 180000, add: 2, storm: 1 },           // ПНВ: 3 мин обзор +2 клетки (в метель +1)
  searchMs: { box: 3000, gift: 3000, cache: 5000, car: 4000, house: 4000 }, actMs: 3000, extractMs: 5000,
  keepFail: 0.5,                                  // PvE: неудача — 50% стоимости походной добычи кредитами
  fightGrace: 120000,                             // бой, начатый до конца похода, можно доиграть
  loot: [['mat', 41], ['zm', 22], ['cons', 20], ['sch', 7], ['box', 4], ['gear', 3], ['spec', 3]],   /* Зона 2.0: zm — материалы Зоны (js/zone-gear.js) */   // один бросок обычного контейнера, % (2026-11-24: целое снаряжение — только начальное, вместо него чертежи)
  gearMaxLvl: 10,                                 // целое снаряжение падает, только пока командир не выше этого уровня
  heat: { start: 100, open: 2, storm: 4, heater: 20, slow: 25, slowMul: 1.25, zeroMul: 1.5 },
  storms: [[7 * 60000, 90000], [15 * 60000, 90000]], stormWarn: 20000,
  cacheChance: 0.55
};
/* Расписание Зоны (просьба игрока 2026-11-16): Зона открыта по часам hours на dur (1 час) — за это время нужно успеть сходить.
   Время — по поясу tz (минуты от UTC; 300 = UTC+5, Ташкент); у игрока в интерфейсе показывается по его часам.
   Входы за одно открытие: первые free бесплатно (с VIP — VIP.zoneFree), дальше — price Nexus (последняя цена повторяется).
   always — без расписания и без платы (автотесты сервера). */
const ZONE_SCHED = { hours: [0, 2, 10, 14, 20], dur: 3600000, tz: 300, free: 1, price: [50, 100], always: false };
function zoneWin(now) {
  const H = 3600000, off = ZONE_SCHED.tz * 60000, t = now + off, day = Math.floor(t / 864e5) * 864e5;
  let next = Infinity;
  for (let d = -1; d <= 1; d++) for (const h of ZONE_SCHED.hours) {
    const st = day + d * 864e5 + h * H;
    if (t >= st && t < st + ZONE_SCHED.dur) return { open: true, start: st - off, end: st + ZONE_SCHED.dur - off };
    if (st > t && st < next) next = st;
  }
  return { open: false, next: next - off };
}
// цена следующего входа в текущее открытие: { open, key, n (уже входов), free, cost (Nexus), end }
function zoneTicket(s, now, pass) {   // pass — постоянный доступ к Зоне (выдаёт администратор): открыта всегда, вход бесплатный
  if (ZONE_SCHED.always || pass) return { open: true, key: 0, n: 0, free: 1, cost: 0, end: Infinity, pass: !!pass && !ZONE_SCHED.always };
  const w = zoneWin(now); if (!w.open) return { open: false, next: w.next };
  const n = s.zwin && s.zwin.w === w.start ? s.zwin.n : 0, free = vipOn(s, now) ? VIP.zoneFree : ZONE_SCHED.free, P = ZONE_SCHED.price;
  return { open: true, key: w.start, n, free, cost: n < free ? 0 : P[Math.min(n - free, P.length - 1)], end: w.end };
}
const zClock = ms => { const d = new Date(ms + ZONE_SCHED.tz * 60000); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
// проверка и оплата входа (до любых изменений состояния); возвращает билет для возврата при отмене
function zonePay(s, now, pass) {
  const T = zoneTicket(s, now, pass);
  if (!T.open) throw new GameError('Зона закрыта. Откроется в ' + zClock(T.next) + ' (UTC+' + ZONE_SCHED.tz / 60 + ') и будет открыта час.');
  if (T.cost && (s.nx || 0) < T.cost) throw new GameError('Бесплатные входы в это открытие закончились. Следующий вход — ' + T.cost + ' Nexus, а у вас ' + (s.nx || 0) + '.');
  return T;
}
function zoneCharge(s, T) { if (T.cost) s.nx -= T.cost; if (T.key) s.zwin = { w: T.key, n: T.n + 1 }; return { w: T.key, nx: T.cost }; }
function zoneRefund(s, tk) { if (!tk) return; if (tk.nx) s.nx = (s.nx || 0) + tk.nx; if (tk.w && s.zwin && s.zwin.w === tk.w && s.zwin.n > 0) s.zwin.n--; }
/* расходка Зоны (только для походов, в бою не используется): покупается до входа, хранится в s.zc {key: n}.
   passive — срабатывает сама (набор сапёра — на ловушке); ny — только для «Полярной ночи». price растёт с уровнем командира. */
const ZCONS = {
  zc_energy: { name: 'Энергетик «Рывок»', ico: '⚡', price: 60, max: 5, text: '+30 снабжения: можно дальше обыскивать.' },
  zc_med: { name: 'Полевой медпакет', ico: '✚', price: 90, max: 5, text: 'Лечит весь отряд на 30% между боями.' },
  zc_scan: { name: 'Сканер местности', ico: '📡', price: 110, max: 3, text: 'Открывает местность в радиусе 4 клеток, показывает тайники и ловушки.' },
  zc_nvg: { name: 'Прибор ночного видения', ico: '🥽', price: 120, max: 3, text: 'На 3 минуты обзор +2 клетки (в метель +1): патрули видно издалека.' },
  zc_drone: { name: 'Дрон-разведчик', ico: '🛸', price: 130, max: 3, text: 'На 2 минуты видно все патрули карты.' },
  zc_camo: { name: 'Маскировочный плащ', ico: '🌫', price: 150, max: 3, text: '90 с патрули не замечают отряд — можно проскочить.' },
  zc_kit: { name: 'Набор сапёра', ico: '🧰', price: 70, max: 5, passive: true, text: 'Сам обезвреживает ловушку, на которую наступил отряд.' },
  zc_heat: { name: 'Термогрелка', ico: '🔥', price: 50, max: 5, ny: true, text: '+40 тепла. Только для «Полярной ночи».' }
};
const ZC_ORDER = ['zc_energy', 'zc_med', 'zc_scan', 'zc_nvg', 'zc_drone', 'zc_camo', 'zc_kit'];   // термогрелка убрана из продажи: в доме Деда Мороза холода нет (2026-11-27)
const zcPrice = (k, L) => Math.round(ZCONS[k].price * (1 + 0.08 * Math.max(0, L - 1)));
/* ловушки: скрыты (s.zhid.traps), известные — run.traps; срабатывают при входе в клетку */
const ZTRAP = {
  mine: { name: 'Растяжка', text: 'Растяжка! Осколки задели отряд (−12% здоровья).' },
  snare: { name: 'Капкан', text: 'Капкан! Отряд застрял и остановился (+6 с).' },
  gas: { name: 'Газовая ловушка', text: 'Газовая ловушка! Пришлось бросить часть припасов (−10 снабжения).' }
};
/* местность: w — проходима, hard — шаг 2 с, in — помещение (не мёрзнешь), gate — проход по флагу */
const ZT = {
  '.': { n: 'пустырь', w: 1 }, ',': { n: 'заросли', w: 1 }, '=': { n: 'дорога', w: 1 }, '~': { n: 'затопленный двор', w: 1, hard: 1 },
  'W': { n: 'глубокая вода', w: 0 }, '#': { n: 'руины', w: 0 }, 'T': { n: 'чаща', w: 0 }, 'B': { n: 'здание', w: 1, in: 1 }, 'f': { n: 'дом Деда Мороза', w: 1, in: 1 }, 'k': { n: 'стена', w: 0 },
  'r': { n: 'рельсы', w: 1 }, 'x': { n: 'завал', w: 1, hard: 1 }, 's': { n: 'снег', w: 1 }, 'i': { n: 'лёд канала', w: 1, hard: 1 },
  'h': { n: 'дом', w: 0 }, 'c': { n: 'бетон', w: 1 }, 'd': { n: 'песок', w: 1 }, 'u': { n: 'переход', w: 1, in: 1 },
  'M': { n: 'скалы', w: 0 }, 'L': { n: 'лава', w: 0 }, 'F': { n: 'поле', w: 1 }, '|': { n: 'стена «Железный раскол»', w: 0 }, 'v': { n: 'за пределами Зоны', w: 0 }, 'q': { n: 'топь', w: 1, hard: 1 },
  'o': { n: 'открытая местность', w: 1 }, 'X': { n: 'непроходимо', w: 0 }, 'Q': { n: 'трудная местность', w: 1, hard: 1 }
};
/* враги Зоны: тип → юнит боя (существующие модели и правила боя) */
function zoneUnit(t, L, m) {
  switch (t) {
    case 'raider': return monsterUnit('raider', L, m);
    case 'drone': { const u = enemyUnit('Ремонтный дрон', 'engineer', L, m * 0.85); u.name = 'Ремонтный дрон'; return u; }
    case 'heavy': { const u = enemyUnit('Тяжёлый охранник', 'heavy', L, m * 1.1); u.name = 'Тяжёлый охранник'; return u; }
    case 'dog': return monsterUnit('dog', L, m);
    case 'zombie': return monsterUnit('zombie', L, m);
    case 'courier': { const u = enemyUnit('Дрон-развозчик', 'engineer', L, m * 0.8); u.name = 'Дрон-развозчик'; return u; }
    case 'caravan': { const u = monsterUnit('raider', L, m); u.name = 'Мародёр каравана'; return u; }
    case 'auto': { const u = enemyUnit('Охранный автомат', 'heavy', L, m * 1.15); u.name = 'Охранный автомат'; return u; }
    case 'gardener': return monsterUnit('brute', L, m, ZONE_BOSSES.find(b => b.id === 'gardener'));
    case 'polaris': return monsterUnit('brute', L, m, ZONE_BOSSES.find(b => b.id === 'polaris'));
    case 'citadel': return monsterUnit('brute', L, m, ZONE_BOSSES.find(b => b.id === 'citadel'));
    case 'warden': { const u = enemyUnit('Начальник лаборатории', 'heavy', L + 1, m * 1.6, true); u.name = 'Начальник лаборатории'; return u; }
  }
  return enemyUnit('Противник', 'assault', L, m);
}
/* боссы Зоны: особые умения — bossAbility в js/core.js */
const ZONE_BOSSES = [
  { id: 'gardener', name: 'Садовник', et: 'brute', k: 1.45, hp: 7.5, dmg: 2.2, arm: 2, mv: 0.9, bab: 'spray', ab: 'Химическое распыление', text: 'распыляет химикаты по площади, потом перегревается и становится уязвим' },
  { id: 'citadel', name: 'Командир гвардии', et: 'general', k: 1.4, hp: 9, dmg: 2.5, arm: 2.4, bab: 'icevolley', ab: 'Шквальный огонь', text: 'накрывает сектора огнём и замедляет; после залпа перезаряжается и открывается' },
  { id: 'polaris', name: 'Смотритель Поляриса', et: 'general', k: 1.35, hp: 8, dmg: 2.4, arm: 2.2, bab: 'icevolley', ab: 'Ледяной залп', text: 'бьёт ледяным залпом по секторам и замедляет; перегрузка ядра ненадолго открывает его' }
];

/* ---------- три карты ---------- */
const ZONE_MAPS = {
  overgrowth: {
    id: 'overgrowth', type: 'pve', name: 'Сектор «Заросший контур»', short: 'Заросший контур', dur: 25 * 60000, region: 4, pal: 'green',
    text: 'Заброшенный промышленный район зарос лесом. Восстановите питание, соберите энергоключ и вынесите образец из лаборатории.',
    risk: 'Средний: патрули мародёров и охраны, мини-босс в лаборатории. При неудаче сохраняется 50% стоимости добычи.',
    loot: 'Материалы, расходники, снаряжение, особые компоненты',
    grid: [
      'TTTTTTTTTTTTTTTT',
      'T,,,TT,,,,TT,,.T',
      'T,##,,,=,,T,..=T',
      'T,#,,,,=,,,,,,,T',
      'T,,,TT,=,TTT,#,T',
      'T=,,T,,~~,,,,#,T',
      'T=,,,,~~~,BB,,,T',
      'T=,B,,~W~,BB,TTT',
      'T=,,,~~W~~,,,,,T',
      'T=TT,,~~~,,#,,,T',
      'T=,,,,T~,,,#,,,T',
      'T=,,B,,,,,,,,,,T',
      'T=,,,,TT,,,B,,,T',
      'T=,,,TT,,r,rrr,T',
      'T=,,,,G,,r,,,,,T',
      'TTTTTTTTTTTTTTTT'],
    start: [1, 14],
    exits: [{ id: 'south', x: 1, y: 14, name: 'Вход и постоянный выход' }, { id: 'north', x: 14, y: 1, name: 'Северный выход', need: 'relay' }],
    gates: { G: 'pump' },                                    // G — южный проход, открывается насосной
    pois: [
      { id: 'pump', x: 4, y: 11, name: 'Насосная', icon: 'pump', act: { name: 'Запустить насосы', cost: 'special', ms: 4000, flag: 'pump', text: 'Насосы запущены: южный проход открыт.' } },
      { id: 'post', x: 6, y: 11, name: 'Блокпост', icon: 'post', guard: { name: 'Охрана блокпоста', units: [['heavy', 1], ['raider', 2]] } },
      { id: 'store', x: 11, y: 12, name: 'Заросший склад', icon: 'store', guard: { name: 'Охрана склада', units: [['raider', 2], ['drone', 1]] }, box: 'st1' },
      { id: 'station', x: 3, y: 7, name: 'Разрушенная станция', icon: 'station', act: { name: 'Снять часть энергоключа', cost: 'special', ms: 4000, item: 'key1', text: 'Первая часть энергоключа у вас.' } },
      { id: 'lab', x: 10, y: 6, name: 'Лаборатория', icon: 'lab', guard: { name: 'Начальник лаборатории', units: [['warden', 1], ['drone', 2]], mini: true },
        act: { name: 'Забрать вторую часть ключа и образец', cost: 'special', ms: 5000, item: 'key2', also: 'sample', text: 'Вторая часть энергоключа и образец у вас. Образец нужно вынести.' } },
      { id: 'relay', x: 7, y: 3, name: 'Ретранслятор', icon: 'relay', act: { name: 'Включить питание', cost: 'special', ms: 5000, need: ['key1', 'key2'], flag: 'relay', text: 'Питание восстановлено: северный выход открыт.' } },
      { id: 'arena', x: 12, y: 2, name: 'Арена «Садовника»', icon: 'boss', guard: { name: 'Садовник', units: [['gardener', 1], ['drone', 2]], boss: true }, optional: true }
    ],
    boxes: [{ id: 'b1', x: 2, y: 12, t: 'box' }, { id: 'b2', x: 9, y: 9, t: 'box' }, { id: 'b3', x: 12, y: 8, t: 'box' }, { id: 'b4', x: 5, y: 3, t: 'box' },
      { id: 'car1', x: 9, y: 13, t: 'car' }, { id: 'car2', x: 1, y: 5, t: 'car' }, { id: 'st1', x: 11, y: 12, t: 'box', rare: 1 }],
    caches: [[2, 1], [14, 5], [8, 1], [3, 10], [14, 13], [12, 10]],   // кандидаты; настоящие 2 выбираются по зерну и не уходят клиенту
    patrols: [
      { id: 'p1', name: 'Мародёры', units: [['raider', 2]], route: [[2, 9], [2, 10], [3, 10], [4, 10], [5, 10], [4, 9], [4, 8]] },
      { id: 'p2', name: 'Ремонтные дроны', units: [['drone', 2]], route: [[8, 12], [9, 12], [10, 12], [10, 11], [9, 10], [8, 10]] },
      { id: 'p3', name: 'Тяжёлый охранник', units: [['heavy', 1], ['raider', 1]], route: [[12, 7], [13, 7], [13, 8], [14, 8], [14, 9], [13, 10], [12, 10]] },
      { id: 'p4', name: 'Мародёры', units: [['raider', 3]], route: [[7, 5], [8, 5], [9, 5], [9, 4], [8, 3], [9, 3], [10, 3]] },
      { id: 'p5', name: 'Ремонтные дроны', units: [['drone', 2], ['raider', 1]], route: [[3, 3], [4, 3], [5, 2], [6, 2], [6, 3], [5, 4]] },
      { id: 'p6', name: 'Тяжёлые охранники', units: [['heavy', 2]], route: [[12, 4], [12, 5], [12, 6], [13, 6], [14, 6], [14, 5]] }
    ],
    quests: [
      { id: 'pump', name: 'Запустить насосную', done: r => !!r.flags.pump, rew: 0.5, steps: [['Насосная — на юге карты', r => !!r.flags.pump]] },
      { id: 'power', name: 'Собрать энергоключ и включить ретранслятор', done: r => !!r.flags.relay, rew: 1.2, steps: [['Часть ключа — Разрушенная станция (запад)', r => !!(r.items.key1 || r.flags.relay)], ['Часть ключа — Лаборатория (сначала охрана)', r => !!(r.items.key2 || r.flags.relay)], ['Ретранслятор на севере — включить питание', r => !!r.flags.relay]] },
      { id: 'sample', name: 'Вынести образец из лаборатории', done: r => !!r.extracted && r.cargo.some(c => c.k === 'sample'), rew: 1.6, onExtract: true, steps: [['Забрать образец в Лаборатории', r => r.cargo.some(c => c.k === 'sample')], ['Выйти с образцом через выход — засчитается при эвакуации', r => !!r.extracted && r.cargo.some(c => c.k === 'sample')]] }
    ],
    events: ['leak', 'scout', 'courier']
  },
  /* «В гостях у Деда Мороза» (2026-11-27, карта и разметка игрока — tools/zone/santa-layout.json, картинка 1536×1024 → сетка 31×20).
     Вместо «Полярной ночи» (id прежний — расписание, сезон и история походов не ломаются). Дом Деда Мороза: обыскать подарки —
     в каждом одна случайная игрушка (ZSANTA.toys); в одном случайном — ключ от гаража, в другом — звезда для ёлки.
     Выход один — в гараже с оленями: гараж открывается ключом изнутри дома. Звезда на ёлке — «Подарок Деда Мороза» (70 снежинок).
     Внутри дома нет метелей и холода (indoor). */
  newyear: {
    id: 'newyear', type: 'pve', ny: true, indoor: true, santa: true, name: 'В гостях у Деда Мороза', short: 'В гостях у Деда Мороза', dur: 25 * 60000, region: 7, pal: 'snow', w: 31, h: 20,
    text: 'Новогодняя PvE. Мародёры забрались в дом Деда Мороза. Обыщите подарки — в каждом игрушка. Где-то спрятан ключ от гаража с оленями: для выхода нужен только он. Звезда для ёлки — по желанию, за неё подарок.',
    risk: 'Низкий: метелей и холода нет, нападений игроков нет. Выход только через гараж — без ключа добычу не вынести (при неудаче сохраняется 50% её стоимости).',
    loot: 'Игрушки (мячик, машинка, мягкая игрушка) — продаются за снежинки; подарок Деда Мороза за звезду на ёлке',
    grid: [
      'ssssssssskkkkkkkkkkkkkkssssssss',
      'ssssssssskkkkkkkkkkkkkkssssssss',
      'ssssssssskfffffffffffkkssssssss',
      'ssssssssskfffffffffffkkssssssss',
      'ssskkkkkkkfffffffffffkkssssssss',
      'skkkkkkkkkkkkkkfkkkkkkkkkkkkkks',
      'skkkkfffffkkkkkfkkkkkkkkkkkkkks',
      'skffffffffkkkkkfkkkkkffffffffks',
      'skkfffffffkkkkkfkkkkkffffffffks',
      'sskfffffffkfffffffffkffffffffks',
      'skkfffffffffffffffffGffffffffks',
      'kkffffffffkfffffffffkffffffffks',
      'kkkfffffffkkfffffffkkfffffffkkk',
      'kkkkkkkkkkkkfffffffkkkkkkkkkssk',
      'kkssssssssskkkkfkkkkssssssssskk',
      'kkkssssssssssssssssssssssssskks',
      'sskkssssssssssssssssssssssskkss',
      'ssskkkkkkkkkkkkkkkkkkkkkkkkksss',
      'sssssssssssssssssssssssssssssss',
      'sssssssssssssssssssssssssssssss'],
    start: [15, 16], startName: 'S01 · двор у ворот',
    exits: [{ id: 'E01', x: 23, y: 10, name: 'Гараж с оленями', need: 'garage' }],
    gates: { G: 'garage' },
    trapN: 0, cacheN: 0,
    pois: [
      { id: 'hall', x: 15, y: 14, name: 'Прихожая', icon: 'post', guard: { name: 'Мародёры в прихожей', units: [['caravan', 2]] } },
      { id: 'shop', x: 10, y: 10, name: 'Дверь мастерской', icon: 'post', guard: { name: 'Мародёры у мастерской', units: [['caravan', 2], ['courier', 1]] } },
      { id: 'store', x: 15, y: 5, name: 'Проход на склад подарков', icon: 'post', guard: { name: 'Охрана склада подарков', units: [['auto', 1], ['caravan', 2]] } },
      { id: 'tree', x: 15, y: 10, name: 'Ёлка в зале', icon: 'tree', info: 'Наденьте на макушку звезду — Дед Мороз оставит подарок.',
        act: { name: 'Надеть звезду на ёлку', ms: 3000, need: ['star'], flag: 'tree', also: 'gift', text: 'Звезда засияла на макушке! Под ёлкой появился подарок Деда Мороза.' } },
      { id: 'gdoor', x: 19, y: 10, name: 'Дверь в гараж', icon: 'key', info: 'Гараж с оленями — единственный выход. Открывается ключом изнутри дома.',
        act: { name: 'Открыть гараж ключом', ms: 3000, need: ['gkey'], flag: 'garage', text: 'Гараж открыт: олени запряжены, выход — в гараже.' } }
    ],
    boxes: [[10, 2], [13, 3], [17, 3], [18, 2], [20, 2], [5, 8], [2, 11], [11, 9], [11, 11], [9, 12], [19, 9], [19, 11], [8, 15]].map(([x, y], i) => ({ id: 'g' + (i + 1), x, y, t: 'box', nm: 'Подарки' })),
    caches: [],
    patrols: [],
    quests: [
      { id: 'key', name: 'Найти ключ от гаража', done: r => !!(r.items.gkey || r.flags.garage), rew: 0.4, steps: [['Ключ спрятан в одной из куч подарков', r => !!(r.items.gkey || r.flags.garage)]] },
      { id: 'garage', name: 'Открыть гараж изнутри дома', done: r => !!r.flags.garage, rew: 0.4, steps: [['Дверь в гараж — восточная стена зала', r => !!r.flags.garage]] },
      { id: 'tree', name: 'Ёлка: надеть звезду (необязательно, для выхода не нужно)', done: r => !!r.flags.tree, rew: 0.4, steps: [['Найти звезду в подарках', r => !!(r.items.star || r.flags.tree)], ['Ёлка — в центре зала', r => !!r.flags.tree]] },
      { id: 'out', name: 'Уехать с подарками через гараж', done: r => !!r.extracted, rew: 0.8, onExtract: true }
    ],
    events: []
  },
  rift: {
    id: 'rift', type: 'pvp', name: 'Полигон «Разлом»', short: 'Разлом', dur: 20 * 60000, region: 3, pal: 'sand', cap: 8, min: 2,
    text: 'PvP. Пустынный научный полигон: игроки соревнуются за контейнеры и центральный груз. Здесь на вас могут напасть другие игроки.',
    risk: 'Высокий: поражённый игрок теряет походную добычу — 70% её стоимости достаётся победителю, 30% сохраняется кредитами. Экипировка не выпадает.',
    loot: 'Ценные контейнеры, центральный груз, сигнальные контейнеры',
    grid: [
      'cccccccDcccccccc'.replace('D', 'c'),
      'cdddddcdcdddddcc',
      'cd#dddcdcdd#ddcc',
      'cddduuuuuuuudddc',
      'cdddudddddddudcc',
      'cdddudd#dddduddc',
      'cdd#uddcccddu#dc',
      'cdddudccccccuddc',
      'cdddudccccccuddc',
      'cdd#udddcccdu#dc',
      'cdddudd#dddduddc',
      'cdddudddddddudcc',
      'cddduuuuuuuudddc',
      'cd#dddcdcdd#ddcc',
      'cdddddcdcdddddcc',
      'cccccccccccccccc'],
    start: [1, 1], exits: [{ id: 'n', x: 7, y: 0 }, { id: 'e', x: 15, y: 8 }, { id: 's', x: 8, y: 15 }, { id: 'w', x: 0, y: 7 }],
    pockets: [[1, 1], [7, 1], [14, 1], [14, 7], [14, 14], [8, 14], [1, 14], [1, 8]],
    pois: [], boxes: [], caches: [], patrols: [], quests: [], events: []
  }
};
/* ---------- «Зона Оринии» (ТЗ игрока 2026-11-17 + его карта Iron_Divide_Zone_8K-1 и разметка tools/zone/orinia-user-layout.json) ----------
   Одна большая карта 80×32 клеток (картинка 7680×3072, 96 px на клетку): север (Z04–Z06) за стеной «Железный раскол», юг (Z01–Z03).
   Сетка, высоты и сектора — разметка игрока (его редактор). Переходы между секторами — только через P01…P07 (у каждого два конца:
   точка перехода и точка прибытия рядом). Старт S01 и эвакуация E01 — в Трещине, E02 — у лесного причала (Пропавшие).
   Объекты стоят на зданиях картинки; если клетка в разметке непроходима — объект сдвигается к ближайшей проходимой клетке своего сектора. */
const ZOR = (() => {
  const W = 80, H = 32;
  const G = [
     "QQQQQQooQQQQQQooooooooooooooooooXXXXXXXXXXXXXXXXXQQQQQQQQQXXXXQQQQQQQQQQQQQQQQQQ",
     "QQQQooooooQQQQQooooooooooooooooXXXo=oXXXX==XXXXXXQQQooooooooXXXQQQQQQQQQQQQQoQQQ",
     "QQQQQoooooooQQQQooo=======ooooXXXXo=oXXXX==XXXXXXX===ooooo===oXXQQQQQQQQQQQQoQQQ",
     "QQQQQQo=oooooooooo==ooooo=ooooXXXo============oXXQ=oooooooo=oooXXXQ======QQQoQQQ",
     "QQQQQQQ=ooooo=======ooooo=ooooXXXo=oo=ooo=oo=ooQQQ=ooooXXXXXXXoo====QQQQ=ooooQQQ",
     "QQQQQQQ===========ooooooo======XXo=oo=ooo=ooo=oQQQ=ooooooooo=oo==XQQQQQQ=ooooQQQ",
     "QQQQQQQ=oQQQQQoooooooo====ooo==XXo=============Q================XXQQQQQQ====QQQQ",
     "QQQQQQQ=oQQQQQQooooooo===oooo==XXooooo=oo=========QQQQQQooooooXXXQQQQQQQQQ==QQQQ",
     "QQQQQQoooQQQQQQooooooooooooooo==XXoo===oooQQQQQQQQQQQQQQoooooXXQQQQQQQQQQQ==QQQQ",
     "QQQQQQQQQQQQQQXXXXXXXXXXooooooo=XXXXXXXXXXoQQQQQQQQQQQQQQQoXXXXXXXXXXXXXXX=XXXQQ",
     "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXoXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX===XXQ",
     "XXXXXXXXXXXXXXXoooooooooXXXXXXooXXXXXQQQQXXXXXXXXXXXXXXXXXXXQQQXXXXXXXXXXQo==oXX",
     "QQQoooooooooooQQQooo=oooooooooooooXQQQQQQQQQQQQQQQXXXXXXXXXXXQQQQQQQQQQQQQo==QQX",
     "Qoo==========oQQQoo==ooooooooooooXXQQoooooQQQQQQQQXXXXXXXXXXXQQQQQQQQQQ==o===QQQ",
     "Qoo==========oQQooo===oooooo==ooXXQQQooooooooQQQQQo==========QQQQQQQQQQQQ==oooQQ",
     "QooooooooooooooQoooo==========================QQQo===XXXXX===ooQQQQQQQQQQ==oooQQ",
     "QooooooooooooooQoooo==oooooXXXooX===QQQQQQQQ=========oXXXo======QQQQQQQQQ==ooQQQ",
     "Qoooo=================oooooXXXooXQQQQQQQQQQQQQQQQooo=oXXXooooo===QQQQQQQQo==QQQQ",
     "Qoooo=oooooooQQQoooXXXXooooXXXooXQQQQQQQQQQQQQQQQooo=ooXXoooooo==QQQQQQQQo==oQQQ",
     "QQooo=ooooQQoQQQXXXXXooooooXXXXXXQQQQQQQQQQQQQQQQooo===XXoooooo======oooo===XXXX",
     "QQoooooQQoooQQQQXXooooo====XXXXXXQQQQQQQQQQQQQQQQQoooQQXX==oo===oQQQ========oooX",
     "QQQooQQQQQQQQQQQQooooo=======ooXXooo==oooooooQQQQQQQQQXXXo====oQQQQQQQoooooXXXXX",
     "QQQQoooQQQQQQQQQQQoooo==XXXXXXXXooooo=oooooooooooXXXXXXXXQQQQQQQQQQQQQQQQQQoXXXo",
     "QQQQQQoooQQQQQQQQooooo==Xoooooooooooo=oooooooooXXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQQQoooooQQQQQQQQooo====Xoooooooooooo=ooooooooXXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQooooQQQXQQQQQQQooo==XXXoooooooooo======ooooooXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQQooQQQQQXXXXQQQoooo=XXoooo====oo==oooo=ooooooXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQooQQQQQQQQQXQQXXXX================oooo=ooooooXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQooQQQQQQQQQQXXQQQQ===XXXooooooooo=oooo=======XXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQooQQQQQQQQQQQQQooooo=QQXXXooooooo=ooooooooo===QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQQoooQQQQQQQQQQQooooo==QQQXXoooooo====ooooooooXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ",
     "QQQQQooQQQQQQQQQQQQQQQQ=QQQQXooooooooo==oooooooXXQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ"
    ];
  const HG = [
     "00000000000000111011111111111110000000000000000000000000000000222222222222200222",
     "00000000000000001010000011000110000000000000000000000000000000022222222222220222",
     "00000000000000000000000000000000000000000000000000000000000000002221111112200222",
     "00000000000000000000000010000000000000000000000000000000000000000010000001100222",
     "00000000000000000000000010000000000000000000000011000000000000000000122100000222",
     "00000000000000000000000010000000000000000000000111000000000000000002222100000222",
     "00000000000000011000000000001100000000000000000110000000000000000022222100002222",
     "00000000000000001000000000001100000000000000000001111110000000000222222221002222",
     "00000000000000011000000000001100000000000011111002222211000000022222222221002222",
     "00000000000000000000000011111110000000000011111122000222100000000000000000000220",
     "00000000000000000000000000000010000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000011000022220000000000000000000000000000000000000000",
     "00000000000000000000000000000012200000000001102222000000000000000000000000000000",
     "00000000000000000000000000000122000000000000012222000000000000000000000000000000",
     "00000000000000000000000000000000000000000000011220000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000100000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000001110000000000000000000000000000000",
     "00000000000000000000000000000000000000000000001100000000000000000000000000000000",
     "00000000000000000000000000000000000000000000001100000000000000000000000000000000",
     "00000000000000000000000000000000000000000000011110000000000000000000000000000000",
     "00000000000000000000000000000000000000000000011111100000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000",
     "00000000000000000000000000000000000000000000000000000000000000000000000000000000"
    ];
  const SG = [
     "66666666666666666666666666666666555555555555555555555555554444444444444444444444",
     "66666666666666666666666666666665555555555555555555555555555544444444444444444444",
     "66666666666666666666666666666655555555555555555555555555555555444444444444444444",
     "66666666666666666666666666666655555555555555555555555555555555544444444444444444",
     "66666666666666666666666666666655555555555555555555555555555555554444444444444444",
     "66666666666666666666666666666665555555555555555555555555555555555444444444444444",
     "66666666666666666666666666666665555555555555555555555555555555554444444444444444",
     "66666666666666666666666666666665555555555555555555555555555555444444444444444444",
     "66666666666666666666666666666666555555555555555555555555555554444444444444444444",
     "66666666666666666666666666666666555555555555555555555555555444444444444444444444",
     "66666666666666666666666666666666655555555555555555555555554444444444444444433344",
     "66666666666666611111111111666611111222222555555555555555544444444444444443333333",
     "11111111111111111111111111111111112222222222222222333333333333333333333333333333",
     "11111111111111111111111111111111122222222222222222333333333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222333333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222233333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222233333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222233333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222223333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222223333333333333333333333333",
     "11111111111111111111111111111111222222222222222222222223333333333333333333333333",
     "11111111111111111111111111111112222222222222222222222223333333333333333333333333",
     "11111111111111111111111122222222222222222222222222233333333333333333333333333333",
     "11111111111111111111111122222222222222222222222233333333333333333333333333333333",
     "11111111111111111111111122222222222222222222222333333333333333333333333333333333",
     "11111111111111111111112222222222222222222222222333333333333333333333333333333333",
     "11111111111111111111112222222222222222222222222233333333333333333333333333333333",
     "11111111111111111111111122222222222222222222222233333333333333333333333333333333",
     "11111111111111111111111112222222222222222222222233333333333333333333333333333333",
     "11111111111111111111111111222222222222222222222233333333333333333333333333333333",
     "11111111111111111111111111112222222222222222222233333333333333333333333333333333",
     "11111111111111111111111111112222222222222222222233333333333333333333333333333333"
    ];
  const secGrid = SG.map(r => [...r].map(c => (c === '0' ? '' : 'Z0' + c)));
  const walk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && G[y][x] !== 'X';
  const sec = (x, y) => secGrid[y] && secGrid[y][x] || '';
  // ближайшая проходимая клетка того же сектора (или заданного), до 4 шагов
  function spot(x, y, want) { const S = want || sec(x, y); for (let r = 0; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const X = x + dx, Y = y + dy; if (walk(X, Y) && sec(X, Y) === S) return [X, Y]; } return [x, y]; }
  const used = new Set(), free = (x, y, want) => { let [X, Y] = spot(x, y, want); for (let k = 0; used.has(X + ',' + Y) && k < 12; k++) { const n = [[X + 1, Y], [X, Y + 1], [X - 1, Y], [X, Y - 1]].find(([a, b]) => walk(a, b) && sec(a, b) === (want || sec(x, y)) && !used.has(a + ',' + b)); if (!n) break; [X, Y] = n; } used.add(X + ',' + Y); return [X, Y]; };
  const SECT = { Z01: 'Западные рубежи', Z02: 'Южный пояс', Z03: 'Пропавшие', Z04: 'Перевал Вердикта', Z05: 'Северный узел', Z06: 'Мёртвая Столица' };
  // регионы — подписи и сцена 3D-боя (регион js/mapgen.js REGIONS)
  const REG = [
    { id: 'fall', name: 'Падение', sec: 'Z06', x: 6, y: 4, art: 12 }, { id: 'capital', name: 'Столица', sec: 'Z06', x: 22, y: 4, art: 8 },
    { id: 'fleet', name: 'Флот', sec: 'Z05', x: 38, y: 7, art: 2 }, { id: 'omega', name: 'Омега', sec: 'Z05', x: 55, y: 7, art: 9 },
    { id: 'pass', name: 'Перевал Вердикта', sec: 'Z04', x: 70, y: 7, art: 7 },
    { id: 'serp', name: 'Серп', sec: 'Z01', x: 8, y: 16, art: 10 }, { id: 'forge', name: 'Кузница', sec: 'Z01', x: 24, y: 15, art: 2 }, { id: 'crack', name: 'Трещина', sec: 'Z01', x: 14, y: 26, art: 1 },
    { id: 'sand', name: 'Песок и сталь', sec: 'Z02', x: 38, y: 15, art: 3 }, { id: 'bread', name: 'Хлеб и порох', sec: 'Z02', x: 37, y: 26, art: 1 }, { id: 'nodes', name: 'Узлы', sec: 'Z02', x: 48, y: 20, art: 6 },
    { id: 'lost', name: 'Пропавшие', sec: 'Z03', x: 67, y: 22, art: 4 }];
  const pois = [], boxes = [], P = (x, y, o) => { const [X, Y] = free(x, y); pois.push(Object.assign({ x: X, y: Y }, o)); return [X, Y]; };
  // блокпосты (вместо переходов, по образцу RiotZone): одна клетка на границе секторов. Наступил — окно выбора: бой, проскочить, взятка, отойти.
  // Успех — отряд выходит на другую сторону; неудача или отступление — отбрасывает назад, нужно наступить снова. Победа в бою открывает блокпост до конца похода.
  const LINKS = [['P01', 'Грузовая ветка', [32, 15], 'Z01', [['raider', 2], ['heavy', 1]]], ['P02', 'Старый мост', [23, 27], 'Z02', [['raider', 3]]],
    ['P03', 'Дамба', [55, 14], 'Z02', [['heavy', 1], ['raider', 2], ['drone', 1]]], ['P04', 'Восточный обход', [74, 9], 'Z03', [['heavy', 2], ['raider', 2]]],
    ['P05', 'Горная галерея', [65, 4], 'Z05', [['heavy', 2], ['auto', 1], ['raider', 1]]], ['P06', 'Пролом', [30, 10], 'Z01', [['heavy', 2], ['auto', 2], ['raider', 1]]],
    ['P07', 'Южный брод', [47, 29], 'Z03', [['raider', 2], ['dog', 2]]]];
  const cps = [];
  for (const [id, name, [x, y], other, units] of LINKS) {
    let best = null, bd = 1e9;
    for (let yy = Math.max(0, y - 4); yy <= Math.min(H - 1, y + 4); yy++) for (let xx = Math.max(0, x - 4); xx <= Math.min(W - 1, x + 4); xx++) {
      if (!walk(xx, yy) || used.has(xx + ',' + yy) || sec(xx, yy) === other) continue; const S0 = sec(xx, yy), nb = [[xx + 1, yy], [xx - 1, yy], [xx, yy + 1], [xx, yy - 1]];
      const b = nb.find(([X, Y]) => walk(X, Y) && sec(X, Y) === other && !used.has(X + ',' + Y)), a = nb.find(([X, Y]) => walk(X, Y) && sec(X, Y) === S0 && !used.has(X + ',' + Y));
      if (!a || !b) continue; const d = Math.hypot(xx - x, yy - y); if (d < bd) { bd = d; best = { x: xx, y: yy, a, b, secA: S0, secB: other }; } }
    if (!best) throw new Error('Зона Оринии: блокпост ' + id + ' не встал на границу');
    for (const c of [[best.x, best.y], best.a, best.b]) used.add(c + '');
    cps.push(Object.assign({ id, name: 'Блокпост «' + name + '»', units }, best));   // игрок видит только название (номер — внутренний)
  }
  // ---- Z01 · Западные рубежи (лёгкий) ----
  P(19, 30, { id: 'camp', name: 'Ремонтный лагерь', icon: 'post', info: 'Отсюда начинается вылазка. Разведчики лагеря покажут окрестности.', act: { name: 'Получить сводку разведки', ms: 3000, flag: 'intel', reveal: 5, text: 'Сводка разведки: окрестности Трещины на карте.' } });
  P(27, 24, { id: 'tower1', name: 'Сигнальная вышка', icon: 'relay', act: { name: 'Принять сигнал', cost: 'special', ms: 4000, flag: 'tower1', reveal: 6, text: 'Сигнал принят: дорога к старому мосту разведана.' } });
  P(5, 15, { id: 'airfield', name: 'Заброшенный аэродром', icon: 'store', guard: { name: 'Охрана аэродрома', units: [['raider', 2], ['heavy', 1]] }, box: 'or_air',
    act: { name: 'Найти отметку конвоя', ms: 3000, flag: 'convoy', reveal: 6, text: 'Отметка стоянки конвоя: окрестности аэродрома разведаны.' } });
  P(4, 20, { id: 'radar', name: 'Радиобашня', icon: 'relay', act: { name: 'Включить радиобашню', cost: 'special', ms: 4000, flag: 'radar', reveal: 7, text: 'Радиобашня работает: запад Серпа разведан.' } });
  P(24, 13, { id: 'z1post', name: 'Блокпост у стены', icon: 'post', guard: { name: 'Блокпост', units: [['raider', 3]] } });
  P(24, 17, { id: 'foundry', name: 'Литейный цех', icon: 'station', guard: { name: 'Охрана цеха', units: [['heavy', 2], ['drone', 1]] }, box: 'or_foundry',
    act: { name: 'Запустить подъёмник', cost: 'special', ms: 4000, flag: 'lift', text: 'Подъёмник запущен: на складе у путей нашлись детали.', also: 'parts' } });
  P(28, 19, { id: 'rail', name: 'Железнодорожный двор', icon: 'store', guard: { name: 'Обходчики путей', units: [['raider', 2], ['drone', 1]] }, box: 'or_rail' });
  // ---- Z02 · Южный пояс ----
  P(39, 17, { id: 'quarry', name: 'Лагерь карьера', icon: 'store', guard: { name: 'Карьерная артель', units: [['raider', 3], ['heavy', 1]] }, box: 'or_quarry' });
  P(43, 18, { id: 'conveyor', name: 'Рудный конвейер', icon: 'pump', act: { name: 'Запустить конвейер', cost: 'special', ms: 4000, flag: 'conveyor', text: 'Конвейер пошёл: на ленте нашлась руда.', also: 'ore' } });
  P(39, 13, { id: 'sandcamp', name: 'Техника карьера', icon: 'post', guard: { name: 'Пыльные налётчики', units: [['raider', 2], ['dog', 2]] }, box: 'or_sand' });
  P(44, 25, { id: 'elevator', name: 'Элеватор', icon: 'store', guard: { name: 'Засада у элеватора', units: [['raider', 2], ['dog', 2]] }, box: 'or_elev' });
  P(50, 18, { id: 'npump', name: 'Насосная', icon: 'pump', act: { name: 'Пустить резервный насос', cost: 'special', ms: 4000, flag: 'npump', text: 'Резервный насос пошёл: технический отсек открыт.', also: 'parts' } });
  // ---- Z03 · Пропавшие ----
  P(56, 14, { id: 'dam', name: 'Дамба', icon: 'station', guard: { name: 'Гарнизон дамбы', units: [['heavy', 1], ['raider', 2], ['drone', 1]] }, box: 'or_dam' });
  P(60, 19, { id: 'ruin3', name: 'Разрушенная станция', icon: 'lab', guard: { name: 'Мародёры станции', units: [['raider', 3]] }, box: 'or_st3' });
  P(67, 17, { id: 'village', name: 'Затопленная деревня', icon: 'lab', guard: { name: 'Обитатели топи', units: [['zombie', 4]] } });
  P(77, 15, { id: 'ftower', name: 'Лесная вышка', icon: 'relay', act: { name: 'Включить питание вышки', cost: 'special', ms: 5000, flag: 'ftower', reveal: 7, text: 'Вышка ожила: окрестности причала разведаны.' } });
  // ---- Z04 · Перевал Вердикта (метель) ----
  P(76, 1, { id: 'meteo', name: 'Метеостанция', icon: 'station', guard: { name: 'Горные егеря', units: [['heavy', 2], ['raider', 2]] }, box: 'or_meteo',
    act: { name: 'Запустить резервное реле', cost: 'special', ms: 4000, flag: 'meteo', reveal: 6, text: 'Реле включено: прогноз метели и ближние склоны на карте.' } });
  P(75, 5, { id: 'tunnel', name: 'Лавинный тоннель', icon: 'post', guard: { name: 'Застава тоннеля', units: [['heavy', 2], ['raider', 1]] } });
  // ---- Z05 · Северный узел ----
  P(53, 5, { id: 'lab', name: 'Лабораторный кампус «Омега»', icon: 'lab', guard: { name: 'Начальник лаборатории', units: [['warden', 1], ['drone', 2]], mini: true },
    act: { name: 'Восстановить питание', cost: 'special', ms: 5000, flag: 'omega', text: 'Питание восстановлено: отсек с образцами открыт. Образец нужно вынести.', also: 'sample' } });
  P(58, 4, { id: 'pipe', name: 'Резервное питание', icon: 'station', guard: { name: 'Охрана подстанции', units: [['heavy', 2], ['drone', 1]] }, box: 'or_pipe' });
  P(57, 8, { id: 'omegaflat', name: 'Жилой корпус', icon: 'store', guard: { name: 'Внутренняя охрана', units: [['heavy', 1], ['auto', 1], ['drone', 1]] }, box: 'or_flat' });
  P(38, 3, { id: 'crane', name: 'Грузовой кран', icon: 'pump', guard: { name: 'Охрана доков', units: [['heavy', 2], ['raider', 2]] },
    act: { name: 'Перенести контейнер краном', cost: 'special', ms: 5000, flag: 'crane', also: 'crate', text: 'Кран перенёс контейнер на берег — ценный груз ваш, его нужно вынести.' } });
  P(42, 4, { id: 'docks', name: 'Контейнерный двор', icon: 'store', guard: { name: 'Портовая стража', units: [['raider', 2], ['heavy', 1], ['auto', 1]] }, box: 'or_docks' });
  // ---- Z06 · Мёртвая Столица (самый опасный) ----
  P(23, 7, { id: 'palace', name: 'Дворец префекта', icon: 'store', guard: { name: 'Гвардия дворца', units: [['heavy', 2], ['auto', 2], ['raider', 1]] }, box: 'or_palace' });
  P(16, 5, { id: 'metro', name: 'Вход в подземку', icon: 'station', act: { name: 'Восстановить питание подземки', cost: 'special', ms: 5000, flag: 'metro', reveal: 7, text: 'Питание подземки восстановлено: путь к цитадели разведан.' } });
  P(27, 4, { id: 'arsenal', name: 'Городской арсенал', icon: 'store', guard: { name: 'Гвардия арсенала', units: [['heavy', 2], ['auto', 1], ['raider', 2]] }, box: 'or_ars' });
  P(12, 4, { id: 'cannon', name: 'Пушечный двор', icon: 'post', guard: { name: 'Расчёт орудий', units: [['heavy', 3], ['auto', 1]] } });
  P(7, 8, { id: 'casemate', name: 'Казематы', icon: 'post', guard: { name: 'Стража казематов', units: [['heavy', 2], ['raider', 3]] }, box: 'or_case' });
  P(7, 2, { id: 'citadel', name: 'Цитадель Падения', icon: 'boss', guard: { name: 'Командир гвардии', units: [['citadel', 1], ['heavy', 2], ['auto', 1]], boss: true }, box: 'or_vault' });
  // ---- контейнеры у объектов (ценные) + дома: каждый дом на карте можно обыскать ----
  const T = { Z01: 0, Z02: 0, Z03: 1, Z04: 1, Z05: 2, Z06: 2 };
  for (const q of pois) if (q.box) boxes.push({ id: q.box, x: q.x, y: q.y, t: 'box', rare: 1, tier: T[sec(q.x, q.y)] });
  const HOUSES = [[20, 1], [27, 1], [20, 3], [21, 4], [18, 7], [19, 8], [25, 8], [26, 7], [17, 2], [18, 6], [8, 1], [6, 8], [8, 8], [12, 3], [16, 7],
    [35, 4], [36, 5], [39, 5], [43, 5], [55, 1], [56, 2], [52, 4], [58, 7], [61, 2],
    [3, 17], [2, 16], [17, 14], [18, 15], [23, 13], [26, 13], [19, 23], [18, 24], [29, 20], [31, 20], [27, 24],
    [33, 23], [35, 24], [34, 29], [43, 26], [44, 24], [49, 19], [51, 18],
    [68, 17], [72, 18], [65, 15], [68, 15], [76, 15], [58, 18], [61, 18]];
  HOUSES.forEach(([x, y], i) => { const [X, Y] = free(x, y); boxes.push({ id: 'or_h' + i, x: X, y: Y, t: 'house', tier: T[sec(X, Y)] }); });
  const CARS = [[10, 15], [22, 21], [37, 27], [46, 28], [64, 20], [70, 3], [47, 6], [33, 7], [14, 5], [24, 30]];
  CARS.forEach(([x, y], i) => { const [X, Y] = free(x, y); boxes.push({ id: 'or_c' + i, x: X, y: Y, t: 'car', tier: T[sec(X, Y)] }); });
  // тайники: кандидаты — в домах и укромных местах; настоящие выбираются по зерну
  const caches = HOUSES.filter((_, i) => i % 2 === 0).map(([x, y]) => spot(x + 1, y)).concat([[2, 29], [11, 22], [39, 31], [70, 30], [78, 26], [62, 1], [1, 1], [45, 21]].map(([x, y]) => spot(x, y)));
  // патрули — по дорогам сектора (маршрут строится по клеткам дороги от заданной точки)
  function roadRoute(x, y, n) { let c = spot(x, y); const S = sec(...c), out = [c], seen = new Set([c + '']);
    for (let i = 0; i < n; i++) { const nx = [[c[0] + 1, c[1]], [c[0] - 1, c[1]], [c[0], c[1] + 1], [c[0], c[1] - 1]].filter(([X, Y]) => walk(X, Y) && sec(X, Y) === S && !seen.has(X + ',' + Y));
      const r = nx.find(([X, Y]) => G[Y][X] === '=') || nx[0]; if (!r) break; out.push(r); seen.add(r + ''); c = r; } return out; }
  const PAT = [['Z01', 'Мародёры у моста', [['raider', 2]], 21, 26, 8], ['Z01', 'Патруль Серпа', [['raider', 2], ['dog', 1]], 6, 15, 10], ['Z01', 'Охрана путей', [['heavy', 1], ['raider', 1]], 20, 17, 9],
    ['Z02', 'Пыльные налётчики', [['raider', 3]], 36, 12, 10], ['Z02', 'Стая у ферм', [['dog', 3]], 38, 22, 10], ['Z02', 'Обходчики насосной', [['heavy', 1], ['drone', 1]], 48, 16, 9],
    ['Z03', 'Мёртвые из топи', [['zombie', 3]], 63, 19, 10], ['Z03', 'Стая у причала', [['dog', 3], ['zombie', 1]], 72, 20, 8],
    ['Z04', 'Горные егеря', [['heavy', 2], ['raider', 1]], 70, 3, 12], ['Z04', 'Снежные призраки', [['ghoul', 2], ['raider', 1]], 75, 7, 8],
    ['Z05', 'Охрана Омеги', [['drone', 2], ['heavy', 1]], 52, 6, 10], ['Z05', 'Портовый патруль', [['raider', 2], ['heavy', 1]], 42, 6, 10], ['Z05', 'Дозор на серпантине', [['heavy', 1], ['auto', 1]], 62, 6, 8],
    ['Z06', 'Гвардия на авеню', [['heavy', 2], ['auto', 1]], 21, 2, 12], ['Z06', 'Стража цитадели', [['heavy', 2], ['raider', 2]], 7, 5, 8], ['Z06', 'Ночная стража', [['heavy', 2], ['auto', 1], ['raider', 1]], 25, 5, 10],
    /* 2026-12-10: ещё патрули */
    ['Z01', 'Сборщики металлолома', [['raider', 3]], 28, 20, 9], ['Z01', 'Дозор аэродрома', [['raider', 2], ['dog', 1]], 6, 18, 9],
    ['Z02', 'Караван контрабандистов', [['raider', 2], ['heavy', 1]], 44, 27, 10], ['Z02', 'Шакалы карьера', [['dog', 2], ['raider', 1]], 41, 14, 9],
    ['Z03', 'Утопленники', [['zombie', 4]], 68, 16, 9], ['Z03', 'Мародёры станции', [['raider', 3]], 60, 20, 9],
    ['Z04', 'Перевальный дозор', [['heavy', 1], ['raider', 2]], 73, 4, 8], ['Z05', 'Дроны периметра', [['drone', 3]], 56, 3, 9],
    ['Z06', 'Патруль подземки', [['heavy', 1], ['auto', 1], ['raider', 2]], 15, 6, 10], ['Z06', 'Гвардейский разъезд', [['heavy', 2], ['raider', 2]], 24, 9, 9],
    /* большие части — ещё патрули */
    ['Z01', 'Бродячие псы', [['dog', 3]], 12, 22, 9], ['Z01', 'Падальщики Трещины', [['raider', 2]], 17, 28, 8], ['Z01', 'Дозор у ж/д', [['heavy', 1], ['raider', 1]], 26, 21, 9], ['Z01', 'Мародёры на развилке', [['raider', 2]], 14, 19, 9],
    ['Z03', 'Болотные твари', [['zombie', 3], ['dog', 1]], 75, 26, 9], ['Z03', 'Падальщики у брода', [['dog', 3]], 70, 29, 9], ['Z03', 'Лесные браконьеры', [['raider', 3]], 78, 18, 8], ['Z03', 'Ходячие с топи', [['zombie', 3]], 64, 26, 9], ['Z03', 'Сталкеры-одиночки', [['raider', 2], ['heavy', 1]], 56, 26, 9],
    ['Z02', 'Хлебные мародёры', [['raider', 3]], 34, 28, 9], ['Z02', 'Ржавые дроны', [['drone', 2], ['raider', 1]], 46, 21, 9]];
  const patrols = PAT.map(([S, name, units, x, y, n], i) => ({ id: 'op' + (i + 1), sec: S, name, units, route: roadRoute(x, y, n) }));
  const patPool = {}; for (const [x, y] of PAT.map(p => [p[3], p[4]]).concat(HOUSES, CARS)) { const r = roadRoute(x, y, 9), S = sec(r[0][0], r[0][1]); if (S && r.length >= 4) (patPool[S] = patPool[S] || []).push(r); }
  const map = {
    id: 'orinia', type: 'pve', pvp: true, big: true, name: 'Зона Оринии', short: 'Зона Оринии', dur: 60 * 60000, full: true, region: 1, pal: 'green', w: W, h: H,
    text: 'Крупнейшая вылазка: шесть частей и двенадцать регионов вдоль стены «Железный раскол». Старт в Трещине, между частями — переходы, выйти можно у блокпоста Трещины (E01) или у лесного причала (E02). Чем дальше на север — тем опаснее, самая опасная — Мёртвая Столица.',
    risk: 'Юг — ранние встречи, север и Столица — тяжёлые бои и босс. Здесь бывают и другие отряды. Лимит вылазки 60 минут. При неудаче сохраняется 50% стоимости добычи.',
    loot: 'Дома и машины для обыска, склады с охраной, тайники, хранилище цитадели',
    grid: G, hgt: HG, secGrid, sectors: SECT, regionPts: REG,
    danger: { Z01: 1, Z02: 1.12, Z03: 1.25, Z04: 1.4, Z05: 1.6, Z06: 1.9 },
    stormSec: ['Z04'], extractMs: 12000, trapN: 30, cacheN: 10,
    start: spot(18, 30), startName: 'S01 · ремонтный лагерь',
    exits: [(() => { const [x, y] = free(18, 29); return { id: 'E01', x, y, name: 'E01 · блокпост в Трещине' }; })(), (() => { const [x, y] = free(75, 20); return { id: 'E02', x, y, name: 'E02 · лесной причал' }; })()],
    gates: {}, cps, pois, boxes, caches, patrols, patPool,
    quests: [
      { id: 'o_tower', name: 'Принять сигнал вышки в Трещине', done: r => !!r.flags.tower1, rew: 0.4 },
      { id: 'o_pump', name: 'Пустить резервный насос', done: r => !!r.flags.npump, rew: 0.8 },
      { id: 'o_omega', name: 'Восстановить питание Омеги и вынести образец', done: r => !!r.extracted && r.cargo.some(c => c.k === 'sample'), rew: 2, onExtract: true, steps: [['Хранилище Омега — восстановить питание (образец у вас)', r => !!r.flags.omega], ['Эвакуироваться с образцом — засчитается при выходе', r => !!r.extracted && r.cargo.some(c => c.k === 'sample')]] },
      { id: 'o_crane', name: 'Вынести груз из доков Флота', done: r => !!r.extracted && !!r.flags.crane, rew: 1.6, onExtract: true, steps: [['Доки Флота — перенести контейнер краном', r => !!r.flags.crane], ['Эвакуироваться с грузом — засчитается при выходе', r => !!r.extracted && !!r.flags.crane]] },
      { id: 'o_citadel', name: 'Взять цитадель Падения', done: r => !!r.cleared.citadel, rew: 3 },
      { id: 'o_e02', name: 'Пройти до лесного причала (E02)', done: r => r.exitId === 'E02', rew: 1, onExtract: true }
    ],
    events: []
  };
  return { map };
})();
ZONE_MAPS.orinia = ZOR.map;
const ZONE_ORDER = ['orinia', 'overgrowth', 'newyear'];   // «Разлом» (rift) убран из выбора: вместо него — «Зона Оринии» с рейдами на игроков (решение игрока 2026-11-17)
// ключ клетки: для карт 16×16 — прежний (x + y·16, старые походы не ломаются), для больших — свой диапазон от 256
const zKey = (x, y) => (x < 16 && y < 16 ? x + y * 16 : 256 + x + y * 128);
const zIn = (x, y, M) => x >= 0 && y >= 0 && x < ((M && M.w) || 16) && y < ((M && M.h) || 16);
const zSec = (M, x, y) => (M.secGrid && M.secGrid[y] ? M.secGrid[y][x] || '' : '');   // сектор клетки (Зона Оринии)
const zRegion = (M, x, y) => { if (!M.regionPts) return null; const S = zSec(M, x, y); let best = null, bd = 1e9; for (const r of M.regionPts) { if (r.sec !== S) continue; const d = Math.hypot(r.x - x, r.y - y); if (d < bd) { bd = d; best = r; } } return best; };
const zCpAt = (M, x, y) => (M.cps ? M.cps.find(c => c.x === x && c.y === y) || null : null);   // блокпост в клетке
/* предложение блокпоста: шанс проскочить и цена взятки — от опасности сектора за ним (общие для правил и интерфейса) */
function zCpOffer(s, run, cp) {
  const M = ZONE_MAPS[run.map], L = Math.max(1, s.fighters[0].lvl), dz = Math.max((M.danger || {})[cp.secA] || 1, (M.danger || {})[cp.secB] || 1), now = run.busyUntil || 0;
  const camo = (run.camoUntil || 0) > now ? 0.2 : 0, scout = (run.droneUntil || 0) > now ? 0.1 : 0, st = run.kit && typeof zgCpBonus === 'function' ? zgCpBonus(run, M) : 0;
  return { sneak: Math.round(Math.max(0.15, Math.min(0.85, 0.55 - 0.18 * (dz - 1) + camo + scout + st)) * 100) / 100, sneakCost: 5, bribe: Math.round(lvlC(L) * 0.6 * dz / 10) * 10, dz };
}
const zHgt = (M, x, y) => (M.hgt && M.hgt[y] ? +M.hgt[y][x] || 0 : 0);   // высота клетки: 1 — холм, 2 — высота (обзор дальше, преимущество в бою)
const zTerr = (M, x, y) => ZT[M.grid[y][x]] || (M.gates && M.gates[M.grid[y][x]] ? ZT['='] : ZT['.']);
// проходимость клетки с учётом закрытых проходов (флаги похода)
/* летающий транспорт (дельталёт «Феникс»): исправный и с топливом летит над любыми клетками открытой карты — стены, скалы, границы секторов */
const zFly = (M, run) => { const V = run && run.kit && run.kit.veh; return !!(V && V.air && V.dur > 0 && !(V.fuel > 0 && !(run.fuel > 0)) && !M.indoor && !M.santa); };
function zWalk(M, run, x, y, fx, fy) {   // fx, fy — откуда шаг: границу сектора пешком не пересечь (только через переход)
  if (!zIn(x, y, M)) return false;
  if (zFly(M, run)) return true;
  if (fx != null && M.secGrid && zSec(M, x, y) !== zSec(M, fx, fy)) {   // границу сектора можно пересечь только через блокпост
    const into = zCpAt(M, x, y), out = zCpAt(M, fx, fy);
    if (!into && !(out && run && run.cpOk && run.cpOk[out.id])) return false;
  }
  const ch = M.grid[y][x];
  if (M.gates && M.gates[ch]) return !!(run && run.flags[M.gates[ch]]);
  return !!(ZT[ch] && ZT[ch].w);
}
const zMan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
// ГСЧ похода (состояние — в скрытой части s.zhid)
function zr(s) { const H = s.zhid; H.r = (H.r + 0x6D2B79F5) | 0; let t = Math.imul(H.r ^ (H.r >>> 15), 1 | H.r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
// позиция патруля в момент t: туда-обратно по маршруту, шаг — patrolStepMs
// встреча с отрядом: патруль стоит на месте и ждёт боя (время для него «заморожено» на моменте встречи);
// run.pHold[id] — сколько патруль простоял в прошлых встречах (после отступления идёт дальше с того же места, без рывка)
/* 2026-12-10: убитый патруль возвращается через 1–3 мин (ZONE_CFG.patBack) на случайном маршруте своей части */
const zPatDead = (run, P, t) => !!run.cleared[P.id] && !(run.pBack && run.pBack[P.id] && t >= run.pBack[P.id].at);
/* павшие в бою Зоны встают после боя с ZONE_CFG.reviveHp здоровья, если в отряде кто-то устоял (весь отряд пал — поход проигран) */
function zRevive(run, t) { if (!run.squad.some(id => run.hp[id] > 0)) return []; const up = []; for (const id of run.squad) if (run.hp[id] === 0) { run.hp[id] = ZONE_CFG.reviveHp; up.push(id); } if (up.length) zLog(run, t, 'Павшие пришли в себя: здоровье ' + Math.round(ZONE_CFG.reviveHp * 100) + '%. Подлечите их аптечками.'); return up; }
function zPatrolAt(P, run, t) {
  const F = run.fight; if (F && F.kind === 'patrol' && F.ref === P.id && F.at != null) t = Math.min(t, F.at);
  const hold = (run.pHold && run.pHold[P.id]) || 0, B = run.pBack && run.pBack[P.id], M = ZONE_MAPS[run.map], R = B && M.patPool && M.patPool[P.sec] && M.patPool[P.sec][B.r] || P.route, t0 = B ? B.at : run.started;
  const n = R.length, per = Math.max(1, 2 * n - 2), k = Math.floor(Math.max(0, t - t0 - hold) / ZONE_CFG.patrolStepMs) % per;
  return R[k < n ? k : per - k];
}
const zStorm = (run, t) => { const M = ZONE_MAPS[run.map]; if (M.indoor) return false; if (!M.ny && !(M.stormSec && run.cell && M.stormSec.includes(zSec(M, run.cell[0], run.cell[1])))) return false; const e = t - run.started; return ZONE_CFG.storms.some(([a, d]) => e >= a && e < a + d); };
// радиус обзора: открывает местность и показывает патрули (они скрытны — видны только в этом радиусе); ПНВ расширяет
const zVis = (run, t) => Math.max(1, zVis0(run, t) + (typeof zgVisAdd === 'function' && run.kit ? zgVisAdd(run, t) : 0) + (zFly(ZONE_MAPS[run.map], run) ? ZONE_CFG.airVis : 0));   // в полёте (дельталёт) видно дальше
const zVis0 = (run, t) => { const st = zStorm(run, t), M0 = ZONE_MAPS[run.map]; return (run.cell && M0.hgt ? zHgt(M0, run.cell[0], run.cell[1]) : 0) + (st ? 1 : ZONE_CFG.vis) + (t < (run.nvgUntil || 0) ? (st ? ZONE_CFG.nvg.storm : ZONE_CFG.nvg.add) : 0); };
const zWeight = run => run.cargo.reduce((a, c) => a + c.w, 0);   // прежний «вес» (PvP «Разлом» и старые походы); Зона 2.0 — слоты (zgUsed / zgCapOf)
const zSeenHas = (run, x, y) => run.seen.indexOf(zKey(x, y)) >= 0;
function zReveal(run, x, y, r) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.abs(dx) + Math.abs(dy) > r) continue; const X = x + dx, Y = y + dy;
    if (zIn(X, Y, ZONE_MAPS[run.map]) && !zSeenHas(run, X, Y)) run.seen.push(zKey(X, Y));
  }
}
const zLog = (run, t, msg) => { run.log.unshift({ t, m: msg }); if (run.log.length > 40) run.log.length = 40; };

/* ---------- добыча ---------- */
const ZRES_V = { wood: 3, coal: 4, iron: 5, chips: 15 };
function zLootRoll(s, L, tier, ny) {
  // новогодний сезон: ёлочная игрушка (для ёлки в лагере, «Особое») — 16% броска, ценный контейнер чаще и с редкими
  if (ny && NY_SCALE.on && zr(s) < 0.16 + 0.06 * tier) {   // 2026-12-10: только в новогодних зонах (в Оринии ёлочных игрушек нет)
    const key = toyRoll(zr(s), tier * 0.5); return { k: 'item', key, n: 1, w: 1, v: 60 * TOYS[key].pts, name: ITEMS[key].name }; }
  // ценные контейнеры (tier ≥ 2 — опасные сектора, тайники, охраняемые точки): чертежи красной брони, 1–5 шт.
  const R = zr(s) * 100; let acc = 0, kind = 'mat';
  for (const [k, w] of ZONE_CFG.loot) { acc += w; if (R < acc) { kind = k; break; } }
  if (tier >= 2 && kind === 'mat' && zr(s) < 0.2) kind = 'sch';   // 2026-12-10: чертежи реже (было 12% броска, 0.4 в ценных, 1–3+tier шт.)   // ценный контейнер — чаще чертежи
  if (kind === 'gear' && L > ZONE_CFG.gearMaxLvl) kind = 'sch';   // целое снаряжение — только начального уровня
  if (kind === 'zm' && typeof zgLootZm === 'function') return zgLootZm(s, L, tier);   /* Зона 2.0: материалы, схемы, канистры */
  if (kind === 'zm') kind = 'mat';
  if (kind === 'mat') {
    const r = ['wood', 'coal', 'iron', 'chips'][Math.floor(zr(s) * 4)], n = (r === 'chips' ? 2 : 6) + Math.floor(zr(s) * (r === 'chips' ? 3 : 8)) + tier * 2;
    return { k: 'mat', res: r, n, w: 1, v: n * ZRES_V[r], name: RES[r].name + ' ×' + n };
  }
  if (kind === 'cons') {
    if (zr(s) < 0.35) {   // баф (напиток, энергетик, батончик…) под уровень
      const rows = BUFFS.filter(r => !(r[9] && r[9].ny) && !/^ny_/.test(r[0])), r = rows[Math.floor(zr(s) * rows.length)], key = bestQ(r[0], Math.min(LVL_MAX, L + tier * 4));
      return { k: 'item', key, n: 1, w: 1, v: ITEMS[key].price || 60, name: ITEMS[key].name };
    }
    const fam = ['gren', 'med', 'stim', 'ammo', 'stun', 'med'][Math.floor(zr(s) * 6)], key = consFor(fam, Math.min(LVL_MAX, L + tier * 4));
    return { k: 'item', key, n: 1, w: 1, v: ITEMS[key].price, name: ITEMS[key].name };
  }
  if (kind === 'box') {   // иногда — целый ящик (расходка или напитки)
    const key = zr(s) < 0.5 ? 'box_cons' : 'box_drink';
    return { k: 'item', key, n: 1, w: 2, v: 300 + 20 * L, name: ITEMS[key].name };
  }
  if (kind === 'sch') {   // чертежи: брони или оружия; в новогодней Зоне — схемы «Арсенала» и «Полярника»
    const n = 1;   // 2026-12-10: по одному чертежу за находку
    const key = ny && NY_SCALE.on ? (zr(s) < 0.5 ? 'sch_w' : 'sch_a') : zr(s) < 0.4 ? WPN_SCH : RED_KEYS[Math.floor(zr(s) * RED_KEYS.length)];
    return { k: 'item', key, n, w: 1, v: 150 * n, name: ITEMS[key].name + ' ×' + n };
  }
  if (kind === 'gear') {   // только начальное снаряжение (командир до ZONE_CFG.gearMaxLvl)
    const key = dropFor(s, { tier: Math.min(2, 1 + tier) }) || 'ak';
    return { k: 'item', key, n: 1, w: 4, v: ITEMS[key].price, name: ITEMS[key].name };
  }
  return { k: 'spec', n: 1, w: 2, v: 400 + 40 * L, name: 'Особый компонент', res: { chips: 6 + tier * 2, parts: 3 + tier } };
}
function zLootBox(s, L, n, tier, ny) { const a = []; for (let i = 0; i < n; i++) a.push(zLootRoll(s, L, tier, ny)); return a; }
const zCargoAdd = (run, e) => { e.id = 'c' + (run.nid++); run.cargo.push(e); return e; };

/* «В гостях у Деда Мороза»: в каждой куче подарков — одна случайная игрушка; ключ от гаража и звезда — в двух разных случайных кучах */
const ZSANTA = { toys: [['zt_ball', 50], ['zt_car', 33], ['zt_bear', 17]], tree: 0.35 };   // tree — шанс ёлочной игрушки в куче вместе с простой (2026-12-10)
function zSantaLoot(s, M) {
  const pick = () => { let r = zr(s) * 100; for (const [k, w] of ZSANTA.toys) { if ((r -= w) < 0) return k; } return ZSANTA.toys[0][0]; };
  for (const b of M.boxes) { const key = pick(); s.zhid.loot[b.id] = [{ k: 'item', key, n: 1, w: 1, v: 30 * ITEMS[key].spark, name: ITEMS[key].name }];
    if (zr(s) < ZSANTA.tree) { const tk = toyRoll(zr(s), 0); s.zhid.loot[b.id].push({ k: 'item', key: tk, n: 1, w: 1, v: 60 * TOYS[tk].pts, name: ITEMS[tk].name }); } }
  const ids = M.boxes.map(b => b.id), kb = ids.splice(Math.floor(zr(s) * ids.length), 1)[0], sb = ids[Math.floor(zr(s) * ids.length)];
  s.zhid.loot[kb].push({ k: 'quest', key: 'gkey', n: 1, w: 1, v: 0, name: 'Ключ от гаража' });
  s.zhid.loot[sb].push({ k: 'quest', key: 'star', n: 1, w: 1, v: 0, name: 'Звезда для ёлки' });
}
/* ---------- доступ к картам ---------- */
function zoneAccess(s, id) {
  const M = ZONE_MAPS[id]; if (!M) return 'Нет такой карты.';
  const st = s.zst || {};
  if (!(s.cleared && s.cleared.s1m1)) return 'Пройдите обучение: первую миссию кампании.';
  if (M.type === 'pvp' && !(st.pveOk > 0)) return 'PvP откроется после первого успешного выхода из PvE-похода.';
  return null;
}
const ZALIAS = ['Ворон', 'Шакал', 'Сыч', 'Гюрза', 'Кайман', 'Барсук', 'Пепел', 'Клык', 'Тень', 'Рысь', 'Ржавый', 'Дым', 'Гром', 'Лис', 'Кобра', 'Филин', 'Варан', 'Ястреб', 'Беркут', 'Мамба'];
/* ---------- рейды в «Зоне Оринии»: только внутренние команды сервера (server/src/zone-raid.js) ----------
   Клиент их отправить не может: их нет в схеме запросов, и они требуют p.__srv. Сервер берёт снимки обоих отрядов (zoneRaidSnap),
   считает бой и применяет итог к каждому (zoneRaidApply): здоровье, добыча, защита от повторного рейда. */
const ZRAID = { lootShare: 0.6, safeMs: 120000 };
function zRaidCell(run, now) { if (run.path && run.path.length && now < run.busyUntil) { let c = run.from || run.cell; for (const st of run.path) if (st.t <= now) c = [st.x, st.y]; return c; } return run.cell; }
function zoneRaidInternal(s, action, p, now) {
  if (p.__srv !== true) throw new GameError('Неизвестное действие.');
  if (!s.zone || s.zone.state === 'done') throw new GameError('Поход не идёт.');
  zoneSync(s, now); const run = s.zone; if (!run || run.state === 'done') throw new GameError('Поход не идёт.');
  const M = ZONE_MAPS[run.map];
  if (action === 'zoneRaidSnap') {
    const fs = run.squad.map(id => s.fighters.find(f => f.id === id)).filter(f => f && run.hp[f.id] > 0), cell = zRaidCell(run, now), rg = zRegion(M, cell[0], cell[1]);
    return { state: run.state, map: run.map, cell, busy: now < run.busyUntil - 50 || !!run.act, extracting: !!(run.act && run.act.kind === 'extract'), alias: run.alias || 'Отряд', safe: run.raidSafeUntil || 0,
      units: fs.map(f => Object.assign(unitOf(f, s.faction), { hpf: run.hp[f.id] })), cargo: run.cargo.map(c => Object.assign({}, c)), region: rg && rg.art ? rg.art : M.region };
  }
  // zoneRaidApply: { won, vs (позывной соперника), hp {fid: доля}, remove [id], add [предметы], attacker }
  for (const fid in (p.hp || {})) if (fid in run.hp) run.hp[fid] = Math.max(0, Math.min(1, Math.round((+p.hp[fid] || 0) * 1000) / 1000));
  const lost = []; if (Array.isArray(p.remove)) run.cargo = run.cargo.filter(c => { if (c.k !== 'quest' && p.remove.includes(c.id)) { lost.push(c.name); return false; } return true; });
  const got = []; for (const e of Array.isArray(p.add) ? p.add : []) { const c = Object.assign({}, e, { prev: true }); delete c.id; got.push(zGive(run, c, run.cell[0], run.cell[1]) ? c.name : c.name + ' (лежит рядом)'); }
  run.fights++; run.rev++;
  const vs = String(p.vs || 'отряд').slice(0, 24);
  if (p.won) { run.raidSafeUntil = 0; zLog(run, now, (p.attacker ? 'Рейд на «' + vs + '»' : 'Отряд «' + vs + '» напал на вас') + ': победа. Добыча: ' + (got.join(', ') || 'нет')); }
  else { run.raidSafeUntil = now + ZRAID.safeMs; zLog(run, now, (p.attacker ? 'Рейд на «' + vs + '»' : 'Отряд «' + vs + '» напал на вас') + ': поражение.' + (lost.length ? ' Потеряно: ' + lost.join(', ') + '.' : '') + ' Две минуты на вас нельзя напасть.'); }
  zRevive(run, now);
  let end = null; if (!run.squad.some(id => run.hp[id] > 0)) end = zoneEnd(s, now, 'defeat');
  return { got, lost, end: !!end };
}
// новогодняя Зона (2026-11-29): снабжение бесконечное — шаги, обыск и действия его не тратят
const zInf = run => !!(run && ZONE_MAPS[run.map] && ZONE_MAPS[run.map].ny);
/* ---------- старт похода ---------- */
function zoneStart(s, mapId, now, pass, kind) {
  const M = ZONE_MAPS[mapId];
  if (s.zone && s.zone.state !== 'done') throw new GameError('Поход уже идёт.');
  const why = zoneAccess(s, mapId); if (why) throw new GameError(why);
  if (M.type === 'pvp') throw new GameError('PvP-полигон работает через очередь игроков (кнопка «Встать в очередь»).');
  if (s.active) throw new GameError('Сначала завершите текущий бой.');
  if (s.energy < ZONE_CFG.entry) throw new GameError('Нужно ' + ZONE_CFG.entry + ' энергии на вход.');
  const fs = s.squad.map(id => findFighter(s, id));
  if (fs.some(f => f.hurt > now)) throw new GameError('В отряде есть раненые. Вылечите их перед походом.');
  const T = zonePay(s, now, pass);
  if (s.energy >= energyMax()) s.energyAt = now;
  s.energy -= ZONE_CFG.entry;
  const tk = zoneCharge(s, T);
  const seed = (rnd(s) * 4294967296) | 0;
  s.zhid = { r: seed ^ 0x5bd1e995, loot: {}, caches: [], rolled: {} };
  const res = {}; for (const k of BAT_ITEMS) { const n = batHave(s, k); if (n) res[k] = n; }   // резерв: вся расходка рюкзака
  const run = { id: 'z' + now.toString(36), map: mapId, mode: M.type, balance: ZONE_CFG.balance, seed, state: 'active', started: now, endsAt: Number.isFinite(T.end) ? T.end : now + M.dur, tk,   // 2026-11-29: поход идёт до закрытия Зоны (окно ровно час), без окна (пропуск) — M.dur
   
    cell: M.start.slice(), prev: M.start.slice(), busyUntil: now, path: [],
    supplies: ZONE_CFG.supplies + (typeof clanBonus === 'function' ? clanBonus(s, 'zone') : 0),   // + «Снабженцы Зоны» клана
    heat: M.ny && !M.indoor ? ZONE_CFG.heat.start : null,
    cargo: [], nid: 1, hp: {}, squad: fs.map(f => f.id), res, used: {}, flags: {}, items: {}, cleared: {}, searched: {}, found: {}, ground: {}, caches: [],
    spotted: {}, seen: [], act: null, fight: null, log: [], events: [], spark: 0, fights: 0, rev: 1,
    traps: [], trapsDone: {}, camoUntil: 0, droneUntil: 0, nvgUntil: 0, zcUsed: {} };
  fs.forEach(f => { run.hp[f.id] = 1; });
  if (typeof zgRunInit === 'function') {   /* Зона 2.0: снимок снаряжения и транспорта, погода, тип похода (разведка — до 20 минут) */
    const KD = ZG.kinds[kind] || ZG.kinds.exped; if (KD.dur) run.endsAt = Math.min(run.endsAt, now + KD.dur);
    zgRunInit(s, run, M, now, kind);
  }
  const zgDg = (x, y) => (M.danger ? M.danger[zSec(M, x, y)] || 1 : 1), zgCtx = dg => { if (typeof zgRunInit === 'function') ZG_CTX = { exped: run.kind !== 'scout', dg }; };
  // содержимое контейнеров и настоящие тайники — по зерну, сразу при создании (повторный вход не перебрасывает)
  const L = s.fighters[0].lvl;
  if (M.santa) zSantaLoot(s, M);
  else for (const b of M.boxes) zgCtx(zgDg(b.x, b.y)), s.zhid.loot[b.id] = zLootBox(s, L, b.t === 'car' ? 2 : b.rare ? 3 : b.t === 'house' ? 1 + (zr(s) < 0.5 ? 1 : 0) : 1 + (zr(s) < 0.35 ? 1 : 0), (b.rare ? 2 : b.t === 'car' ? 1 : 0) + (b.tier || 0), !!M.ny), (b.t === 'car' && typeof zgCarPart === 'function' && run.kit && (() => { const p = zgCarPart(s); if (p) s.zhid.loot[b.id].push(p); })());
  const cand = M.caches.slice(); for (let i = 0; i < (M.cacheN || 2) && cand.length; i++) { const c = cand.splice(Math.floor(zr(s) * cand.length), 1)[0], id = 'cache' + i; s.zhid.caches.push({ id, x: c[0], y: c[1] }); zgCtx(zgDg(c[0], c[1])); s.zhid.loot[id] = zLootBox(s, L, 2, 2, !!M.ny); }
  // события: из списка карты выбираются 2 (у зимней — метели всегда)
  const ev = M.events.slice(); while (ev.length > 2) ev.splice(Math.floor(zr(s) * ev.length), 1); run.events = ev;
  zgCtx(1);
  if (ev.includes('courier')) { run.courier = { x: 9, y: 8, from: now + 4 * 60000, to: now + 6 * 60000 }; s.zhid.loot.courier = zLootBox(s, L, 2, 2, !!M.ny); }
  if (ev.includes('leak')) run.leak = { from: now + 5 * 60000, to: now + 9 * 60000 };
  if (M.trail) s.zhid.loot.trail = zLootBox(s, L, 2, 1, !!M.ny);
  if (M.big && M.secGrid) {   // «Состав Р»: в секторе Z06 — предел на поход и скрытые тайники (видны, только когда отряд наступит)
    const Z = PR.zone; s.zhid.prCap = Z.capMin + Math.floor(zr(s) * (Z.capMax - Z.capMin + 1)); s.zhid.prc = [];
    const busy = new Set([...M.pois.map(p => p.x + ',' + p.y), ...M.exits.map(e => e.x + ',' + e.y), ...M.boxes.map(b => b.x + ',' + b.y)]), cand = [];
    for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) { const ch = M.grid[y][x]; if (ZT[ch] && ZT[ch].w && !ZT[ch].in && !busy.has(x + ',' + y) && zSec(M, x, y) === Z.sec) cand.push([x, y]); }
    for (let i = 0; i < Z.caches && cand.length; i++) { const c = cand.splice(Math.floor(zr(s) * cand.length), 1)[0]; s.zhid.prc.push({ x: c[0], y: c[1] }); }
    run.pr = 0; run.prc = [];
  }
  s.zhid.traps = zTrapRoll(s, M);
  if (M.big) run.alias = ZALIAS[Math.floor(zr(s) * ZALIAS.length)] + '-' + (10 + Math.floor(zr(s) * 90));   // позывной в Зоне (другие игроки видят только его)
  zReveal(run, run.cell[0], run.cell[1], ZONE_CFG.vis);
  zLog(run, now, 'Отряд вошёл' + (run.alias ? ' под позывным «' + run.alias + '»' : '') + ': ' + M.name + (M.startName ? ' (' + M.startName + ')' : '') + '. До конца похода ' + Math.round((run.endsAt - now) / 60000) + ' мин.');
  s.zone = run;
  return { map: mapId };
}
/* ловушки похода: 4 на клетках дорог и пустырей, не ближе 3 шагов от входа и не на объектах */
function zTrapRoll(s, M) {
  const busy = new Set([...M.pois.map(p => p.x + ',' + p.y), ...M.exits.map(e => e.x + ',' + e.y), ...M.boxes.map(b => b.x + ',' + b.y), ...M.caches.map(c => c[0] + ',' + c[1]), ...(M.trail || []).map(c => c[0] + ',' + c[1])]);
  const cand = [];
  for (let y = 0; y < (M.h || 16); y++) for (let x = 0; x < (M.w || 16); x++) {
    const ch = M.grid[y][x]; if (!ZT[ch] || !ZT[ch].w || ZT[ch].in || busy.has(x + ',' + y) || zMan([x, y], M.start) < 3) continue;
    cand.push([x, y]);
  }
  const out = {}, kinds = Object.keys(ZTRAP);
  for (let i = 0; i < (M.trapN || 4) && cand.length; i++) { const c = cand.splice(Math.floor(zr(s) * cand.length), 1)[0]; out[c[0] + ',' + c[1]] = kinds[Math.floor(zr(s) * kinds.length)]; }
  return out;
}
// ловушка в клетке: набор сапёра обезвреживает, иначе срабатывает. Возвращает задержку шага (капкан) или 0
function zTrap(s, run, x, y, t) {
  const k = x + ',' + y, kind = s.zhid && s.zhid.traps && s.zhid.traps[k];
  run.trapsDone = run.trapsDone || {}; run.traps = run.traps || [];
  if (!kind || run.trapsDone[k]) return 0;
  run.trapsDone[k] = 1; if (run.traps.indexOf(k) < 0) run.traps.push(k);
  run.trapKind = run.trapKind || {}; run.trapKind[k] = kind;   // вид известной ловушки — для понятного значка на карте
  { const V = run.kit && run.kit.veh; if (V && V.air && V.dur > 0 && !(V.fuel > 0 && !(run.fuel > 0))) { zLog(run, t, 'Дельталёт пролетел над ловушкой: ' + ZTRAP[kind].name.toLowerCase() + '.'); return 0; } }
  s.zc = s.zc || {};
  if ((s.zc.zc_kit || 0) > 0) { s.zc.zc_kit--; run.zcUsed = run.zcUsed || {}; run.zcUsed.zc_kit = (run.zcUsed.zc_kit || 0) + 1; zLog(run, t, 'Набор сапёра: ' + ZTRAP[kind].name.toLowerCase() + ' обезврежена.'); return 0; }
  zLog(run, t, ZTRAP[kind].text);
  if (kind === 'mine') { const dm = 0.12 * (run.kit ? 1 - zgAnom(run) : 1); for (const id in run.hp) if (run.hp[id] > 0) run.hp[id] = Math.max(0.05, Math.round((run.hp[id] - dm) * 1000) / 1000); if (run.kit) zgWear(run, t, ZG.veh.mineDur, 'растяжка'); return 0; }
  if (kind === 'gas') { if (!zInf(run)) run.supplies = Math.max(0, run.supplies - Math.round(10 * (run.kit ? 1 - zgChem(run) : 1))); return 0; }
  return 6000;   // капкан
}
/* ---------- встречи и события по пути ---------- */
function zGuardAt(M, run, x, y) { return M.pois.find(p => p.x === x && p.y === y && p.guard && !run.cleared[p.id]); }
function zPatrolNear(M, run, x, y, t) {
  if (t < (run.camoUntil || 0)) return null;   // маскировочный плащ: патрули не замечают
  for (const P of M.patrols) { if (zPatDead(run, P, t) || (run.calm && run.calm[P.id] > t) || (P.sec && P.sec !== zSec(M, x, y))) continue; const p = zPatrolAt(P, run, t); if (zMan(p, [x, y]) <= ZONE_CFG.detect) return P; }
  return null;
}
function zMeet(run, kind, def, ref, t) {
  run.state = 'inCombat'; run.fight = { kind, ref, name: def.name, units: def.units, waves: def.waves || 1, boss: !!def.boss, mini: !!def.mini, at: t };
  run.busyUntil = t; zLog(run, t, 'Встреча: ' + def.name + '!');
}
// шаг в клетку (x,y) в момент t: обзор, тайники, опасности, следы, курьер
function zEnter(s, M, run, x, y, t) {
  const vis = zVis(run, t); zReveal(run, x, y, vis);
  for (const P of M.patrols) if (!zPatDead(run, P, t) && !run.spotted[P.id]) { const p = zPatrolAt(P, run, t); if (zMan(p, [x, y]) <= vis) run.spotted[P.id] = 1; }
  for (const c of s.zhid.caches) {   // скрытый тайник: проверка один раз на клетку за поход
    if (run.caches.some(k => k.id === c.id) || zMan([c.x, c.y], [x, y]) > 1) continue;
    const key = c.id + '@' + x + ',' + y; if (s.zhid.rolled[key]) continue; s.zhid.rolled[key] = 1;
    if (zr(s) < Math.min(0.9, ZONE_CFG.cacheChance + (run.kit ? (run.kit.st.cache || 0) / 100 : 0)) || (c.x === x && c.y === y)) { run.caches.push({ id: c.id, x: c.x, y: c.y }); zLog(run, t, 'Найден скрытый тайник!'); }
  }
  for (const c of (s.zhid.prc || [])) if (!c.got && c.x === x && c.y === y) {   // тайник «Состава Р»: только если наступить
    c.got = 1; (run.prc = run.prc || []).push([x, y]); const n = 1 + (zr(s) < 0.5 ? 1 : 0);
    if (!zPrGive(s, run, M, x, y, t, n, 'Под ногами — тайник «Состава Р»')) zLog(run, t, 'Тайник «Состава Р» пуст: на этот поход вы собрали всё, что могли.');
  }
  if (run.leak && t >= run.leak.from && t < run.leak.to && M.grid[y][x] === '~' && !(run.kit && run.kit.noLeak)) {   // аварийный выброс: затопленные дворы отравлены (комплект «Омега» — защищает)
    const dm = Math.round(0.06 * (run.kit ? 1 - zgChem(run) : 1) * 1000) / 1000;
    for (const id in run.hp) if (run.hp[id] > 0) run.hp[id] = Math.max(0.05, Math.round((run.hp[id] - dm) * 1000) / 1000);
    zLog(run, t, 'Аварийный выброс: отряд надышался химикатов (−' + Math.round(dm * 100) + '% здоровья).');
  }
  if (run.courier && !run.flags.courier && t >= run.courier.from && t < run.courier.to && run.courier.x === x && run.courier.y === y) {
    run.flags.courier = 1; (s.zhid.loot.courier || []).forEach(e => zGive(run, e, x, y)); zLog(run, t, 'Дрон-курьер перехвачен — груз ваш!');
  }
  if (M.trail && !run.flags.trail) {
    const k = run.trailN || 0, p = M.trail[k];
    if (p && p[0] === x && p[1] === y) { run.trailN = k + 1; if (run.trailN >= M.trail.length) { run.flags.trail = 1; (s.zhid.loot.trail || []).forEach(e => zGive(run, e, x, y)); zLog(run, t, 'Потерянный груз найден!'); } else zLog(run, t, 'Свежие следы груза ведут дальше…'); }
  }
}
function zPrGive(s, run, M, x, y, t, n, why, any) {   // any — в любом секторе (обыск, 2026-12-15)
  if (!s.zhid || !s.zhid.prCap || (!any && zSec(M, x, y) !== PR.zone.sec)) return 0;
  if (n <= 0) return 0;   // 2026-12-15 (владелец): предела за поход больше нет — prCap только признак большой Зоны
  run.pr = (run.pr || 0) + n; zLog(run, t, why + ': Р-осколки ×' + n + ' (всего в походе ' + run.pr + ').');
  if (run.lastFind && run.lastFind.t === t) run.lastFind.items.push({ k: 'pr', n, name: 'Р-осколки ×' + n, w: 0 });
  return n;
}
const zPrRoll = (s, ch) => !!(s.zhid && s.zhid.prCap) && zr(s) < ch;
// добыча в рюкзак похода, если хватает места; иначе остаётся на земле в этой клетке
// последняя находка (обыск, победа над охраной) — клиент показывает её окном с иконками
function zFind(run, t, title, items, ground) { run.lastFind = { n: (run.lastFind ? run.lastFind.n : 0) + 1, t, title, items: items.map(e => ({ k: e.k, key: e.key, res: e.res, n: e.n, name: e.name, w: e.w, ground: ground.has(e) ? 1 : 0 })) }; }
function zGive(run, e, x, y) {
  if (run.kit) { const left = zgAdd(run, e); if (!left.length) return e; zgGround(run, x, y, left); return null; }   /* Зона 2.0: слоты и стопки; лишнее — на землю, не теряется */
  if (zWeight(run) + e.w <= ZONE_CFG.cap) return zCargoAdd(run, e);
  const k = x + ',' + y; (run.ground[k] = run.ground[k] || []).push(e); return null;
}
/* ---------- движение ---------- */
function zoneMove(s, p, now) {
  const run = s.zone, M = ZONE_MAPS[run.map];
  if (run.state !== 'active') throw new GameError(run.state === 'inCombat' ? 'Сначала бой.' : 'Поход завершён.');
  if (now < run.busyUntil - 50) throw new GameError('Отряд ещё идёт.');
  if (run.act) throw new GameError('Отряд занят: ' + run.act.name + '.');
  if (run.cpAt) throw new GameError('Вы на блокпосте — выберите, что делать.');
  const path = Array.isArray(p.path) ? p.path.slice(0, M.big ? 160 : 40) : [];
  if (!path.length) throw new GameError('Нет маршрута.');
  let t = Math.max(now, run.busyUntil), cur = run.cell.slice(); const steps = [];
  run.held = null;
  run.moveAt = t;   // когда отряд тронулся (полоса и таймер «в пути»)
  run.from = cur.slice();   // откуда начат маршрут (клиент ведёт метку отряда по шагам)
  for (let i = 0; i < path.length; i++) {
    const [x, y] = path[i];
    if (!zIn(x, y, M) || zMan([x, y], cur) !== 1) throw new GameError('Ходить можно только на соседнюю клетку.');
    if (!zWalk(M, run, x, y, cur[0], cur[1])) { if (!i) throw new GameError('Туда не пройти: ' + (M.secGrid && zSec(M, x, y) !== zSec(M, cur[0], cur[1]) ? 'граница сектора — нужен переход.' : M.gates && M.gates[M.grid[y][x]] ? 'проход закрыт.' : zTerr(M, x, y).n + '.')); break; }
    let ms = zTerr(M, x, y).hard ? ZONE_CFG.hardMs : ZONE_CFG.stepMs;
    if (run.kit) ms = zgStepMs(run, M, x, y, t, ms);   /* Зона 2.0 */
    else if (zWeight(run) > ZONE_CFG.cap * ZONE_CFG.slowAt) ms *= ZONE_CFG.slowMul;
    if (M.ny && !M.indoor) { const H = ZONE_CFG.heat; if (run.heat <= 0) ms *= H.zeroMul; else if (run.heat < H.slow) ms *= H.slowMul; }
    t += Math.round(ms);
    if (t > run.endsAt) break;
    run.prev = cur; cur = [x, y]; run.cell = cur.slice(); steps.push({ x, y, t });
    if (!zInf(run)) run.supplies = Math.max(0, run.supplies - ZONE_CFG.cost.move);
    if (run.kit) zgStepWear(run, M, x, y);
    if (M.ny && !M.indoor && !zTerr(M, x, y).in) run.heat = Math.max(0, run.heat - (zStorm(run, t) ? ZONE_CFG.heat.storm : ZONE_CFG.heat.open));
    zEnter(s, M, run, x, y, t);
    { const cp = zCpAt(M, x, y); if (cp && !(run.cpOk && run.cpOk[cp.id])) { run.cpAt = { id: cp.id, from: run.prev.slice() }; zLog(run, t, cp.name + ': охрана требует остановиться.'); break; } }
    const G = zGuardAt(M, run, x, y); if (G) { zMeet(run, 'poi', G.guard, G.id, t); break; }
    const P = zPatrolNear(M, run, x, y, t); if (P) { if (run.kit && zgAvoid(s, run, M, x, y, t, 'patrol')) { (run.calm = run.calm || {})[P.id] = t + 2 * ZONE_CFG.patrolStepMs; zLog(run, t, P.name + ' прошёл рядом и не заметил отряд.'); } else { zMeet(run, 'patrol', P, P.id, t); break; } }
    const hold = zTrap(s, run, x, y, t); if (hold) { run.held = { start: t, until: t + hold }; t += hold; break; }   // капкан: отряд стоит, маршрут прерван (клиент показывает таймер)
    if (run.kit && zgStepEvents(s, run, M, x, y, t) === 'stop') break;   /* Зона 2.0: засада, торговец — отряд останавливается */
    if (run.state === 'done') break;
  }
  run.busyUntil = t; run.path = steps; run.rev++;
  return { steps: steps.length };
}
/* ---------- блокпост: бой, проскочить, взятка, отойти ---------- */
function zCpSide(M, cp, from) { return zSec(M, from[0], from[1]) === cp.secA ? cp.b : cp.a; }   // куда выходит отряд при успехе — на сторону, противоположную той, откуда пришёл
function zCpPass(run, M, cp, t, how) { const to = zCpSide(M, cp, run.cpAt.from); run.prev = run.cell.slice(); run.cell = to.slice(); run.cpAt = null; zReveal(run, to[0], to[1], ZONE_CFG.vis + 1); run.rev++; zLog(run, t, cp.name + ': ' + how + ' Отряд прошёл в ' + zSec(M, to[0], to[1]) + '.'); }
function zCpBack(run, cp, t, why) { const fr = run.cpAt.from; run.cell = fr.slice(); run.prev = fr.slice(); run.cpAt = null; run.rev++; zLog(run, t, cp.name + ': ' + why + ' Отряд отброшен назад — чтобы попробовать снова, наступите на блокпост.'); }
function zoneCp(s, p, now) {
  const run = s.zone, M = ZONE_MAPS[run.map]; if (run.state !== 'active') throw new GameError('Сейчас нельзя.');
  if (!run.cpAt) throw new GameError('Вы не на блокпосте.');
  if (now < run.busyUntil - 50) throw new GameError('Отряд ещё идёт.');
  const cp = M.cps.find(c => c.id === run.cpAt.id); if (!cp) { run.cpAt = null; throw new GameError('Блокпоста нет.'); }
  const how = String(p.how || ''), O = zCpOffer(s, run, cp);
  if (how === 'leave') { zCpBack(run, cp, now, 'вы отошли.'); return { how }; }
  if (how === 'bribe') {
    const ps = zpPs(O.bribe); if (zpHaveS(s) < ps) throw new GameError('Охрана хочет ' + ps + ' Р-осколков, а у вас ' + zpHaveS(s) + '.');
    zpPay(s, ps); zCpPass(run, M, cp, now, 'охрана взяла ' + ps + ' Р-осколков и отвернулась.'); return { how, ok: true, cost: ps };
  }
  if (how === 'sneak') {
    if (!zInf(run) && run.supplies < O.sneakCost) throw new GameError('Не хватает снабжения (нужно ' + O.sneakCost + ').');
    if (!zInf(run)) run.supplies -= O.sneakCost;
    if (zr(s) < O.sneak) { zCpPass(run, M, cp, now, 'отряд проскочил незамеченным.'); return { how, ok: true }; }
    for (const id in run.hp) if (run.hp[id] > 0) run.hp[id] = Math.max(0.05, Math.round((run.hp[id] - 0.08) * 1000) / 1000);
    zCpBack(run, cp, now, 'отряд заметили и обстреляли (−8% здоровья).'); return { how, ok: false };
  }
  if (how === 'fight') { zMeet(run, 'cp', { name: 'Гарнизон: ' + cp.name, units: cp.units }, cp.id, now); run.rev++; return { how }; }
  throw new GameError('Неизвестное действие.');
}
/* ---------- действия на клетке ---------- */
function zPoiAt(M, run, x, y) { return M.pois.find(q => q.x === x && q.y === y); }
function zoneAct(s, p, now) {
  const run = s.zone, M = ZONE_MAPS[run.map], [x, y] = run.cell;
  if (run.state !== 'active') throw new GameError('Сейчас нельзя.');
  if (now < run.busyUntil - 50) throw new GameError('Отряд ещё идёт.');
  if (run.act) throw new GameError('Отряд занят: ' + run.act.name + '.');
  const id = String(p.id || '');
  const box = M.boxes.find(b => b.id === id) || run.caches.find(c => c.id === id);
  if (box) {
    if (box.x !== x || box.y !== y) throw new GameError('Контейнер не здесь.');
    if (run.searched[id]) throw new GameError('Уже обыскано.');
    if (!zInf(run) && run.supplies < ZONE_CFG.cost.search) throw new GameError('Не хватает снабжения для поиска.');
    const t = box.t || 'cache', ms = Math.round((ZONE_CFG.searchMs[t] || 3000) * (run.kit ? 1 - Math.min(0.4, (run.kit.st.search || 0) / 100) / 2 : 1));
    run.act = { kind: 'search', id, name: box.nm ? 'Обыск: ' + box.nm.toLowerCase() : t === 'car' ? 'Обыск машины' : t === 'house' ? 'Обыск дома' : t === 'cache' || id.startsWith('cache') ? 'Вскрытие тайника' : 'Обыск контейнера', finishAt: now + ms, start: now };
    run.rev++; return { ms };
  }
  const q = zPoiAt(M, run, x, y);
  if (!q || (q.id !== id && q.id + ':2' !== id)) throw new GameError('Здесь этого нет.');
  if (q.guard && !run.cleared[q.id]) throw new GameError('Сначала разберитесь с охраной.');
  if (q.heater) {
    if (q.needEl && Object.keys(run.items).filter(k => /^el/.test(k)).length < q.needEl) throw new GameError('Обогреватель ещё без питания — нужен энергоэлемент.');
    if (run.heat >= ZONE_CFG.heat.start) throw new GameError('Отряд и так согрет.');
    run.act = { kind: 'heat', id: q.id, name: 'Обогрев', finishAt: now + ZONE_CFG.actMs, start: now }; run.rev++; return { ms: ZONE_CFG.actMs };
  }
  const A = id.endsWith(':2') ? q.act2 : q.act; if (!A) throw new GameError('Здесь нечего делать.');
  if (A.flag && run.flags[A.flag] || A.item && run.items[A.item]) throw new GameError('Уже сделано.');
  if (A.tp && run.cargo && (run.kit ? zgUsed(run) > zgCapOf(run).tot : zWeight(run) > ZONE_CFG.cap)) throw new GameError('Рюкзак переполнен — выбросьте лишнее перед переходом.');
  for (const n of A.need || []) if (!run.items[n] && !run.flags[n]) throw new GameError('Нужно: ' + (ZQ_ITEM[n] || n) + '.');
  if (A.fight && id.endsWith(':2') && run.cleared[q.id + ':2']) throw new GameError('Уже сделано.');
  if (A.cost === 'special' && !zInf(run) && run.supplies < ZONE_CFG.cost.special && !(A.flag || A.item || A.also)) throw new GameError('Не хватает снабжения (нужно ' + ZONE_CFG.cost.special + ').');   // шаги заданий — всегда можно (2026-11-24)
  run.act = { kind: 'poi', id, name: A.name, finishAt: now + (A.ms || ZONE_CFG.actMs), start: now }; run.rev++;
  return { ms: A.ms || ZONE_CFG.actMs };
}
const ZQ_ITEM = { gkey: 'ключ от гаража', star: 'звезда для ёлки', garage: 'открытый гараж', key1: 'первая часть энергоключа', key2: 'вторая часть энергоключа', el1: 'энергоэлемент из мастерской', el2: 'энергоэлемент с вокзала', el3: 'энергоэлемент с площади', grid: 'включённая сеть' };
// завершение действия по времени (вызывается из zoneSync)
function zFinishAct(s, run, M, t) {
  const A0 = run.act; run.act = null; const [x, y] = run.cell;
  if (A0.kind === 'search') {
    if (!zInf(run)) run.supplies = Math.max(0, run.supplies - ZONE_CFG.cost.search); run.searched[A0.id] = 1;
    const items = (s.zhid.loot[A0.id] || []).filter(e => M.ny || !(e.k === 'item' && TOYS[e.key]));   // ёлочные игрушки — только в новогодних зонах (походы, начатые до 2026-12-10)
    if (run.kit && (run.kit.st.search || 0) > 0 && zr(s) < Math.min(0.4, run.kit.st.search / 100)) { ZG_CTX = { exped: run.kind !== 'scout', dg: M.danger ? M.danger[zSec(M, x, y)] || 1 : 1 }; const ex = zLootRoll(s, s.fighters[0].lvl, 0, !!M.ny); ex.extra = 1; items.push(ex); }   /* Зона 2.0: параметр «поиск» */
    run.found[A0.id] = items.length;
    for (const e of items) if (e.k === 'quest' && e.key) run.items[e.key] = 1;   // ключ от гаража, звезда — сразу в задания
    let lost = 0; const gr = new Set(); for (const e of items) if (!zGive(run, e, x, y)) { lost++; gr.add(e); }
    zFind(run, t, A0.name, items, gr);
    /* 2026-12-15 (владелец: «осколки очень редко»): обыск в Мёртвой Столице; гарантия — не реже 1 раза за 4 обыска (run.prMiss — обыски подряд без осколка) */
    if (s.zhid && s.zhid.prCap && zSec(M, x, y) === PR.zone.sec) { if (zPrRoll(s, PR.zone.search) || (run.prMiss || 0) >= 3) { run.prMiss = zPrGive(s, run, M, x, y, t, 1, A0.name) ? 0 : (run.prMiss || 0); } else run.prMiss = (run.prMiss || 0) + 1; }   // владелец: только Мёртвая Столица (Z06)
    zLog(run, t, A0.name + ': ' + (items.map(e => e.name + (e.extra ? ' (внимательный поиск)' : '')).join(', ') || 'пусто') + (lost ? ' (рюкзак полон: ' + lost + ' — лежит здесь)' : ''));
    return;
  }
  if (A0.kind === 'heat') { run.heat = Math.min(ZONE_CFG.heat.start, run.heat + ZONE_CFG.heat.heater); zLog(run, t, 'Отряд отогрелся у обогревателя (+' + ZONE_CFG.heat.heater + ' тепла).'); return; }
  const q = zPoiAt(M, run, x, y), A = A0.id.endsWith(':2') ? q.act2 : q.act;
  if (A.cost === 'special' && !zInf(run)) run.supplies = Math.max(0, run.supplies - ZONE_CFG.cost.special);
  if (A.fight) { zMeet(run, 'act', A.fight, A0.id, t); return; }   // защита генератора, вызов босса — бой, награда после победы
  zActDone(run, A, t, x, y);
}
function zActDone(run, A, t, x, y) {
  if (A.tp) {   // переход между секторами: отряд появляется в точке прибытия по ту сторону
    run.prev = A.tp.slice(); run.cell = A.tp.slice(); run.path = []; zReveal(run, A.tp[0], A.tp[1], ZONE_CFG.vis + 1); run.held = null;
    (run.passes = run.passes || []).push(A.text ? A.text.slice(0, 3) : 'P'); zLog(run, t, A.text || A.name); return;
  }
  if (A.flag) run.flags[A.flag] = 1;
  if (A.reveal) zReveal(run, x, y, A.reveal);
  if (A.also === 'parts') zCargoAdd(run, { k: 'spec', n: 1, w: 2, v: 500, name: 'Ящик деталей', res: { parts: 6, chips: 4 } });
  if (A.also === 'ore') zCargoAdd(run, { k: 'mat', res: 'iron', n: 16, w: 2, v: 80, name: 'Руда (железо) ×16' });
  if (A.also === 'gift') zCargoAdd(run, { k: 'item', key: 'zt_gift', n: 1, w: 1, v: 30 * ITEMS.zt_gift.spark, name: ITEMS.zt_gift.name });
  if (A.also === 'crate') zCargoAdd(run, { k: 'spec', n: 1, w: 4, v: 1500, name: 'Груз из доков', res: { chips: 12, parts: 8 } });
  if (A.item) { run.items[A.item] = 1; zCargoAdd(run, { k: 'quest', key: A.item, n: 1, w: 1, v: 0, name: ZQ_ITEM[A.item] || A.item }); }
  if (A.also === 'sample') zCargoAdd(run, { k: 'sample', n: 1, w: 3, v: 0, name: 'Образец из лаборатории' });
  if (A.spark) run.spark += A.spark;
  zLog(run, t, A.text || A.name);
}
/* взять с земли / выбросить из рюкзака похода */
function zoneTake(s, p) {
  const run = s.zone, k = run.cell[0] + ',' + run.cell[1], g = run.ground[k] || [], i = p.i | 0;
  if (!g[i]) throw new GameError('Здесь этого нет.');
  if (run.kit) { const e = g[i]; if (!zgFits(run, Object.assign({}, e))) throw new GameError('Рюкзак полон (' + zgUsed(run) + '/' + zgCapOf(run).tot + ' слотов). Выбросьте что-нибудь.'); g.splice(i, 1); const left = zgAdd(run, e); if (left.length) g.push(...left); if (!g.length) delete run.ground[k]; run.rev++; return {}; }
  if (zWeight(run) + g[i].w > ZONE_CFG.cap) throw new GameError('Рюкзак похода полон (' + zWeight(run) + '/' + ZONE_CFG.cap + '). Выбросьте что-нибудь.');
  zCargoAdd(run, g.splice(i, 1)[0]); if (!g.length) delete run.ground[k]; run.rev++; return {};
}
function zoneDrop(s, p) {
  const run = s.zone, i = run.cargo.findIndex(c => c.id === p.id);
  if (i < 0) throw new GameError('Нет такого предмета.');
  if (run.cargo[i].k === 'quest') throw new GameError('Части задания выбросить нельзя.');
  const k = run.cell[0] + ',' + run.cell[1]; (run.ground[k] = run.ground[k] || []).push(run.cargo.splice(i, 1)[0]); run.rev++; return {};
}
/* аптечка между боями: лечит отряд похода */
function zoneHeal(s, p) {
  const run = s.zone, k = String(p.key || ''), d = ITEMS[k];
  if (!d || d.fam !== 'med') throw new GameError('Это не аптечка.');
  const have = batHave(s, k);
  if (have <= 0) throw new GameError('Аптечек нет.');
  const ids = Object.keys(run.hp).filter(id => run.hp[id] > 0 && run.hp[id] < 1); if (!ids.length) throw new GameError('Все здоровы.');
  const tg = d.e.all ? ids : [ids.reduce((m, id) => (run.hp[id] < run.hp[m] ? id : m), ids[0])];
  for (const id of tg) run.hp[id] = Math.min(1, Math.round((run.hp[id] + (d.e.heal || 0.3)) * 1000) / 1000);
  batTake(s, k, 1);
  run.used[k] = (run.used[k] || 0) + 1; if (run.res[k]) run.res[k] = Math.max(0, run.res[k] - 1);
  run.rev++; return { n: tg.length };
}
/* расходка Зоны: покупка (до входа) и применение в походе */
function zoneBuy(s, p) {
  const k = String(p.key || ''), d = ZCONS[k]; if (!d) throw new GameError('Нет такого снаряжения Зоны.');
  if (s.zone && s.zone.state !== 'done') throw new GameError('Снаряжение Зоны покупают до входа.');
  const n = Math.max(1, Math.min(10, p.n | 0)); s.zc = s.zc || {};
  const have = s.zc[k] || 0; if (have + n > d.max) throw new GameError('Больше ' + d.max + ' шт. «' + d.name + '» не унести.');
  const cost = zpPs(zcPrice(k, s.fighters[0].lvl)) * n; zpPay(s, cost); s.zc[k] = have + n; return { n, cost };   // Р-осколки
}
function zoneUse(s, p, now) {
  const run = s.zone, M = ZONE_MAPS[run.map], k = String(p.key || ''), d = ZCONS[k];
  if (!d) throw new GameError('Нет такого снаряжения Зоны.');
  s.zc = s.zc || {}; if (!(s.zc[k] > 0)) throw new GameError('Нет: ' + d.name + '.');
  if (d.passive) throw new GameError(d.name + ' срабатывает сам, когда отряд наступает на ловушку.');
  if (d.ny && !M.ny) throw new GameError(d.name + ' нужна только в «Полярной ночи».');
  if (run.state !== 'active') throw new GameError('Сейчас нельзя: идёт бой.');
  if (now < run.busyUntil - 50) throw new GameError('Отряд в пути — дождитесь остановки.');
  if (run.act) throw new GameError('Отряд занят: ' + run.act.name + '.');
  const [x, y] = run.cell; let msg;
  if (k === 'zc_energy') { if (run.supplies >= ZONE_CFG.supplies) throw new GameError('Снабжения и так полно.'); run.supplies = Math.min(ZONE_CFG.supplies, run.supplies + 30); msg = 'Энергетик: +30 снабжения.'; }
  else if (k === 'zc_med') {
    const ids = Object.keys(run.hp).filter(id => run.hp[id] > 0 && run.hp[id] < 1); if (!ids.length) throw new GameError('Все здоровы.');
    for (const id of ids) run.hp[id] = Math.min(1, Math.round((run.hp[id] + 0.3) * 1000) / 1000); msg = 'Полевой медпакет: отряд подлечен (+30%).';
  } else if (k === 'zc_scan') {
    zReveal(run, x, y, 4); let c = 0, tr = 0;
    for (const h of s.zhid.caches) if (zMan([h.x, h.y], [x, y]) <= 4 && !run.caches.some(z => z.id === h.id)) { run.caches.push({ id: h.id, x: h.x, y: h.y }); c++; }
    run.traps = run.traps || []; run.trapsDone = run.trapsDone || {};
    for (const key in (s.zhid.traps || {})) { const [tx, ty] = key.split(',').map(Number); if (zMan([tx, ty], [x, y]) <= 4 && !run.trapsDone[key] && run.traps.indexOf(key) < 0) { run.traps.push(key); (run.trapKind = run.trapKind || {})[key] = s.zhid.traps[key]; tr++; } }
    msg = 'Сканер: местность вокруг открыта' + (c ? ', тайников: ' + c : '') + (tr ? ', ловушек: ' + tr : '') + '.';
  } else if (k === 'zc_drone') { run.droneUntil = now + 120000; for (const P of M.patrols) if (!zPatDead(run, P, now)) run.spotted[P.id] = 1; msg = 'Дрон-разведчик в воздухе: 2 минуты видно все патрули.'; }
  else if (k === 'zc_nvg') { if (now < (run.nvgUntil || 0)) throw new GameError('ПНВ уже включён.'); run.nvgUntil = now + ZONE_CFG.nvg.ms; zReveal(run, x, y, zVis(run, now)); msg = 'ПНВ включён: 3 минуты обзор дальше на ' + ZONE_CFG.nvg.add + ' клетки.'; }
  else if (k === 'zc_camo') { run.camoUntil = now + 90000; msg = 'Маскировочный плащ: 90 с патрули вас не замечают.'; }
  else if (k === 'zc_heat') { if (run.heat >= ZONE_CFG.heat.start) throw new GameError('Отряд и так согрет.'); run.heat = Math.min(ZONE_CFG.heat.start, run.heat + 40); msg = 'Термогрелка: +40 тепла.'; }
  s.zc[k]--; run.zcUsed = run.zcUsed || {}; run.zcUsed[k] = (run.zcUsed[k] || 0) + 1;
  zLog(run, now, msg); run.rev++; return { msg };
}
/* раненый разведчик (событие): потратить аптечку ради сведений о тайниках */
function zoneScout(s, p) {
  const run = s.zone; if (!run.events.includes('scout') || run.flags.scout) throw new GameError('Разведчика здесь нет.');
  if (zMan(run.cell, [2, 9]) > 0) throw new GameError('Разведчик лежит у старой будки (2, 9).');
  if (p.give) {
    const k = BAT_ITEMS.find(x => ITEMS[x].fam === 'med' && batHave(s, x) > 0); if (!k) throw new GameError('Нужна аптечка.');
    batTake(s, k, 1);
    run.used[k] = (run.used[k] || 0) + 1; if (run.res[k]) run.res[k] = Math.max(0, run.res[k] - 1);
    for (const c of s.zhid.caches) if (!run.caches.some(z => z.id === c.id)) run.caches.push({ id: c.id, x: c.x, y: c.y });
    for (const P of ZONE_MAPS[run.map].patrols) run.spotted[P.id] = 1;
    run.droneUntil = Math.max(run.droneUntil || 0, run.busyUntil + 60000);   // маршруты патрулей видны минуту
    zLog(run, run.busyUntil, 'Разведчик спасён и рассказал о тайниках и маршрутах патрулей.');
  } else zLog(run, run.busyUntil, 'Вы оставили разведчика.');
  run.flags.scout = 1; run.rev++; return {};
}
function zoneExtract(s, now) {
  const run = s.zone, M = ZONE_MAPS[run.map];
  if (run.state !== 'active') throw new GameError('Сейчас нельзя.');
  if (now < run.busyUntil - 50 || run.act) throw new GameError('Отряд занят.');
  const ex = M.exits.find(e => e.x === run.cell[0] && e.y === run.cell[1]);
  if (!ex) throw new GameError('Эвакуация — только в клетке выхода.');
  if (ex.need && !run.flags[ex.need]) throw new GameError('Этот выход ещё закрыт.');
  const ms = M.extractMs || ZONE_CFG.extractMs;
  run.act = { kind: 'extract', id: ex.id, name: 'Эвакуация' + (M.big ? ' · ' + ex.id : ''), finishAt: now + ms, start: now }; run.rev++;
  return { ms };
}
/* ---------- конец похода: один раз ---------- */
function zoneEnd(s, now, how) {
  const run = s.zone; if (!run || run.state === 'done') return null;
  const M = ZONE_MAPS[run.map], L = s.fighters[0].lvl, ok = how === 'extract';
  run.extracted = ok;
  const R = { how, ok, items: [], res: {}, parts: 0, credits: 0, keep: 0, lost: [], quests: [], spark: 0, xp: 0, buffer: 0, dur: Math.round((Math.min(now, run.endsAt) - run.started) / 1000), fights: run.fights };
  const loot = run.cargo.filter(c => c.k === 'mat' || c.k === 'item' || c.k === 'spec' || c.k === 'zm'), value = loot.reduce((a, c) => a + c.v, 0);
  if (ok) {
    for (const c of loot) {
      if (c.k === 'zm') continue;   // материалы Зоны — zgRunEnd
      if (c.k === 'mat') { s.res[c.res] = (s.res[c.res] || 0) + c.n; R.res[c.res] = (R.res[c.res] || 0) + c.n; }
      else if (c.k === 'spec') { for (const r in c.res) { if (r === 'parts') { s.parts += c.res[r]; R.parts += c.res[r]; } else { s.res[r] = (s.res[r] || 0) + c.res[r]; R.res[r] = (R.res[r] || 0) + c.res[r]; } } }
      else if (invUsed(s) < invCap(s) || (ITEMS[c.key].slot === 'use' && s.inv.some(x => x.key === c.key && x.n < STACK_MAX))) { for (let q = 0; q < (ITEMS[c.key].slot === 'use' ? c.n || 1 : 1); q++) addItem(s, c.key, true); R.items.push(c.key); }   // стопка (чертежи ×n) — все штуки
      else { (s.zbuf = s.zbuf || []).push(c.key); R.buffer++; R.items.push(c.key); }   // постоянный буфер получения: не теряется из-за полного рюкзака
    }
    for (const Q of M.quests) if (Q.done(run)) { const c = Math.round(lvlC(L) * Q.rew * 0.5); R.credits += c; R.quests.push(Q.name); R.spark += Q.spark || 0; }
    s.zst = s.zst || {}; s.zst.pveOk = (s.zst.pveOk || 0) + 1;
  } else {
    R.keep = Math.floor(value * ZONE_CFG.keepFail); R.credits += R.keep; R.lost = loot.map(c => c.name);
    for (const Q of M.quests) if (!Q.onExtract && Q.done(run)) { const c = Math.round(lvlC(L) * Q.rew * 0.25); R.credits += c; R.quests.push(Q.name + ' (½)'); }
  }
  if (typeof zgRunEnd === 'function') zgRunEnd(s, run, ok, R);   /* Зона 2.0 */
  R.spark += run.spark;
  if (run.pr) R.ps = prAdd(s, 'ps', ok ? run.pr : Math.floor(run.pr / 2));   // «Состав Р»: при неудаче — половина
  if (ok && typeof ZP !== 'undefined') R.ps = (R.ps || 0) + prAdd(s, 'ps', ZP.extract);   // Зона за Р: за удачную эвакуацию — осколки
  if (M.ny && R.spark) addItems(s, 'ny_spark', R.spark);   // искры праздника — предметом в рюкзак (продаются за снежинки)
  s.credits += R.credits;
  // опыт за поход: за бои и выполненные задания
  R.xp = Math.round((run.fights * 0.04 + R.quests.length * 0.08) * xpNeed(L) * XP_PACE);
  const lv = []; if (R.xp > 0) for (const id of run.squad) { const f = s.fighters.find(x => x.id === id); if (f && gainXp(s, f, R.xp) > 0) lv.push(f.name + ' · ' + f.lvl); }
  R.levelUps = lv;
  // павшие в походе — ранены после его конца
  const hurtMs = hurtMsOf(s); R.injured = [];
  if (hurtMs) for (const id of run.squad) if (run.hp[id] === 0) { const f = s.fighters.find(x => x.id === id); if (f) { f.hurt = now + hurtMs; R.injured.push(f.name); } }
  s.zst = s.zst || {}; s.zst.runs = (s.zst.runs || 0) + 1;
  run.state = 'done'; run.result = R; run.act = null; run.fight = null; run.rev++;
  if (s.active && s.active.kind === 'zone') s.active = null;
  s.zhid = null;
  pushLog(s, now, M.name + ': ' + (ok ? 'эвакуация, добыча вынесена' : how === 'time' ? 'время вышло' : how === 'abandon' ? 'отказ от похода' : 'отряд разбит') + '.');
  s.hist.unshift({ t: now, k: 'zone', n: M.short, won: ok, c: R.credits, s: 0, p: R.parts, xp: R.xp }); if (s.hist.length > 80) s.hist.length = 80;
  return R;
}
/* время: окончание действий, патруль у стоящего отряда, конец похода */
function zoneSync(s, now) {
  const run = s.zone; if (!run || run.state === 'done' || run.mode === 'pvp') return;
  const M = ZONE_MAPS[run.map];
  if (M.ny && !M.indoor && !Number.isFinite(run.heat)) run.heat = ZONE_CFG.heat.start;   // починка походов, начатых без тепла (ошибка 11.11)
  if (run.act && now >= run.act.finishAt) {
    const A = run.act;
    if (A.kind === 'extract') { run.exitId = A.id; zoneEnd(s, A.finishAt, 'extract'); return; }   // эвакуация, начатая до закрытия Зоны, доводится до конца
    else zFinishAct(s, run, M, A.finishAt);
  }
  if (run.state === 'active' && !run.act && now >= run.busyUntil) {   // патруль подошёл к стоящему отряду
    const P = zPatrolNear(M, run, run.cell[0], run.cell[1], now); if (P) { if (run.kit && zgAvoid(s, run, M, run.cell[0], run.cell[1], now, 'patrol')) { (run.calm = run.calm || {})[P.id] = now + 2 * ZONE_CFG.patrolStepMs; zLog(run, now, P.name + ' прошёл рядом и не заметил отряд.'); run.rev++; } else { zMeet(run, 'patrol', P, P.id, now); run.rev++; } }
  }
  if (now >= run.endsAt && run.state !== 'inCombat' && !(run.act && run.act.kind === 'extract')) zoneEnd(s, now, 'time');
  else if (now >= run.endsAt + ZONE_CFG.fightGrace) zoneEnd(s, now, 'time');
}
/* 2026-12-10: «Убежать» до начала боя — шанс от скрытности отряда в клетке (zgStealth). Удача — отход на клетку назад, как отступление;
   неудача — враг заметил: отряд теряет немного здоровья, второй попытки нет — только бой */
const ZFLEE = { base: 0.3, perSt: 0.015, max: 0.9, boss: 0.5, mini: 0.75, hurt: 0.08 };
function zFleeCh(s, run, now) { const M = ZONE_MAPS[run.map], F = run.fight || {}, st = typeof zgStealth === 'function' && run.kit ? zgStealth(run, M, run.cell[0], run.cell[1], now) : 0;
  return { st, ch: Math.min(ZFLEE.max, (ZFLEE.base + ZFLEE.perSt * st) * (F.boss ? ZFLEE.boss : F.mini ? ZFLEE.mini : 1)) }; }
function zoneFlee(s, now) {
  const run = s.zone; if (run.state !== 'inCombat' || !run.fight) throw new GameError('Убегать не от кого.');
  if (s.active) throw new GameError('Бой уже начался — отступайте из боя.');
  if (now < run.busyUntil - 50) throw new GameError('Отряд ещё идёт.');
  const F = run.fight; if (F.noFlee) throw new GameError('Враг вас заметил — уйти не получится, придётся драться.');
  const M = ZONE_MAPS[run.map], { st, ch } = zFleeCh(s, run, now), pc = Math.round(ch * 100), C = ZONE_CFG.cost, inf = zInf(run);
  if (!inf && run.supplies < C.flee) throw new GameError('Не хватает снабжения, чтобы убежать (нужно ' + C.flee + ').');
  if (zr(s) < ch) {
    if (!inf) run.supplies = Math.max(0, run.supplies - C.flee);
    if (F.kind === 'patrol') { run.pHold = run.pHold || {}; run.pHold[F.ref] = (run.pHold[F.ref] || 0) + Math.max(0, now - F.at); run.calm = run.calm || {}; run.calm[F.ref] = now + 2 * ZONE_CFG.patrolStepMs; }
    const cp = F.kind === 'cp' && run.cpAt ? M.cps.find(c => c.id === F.ref) : null;
    run.state = 'active'; run.fight = null; run.busyUntil = now + ZONE_CFG.stepMs;
    if (cp) zCpBack(run, cp, now, 'отряд скрылся.'); else run.cell = run.prev.slice();
    zLog(run, now, 'Отряд скрылся от «' + F.name + '» (шанс ' + pc + '%, скрытность ' + st + ')' + (inf ? '' : ', −' + C.flee + ' снабжения') + '.'); run.rev++;
    return { fled: true, ch: pc, st };
  }
  F.noFlee = 1; if (!inf) run.supplies = Math.max(0, run.supplies - C.fleeFail); for (const id in run.hp) if (run.hp[id] > 0) run.hp[id] = Math.max(0.05, Math.round((run.hp[id] - ZFLEE.hurt) * 1000) / 1000);
  zLog(run, now, 'Уйти от «' + F.name + '» не вышло (шанс ' + pc + '%' + (inf ? '' : ', −' + C.fleeFail + ' снабжения') + '): враг заметил отряд и открыл огонь — бой неизбежен.'); run.rev++;
  return { fled: false, ch: pc, st };
}
/* ---------- бой похода: данные для startBattle (js/core.js) ---------- */
function zoneBattleInfo(s, now) {
  const run = s.zone; if (!run || run.state !== 'inCombat' || !run.fight) throw new GameError('Сейчас в Зоне нет боя.');
  if (now < run.busyUntil - 50) throw new GameError('Отряд ещё идёт.');
  const M = ZONE_MAPS[run.map], L = s.fighters[0].lvl, F = run.fight;
  const fs = run.squad.map(id => s.fighters.find(f => f.id === id)).filter(f => f && run.hp[f.id] > 0);
  if (!fs.length) throw new GameError('В походе не осталось бойцов.');
  // сила врагов: новичкам (Зона открывается сразу после обучения) мягче — к 10 уровню выходит на полную
  const base = 0.9 + 0.025 * Math.min(10, L);
  const dz = (M.danger ? M.danger[zSec(M, run.cell[0], run.cell[1])] || 1 : 1) * (1 - 0.06 * zHgt(M, run.cell[0], run.cell[1])), rg = zRegion(M, run.cell[0], run.cell[1]), reg = rg && rg.art ? rg.art : M.region;   /* на высоте враги слабее (−6% за уровень высоты) */
  const pm = run.kit ? zgEnemyMul(run) : 1;   /* Зона 2.0: защита экипировки Зоны — только в боях Зоны */
  const enemies = []; for (const [t, n] of F.units) for (let i = 0; i < n; i++) enemies.push(zoneUnit(t, L, (base + 0.06 * Math.min(5, run.fights)) * (F.boss ? 1.2 : F.mini ? 1.0 : 1) * (fs.length >= 5 ? 1.15 : 1) * dz * pm));
  return { title: (rg ? rg.name : M.short) + ': ' + F.name, cost: 0, enemies, reward: null, first: false, drop: null, gain: 0, scene: 20 + reg * 6, fs,
    map: { region: reg, type: (F.boss || F.mini) ? 6 : 2, waves: F.waves || 1, seed: (run.seed ^ (run.fights * 7919)) | 0, guard: false } };
}
// итог боя похода: здоровье — в поход; победа — добыча и проход; поражение — конец похода; отступление — шаг назад
function zoneAfterBattle(s, a, b, now) {
  const run = s.zone; if (!run || run.state !== 'inCombat') throw new GameError('Поход уже завершён.');
  const M = ZONE_MAPS[run.map], L = s.fighters[0].lvl, F = run.fight, won = b.winner === 'A', retreated = !!b.retreated;
  for (const k of BAT_ITEMS) {   // потраченные в бою расходники — списываются (как в обычном бою)
    let n = b.used[k]; if (n) { run.used[k] = (run.used[k] || 0) + n; run.res[k] = Math.max(0, (run.res[k] || 0) - n); }
    if (n > 0) batTake(s, k, n);
  }
  b.f.forEach((x, i) => { if (x.side === 'A') run.hp[a.allies[i].fid] = x.alive || x.gres ? Math.max(0.01, Math.round(x.hp / x.maxHp * 1000) / 1000) : 0; });
  const fell = zRevive(run, now);   // 2026-12-10: павшие не выбывают до конца похода — встают после боя
  run.fights++; const rw = { c: 0, s: 0, p: 0, xp: 0, zone: { map: run.map, fight: F.name, won, loot: [] } };
  const alive = run.squad.some(id => run.hp[id] > 0);
  if (won) {
    run.cleared[F.ref] = 1; run.state = 'active'; run.fight = null;
    if (F.kind === 'patrol' && ZONE_CFG.patBack) { const Pp = M.patrols.find(q => q.id === F.ref), pool = (M.patPool && Pp && M.patPool[Pp.sec]) || [], [a, b] = ZONE_CFG.patBack;
      (run.pBack = run.pBack || {})[F.ref] = { at: now + a + Math.floor(zr(s) * (b - a)), r: pool.length ? Math.floor(zr(s) * pool.length) : -1 }; delete run.spotted[F.ref]; if (run.pHold) delete run.pHold[F.ref]; }
    const [x, y] = run.cell, n = F.boss ? 3 : F.mini ? 2 : 1, tier = F.boss ? 3 : F.mini ? 2 : 0;
    if (run.kit) ZG_CTX = { exped: run.kind !== 'scout', dg: M.danger ? M.danger[zSec(M, x, y)] || 1 : 1 };
    const got = zLootBox(s, L, n, F.kind === 'amb' ? Math.max(tier, 1) : tier, !!(ZONE_MAPS[run.map] || {}).ny); if (F.boss) got.push({ k: 'spec', n: 1, w: 2, v: 800 + 60 * L, name: run.map === 'newyear' ? 'Ядро Поляриса' : run.map === 'orinia' ? 'Печать командира гвардии' : 'Сердце Садовника', res: { chips: 14, parts: 8 } });
    const gr = new Set(); for (const e of got) { if (!zGive(run, e, x, y)) gr.add(e); rw.zone.loot.push(e.name); }
    zFind(run, now, 'Победа: ' + F.name, got, gr);
    if (zPrRoll(s, PR.zone.fight * (F.boss ? 2 : 1))) zPrGive(s, run, M, x, y, now, F.boss ? 2 : 1, 'Победа: ' + F.name);
    if (F.kind === 'cp') { const cp = M.cps.find(c => c.id === F.ref); (run.cpOk = run.cpOk || {})[F.ref] = 1; if (cp && run.cpAt) zCpPass(run, M, cp, now, 'гарнизон разбит — блокпост открыт до конца похода.'); }
    if (F.kind === 'act') { const q = zPoiAt(M, run, x, y), A = F.ref.endsWith(':2') ? q.act2 : q.act; run.cleared[F.ref] = 1; zActDone(run, A, now, x, y); if (F.boss) run.spark += 8; }
    if (F.boss && run.map === 'overgrowth') run.flags.gardener = 1;
    zLog(run, now, 'Победа: ' + F.name + '. Добыча: ' + rw.zone.loot.join(', '));
  } else if (retreated && alive) {
    if (run.kit) zgWear(run, now, ZG.veh.lostDur, 'отступление');
    if (F.kind === 'patrol') {   // патруль простоял весь бой — продолжает маршрут с того же места; пару шагов не нападает снова
      run.pHold = run.pHold || {}; run.pHold[F.ref] = (run.pHold[F.ref] || 0) + Math.max(0, now - F.at);
      run.calm = run.calm || {}; run.calm[F.ref] = now + 2 * ZONE_CFG.patrolStepMs;
    }
    if (F.kind === 'cp' && run.cpAt) { const cp = M.cps.find(c => c.id === F.ref); run.state = 'active'; run.fight = null; run.busyUntil = now + ZONE_CFG.stepMs; if (cp) zCpBack(run, cp, now, 'отступление.'); }
    else { run.state = 'active'; run.fight = null; run.cell = run.prev.slice(); run.busyUntil = now + ZONE_CFG.stepMs;
    zLog(run, now, 'Отступление от «' + F.name + '» — отряд отошёл на клетку назад.'); }
  } else {
    zLog(run, now, 'Отряд разбит: ' + F.name + '.');
    rw.zone.end = zoneEnd(s, now, 'defeat');
  }
  if (s.zone && s.zone.state !== 'done' && !run.squad.some(id => run.hp[id] > 0)) rw.zone.end = zoneEnd(s, now, 'defeat');
  run.rev++;
  return { won, retreated, timeout: !!b.timeout, rewards: rw, injured: [], levelUps: [], used: b.used, ticks: b.tick, cmdLvl: [s.fighters[0].lvl, s.fighters[0].lvl] };
}
/* ---------- PvP «Разлом»: только внутренние команды сервера (server/src/zone-pvp.js) ----------
   Клиент их отправить не может: их нет в схеме запросов (server/src/validate.js), и они требуют p.__srv. */
function zonePvpInternal(s, action, p, now) {
  if (p.__srv !== true) throw new GameError('Неизвестное действие.');
  if (action === 'zonePvpJoin') {   // в очередь: проверка доступа, снимок отряда (снаряжение фиксируется)
    if (s.zone && s.zone.state !== 'done') throw new GameError('Поход уже идёт.');
    const why = zoneAccess(s, 'rift'); if (why) throw new GameError(why);
    if (s.active) throw new GameError('Сначала завершите текущий бой.');
    const fs = s.squad.map(id => findFighter(s, id));
    if (fs.some(f => f.hurt > now)) throw new GameError('В отряде есть раненые. Вылечите их перед походом.');
    if (s.energy < ZONE_CFG.entry) throw new GameError('Нужно ' + ZONE_CFG.entry + ' энергии на вход.');
    const T = zonePay(s, now);
    if (s.energy >= energyMax()) s.energyAt = now;
    s.energy -= ZONE_CFG.entry;
    const tk = zoneCharge(s, T);
    // внешние временные усиления в PvP отключены: снимок — чистые характеристики отряда (расходники в PvP-боях не используются)
    const units = fs.map(f => unitOf(f, s.faction)), power = units.reduce((a, u) => a + u.st.power, 0);
    s.zone = { map: 'rift', mode: 'pvp', state: 'queue', started: now, squad: fs.map(f => f.id), inst: null, tk };
    return { units, power, lvl: s.fighters[0].lvl, name: s.callsign, faction: s.faction };
  }
  if (action === 'zonePvpCancel') {   // вышел из очереди до старта — энергия возвращается
    if (s.zone && s.zone.mode === 'pvp' && s.zone.state === 'queue') { zoneRefund(s, s.zone.tk); s.zone = null; s.energy = Math.min(energyMax(), s.energy + ZONE_CFG.entry); }
    // p.orphan: сервер убедился, что экземпляра полигона нет (потерян при сбое) — поход закрывается без потерь, энергия возвращается
    else if (p.orphan && s.zone && s.zone.mode === 'pvp' && s.zone.state === 'pvp') {
      s.zone.state = 'done'; s.zone.result = { how: 'lost', ok: false, items: [], res: {}, parts: 0, credits: 0, keep: 0, lost: [], quests: [], xp: 0, buffer: 0, rating: 0, injured: [], levelUps: [] };
      s.energy = Math.min(energyMax(), s.energy + ZONE_CFG.entry); zoneRefund(s, s.zone.tk); s.zone.tk = null;
      pushLog(s, now, 'Разлом: поход прерван сбоем сервера, энергия и вход возвращены.');
    }
    return {};
  }
  if (action === 'zonePvpStart') { if (s.zone && s.zone.mode === 'pvp') { s.zone.state = 'pvp'; s.zone.inst = p.inst; } return {}; }
  if (action === 'zonePvpSettle') {   // итог: вынесенная добыча, компенсация, раненые, рейтинг — один раз (по id экземпляра)
    const Z = s.zone; if (!Z || Z.mode !== 'pvp' || Z.state === 'done' || (Z.inst && Z.inst !== p.inst)) return { dup: true };
    const R = { how: p.how, ok: p.how === 'extract', items: [], res: {}, parts: 0, credits: 0, keep: p.keep | 0, lost: p.lost || [], quests: [], xp: 0, buffer: 0, dur: p.dur | 0, fights: p.fights | 0, wins: p.wins | 0, rating: 0, injured: [], levelUps: [] };
    if (R.ok) for (const c of p.cargo || []) {
      if (c.k === 'mat' && RES[c.res]) { s.res[c.res] = (s.res[c.res] || 0) + c.n; R.res[c.res] = (R.res[c.res] || 0) + c.n; }
      else if (c.k === 'spec' && c.res) { for (const r in c.res) { if (r === 'parts') { s.parts += c.res[r]; R.parts += c.res[r]; } else if (RES[r]) { s.res[r] = (s.res[r] || 0) + c.res[r]; R.res[r] = (R.res[r] || 0) + c.res[r]; } } }
      else if (c.k === 'item' && ITEMS[c.key]) { if (invUsed(s) < invCap(s) || (ITEMS[c.key].slot === 'use' && s.inv.some(x => x.key === c.key && x.n < STACK_MAX))) addItem(s, c.key, true); else { (s.zbuf = s.zbuf || []).push(c.key); R.buffer++; } R.items.push(c.key); }
    }
    R.credits = R.keep; s.credits += R.credits;
    // рейтинг: за победы над разными соперниками, повтор за сутки — без очков
    const dk = dayKey(now, s.tz); s.zst = s.zst || {}; if (s.zst.pvpDay !== dk) { s.zst.pvpDay = dk; s.zst.pvpBeat = {}; }
    for (const u of p.beat || []) if (!s.zst.pvpBeat[u]) { s.zst.pvpBeat[u] = 1; R.rating += 4; }
    s.rating += R.rating;
    const L = s.fighters[0].lvl; R.xp = Math.round((R.fights * 0.04) * xpNeed(L) * XP_PACE);
    if (R.xp > 0) for (const id of Z.squad) { const f = s.fighters.find(x => x.id === id); if (f && gainXp(s, f, R.xp) > 0) R.levelUps.push(f.name + ' · ' + f.lvl); }
    const hurtMs = hurtMsOf(s);
    if (hurtMs) for (const id of p.dead || []) { const f = s.fighters.find(x => x.id === id); if (f) { f.hurt = now + hurtMs; R.injured.push(f.name); } }
    s.zst.runs = (s.zst.runs || 0) + 1; if (R.ok) s.zst.pvpOk = (s.zst.pvpOk || 0) + 1;
    Z.state = 'done'; Z.result = R;
    pushLog(s, now, 'Разлом: ' + (R.ok ? 'эвакуация с добычей' : p.how === 'defeat' ? 'отряд разбит другим игроком' : p.how === 'time' ? 'время вышло' : 'отказ') + '.');
    s.hist.unshift({ t: now, k: 'zone', n: 'Разлом', won: R.ok, c: R.credits, s: 0, p: R.parts, xp: R.xp }); if (s.hist.length > 80) s.hist.length = 80;
    return R;
  }
  throw new GameError('Неизвестное действие.');
}
/* ---------- команды ---------- */
function zoneHandle(s, action, p, now) {
  if (/^zonePvp/.test(action)) return zonePvpInternal(s, action, p || {}, now);
  if (action === 'zoneStart') return zoneStart(s, p.map, now, p.__zp === true, p.kind);
  if (typeof ZG_ACTIONS !== 'undefined' && ZG_ACTIONS.includes(action)) return zgHandle(s, action, p || {}, now);   /* Зона 2.0: склад, гараж, мастерская */
  if (action === 'zoneRaidSnap' || action === 'zoneRaidApply') return zoneRaidInternal(s, action, p || {}, now);
  if (action === 'zoneAck') { if (s.zone && s.zone.state === 'done') s.zone = null; return {}; }
  if (action === 'zoneBuy') return zoneBuy(s, p);
  if (action === 'zoneClaim') {   // забрать предметы из буфера получения
    const B = s.zbuf || []; let n = 0;
    while (B.length && (invUsed(s) < invCap(s) || (ITEMS[B[0]].slot === 'use' && s.inv.some(x => x.key === B[0] && x.n < STACK_MAX)))) { addItem(s, B.shift(), true); n++; }
    if (!n) throw new GameError(B.length ? 'Рюкзак полон.' : 'Буфер пуст.');
    return { n, left: B.length };
  }
  if (!s.zone || s.zone.state === 'done') throw new GameError('Поход не идёт.');
  if (s.zone.mode === 'pvp') throw new GameError('Это PvP-поход: управление — на экране полигона.');
  zoneSync(s, now); if (!s.zone || s.zone.state === 'done') return { over: true };
  if (typeof ZG_RUN_ACTIONS !== 'undefined' && ZG_RUN_ACTIONS.includes(action)) { if (!s.zone.kit) throw new GameError('Этот поход начат до обновления — рюкзак старого образца.'); return zgRunHandle(s, action, p || {}, now); }
  switch (action) {
    case 'zoneMove': return zoneMove(s, p, now);
    case 'zoneCp': return zoneCp(s, p, now);
    case 'zoneAct': return zoneAct(s, p, now);
    case 'zoneTake': return zoneTake(s, p);
    case 'zoneDrop': return zoneDrop(s, p);
    case 'zoneHeal': return zoneHeal(s, p);
    case 'zoneScout': return zoneScout(s, p);
    case 'zoneUse': return zoneUse(s, p, now);
    case 'zoneExtract': return zoneExtract(s, now);
    case 'zoneFlee': return zoneFlee(s, now);
    case 'zoneAbandon': { if (s.zone.state === 'inCombat' && s.active) throw new GameError('Сначала закончите бой.'); return zoneEnd(s, now, 'abandon'); }
  }
  throw new GameError('Неизвестное действие Зоны.');
}
/* проверка карты: от входа достижимы все обязательные объекты и выходы (с учётом открываемых проходов) */
function zoneReach(mapId) {
  const M = ZONE_MAPS[mapId], run = { flags: {}, cpOk: {} }; for (const g in (M.gates || {})) run.flags[M.gates[g]] = 1; for (const c of M.cps || []) run.cpOk[c.id] = 1;
  const seen = new Set([zKey(...M.start)]), q = [M.start];
  while (q.length) { const [x, y] = q.shift();
    const nx = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([X, Y]) => zWalk(M, run, X, Y, x, y));
    const tp = M.pois.find(p => p.x === x && p.y === y && p.act && p.act.tp); if (tp) nx.push(tp.act.tp);   // переход между секторами
    for (const [X, Y] of nx) if (!seen.has(zKey(X, Y))) { seen.add(zKey(X, Y)); q.push([X, Y]); } }
  const need = [...M.pois.map(p => [p.id, p.x, p.y]), ...M.exits.map(e => ['exit:' + e.id, e.x, e.y]), ...M.boxes.map(b => [b.id, b.x, b.y]), ...M.caches.map((c, i) => ['cache' + i, c[0], c[1]]), ...(M.trail || []).map((c, i) => ['trail' + i, c[0], c[1]])];
  return need.filter(([, x, y]) => !seen.has(zKey(x, y))).map(n => n[0]);
}
