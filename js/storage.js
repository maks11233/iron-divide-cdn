/* ===== Хранилища 2.0 (этап 3, 2026-11-26): рюкзак-сетка, универсальные контейнеры, неполученные награды, контейнерный цех, чертежи =====
   Те же правила в браузере и на сервере (server/src/core-loader.js загружает этот файл после core.js).
   Где лежит:
   • рюкзак — s.inv (как и раньше); у предмета номер ячейки c (0 … вместимость − 1). Номера расставляет сервер (storeNorm).
   • контейнер — предмет рюкзака (ключ ct_*), у него поле ct = { nm, it: [...предметы с c], af: правила автозаполнения | null, lk: id задачи улучшения | 0 }.
     Вложить контейнер в контейнер нельзя. Расходники в контейнере в бою не используются — их надо вернуть в рюкзак.
   • неполученные награды — s.unc: всё, что не поместилось в рюкзак (добыча боя, производство, лишнее после конца VIP). Ничего не исчезает.
   • контейнерный цех — s.cw = { L, b: стройка цеха | null, q: очередь задач, done: готовая продукция, bp: изученные чертежи, n }.
   Таймеры — по времени сервера (как стройка лагеря): закрытая игра не останавливает производство. */

const STORE_CFG = {
  nameMax: 24,                 // пользовательское название контейнера
  queue: 4,                    // задач в очереди цеха
  slots: 1,                    // одновременно в работе
  uncWarn: 40,                 // неполученных больше — предупреждение (предметы не уничтожаются)
  // линейка контейнеров. Качество — шкала игры: 0 серое … 3 фиолетовое, 4 красное (легендарное), 5 золотое (уникальное).
  // Новые модели (сезонные, коллекционные, фракционные) — новой строкой: up.from — из какой модели улучшается; bp — нужен чертёж.
  // Стоимость и время — предварительные (окончательный баланс — на этапе экономики). Ресурсы: c кредиты, s припасы, p детали, w дерево, k уголь, i железо, m микросхемы.
  ct: [
    { id: 'ct_wood', name: 'Деревянный ящик', tier: 0, cap: 16, ws: 1, price: 150, make: { c: 600, w: 300, i: 40, ms: 10 * 60000 },
      text: 'Старые доски, железные уголки, простая защёлка. Хранит что угодно.' },
    { id: 'ct_iron', name: 'Железный ящик', tier: 1, cap: 24, ws: 2, price: 500, make: { c: 3000, w: 230, i: 600, k: 180, ms: 30 * 60000}, up: { from: 'ct_wood', c: 2100, i: 450, k: 150, ms: 20 * 60000},
      text: 'Прочный металлический корпус в армейской зелёной краске, ручки и защёлки.' },
    { id: 'ct_army', name: 'Армейский контейнер', tier: 2, cap: 36, ws: 3, price: 1500, make: { c: 15000, s: 1000, i: 2300, k: 750, m: 100, p: 25, ms: 1.5 * 90 * 60000}, up: { from: 'ct_iron', c: 10000, s: 630, i: 1500, k: 500, m: 75, p: 15, ms: 1.5 * 60 * 60000},
      text: 'Транспортировочный контейнер с рёбрами жёсткости, надёжными креплениями и армейской маркировкой.' },
    { id: 'ct_armor', name: 'Бронированный контейнер', tier: 3, cap: 48, ws: 4, price: 4000, make: { c: 60000, s: 3600, i: 8000, k: 2800, m: 480, p: 100, ms: 2 * 4 * 3600000}, up: { from: 'ct_army', c: 40000, s: 2400, i: 5600, k: 2000, m: 360, p: 72, ms: 2 * 3 * 3600000},
      text: 'Толстая сталь, бронепластины, массивные петли и усиленные замки.' },
    { id: 'ct_spec', name: 'Контейнер спецназа', tier: 4, cap: 64, ws: 5, bp: 'bp_ct_spec', price: 9000, make: { c: 210000, s: 12000, i: 24000, k: 9000, m: 1800, p: 360, ms: 2 * 8 * 3600000}, up: { from: 'ct_armor', c: 150000, s: 8400, i: 18000, k: 6000, m: 1300, p: 270, ms: 2 * 6 * 3600000},
      text: 'Современный тактический кейс: высокопрочный корпус, чёрные и тёмно-зелёные материалы, профессиональные замки.' },
    { id: 'ct_safe', name: 'Военный сейф', tier: 5, cap: 96, ws: 5, bp: 'bp_ct_safe', price: 20000, make: { c: 640000, s: 40000, i: 72000, k: 24000, m: 5600, p: 1100, ms: 2 * 16 * 3600000}, up: { from: 'ct_spec', c: 440000, s: 28000, i: 52000, k: 18000, m: 4000, p: 800, ms: 2 * 12 * 3600000},
      text: 'Массивное защищённое хранилище: толстые стальные стенки, сложный запирающий механизм.' },
    // сезонный: не производится и не улучшается в цехе — только сборка из 50 схем новогодней шкалы (core.js NY_GEAR.c)
    { id: 'ct_ny', name: 'Новогодний ящик', tier: 4, cap: 64, ws: 5, price: 9000, season: 'ny',
      text: 'Праздничный армейский контейнер в красной краске с морозными узорами. Собирается из схем новогодней шкалы.' }
  ],
  // цех: уровни I–V. need — уровень штаба; стройка — по времени сервера
  ws: { max: 5, need: [2, 6, 12, 18, 25], cost: [{ c: 3000, s: 300, w: 400, i: 200 }, { c: 12000, s: 900, w: 600, i: 900, k: 300 }, { c: 40000, s: 2500, i: 2500, k: 900, m: 80, p: 20 },
    { c: 110000, s: 6000, i: 6000, k: 2500, m: 250, p: 60 }, { c: 260000, s: 14000, i: 12000, k: 5000, m: 600, p: 150 }], ms: [15 * 60000, 60 * 60000, 3 * 3600000, 8 * 3600000, 16 * 3600000] },
  // чертежи: изучаются один раз и открывают рецепт навсегда. Где выпадают — на следующем этапе (в таблицы наград пока не добавлены)
  bp: { bp_ct_spec: { ct: 'ct_spec', name: 'Чертёж контейнера спецназа', tier: 4, ws: 5 }, bp_ct_safe: { ct: 'ct_safe', name: 'Чертёж военного сейфа', tier: 5, ws: 5 } }
};
const CTM = {}; for (const c of STORE_CFG.ct) CTM[c.id] = c;
const CT_NEXT = {}; for (const c of STORE_CFG.ct) if (c.up) CT_NEXT[c.up.from] = c.id;
// предметы: контейнеры и чертежи
for (const c of STORE_CFG.ct) { def(c.id, c.name, 'ct', c.tier, 1, c.price, {}); Object.assign(ITEMS[c.id], { ctCap: c.cap, noShop: true, desc: c.text + ' Вместимость: ' + c.cap + ' ячеек.' }); }
for (const k in STORE_CFG.bp) { const B = STORE_CFG.bp[k]; def(k, B.name, 'use', B.tier, 1, 0, {}); Object.assign(ITEMS[k], { bpCt: B.ct, noShop: true, desc: 'Изучите в Контейнерном цехе (уровень ' + B.ws + '): рецепт «' + CTM[B.ct].name + '» откроется навсегда.' }); }
if (typeof ITEM_ART_GEN !== 'undefined') { for (const c of STORE_CFG.ct) ITEM_ART_GEN[c.id] = c.id; }
if (ITEMS.sch_ctny) ITEMS.sch_ctny.bpCt = 'ct_ny';   // схема новогоднего ящика — синяя калька с самим ящиком   // чертёж — синяя калька с самим контейнером (rz-new-era.html itemIcon)

