'use strict';
/* ===================== Зона 2.0: снаряжение, рюкзаки, транспорт, мастерская (docs/ZONE_2.md) =====================
   Общие правила для браузера и сервера (грузится после js/zone.js). Все числа баланса — в ZG/ZGI/ZGV/ZGM/ZGSET/ZGR;
   их можно поменять из админки без перезапуска (zgCfgApply, kv 'uicfg' раздел zg).
   Состояние игрока: s.zg = { v, nid, it:[{id,k,q}], eq:{slot:id}, veh:[{id,k,dur}], vc, fuel, mat:{key:n}, wq:[работы], tr }.
   Экипировка Зоны действует только в Зоне: на бои вне Зоны и на PvP не влияет. */

const ZG = {
  v: 1,
  q: [   // качество: m — множитель основных параметров
    { n: 'Обычное', s: 'белое', c: '#d6d2c8', m: 1 },
    { n: 'Улучшенное', s: 'зелёное', c: '#76d36a', m: 1.10 },
    { n: 'Редкое', s: 'синее', c: '#5ea8ff', m: 1.25 },
    { n: 'Эпическое', s: 'фиолетовое', c: '#b77bff', m: 1.45 },
    { n: 'Легендарное', s: 'красное', c: '#ff5a48', m: 1.70 }
  ],
  half: ['spd', 'load'],            // скорость и разгрузка получают половину прибавки качества
  noq: ['vis', 'det', 'n', 'r'],    // не масштабируются качеством
  packQ: [0, 0, 1, 2, 3],           // рюкзак: + обычных слотов по качеству (синее +1, фиолетовое +2, красное +3)
  slots: ['head', 'body', 'legs', 'boots', 'pack', 'camo', 'nvg', 'wpn'],   // nvg = «Улучшение»: ПНВ, противогаз, детектор или аксессуар — один на выбор
  slotN: { head: 'Шлем', body: 'Бронежилет', legs: 'Штаны', boots: 'Ботинки', pack: 'Рюкзак', camo: 'Маскхалат', mask: 'Противогаз', det: 'Детектор', nvg: 'Улучшение', acc: 'Аксессуар', wpn: 'Оружие' },
  stat: {   // параметры: имя, единица, предел (cap) для суммы
    stealth: { n: 'Скрытность', u: '' },
    prot: { n: 'Защита', u: '%', cap: 20 },
    fire: { n: 'Огневая мощь', u: '%', cap: 25 },
    anom: { n: 'Защита от аномалий', u: '%', cap: 70 },
    chem: { n: 'Радиация и химия', u: '%', cap: 70 },
    spd: { n: 'Скорость', u: '%', cap: 30 },
    load: { n: 'Разгрузка', u: '%', cap: 60 },
    cache: { n: 'Тайники', u: '%', cap: 35 },
    search: { n: 'Поиск', u: '%', cap: 40 },
    vis: { n: 'Обзор', u: ' кл.', cap: 1 },
    det: { n: 'Детектор', u: ' кл.', cap: 3 }
  },
  over: { per: 15, max: 75, redStealth: 4 },   // перегрузка: +15% времени шага за занятый красный слот (до 75%), −4 скрытности за слот
  spdMax: 40,                                  // скорость экипировки и транспорта вместе — не больше 40%
  stack: { mat: 30, zm: 20, zmr: 5, zs: 10, zu: 5 },
  sneak: { patrolPer: 0.004, patrolMax: 0.6, cpPer: 0.002, cpMax: 0.25, ambushPer: 0.005, ambushMax: 0.7 },
  biome: { forest: 'лес', desert: 'пустыня', winter: 'зима', urban: 'город', field: 'поле' },
  wx: {   // погода: vis — обзор, st — скрытность, ms — время шага
    clear: { n: 'Ясно', ico: '☀', vis: 0, st: 0, ms: 1 },
    fog: { n: 'Туман', ico: '🌫', vis: -1, st: 15, ms: 1 },
    rain: { n: 'Дождь', ico: '🌧', vis: 0, st: 8, ms: 1.08 },
    wind: { n: 'Ветер', ico: '🌬', vis: 0, st: -5, ms: 1.04 },
    snow: { n: 'Снегопад', ico: '❄', vis: 0, st: 10, ms: 1.1 }
  },
  wxW: { clear: 45, fog: 20, rain: 20, wind: 15 }, wxNy: { clear: 35, snow: 45, fog: 20 }, wxMs: 15 * 60000,
  kinds: {   // тип похода
    scout: { n: 'Разведка', dur: 20 * 60000, ev: 0.5, rare: 0.5, zm: 0.8, text: 'До 20 минут. Событий меньше, редкой добычи меньше — короткая безопасная вылазка.' },
    exped: { n: 'Экспедиция', dur: 0, ev: 1.3, rare: 2, zm: 1.15, text: 'Всё открытие Зоны. Больше событий и опасностей, аномальные кристаллы и редкие схемы.' }
  },
  ev: {   // случайные события в пути
    base: 0.02, gap: 6, max: 8, safeSteps: 3,
    w: { ambush: 25, anomaly: 22, rad: 18, stash: 20, trader: 6, breakdown: 9 },
    anomHp: 0.10, anomDur: 6, anomCrystal: 0.3, radHp: 0.05, radSup: 8, ambushDur: 8, breakDur: 10,
    stashSee: 0.45, traderMs: 180000
  },
  trader: { mat: 7000, bp: 9000, zs: 25000, anom: 60000, offers: 3 },
  veh: { airWx: { wind: 0.5, rain: 0.75, snow: 0.75 }, hardWear: 0.2, mineDur: 10, lostDur: 3, broken: 15, noFuel: 10, repairCr: 120, repairMech: 0.2 },   // ремонт: кредиты и мех. детали за 1 ед. прочности
  fuel: { price: 2500, can: 10, max: 120 },
  up: {   // улучшение качества: шаг 0..3 (белое→зелёное … фиолетовое→красное)
    mult: [1, 4, 15, 50], min: [30, 180, 720, 2880], cr: 20000, mat: 4, bp: [0, 4, 15, 50], anom: [0, 0, 5, 20], red: [0, 0, 0, 3],
    by: { armor: ['zm_mech', 'zm_frame'], dev: ['zm_elec', 'zm_mech'], soft: ['zm_frame', 'zm_bp'] }
  },
  jobs: { max: 3 }, store: 80, sell: 0.3
};

/* материалы Зоны (склад s.zg.mat) */
const ZGM = {
  zm_bp: { n: 'Фрагмент чертежа', ico: '📜', st: 'zm', v: 120, text: 'Обрывки технической документации. Нужны для улучшения снаряжения.' },
  zm_eng: { n: 'Детали двигателя', ico: '⚙', st: 'zm', v: 140, text: 'Поршни, клапаны, прокладки. Для транспорта.' },
  zm_elec: { n: 'Электронные компоненты', ico: '🔌', st: 'zm', v: 140, text: 'Платы, датчики, провода. Для приборов и транспорта.' },
  zm_frame: { n: 'Усиленная рама', ico: '🔩', st: 'zm', v: 130, text: 'Стальные профили и крепёж. Для брони, рюкзаков и транспорта.' },
  zm_spring: { n: 'Пружины', ico: '🌀', st: 'zm', v: 120, text: 'Стальные пружины и амортизаторы. Для подвески техники.' },
  zm_tire: { n: 'Покрышки', ico: '⭕', st: 'zm', v: 130, text: 'Внедорожная резина с глубоким протектором. Для колёс техники.' },
  zm_sheet: { n: 'Листы железа', ico: '▦', st: 'zm', v: 120, text: 'Листовая сталь и заклёпки. Для топливных баков техники.' },
  zm_track: { n: 'Траки', ico: '⛓', st: 'zm', v: 150, text: 'Звенья гусениц и пальцы. Для снегохода и вездехода.' },
  zm_mech: { n: 'Механические детали', ico: '🔧', st: 'zm', v: 110, text: 'Пружины, шестерни, подшипники. Нужны почти везде.' },
  zm_anom: { n: 'Аномальный кристалл', ico: '💎', st: 'zmr', v: 1500, rare: 1, text: 'Светится изнутри. Встречается только в опасных секторах в экспедициях. Нужен для фиолетового и красного качества.' },
  zs_cart: { n: 'Схема «Скорпион»', ico: '📐', st: 'zs', v: 400, rare: 1, text: 'Часть схемы тактического багги. Идёт в общий счёт схем транспорта: для сборки любой техники нужно 100 любых схем.' },
  zs_quad: { n: 'Схема «Титан»', ico: '📐', st: 'zs', v: 600, rare: 1, text: 'Часть схемы бронированного внедорожника. Идёт в общий счёт схем транспорта: для сборки любой техники нужно 100 любых схем.' },
  zs_sled: { n: 'Схема «Полярный экспресс»', ico: '📐', st: 'zs', v: 600, rare: 1, text: 'Часть схемы новогоднего вездехода. Идёт в общий счёт схем транспорта: для сборки любой техники нужно 100 любых схем.' },
  zs_veh: { n: 'Схемы транспорта (любые)', ico: '📐', st: 'zs', v: 0, virt: 1, pic: 'zs_cart', text: 'Любые схемы техники вместе: «Скорпион», «Титан», «Полярный экспресс». Для сборки любого транспорта нужно 100.' },
  zs_phantom: { n: 'Схема маскхалата «Фантом»', ico: '📐', st: 'zs', v: 800, rare: 1, text: 'Часть экспериментальной схемы. Нужно 15.' },
  zs_red: { n: 'Редкая схема', ico: '🟥', st: 'zs', v: 5000, rare: 1, text: 'Очень редкая находка опасных секторов и боссов. Нужна для красного качества.' },
  zu_fuel: { n: 'Канистра топлива', ico: '⛽', st: 'zu', v: 200, use: 1, text: '+10 л топлива квадроциклу.' },
  zu_rep: { n: 'Ремкомплект', ico: '🧰', st: 'zu', v: 300, use: 1, text: '+30 прочности транспорту.' },
  zu_ration: { n: 'Сухпаёк', ico: '🥫', st: 'zu', v: 150, use: 1, text: '+20 снабжения.' }
};

/* экипировка Зоны: slot, name, set, grp (материалы улучшения), lvl, price (кредиты; 0 — не продаётся), st (базовые параметры белого качества),
   рюкзак: n/r — слоты; маскхалат: camo — эффективность по местности */
const ZCAMO = {
  forest: { forest: 1, desert: 0.3, winter: 0.3, urban: 0.5, field: 0.8 },
  desert: { forest: 0.3, desert: 1, winter: 0.4, urban: 0.6, field: 0.8 },
  winter: { forest: 0.3, desert: 0.4, winter: 1, urban: 0.5, field: 0.5 },
  urban: { forest: 0.5, desert: 0.5, winter: 0.5, urban: 1, field: 0.6 },
  uni: { forest: 0.7, desert: 0.7, winter: 0.7, urban: 0.7, field: 0.7 },
  phantom: { forest: 0.9, desert: 0.9, winter: 0.9, urban: 0.9, field: 0.9 }
};
/* ---------- Зона за Р-валюту (2026-12-09): кредитов в Зоне нет ----------
   Цены в таблицах — в кредитах (как было), платёж пересчитывается: zpPs — Р-осколки (предмет pr_shard в рюкзаке), zpPc — Р-кристаллы (s.pc, техника). */
const ZP = { rate: 5000, crys: 100000, extract: 2 };   // 5 000 кр = 1 осколок; 100 000 кр = 1 кристалл; за удачную эвакуацию +2 осколка
const zpPs = cr => Math.max(1, Math.ceil((cr || 0) / ZP.rate));
const zpPc = cr => Math.max(1, Math.ceil((cr || 0) / ZP.crys));
// 2026-12-18: осколки считаются и в контейнерах рюкзака (кроме закрытых на улучшение); списание — сначала из рюкзака, потом из контейнеров
const zpCts = s => (s.inv || []).filter(c => c && c.ct && Array.isArray(c.ct.it) && !c.ct.lk);
const zpHaveS = s => invCount(s, 'pr_shard') + zpCts(s).reduce((a, c) => a + c.ct.it.filter(i => i.key === 'pr_shard').reduce((b, i) => b + (i.n || 1), 0), 0);
function zpPay(s, n) { n = Math.max(0, n | 0); if (!n) return 0; const h = zpHaveS(s); if (h < n) throw new GameError('Не хватает Р-осколков: нужно ' + n + ', есть ' + h + '.');
  const fb = Math.min(n, invCount(s, 'pr_shard')); invTakeN(s, 'pr_shard', fb); let left = n - fb;
  for (const c of zpCts(s)) { const L = c.ct.it; for (let i = L.length - 1; i >= 0 && left > 0; i--) { const it = L[i]; if (it.key !== 'pr_shard') continue; const k = Math.min(left, it.n || 1); it.n = (it.n || 1) - k; left -= k; if (it.n <= 0) L.splice(i, 1); } if (left <= 0) break; }
  return n; }
