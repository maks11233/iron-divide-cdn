/* ===== Рюкзак 2.0 и окна контейнеров (этап 3, 2026-11-26) — интерфейс. Правила и проверки — js/storage.js и сервер.
   • сетка: одна вещь или стопка — одна ячейка; номера ячеек хранит сервер (поле c);
   • перетаскивание мышью и пальцем (на телефоне: удержать и вести), обмен местами, объединение стопок, на куклу — надеть, с куклы — снять;
   • двойное нажатие на контейнер — окно; окон несколько, двигаются за заголовок, активное сверху; уходим из рюкзака — окна закрываются;
   • правая кнопка или долгое нажатие — меню действий: открыть, подробнее, разделить, быстро переместить, избранное;
   • поиск, фильтры (категория, качество, уровень), сортировка, объединение стопок, автозаполнение по правилам контейнеров.
   Действия уходят на сервер через doAct (те же правила, что и вся игра); при ошибке вещь остаётся на месте. */
/* значок «броня наёмника» в левом верхнем углу ячейки (2026-11-30: игроки путали с бронёй командира) — рюкзак и магазин */
function mercMark() { return '<b class="mmark" title="Броня наёмника — командир её не наденет" aria-label="Броня наёмника"><svg viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><circle cx="12" cy="7" r="4.2"/><path d="M3.5 22c0-5 3.8-8.6 8.5-8.6s8.5 3.6 8.5 8.6z"/></svg></b>'; }
const BagUI = (() => {
  const Q = { q: '', tab: 'all', tier: '', lvl: '' };   // фильтр: вкладка прячет чужие вещи, поиск/качество/уровень — подсветка (места вещей не меняются)
  /* вкладки как в магазине (2026-11-30, просьба игрока) + «Контейнеры»; деление то же, что у магазина (TABI) */
  const BTABS = [['all', 'Всё'], ['weapon', 'Оружие'], ['armor', 'Экипировка'], ['merc', 'Бойцам'], ['use', 'Расходники'], ['buff', 'Бафы'], ['asm', 'Сборка'], ['ct', 'Контейнеры']];   // «Сборка» — схемы, чертежи, жетоны, «Состав Р» (2026-12-19)   // «Броня» + «Прочее» = «Экипировка» (2026-12-16)
const BTAB_SH = { armor: 'Экипир.', use: 'Расход.', ct: 'Ящики' };   // короткие подписи вкладок (полное имя — в подсказке)
const BTAB_IC = {   // значки вкладок рюкзака (2026-12-16)
  all: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  weapon: '<path d="M3 14h13l3-3h2v4h-4l-1 2H9l-1 3H5l1-3H3z"/>',
  armor: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>',
  merc: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  use: '<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V4h6v3M12 10v7M8.5 13.5h7"/>',
  buff: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  asm: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5l-6 6a1.4 1.4 0 0 0 2 2l6-6a4 4 0 0 0 5-5.4l-2.4 2.4-2-.6-.6-2z"/>',
  ct: '<path d="M3 8l9-4 9 4v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9"/>' };
  const ASM_RE = /^(sch_|tok_|pr_|bp_)/;   // сборные: схемы/чертежи, жетоны героев, «Состав Р», чертежи контейнеров
  const tabOf = it => { const x = RZStore.isCt(it) ? 'ct' : ASM_RE.test(it.key) ? 'asm' : typeof TABI === 'function' ? TABI(D(it.key)) : TAB_OF(D(it.key).slot); return x === 'gear' ? 'armor' : x; };
  const wins = [];                                  // открытые окна: { uid, x, y, z }
  let zTop = 50, menu = null, dragS = null, lastTap = { uid: '', at: 0 }, sortBy = 'cat';
  const mob = () => window.innerWidth < 760 || window.innerHeight < 560;   // телефон: узкий экран или альбомная ориентация (низкий)
  const D = k => ITEMS[k] || {};
  const ctOf = uid => S.inv.find(x => x.uid === uid && RZStore.isCt(x));
  const ctName = it => (it.ct && it.ct.nm) || D(it.key).name;
  const qName = t => (typeof TIER_RU !== 'undefined' ? TIER_RU[t] : '') || '';

  /* значки категорий автозаполнения контейнера (2026-11-27): маленькие белые, в левом верхнем углу */
  const CAT_SVG = {
    weapon: '<path d="M2 5h20v5H13.4l-.4 1.6c-.4 1.7-1.8 2.9-3.6 2.9L8.3 20H3.4l1.9-10H2zm9.4 5H9.7l-.6 2.6c.9-.1 1.6-.7 1.8-1.6z"/>',   // пистолет: ствол, скоба, рукоять
    armor: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/>',
    gear: '<path d="M9 2h6v3h1a4 4 0 0 1 4 4v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V9a4 4 0 0 1 4-4h1zm2 1.5V5h2V3.5zM8 13v4h8v-4z"/>',
    use: '<path d="M8 3h8v3h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4zm2 1.5V6h4V4.5zM11 10v3H8v2h3v3h2v-3h3v-2h-3v-3z"/>',
    box: '<path d="M3 6.5L12 2l9 4.5v11L12 22l-9-4.5zM12 4.3L6.4 7 12 9.7 17.6 7z"/>',
    other: '<circle cx="4.5" cy="12" r="2.6"/><circle cx="12" cy="12" r="2.6"/><circle cx="19.5" cy="12" r="2.6"/>'
  };
  const catBadges = it => { const c = (it.ct && it.ct.af && it.ct.af.cats || []).filter(k => CAT_SVG[k]); if (!c.length) return '';
    const nm = c.map(k => RZStore.BAG_CATS[k]).join(', ');
    return `<span class="bcat" title="Автозаполнение: ${esc(nm)}" aria-label="Категории: ${esc(nm)}">${c.slice(0, 3).map(k => `<svg viewBox="0 0 24 24" fill="#fff" fill-rule="evenodd" aria-hidden="true">${CAT_SVG[k]}</svg>`).join('')}${c.length > 3 ? `<b>+${c.length - 3}</b>` : ''}</span>`; };
  // левый верхний угол: звезда избранного и значки категорий — одна полоска, одного размера, без наложения
  const corner = (it, ct) => { const cb = ct ? catBadges(it) : '', mm = D(it.key).merc ? mercMark() : ''; return cb || it.fav || mm ? `<span class="bcorner">${mm}${it.fav ? '<b class="bfv" aria-hidden="true">★</b>' : ''}${cb}</span>` : ''; };

  /* ---------- ячейка ---------- */
  function cell(it, w, c, f) {
    if (!it) return `<div class="bcell empty" data-w="${w}" data-c="${c}"></div>`;
    const d = D(it.key), ct = RZStore.isCt(it), lk = ct && it.ct.lk, low = d.slot !== 'use' && !ct && f && d.lvl > f.lvl;
    const lvTag = low ? `<i class="blv${it.fav || d.merc || ct ? ' blvb' : ''}" title="Нужен уровень ${d.lvl}">ур. ${d.lvl}</i>` : '';   // угол занят значками — уровень вниз
    const n = lvTag + (ct ? `<i class="bct">${RZStore.ctUsed(it)}/${RZStore.ctCap(it)}</i>` : d.slot === 'use' ? `<i class="ct">${fmt(it.n)}</i>` : it.plus ? `<i class="pl">+${it.plus}</i>` : '');
    const tip = ct ? `<b>${esc(ctName(it))}</b>${it.ct.nm ? '<br><small>' + esc(d.name) + '</small>' : ''}<br>${qName(d.tier)} · ${RZStore.ctUsed(it)} из ${RZStore.ctCap(it)} ячеек${lk ? '<br><b style="color:#ffb04d">На улучшении в цехе</b>' : ''}<br><small>Двойное нажатие — открыть</small>` : ((typeof cmpTip === 'function' && cmpTip(it, f)) || itemTip(it.key, it.plus)) + (dblHint(d) ? '<div class="bdbl">Двойной щелчок — ' + dblHint(d) + '</div>' : '');   // сравнение с надетым (вернули 2026-11-29)
    return `<div class="bcell cell r${d.tier}${low ? ' lock' : ''}${it.fav ? ' fav' : ''}${lk ? ' busy' : ''}${ct ? ' isct' : ''}${invSz(it) === 2 ? ' bsz2' : invSz(it) === 4 ? ' bsz4' : ''}" data-w="${w}" data-c="${c}" data-uid="${it.uid}" data-cat="${RZStore.bagCat(it.key)}" data-tab="${tabOf(it)}" data-tier="${d.tier}" data-lvl="${d.lvl || 0}" data-name="${esc((ctName(it) + ' ' + d.name).toLowerCase())}" tabindex="0" role="button" aria-label="${esc(ctName(it))}"${tipAttr(tip)}><span class="ic">${d.slot === 'weapon' && typeof weaponIconH === 'function' ? weaponIconH(it.key) : invSz(it) === 2 && typeof CTW_ART !== "undefined" && CTW_ART[it.key + "w"] ? `<img class="iart" src="assets/items/${it.key}w.webp?v=${CTW_ART_V}" alt="" draggable="false" loading="lazy">` : itemIcon(it.key)}</span>${n}${corner(it, ct)}${lk ? '<i class="bbusy" aria-hidden="true">⚙</i>' : ''}</div>`;
  }
  function grid(list, cap, w, f) {
    const by = {}; for (const it of list) by[it.c] = it;
    let h = ''; for (let c = 0; c < cap; c++) { const it = by[c]; h += cell(it, w, c, f); if (it) c += invSz(it) - 1; }   // контейнер 2 или 4 ячейки — одна большая клетка
    return h;
  }

  /* ---------- панель рюкзака ---------- */
  function panel(f) {
    const cap = invCap(S), used = invUsed(S), unc = (S.unc || []).length;
    const opt = (v, n, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${n}</option>`;
    const tiers = [0, 1, 2, 3, 4, 5].map(t => opt(t, qName(t).replace(/^./, c => c.toUpperCase()), Q.tier)).join('');
    const lv = [[1, 'до 10'], [11, '11–20'], [21, '21–30'], [31, '31–40'], [41, '41–50'], [51, '51–60']].map(([v, n]) => opt(v, 'Ур. ' + n, Q.lvl)).join('');
    const sorts = [['cat', '⇅ тип'], ['q', '⇅ качество'], ['name', '⇅ имя'], ['lvl', '⇅ уровень'], ['n', '⇅ кол-во'], ['time', '⇅ новые']].map(([v, n]) => opt(v, n, sortBy)).join('');
    const auto = S.inv.some(x => RZStore.isCt(x) && x.ct.af);
    return `<div class="panel bagp">
      <div class="bagh"><div class="invcap${used >= cap ? ' full' : used >= cap * 0.9 ? ' warn' : ''}"><span>Рюкзак</span><i><b style="width:${Math.min(100, used / cap * 100).toFixed(1)}%"></b></i><em class="mono">${used}/${cap}</em></div>
        <small class="muted bagfree"><span class="bfl">Свободно: </span><b>${Math.max(0, cap - used)}</b></small><span class="bhelp"${tipAttr(mob() ? '<b>Управление</b><br>Нажмите на предмет — меню действий (открыть, надеть, переложить, разделить). Удерживайте и ведите — перетащить.' : '<b>Управление</b><br>Перетаскивайте мышью: в ячейку, на другой предмет (обмен), на стопку (объединить), на контейнер (положить внутрь), на куклу (надеть), в окно контейнера.<br>Правая кнопка — меню, двойной щелчок — открыть контейнер.')}>?</span>${unc ? `<button class="bbt hot bunc" data-act="bagUnc" title="Не поместилось в рюкзак — заберите">⚠ Неполученные: ${unc}</button>` : ''}</div>
      <div class="bagtools">
        <input type="search" id="bagQ" class="bagq" placeholder="Поиск" value="${esc(Q.q)}" aria-label="Поиск по названию предмета" autocomplete="off">
        <select id="bagTier" aria-label="Качество"><option value="">Качество</option>${tiers}</select>
        <select id="bagLvl" aria-label="Уровень"><option value="">Уровень</option>${lv}</select>
        <span class="bagbtns"><select id="bagSortBy" aria-label="Порядок сортировки" style="flex:1 1 120px">${sorts}</select><button class="bbt" data-act="bagSort" data-w="inv" title="Сортировать рюкзак">⇅<span class="bl"> Сортировать</span></button>
        <button class="bbt" data-act="bagMerge" data-w="inv" title="Собрать одинаковые расходники в одну стопку">⧉<span class="bl"> Объединить</span></button>
        ${auto ? '<button class="bbt" data-act="bagAuto" title="Разложить вещи по контейнерам с правилами">▤<span class="bl"> Разложить</span></button>' : ''}</span>
      </div>
      <div class="seg btabs" role="group" aria-label="Вкладки рюкзака">${BTABS.map(([id, n]) => `<button data-act="bagTab" data-id="${id}" aria-pressed="${Q.tab === id}" title="${n}"><svg viewBox="0 0 24 24" aria-hidden="true">${BTAB_IC[id]}</svg><span>${BTAB_SH[id] || n}</span></button>`).join('')}</div>
      <div class="bgrid igrid" data-store="inv">${grid(S.inv, cap, 'inv', f)}</div>
    </div>`;
  }

  /* ---------- окна контейнеров ---------- */
  function winHtml(W, i) {
    const it = ctOf(W.uid); if (!it) return '';
    const d = D(it.key), cap = RZStore.ctCap(it), n = RZStore.ctUsed(it), lk = it.ct.lk, af = it.ct.af;
    const sorts = [['cat', 'категория'], ['q', 'качество'], ['name', 'название'], ['lvl', 'уровень'], ['n', 'количество'], ['time', 'время']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    const tabs = mob() && wins.length > 1 ? `<div class="bwtabs">${wins.map(w2 => { const c2 = ctOf(w2.uid); return c2 ? `<button class="${w2 === W ? 'on' : ''}" data-act="bagWinTop" data-uid="${w2.uid}">${esc(ctName(c2))}</button>` : ''; }).join('')}</div>` : '';
    return `<section class="bwin r${d.tier}" data-win="${W.uid}" style="${mob() && !W.mm ? '' : `left:${W.x}px !important;top:${W.y}px !important;${mob() ? 'bottom:auto !important;max-height:calc(100vh - 12px);' : ''}`}${sizes[W.uid] ? `width:min(${sizes[W.uid][0]}px, calc(100vw - 12px)) !important;height:min(${sizes[W.uid][1]}px, calc(100vh - 12px)) !important;max-height:none;bottom:auto;` : ''}z-index:${W.z}" role="dialog" aria-label="${esc(ctName(it))}">
      ${tabs}<header class="bwh" data-drag="${W.uid}"><span class="bwic cell r${d.tier}"><span class="ic">${itemIcon(it.key)}</span></span>
        <div class="bwt"><b>${esc(ctName(it))}</b><small>${it.ct.nm ? esc(d.name) + ' · ' : ''}<span style="color:${TIERCOL[d.tier]}">${qName(d.tier)}</span> · занято ${n} из ${cap}, свободно ${cap - n}</small></div>
        <button class="bwx" data-act="bagWinClose" data-uid="${W.uid}" aria-label="Закрыть окно">✕</button></header>
      ${lk ? '<p class="bwlock">Контейнер на улучшении в Контейнерном цехе — откроется, когда работа закончится. Содержимое в сохранности.</p>' : `<div class="bgrid bwgrid" data-store="${W.uid}">${grid(it.ct.it, cap, W.uid, FI(selF))}</div>`}
      <footer class="bwf">${lk ? '' : `<span class="bagsort"><select data-wsort="${W.uid}" aria-label="Сортировка">${sorts}</select><button class="bbt" data-act="bagSort" data-w="${W.uid}" title="Сортировать">⇅<span class="bl"> Сортировать</span></button></span>
        <button class="bbt" data-act="bagMerge" data-w="${W.uid}" title="Объединить стопки">⧉<span class="bl"> Объединить</span></button>`}
        <button class="bbt" data-act="bagRenameAsk" data-uid="${W.uid}" title="Переименовать">✎<span class="bl"> Переименовать</span></button>
        <button class="bbt${af ? ' hot' : ''}" data-act="bagRulesAsk" data-uid="${W.uid}" title="Какие вещи складывать сюда автоматически">⚙<span class="bl"> Автозаполнение</span>${af ? ': вкл' : ''}</button>
        ${af && !lk ? `<button class="bbt" data-act="bagAuto" data-uid="${W.uid}">Заполнить</button>` : ''}
        <button class="bbt dim bwclose" data-act="bagWinClose" data-uid="${W.uid}">Закрыть</button></footer><span class="bwrs" title="Потяните, чтобы изменить размер окна" aria-hidden="true"></span></section>`;
  }
  /* ПК: окно ящика растянули — ячейки крупнее, чтобы занять пустое место (2026-11-27). Подбираем самый крупный размер, при котором все ячейки влезают без прокрутки */
  function fitGrid(el) {
    const g = el.querySelector('.bwgrid'); if (!g) return;
    g.style.gridTemplateColumns = ''; g.style.removeProperty('--bc'); g.style.justifyContent = '';
    if (mob() || !el.style.height) return;   // окно своего размера не получало — обычная сетка
    const it = ctOf(el.dataset.win); if (!it) return;
    const cap = RZStore.ctCap(it), cs = getComputedStyle(g), gap = parseFloat(cs.columnGap) || 5;
    const W = g.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = g.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    for (let s = 128; s > 50; s -= 2) {
      const cols = Math.floor((W + gap) / (s + gap)); if (cols < 2) continue;
      const rows = Math.ceil(cap / cols); if (rows * (s + gap) - gap > H) continue;
      g.style.setProperty('--bc', s + 'px'); g.style.gridTemplateColumns = 'repeat(' + cols + ', ' + s + 'px)'; g.style.justifyContent = 'center'; return;
    }
  }
  function layer() { let L = document.getElementById('bagwins'); if (!L) { L = document.createElement('div'); L.id = 'bagwins'; document.body.appendChild(L); } return L; }
  function drawWins() {
    for (let i = wins.length - 1; i >= 0; i--) if (!ctOf(wins[i].uid)) wins.splice(i, 1);
    const L = layer(); L.classList.toggle('mob', mob());
    const list = mob() ? wins.filter(w => w.z === Math.max(...wins.map(x => x.z))) : wins;   // на телефоне — одно окно на весь экран, остальные — вкладками
    L.innerHTML = list.map(winHtml).join('');
    if (!mob()) for (const el of L.querySelectorAll('.bwin')) { clampWin(el, wins.find(w => w.uid === el.dataset.win)); fitGrid(el); }
  }
  function clampWin(el, W) { if (!W) return; const r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    W.x = Math.max(8 - r.width + 120, Math.min(vw - 120, W.x)); W.y = Math.max(4, Math.min(vh - 48, W.y)); el.style.setProperty('left', W.x + 'px', 'important'); el.style.setProperty('top', W.y + 'px', 'important'); }
  const SZ_KEY = 'rz-bw-size', sizes = (() => { try { return JSON.parse(localStorage.getItem(SZ_KEY) || '{}') || {}; } catch (e) { return {}; } })();
  const saveSizes = () => { try { localStorage.setItem(SZ_KEY, JSON.stringify(sizes)); } catch (e) {} };
  function openWin(uid) {
    const it = ctOf(uid); if (!it) return;
    const W = wins.find(w => w.uid === uid);
    if (W) W.z = ++zTop;   // уже открыто — на передний план
    else { const k = wins.length; wins.push({ uid, x: Math.max(16, Math.min(window.innerWidth - 460, 140 + 34 * k)), y: 90 + 30 * k, z: ++zTop }); }
    drawWins();
  }
  function closeAll() { wins.length = 0; const L = document.getElementById('bagwins'); if (L) L.innerHTML = ''; hideMenu(); }

  /* ---------- фильтр: подсветка подходящих (места не меняются) ---------- */
  function applyFilter() {
    const q = Q.q.trim().toLowerCase(), on = q || Q.tier !== '' || Q.lvl, tab = Q.tab !== 'all';
    for (const el of document.querySelectorAll('.bgrid .bcell[data-uid]')) {
      const lv = +el.dataset.lvl, L = +Q.lvl;
      const ok = (!q || el.dataset.name.includes(q)) && (Q.tier === '' || el.dataset.tier === String(Q.tier)) && (!L || (lv >= L && lv <= L + 9));
      el.classList.toggle('bdim', !!on && !ok); el.classList.toggle('bhit', !!on && ok);
      el.classList.toggle('bhide', tab && el.closest('.bagp') && el.dataset.tab !== Q.tab);   // вкладка: только вещи этой вкладки (окна контейнеров не трогаю)
    }
    const g = document.querySelector('.bagp .bgrid'); if (g) g.classList.toggle('btab', tab);   // на вкладке пустые ячейки прячутся, вещи идут подряд
    const e = document.querySelector('.bagp .btempty'); if (e) e.remove();
    if (g && tab && !g.querySelector('.bcell[data-uid]:not(.bhide)')) g.insertAdjacentHTML('beforeend', '<p class="btempty muted">На этой вкладке в рюкзаке ничего нет.</p>');
  }

  /* ---------- двойной щелчок (2026-11-29): надеть / выпить-съесть / открыть ящик / VIP / медаль ---------- */
  function quick(w, uid) {
    const it = findIt(w, uid); if (!it) return false; const d = D(it.key);
    if (RZStore.isCt(it)) { openWin(uid); return true; }
    if (SLOTS.includes(d.slot)) { if (w === 'inv') doAct('equip', { fid: selF, uid }); else doAct('bagEquip', { from: w, uid, fid: selF }); return true; }
    if (w !== 'inv') return false;   // расходники из контейнера — через карточку
    if (d.be) { H.useBuff({ key: d.key }); return true; }
    if (d.box) { H.openBox({ key: d.key, n: '1' }); return true; }
    if (d.vipMs) { H.useVip({ key: d.key }); return true; }
    if (d.supLv) { H.useSup({ key: d.key }); return true; }
    if (d.medalOf && !(S.medals || {})[d.key]) { H.useMedal({ key: d.key }); return true; }
    return false;
  }
  function dblHint(d) { return SLOTS.includes(d.slot) ? 'надеть' : d.be ? (d.drug ? 'принять' : ['drink', 'energy'].includes(d.fam) ? 'выпить' : 'съесть') : d.box ? 'открыть' : d.vipMs || d.supLv ? 'активировать VIP' : d.medalOf ? 'на стенд' : ''; }
  /* ---------- меню действий ---------- */
  function hideMenu() { if (menu) { menu.remove(); menu = null; } }
  function findIt(w, uid) { if (w === 'inv') return S.inv.find(x => x.uid === uid); const c = ctOf(w); return c && c.ct.it.find(x => x.uid === uid); }
  function showMenu(w, uid, x, y) {
    hideMenu();
    const it = findIt(w, uid); if (!it) return;
    const d = D(it.key), ct = RZStore.isCt(it), items = [];
    if (ct) items.push(['Открыть', () => openWin(uid)]);
    if (w === 'inv' && !ct && d.slot !== 'use' && d.slot !== 'ct' && SLOTS.includes(d.slot)) items.push(['Надеть на «' + FI(selF).name + '»', () => doAct('equip', { fid: selF, uid })]);
    if (w === 'inv') items.push(['Подробнее… (продать, усилить)', () => H.openItem({ ctx: 'inv', uid })]);
    else if (!ct && d.slot !== 'use' && d.slot !== 'ct') items.push(['Надеть на «' + FI(selF).name + '»', () => doAct('bagEquip', { from: w, uid, fid: selF })]);
    if (RZStore.stackable(it.key) && it.n > 1) items.push(['Разделить стопку…', () => splitAsk(w, it)]);
    // быстро переместить: в рюкзак или в любой открытый/имеющийся контейнер
    if (w !== 'inv') items.push(['→ В рюкзак', () => doAct('bagMove', { from: w, to: 'inv', uid })]);
    const boxes = ct ? [] : S.inv.filter(x => RZStore.isCt(x) && x.uid !== w && !x.ct.lk), toBox = b => ['→ ' + ctName(b) + ' (' + RZStore.ctUsed(b) + '/' + RZStore.ctCap(b) + ')', () => doAct('bagMove', { from: w, to: b.uid, uid })];
    if (boxes.length <= 2) boxes.forEach(b => items.push(toBox(b)));   // контейнеров много — списком во втором меню, чтобы меню влезало на экран телефона
    else items.push(['→ В контейнер… (' + boxes.length + ')', () => { const r = menuAt; subMenu(d.name, boxes.map(toBox), r.x, r.y, () => showMenu(w, uid, r.x, r.y)); }, 1]);
    items.push([it.fav ? '☆ Убрать из избранного' : '★ В избранное (защита от продажи)', () => doAct('bagFav', { w, uid, on: !it.fav })]);
    if (ct) { items.push(['Переименовать…', () => renameAsk(uid)]); items.push(['Автозаполнение…', () => rulesAsk(uid)]); }
    menuAt = { x, y }; drawMenu(ct ? ctName(it) : d.name, items, x, y);
  }
  let menuAt = { x: 0, y: 0 };
  function drawMenu(title, items, x, y) {   // items: [текст, действие, keep] — keep: не закрывать меню (открывает подменю)
    hideMenu();
    const m = document.createElement('div'); m.className = 'bmenu'; m.setAttribute('role', 'menu');
    m.innerHTML = `<b class="bmt">${esc(title)}</b>` + items.map((x, i) => `<button role="menuitem" data-i="${i}">${esc(x[0])}</button>`).join('');
    document.body.appendChild(m); menu = m;
    const r = m.getBoundingClientRect(); m.style.left = Math.max(6, Math.min(window.innerWidth - r.width - 6, x)) + 'px'; m.style.top = Math.max(6, Math.min(window.innerHeight - r.height - 6, y)) + 'px';
    m.onclick = e => { const b = e.target.closest('button[data-i]'); if (!b) return; const it = items[+b.dataset.i]; if (!it[2]) hideMenu(); it[1](); };
  }
  function subMenu(title, items, x, y, back) { drawMenu(title, [['‹ Назад', back, 1]].concat(items), x, y); }

  /* ---------- игровые окна-вопросы (без окон браузера) ---------- */
  function sheet(html, onOk) {
    const el = document.createElement('div'); el.className = 'bask'; el.innerHTML = `<div class="sheet bsheet" role="dialog">${html}<div class="row"><button class="btn hot" data-k="ok">Готово</button> <button class="btn dim" data-k="no">Отмена</button></div></div>`;
    document.body.appendChild(el);
    el.onclick = e => { const k = e.target.dataset && e.target.dataset.k; if (e.target === el || k === 'no') el.remove(); if (k === 'ok') { if (onOk(el) !== false) el.remove(); } };
    const inp = el.querySelector('input'); if (inp) setTimeout(() => inp.focus(), 30);
    return el;
  }
  function splitAsk(w, it) {
    const max = it.n - 1;
    sheet(`<h3>Разделить: ${esc(D(it.key).name)}</h3><p class="muted">В стопке ${fmt(it.n)}. Сколько отделить в новую ячейку?</p>
      <input type="range" min="1" max="${max}" value="${Math.ceil(it.n / 2)}" id="bspR" style="width:100%"><input type="number" min="1" max="${max}" value="${Math.ceil(it.n / 2)}" id="bspN" class="bagq" inputmode="numeric">`, el => {
      const n = Math.max(1, Math.min(max, +el.querySelector('#bspN').value | 0)); doAct('bagMove', { from: w, to: w, uid: it.uid, n });
    });
    const R = document.getElementById('bspR'), N = document.getElementById('bspN'); R.oninput = () => { N.value = R.value; }; N.oninput = () => { R.value = N.value; };
  }
  function renameAsk(uid) {
    const it = ctOf(uid); if (!it) return;
    sheet(`<h3>Название контейнера</h3><p class="muted">Например: «Основное оружие», «На продажу». Модель и качество не меняются. До ${RZStore.STORE_CFG.nameMax} знаков; пусто — заводское название.</p>
      <input type="text" id="bnmI" class="bagq" maxlength="${RZStore.STORE_CFG.nameMax}" value="${esc(it.ct.nm || '')}" placeholder="${esc(D(it.key).name)}">`, el => { doAct('bagRename', { uid, name: el.querySelector('#bnmI').value }); });
  }
  function rulesAsk(uid) {
    const it = ctOf(uid); if (!it) return;
    const af = it.ct.af || { cats: [], q: [], pr: 0 };
    const ck = (n, v, on, t) => `<label class="bchk"><input type="checkbox" name="${n}" value="${v}"${on ? ' checked' : ''}> ${t}</label>`;
    sheet(`<h3>Автозаполнение: ${esc(ctName(it))}</h3><p class="muted">Кнопка «Разложить по контейнерам» переносит сюда подходящие вещи из рюкзака. Это ваши правила сортировки — положить вручную можно что угодно. Избранное не трогается.</p>
      <h4 class="sqsub">Категории</h4><div class="bchks">${Object.entries(RZStore.BAG_CATS).filter(([k]) => k !== 'ct').map(([k, t]) => ck('cat', k, af.cats.includes(k), t)).join('')}</div>
      <h4 class="sqsub">Качество (ничего не отмечено — любое)</h4><div class="bchks">${[0, 1, 2, 3, 4, 5].map(t => ck('q', t, af.q.includes(t), `<span style="color:${TIERCOL[t]}">${qName(t)}</span>`)).join('')}</div>
      <h4 class="sqsub">Приоритет (если вещь подходит нескольким контейнерам — в тот, где выше)</h4><input type="number" id="bprI" class="bagq" min="0" max="9" value="${af.pr}" inputmode="numeric">`, el => {
      const cats = [...el.querySelectorAll('input[name=cat]:checked')].map(x => x.value), q = [...el.querySelectorAll('input[name=q]:checked')].map(x => +x.value);
      doAct('bagRules', { uid, cats, q, pr: +el.querySelector('#bprI').value | 0 });
    });
  }
  function uncWin() {
    const L = S.unc || [];
    const el = sheet(`<h3>Неполученные награды · ${L.length}</h3><p class="muted">Сюда попадает то, что не поместилось в рюкзак: добыча, производство, вещи после окончания VIP. Ничего не пропадает. Освободите ячейки и заберите.${L.length >= RZStore.STORE_CFG.uncWarn ? ' <b style="color:#ffb04d">Накопилось много — разберите рюкзак.</b>' : ''}</p>
      <div class="bgrid bunclist">${L.map(it => `<div class="bcell cell r${D(it.key).tier}"${tipAttr(itemTip(it.key, it.plus))}><span class="ic">${itemIcon(it.key)}</span>${(it.n || 1) > 1 ? `<i class="ct">${fmt(it.n)}</i>` : ''}<button class="lnk btake" data-uid="${it.uid}">Взять</button></div>`).join('')}</div>`, () => { doAct('bagTake', {}); });
    el.querySelector('[data-k=ok]').textContent = 'Забрать всё, что поместится';
    el.addEventListener('click', e => { const b = e.target.closest('.btake'); if (b) { el.remove(); doAct('bagTake', { uid: b.dataset.uid }); } });
  }

  /* ---------- перетаскивание (мышь и палец) ---------- */
  function srcOf(t) {
    const c = t.closest && t.closest('.bcell[data-uid]'); if (c && !c.closest('.bunclist')) return { kind: 'bag', w: c.dataset.w, uid: c.dataset.uid, el: c };
    const s = t.closest && t.closest('.cell.sl[data-uid]'); if (s && route === 'pack') { const m = /s-(\w+)/.exec(s.className); return m ? { kind: 'eq', slot: m[1], uid: s.dataset.uid, el: s } : null; }
    return null;
  }
  function dropAt(x, y, S0) {
    const t = document.elementFromPoint(x, y); if (!t) return;
    const sl = t.closest('.cell.sl'), bc = t.closest('.bcell'), gr = t.closest('.bgrid[data-store]'), win = t.closest('.bwin');
    if (S0.kind === 'eq') {   // снять с куклы
      if (bc && bc.dataset.w) { if (bc.dataset.uid) return doAct('bagUnequip', { fid: selF, slot: S0.slot, to: bc.dataset.w }); return doAct('bagUnequip', { fid: selF, slot: S0.slot, to: bc.dataset.w, c: +bc.dataset.c }); }
      if (gr) return doAct('bagUnequip', { fid: selF, slot: S0.slot, to: gr.dataset.store });
      return;
    }
    if (sl) {   // на куклу — надеть
      if (S0.w === 'inv') return doAct('equip', { fid: selF, uid: S0.uid });
      return doAct('bagEquip', { from: S0.w, uid: S0.uid, fid: selF });
    }
    if (bc && bc.dataset.w != null) {
      const tu = bc.dataset.uid, tgt = tu && findIt(bc.dataset.w, tu);
      if (tu === S0.uid) return;
      // на контейнер в рюкзаке — положить внутрь
      if (tgt && RZStore.isCt(tgt) && bc.dataset.w === 'inv' && !(RZStore.isCt(findIt(S0.w, S0.uid)))) return doAct('bagMove', { from: S0.w, to: tu, uid: S0.uid });
      return doAct('bagMove', { from: S0.w, to: bc.dataset.w, uid: S0.uid, c: +bc.dataset.c });
    }
    if (win && !win.querySelector('.bwlock')) return doAct('bagMove', { from: S0.w, to: win.dataset.win, uid: S0.uid });
  }
  function glowTargets(on, S0) {
    for (const el of document.querySelectorAll('.bgrid .bcell')) {
      if (!on) { el.classList.remove('bcan'); continue; }
      const it = el.dataset.uid && findIt(el.dataset.w, el.dataset.uid);
      const okEmpty = !el.dataset.uid, okStack = it && S0.key && it.key === S0.key && RZStore.stackable(it.key), okCt = it && RZStore.isCt(it) && el.dataset.w === 'inv' && !S0.isCt;
      el.classList.toggle('bcan', !!(okEmpty || okStack || okCt));
    }
    document.body.classList.toggle('bagdrag', !!on);
  }
  function startDrag(S0, x, y) {
    const it = S0.kind === 'bag' ? findIt(S0.w, S0.uid) : null;
    if (it && RZStore.isCt(it) && it.ct.lk) { toast('Контейнер на улучшении.', true); return null; }
    S0.key = it ? it.key : null; S0.isCt = !!(it && RZStore.isCt(it));
    const g = document.createElement('div'); g.className = 'bghost cell ' + [...S0.el.classList].filter(c => /^r\d$/.test(c)).join(' ');
    g.innerHTML = S0.el.querySelector('.ic') ? S0.el.querySelector('.ic').outerHTML : ''; document.body.appendChild(g);
    S0.ghost = g; S0.el.classList.add('bsrc'); hideMenu(); glowTargets(true, S0); moveGhost(S0, x, y);
    if (navigator.vibrate && S0.touch) try { navigator.vibrate(15); } catch (e) {}
    return S0;
  }
  const moveGhost = (S0, x, y) => { S0.ghost.style.transform = `translate(${x - 28}px,${y - 28}px)`; };
  function endDrag(S0, x, y, ok) {
    S0.ghost.remove(); S0.el.classList.remove('bsrc'); glowTargets(false);
    if (ok) dropAt(x, y, S0);
  }

  let P = null;   // нажатие: { S0, x, y, t, touch, timer, drag }
  document.addEventListener('pointerdown', e => {
    if (e.button > 0 || route !== 'pack' && !e.target.closest('#bagwins')) return;
    if (e.target.closest('.bwrs')) return winResizeStart(e);
    if (e.target.closest('.bwh') && !e.target.closest('button')) return winDragStart(e);
    if (menu && !e.target.closest('.bmenu')) hideMenu();
    const S0 = srcOf(e.target); if (!S0) return;
    const touch = e.pointerType !== 'mouse';
    P = { S0, x: e.clientX, y: e.clientY, t: Date.now(), touch, drag: null, id: e.pointerId };
    S0.touch = touch;
    if (touch) P.timer = setTimeout(() => { if (P && !P.drag) { P.ready = true; S0.el.classList.add('bhold'); if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {} } }, 220);   // удержание — можно тащить
  });
  let held = 0;
  function swallowClick() { const f = ev => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', f, true); setTimeout(() => document.removeEventListener('click', f, true), 450); }
  document.addEventListener('pointermove', e => {
    if (!P || e.pointerId !== P.id) return;
    const dx = e.clientX - P.x, dy = e.clientY - P.y, far = dx * dx + dy * dy > (P.touch ? 144 : 36);
    if (!P.drag) {
      if (!far) return;
      if (P.touch && !P.ready) { clearTimeout(P.timer); P = null; return; }   // палец сразу повёл — это прокрутка
      clearTimeout(P.menuT); P.S0.el.classList.remove('bhold');
      P.drag = startDrag(P.S0, e.clientX, e.clientY); if (!P.drag) { P = null; return; }
    }
    moveGhost(P.drag, e.clientX, e.clientY);
  });
  document.addEventListener('touchmove', e => { if (P && (P.drag || P.ready)) e.preventDefault(); }, { passive: false });   // пока тащим — страница не прокручивается
  const up = (e, ok) => {
    if (!P || e.pointerId !== P.id) return;
    clearTimeout(P.timer); clearTimeout(P.menuT); P.S0.el.classList.remove('bhold');
    const p = P; P = null;
    if (p.drag) { endDrag(p.drag, e.clientX, e.clientY, ok); held = Date.now(); return; }
    if (!ok || p.S0.kind !== 'bag') return;
    // нажатие: двойное — открыть контейнер; одиночное по вещи рюкзака — карточка (продать, усилить, надеть); по вещи контейнера — меню
    const it = findIt(p.S0.w, p.S0.uid), now = Date.now();
    const card = () => H.openItem({ ctx: p.S0.w === 'inv' ? 'inv' : 'ct', w: p.S0.w, uid: p.S0.uid });
    if (p.touch) {   // телефон: нажатие — карточка (там же все действия), двойное по ящику — открыть, удержание — перетаскивание
      held = now; swallowClick();
      if (lastTap.uid === p.S0.uid && now - lastTap.at < 400) { clearTimeout(lastTap.t); lastTap = { uid: '', at: 0 }; if (!quick(p.S0.w, p.S0.uid)) card(); }
      else { clearTimeout(lastTap.t); lastTap = { uid: p.S0.uid, at: now, t: setTimeout(() => { if (lastTap.uid === p.S0.uid) { lastTap = { uid: '', at: 0 }; card(); } }, 400) }; }
      return;
    }
    // мышь: двойной щелчок — быстрое действие; одиночный — карточка (через 0,3 с, чтобы отличить от двойного)
    held = now;
    if (lastTap.uid === p.S0.uid && now - lastTap.at < 350) { clearTimeout(lastTap.t); lastTap = { uid: '', at: 0 }; if (!quick(p.S0.w, p.S0.uid)) card(); return; }
    clearTimeout(lastTap.t);
    lastTap = { uid: p.S0.uid, at: now, t: setTimeout(() => { if (lastTap.uid === p.S0.uid) { lastTap = { uid: '', at: 0 }; if (!(it && RZStore.isCt(it))) card(); } }, 300) };
  };
  document.addEventListener('pointerup', e => up(e, true));
  document.addEventListener('pointercancel', e => up(e, false));
  let lastPT = 'mouse'; document.addEventListener('pointerdown', e => { lastPT = e.pointerType; }, true);
  // правый клик мышью — меню; на телефоне долгое нажатие тоже шлёт contextmenu — там оно только для перетаскивания, меню не показываю
  document.addEventListener('contextmenu', e => { const S0 = srcOf(e.target); if (S0 && S0.kind === 'bag') { e.preventDefault(); if (lastPT === 'mouse' && !(e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents)) showMenu(S0.w, S0.uid, e.clientX, e.clientY); } });
  document.addEventListener('click', e => { if (held && Date.now() - held < 450 && e.target.closest && e.target.closest('.bcell, .cell.sl')) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (menu) return hideMenu(); if (wins.length) { wins.sort((a, b) => a.z - b.z).pop(); drawWins(); } }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('bcell') && e.target.dataset.uid) {
      e.preventDefault(); const it = findIt(e.target.dataset.w, e.target.dataset.uid);
      if (it && RZStore.isCt(it)) openWin(it.uid); else { const r = e.target.getBoundingClientRect(); showMenu(e.target.dataset.w, e.target.dataset.uid, r.left, r.bottom); }
    }
  });
  // окна: перетаскивание за заголовок, активное — наверх
  function winResizeStart(e) {   // уголок справа внизу: тянуть — шире/уже, выше/ниже (мышь и палец)
    e.preventDefault(); e.stopPropagation();
    const el = e.target.closest('.bwin'), uid = el.dataset.win, r = el.getBoundingClientRect(), id = e.pointerId, x0 = e.clientX, y0 = e.clientY;
    const mv = ev => { if (ev.pointerId !== id) return; ev.preventDefault();
      const w = Math.round(Math.max(230, Math.min(window.innerWidth - r.left - 4, r.width + ev.clientX - x0))), h = Math.round(Math.max(170, Math.min(window.innerHeight - r.top - 4, r.height + ev.clientY - y0)));
      el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.maxHeight = 'none'; el.style.bottom = 'auto'; sizes[uid] = [w, h]; fitGrid(el); };
    const fin = ev => { if (ev.pointerId !== id) return; saveSizes(); document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', fin); document.removeEventListener('pointercancel', fin); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', fin); document.addEventListener('pointercancel', fin);
  }
  function winDragStart(e) {
    const el = e.target.closest('.bwin'), W = wins.find(w => w.uid === el.dataset.win); if (!W) return;
    W.z = ++zTop; el.style.zIndex = W.z; e.preventDefault();
    const r0 = el.getBoundingClientRect(); if (mob() && !W.mm) { W.x = r0.left; W.y = r0.top; }   // телефон: окно прибито к краю — тянем с того места, где оно сейчас
    const ox = e.clientX - W.x, oy = e.clientY - W.y, id = e.pointerId;
    const mv = ev => { if (ev.pointerId !== id) return; ev.preventDefault(); W.mm = mob() || W.mm; W.x = Math.max(-r0.width + 60, Math.min(window.innerWidth - 60, ev.clientX - ox)); W.y = Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - oy)); el.style.setProperty('left', W.x + 'px', 'important'); el.style.setProperty('top', W.y + 'px', 'important'); if (mob()) el.style.setProperty('bottom', 'auto', 'important'); };
    const fin = ev => { if (ev.pointerId !== id) return; clampWin(el, W); document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', fin); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', fin);
  }
  document.addEventListener('pointerdown', e => { const el = e.target.closest && e.target.closest('.bwin'); if (el) { const W = wins.find(w => w.uid === el.dataset.win); if (W && W.z !== zTop) { W.z = ++zTop; el.style.zIndex = W.z; } } }, true);
  document.addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'bagQ') { Q.q = e.target.value; applyFilter(); }
  });
  document.addEventListener('change', e => {
    const id = e.target.id;
    if (id === 'bagTier') Q.tier = e.target.value; else if (id === 'bagLvl') Q.lvl = e.target.value; else if (id === 'bagSortBy') sortBy = e.target.value; else return;
    applyFilter();
  });
  window.addEventListener('resize', () => { if (wins.length) drawWins(); });

  // действия кнопок (подключаются к общему обработчику H)
  const acts = {
    bagUnc: () => uncWin(),
    bagTab: d => { Q.tab = d.id === 'gear' ? 'armor' : d.id || 'all'; for (const b of document.querySelectorAll('.btabs button')) b.setAttribute('aria-pressed', String(b.dataset.id === Q.tab)); applyFilter(); },
    bagSort: d => { const w = d.w || 'inv', sel = w === 'inv' ? document.getElementById('bagSortBy') : document.querySelector(`[data-wsort="${w}"]`); doAct('bagSort', { w, by: sel ? sel.value : sortBy }); },
    bagMerge: d => doAct('bagMerge', { w: d.w || 'inv' }).then(r => { if (r) toast(r.merged ? 'Стопки объединены.' : 'Объединять нечего.'); }),
    bagAuto: d => doAct('bagAuto', d.uid ? { uid: d.uid } : {}).then(r => { if (r) toast(r.moved ? 'Разложено предметов: ' + r.moved + '.' : 'Подходящих вещей нет или контейнеры полны.'); }),
    bagWinClose: d => { const i = wins.findIndex(w => w.uid === d.uid); if (i >= 0) wins.splice(i, 1); drawWins(); },
    bagWinTop: d => { const W = wins.find(w => w.uid === d.uid); if (W) { W.z = ++zTop; drawWins(); } },
    bagRenameAsk: d => renameAsk(d.uid),
    bagRulesAsk: d => rulesAsk(d.uid),
    bagCard: d => {   // кнопки рюкзака в карточке предмета
      const w = d.w || 'inv', uid = d.uid, it = findIt(w, uid); if (H.closeModal) H.closeModal(); if (!it) return;
      const k = d.k, cx = window.innerWidth / 2 - 120, cy = window.innerHeight / 3;
      if (k === 'open') openWin(uid);
      else if (k === 'ren') renameAsk(uid);
      else if (k === 'rules') rulesAsk(uid);
      else if (k === 'inv') doAct('bagMove', { from: w, to: 'inv', uid });
      else if (k === 'eq') doAct('bagEquip', { from: w, uid, fid: selF });
      else if (k === 'split') splitAsk(w, it);
      else if (k === 'fav') doAct('bagFav', { w, uid, on: !it.fav });
      else if (k === 'box') drawMenu('Положить в контейнер', S.inv.filter(x => RZStore.isCt(x) && x.uid !== w && !x.ct.lk).map(b => ['→ ' + ctName(b) + ' (' + RZStore.ctUsed(b) + '/' + RZStore.ctCap(b) + ')', () => doAct('bagMove', { from: w, to: b.uid, uid })]), cx, cy);
    }
  };
  function cardBtns(w, uid) {
    const it = findIt(w, uid); if (!it) return '';
    const d = D(it.key), ct = RZStore.isCt(it), b = [];
    if (ct) b.push(['open', 'Открыть'], ['ren', 'Переименовать'], ['rules', 'Автозаполнение']);
    if (w !== 'inv') { b.push(['inv', 'В рюкзак']); if (!ct && d.slot !== 'use' && d.slot !== 'ct') b.push(['eq', 'Надеть на «' + FI(selF).name + '»']); }
    if (!ct && S.inv.some(x => RZStore.isCt(x) && x.uid !== w && !x.ct.lk)) b.push(['box', 'В контейнер…']);
    if (RZStore.stackable(it.key) && it.n > 1) b.push(['split', 'Разделить']);
    b.push(['fav', it.fav ? '☆ Из избранного' : '★ В избранное']);
    return '<div class="bcardb">' + b.map(([k, t]) => `<button class="btn dim" data-act="bagCard" data-k="${k}" data-w="${esc(w)}" data-uid="${esc(uid)}">${esc(t)}</button>`).join('') + '</div>';
  }

  return {
    acts, panel, openWin, closeAll, cardBtns,
    /** после каждой перерисовки: окна — только в рюкзаке; фильтр — заново */
    after() { if (route !== 'pack') { if (wins.length || menu) closeAll(); return; } drawWins(); applyFilter(); }
  };
})();

// стили рюкзака 2.0 — в духе игры (те же цвета качества .r0–.r5, рамки ячеек)
(function () {
  const st = document.createElement('style');
  st.textContent = `
.bagp{display:flex;flex-direction:column;min-width:0;overflow:hidden!important}
.bagh{display:flex;align-items:center;gap:8px}.bagh .invcap{flex:1;min-width:0;margin:0}.bagh .bunc{flex:none;height:30px;padding:0 8px}.bagfree b{color:#e8dcc0}.bunc{animation:bpulse 1.6s infinite}
@keyframes bpulse{50%{box-shadow:0 0 0 3px #f09a2a55}}
.bagtools{display:grid;grid-template-columns:minmax(0,1.5fr) repeat(3,minmax(0,1fr));gap:5px;margin:6px 0}.bagtools select,.bagq,.bwf select{background:#14120e;border:1px solid #4a4234;color:#e8dcc0;border-radius:6px;padding:4px 6px;font:13px/1.2 inherit;height:32px;min-width:0}
.bagbtns{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:5px}
.bbt{background:linear-gradient(#3a3428,#26221b);border:1px solid #5a4e3a;color:#e8dcc0;border-radius:6px;padding:0 10px;height:32px;font:600 12.5px/1 inherit;cursor:pointer;white-space:nowrap}.bbt:hover{border-color:#a88a4a;color:#fff}.bbt.hot{background:linear-gradient(#e0892a,#a85612);border-color:#f0a040;color:#fff}.bbt.dim{opacity:.8}
.bagq{width:100%}.bagsort{display:inline-flex;gap:4px}
.bgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--bc,64px),1fr));gap:5px;align-content:start;grid-auto-flow:row dense}
.bgrid .bcell.bsz2{grid-column:span 2;aspect-ratio:2/1}.bgrid .bcell.bsz4{grid-column:span 2;grid-row:span 2;aspect-ratio:1}.bgrid .bcell.bsz2 .ic,.bgrid .bcell.bsz4 .ic{position:absolute;inset:6%;width:auto;height:auto;display:flex;align-items:center;justify-content:center}.bgrid .bcell.bsz2 .ic img,.bgrid .bcell.bsz4 .ic img{width:100%;height:100%;object-fit:contain}
.bagp .bgrid{flex:1 1 auto;min-height:120px;overflow:auto;padding:2px 4px 6px 2px}
.bcell{position:relative;aspect-ratio:1;min-width:0;cursor:grab;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.bcell.empty{border:1px dashed #3a3328;border-radius:8px;background:#17140f80;cursor:default}
.bgrid .cell.lock::after{background:rgba(10,8,5,.22)}/* вещь выше уровня бойца: не затемняю (её можно хранить и перекладывать), а помечаю уровнем */.blv{position:absolute;left:3px;top:3px;background:#8a1f17e6;color:#fff;font:700 10px/1 inherit;padding:2px 4px;border-radius:4px;z-index:2;pointer-events:none}
.bcell.bdim{opacity:.22;filter:grayscale(.8)}.bcell.bhit{outline:2px solid #f0b93a;outline-offset:1px}
.bcell.bcan{outline:2px dashed #7fd46a;outline-offset:-2px;background:#2a3a1e55}
.bcell.bsrc{opacity:.35}.bcell.bhold{transform:scale(.94);transition:transform .2s}
.bcell .bct{position:absolute;right:3px;bottom:2px;font:600 10px/1 'Segoe UI';color:#fff;background:#000a;border-radius:4px;padding:2px 3px}
.bcell .bfav{position:absolute;left:3px;top:1px;color:#f0c040;font-size:12px;text-shadow:0 0 3px #000}
.bcorner{position:absolute;left:3px;top:3px;z-index:2;display:flex;align-items:center;gap:3px;padding:1px 3px;border-radius:3px;background:rgba(0,0,0,.55);pointer-events:none;line-height:1}.bcorner .bfv{color:#f0c040;font-size:11px;line-height:11px;font-weight:400}.bcat{display:flex;align-items:center;gap:3px}.bcat svg{width:11px;height:11px;flex:none}.bcat b{font:700 9px/11px 'Segoe UI',sans-serif;color:#fff}
.bcell .bbusy{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:22px;color:#ffb04d;text-shadow:0 0 6px #000;animation:bspin 3s linear infinite}
@keyframes bspin{to{transform:translate(-50%,-50%) rotate(360deg)}}
.bcell.busy .ic{opacity:.45}.bcell.isct::after{content:'';position:absolute;inset:auto 4px 4px auto;width:7px;height:7px;border-radius:2px;background:var(--c1);box-shadow:0 0 4px var(--c1)}
.bhelp{flex:none;width:24px;height:24px;border-radius:50%;border:1px solid #5a4e3a;display:grid;place-items:center;color:#cbbf9f;font-size:13px;cursor:help}
.bghost{position:fixed;left:0;top:0;width:56px;height:56px;pointer-events:none;z-index:10050;opacity:.92;box-shadow:0 8px 24px #000c;border-radius:8px}
body.bagdrag{cursor:grabbing}
#bagwins{position:fixed;inset:0;pointer-events:none;z-index:9500}body.mopen #bagwins{visibility:hidden}
.bwin{position:fixed;pointer-events:auto;width:min(440px,94vw);max-height:80vh;display:flex;flex-direction:column;background:linear-gradient(#24201a,#16130f);border:1px solid var(--c2);border-top:3px solid var(--c1);border-radius:10px;box-shadow:0 14px 40px #000d,0 0 0 1px #0008}
.bwh{display:flex;align-items:center;gap:10px;padding:8px 10px;cursor:move;border-bottom:1px solid #ffffff12;touch-action:none}
.bwic{width:42px;height:42px;flex:none}.bwt{flex:1;min-width:0}.bwt b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bwt small{color:#a99f88;font-size:12px}
.bwx{background:none;border:0;color:#cbbf9f;font-size:18px;width:36px;height:36px;border-radius:6px;cursor:pointer}.bwx:hover{background:#ffffff14}
.bcardb{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px}.bcardb .btn{min-height:38px;padding:6px 8px;font-size:13px}
.bwh{touch-action:none}
.bwgrid{padding:10px;overflow:auto;--bc:50px;flex:1 1 auto;min-height:0}
.bwin{position:fixed}.bwrs{position:absolute;right:0;bottom:0;width:26px;height:26px;cursor:nwse-resize;touch-action:none;z-index:3;background:linear-gradient(135deg,transparent 50%,#a88a4a 50%,#a88a4a 58%,transparent 58%,transparent 70%,#a88a4a 70%,#a88a4a 78%,transparent 78%);border-bottom-right-radius:10px}
.bwf{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px;border-top:1px solid #ffffff12}
.bwf select{background:#14120e;border:1px solid #4a4234;color:#e8dcc0;border-radius:6px;padding:4px 6px;font-size:12px}
.bwlock{padding:18px;color:#ffb04d;text-align:center}
.bwtabs{display:flex;gap:4px;overflow:auto;padding:6px 8px 0}.bwtabs button{flex:none;background:#1b1813;border:1px solid #4a4234;color:#cbbf9f;border-radius:6px 6px 0 0;padding:6px 10px;font-size:12px}.bwtabs .on{background:#3a3226;color:#fff}
#bagwins.mob .bwin{left:0!important;right:0;top:auto!important;bottom:0;width:100%;max-height:72vh;border-radius:14px 14px 0 0}
#bagwins.mob .bwh{cursor:default}
/* телефон в альбомной ориентации: окно контейнера — панель слева на всю высоту, рюкзак справа остаётся виден для перетаскивания */
@media (max-height:560px){#bagwins.mob .bwin{left:6px!important;right:auto;top:6px!important;bottom:6px;width:min(50vw,430px);max-height:none;border-radius:10px}.bwh{padding:4px 8px;gap:8px}.bwic{width:36px!important;height:36px!important}.bwt small{font-size:11px}.bwf{padding:4px 8px;gap:4px}.bwf .bbt{height:28px;padding:0 9px;font-size:14px}.bwf .bl,.bwf .bwclose{display:none}.bwf select{height:28px;font-size:11.5px}.bwgrid{--bc:46px}}
.bdbl{margin-top:6px;padding:4px 8px;font-size:11.5px;color:#ffd98a;background:#00000088;border-radius:4px;text-align:center}
.bmenu{position:fixed;z-index:10040;max-height:calc(100vh - 12px);overflow-y:auto;min-width:220px;max-width:min(320px,92vw);background:#1d1a14;border:1px solid #6b5a36;border-radius:8px;padding:6px;box-shadow:0 10px 30px #000c;display:flex;flex-direction:column}
.bmenu .bmt{padding:4px 8px 6px;color:#e8dcc0;font-size:13px;border-bottom:1px solid #ffffff14;margin-bottom:4px}
.bmenu button{background:none;border:0;color:#e8dcc0;text-align:left;padding:9px 10px;border-radius:6px;font:inherit;font-size:14px;cursor:pointer;min-height:40px}.bmenu button:hover,.bmenu button:focus{background:#3a3226}
.bask{position:fixed;inset:0;z-index:10060;background:#000a;display:flex;align-items:center;justify-content:center;padding:12px}
.bsheet{max-width:460px;width:100%;max-height:86vh;overflow:auto}.bsheet .row{display:flex;gap:8px;margin-top:12px}
.bchks{display:flex;flex-wrap:wrap;gap:6px 14px;margin:4px 0 8px}.bchk{display:flex;align-items:center;gap:6px;font-size:14px;min-height:32px}
.bunclist{--bc:64px;max-height:46vh;overflow:auto}.bunclist .btake{position:absolute;left:0;right:0;bottom:-2px;font-size:11px;background:#000b;border-radius:0 0 8px 8px}
.bagfree{white-space:nowrap}.bagh{container-type:inline-size}.bagh .invcap{flex:1 1 auto;min-width:0;overflow:hidden}.bagh .invcap>span,.bagh .invcap>em{flex:none;white-space:nowrap}.bagh .invcap i{min-width:16px}.bagh .bagfree{flex:none}.bagh:has(.bunc) .bfl{display:none}.bagh:has(.bunc) .bagfree:before{content:"св. "}.bagh:has(.bunc) .invcap>span{display:none}@container (max-width:330px){.bagh .bfl{display:none}.bagh .bagfree:before{content:"св. "}.bagh .invcap{gap:5px}.bagh .bunc{font-size:11px}}@container (max-width:270px){.bagh .invcap>span{display:none}}
/* телефон в альбомной ориентации (низкий экран): все фильтры и кнопки в одну строку, кнопки — значками, под сетку остаётся максимум места */
/* панель фильтров и сортировки — всегда в одну строку, мелко; кнопки — значками (подсказка при наведении) */
.mmark{display:inline-grid;place-items:center;width:15px;height:15px;border-radius:3px;background:#2f7fd0;box-shadow:0 0 0 1px #0009;flex:none}.mmark svg{width:11px;height:11px}
.cell>.mmark{position:absolute;left:1px;top:1px;width:11px;height:11px;border-radius:2px;z-index:2;pointer-events:none}.cell>.mmark svg{width:8px;height:8px}.bcorner .mmark{width:11px;height:11px;border-radius:2px;background:#2f7fd0}.bcorner .mmark svg{width:8px;height:8px}
.bcorner:has(>.mmark:first-child){left:1px;top:1px;padding-left:0;padding-top:0}.bcorner:has(>.mmark:only-child){background:none;padding:0}.blv.blvb{top:auto;bottom:2px}
.btabs{margin:2px 0 5px;display:flex!important;gap:2px!important;padding:3px!important;background:linear-gradient(#0d0b08,#15120d)!important;border:1px solid #2c2418!important;border-radius:8px!important;box-shadow:inset 0 1px 3px #000c}.btabs button{flex:1 1 auto;min-width:0;min-height:36px!important;height:auto!important;padding:3px 2px 2px!important;margin:0!important;display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:2px;background:transparent!important;border:0!important;border-radius:6px!important;box-shadow:none!important;color:#9a8c72!important;font:600 10px/1 var(--font-d)!important;letter-spacing:0;text-transform:uppercase;clip-path:none!important;position:relative;transition:background .15s,color .15s}.btabs button span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.btabs button svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;opacity:.85}.btabs button:hover{color:#e8dcc0!important;background:#ffffff0d!important}.btabs button[aria-pressed=true]{color:#ffd27a!important;background:linear-gradient(#3a2c16,#251c10)!important;box-shadow:inset 0 0 0 1px #8a6a32,0 0 10px #ffb04d33!important}.btabs button[aria-pressed=true]:after{content:"";position:absolute;left:22%;right:22%;bottom:1px;height:2px;border-radius:2px;background:#ffb04d;box-shadow:0 0 6px #ffb04d}.btabs button[aria-pressed=true] svg{opacity:1;filter:drop-shadow(0 0 3px #ffb04d88)}.bcell.bhide{display:none!important}.bgrid.btab .bcell.empty{display:none}.btempty{grid-column:1/-1;padding:16px;text-align:center}
@media (max-width:760px){.btabs{overflow-x:auto;scrollbar-width:none}.btabs button{flex:0 0 auto;padding:6px 9px}}
.bagtools{grid-template-columns:minmax(0,.9fr) repeat(3,minmax(0,1fr)) auto auto auto!important;gap:3px;margin:3px 0}.bagtools .bagq{grid-column:auto!important}.bagbtns{display:contents}.bagtools select,.bagq{height:26px!important;font-size:11.5px;padding:1px 3px}.bagtools .bbt{height:26px!important;padding:0 7px;font-size:13px}.bagtools .bbt .bl{display:none}.bagh .bunc{height:26px;font-size:12px;padding:0 6px}.bagh .invcap{font-size:12px}.bhelp{width:22px;height:22px}
@media (max-height:560px){.bgrid{--bc:50px;gap:4px}}
@media (max-width:760px){.bgrid{--bc:52px;gap:4px}.bagp .bgrid{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.bbt{height:38px;font-size:13px}.bagtools select,.bagq{height:38px}}
`;
  document.head.appendChild(st);
})();