const isCt = it => !!(it && CTM[it.key]);
const ctCap = it => (CTM[it.key] ? CTM[it.key].cap : 0);
// категория предмета — для фильтров, сортировки и автозаполнения
const BAG_CATS = { weapon: 'Оружие', armor: 'Броня', gear: 'Снаряжение', use: 'Расходники', box: 'Ящики', ct: 'Контейнеры', other: 'Прочее' };
function bagCat(key) {
  const d = ITEMS[key] || {};
  if (d.slot === 'ct') return 'ct';
  if (d.box) return 'box';
  if (d.slot === 'weapon') return 'weapon';
  if (['head', 'body', 'legs', 'feet'].includes(d.slot)) return 'armor';
  if (d.slot === 'vest' || d.slot === 'tag') return 'gear';
  if (d.slot === 'use' && (BAT_ITEMS.includes(key) || d.buff)) return 'use';
  return 'other';
}
const stackable = key => (ITEMS[key] || {}).slot === 'use';

/* ---------- раскладка: каждой вещи — своя ячейка ---------- */
function bagLayout(list, cap) {   // номера ячеек: свои — сохраняются, повторы и пустые — в первую свободную полосу нужной длины. Возвращает то, что не поместилось
  // вещь размера z (invSz: контейнер 2 или 4) занимает ячейки c … c+z−1
  const occ = new Array(cap).fill(false), rest = [], over = [];
  const fits = (c, z) => { if (c < 0 || c + z > cap) return false; for (let i = c; i < c + z; i++) if (occ[i]) return false; return true; };
  const take = (c, z) => { for (let i = c; i < c + z; i++) occ[i] = true; };
  for (const it of list) { const z = invSz(it); if (Number.isInteger(it.c) && fits(it.c, z)) take(it.c, z); else rest.push(it); }
  rest.sort((a, b) => invSz(b) - invSz(a));
  for (const it of rest) { const z = invSz(it); let f = 0; while (f < cap && !fits(f, z)) f++; if (f >= cap) { over.push(it); continue; } it.c = f; take(f, z); }
  if (over.length) {   // места хватает, но нет подряд — плотно переложить по порядку (ничего не уходит в неполученные)
    let tot = 0; for (const it of list) tot += invSz(it);
    if (tot <= cap) { const key = it => over.includes(it) ? 1e9 : it.c; let f = 0; for (const it of list.slice().sort((a, b) => key(a) - key(b))) { it.c = f; f += invSz(it); } return []; }
  }
  return over;
}
function storeNorm(s, now) {
  if (!s || !Array.isArray(s.inv)) return;
  if (!Array.isArray(s.unc)) s.unc = [];
  for (const it of s.inv) if (isCt(it)) {
    const C = it.ct = it.ct || {}; if (!Array.isArray(C.it)) C.it = []; if (typeof C.nm !== 'string') C.nm = ''; if (!C.af) C.af = null; if (!C.lk) C.lk = 0;
    for (const x of bagLayout(C.it, ctCap(it))) { C.it.splice(C.it.indexOf(x), 1); s.unc.push(Object.assign(x, { at: now, src: 'ct' })); }
  }
  // не поместилось в рюкзак (добыча при полном рюкзаке, конец VIP) — в неполученные награды; первыми уходят последние полученные
  const over = bagLayout(s.inv, invCap(s));
  for (const x of over) { s.inv.splice(s.inv.indexOf(x), 1); delete x.c; s.unc.push(Object.assign(x, { at: now, src: 'full' })); }
}
const occOf = (list, cap, skip) => { const o = new Array(cap).fill(null); for (const x of list) if (x !== skip && Number.isInteger(x.c)) for (let i = Math.max(0, x.c), e = Math.min(cap, x.c + invSz(x)); i < e; i++) o[i] = x; return o; };   // кто занимает каждую ячейку
const runFree = (o, c, z) => { if (c < 0 || c + z > o.length) return false; for (let i = c; i < c + z; i++) if (o[i]) return false; return true; };
const freeCell = (list, cap, z, skip) => { z = z || 1; const o = occOf(list, cap, skip); for (let i = 0; i + z <= cap; i++) if (runFree(o, i, z)) return i; return -1; };
const nearCell = (list, cap, z, c, skip) => { const o = occOf(list, cap, skip); for (let d = 0; d < cap; d++) { if (runFree(o, c + d, z)) return c + d; if (d && runFree(o, c - d, z)) return c - d; } return -1; };   // ближайшая к c свободная полоса