function zpGive(s, n) { n = Math.max(0, n | 0); if (n) addItems(s, 'pr_shard', n); return n; }

const ZGI = {
  /* оружие Зоны (2026-12-09): только в Зоне; fire — «Огневая мощь», враги в боях Зоны слабее */
  zw_marauder: { slot: 'wpn', name: 'Обрез «Мародёр»', grp: 'armor', lvl: 1, price: 8000, st: { fire: 4, search: 3 }, text: 'Укороченная двустволка из заброшенного охотничьего домика. Грубо, громко, зато в упор.' },
  zw_silence: { slot: 'wpn', name: 'Арбалет «Тишина»', grp: 'soft', lvl: 8, price: 20000, st: { fire: 4, stealth: 10 }, text: 'Композитный арбалет с оптикой. Патрули не слышат выстрела.' },
  zw_burner: { slot: 'wpn', name: 'Огнемёт «Выжигатель»', grp: 'armor', lvl: 15, price: 40000, st: { fire: 8, chem: 6, stealth: -6 }, text: 'Ранцевый огнемёт сталкеров-чистильщиков: выжигает гнёзда мутантов и споры.' },
  zw_gauss: { slot: 'wpn', name: 'Гаусс-карабин «Искра»', grp: 'dev', lvl: 20, price: 60000, st: { fire: 10, stealth: -4 }, text: 'Самодельный электромагнитный карабин на батареях из Зоны. Прошивает навылет.' },
  zw_arc: { slot: 'wpn', name: 'Аномальный «Разрядник»', grp: 'dev', lvl: 25, price: 90000, st: { fire: 7, anom: 8, det: 1 }, text: 'Прибор из артефакта «Молния»: бьёт дугой и чувствует аномалии рядом.' },
  zw_bunker: { slot: 'wpn', name: 'Пулемёт «Бункер»', grp: 'armor', lvl: 30, price: 120000, st: { fire: 12, spd: -4, stealth: -8 }, text: 'Станковый пулемёт, переделанный под переноску. Тяжёлый и шумный — но врагам не до засад.' },
  // рюкзаки
  zp_hike: { slot: 'pack', name: 'Походный рюкзак', grp: 'soft', lvl: 1, price: 0, n: 7, r: 3, st: { load: 0 }, text: 'Выдаётся каждому. Простой и надёжный.' },
  zp_tac: { slot: 'pack', name: 'Тактический рюкзак', grp: 'soft', lvl: 8, price: 25000, n: 10, r: 4, st: { spd: 3 }, text: 'Удобная подвеска: шаг чуть быстрее.' },
  zp_assault: { slot: 'pack', name: 'Штурмовой рюкзак', grp: 'soft', lvl: 15, price: 60000, n: 13, r: 5, st: { prot: 3 }, text: 'Бронепластина в спинке: немного защищает в бою.' },
  zp_exped: { slot: 'pack', name: 'Экспедиционный рюкзак', grp: 'soft', lvl: 22, price: 150000, n: 17, r: 5, st: { load: 15 }, text: 'Рама и поясной ремень: перегрузка ощущается меньше.' },
  zp_heavy: { slot: 'pack', name: 'Тяжёлый армейский рюкзак', grp: 'soft', lvl: 28, price: 200000, n: 21, r: 7, st: { stealth: -12, spd: -5 }, text: 'Вывезти как можно больше. Громоздкий: заметнее и медленнее.' },
  zp_ghost: { slot: 'pack', name: 'Рюкзак «Призрак»', set: 'ghost', grp: 'soft', lvl: 32, price: 250000, n: 15, r: 3, st: { stealth: 14 }, text: 'Бесшумные ткани и компактная форма — для скрытных экспедиций.' },
  // шлемы
  zh_stalk: { slot: 'head', name: 'Шлем «Сталкер»', set: 'stalker', grp: 'armor', lvl: 1, price: 6000, st: { prot: 2, anom: 4, stealth: 2 } },
  zh_ghost: { slot: 'head', name: 'Балаклава «Призрак»', set: 'ghost', grp: 'soft', lvl: 10, price: 14000, st: { stealth: 8 } },
  zh_titan: { slot: 'head', name: 'Шлем «Титан»', set: 'titan', grp: 'armor', lvl: 12, price: 18000, st: { prot: 4, anom: 3, stealth: -3 } },
  zh_track: { slot: 'head', name: 'Кепи с гарнитурой «Следопыт»', set: 'tracker', grp: 'dev', lvl: 8, price: 12000, st: { cache: 4, search: 3, stealth: 2 } },
  zh_polar: { slot: 'head', name: 'Шапка-шлем «Полярник»', set: 'polar', grp: 'armor', lvl: 10, price: 14000, st: { prot: 2, stealth: 3 } },
  zh_omega: { slot: 'head', name: 'Герметичный шлем «Омега»', set: 'omega', grp: 'armor', lvl: 18, price: 30000, st: { anom: 8, chem: 8, prot: 2 } },
  // бронежилеты и куртки
  zb_stalk: { slot: 'body', name: 'Бронежилет «Сталкер»', set: 'stalker', grp: 'armor', lvl: 1, price: 9000, st: { prot: 3, anom: 4, stealth: 1 } },
  zb_ghost: { slot: 'body', name: 'Лёгкий жилет «Призрак»', set: 'ghost', grp: 'soft', lvl: 12, price: 20000, st: { stealth: 10, prot: 1 } },
  zb_titan: { slot: 'body', name: 'Тяжёлый бронежилет «Титан»', set: 'titan', grp: 'armor', lvl: 14, price: 28000, st: { prot: 7, stealth: -6, spd: -3 } },
  zb_track: { slot: 'body', name: 'Разгрузка «Следопыт»', set: 'tracker', grp: 'soft', lvl: 9, price: 15000, st: { search: 5, load: 5, prot: 1 } },
  zb_polar: { slot: 'body', name: 'Пуховой бронежилет «Полярник»', set: 'polar', grp: 'armor', lvl: 12, price: 22000, st: { prot: 3, stealth: 3, chem: 3 } },
  zb_omega: { slot: 'body', name: 'Костюм ОЗК «Омега»', set: 'omega', grp: 'armor', lvl: 18, price: 34000, st: { chem: 14, anom: 10, stealth: -3 } },
  zb_nomad: { slot: 'body', name: 'Жилет «Кочевник»', set: 'nomad', grp: 'soft', lvl: 16, price: 26000, st: { load: 10, spd: 2 } },
  // штаны
  zl_stalk: { slot: 'legs', name: 'Штаны «Сталкер»', set: 'stalker', grp: 'armor', lvl: 1, price: 5000, st: { prot: 1, anom: 3, stealth: 2 } },
  zl_titan: { slot: 'legs', name: 'Бронештаны «Титан»', set: 'titan', grp: 'armor', lvl: 13, price: 20000, st: { prot: 4, stealth: -3, spd: -2 } },
  zl_polar: { slot: 'legs', name: 'Утеплённые штаны «Полярник»', set: 'polar', grp: 'armor', lvl: 11, price: 13000, st: { prot: 1, stealth: 3, spd: 2 } },
  zl_light: { slot: 'legs', name: 'Лёгкие штаны разведчика', grp: 'soft', lvl: 5, price: 7000, st: { spd: 3, stealth: 3 } },
  // ботинки
  zf_stalk: { slot: 'boots', name: 'Ботинки «Сталкер»', set: 'stalker', grp: 'armor', lvl: 1, price: 5000, st: { spd: 3, anom: 2 } },
  zf_ghost: { slot: 'boots', name: 'Мягкие ботинки «Призрак»', set: 'ghost', grp: 'soft', lvl: 11, price: 15000, st: { stealth: 8, spd: 2 } },
  zf_titan: { slot: 'boots', name: 'Ботинки «Титан»', set: 'titan', grp: 'armor', lvl: 13, price: 16000, st: { prot: 3, anom: 3, spd: -2 } },
  zf_track: { slot: 'boots', name: 'Трекинговые ботинки «Следопыт»', set: 'tracker', grp: 'soft', lvl: 9, price: 12000, st: { spd: 4, cache: 2 } },
  zf_polar: { slot: 'boots', name: 'Унты «Полярник»', set: 'polar', grp: 'armor', lvl: 11, price: 13000, st: { spd: 3, stealth: 2 } },
  zf_nomad: { slot: 'boots', name: 'Сапоги «Кочевник»', set: 'nomad', grp: 'soft', lvl: 16, price: 18000, st: { spd: 5, load: 4 } },
  // маскхалаты
  zc_forest: { slot: 'camo', name: 'Маскхалат «Лес»', grp: 'soft', lvl: 3, price: 8000, camo: 'forest', st: { stealth: 18 } },
  zc_desert: { slot: 'camo', name: 'Маскхалат «Пустыня»', grp: 'soft', lvl: 3, price: 8000, camo: 'desert', st: { stealth: 18 } },
  zc_winter: { slot: 'camo', name: 'Маскхалат «Зима»', set: 'polar', grp: 'soft', lvl: 3, price: 8000, camo: 'winter', st: { stealth: 18 } },
  zc_urban: { slot: 'camo', name: 'Маскхалат «Город»', grp: 'soft', lvl: 6, price: 10000, camo: 'urban', st: { stealth: 18 } },
  zc_uni: { slot: 'camo', name: 'Тактический маскхалат', grp: 'soft', lvl: 14, price: 30000, camo: 'uni', st: { stealth: 18 } },
  zc_phantom: { slot: 'camo', name: 'Экспериментальный маскхалат «Фантом»', set: 'ghost', grp: 'soft', lvl: 25, price: 0, camo: 'phantom', st: { stealth: 22, anom: 4 }, text: 'Только из мастерской, по схеме.' },
  // противогазы и респираторы
  zm_resp: { slot: 'mask', name: 'Респиратор «Сталкер»', set: 'stalker', grp: 'dev', lvl: 1, price: 4000, st: { chem: 10 } },
  zm_gp7: { slot: 'mask', name: 'Противогаз ГП-7', grp: 'dev', lvl: 8, price: 12000, st: { chem: 20, anom: 4, stealth: -2 } },
  zm_omega: { slot: 'mask', name: 'Противогаз «Омега»', set: 'omega', grp: 'dev', lvl: 18, price: 26000, st: { chem: 26, anom: 8 } },
  // детекторы
  zd_basic: { slot: 'det', name: 'Детектор аномалий ДА-1', grp: 'dev', lvl: 4, price: 9000, st: { det: 1, anom: 3 } },
  zd_echo: { slot: 'det', name: 'Детектор «Отклик»', grp: 'dev', lvl: 14, price: 30000, st: { det: 2, anom: 6, cache: 3 } },
  zd_track: { slot: 'det', name: 'Детектор «Следопыт»', set: 'tracker', grp: 'dev', lvl: 12, price: 24000, st: { det: 1, cache: 8, search: 4 } },
  // ПНВ
  zn_1: { slot: 'nvg', name: 'ПНВ «Сумрак»', grp: 'dev', lvl: 6, price: 15000, st: { vis: 1 } },
  zn_2: { slot: 'nvg', name: 'Тепловизор «Филин»', grp: 'dev', lvl: 20, price: 45000, st: { vis: 1, cache: 4, stealth: 2 } },
  // аксессуары
  za_dosi: { slot: 'acc', name: 'Дозиметр «Омега»', set: 'omega', grp: 'dev', lvl: 10, price: 10000, st: { chem: 8, anom: 6 } },
  za_tab: { slot: 'acc', name: 'Планшет-компас «Следопыт»', set: 'tracker', grp: 'dev', lvl: 10, price: 14000, st: { cache: 5, search: 4 } },
  za_strap: { slot: 'acc', name: 'Стропы и карабины «Кочевник»', set: 'nomad', grp: 'soft', lvl: 14, price: 12000, st: { load: 8 } },
  za_plate: { slot: 'acc', name: 'Наплечная бронепластина', grp: 'armor', lvl: 10, price: 12000, st: { prot: 3, stealth: -2 } },
  za_kit: { slot: 'acc', name: 'Разгрузка медика', grp: 'soft', lvl: 6, price: 9000, st: { chem: 5, search: 3 } }
};
/* техника (Зона 3.0): cls — класс, n/r — слоты, spd/st/load/prot — бонусы, winter — скорость зимой вместо spd, fuel — л на шаг,
   tank — бак, л; dur — прочность; wheel — колёса (на трудной местности теряет скорость, см. подвеску), track — гусеницы;
   купить: price (кр) / nx / flk; craft — только сборка в мастерской (ZGR) */
