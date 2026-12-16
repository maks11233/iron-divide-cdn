'use strict';
/* ===================== Аукцион и кланы — правила =====================
   Общие для браузера и сервера (сервер грузит файл вместе с js/core.js — server/src/core-loader.js).
   Лоты, ставки и кланы хранит сервер (server/src/auction.js, server/src/clan.js, таблицы БД); здесь — константы,
   подсказки для интерфейса и ВНУТРЕННИЕ команды изменения состояния игрока. Внутренние команды требуют p.__srv:
   клиент их прислать не может (их нет в схеме запросов server/src/validate.js), их вызывает только сервер. */

/* ---------- аукцион: торговля между игроками только за алмазы (Nexus) ---------- */
const AUC = {
  hours: [8, 24, 48],          // длительность лота
  fee: 0.1,                    // комиссия с продажи — 10% (не меньше 1 💎), сгорает: алмазы не размножаются
  step: 0.05,                  // следующая ставка — не меньше +5% (и не меньше +1 💎)
  maxLots: 10,                 // одновременно выставленных лотов у одного игрока
  minPrice: 1, maxPrice: 1000000,
  sniper: 5 * 60000,           // ставка в последние 5 минут продлевает лот на 5 минут (защита от «снайперов»)
  cats: { weapon: 'Оружие', armor: 'Броня', vest: 'Разгрузки', tag: 'Жетоны', use: 'Расходка' }
};
const aucCat = key => { const sl = ITEMS[key].slot; return sl === 'weapon' ? 'weapon' : sl === 'vest' ? 'vest' : sl === 'tag' ? 'tag' : sl === 'use' ? 'use' : 'armor'; };
const aucFee = price => (price >= 2 ? Math.max(1, Math.floor(price * AUC.fee)) : 0);
const aucMinBid = lot => (lot.bid ? lot.bid + Math.max(1, Math.ceil(lot.bid * AUC.step)) : lot.start);