/* ---------- где лежит ---------- */
function bagStore(s, w) {   // w: 'inv' | uid контейнера
  if (w === 'inv') return { list: s.inv, cap: invCap(s), w: 'inv' };
  const ct = s.inv.find(x => x.uid === w && isCt(x));
  if (!ct) throw new GameError('Контейнер не найден в рюкзаке.');
  if (ct.ct.lk) throw new GameError('Контейнер на улучшении — пока закрыт.');
  return { list: ct.ct.it, cap: ctCap(ct), w, ct };
}
function guardItem(it) { if (isCt(it) && it.ct && it.ct.lk) throw new GameError('Контейнер на улучшении — пока закрыт.'); }

/* ---------- контейнерный цех ---------- */
const cwOf = s => (s.cw = s.cw || { L: 0, b: null, q: [], done: [], bp: [], n: 0 });
function ctRecipeLock(s, id) {   // почему рецепт закрыт ('' — открыт)
  const c = CTM[id], W = cwOf(s);
  if (!W.L) return 'Постройте Контейнерный цех.';
  if (c.bp && !W.bp.includes(id)) return 'Нужен изученный чертёж: ' + STORE_CFG.bp[c.bp].name + '.';
  if (W.L < c.ws) return 'Нужен цех ' + ['', 'I', 'II', 'III', 'IV', 'V'][c.ws] + ' уровня.';
  return '';
}
const costOf = R => { const o = {}; for (const k of ['c', 's', 'p', 'w', 'k', 'i', 'm']) if (R[k]) o[k] = R[k]; return o; };
function newCt(s, id) { return { uid: 'i' + (s.nid++), key: id, plus: 0, n: 1, ct: { nm: '', it: [], af: null, lk: 0 } }; }
function cwSync(s, now) {
  const W = cwOf(s);
  if (W.b && now >= W.b.end) { W.L = W.b.to; pushLog(s, W.b.end, 'Контейнерный цех: ' + (W.L === 1 ? 'построен.' : 'уровень ' + W.L + '.')); W.b = null; }
  // очередь: задача начинается, когда освободилось место (время окончания прошлой — не «сейчас»: производство идёт и без игрока)
  for (let guard = 0; guard < 200; guard++) {
    const act = W.q.filter(j => j.start != null), wait = W.q.filter(j => j.start == null);
    if (act.length < STORE_CFG.slots && wait.length) { wait[0].start = Math.max(wait[0].at, act.length ? 0 : (W.free || wait[0].at)); continue; }
    const fin = act.filter(j => now >= j.start + j.ms).sort((a, b) => a.start + a.ms - (b.start + b.ms))[0];
    if (!fin) break;
    const end = fin.start + fin.ms; W.q.splice(W.q.indexOf(fin), 1); W.free = end;
    if (fin.kind === 'make') {
      const it = newCt(s, fin.ct);
      if (invUsed(s) + invSz(it) <= invCap(s)) { s.inv.push(it); pushLog(s, end, 'Контейнерный цех: готово — ' + CTM[fin.ct].name + ' (в рюкзаке).'); W.done.unshift({ id: fin.id, ct: fin.ct, at: end, got: 1 }); }
      else { W.done.unshift({ id: fin.id, ct: fin.ct, at: end, item: it }); pushLog(s, end, 'Контейнерный цех: готово — ' + CTM[fin.ct].name + '. Рюкзак полон — заберите в цехе.'); }
    } else {
      const box = s.inv.find(x => x.uid === fin.uid) || s.unc.find(x => x.uid === fin.uid);
      if (box && box.ct && box.ct.lk === fin.id) { box.key = fin.ct; box.ct.lk = 0; pushLog(s, end, 'Контейнерный цех: улучшено — ' + CTM[fin.ct].name + (box.ct.nm ? ' «' + box.ct.nm + '»' : '') + '.'); }
      W.done.unshift({ id: fin.id, ct: fin.ct, at: end, up: 1, got: 1 });
    }
    W.done = W.done.filter((d, i) => d.item || i < 12);   // журнал готового: неполученное хранится всегда, полученное — последние 12
  }
}