const ZGV = {
  moto: { name: 'Мотоцикл «Стриж»', cls: 'Разведывательный мотоцикл', n: 2, r: 1, spd: 22, st: -6, load: 0, prot: 0, fuel: 0.12, tank: 40, dur: 80, lvl: 5, price: 45000, wheel: 1, text: 'Самый быстрый и тихий. Почти без груза.' },
  quad: { name: 'Квадроцикл «Грифон»', cls: 'Армейский квадроцикл', n: 5, r: 2, spd: 15, st: -12, load: 5, prot: 2, fuel: 0.2, tank: 80, dur: 120, lvl: 15, price: 300000, wheel: 1, text: 'Универсальная техника для исследования Зоны.' },
  buggy: { name: 'Багги «Скорпион»', cls: 'Тактический багги', n: 6, r: 2, spd: 20, st: -14, load: 8, prot: 3, fuel: 0.24, tank: 90, dur: 140, lvl: 20, craft: 1, wheel: 1, text: 'Быстрый и вместительный, но шумный. Собирается по схеме.' },
  suv: { name: 'Внедорожник «Титан»', cls: 'Бронированный внедорожник', n: 8, r: 3, spd: 10, st: -20, load: 15, prot: 6, fuel: 0.32, tank: 120, dur: 220, lvl: 26, craft: 1, wheel: 1, text: 'Броня и груз. Медленнее и заметнее остальных. Собирается по схеме.' },
  snow: { name: 'Снегоход «Буран»', cls: 'Арктический снегоход', n: 5, r: 2, spd: 4, winter: 30, st: -10, load: 8, prot: 0, fuel: 0.18, tank: 60, dur: 120, lvl: 5, nx: 300, flk: 900, ny: 1, track: 1, text: 'Зимой — очень быстрый, вне снега — едва быстрее пешехода.' },
  phoenix: { name: 'Дельталёт «Феникс»', cls: 'Летающий транспорт', n: 4, r: 1, spd: 26, st: -14, load: 6, prot: 1, fuel: 0.18, tank: 70, dur: 120, lvl: 1, sup: 4, air: 1, text: 'Эксклюзив подписчиков «Легенда Раскола» на Boosty. Летит над Зоной: над стенами, скалами и границами районов без блокпостов, над ловушками; с высоты видно вдвое дальше; самый быстрый и не теряет скорость на трудной местности. Груза берёт мало, в небе заметен; ветер и дождь мешают полёту. Летает, пока действует подписка.' },   // sup — уровень подписки (js/core.js SUP)
  polar: { name: '«Полярный экспресс»', cls: 'Новогодний вездеход', n: 8, r: 4, spd: 8, winter: 38, st: -8, load: 15, prot: 3, fuel: 0.2, tank: 100, dur: 180, lvl: 15, craft: 1, ny: 1, track: 1, text: 'Праздничный гусеничный вездеход: зимой быстрый, вмещает много. Собирается по схеме.' }
};
/* модули техники: 5 уровней качества (0 — заводской, белый … 4 — легендарный, красный); у каждого своё назначение и минусы.
   Значения по уровню: [белый, зелёный, синий, фиолетовый, красный]. mat — материалы улучшения */
const ZVM = {
  eng: { n: 'Двигатель', mat: ['zm_eng', 'zm_mech'], text: 'Скорость. Минус: расход топлива и шум.', fx: { spd: [0, 3, 6, 10, 15], fuelP: [0, 4, 8, 12, 18], st: [0, -1, -2, -3, -4] } },
  susp: { n: 'Подвеска', mat: ['zm_mech', 'zm_spring'], text: 'Колёсная техника меньше теряет скорость и меньше изнашивается на трудной местности.', fx: { hard: [0, 25, 40, 60, 80], wearP: [0, 15, 30, 45, 60] } },
  wheel: { n: 'Колёса', mat: ['zm_mech', 'zm_tire'], trk: { n: 'Гусеницы', mat: ['zm_mech', 'zm_track'] }, air: { n: 'Крыло и винт', mat: ['zm_frame', 'zm_mech'] }, text: 'Скорость везде и зимой.', fx: { spd: [0, 1, 2, 4, 6], winter: [0, 2, 4, 6, 9] } },
  armor: { n: 'Броня', mat: ['zm_frame', 'zm_mech'], text: 'Защита в боях Зоны и прочность. Минус: скорость и скрытность.', fx: { prot: [0, 1, 2, 4, 6], dur: [0, 15, 30, 50, 80], spd: [0, -1, -2, -3, -4], st: [0, -1, -1, -2, -3] } },
  cargo: { n: 'Грузовой модуль', mat: ['zm_frame', 'zm_bp'], text: 'Слоты и разгрузка. Минус: скорость.', fx: { n: [0, 1, 1, 2, 2], r: [0, 0, 1, 1, 2], load: [0, 3, 6, 9, 12], spd: [0, -1, -1, -2, -2] } },
  tank: { n: 'Топливный бак', mat: ['zm_mech', 'zm_sheet'], text: 'Объём бака.', fx: { tankP: [0, 15, 30, 45, 60] } },
  scan: { n: 'Сканер', mat: ['zm_elec', 'zm_bp'], text: 'Тайники, поиск, детектор ловушек.', fx: { cache: [0, 2, 4, 6, 9], search: [0, 1, 2, 3, 5], det: [0, 0, 1, 1, 1] } }
};
const ZVM_KEYS = Object.keys(ZVM);
const zgAir = (v, m) => m === 'wheel' && v && ZGV[v.k] && !!ZGV[v.k].air;   // дельталёт: вместо колёс — крыло и винт
const zgTrk = (v, m) => m === 'wheel' && v && ZGV[v.k] && !ZGV[v.k].wheel && !ZGV[v.k].air;   // снегоход и вездеход: вместо колёс — гусеницы
const zgModN = (v, m) => zgAir(v, m) ? ZVM.wheel.air.n : zgTrk(v, m) ? ZVM.wheel.trk.n : ZVM[m].n;
const zgModMat = (v, m) => zgAir(v, m) ? ZVM.wheel.air.mat : zgTrk(v, m) ? ZVM.wheel.trk.mat : ZVM[m].mat;
const zgModPic = (v, m) => zgAir(v, m) ? 'zv_wing' : zgTrk(v, m) ? 'zv_track' : 'zv_' + m;
/* старый транспорт Зоны 2.0 → новая техника (миграция s.zg v1→v2, docs/ZONE_3.md) */
const ZGV_OLD = { cart: { to: 'moto', dur: 100 }, cart2: { to: 'moto', dur: 150, back: { cr: 150000, need: { zs_cart: 10, zm_frame: 20, zm_mech: 20 } } }, quad: { to: 'quad', dur: 120 },
  quad2: { to: 'quad', dur: 200, back: { cr: 600000, need: { zs_quad: 25, zm_eng: 30, zm_elec: 20, zm_frame: 20 } } }, sled: { to: 'snow', dur: 120 }, sled2: { to: 'polar', dur: 160 } };
/* комплекты: части; бонусы за 2 и 4 надетые части */
const ZGSET = {
  stalker: { n: 'Сталкер', text: 'универсальное исследование', b2: { spd: 5 }, b4: { anom: 8, cache: 8 } },
  ghost: { n: 'Призрак', text: 'скрытность и обход патрулей', b2: { stealth: 10 }, b4: { stealth: 15, ambush: 30 } },
  titan: { n: 'Титан', text: 'защита и выживаемость', b2: { prot: 4 }, b4: { prot: 6, anom: 20 } },
  tracker: { n: 'Следопыт', text: 'тайники и ресурсы', b2: { cache: 8 }, b4: { search: 10, det: 1 } },
  polar: { n: 'Полярник', text: 'зимние территории', b2: { wspd: 8 }, b4: { wst: 12, load: 10 } },
  omega: { n: 'Омега', text: 'аномалии и заражение', b2: { chem: 15 }, b4: { anom: 15, noLeak: 1 } },
  nomad: { n: 'Кочевник', text: 'длинные экспедиции и груз', b2: { load: 10 }, b4: { spd: 5, n: 2 } }
};
/* сборка в мастерской: from — что заменяется (транспорт), need — материалы, cr — кредиты, min — минут */
const ZGR = {
  buggy: { t: 'veh', n: 'Багги «Скорпион»', need: { zs_veh: 100, zm_eng: 20, zm_frame: 20, zm_mech: 20 }, cr: 450000, min: 720 },
  suv: { t: 'veh', n: 'Внедорожник «Титан»', need: { zs_veh: 100, zm_eng: 30, zm_elec: 20, zm_frame: 30, zm_anom: 2 }, cr: 900000, min: 1440 },
  polar: { t: 'veh', n: '«Полярный экспресс»', need: { zs_veh: 100, zm_frame: 25, zm_eng: 10, zm_anom: 3 }, cr: 400000, min: 720 },
  zc_phantom: { t: 'gear', n: 'Маскхалат «Фантом»', q: 2, need: { zs_phantom: 100, zm_anom: 6, zm_elec: 30 }, cr: 500000, min: 1440 }
};
/* выпадение материалов Зоны (бросок вида 'zm' в zLootRoll) */
/* 2026-12-10 (владелец): детали для транспорта (двигатель, покрышки, траки, пружины, листы железа) — только при обыске машин, с малым шансом: carPart за машину */
const ZG_VEHMAT = ['zm_eng', 'zm_tire', 'zm_track', 'zm_spring', 'zm_sheet'];
const ZGDROP = { w: { zm_mech: 26, zm_elec: 20, zm_frame: 20, zm_bp: 18 }, carPart: 0.05, zu: 0.1, anom: 0.04, anomDg: 0.08, anomTier: 0.04, sch: 0.012, schTier: 0.015, red: 0.012, redBoss: 0.05, redDg: 1.6 };
let ZG_CTX = { exped: true, dg: 1 };   // контекст броска добычи: тип похода и опасность сектора (ставит zone.js перед броском)