/* ---------- кланы ---------- */
const CLAN = {
  createLvl: 10, createC: 25000,                       // создание: 10 уровень командира и 25 000 кредитов
  nameRe: /^[A-Za-zА-Яа-яЁё0-9 _\-]{3,18}$/, tagRe: /^[A-Za-zА-Яа-яЁё0-9]{2,4}$/,
  maxLvl: 10, xpTo: L => Math.round(1500 * Math.pow(L, 1.7)),   // опыт клана до следующего уровня
  cap: L => 10 + 3 * L,                                // мест в клане
  xpPerC: 1 / 100, xpPerNx: 10, xpPerWin: 4,           // вклад в казну и победы участников дают опыт клану
  roles: { leader: 'Командир', officer: 'Офицер', treasurer: 'Казначей', veteran: 'Ветеран', member: 'Боец', recruit: 'Новобранец' },   // кланы 2.0: 6 званий (server/src/clan5-cfg.js); «Заместитель» убран 2026-11-30
  // улучшения клана покупаются из казны главой или офицером; действуют на всех участников
  perks: {
    xp: { name: 'Учебный центр', text: '+3% опыта в боях за уровень', eff: 0.03, max: 5 },
    cr: { name: 'Арсенал клана', text: '+3% кредитов за победы за уровень', eff: 0.03, max: 5 },
    zone: { name: 'Снабженцы Зоны', text: '+5 снабжения в начале похода в Зону за уровень', eff: 5, max: 5 },
    med: { name: 'Полевой госпиталь', text: 'раненые лечатся на 8% быстрее за уровень', eff: 0.08, max: 5 }
  },
  perkCost: l => Math.round(6000 * Math.pow(l + 1, 1.8)),   // кредиты из казны за уровень l+1
  perkNeed: l => 2 * l + 1,                                  // нужный уровень клана
  /* кланы 2.0 (2026-11-22): знаки клана — валюта магазина клана. Победа участника: +1 знак, миссия: +2 (до 20 побед бойца в сутки).
     Магазин клана: покупает глава или офицер — на склад клана; со склада раздают бойцам. Бойцы сами кладут на склад расходку, ящики, бафы. */
  cur: { win: 1, mission: 2 }, curName: 'знаки', renameNx: 300,
  store: { kinds: ['use'], max: 9999 },
  shop: [
    { id: 'cons', key: 'box_cons', n: 1, price: 25, lvl: 1, name: 'Ящик расходки' },
    { id: 'drink', key: 'box_drink', n: 1, price: 25, lvl: 1, name: 'Ящик напитков' },
    { id: 'mk', key: 'mk4_q2', n: 5, price: 20, lvl: 1, name: 'Аптечки ×5' },
    { id: 'mega', key: 'mega', n: 3, price: 30, lvl: 2, name: 'Рупоры ×3' },
    { id: 'cq2', key: 'box_cq2', n: 1, price: 60, lvl: 3, name: 'Ящик редкой расходки' },
    { id: 'vip', key: 'vip_1h', n: 1, price: 90, lvl: 3, name: 'VIP на 1 час (3 в неделю)', week: 3 },   // 2026-11-27: не больше 3 покупок за 7 дней
    { id: 'cq3', key: 'box_cq3', n: 1, price: 140, lvl: 5, name: 'Ящик эпической расходки' },
    { id: 'rh', key: 'sch_rh', n: 3, price: 120, lvl: 4, name: 'Чертежи шлема ×3' },
    { id: 'rb', key: 'sch_rb', n: 3, price: 120, lvl: 4, name: 'Чертежи бронежилета ×3' },
    { id: 'rl', key: 'sch_rl', n: 3, price: 120, lvl: 4, name: 'Чертежи штанов ×3' },
    { id: 'rf', key: 'sch_rf', n: 3, price: 120, lvl: 4, name: 'Чертежи ботинок ×3' },
    { id: 'rv', key: 'sch_rv', n: 3, price: 120, lvl: 4, name: 'Чертежи разгрузки ×3' },
    { id: 'cq4', key: 'box_cq4', n: 1, price: 300, lvl: 7, name: 'Ящик легендарной расходки' }
  ],
  /* операции: карта из 6 точек, как кампания. Точку берут вместе — победами бойцов клана (any — любые бои, mission — кампания и
     задания дня, pvp — битвы с игроками). За точку: участникам кредиты и расходка, клану знаки. За всю операцию — общая награда
     всем участникам (сообщение при входе). На операцию — opHours часов. */
  opHours: 1,   // 2026-11-27 (просьба игрока): на прохождение операции — 1 час с момента старта, таймер в «Операциях»
  ops: {
    frost: { name: 'Операция «Метель»', lvl: 1, map: 'snow', text: 'Перерезать зимний путь снабжения режима через перевал.', nodes: [
      { name: 'Снежный блокпост', k: 'any', n: 15, x: 12, y: 74, c: 600, it: [['mk2', 2]], cur: 15 },
      { name: 'Склад горючего', k: 'mission', n: 12, x: 28, y: 52, c: 800, it: [['grenade_q1', 2]], cur: 20 },
      { name: 'Радарная станция', k: 'any', n: 25, x: 46, y: 66, c: 1000, it: [['ab_acc_q1', 2]], cur: 25 },
      { name: 'Мост через ущелье', k: 'pvp', n: 8, x: 60, y: 38, c: 1200, it: [['stim_q1', 2]], cur: 30 },
      { name: 'Ледяная крепость', k: 'mission', n: 20, x: 76, y: 56, c: 1500, it: [['mk3_q1', 3]], cur: 40 },
      { name: 'Штаб перевала', k: 'any', n: 40, x: 90, y: 26, c: 2500, it: [['box_cons', 1]], cur: 60 }],
      fin: { c: 5000, it: [['box_cq2', 1], ['box_drink', 1]], cur: 100 } },
    steel: { name: 'Операция «Стальной клин»', lvl: 3, map: 'steel', text: 'Ударить по заводскому поясу и сорвать выпуск брони для Раскола.', nodes: [
      { name: 'Проходная завода', k: 'any', n: 30, x: 10, y: 60, c: 1200, it: [['mk3_q1', 2]], cur: 25 },
      { name: 'Литейный цех', k: 'mission', n: 25, x: 26, y: 36, c: 1600, it: [['gr2_q2', 2]], cur: 35 },
      { name: 'Депо бронепоездов', k: 'pvp', n: 15, x: 44, y: 62, c: 2000, it: [['ab_crt_q2', 2]], cur: 45 },
      { name: 'Энергоблок', k: 'any', n: 50, x: 60, y: 30, c: 2400, it: [['sm_dmg_q2', 2]], cur: 55 },
      { name: 'Испытательный полигон', k: 'mission', n: 35, x: 76, y: 58, c: 3000, it: [['mk4_q2', 3]], cur: 70 },
      { name: 'Кабинет директора', k: 'any', n: 70, x: 90, y: 34, c: 5000, it: [['box_cq2', 1]], cur: 100 }],
      fin: { c: 12000, it: [['box_cq3', 1], ['sch_rb', 2]], cur: 200 } },
    omega: { name: 'Операция «Омега»', lvl: 6, map: 'omega', text: 'Спуститься в разлом под стеной и уничтожить запасы «Состава Р».', nodes: [
      { name: 'Шахтный подъёмник', k: 'any', n: 50, x: 12, y: 30, c: 2500, it: [['mk4_q3', 2]], cur: 50 },
      { name: 'Лаборатория Вейля', k: 'mission', n: 40, x: 28, y: 60, c: 3200, it: [['gr4_q3', 2]], cur: 70 },
      { name: 'Хранилище образцов', k: 'pvp', n: 25, x: 46, y: 34, c: 4000, it: [['ab_sup_q3', 2]], cur: 90 },
      { name: 'Насосная станция', k: 'any', n: 80, x: 62, y: 64, c: 4800, it: [['sm_foc_q3', 2]], cur: 110 },
      { name: 'Ядро разлома', k: 'mission', n: 60, x: 78, y: 36, c: 6000, it: [['mk5_q3', 3]], cur: 140 },
      { name: 'Командный бункер', k: 'any', n: 120, x: 90, y: 66, c: 10000, it: [['box_cq3', 1]], cur: 200 }],
      fin: { c: 30000, it: [['box_cq4', 1], ['sch_rh', 3], ['sch_rv', 3]], cur: 400 } },
    /* элитная (2026-11-28): враги в 1,5 раза сильнее, раз в 7 дней на клан; за точки — Р-пыль и Р-осколки, в конце — Р-кристалл (полный вклад: 2+ боя) */
    crystal: { name: 'Элитная операция «Кристалл»', lvl: 6, map: 'omega', elite: 1, hard: 1.5, weekCd: 7, text: 'Отбить у режима главное хранилище «Состава Р». Охрана — лучшие части Корвина: враги в полтора раза сильнее. Раз в неделю. За точки — Р-пыль и Р-осколки, в конце каждому участнику — Р-кристалл.', nodes: [
      { name: 'Внешний периметр', k: 'any', n: 60, x: 10, y: 64, c: 3000, it: [['mk4_q3', 2]], pr: { pd: 40 }, cur: 60 },
      { name: 'КПП хранилища', k: 'mission', n: 50, x: 26, y: 38, c: 3600, it: [['gr4_q3', 2]], pr: { pd: 60 }, cur: 80 },
      { name: 'Склад реагентов', k: 'pvp', n: 30, x: 44, y: 62, c: 4400, it: [['ab_sup_q3', 2]], pr: { ps: 1 }, cur: 100 },
      { name: 'Лаборатория очистки', k: 'any', n: 100, x: 60, y: 32, c: 5200, it: [['sm_foc_q3', 2]], pr: { ps: 2 }, cur: 120 },
      { name: 'Охраняемый шлюз', k: 'mission', n: 80, x: 76, y: 60, c: 6500, it: [['mk5_q3', 3]], pr: { ps: 2 }, cur: 150 },
      { name: 'Хранилище «Состава Р»', k: 'any', n: 150, x: 90, y: 30, c: 11000, it: [['box_pr', 1]], pr: { ps: 3 }, cur: 220 }],
      fin: { c: 30000, it: [['box_pr', 1]], pr: { pc: 1 }, prHalf: { ps: 10 }, cur: 450 } }
  },
  opKind: { any: 'любые победы', mission: 'победы в миссиях', pvp: 'победы над игроками' },
  emblems: ['wolf', 'skull', 'star', 'eagle', 'bolt', 'shield', 'crown', 'flame', 'target', 'anchor', 'snake', 'bear'],
  colors: ['#c0392b', '#e67e22', '#d4ac0d', '#27ae60', '#16a085', '#2980b9', '#8e44ad', '#7f8c8d']
};
const CLAN_EMB = { wolf: '🐺', skull: '💀', star: '★', eagle: '🦅', bolt: '⚡', shield: '🛡', crown: '♛', flame: '🔥', target: '◎', anchor: '⚓', snake: '🐍', bear: '🐻' };
// бонус клана для правил: доля (xp, cr, med) или число (zone)
const clanBonus = (s, k) => (s && s.clan && s.clan.perks && s.clan.perks[k] ? CLAN.perks[k].eff * s.clan.perks[k] : 0);