/* ---------- действия ---------- */
function storeHandle(s, action, p, now) {
  p = p || {};
  const it0 = (list, uid) => { const x = list.find(i => i.uid === uid); if (!x) throw new GameError('Предмета нет на месте.'); return x; };
  const log = [];
  switch (action) {
    case 'bagMove': {   // перенести предмет (или часть стопки) в ячейку: свободную — переложить, ту же стопку — объединить, другой предмет — поменять местами
      const A = bagStore(s, p.from || 'inv'), B = bagStore(s, p.to || 'inv'), it = it0(A.list, p.uid);
      guardItem(it);
      if (B.ct && isCt(it)) throw new GameError('Контейнер нельзя положить в контейнер.');
      const z = invSz(it), bigMsg = 'Нет места: контейнеру нужно ' + z + ' свободные ячейки подряд — освободите место или нажмите «Сортировать».';
      let c = p.c == null ? freeCell(B.list, B.cap, z, it) : p.c | 0;
      if (c < 0 || c >= B.cap) throw new GameError(c < 0 ? (z > 1 ? bigMsg : 'Нет свободных ячеек.') : 'Такой ячейки нет.');
      if (z > 1 && A.list === B.list) {   // большой контейнер встаёт ровно туда, куда положили; вещи на этом месте сдвигаются (первыми — на освободившееся место контейнера)
        const cap = B.cap, c0 = Math.max(0, Math.min(c, cap - z)), old = it.c;
        const hit = B.list.filter(x => x !== it && Number.isInteger(x.c) && x.c < c0 + z && x.c + invSz(x) > c0).sort((x, y) => invSz(y) - invSz(x) || x.c - y.c);
        const o = new Array(cap).fill(false);
        for (const x of B.list) if (x !== it && !hit.includes(x) && Number.isInteger(x.c)) for (let i = x.c; i < Math.min(cap, x.c + invSz(x)); i++) o[i] = true;
        for (let i = c0; i < c0 + z; i++) o[i] = true;
        const free = (q, k) => { if (q < 0 || q + k > cap) return false; for (let i = q; i < q + k; i++) if (o[i]) return false; return true; };
        const to = new Map(), base = Number.isInteger(old) ? old : c0;
        for (const x of hit) {
          const k = invSz(x); let q = -1;
          for (let d = 0; d < cap && q < 0; d++) { if (free(base + d, k)) q = base + d; else if (d && free(base - d, k)) q = base - d; }
          if (q < 0) throw new GameError('Нет места: вещи на этом месте некуда сдвинуть — освободите ячейки или нажмите «Сортировать».');
          for (let i = q; i < q + k; i++) o[i] = true; to.set(x, q);
        }
        it.c = c0; for (const [x, q] of to) { x.c = q; log.push({ i: x.uid, k: x.key, n: x.n || 1, f: B.w, t: B.w, r: 'shift' }); }
        log.push({ i: it.uid, k: it.key, n: 1, f: A.w, t: B.w, r: 'move' });
        return { log, shifted: to.size };
      }
      const n = p.n == null ? it.n || 1 : Math.max(1, Math.min(it.n || 1, p.n | 0));
      if (n < (it.n || 1) && !stackable(it.key)) throw new GameError('Этот предмет не делится.');
      let dst = occOf(B.list, B.cap, it)[c] || null;
      if (dst && (z > 1 || invSz(dst) > 1) && !(z === invSz(dst) && A.list === B.list)) {   // большой контейнер: кладём в ближайшую свободную полосу
        if (n < (it.n || 1)) throw new GameError('Ячейка занята.');
        c = nearCell(B.list, B.cap, z, c, it); if (c < 0) throw new GameError(z > 1 ? bigMsg : 'Нет свободных ячеек.'); dst = null;
      }
      if (!dst && z > 1 && !runFree(occOf(B.list, B.cap, it), c, z)) { c = nearCell(B.list, B.cap, z, c, it); if (c < 0) throw new GameError(bigMsg); }
      if (!dst && A.list !== B.list && stackable(it.key)) {   // в другое хранилище (ящик ↔ рюкзак): одинаковое ложится в уже имеющуюся стопку
        const st = B.list.find(y => y !== it && y.key === it.key && (y.n || 1) < STACK_MAX);
        if (st) { const t = Math.min(n, STACK_MAX - (st.n || 1)); st.n = (st.n || 1) + t; it.n = (it.n || 1) - t; if (it.n <= 0) A.list.splice(A.list.indexOf(it), 1);
          log.push({ i: it.uid, k: it.key, n: t, f: A.w, t: B.w, r: 'merge' }); return { log }; }
      }
      if (dst && dst.key === it.key && stackable(it.key)) {   // в ту же стопку
        const t = Math.min(n, STACK_MAX - dst.n); if (t <= 0) throw new GameError('Стопка полна.');
        dst.n += t; it.n -= t; if (it.n <= 0) A.list.splice(A.list.indexOf(it), 1);
        log.push({ i: it.uid, k: it.key, n: t, f: A.w, t: B.w, r: 'merge' });
        return { log };
      }
      if (dst) {   // поменять местами (целиком)
        if (n < (it.n || 1)) throw new GameError('Ячейка занята.');
        guardItem(dst);
        if (A.ct && isCt(dst)) throw new GameError('Контейнер нельзя положить в контейнер.');
        const ca = it.c;
        if (A !== B && A.list === B.list) { /* то же хранилище */ }
        if (A.list !== B.list) { A.list.splice(A.list.indexOf(it), 1); B.list.splice(B.list.indexOf(dst), 1); A.list.push(dst); B.list.push(it); }
        it.c = dst.c; dst.c = ca;
        log.push({ i: it.uid, k: it.key, n: it.n || 1, f: A.w, t: B.w, r: 'swap' }, { i: dst.uid, k: dst.key, n: dst.n || 1, f: B.w, t: A.w, r: 'swap' });
        return { log };
      }
      if (n < (it.n || 1)) {   // часть стопки — в новую ячейку
        it.n -= n; B.list.push({ uid: 'i' + (s.nid++), key: it.key, plus: it.plus || 0, n, c });
        log.push({ i: it.uid, k: it.key, n, f: A.w, t: B.w, r: 'split' });
        return { log };
      }
      if (A.list !== B.list) { A.list.splice(A.list.indexOf(it), 1); B.list.push(it); }
      it.c = c;
      log.push({ i: it.uid, k: it.key, n: it.n || 1, f: A.w, t: B.w, r: 'move' });
      return { log };
    }
    case 'bagSort': {   // сортировка: только порядок ячеек — количество и стопки не меняются
      const A = bagStore(s, p.w || 'inv'), by = ['name', 'q', 'cat', 'lvl', 'n', 'time'].includes(p.by) ? p.by : 'cat';
      const D = k => ITEMS[k] || {}, num = u => parseInt(String(u).slice(1), 10) || 0, CO = Object.keys(BAG_CATS);
      const cmp = {
        name: (a, b) => D(a.key).name.localeCompare(D(b.key).name, 'ru'),
        q: (a, b) => D(b.key).tier - D(a.key).tier,
        cat: (a, b) => CO.indexOf(bagCat(a.key)) - CO.indexOf(bagCat(b.key)) || D(b.key).tier - D(a.key).tier,
        lvl: (a, b) => (D(b.key).lvl || 0) - (D(a.key).lvl || 0),
        n: (a, b) => (b.n || 1) - (a.n || 1),
        time: (a, b) => num(b.uid) - num(a.uid)
      }[by];
      const fav = A.list.filter(x => x.fav).sort((a, b) => a.c - b.c), rest = A.list.filter(x => !x.fav).sort((a, b) => cmp(a, b) || D(a.key).name.localeCompare(D(b.key).name, 'ru') || num(a.uid) - num(b.uid));
      let f = 0; [...fav, ...rest].forEach(x => { x.c = f; f += invSz(x); });   // избранное — первым, как лежало
      return { by };
    }
    case 'bagMerge': {   // объединить одинаковые стопки
      const A = bagStore(s, p.w || 'inv'); let n = 0;
      const first = {};
      for (const x of A.list.slice().sort((a, b) => a.c - b.c)) {
        if (!stackable(x.key)) continue;
        const f = first[x.key];
        if (!f) { first[x.key] = x; continue; }
        const t = Math.min(x.n, STACK_MAX - f.n); if (t <= 0) { first[x.key] = x; continue; }
        f.n += t; x.n -= t; n++;
        if (x.n <= 0) A.list.splice(A.list.indexOf(x), 1); else first[x.key] = x;
      }
      return { merged: n };
    }
    case 'bagFav': {   // избранное: нельзя продать или выставить на аукцион по ошибке
      const A = bagStore(s, p.w || 'inv'), it = it0(A.list, p.uid);
      if (p.on) it.fav = 1; else delete it.fav;
      return { fav: !!it.fav };
    }
    case 'bagRename': {
      const it = s.inv.find(x => x.uid === p.uid && isCt(x)); if (!it) throw new GameError('Контейнер не найден в рюкзаке.');
      const nm = String(p.name == null ? '' : p.name).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f<>"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, STORE_CFG.nameMax);
      it.ct.nm = nm;
      return { name: nm };
    }
    case 'bagRules': {   // правила автозаполнения контейнера: категории, качества, приоритет
      const it = s.inv.find(x => x.uid === p.uid && isCt(x)); if (!it) throw new GameError('Контейнер не найден в рюкзаке.');
      const cats = (Array.isArray(p.cats) ? p.cats : []).filter(c => BAG_CATS[c] && c !== 'ct'), q = (Array.isArray(p.q) ? p.q : []).filter(x => Number.isInteger(x) && x >= 0 && x <= 5);
      it.ct.af = cats.length || q.length ? { cats: [...new Set(cats)], q: [...new Set(q)], pr: Math.max(0, Math.min(9, p.pr | 0)) } : null;
      return { af: it.ct.af };
    }
    case 'bagAuto': {   // разложить рюкзак по контейнерам по их правилам (p.uid — только в этот контейнер)
      const boxes = s.inv.filter(x => isCt(x) && x.ct.af && !x.ct.lk && (!p.uid || x.uid === p.uid))
        .sort((a, b) => b.ct.af.pr - a.ct.af.pr || a.c - b.c);   // приоритет: выше — первым; равный — по порядку в рюкзаке
      if (!boxes.length) throw new GameError(p.uid ? 'У контейнера нет правил автозаполнения.' : 'Ни у одного контейнера нет правил автозаполнения.');
      const ok = (b, x) => { const A = b.ct.af; return (!A.cats.length || A.cats.includes(bagCat(x.key))) && (!A.q.length || A.q.includes((ITEMS[x.key] || {}).tier)); };
      let n = 0;
      for (const x of s.inv.slice().sort((a, b) => a.c - b.c)) {
        if (isCt(x) || x.fav) continue;
        for (const b of boxes) {
          if (!ok(b, x)) continue;
          const L = b.ct.it, st = stackable(x.key) && L.find(y => y.key === x.key && y.n < STACK_MAX);
          if (st) { const t = Math.min(x.n, STACK_MAX - st.n); st.n += t; x.n -= t; if (x.n <= 0) s.inv.splice(s.inv.indexOf(x), 1); }
          else { const c = freeCell(L, ctCap(b), invSz(x)); if (c < 0) continue; s.inv.splice(s.inv.indexOf(x), 1); x.c = c; L.push(x); }
          log.push({ i: x.uid, k: x.key, n: x.n || 1, f: 'inv', t: b.uid, r: 'auto' }); n++;
          break;
        }
      }
      return { moved: n, log };
    }
    case 'bagEquip': {   // надеть прямо из контейнера: снятое ложится на освободившееся место в контейнере
      const A = bagStore(s, p.from), it = it0(A.list, p.uid);
      if (isCt(it)) throw new GameError('Контейнер не надевается.');
      const c = it.c, f = findFighter(s, p.fid), d = ITEMS[it.key], old = d && f.eq[d.slot];
      A.list.splice(A.list.indexOf(it), 1); delete it.c; s.inv.push(it);
      Game.__equip(s, { fid: p.fid, uid: it.uid }, now);   // те же правила экипировки (уровень, класс, герой)
      if (old) { const j = s.inv.findIndex(x => x.uid === old.uid); if (j >= 0) { const o = s.inv.splice(j, 1)[0]; o.c = c; A.list.push(o); log.push({ i: o.uid, k: o.key, n: 1, f: 'eq', t: A.w, r: 'unequip' }); } }
      log.push({ i: it.uid, k: it.key, n: 1, f: A.w, t: 'eq:' + f.id, r: 'equip' });
      return { log };
    }
    case 'bagUnequip': {   // снять в контейнер (или в нужную ячейку рюкзака)
      const f = findFighter(s, p.fid), old = SLOTS.includes(p.slot) && f.eq[p.slot]; if (!old) throw new GameError('Слот пуст.');
      const B = bagStore(s, p.to || 'inv'), z = invSz(old); let c = p.c == null ? freeCell(B.list, B.cap, z) : p.c | 0;
      if (c >= 0 && c < B.cap && !runFree(occOf(B.list, B.cap), c, z)) c = nearCell(B.list, B.cap, z, c);   // занято — ближайшее свободное место нужной ширины
      if (c < 0 || c >= B.cap) throw new GameError(c < 0 ? 'Нет свободных ячеек.' : 'Ячейка занята.');
      delete f.eq[p.slot]; B.list.push({ uid: old.uid, key: old.key, plus: old.plus || 0, n: 1, c });
      log.push({ i: old.uid, k: old.key, n: 1, f: 'eq:' + f.id, t: B.w, r: 'unequip' });
      return { log };
    }
    case 'bagTake': {   // неполученные награды → рюкзак (p.uid — одну; без uid — сколько поместится)
      const list = p.uid ? s.unc.filter(x => x.uid === p.uid) : s.unc.slice();
      if (!list.length) throw new GameError('Забирать нечего.');
      let n = 0;
      for (const x of list) {
        const st = stackable(x.key) && s.inv.find(y => y.key === x.key && y.n < STACK_MAX && !y.fav);
        if (st) { st.n += x.n || 1; }
        else { if (invUsed(s) + invSz(x) > invCap(s)) continue; const y = Object.assign({}, x); delete y.at; delete y.src; delete y.c; s.inv.push(y); }
        s.unc.splice(s.unc.indexOf(x), 1); n++; log.push({ i: x.uid, k: x.key, n: x.n || 1, f: 'unc', t: 'inv', r: 'take' });
      }
      if (!n) throw new GameError('Рюкзак полон: освободите ячейку.');
      return { took: n, left: s.unc.length, log };
    }
    /* ----- контейнерный цех ----- */
    case 'cwBuild': {
      const W = cwOf(s), L = W.L, C = STORE_CFG.ws;
      if (W.b) throw new GameError('Цех уже строится.');
      if (L >= C.max) throw new GameError('Цех на максимальном уровне.');
      if ((s.b.hq || 0) < C.need[L]) throw new GameError('Нужен штаб ' + C.need[L] + ' уровня.');
      pay(s, C.cost[L]);
      W.b = { to: L + 1, start: now, end: now + C.ms[L] };
      pushLog(s, now, 'Контейнерный цех: ' + (L ? 'улучшение до уровня ' + (L + 1) : 'стройка') + ' начата.');
      return { to: L + 1, end: W.b.end, log: [{ i: 'cw', k: 'cw', n: L + 1, f: '', t: '', r: 'cw_build' }] };
    }
    case 'cwMake': {
      const c = CTM[p.id]; if (!c || !c.make) throw new GameError('Нет такого рецепта.');
      const W = cwOf(s), why = ctRecipeLock(s, p.id); if (why) throw new GameError(why);
      if (W.q.length >= STORE_CFG.queue) throw new GameError('Очередь цеха заполнена (' + STORE_CFG.queue + ').');
      const cost = costOf(c.make); pay(s, cost);
      const j = { id: 'j' + (++W.n), kind: 'make', ct: c.id, at: now, ms: c.make.ms, start: null, paid: cost };
      W.q.push(j); if (!W.q.some(x => x.start != null && x !== j)) W.free = now; cwSync(s, now);
      return { job: j.id, log: [{ i: j.id, k: c.id, n: 1, f: 'res', t: 'cw', r: 'cw_make' }] };
    }
    case 'cwUp': {   // улучшить свой контейнер: содержимое, название и правила сохраняются; на время — закрыт
      const box = s.inv.find(x => x.uid === p.uid && isCt(x)); if (!box) throw new GameError('Контейнер не найден в рюкзаке.');
      if (box.ct.lk) throw new GameError('Контейнер уже улучшается.');
      const nx = CT_NEXT[box.key]; if (!nx) throw new GameError('Это высшее качество — улучшать некуда.');
      const c = CTM[nx], W = cwOf(s), why = ctRecipeLock(s, nx); if (why) throw new GameError(why);
      if (W.q.length >= STORE_CFG.queue) throw new GameError('Очередь цеха заполнена (' + STORE_CFG.queue + ').');
      const cost = costOf(c.up); pay(s, cost);
      const j = { id: 'j' + (++W.n), kind: 'up', ct: nx, uid: box.uid, at: now, ms: c.up.ms, start: null, paid: cost };
      box.ct.lk = j.id; W.q.push(j); if (!W.q.some(x => x.start != null && x !== j)) W.free = now; cwSync(s, now);
      return { job: j.id, log: [{ i: box.uid, k: box.key, n: 1, f: 'inv', t: 'cw', r: 'cw_up' }] };
    }
    case 'cwClaim': {   // готовая продукция, не поместившаяся в рюкзак
      const W = cwOf(s), d = W.done.find(x => x.id === p.id && x.item); if (!d) throw new GameError('Забирать нечего.');
      if (invUsed(s) + invSz(d.item) > invCap(s)) throw new GameError('Рюкзак полон: контейнеру нужно ' + invSz(d.item) + ' свободные ячейки.');
      s.inv.push(d.item); const it = d.item; delete d.item; d.got = 1;
      return { got: CTM[d.ct].name, log: [{ i: it.uid, k: it.key, n: 1, f: 'cw', t: 'inv', r: 'cw_claim' }] };
    }
    case 'cwLearn': {   // изучить чертёж: списывается, рецепт открыт навсегда
      const B = STORE_CFG.bp[p.key]; if (!B) throw new GameError('Это не чертёж контейнера.');
      const W = cwOf(s);
      if (W.bp.includes(B.ct)) throw new GameError('Этот чертёж уже изучен.');
      if (W.L < B.ws) throw new GameError('Нужен Контейнерный цех ' + ['', 'I', 'II', 'III', 'IV', 'V'][B.ws] + ' уровня.');
      const i = s.inv.findIndex(x => x.key === p.key); if (i < 0) throw new GameError('Чертежа нет в рюкзаке.');
      const it = s.inv[i]; if (it.n > 1) it.n--; else s.inv.splice(i, 1);
      W.bp.push(B.ct); pushLog(s, now, 'Изучен чертёж: ' + B.name + '.');
      return { learned: B.ct, log: [{ i: it.uid, k: p.key, n: 1, f: 'inv', t: 'bp', r: 'cw_learn' }] };
    }
  }
  throw new GameError('Неизвестное действие.');
}