/* ---------- настройки из админки: числа поверх стандартных (только известные поля) ---------- */
const ZG_DEF = JSON.parse(JSON.stringify({ ZG, ZGI, ZGV, ZGM, ZGR, ZGDROP })), ZG_ZM0 = ((ZONE_CFG.loot || []).find(x => x[0] === 'zm') || [0, 22])[1];
function zgCfgApply(c) {
  const D = JSON.parse(JSON.stringify(ZG_DEF)), num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const into = (dst, src) => { for (const k in src) dst[k] = src[k]; };
  into(ZG, D.ZG); for (const k in ZGI) into(ZGI[k], D.ZGI[k]); for (const k in ZGV) into(ZGV[k], D.ZGV[k]); for (const k in ZGM) into(ZGM[k], D.ZGM[k]); for (const k in ZGR) into(ZGR[k], D.ZGR[k]); into(ZGDROP, D.ZGDROP);
  zgSetZmShare(ZG_ZM0);
  for (const k in ZGI) if (ZGI[k].add) delete ZGI[k]; for (const k in ZGV) if (ZGV[k].add) delete ZGV[k];   // добавленное из админки — заново ниже
  zgUpgSlot(); zcApply(c && c.zc);
  if (!c || typeof c !== 'object') return;
  for (const k in c.items || {}) { const I = ZGI[k], o = c.items[k]; if (!I || !o) continue;
    if (num(o.price, 0, 1e8)) I.price = o.price; if (num(o.lvl, 1, 100)) I.lvl = o.lvl; if (I.slot === 'pack') { if (num(o.n, 1, 40)) I.n = o.n; if (num(o.r, 0, 20)) I.r = o.r; }
    if (o.st && typeof o.st === 'object') { const st = {}; for (const s in o.st) if (ZG.stat[s] && num(o.st[s], -100, 100)) st[s] = o.st[s]; I.st = st; } }
  for (const k in c.veh || {}) { const V = ZGV[k], o = c.veh[k]; if (!V || !o) continue; for (const f of ['n', 'r', 'spd', 'st', 'load', 'fuel', 'tank', 'dur', 'lvl', 'price', 'winter', 'nx', 'flk', 'prot']) if (num(o[f], -100, 1e8)) V[f] = o[f]; }
  for (const k in c.mat || {}) { const M = ZGM[k], o = c.mat[k]; if (M && o && num(o.v, 0, 1e7)) M.v = o.v; }
  for (const k in c.recipes || {}) { const R = ZGR[k], o = c.recipes[k]; if (!R || !o) continue; if (num(o.cr, 0, 1e9)) R.cr = o.cr; if (num(o.min, 1, 100000)) R.min = o.min;
    if (o.need && typeof o.need === 'object') { const nd = {}; for (const m in o.need) if (ZGM[m] && num(o.need[m], 1, 10000)) nd[m] = o.need[m]; if (Object.keys(nd).length) R.need = nd; } }
  const U = c.up || {}; if (num(U.cr, 0, 1e9)) ZG.up.cr = U.cr; if (num(U.mat, 1, 1000)) ZG.up.mat = U.mat;
  for (const f of ['mult', 'min', 'bp', 'anom', 'red']) if (Array.isArray(U[f]) && U[f].length === 4 && U[f].every(x => num(x, 0, 1e6))) ZG.up[f] = U[f].slice();
  const O = c.over || {}; if (num(O.per, 0, 100)) ZG.over.per = O.per; if (num(O.max, 0, 300)) ZG.over.max = O.max; if (num(O.redStealth, 0, 50)) ZG.over.redStealth = O.redStealth;
  const E = c.ev || {}; if (num(E.base, 0, 0.5)) ZG.ev.base = E.base; if (num(E.max, 0, 50)) ZG.ev.max = E.max;
  if (E.w && typeof E.w === 'object') for (const k in ZG.ev.w) if (num(E.w[k], 0, 1000)) ZG.ev.w[k] = E.w[k];
  const R = c.drop || {}; for (const f of ['zu', 'anom', 'anomDg', 'anomTier', 'sch', 'schTier', 'red', 'redBoss']) if (num(R[f], 0, 1)) ZGDROP[f] = R[f];
  if (num(c.zmShare, 0, 80)) zgSetZmShare(c.zmShare);
  const F = c.fuel || {}; if (num(F.price, 0, 1e7)) ZG.fuel.price = F.price;
}
function zgSetZmShare(p) { const L = ZONE_CFG.loot, z = L.find(x => x[0] === 'zm'), m = L.find(x => x[0] === 'mat'); if (!z || !m) return; const tot = z[1] + m[1]; z[1] = Math.min(tot, p); m[1] = tot - z[1]; }

/* один слот «Улучшение» (2026-12-09): противогаз, детектор, ПНВ и аксессуар ставятся в него; kind — прежний вид предмета.
   Вызывается и после сброса настроек в zgCfgApply (стандартные значения ZG_DEF сняты до переноса). */
function zgUpgSlot() { for (const k in ZGI) if (['mask', 'det', 'acc', 'nvg'].includes(ZGI[k].slot)) { ZGI[k].kind = ZGI[k].kind || ZGI[k].slot; ZGI[k].slot = 'nvg'; } }
zgUpgSlot();
/* ---------- контент из админки (2026-12-09): новая экипировка и техника Зоны, свои картинки и фоны ----------
   c.zc = { items: { zx_*: {...} }, veh: { zvx_*: {...} }, art: { bg_zone, bg_garage, zone: { <id карты>: путь } } }.
   Сервер (server/src/uicfg.js) проверяет поля и пределы; здесь — второй фильтр: только известные поля и числа в пределах.
   Добавленное не удаляется (у игроков могут быть вещи) — «off»: снято с продажи. */
const ZC_SLOTS = ['head', 'body', 'legs', 'boots', 'pack', 'camo', 'nvg', 'wpn'], ZC_KIND = ['nvg', 'mask', 'det', 'acc'], ZC_GRP = ['soft', 'armor', 'dev'];
const ZC_IMG = {};   // ключ → путь картинки (assets/…) — для предметов, техники и фонов
const zcPath = p => typeof p === 'string' && /^assets\/[\w\/.-]+\.(webp|png|jpe?g)$/i.test(p) && !p.split('/').some(x => x === '..' || x.startsWith('.')) ? p : null;
const zcStr = (v, max) => typeof v === 'string' ? v.replace(/[<>\r\n\t]/g, ' ').trim().slice(0, max) : '';
function zcApply(zc) {
  const num = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : d;
  for (const k in ZC_IMG) delete ZC_IMG[k];
  if (!zc || typeof zc !== 'object') return;
  for (const k in zc.items || {}) { const o = zc.items[k]; if (!/^zx_[a-z0-9_]{1,20}$/.test(k) || !o || ZGI[k]) continue;
    const slot = ZC_SLOTS.includes(o.slot) ? o.slot : null, name = zcStr(o.name, 48); if (!slot || !name) continue;
    const st = {}; for (const s in o.st || {}) if (ZG.stat[s]) { const v = num(o.st[s], -100, 100, 0); if (v) st[s] = v; }
    const I = { slot, name, grp: ZC_GRP.includes(o.grp) ? o.grp : 'soft', lvl: num(o.lvl, 1, 100, 1), price: o.off ? 0 : num(o.price, 0, 1e8, 0), st, text: zcStr(o.text, 160), add: 1 };
    if (slot === 'nvg') I.kind = ZC_KIND.includes(o.kind) ? o.kind : 'nvg';
    if (slot === 'pack') { I.n = num(o.n, 1, 40, 7); I.r = num(o.r, 0, 20, 3); }
    if (slot === 'camo') I.camo = ['forest', 'desert', 'winter', 'urban', 'uni'].includes(o.camo) ? o.camo : 'uni';
    if (o.set && ZGSET[o.set]) I.set = o.set;
    ZGI[k] = I; const im = zcPath(o.img); if (im) ZC_IMG[k] = im; }
  for (const k in zc.veh || {}) { const o = zc.veh[k]; if (!/^zvx_[a-z0-9_]{1,20}$/.test(k) || !o || ZGV[k]) continue;
    const name = zcStr(o.name, 48); if (!name) continue;
    const V = { name, cls: zcStr(o.cls, 40) || 'Техника', text: zcStr(o.text, 160), n: num(o.n, 0, 20, 2), r: num(o.r, 0, 10, 1), spd: num(o.spd, -30, 60, 10), st: num(o.st, -60, 30, -10),
      load: num(o.load, 0, 60, 0), prot: num(o.prot, 0, 20, 0), fuel: num(o.fuel, 0.01, 2, 0.2), tank: num(o.tank, 10, 400, 60), dur: num(o.dur, 20, 1000, 120), lvl: num(o.lvl, 1, 100, 1),
      price: o.off ? 0 : num(o.price, 0, 1e9, 0), nx: o.off ? 0 : num(o.nx, 0, 1e6, 0), flk: 0, add: 1 };
    if (num(o.winter, 0, 80, 0)) V.winter = o.winter;
    if (o.track) V.track = 1; else V.wheel = 1;
    if (!V.price && !V.nx) V.craft = 1;   // не продаётся — как сборная (в магазине «нет в продаже»)
    ZGV[k] = V; const im = zcPath(o.img); if (im) ZC_IMG[k] = im; }
  const A = zc.art || {};
  for (const k of ['bg_zone', 'bg_garage']) { const im = zcPath(A[k]); if (im) ZC_IMG[k] = im; }
  for (const id in A.zone || {}) { const im = zcPath(A.zone[id]); if (im && /^[a-z0-9_]{1,24}$/.test(id)) ZC_IMG['zone_' + id] = im; }
  for (const k in A.img || {}) { const im = zcPath(A.img[k]); if (im && (ZGI[k] || ZGV[k])) ZC_IMG[k] = im; }   // своя картинка стандартному предмету/технике
}

/* ---------- состояние игрока ---------- */
const zgQ = q => ZG.q[Math.max(0, Math.min(4, q | 0))];
function zgOf(s) {
  if (!s.zg || typeof s.zg !== 'object') s.zg = { v: 1, nid: 1, it: [], eq: {}, veh: [], vc: null, fuel: 0, mat: {}, wq: [], tr: null };
  const G = s.zg; G.it = G.it || []; G.eq = G.eq || {}; G.veh = G.veh || []; G.mat = G.mat || {}; G.wq = G.wq || []; G.nid = G.nid || 1; G.fuel = +G.fuel || 0;
  if (!G.start) {   // стартовый набор: походный рюкзак (у каждого)
    G.start = 1; const id = 'g' + (G.nid++); G.it.push({ id, k: 'zp_hike', q: 0 }); if (!G.eq.pack) G.eq.pack = id;
  }
  if ((G.v | 0) < 2) zgMigrate2(s, G);
  for (const x of ['mask', 'det', 'acc']) if (G.eq[x]) { if (!G.eq.nvg) G.eq.nvg = G.eq[x]; delete G.eq[x]; }   // старые слоты → «Улучшение», лишнее остаётся на складе
  G.kits = Array.isArray(G.kits) ? G.kits : [];
  for (const v of G.veh) { if (!v.mods || typeof v.mods !== 'object') v.mods = {}; v.fuel = +v.fuel || 0; }
  return G;
}
/* миграция Зоны 2.0 → 3.0: тележки, сани и «Грифон-М» → новая техника; стоимость сборки возвращается; топливо — в бак */
function zgMigrate2(s, G) {
  const back = { cr: 0, need: {} }, msg = [];
  const add = b => { back.cr += b.cr || 0; for (const k in b.need || {}) back.need[k] = (back.need[k] || 0) + b.need[k]; };
  for (const j of G.wq.slice()) if (j.t === 'veh' && (ZGV_OLD[j.to] || !ZGV[j.to])) {   // незаконченная сборка старой техники — отмена с возвратом
    G.wq.splice(G.wq.indexOf(j), 1); add({ cr: j.cr | 0, need: j.need || {} }); if (j.item && !G.vc) G.vc = j.item; msg.push('сборка «' + String(j.n || '').replace(/^Сборка: /, '') + '» отменена, всё возвращено'); }
  const seen = {};
  for (const v of G.veh.slice()) { const O = ZGV_OLD[v.k]; if (!O) continue;
    const to = O.to, ratio = Math.max(0, Math.min(1, (+v.dur || 0) / O.dur));
    if (O.back) { add(O.back); msg.push(ZGV[to].name + ': возвращена стоимость сборки'); }
    if (seen[to]) { G.veh.splice(G.veh.indexOf(v), 1); if (G.vc === v.id) G.vc = seen[to]; continue; }   // два старых в одну новую — одна машина
    v.k = to; v.dur = Math.round(ZGV[to].dur * ratio * 10) / 10; v.mods = {}; v.fuel = 0; seen[to] = v.id; }
  s.credits = (s.credits || 0) + back.cr; for (const k in back.need) G.mat[k] = (G.mat[k] || 0) + back.need[k];
  // топливо: в бак выбранной (или первой) машины, остаток — резерв канистр
  const car = (G.vc && G.veh.find(x => x.id === G.vc)) || G.veh[0];
  if (car && G.fuel > 0) { const put = Math.min(G.fuel, ZGV[car.k].tank); car.fuel = Math.round(put * 100) / 100; G.fuel = Math.round((G.fuel - put) * 100) / 100; }
  G.fuel = Math.min(ZG.fuel.max, G.fuel);
  if (G.veh.length || back.cr) (G.log = G.log || []).unshift({ t: Date.now(), m: 'Транспорт обновлён до новой техники' + (msg.length ? ': ' + msg.join('; ') : '') + (back.cr ? ' (+' + back.cr + ' кр)' : '') + '.' });
  G.v = 2;
}
const zgItem = (G, id) => G.it.find(x => x.id === id) || null;
const zgVeh = (G, id) => G.veh.find(x => x.id === id) || null;
const zgFree = s => !(s.zone && s.zone.state !== 'done');   // склад и гараж — только вне похода
function zgNeedFree(s) { if (!zgFree(s)) throw new GameError('Во время похода снаряжение и транспорт менять нельзя — сначала выйдите из Зоны.'); }

/* параметры одного предмета с учётом качества */
/* Зона 3.0: качество усиливает только назначение предмета (pri — главные параметры, по умолчанию самые крупные плюсы);
   побочные плюсы растут на треть, скорость и разгрузка — вполовину, минусы не меняются, обзор и детектор — не растут */