/* ---------- внутренние команды (только сервер) ---------- */
function aucGiveItem(s, e) {   // предмет с аукциона: в рюкзак (стопка расходки — в стопку), иначе — на склад аукциона
  const d = ITEMS[e.key]; if (!d) return false;
  if (d.slot === 'use') {
    let n = e.n | 0;
    for (const st of s.inv) if (n > 0 && st.key === e.key && st.n < STACK_MAX) { const t = Math.min(n, STACK_MAX - st.n); st.n += t; n -= t; }
    while (n > 0 && invUsed(s) < invCap(s)) { const t = Math.min(n, STACK_MAX); s.inv.push({ uid: 'i' + (s.nid++), key: e.key, plus: 0, n: t }); n -= t; }
    if (n > 0) { (s.abuf = s.abuf || []).push({ key: e.key, plus: 0, n }); return false; }
    return true;
  }
  if (invUsed(s) < invCap(s)) { s.inv.push({ uid: 'i' + (s.nid++), key: e.key, plus: Math.max(0, Math.min(PLUS_MAX, e.plus | 0)), n: 1 }); return true; }
  (s.abuf = s.abuf || []).push({ key: e.key, plus: e.plus | 0, n: 1 }); return false;
}
const socialBusy = s => s.zone && s.zone.state !== 'done' ? 'Вы в Зоне. Сначала выйдите из неё.' : s.active ? 'Сначала завершите текущий бой.' : null;
function socialHandle(s, action, p, now) {
  if (action === 'aucClaim') {   // забрать со склада аукциона (обычное действие игрока)
    const B = s.abuf || []; let n = 0;
    while (B.length) {
      const e = B[0], d = ITEMS[e.key]; if (!d) { B.shift(); continue; }
      const fits = d.slot === 'use' ? s.inv.some(x => x.key === e.key && x.n < STACK_MAX) || invUsed(s) < invCap(s) : invUsed(s) < invCap(s);
      if (!fits) break;
      B.shift(); if (!aucGiveItem(s, e)) { B.unshift(B.pop()); break; } n++;
    }
    if (!n) throw new GameError(B.length ? 'Рюкзак полон.' : 'Склад аукциона пуст.');
    return { n, left: B.length };
  }
  if (p.__srv !== true) throw new GameError('Неизвестное действие.');
  switch (action) {
    case 'rtGrant': {   // Центр рейтингов: награда за лигу/место/сезон — только с сервера, один раз (таблица rt_reward, server/src/rating.js)
      const R = { c: 0, items: [], title: null };
      const c = Math.max(0, Math.min(5000000, p.c | 0)); if (c) { s.credits += c; R.c = c; }
      for (const [k, n] of (Array.isArray(p.items) ? p.items : []).slice(0, 10)) { const key = String(k) === 'box_cq' ? nyBoxQ(s.fighters[0].lvl || 1) : String(k); if (!ITEMS[key]) continue; for (let i = 0; i < Math.max(0, Math.min(20, n | 0)); i++) addItem(s, key, true); R.items.push([key, n | 0]); }   // box_cq — ящик расходки лучшего качества по уровню for (let i = 0; i < Math.max(0, Math.min(20, n | 0)); i++) addItem(s, key, true); R.items.push([key, n | 0]); }
      if (p.title && p.title.k) { s.rtt = Array.isArray(s.rtt) ? s.rtt : []; if (!s.rtt.some(x => x.k === String(p.title.k))) s.rtt.push({ k: String(p.title.k).slice(0, 40), n: String(p.title.n || '').slice(0, 60), ic: String(p.title.ic || '').slice(0, 20), at: now }); R.title = p.title.n; }
      if (s.rtt && s.rtt.length > 60) s.rtt = s.rtt.slice(-60);
      return R;
    }
    case 'admGrant': {   // админка: выдать/списать валюту (только с сервера, после входа администратора с 2FA; запись в журнале админки и currency_log)
      const C = { credits: 'кредитов', supplies: 'припасов', parts: 'деталей', nx: 'алмазов Nexus', flk: 'снежинок', energy: 'энергии', wood: 'дерева', coal: 'угля', iron: 'железа', chips: 'микросхем' };
      const k = String(p.cur || ''); if (!C[k]) throw new GameError('Нет такой валюты.');
      const res = RES_KEYS.includes(k); if (res) s.res = s.res || {};
      const was = res ? (s.res[k] || 0) : (s[k] || 0);
      // p.set — установить точное значение (управление валютой в карточке игрока), иначе p.n — прибавить/списать
      const n = p.set != null && p.set !== '' ? Math.trunc(+p.set) - was : Math.trunc(+p.n);
      if (p.set != null && p.set !== '' && (!Number.isFinite(+p.set) || +p.set < 0 || +p.set > 1000000000)) throw new GameError('Значение: от 0 до 1 000 000 000.');
      if (!Number.isFinite(n) || Math.abs(n) > 1000000000 || (n === 0 && p.set == null)) throw new GameError('Количество: целое число, не 0, по модулю до 1 000 000 000.');
      let now2 = Math.max(0, was + n);
      if (k === 'energy') now2 = Math.min(now2, Math.max(was, energyMax()));   // энергия — не выше запаса (иначе срежется при следующем входе)
      if (res) s.res[k] = now2; else s[k] = now2;
      if (now2 !== was) pushLog(s, now, (now2 > was ? 'Подарок от администрации: +' : 'Списано администрацией: ') + Math.abs(now2 - was) + ' ' + C[k] + '.');
      return { cur: k, name: C[k], was, now: now2, delta: now2 - was };
    }
    case 'admNfx': {   // админка «Эффекты ников»: выдать/снять эффект ника (только с сервера, вход администратора с 2FA, запись в аудите)
      if (p.off) { const had = !!s.nfx; delete s.nfx; if (had) pushLog(s, now, 'Администрация сняла эффект ника.'); return { off: true }; }
      const fx = String(p.fx || ''); if (!NFX[fx]) throw new GameError('Нет такого эффекта.');
      const c = NFX_HEX.test(p.c) ? String(p.c).toLowerCase() : '#22e6e0', c2 = NFX_HEX.test(p.c2) ? String(p.c2).toLowerCase() : '#ffffff', days = Math.max(0, Math.min(3650, p.days | 0));
      s.nfx = { fx, c, c2, until: days ? now + days * 86400000 : 0, at: now };
      pushLog(s, now, 'Подарок от администрации: эффект ника «' + NFX[fx].n + '»' + (days ? ' на ' + days + ' дн.' : ' навсегда') + '.');
      return { nfx: s.nfx, name: NFX[fx].n };
    }
    case 'admSupClear': {   // админка: снять подписку Boosty (жетоны уровней) — облик/фон подписчика сбросятся при следующем входе
      const had = !!(s.sup && s.sup.u && Object.keys(s.sup.u).length); if (s.sup) s.sup.u = {};
      if (had) pushLog(s, now, 'Администрация сняла подписку Boosty.'); return { had };
    }
    case 'admPin': {   // пин-код (server/src/pins.js, только с сервера: код проверен, активация записана): предметы и валюта
      const CN = { credits: 'кредиты', supplies: 'припасы', parts: 'детали', nx: 'Nexus', flk: 'снежинки', energy: 'энергия', wood: 'дерево', coal: 'уголь', iron: 'железо', chips: 'микросхемы', fch: 'фишки' };
      const R = { items: [], cur: {} }, got = [];
      for (const [k0, n0] of (Array.isArray(p.items) ? p.items : []).slice(0, 10)) {
        const key = String(k0), n = Math.max(0, Math.min(999, n0 | 0)); if (!ITEMS[key] || !n) continue;
        for (let i = 0; i < n; i++) { const it = addItem(s, key, true); if (ITEMS[key].slot === 'ct' && !it.ct) it.ct = { nm: '', it: [], af: null, lk: 0 }; }
        R.items.push([key, n]); got.push(ITEMS[key].name + (n > 1 ? ' ×' + n : ''));
      }
      for (const [k, n0] of Object.entries(p.cur || {})) {
        const n = Math.max(0, Math.min(100000000, Math.trunc(+n0) || 0)); if (!CN[k] || !n) continue;
        if (RES_KEYS.includes(k)) { s.res = s.res || {}; s.res[k] = (s.res[k] || 0) + n; }
        else if (k === 'fch') s.chips = (s.chips || 0) + n;
        else if (k === 'energy') { s.energy = Math.min(Math.max(s.energy, energyMax()), s.energy + n); }
        else s[k] = (s[k] || 0) + n;
        R.cur[k] = n; got.push(CN[k] + ' +' + n);
      }
      pushLog(s, now, 'Пин-код «' + String(p.name || '').slice(0, 60) + '»: ' + (got.join(', ') || 'награда') + '.');
      return R;
    }
    case 'admPay': {   // оплата Xsolla (server/src/pay.js, только по подписанному вебхуку): +Nexus; возврат платежа — минус, но не ниже 0
      const n = Math.trunc(+p.n); if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 1000000) throw new GameError('Неверная сумма.');
      const was = s.nx || 0, now2 = Math.max(0, was + n); s.nx = now2;
      pushLog(s, now, n > 0 ? 'Пополнение: +' + n + ' Nexus. Спасибо за поддержку!' : 'Платёж отменён: списано ' + (was - now2) + ' Nexus.');
      return { was, now: now2, delta: now2 - was };
    }
    case 'chatMega': {   // общий чат: сообщение через рупор — списать один рупор
      const i = s.inv.findIndex(x => x.key === 'mega'); if (i < 0) throw new GameError('Нет рупора. Рупоры продаются в Nexus market.');
      if (s.inv[i].n > 1) s.inv[i].n--; else s.inv.splice(i, 1);
      return { left: s.inv.filter(x => x.key === 'mega').reduce((a, x) => a + x.n, 0) };
    }
    case 'aucTake': {   // выставить: предмет (или часть стопки) уходит из рюкзака на хранение аукциону
      const why = socialBusy(s); if (why) throw new GameError(why);
      const i = s.inv.findIndex(x => x.uid === p.uid); if (i < 0) throw new GameError('Предмета нет в рюкзаке.');
      const it = s.inv[i], d = ITEMS[it.key], n = d.slot === 'use' ? Math.max(1, Math.min(it.n, p.n | 0 || it.n)) : 1;
      if (d.noAuc) throw new GameError(d.name + ' — именной предмет, на аукцион не выставляется.');
      if (d.slot === 'use' && n < it.n) it.n -= n; else s.inv.splice(i, 1);
      return { key: it.key, plus: it.plus || 0, n, name: d.name, tier: d.tier, lvl: d.lvl || 0, cat: aucCat(it.key) };
    }
    case 'aucPay': {   // ставка или выкуп: алмазы уходят в залог аукциона
      const why = socialBusy(s); if (why && !p.any) throw new GameError(why);
      const nx = p.nx | 0; if (nx <= 0) throw new GameError('Неверная сумма.');
      if ((s.nx || 0) < nx) throw new GameError('Не хватает алмазов: нужно ' + nx + ' 💎, у вас ' + (s.nx || 0) + '.');
      s.nx -= nx; return { nx: s.nx };
    }
    case 'aucGive': {   // выплата продавцу, возврат ставки, покупка, возврат лота
      if (p.nx) s.nx = (s.nx || 0) + Math.max(0, p.nx | 0);
      let toBuf = 0; for (const e of p.items || []) if (!aucGiveItem(s, e)) toBuf++;
      if (p.note) pushLog(s, now, p.note);
      return { buf: toBuf };
    }
    case 'clanPay': {   // взнос в казну клана / оплата создания
      const why = socialBusy(s); if (why) throw new GameError(why);
      const c = Math.max(0, p.c | 0), nx = Math.max(0, p.nx | 0);
      if (p.lvl && s.fighters[0].lvl < p.lvl) throw new GameError('Нужен ' + p.lvl + ' уровень командира.');
      if (s.credits < c) throw new GameError('Не хватает кредитов: нужно ' + c + '.');
      if ((s.nx || 0) < nx) throw new GameError('Не хватает алмазов: нужно ' + nx + ' 💎.');
      // кланы 2.0: ресурсы в казну — дерево, уголь, железо, микросхемы (s.res), детали, припасы
      const R = p.res || {}, rs = {}, rn = { wood: 'дерева', coal: 'угля', iron: 'железа', chips: 'микросхем', parts: 'деталей', supplies: 'припасов' };
      for (const k of Object.keys(rn)) { const n = Math.max(0, R[k] | 0); if (!n) continue; const have = k === 'parts' ? (s.parts || 0) : k === 'supplies' ? (s.supplies || 0) : ((s.res || {})[k] || 0); if (have < n) throw new GameError('Не хватает ' + rn[k] + ': нужно ' + n + ', есть ' + Math.floor(have) + '.'); rs[k] = n; }
      s.credits -= c; s.nx = (s.nx || 0) - nx;
      for (const k of Object.keys(rs)) { if (k === 'parts') s.parts -= rs[k]; else if (k === 'supplies') s.supplies -= rs[k]; else s.res[k] -= rs[k]; }
      return { c, nx, res: rs };
    }
    case 'raidHit': {   // на лагерь напали (сервер, после победы или поражения нападающего): списать добычу, поставить щит, записать в журнал
      const won = !!p.won, L = { c: 0, res: {} };
      if (won && p.loot) {
        L.c = Math.min(s.credits, Math.max(0, p.loot.c | 0)); s.credits -= L.c;
        for (const k of RES_KEYS) { const free = Math.max(0, ((s.res && s.res[k]) || 0) - (typeof raidProt === 'function' ? raidProt(s, k) : 0)), n = Math.min(free, Math.max(0, (p.loot.res && p.loot.res[k]) | 0)); if (n > 0) { s.res[k] -= n; L.res[k] = n; } }   // этап 6: защищённая доля склада не уносится
        s.shield = now + RAID.shield;
      }
      let rew = 0; if (!won && p.loot) { rew = Math.max(0, Math.min(Math.round((p.loot.c | 0) * RAID.defRew), 150 * s.fighters[0].lvl)); s.credits += rew; }   // этап 6: награда защитнику за отбитый рейд
      (s.rlog = s.rlog || []).unshift({ t: now, inc: 1, name: String(p.by || 'Игрок').slice(0, 32), won, loot: won ? L : null, rew }); s.rlog.length = Math.min(s.rlog.length, 20);
      pushLog(s, now, won ? 'На лагерь напал ' + p.by + ' и унёс ' + L.c + ' кр и часть ресурсов. Щит на 4 часа.' : 'Ваш лагерь отбил рейд игрока ' + p.by + '!' + (rew ? ' Награда защитнику: ' + rew + ' кр.' : ''));
      return { loot: L, rew };
    }
    case 'exchBuy': {   // биржа фишек (server/src/exchange.js): курс и стоимость считает сервер; клиент это действие вызвать не может (нет в validate.js, нужен __srv)
      if (!p.__srv) throw new GameError('Неизвестное действие.');
      const chips = p.chips | 0, cost = p.cost | 0, cur = p.cur === 'nx' ? 'nx' : 'credits';
      if (chips <= 0 || cost <= 0 || chips > 1e9 || cost > 1e10) throw new GameError('Неверная покупка.');
      if (cur === 'nx') { if ((s.nx || 0) < cost) throw new GameError('Не хватает Nexus: нужно ' + cost + '.'); s.nx -= cost; }
      else { if (s.credits < cost) throw new GameError('Не хватает кредитов: нужно ' + cost + '.'); s.credits -= cost; }
      s.chips = (s.chips || 0) + chips;
      return { chips, cost, cur, balance: s.chips };
    }
    case 'clanSupply': {   // кланы 2.0: задание снабжения — вылазка за ресурсами для клана, тратит энергию как бой
      const why = socialBusy(s); if (why) throw new GameError(why);
      const e = Math.max(1, Math.min(5, p.energy | 0)); if (s.energy < e) throw new GameError('Не хватает энергии: нужно ' + e + '.');
      if (s.energy >= energyMax()) s.energyAt = now;
      s.energy -= e; return { energy: e };
    }
    case 'copPay': {   // бой операции клана: −1 энергия при старте (начинает офицер за всех записавшихся)
      if (s.energy < 1) throw new GameError('Нет энергии.');
      if (s.energy >= energyMax()) s.energyAt = now;
      s.energy -= 1; return { ok: 1 };
    }
    case 'raidPay': {   // смена цели рейда: только кредиты, без проверки «идёт бой» (разведка — не действие отряда)
      const c = Math.max(0, p.c | 0); if (s.credits < c) throw new GameError('Не хватает кредитов: нужно ' + c + '.');
      s.credits -= c; return { c };
    }
    case 'giftPay': {   // подарок другу: оплата дарителем
      const G = GIFTS[p.key]; if (!G) throw new GameError('Нет такого подарка.');
      if (G.adm && p.__adm !== true) throw new GameError('Этот подарок вручает только администрация.');
      if (G.c && s.credits < G.c) throw new GameError('Не хватает кредитов: нужно ' + G.c + '.');
      if (G.nx && (s.nx || 0) < G.nx) throw new GameError('Не хватает Nexus: нужно ' + G.nx + '.');
      if (G.c) s.credits -= G.c; if (G.nx) s.nx -= G.nx;
      pushLog(s, now, 'Вы подарили «' + G.name + '» игроку ' + String(p.to || '').slice(0, 32) + '.');
      return { key: p.key };
    }
    case 'giftGet': {   // подарок получен: баф на время (тот же подарок — продлевает)
      const G = GIFTS[p.key]; if (!G) throw new GameError('Нет такого подарка.');
      s.gbuf = s.gbuf || {}; s.gbuf[p.key] = Math.max(now, s.gbuf[p.key] || 0) + G.h * 3600000;
      for (const k in s.gbuf) if (s.gbuf[k] <= now) delete s.gbuf[k];
      (s.gifts = s.gifts || []).unshift({ k: p.key, from: String(p.from || '').slice(0, 32), t: now }); s.gifts.length = Math.min(s.gifts.length, 30);
      pushLog(s, now, String(p.from || 'Друг').slice(0, 32) + (G.bad ? ' вручает вам «' : ' дарит вам «') + G.name + '»: ' + G.tx + ' на ' + G.h + ' ч.');
      return { key: p.key, until: s.gbuf[p.key] };
    }
    case 'clanGift': {   // награда клана (операция, склад): кредиты, предметы (не влезло — на склад аукциона «Забрать»), сообщение при входе
      const c = Math.max(0, p.c | 0); if (c) s.credits += c;
      for (const k of ['pd', 'ps', 'pc']) if (p[k]) prAdd(s, k, Math.min(1000, p[k] | 0));   // элитная операция: «Состав Р»
      let buf = 0; for (const e of p.items || []) if (ITEMS[e.key] && !aucGiveItem(s, { key: e.key, n: Math.max(1, e.n | 0), plus: 0 })) buf++;
      if (p.note) pushLog(s, now, String(p.note).slice(0, 200));
      if (p.msg) s.msg = { t: now, h: String(p.h || 'Клан').slice(0, 60), text: String(p.msg).slice(0, 600) };
      return { c, buf };
    }
    case 'clanSet': {   // сведения о клане в состоянии игрока: название, роль, улучшения (для бонусов правил)
      s.clan = p.clan ? { id: p.clan.id | 0, name: String(p.clan.name).slice(0, 18), tag: String(p.clan.tag).slice(0, 4), role: String(p.clan.role), lvl: p.clan.lvl | 0, emb: String(p.clan.emb || ''), col: String(p.clan.col || ''), img: Math.max(0, +p.clan.img || 0), perks: Object.assign({}, p.clan.perks) } : null;
      return {};
    }
  }
  throw new GameError('Неизвестное действие.');
}