/* ---------- подключение к правилам игры ---------- */
(function () {
  const H = Game.handle, Y = Game.sync;
  Game.__equip = (s, p, now) => H.call(Game, s, 'equip', p, now);
  // защита: непустой или улучшаемый контейнер, избранное — не продаются, не выставляются, не надеваются
  const box = (s, uid) => s.inv.find(x => x.uid === uid);
  function guard(s, action, p) {
    p = p || {};
    if (action === 'equip' || action === 'upItem') { const it = box(s, p.uid); if (isCt(it)) throw new GameError(action === 'equip' ? 'Контейнер не надевается.' : 'Контейнер не усиливается — его улучшают в Контейнерном цехе.'); }
    if (action === 'aucTake') { const it = box(s, p.uid); if (isCt(it)) throw new GameError('Контейнеры не выставляются на аукцион.'); if (it && it.fav) throw new GameError('Предмет в избранном — снимите отметку, чтобы выставить.'); }
    if (action === 'sell' || action === 'sellMany') {
      for (const uid of action === 'sell' ? [p.uid] : Array.isArray(p.uids) ? p.uids : []) {
        const it = box(s, uid); if (!it) continue;
        if (it.fav) throw new GameError((ITEMS[it.key] || {}).name + ': в избранном — снимите отметку, чтобы продать.');
        if (isCt(it) && it.ct && it.ct.lk) throw new GameError('Контейнер на улучшении.');
        if (isCt(it) && it.ct && it.ct.it.length) throw new GameError('Контейнер не пуст: сначала выложите вещи.');
      }
    }
  }
  // 2026-11-28: из рюкзака (или контейнера) что-то ушло — оставшиеся вещи сдвигаются по порядку и закрывают пустые ячейки; перестановка внутри — без изменений
  const packDense = list => { const a = list.filter(x => Number.isInteger(x.c)).sort((x, y) => x.c - y.c); let f = 0; for (const it of a) { it.c = f; f += invSz(it); } };
  const counts = s => { const m = { inv: s.inv.length }; for (const x of s.inv) if (isCt(x) && x.ct && Array.isArray(x.ct.it)) m[x.uid] = x.ct.it.length; return m; };
  Game.handle = function (s, action, p, now) {
    if (s && s.fighters) { storeNorm(s, now); cwSync(s, now); }
    const n0 = s && s.fighters && Array.isArray(s.inv) ? counts(s) : null;
    let r;
    if (/^(bag|cw)[A-Z]/.test(action)) {
      if (s.zone && s.zone.state !== 'done') throw new GameError('Вы в Зоне. Выйдите через выход на карте или кнопкой «Покинуть Зону».');
      r = storeHandle(s, action, p, now);
    } else { guard(s, action, p); r = H.call(this, s, action, p, now); }
    if (s && s.fighters) storeNorm(s, now);
    if (n0 && Array.isArray(s.inv)) { if (s.inv.length < n0.inv) packDense(s.inv); for (const x of s.inv) if (isCt(x) && x.ct && Array.isArray(x.ct.it) && n0[x.uid] != null && x.ct.it.length < n0[x.uid]) packDense(x.ct.it); }
    return r;
  };
  Game.sync = function (s, now) { const r = Y.call(this, s, now); if (s && s.fighters) { cwSync(s, now); storeNorm(s, now); } return r; };
})();
const RZStore = { STORE_CFG, CTM, CT_NEXT, BAG_CATS, bagCat, isCt, ctCap, stackable, layout: bagLayout, storeNorm, cwOf, ctRecipeLock, freeCell, invSz, ctUsed: b => b.ct.it.reduce((a, x) => a + invSz(x), 0) };