function zgPri(D) {
  if (D.pri) return D.pri;
  const pos = Object.entries(D.st || {}).filter(([k, v]) => v > 0 && !ZG.noq.includes(k)); if (!pos.length) return (D.pri = []);
  const mx = Math.max(...pos.map(([, v]) => v)); return (D.pri = pos.filter(([, v]) => v >= mx * 0.6).map(([k]) => k));
}
function zgItemStats(it) {
  const D = ZGI[it.k]; if (!D) return {};
  const m = zgQ(it.q).m, o = {}, pri = zgPri(D);
  for (const k in D.st || {}) { const b = D.st[k];
    if (ZG.noq.includes(k) || b < 0) o[k] = b;
    else { const mm = pri.includes(k) ? m : 1 + (m - 1) / 3; o[k] = Math.round(b * (ZG.half.includes(k) ? 1 + (mm - 1) / 2 : mm) * 10) / 10; } }
  return o;
}
const zgPackSlots = it => { const D = ZGI[it.k]; return D && D.slot === 'pack' ? { n: D.n + (ZG.packQ[it.q | 0] || 0), r: D.r } : { n: 0, r: 0 }; };

/* характеристики машины с учётом модулей (Зона 3.0) */
const zgModL = (v, m) => Math.max(0, Math.min(4, (v && v.mods && v.mods[m]) | 0));
function zgVehStats(v) {
  const V = ZGV[v.k]; if (!V) return null;
  const fx = (m, k) => (ZVM[m].fx[k] || [])[zgModL(v, m)] || 0;
  const o = { n: V.n + fx('cargo', 'n'), r: V.r + fx('cargo', 'r'),
    spd: V.spd + fx('eng', 'spd') + fx('wheel', 'spd') + fx('armor', 'spd') + fx('cargo', 'spd'),
    winter: V.winter ? V.winter + fx('wheel', 'winter') + fx('eng', 'spd') : 0,
    st: V.st + fx('eng', 'st') + fx('armor', 'st'), load: V.load + fx('cargo', 'load'), prot: V.prot + fx('armor', 'prot'),
    fuel: Math.round(V.fuel * (1 + fx('eng', 'fuelP') / 100) * 1000) / 1000, tank: Math.round(V.tank * (1 + fx('tank', 'tankP') / 100)),
    dur: V.dur + fx('armor', 'dur'), hard: fx('susp', 'hard'), wearP: fx('susp', 'wearP'),
    cache: fx('scan', 'cache'), search: fx('scan', 'search'), det: fx('scan', 'det'), wheel: !!V.wheel, track: !!V.track, air: !!V.air };
  return o;
}
/* итог снаряжения: параметры, комплекты, слоты, транспорт. Используется при входе (снимок run.kit) и в интерфейсе */
function zgKit(s) {
  const G = zgOf(s), st = {}, sets = {}, camo = { k: null, st: 0 }; let n = 0, r = 0, ambush = 0, wspd = 0, wst = 0, noLeak = 0;
  const add = (o, mul) => { for (const k in o) st[k] = (st[k] || 0) + o[k] * (mul || 1); };
  for (const sl of ZG.slots) {
    const it = zgItem(G, G.eq[sl]); if (!it || !ZGI[it.k]) continue;
    const D = ZGI[it.k], o = zgItemStats(it);
    if (D.camo) { camo.k = D.camo; camo.st = o.stealth || 0; const rest = Object.assign({}, o); delete rest.stealth; add(rest); } else add(o);
    if (D.slot === 'pack') { const P = zgPackSlots(it); n += P.n; r += P.r; }
    if (D.set) sets[D.set] = (sets[D.set] || 0) + 1;
  }
  if (!n && !r) { n = ZGI.zp_hike.n; r = ZGI.zp_hike.r; }
  const setOn = [];
  for (const id in sets) { const S = ZGSET[id], c = sets[id]; if (!S || c < 2) continue; setOn.push({ id, n: c, full: c >= 4 });
    for (const b of c >= 4 ? [S.b2, S.b4] : [S.b2]) for (const k in b) { if (k === 'ambush') ambush += b[k]; else if (k === 'wspd') wspd += b[k]; else if (k === 'wst') wst += b[k]; else if (k === 'noLeak') noLeak = 1; else if (k === 'n') n += b[k]; else st[k] = (st[k] || 0) + b[k]; } }
  const vi = G.vc ? zgVeh(G, G.vc) : null, VS = vi && ZGV[vi.k] ? zgVehStats(vi) : null;
  const veh = VS ? { id: vi.id, k: vi.k, n: VS.n, r: VS.r, spd: VS.spd, winter: VS.winter, st: VS.st, load: VS.load, prot: VS.prot, fuel: VS.fuel, wheel: VS.wheel, air: VS.air, hard: VS.hard, wearP: VS.wearP, dur: Math.max(0, Math.min(VS.dur, +vi.dur || 0)), max: VS.dur, tank: VS.tank } : null;
  if (VS) for (const k of ['cache', 'search', 'det']) if (VS[k]) st[k] = (st[k] || 0) + VS[k];   // сканер машины
  const cap = (k, v) => (ZG.stat[k] && ZG.stat[k].cap != null ? Math.min(ZG.stat[k].cap, v) : v);
  for (const k in st) st[k] = Math.round(cap(k, st[k]) * 10) / 10;
  return { st, camo, n, r, veh, sets: setOn, ambush: Math.min(60, ambush), wspd, wst, noLeak };
}
/* местность клетки для маскировки */
function zgBiome(M, x, y) {
  if (M.ny) return 'winter';
  const ch = M.grid[y] && M.grid[y][x];
  if (ch === 's' || ch === 'i') return 'winter';
  if (ch === 'd') return 'desert';
  if (ch === ',' || ch === 'F' || ch === 'T' || ch === 'q' || ch === '~') return 'forest';
  if (ch === 'c' || ch === 'B' || ch === '=' || ch === 'r' || ch === 'u' || ch === 'x' || ch === '#' || ch === 'h') return 'urban';
  return M.biome || 'field';
}
const zgWinter = (M, x, y) => zgBiome(M, x, y) === 'winter';
/* погода похода: расписание по 15 минут (выбрано при входе) */
function zgWx(run, t) { if (!run || !run.wx || !run.wx.length) return ZG.wx.clear; let k = run.wx[0].k; for (const w of run.wx) if (w.t <= t) k = w.k; return ZG.wx[k] || ZG.wx.clear; }
function zgWxKey(run, t) { if (!run || !run.wx || !run.wx.length) return 'clear'; let k = run.wx[0].k; for (const w of run.wx) if (w.t <= t) k = w.k; return k; }

/* ---------- рюкзак похода: слоты ---------- */
const zgStackOf = e => (e.k === 'mat' ? ZG.stack.mat : e.k === 'zm' ? (ZG.stack[(ZGM[e.key] || {}).st] || ZG.stack.zm) : 1);
const zgSl = e => (e.k === 'quest' ? 0 : e.sl || 1);   // части задания места не занимают
const zgUsed = run => (run.cargo || []).reduce((a, c) => a + zgSl(c), 0);
function zgCapOf(run) {   // { n — обычных, r — красных, vn/vr — из них транспорт, tot }
  const K = run.kit || { n: 10, r: 0, veh: null }, vn = K.veh ? K.veh.n : 0, vr = K.veh ? K.veh.r : 0;
  return { n: K.n + vn, r: K.r + vr, vn, vr, pn: K.n, pr: K.r, tot: K.n + vn + K.r + vr };
}
const zgRed = run => Math.max(0, zgUsed(run) - zgCapOf(run).n);
function zgOverPct(run) {   // штраф перегрузки, %
  const red = zgRed(run); if (!red) return 0;
  const K = run.kit || {}, load = Math.min(ZG.stat.load.cap, ((K.st && K.st.load) || 0) + (K.veh && K.veh.dur > 0 ? K.veh.load : 0));
  return Math.round(Math.min(ZG.over.max, ZG.over.per * red) * (1 - load / 100) * 10) / 10;
}
const zgItemKey = e => (e.k === 'mat' ? 'mat:' + e.res : e.k === 'zm' ? 'zm:' + e.key : null);
/* добавить в груз со стопками: что не влезло — вернуть (на землю). Возвращает массив не уместившегося */
function zgAdd(run, e) {
  const key = zgItemKey(e), cap = zgCapOf(run).tot, left = [];
  if (key && e.n > 0) {
    const max = zgStackOf(e), per = e.v / e.n;
    for (const c of run.cargo) { if (e.n <= 0) break; if (zgItemKey(c) !== key || c.n >= max) continue; const m = Math.min(max - c.n, e.n); c.n += m; c.v = Math.round(c.v + per * m); e.n -= m; zgRename(c); }
    while (e.n > 0) {
      const m = Math.min(max, e.n), part = Object.assign({}, e, { n: m, v: Math.round(per * m), sl: 1 }); delete part.id; zgRename(part);
      if (zgUsed(run) + 1 > cap) { part.n = e.n; part.v = Math.round(per * e.n); zgRename(part); left.push(part); break; }
      zCargoAdd(run, part); e.n -= m;
    }
    return left;
  }
  if (zgUsed(run) + zgSl(e) > cap) { left.push(e); return left; }
  zCargoAdd(run, e); return left;
}
function zgRename(c) { if (c.k === 'mat') c.name = RES[c.res].name + ' ×' + c.n; else if (c.k === 'zm') c.name = ZGM[c.key].n + (c.n > 1 ? ' ×' + c.n : ''); }
const zgFits = (run, e) => zgUsed(run) + (zgItemKey(e) && run.cargo.some(c => zgItemKey(c) === zgItemKey(e) && c.n + e.n <= zgStackOf(e)) ? 0 : zgSl(e)) <= zgCapOf(run).tot;

/* скрытность в клетке: снаряжение + маскхалат по местности + погода + комплекты − красные слоты + транспорт */
function zgStealth(run, M, x, y, t) {
  const K = run.kit; if (!K) return 0;
  const bio = zgBiome(M, x, y), C = K.camo && K.camo.k ? (ZCAMO[K.camo.k] || {})[bio] || 0 : 0;
  let v = (K.st.stealth || 0) + (K.camo ? K.camo.st * C : 0) + zgWx(run, t).st - ZG.over.redStealth * zgRed(run) + (K.veh ? K.veh.st : 0) + (bio === 'winter' ? K.wst || 0 : 0);
  return Math.round(Math.max(0, v));
}
/* время шага с учётом перегрузки, скорости, транспорта и погоды */
function zgStepMs(run, M, x, y, t, ms) {
  const K = run.kit; if (!K) return ms;
  let spd = K.st.spd || 0; const hard = zTerr(M, x, y).hard;
  if (zgWinter(M, x, y)) spd += K.wspd || 0;
  const V = K.veh; let vmul = 1;
  if (V) {
    if (V.dur <= 0) vmul = 1 + ZG.veh.broken / 100;
    else if (V.fuel > 0 && !(run.fuel > 0)) vmul = 1 + ZG.veh.noFuel / 100;
    else { const vs = (V.winter && zgWinter(M, x, y)) ? V.winter : V.spd; spd += V.wheel && hard ? vs * (V.hard || 0) / 100 : V.air ? vs * (ZG.veh.airWx[zgWxKey(run, t)] || 1) : vs; }
  }
  spd = Math.max(-30, Math.min(ZG.spdMax, spd));
  return Math.round(ms * (1 - spd / 100) * vmul * (1 + zgOverPct(run) / 100) * zgWx(run, t).ms);
}
/* износ транспорта и топливо за шаг */
function zgStepWear(run, M, x, y) {
  const V = run.kit && run.kit.veh; if (!V) return;
  if (V.fuel > 0 && run.fuel > 0) run.fuel = Math.max(0, Math.round((run.fuel - V.fuel) * 100) / 100);
  if (V.wheel && zTerr(M, x, y).hard && V.dur > 0) V.dur = Math.max(0, Math.round((V.dur - ZG.veh.hardWear * (1 - (V.wearP || 0) / 100)) * 10) / 10);
}
function zgWear(run, t, n, why) {
  const V = run.kit && run.kit.veh; if (!V || V.dur <= 0) return;
  V.dur = Math.max(0, Math.round((V.dur - n) * 10) / 10);
  if (V.dur <= 0) zLog(run, t, 'Транспорт сломан (' + why + ') — слоты остаются, но едем медленнее. Ремонт — в гараже или ремкомплектом.');
}
const zgProt = run => Math.min(ZG.stat.prot.cap, ((run.kit && run.kit.st.prot) || 0) + (run.kit && run.kit.veh && run.kit.veh.dur > 0 ? run.kit.veh.prot : 0));
const zgEnemyMul = run => (1 - zgProt(run) / 100) * (1 - Math.min(ZG.stat.fire.cap, (run.kit && run.kit.st.fire) || 0) / 100);   // защита и огневая мощь оружия Зоны
const zgAnom = run => Math.min(ZG.stat.anom.cap, (run.kit && run.kit.st.anom) || 0) / 100;
const zgChem = run => Math.min(ZG.stat.chem.cap, (run.kit && run.kit.st.chem) || 0) / 100;
const zgVisAdd = (run, t) => Math.min(1, (run.kit && run.kit.st.vis) || 0) + zgWx(run, t).vis;

/* ---------- старт похода: снимок снаряжения, погода, топливо ---------- */
function zgRunInit(s, run, M, now, kind) {
  const K = zgKit(s), G = zgOf(s);
  run.kit = K; run.kind = ZG.kinds[kind] ? kind : 'exped';
  const car = K.veh ? zgVeh(G, K.veh.id) : null;
  if (car && K.veh.fuel > 0) { run.fuel = Math.min(K.veh.tank || 999, +car.fuel || 0); car.fuel = 0; } else run.fuel = 0;
  // погода: на всю длину похода, по 15 минут
  const wx = []; if (!M.indoor) { const W = M.ny ? ZG.wxNy : ZG.wxW, tot = Object.values(W).reduce((a, b) => a + b, 0);
    for (let t = now; t < run.endsAt; t += ZG.wxMs) { let r = zr(s) * tot, k = 'clear'; for (const id in W) { r -= W[id]; if (r < 0) { k = id; break; } } wx.push({ t, k }); } }
  run.wx = wx; run.evN = 0; run.steps = 0; run.evAt = -99; run.trader = null;
}
/* конец похода: материалы — на склад, прочность и топливо — обратно */
function zgRunEnd(s, run, ok, R) {
  const G = zgOf(s), K = run.kit; if (!K) return;
  const v = K.veh ? zgVeh(G, K.veh.id) : null;
  if (v) { const mx = ZGV[v.k] ? zgVehStats(v).dur : K.veh.max; v.dur = Math.max(0, Math.min(mx, Math.round(K.veh.dur / (K.veh.max || mx) * mx * 10) / 10));   // в долях: поход мог начаться до смены техники
    const tank = ZGV[v.k] ? zgVehStats(v).tank : 0, put = Math.min(Math.max(0, tank - (+v.fuel || 0)), run.fuel || 0);
    v.fuel = Math.round(((+v.fuel || 0) + put) * 100) / 100; run.fuel = (run.fuel || 0) - put; }
  G.fuel = Math.min(ZG.fuel.max, Math.round(((G.fuel || 0) + Math.max(0, run.fuel || 0)) * 100) / 100); run.fuel = 0;
  if (!ok) return;
  R.zm = R.zm || {};
  for (const c of run.cargo) if (c.k === 'zm' && ZGM[c.key]) {
    if (c.key === 'zu_fuel' && G.fuel + c.n * ZG.fuel.can <= ZG.fuel.max) { G.fuel = Math.round((G.fuel + c.n * ZG.fuel.can) * 100) / 100; R.zm[c.key] = (R.zm[c.key] || 0) + c.n; continue; }   // резерв полон — канистры на склад
    G.mat[c.key] = (G.mat[c.key] || 0) + c.n; R.zm[c.key] = (R.zm[c.key] || 0) + c.n;
  }
}

/* ---------- добыча: материалы Зоны (вид 'zm' в zLootRoll) ---------- */
function zgLootZm(s, L, tier) {
  const C = ZG_CTX || { exped: true, dg: 1 }, dg = C.dg || 1, K = ZG.kinds[C.exped ? 'exped' : 'scout'];
  const rare = (C.exped ? 1 : 0.35) * K.rare / 2;
  if (zr(s) < ZGDROP.red * (dg >= ZGDROP.redDg || tier >= 3 ? 1 : 0) * rare * 2 + (tier >= 3 ? ZGDROP.redBoss : 0)) return zgZmEntry('zs_red', 1);
  if (zr(s) < (ZGDROP.anom + ZGDROP.anomDg * Math.max(0, dg - 1) * 5 + ZGDROP.anomTier * tier) * rare * (dg >= 1.25 || tier >= 2 ? 1 : 0.25)) return zgZmEntry('zm_anom', 1);
  if (zr(s) < (ZGDROP.sch * dg + ZGDROP.schTier * tier) * rare) { const S = ['zs_cart', 'zs_quad', 'zs_phantom'].concat(NY_SCALE.on ? ['zs_sled'] : []); return zgZmEntry(S[Math.floor(zr(s) * S.length)], 1); }   // 2026-12-10: схемы реже и по одной (было 0.025/0.03, двойная 30%)
  if (zr(s) < ZGDROP.zu) { const U = ['zu_fuel', 'zu_rep', 'zu_ration']; return zgZmEntry(U[Math.floor(zr(s) * U.length)], 1); }
  const W = ZGDROP.w, tot = Object.values(W).reduce((a, b) => a + b, 0); let r = zr(s) * tot, key = 'zm_mech';
  for (const k in W) { r -= W[k]; if (r < 0) { key = k; break; } }
  const n = Math.max(1, Math.round((1 + (zr(s) < 0.4 ? 1 : 0) + (tier >= 2 ? 1 : 0) + (dg >= 1.4 ? 1 : 0)) * K.zm));
  return zgZmEntry(key, n);
}
function zgCarPart(s) { return zr(s) < ZGDROP.carPart ? zgZmEntry(ZG_VEHMAT[Math.floor(zr(s) * ZG_VEHMAT.length)], 1) : null; }   // деталь транспорта из машины
const zgZmEntry = (key, n) => ({ k: 'zm', key, n, w: 1, sl: 1, v: ZGM[key].v * n, name: ZGM[key].n + (n > 1 ? ' ×' + n : '') });

/* ---------- скрытность в действии ---------- */
function zgAvoid(s, run, M, x, y, t, what) {   // what: patrol | ambush; только на сервере (там есть ГСЧ похода)
  if (!s.zhid || !run.kit) return false;
  const S = zgStealth(run, M, x, y, t), N = ZG.sneak;
  const ch = what === 'ambush' ? Math.min(N.ambushMax, S * N.ambushPer + (run.kit.ambush || 0) / 100) : Math.min(N.patrolMax, S * N.patrolPer);
  return zr(s) < ch;
}
const zgCpBonus = (run, M) => (run.kit && run.cell ? Math.min(ZG.sneak.cpMax, zgStealth(run, M, run.cell[0], run.cell[1], run.busyUntil || 0) * ZG.sneak.cpPer) : 0);

/* ---------- события в пути: возвращает 'stop', если отряд остановился (бой, торговец) ---------- */
function zgStepEvents(s, run, M, x, y, t) {
  if (!s.zhid || !run.kit || M.indoor || M.santa) return null;
  run.steps = (run.steps || 0) + 1;
  // смена погоды
  const wk = zgWxKey(run, t); if (run.wxShown !== wk) { if (run.wxShown) zLog(run, t, 'Погода: ' + ZG.wx[wk].n.toLowerCase() + '.'); run.wxShown = wk; }
  // детектор: ловушки рядом
  const det = Math.min(ZG.stat.det.cap, run.kit.st.det || 0);
  if (det > 0 && s.zhid.traps) { run.traps = run.traps || []; run.trapsDone = run.trapsDone || {}; let n = 0;
    for (const key in s.zhid.traps) { const [tx, ty] = key.split(',').map(Number); if (zMan([tx, ty], [x, y]) <= det && !run.trapsDone[key] && run.traps.indexOf(key) < 0) { run.traps.push(key); (run.trapKind = run.trapKind || {})[key] = s.zhid.traps[key]; n++; } }
    if (n) zLog(run, t, 'Детектор: рядом ловушка (' + n + ').'); }
  const E = ZG.ev, K = ZG.kinds[run.kind] || ZG.kinds.exped;
  if (run.steps <= E.safeSteps || run.evN >= E.max || run.steps - run.evAt < E.gap) return null;
  if (M.exits.some(e => e.x === x && e.y === y) || (M.start[0] === x && M.start[1] === y)) return null;
  const dg = M.danger ? M.danger[zSec(M, x, y)] || 1 : 1;
  if (zr(s) >= E.base * dg * K.ev) return null;
  const w = Object.assign({}, E.w); if (!(run.kit.veh)) w.breakdown = 0; if (run.trader || run.flags.trader) w.trader = 0;
  w.anomaly *= Math.max(0.25, 1 - 0.25 * det);   // детектор: в аномалии попадают реже
  const tot = Object.values(w).reduce((a, b) => a + b, 0); if (!tot) return null;
  let r = zr(s) * tot, ev = 'stash'; for (const k in w) { r -= w[k]; if (r < 0) { ev = k; break; } }
  run.evN++; run.evAt = run.steps;
  const hurt = p => { for (const id in run.hp) if (run.hp[id] > 0) run.hp[id] = Math.max(0.05, Math.round((run.hp[id] - p) * 1000) / 1000); };
  if (ev === 'ambush') {
    if (zgAvoid(s, run, M, x, y, t, 'ambush')) { zLog(run, t, 'Впереди засада мародёров — отряд обошёл её незамеченным.'); return null; }
    const n = 2 + Math.round((dg - 1) * 3), id = 'amb' + run.evN;
    zgWear(run, t, E.ambushDur, 'засада');
    zMeet(run, 'amb', { name: 'Засада мародёров', units: [['raider', n], ['dog', dg >= 1.4 ? 1 : 0]].filter(u => u[1] > 0) }, id, t);
    return 'stop';
  }
  if (ev === 'anomaly') {
    const a = zgAnom(run), p = Math.round(E.anomHp * (1 - a) * 1000) / 1000; hurt(p); zgWear(run, t, E.anomDur * (1 - a), 'аномалия');
    let msg = 'Аномальное поле! Отряд задело (−' + Math.round(p * 100) + '% здоровья' + (a ? ', защита поглотила ' + Math.round(a * 100) + '%' : '') + ').';
    if (run.kind === 'exped' && zr(s) < E.anomCrystal * Math.min(2, dg)) { const e = zgZmEntry('zm_anom', 1), g = zgAdd(run, e); if (g.length) zgGround(run, x, y, g); msg += ' В центре аномалии — кристалл' + (g.length ? ' (рюкзак полон — остался на земле).' : '!'); zFind(run, t, 'Аномалия', [e], new Set(g)); }
    zLog(run, t, msg); return null;
  }
  if (ev === 'rad') {
    const c = zgChem(run), p = Math.round(E.radHp * (1 - c) * 1000) / 1000, sup = Math.round(E.radSup * (1 - c)); hurt(p);
    if (!zInf(run)) run.supplies = Math.max(0, run.supplies - sup);
    zLog(run, t, 'Радиоактивное пятно: −' + Math.round(p * 100) + '% здоровья, −' + sup + ' снабжения' + (c ? ' (защита ' + Math.round(c * 100) + '%)' : '') + '.'); return null;
  }
  if (ev === 'stash') {
    const see = Math.min(0.9, E.stashSee + ((run.kit.st.cache || 0) / 100) * 2);
    if (zr(s) >= see) return null;
    ZG_CTX = { exped: run.kind === 'exped', dg };
    const got = zLootBox(s, s.fighters[0].lvl, 1 + (zr(s) < 0.4 ? 1 : 0), dg >= 1.4 ? 1 : 0, !!M.ny), gr = new Set();
    for (const e of got) { const g = zgAdd(run, e); if (g.length) { zgGround(run, x, y, g); gr.add(e); } }
    zFind(run, t, 'Заброшенный склад', got, gr);
    zLog(run, t, 'Заброшенный склад! Добыча: ' + got.map(e => e.name).join(', ') + (gr.size ? ' (часть осталась на земле — рюкзак полон)' : '') + '.'); return null;
  }
  if (ev === 'trader') {
    run.flags.trader = 1; const T = ZG.trader, offers = [], pool = ['zm_mech', 'zm_elec', 'zm_frame', 'zm_bp'];
    for (let i = 0; i < T.offers; i++) { const k = pool.splice(Math.floor(zr(s) * pool.length), 1)[0]; offers.push({ k, n: 3 + Math.floor(zr(s) * 4), price: k === 'zm_bp' ? T.bp : T.mat, left: 2 }); }
    if (zr(s) < 0.5 * dg) offers.push({ k: zr(s) < 0.5 ? 'zm_anom' : ['zs_cart', 'zs_quad', 'zs_phantom'][Math.floor(zr(s) * 3)], n: 1, price: 0, left: 1 }), offers[offers.length - 1].price = ZGM[offers[offers.length - 1].k].st === 'zs' ? T.zs : T.anom;
    run.trader = { x, y, until: t + E.traderMs, offers };
    zLog(run, t, 'Тайный торговец! Предлагает материалы за кредиты — 3 минуты, пока отряд рядом.'); return 'stop';
  }
  if (ev === 'breakdown') { zgWear(run, t, E.breakDur, 'поломка'); zLog(run, t, 'Поломка транспорта: −' + E.breakDur + ' прочности.'); return null; }
  return null;
}
function zgGround(run, x, y, arr) { const k = x + ',' + y; run.ground[k] = (run.ground[k] || []).concat(arr); run.fullAt = (run.fullAt || 0) + arr.length; }

/* ---------- склад, гараж, мастерская: команды вне похода ---------- */
const zgLvlOf = s => s.fighters[0].lvl;
/* zs_veh — общий счёт схем транспорта (любые: «Скорпион», «Титан», «Полярный экспресс»); списываются начиная с самой большой стопки */
const ZS_VEH = ['zs_cart', 'zs_quad', 'zs_sled'];
const zgMatN = (G, k) => k === 'zs_veh' ? ZS_VEH.reduce((a, x) => a + (G.mat[x] || 0), 0) : (G.mat[k] || 0);
const zgMatHave = (G, need, mul) => Object.keys(need).every(k => zgMatN(G, k) >= Math.ceil(need[k] * (mul || 1)));
const zgMatTake = (G, need, mul) => { const got = {}; for (const k in need) { let n = Math.ceil(need[k] * (mul || 1));
    if (k === 'zs_veh') { for (const x of ZS_VEH.slice().sort((a, b) => (G.mat[b] || 0) - (G.mat[a] || 0))) { const t = Math.min(n, G.mat[x] || 0); if (t > 0) { G.mat[x] -= t; got[x] = (got[x] || 0) + t; n -= t; } } }
    else { G.mat[k] = (G.mat[k] || 0) - n; got[k] = (got[k] || 0) + n; } } return got; };
const zgMatGive = (G, need, mul) => { for (const k in need) { const x = k === 'zs_veh' ? 'zs_cart' : k; G.mat[x] = (G.mat[x] || 0) + Math.ceil(need[k] * (mul || 1)); } };
/* цена шага улучшения: q — текущее качество */
/* цена улучшения модуля техники: дороже предметов в 1,5 раза; материалы — по назначению модуля */
function zgModCost(v, m) {
  const M = ZVM[m]; if (!M || !v) return null; const q = zgModL(v, m); if (q >= 4) return null;
  const U = ZG.up, k = U.mult[q], need = {}; const MM = zgModMat(v, m); need[MM[0]] = Math.ceil(U.mat * k * 1.5); need[MM[1]] = (need[MM[1]] || 0) + Math.ceil(U.mat * k * 1.5);
  if (U.bp[q]) need.zm_bp = (need.zm_bp || 0) + U.bp[q]; if (U.anom[q]) need.zm_anom = U.anom[q]; if (U.red[q]) need.zs_red = U.red[q];
  return { need, cr: Math.round(U.cr * k * 1.5), ms: U.min[q] * 60000, to: q + 1 };
}
function zgUpCost(it) {
  const D = ZGI[it.k], q = it.q | 0; if (!D || q >= 4) return null;
  const U = ZG.up, m = U.mult[q], g = U.by[D.grp] || U.by.armor, need = {};
  need[g[0]] = (need[g[0]] || 0) + U.mat * m; need[g[1]] = (need[g[1]] || 0) + U.mat * m;
  if (U.bp[q]) need.zm_bp = (need.zm_bp || 0) + U.bp[q]; if (U.anom[q]) need.zm_anom = U.anom[q]; if (U.red[q]) need.zs_red = U.red[q];
  const tier = D.slot === 'pack' ? 1.2 : D.price >= 25000 || !D.price ? 1.2 : 1;
  return { need, cr: Math.round(U.cr * m * tier), ms: U.min[q] * 60000, to: q + 1 };
}
const zgBusy = (G, id) => G.wq.some(j => j.id === id || j.item === id);
const zgJobsEnd = G => G.wq.reduce((a, j) => Math.max(a, j.end || 0), 0);
function zgSync(s, now) {   // завершение работ мастерской (лениво, при любом запросе)
  const G = s.zg; if (!G || !G.wq || !G.wq.length) return;
  const done = [];
  for (const j of G.wq) if (j.end <= now) done.push(j);
  for (const j of done) {
    G.wq.splice(G.wq.indexOf(j), 1);
    if (j.t === 'up') { const it = zgItem(G, j.item); if (it) it.q = Math.min(4, Math.max(it.q | 0, j.to)); }
    else if (j.t === 'veh') { if (ZGV[j.to] && !G.veh.some(x => x.k === j.to)) { const id = 'v' + (G.nid++); G.veh.push({ id, k: j.to, dur: ZGV[j.to].dur, mods: {}, fuel: 0 }); if (!G.vc) G.vc = id; } }
    else if (j.t === 'mod') { const v = zgVeh(G, j.item); if (v) { v.mods = v.mods || {}; v.mods[j.m] = Math.min(4, Math.max(zgModL(v, j.m), j.to)); if (!G.vc && j.vc) G.vc = v.id; } }
    else if (j.t === 'gear') { G.it.push({ id: 'g' + (G.nid++), k: j.to, q: j.q | 0 }); }
    (G.log = G.log || []).unshift({ t: j.end, m: j.n + ' — готово.' }); if (G.log.length > 20) G.log.length = 20;
  }
  // очередь: следующая работа начинается, когда кончилась предыдущая (время уже заложено при постановке)
}
function zgQueue(G, now, ms) { const st = Math.max(now, zgJobsEnd(G)); return { start: st, end: st + ms }; }
function zgHandle(s, action, p, now) {
  const G = zgOf(s); zgSync(s, now);
  const L = zgLvlOf(s);
  switch (action) {
    case 'zoneGearBuy': {
      zgNeedFree(s); const k = String(p.key || ''), D = ZGI[k];
      if (!D || !D.price) throw new GameError('Этого нет в продаже.');
      if (L < D.lvl) throw new GameError('Нужен ' + D.lvl + ' уровень командира.');
      if (G.it.length >= ZG.store) throw new GameError('Склад Зоны полон (' + ZG.store + '). Продайте лишнее.');
      zpPay(s, zpPs(D.price)); const id = 'g' + (G.nid++); G.it.push({ id, k, q: 0 });
      if (!G.eq[D.slot]) G.eq[D.slot] = id;
      return { id, cost: D.price };
    }
    case 'zoneGearEquip': {
      zgNeedFree(s); const it = zgItem(G, String(p.id || '')); if (!it || !ZGI[it.k]) throw new GameError('Нет такого предмета.');
      const D = ZGI[it.k]; if (L < D.lvl) throw new GameError('Нужен ' + D.lvl + ' уровень командира.');
      if (zgBusy(G, it.id)) throw new GameError('Предмет в мастерской.');
      G.eq[D.slot] = it.id; return { slot: D.slot };
    }
    case 'zoneGearOff': {
      zgNeedFree(s); const sl = String(p.slot || ''); if (!ZG.slots.includes(sl)) throw new GameError('Нет такого слота.');
      if (sl === 'pack') throw new GameError('Без рюкзака в Зону не ходят — наденьте другой.');
      delete G.eq[sl]; return {};
    }
    case 'zoneGearSell': {
      zgNeedFree(s); const it = zgItem(G, String(p.id || '')); if (!it) throw new GameError('Нет такого предмета.');
      const D = ZGI[it.k]; if (it.k === 'zp_hike' && G.it.filter(x => x.k === 'zp_hike').length <= 1) throw new GameError('Походный рюкзак выдаётся один — его не продать.');
      if (Object.values(G.eq).includes(it.id)) throw new GameError('Сначала снимите предмет.');
      if (zgBusy(G, it.id)) throw new GameError('Предмет в мастерской.');
      const c = Math.floor(zpPs(D.price || 20000) * ZG.sell * zgQ(it.q).m);   // в осколках
      G.it.splice(G.it.indexOf(it), 1); zpGive(s, c); return { ps: c };
    }
    case 'zoneVehBuy': {
      zgNeedFree(s); const k = String(p.key || ''), V = ZGV[k], cur = String(p.cur || 'c');
      if (!V || V.craft || (!V.price && !V.nx && !V.flk && !V.sup)) throw new GameError('Этого нет в продаже.');
      if (V.ny && !NY_SCALE.on && !(cur === 'nx' && V.nx)) throw new GameError('Сезонный транспорт продаётся в праздничный сезон.');
      if (L < V.lvl) throw new GameError('Нужен ' + V.lvl + ' уровень командира.');
      if (G.veh.some(v => v.k === k)) throw new GameError('Такая техника у вас уже есть.');
      if (G.veh.length >= 6) throw new GameError('Гараж полон.');
      let paid;
      if (V.sup) { if (supLv(s, now) < V.sup) throw new GameError('Только для подписчиков Iron Divide на Boosty: уровень «' + SUP[V.sup] + '».'); paid = {}; }
      else if (cur === 'nx' && V.nx) { if ((s.nx || 0) < V.nx) throw new GameError('Не хватает Nexus (нужно ' + V.nx + ').'); s.nx -= V.nx; paid = { nx: V.nx }; }
      else if (cur === 'flk' && V.flk) { if ((s.flk || 0) < V.flk) throw new GameError('Не хватает снежинок (нужно ' + V.flk + ').'); s.flk -= V.flk; paid = { flk: V.flk }; }
      else { if (!V.price) throw new GameError('Выберите валюту.'); const pc = zpPc(V.price); if ((s.pc || 0) < pc) throw new GameError('Не хватает Р-кристаллов: нужно ' + pc + ', есть ' + (s.pc || 0) + '.'); s.pc -= pc; paid = { pc }; }
      const id = 'v' + (G.nid++); G.veh.push({ id, k, dur: V.dur, mods: {}, fuel: 0 }); if (!G.vc) G.vc = id;
      return { id, paid };
    }
    case 'zoneVehSet': {
      zgNeedFree(s); const id = p.id == null || p.id === '' ? null : String(p.id);
      if (id && !zgVeh(G, id)) throw new GameError('Нет такого транспорта.');
      if (id && zgBusy(G, id)) throw new GameError('Транспорт в мастерской.');
      { const V = id && ZGV[zgVeh(G, id).k]; if (V && V.sup > supLv(s, now)) throw new GameError('«' + V.name + '» выезжает только у подписчиков «' + SUP[V.sup] + '» на Boosty.'); }
      G.vc = id; return {};
    }
    case 'zoneVehRepair': {
      zgNeedFree(s); const v = zgVeh(G, String(p.id || '')); if (!v) throw new GameError('Нет такого транспорта.');
      if (zgBusy(G, v.id)) throw new GameError('Техника в мастерской.');
      const VS = zgVehStats(v), miss = Math.ceil(VS.dur - v.dur); if (miss <= 0) throw new GameError('Техника исправна.');
      const cr = Math.round(miss * ZG.veh.repairCr), mech = Math.ceil(miss * ZG.veh.repairMech);
      const ps = zpPs(cr); if (zpHaveS(s) < ps) throw new GameError('Не хватает Р-осколков: нужно ' + ps + ', в рюкзаке ' + zpHaveS(s) + '.');
      if ((G.mat.zm_mech || 0) < mech) throw new GameError('Нужно механических деталей: ' + mech + ' (есть ' + (G.mat.zm_mech || 0) + ').');
      zpPay(s, ps); G.mat.zm_mech -= mech; v.dur = VS.dur; return { ps, mech };
    }
    case 'zoneVehFuel': {   // заправить бак: сначала из резерва канистр, недостающее — покупка
      zgNeedFree(s); const v = zgVeh(G, String(p.id || '')); if (!v) throw new GameError('Нет такой техники.');
      const VS = zgVehStats(v), need = Math.round((VS.tank - (+v.fuel || 0)) * 100) / 100; if (need <= 0.01) throw new GameError('Бак полный.');
      const res = Math.min(G.fuel || 0, need), buy = Math.round((need - res) * 100) / 100, cost = buy > 0.01 ? Math.ceil(buy / ZG.fuel.can) : 0;   // 1 осколок за каждые 10 л
      zpPay(s, cost); G.fuel = Math.round((G.fuel - res) * 100) / 100; v.fuel = VS.tank; return { fuel: v.fuel, res, buy, cost };
    }
    case 'zoneVehMod': {   // улучшение модуля техники
      zgNeedFree(s); const v = zgVeh(G, String(p.id || '')), m = String(p.m || ''); if (!v) throw new GameError('Нет такой техники.');
      if (!ZVM[m]) throw new GameError('Нет такого модуля.');
      if (zgBusy(G, v.id)) throw new GameError('Эта техника уже в мастерской.');
      if (G.wq.length >= ZG.jobs.max) throw new GameError('Очередь мастерской заполнена (' + ZG.jobs.max + ').');
      const C = zgModCost(v, m); if (!C) throw new GameError('Модуль уже легендарный.');
      if (!zgMatHave(G, C.need)) throw new GameError('Не хватает материалов.');
      const ps = zpPay(s, zpPs(C.cr)); zgMatTake(G, C.need);
      const was = G.vc === v.id; if (was) G.vc = null;   // на время работы машина в мастерской
      const Q = zgQueue(G, now, C.ms), id = 'w' + (G.nid++);
      G.wq.push({ id, t: 'mod', item: v.id, m, to: C.to, vc: was ? 1 : 0, n: ZGV[v.k].name + ': ' + zgModN(v, m).toLowerCase() + ' → ' + zgQ(C.to).s, start: Q.start, end: Q.end, ps, need: C.need });
      return { id, end: Q.end };
    }
    case 'zoneKitSave': {   // комплект: надетое + техника
      zgNeedFree(s); const i = p.i | 0; if (i < 0 || i > 2) throw new GameError('Комплектов три.');
      const name = String(p.name || '').replace(/[<>"'&]/g, '').trim().slice(0, 20) || 'Комплект ' + (i + 1);
      G.kits[i] = { n: name, eq: Object.assign({}, G.eq), vc: G.vc || null }; return { i };
    }
    case 'zoneKitLoad': {
      zgNeedFree(s); const K = G.kits[p.i | 0]; if (!K) throw new GameError('Комплект пуст.');
      const miss = [];
      for (const sl of ZG.slots) { const id = K.eq && K.eq[sl]; if (!id) { if (sl !== 'pack') delete G.eq[sl]; continue; }
        const it = zgItem(G, id); if (!it || !ZGI[it.k] || ZGI[it.k].slot !== sl || L < ZGI[it.k].lvl || zgBusy(G, id)) { miss.push(ZG.slotN[sl]); continue; } G.eq[sl] = id; }
      if (K.vc) { const v = zgVeh(G, K.vc); if (v && !zgBusy(G, v.id)) G.vc = v.id; else miss.push('техника'); } else G.vc = null;
      return { miss };
    }
    case 'zoneFuelBuy': {
      zgNeedFree(s); const n = Math.max(1, Math.min(12, p.n | 0)), add = n * ZG.fuel.can, cost = n;   // 1 осколок за канистру
      if (G.fuel + add > ZG.fuel.max) throw new GameError('Больше ' + ZG.fuel.max + ' л не залить (сейчас ' + Math.floor(G.fuel) + ').');
      zpPay(s, cost); G.fuel = Math.round((G.fuel + add) * 100) / 100; return { fuel: G.fuel, cost };
    }
    case 'zoneUpStart': {   // улучшение качества
      zgNeedFree(s); const it = zgItem(G, String(p.id || '')); if (!it || !ZGI[it.k]) throw new GameError('Нет такого предмета.');
      if (zgBusy(G, it.id)) throw new GameError('Предмет уже в работе.');
      if (G.wq.length >= ZG.jobs.max) throw new GameError('Очередь мастерской заполнена (' + ZG.jobs.max + ').');
      const C = zgUpCost(it); if (!C) throw new GameError('Это уже легендарное качество.');
      if (!zgMatHave(G, C.need)) throw new GameError('Не хватает материалов.');
      const ps = zpPay(s, zpPs(C.cr)); zgMatTake(G, C.need);
      const Q = zgQueue(G, now, C.ms), id = 'w' + (G.nid++);
      G.wq.push({ id, t: 'up', item: it.id, to: C.to, n: ZGI[it.k].name + ': ' + zgQ(C.to).s + ' качество', start: Q.start, end: Q.end, ps, need: C.need });
      return { id, end: Q.end };
    }
    case 'zoneCraft': {   // сборка по схеме: транспорт (замена базового) или предмет
      zgNeedFree(s); const k = String(p.key || ''), R = ZGR[k]; if (!R) throw new GameError('Нет такой схемы.');
      if (G.wq.length >= ZG.jobs.max) throw new GameError('Очередь мастерской заполнена (' + ZG.jobs.max + ').');
      let item = null;
      if (R.t === 'veh') { if (!ZGV[k]) throw new GameError('Нет такой техники.'); if (G.veh.some(x => x.k === k) || G.wq.some(j => j.t === 'veh' && j.to === k)) throw new GameError('Такая техника у вас уже есть.');
        if (G.veh.length + G.wq.filter(j => j.t === 'veh').length >= 6) throw new GameError('Гараж полон.'); if (L < ZGV[k].lvl) throw new GameError('Нужен ' + ZGV[k].lvl + ' уровень командира.'); }
      else if (G.it.length >= ZG.store) throw new GameError('Склад Зоны полон.');
      if (!zgMatHave(G, R.need)) throw new GameError('Не хватает материалов или частей схемы.');
      const ps = zpPay(s, zpPs(R.cr)), took = zgMatTake(G, R.need);   // took — что именно списано (для возврата при отмене)
      if (item && G.vc === item) G.vc = null;   // на время сборки транспорт снят
      const Q = zgQueue(G, now, R.min * 60000), id = 'w' + (G.nid++);
      G.wq.push({ id, t: R.t, item, to: k, q: R.q || 0, n: 'Сборка: ' + R.n, start: Q.start, end: Q.end, ps, need: took });
      return { id, end: Q.end };
    }
    case 'zoneJobCancel': {   // отмена: всё возвращается
      zgNeedFree(s); const j = G.wq.find(x => x.id === String(p.id || '')); if (!j) throw new GameError('Нет такой работы.');
      G.wq.splice(G.wq.indexOf(j), 1); s.credits += j.cr | 0; zpGive(s, j.ps | 0); zgMatGive(G, j.need || {});   // старые работы — кредитами, новые — осколками
      if (j.t === 'mod' && j.vc && !G.vc && zgVeh(G, j.item)) G.vc = j.item;   // техника снова выбрана
      // очередь идёт подряд: начатые работы не трогаем, ещё не начатые сдвигаются на место отменённой
      let t = now; for (const x of G.wq.slice().sort((a, b) => a.start - b.start)) { if (x.start > now) { const d = x.end - x.start; x.start = Math.max(now, t); x.end = x.start + d; } t = Math.max(t, x.end); }
      return { cr: j.cr | 0, ps: j.ps | 0 };
    }
  }
  throw new GameError('Неизвестное действие.');
}

/* ---------- рюкзак в походе: перестановка, разделение, объединение, использование, торговец ---------- */
function zgRunHandle(s, action, p, now) {
  const run = s.zone, M = ZONE_MAPS[run.map];
  switch (action) {
    case 'zoneSort': {
      if (Array.isArray(p.order)) {   // порядок от перетаскивания: только те же предметы
        const ids = p.order.map(String); if (ids.length !== run.cargo.length || new Set(ids).size !== ids.length) throw new GameError('Список не совпадает с рюкзаком.');
        const by = new Map(run.cargo.map(c => [c.id, c])); if (!ids.every(id => by.has(id))) throw new GameError('Список не совпадает с рюкзаком.');
        run.cargo = ids.map(id => by.get(id));
      } else {
        const ord = { quest: 0, zm: 1, item: 2, spec: 3, mat: 4 }, by = String(p.by || 'type');
        run.cargo.sort(by === 'value' ? (a, b) => b.v - a.v : (a, b) => (ord[a.k] - ord[b.k]) || String(a.key || a.res || '').localeCompare(String(b.key || b.res || '')) || b.n - a.n);
      }
      run.rev++; return {};
    }
    case 'zoneSplit': {
      const c = run.cargo.find(x => x.id === String(p.id || '')); if (!c || !zgItemKey(c)) throw new GameError('Эту вещь не разделить.');
      const n = p.n | 0; if (n < 1 || n >= c.n) throw new GameError('Сколько отделить: от 1 до ' + (c.n - 1) + '.');
      if (zgUsed(run) + 1 > zgCapOf(run).tot) throw new GameError('Нет свободного слота.');
      const per = c.v / c.n, part = Object.assign({}, c, { n, v: Math.round(per * n) }); delete part.id;
      c.n -= n; c.v = Math.round(per * c.n); zgRename(c); zgRename(part);
      zCargoAdd(run, part); const i = run.cargo.indexOf(c); run.cargo.splice(run.cargo.length - 1, 1); run.cargo.splice(i + 1, 0, part);
      run.rev++; return { id: part.id };
    }
    case 'zoneMerge': {
      const a = run.cargo.find(x => x.id === String(p.a || '')), b = run.cargo.find(x => x.id === String(p.b || ''));
      if (!a || !b || a === b || !zgItemKey(a) || zgItemKey(a) !== zgItemKey(b)) throw new GameError('Объединять можно одинаковые стопки.');
      const max = zgStackOf(a), m = Math.min(max - b.n, a.n); if (m <= 0) throw new GameError('Стопка уже полная (' + max + ').');
      const per = a.v / a.n; b.n += m; b.v = Math.round(b.v + per * m); a.n -= m; a.v = Math.round(per * a.n);
      zgRename(b); if (a.n <= 0) run.cargo.splice(run.cargo.indexOf(a), 1); else zgRename(a);
      run.rev++; return {};
    }
    case 'zoneUseC': {
      const c = run.cargo.find(x => x.id === String(p.id || '')); if (!c || c.k !== 'zm' || !ZGM[c.key] || !ZGM[c.key].use) throw new GameError('Это нельзя использовать.');
      if (run.state !== 'active' || now < run.busyUntil - 50 || run.act) throw new GameError('Сейчас нельзя: отряд занят.');
      let msg;
      if (c.key === 'zu_fuel') { if (!(run.kit.veh && run.kit.veh.fuel > 0)) throw new GameError('Техники нет.'); if ((run.fuel || 0) + ZG.fuel.can > (run.kit.veh.tank || 999)) throw new GameError('Бак почти полный.'); run.fuel = Math.round(((run.fuel || 0) + ZG.fuel.can) * 100) / 100; msg = 'Заправка: +' + ZG.fuel.can + ' л.'; }
      else if (c.key === 'zu_rep') { const V = run.kit.veh; if (!V) throw new GameError('Техники нет.'); if (V.dur >= V.max) throw new GameError('Транспорт исправен.'); V.dur = Math.min(V.max, V.dur + 30); msg = 'Ремкомплект: транспорт подлатан (+30).'; }
      else { if (zInf(run) || run.supplies >= ZONE_CFG.supplies) throw new GameError('Снабжения и так полно.'); run.supplies = Math.min(ZONE_CFG.supplies, run.supplies + 20); msg = 'Сухпаёк: +20 снабжения.'; }
      c.n--; c.v = Math.round(c.v * c.n / (c.n + 1)); if (c.n <= 0) run.cargo.splice(run.cargo.indexOf(c), 1); else zgRename(c);
      zLog(run, now, msg); run.rev++; return { msg };
    }
    case 'zoneTrade': {
      const T = run.trader; if (!T || now > T.until) throw new GameError('Торговец ушёл.');
      if (run.cell[0] !== T.x || run.cell[1] !== T.y) throw new GameError('Торговец остался там, где вы его встретили.');
      const o = T.offers[p.i | 0]; if (!o || o.left <= 0) throw new GameError('Это уже продано.');
      const e = zgZmEntry(o.k, o.n); if (!zgFits(run, Object.assign({}, e))) throw new GameError('Рюкзак полон — освободите слот.');
      const ps = zpPay(s, zpPs(o.price)); o.left--; zgAdd(run, e); zLog(run, now, 'Куплено у торговца: ' + e.name + ' за ' + ps + ' Р-оск.'); run.rev++; return { cost: ps };
    }
  }
  throw new GameError('Неизвестное действие Зоны.');
}
const ZG_ACTIONS = ['zoneGearBuy', 'zoneGearEquip', 'zoneGearOff', 'zoneGearSell', 'zoneVehBuy', 'zoneVehSet', 'zoneVehRepair', 'zoneVehFuel', 'zoneVehMod', 'zoneKitSave', 'zoneKitLoad', 'zoneFuelBuy', 'zoneUpStart', 'zoneCraft', 'zoneJobCancel'];
const ZG_RUN_ACTIONS = ['zoneSort', 'zoneSplit', 'zoneMerge', 'zoneUseC', 'zoneTrade'];
