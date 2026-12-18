/* ===== Зона 3.0 — оснащение: «Рюкзак», «Гараж», «Мастерская» в три колонки (docs/ZONE_3.md). =====
   Грузится после js/zone-ui.js и заменяет его разделы хаба. Правила — js/zone-gear.js, всё проверяет сервер.
   Управление: нажатие — меню предмета; перетаскивание (мышь и палец) — надеть/снять; ПКМ и долгое нажатие — то же меню. */

/* ---------- иконки характеристик (свой рисунок, чтобы не было эмодзи) ---------- */
const ZG3I = {
  fire: '<path d="M3 13h11l2-2h5v4h-4l-1 2h-4l-1 4H8l1-4H3z"/><path d="M9 9v4M14 7h4"/>',
  slots: '<path d="M7 7a5 5 0 0 1 10 0"/><rect x="5" y="7" width="14" height="14" rx="3"/><path d="M9 12h6"/>',
  spd: '<circle cx="14" cy="4.5" r="1.8"/><path d="M8 21l3-6 3 2v5M11 15l1-5 4 3h3M12 10l-4 1-2 3"/><path d="M2 9h4M1 13h3"/>',
  stealth: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
  prot: '<path d="M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M12 3v18"/>',
  anom: '<circle cx="12" cy="12" r="2"/><path d="M12 10 9 4.8A8 8 0 0 0 4 12h6M14 12h6a8 8 0 0 0-5-7.2L12 10M13 13.7l3 5.2a8 8 0 0 1-8 0l3-5.2"/>',
  chem: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M7.5 15h9"/>',
  load: '<path d="M6 9h12l2 12H4z"/><path d="M9 9a3 3 0 0 1 6 0"/>',
  cache: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l6 6"/>',
  search: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  det: '<path d="M4 18a11 11 0 0 1 16 0"/><path d="M7.5 15a6.5 6.5 0 0 1 9 0"/><circle cx="12" cy="18" r="1.4"/><path d="M12 18 18 8"/>',
  vis: '<circle cx="7" cy="15" r="4"/><circle cx="17" cy="15" r="4"/><path d="M7 11V6h3l1 5M17 11V6h-3l-1 5M11 14h2"/>',
  fuel: '<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h14M15 9l3 2v6a1.5 1.5 0 0 0 3 0V8l-3-3"/><path d="M8 7h4"/>',
  dur: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  winter: '<path d="M12 2v20M4 7l16 10M20 7 4 17M9 4l3 2 3-2M9 20l3-2 3 2"/>',
  tank: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 6V3h4v3M8 11h8"/>',
  hp: '<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/>',
  kit: '<path d="M4 7h16v13H4z"/><path d="M9 7V4h6v3M4 12h16"/>',
  sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>'
};
const zg3i = (k, cls) => `<svg class="zg3i${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ZG3I[k] || ZG3I.kit}</svg>`;
const zpHave = () => (typeof zpHaveS === 'function' ? zpHaveS(S) : 0);   // Зона за Р: осколки в рюкзаке и в его контейнерах
const zpI = '<img class="zpi" src="assets/items/pr_shard.webp" alt="" draggable="false">', zpCI = '<img class="zpi" src="assets/items/pr_crys.webp" alt="" draggable="false">';
const zpT = n => zpI + fmt(n), zpCT = n => zpCI + fmt(n);
const zgFree0 = () => !(S.zone && S.zone.state !== 'done');
const zgRom = q => ['I', 'II', 'III', 'IV', 'V'][q | 0];
const zgDur = ms => ms >= 3600000 ? (Math.round(ms / 360000) / 10) + ' ч' : Math.round(ms / 60000) + ' мин';
const zgBg = k => typeof ZC_IMG !== 'undefined' && ZC_IMG[k] ? ` style="--bg:url('${ZC_IMG[k]}')"` : ZG_ART.has(k) ? ` style="--bg:url('assets/zone2/${k}.webp?v=${typeof ZG_ART_V !== 'undefined' ? ZG_ART_V : 1}')"` : '';
const zgVehImg = k => zgPic(k, 'veh');

/* ---------- полоска характеристики ---------- */
function zg3Row(ico, name, val, frac, tip, neg) {
  const p = Math.max(0, Math.min(1, frac || 0));
  return `<div class="zg3r k-${ico}${neg ? ' neg' : ''}"${tip ? zgTipA(tip) : ''}>${zg3i(ico)}<span class="n">${name}</span><b>${val}</b><i class="bar"><i style="width:${Math.round(p * 100)}%"></i></i></div>`;
}
/* итог снаряжения: левая колонка рюкзака */
function zg3Stats(K) {
  const st = K.st, V = K.veh, on = V && V.dur > 0;
  const spd = Math.max(-30, Math.min(ZG.spdMax, (st.spd || 0) + (on ? V.spd : 0)));
  const stl = Math.round((st.stealth || 0) + (K.camo ? K.camo.st : 0) + (V ? V.st : 0));
  const prot = Math.min(ZG.stat.prot.cap, (st.prot || 0) + (on ? V.prot || 0 : 0)), load = Math.min(ZG.stat.load.cap, (st.load || 0) + (on ? V.load : 0));
  const n = K.n + (V ? V.n : 0), r = K.r + (V ? V.r : 0);
  const per = Math.round(ZG.over.per * (1 - load / 100) * 10) / 10;
  const pct = x => (x > 0 ? '+' : '') + x + '%';
  let segs = ''; for (let i = 0; i < n; i++) segs += '<i class="g"></i>'; for (let i = 0; i < r; i++) segs += '<i class="r"></i>';
  return `<div class="zg3h">${zg3i('kit')}Параметры</div>
    <div class="zg3rows">
      ${zg3Row('prot', 'Защита', prot + '%', prot / ZG.stat.prot.cap, 'Враги в боях Зоны слабее. Предел ' + ZG.stat.prot.cap + '%. Вне Зоны не действует.')}
      ${zg3Row('fire', 'Огневая мощь', Math.min(ZG.stat.fire.cap, st.fire || 0) + '%', Math.min(ZG.stat.fire.cap, st.fire || 0) / ZG.stat.fire.cap, 'Оружие Зоны: враги в боях Зоны слабее. Предел ' + ZG.stat.fire.cap + '%. Вне Зоны не действует.')}
      ${zg3Row('spd', 'Скорость', pct(spd), (spd + 30) / (ZG.spdMax + 30), 'Скорость по Зоне: снаряжение' + (V ? ' и техника' : '') + '. Предел +' + ZG.spdMax + '%.', spd < 0)}
      ${zg3Row('stealth', 'Скрытность', stl, stl / 80, 'С маскхалатом на подходящей местности. Патрули чаще проходят мимо, засады реже. Перегрузка и шумная техника снижают.', stl < 0)}
      ${zg3Row('anom', 'Защита от аномалий', (st.anom || 0) + '%', (st.anom || 0) / ZG.stat.anom.cap, 'Аномалии и растяжки ранят меньше. Предел ' + ZG.stat.anom.cap + '%.')}
      ${zg3Row('chem', 'Химзащита', (st.chem || 0) + '%', (st.chem || 0) / ZG.stat.chem.cap, 'Радиация, газ, выбросы. Предел ' + ZG.stat.chem.cap + '%.')}
      ${zg3Row('load', 'Разгрузка', load + '%', load / ZG.stat.load.cap, 'Насколько меньше штраф перегрузки. Предел ' + ZG.stat.load.cap + '%.')}
    </div>
    <div class="zg3chips">${[['vis', 'Обзор', '+' + (st.vis || 0) + ' кл.', 'ПНВ: видно дальше.'], ['cache', 'Тайники', (st.cache || 0) + '%', 'Шанс заметить тайник и заброшенный склад.'], ['search', 'Поиск', (st.search || 0) + '%', 'Обыск быстрее, шанс найти ещё вещь.'], ['det', 'Детектор', (st.det || 0) + ' кл.', 'Показывает ловушки вокруг отряда.']].map(([k, n, v, tip]) => `<span class="zg3chip"${zgTipA(tip)}>${zg3i(k)}<span>${n}</span><b>${v}</b></span>`).join('')}</div>
    <div class="zg3load"${zgTipA('Обычные слоты не замедляют. Каждый занятый <span style="color:#ff6a4a">красный</span> слот — +' + per + '% ко времени шага (с учётом разгрузки) и −' + ZG.over.redStealth + ' скрытности.' + (V ? '<br>Из них техника: ' + V.n + ' + ' + V.r : ''))}>
      <div class="h">${zg3i('slots')}<span>Нагрузка</span><b>${n} + ${r}</b></div>
      <div class="sg">${segs}</div>
      <div class="lg"><span><i class="g"></i>Обычные слоты: ${n}</span><span><i class="r"></i>Перегрузочные: ${r}</span></div>
      <div class="ov">Перегрузка: <b>+${per}%</b> ко времени пути за каждый красный слот</div>
    </div>
    ${K.sets.length ? `<div class="zgsets">${K.sets.map(x => `<span class="zgset${x.full ? ' full' : ''}"${zgTipA('<b>«' + ZGSET[x.id].n + '»</b> — ' + ZGSET[x.id].text + '<br>2 части: ' + zgSetB(ZGSET[x.id].b2) + '<br>4 части: ' + zgSetB(ZGSET[x.id].b4))}>«${ZGSET[x.id].n}» ${x.n}/4</span>`).join('')}</div>` : ''}`;
}

/* ---------- РЮКЗАК ---------- */
let zgRt = 'store', zgStoreF = 'all', zgStoreSort = 'slot', zgCtx = null;
const ZG_DOLL = { l: ['nvg', 'camo', 'pack'], r: ['head', 'body', 'legs', 'boots'], x: [] };   // оружие Зоны — широкая ячейка внизу слева
function zg3Slot(G, sl) {
  const it = zgItem(G, G.eq[sl]);
  return `<div class="zg3sl s-${sl}${it ? ' on' : ''}" data-zgdrop="slot:${sl}" data-zgi="${it ? it.id : ''}" style="--qc:${it ? zgQc(it.q) : '#3d372d'}"${it ? zgTipA(zgItemTip(it)) : ` title="${ZG.slotN[sl]} — пусто: перетащите сюда предмет"`}>${it ? zgPic(it.k, sl) : (typeof slotSil === 'function' ? slotSil(sl) : zgSvg(sl, 'empty'))}<small>${ZG.slotN[sl]}</small>${it && it.q ? `<i class="qb">${zgRom(it.q)}</i>` : ''}</div>`;
}
function zg3Doll(G, K) {
  const f = S.fighters[0], L = typeof lookOf === 'function' ? lookOf(f) : {}, sk = typeof wardSk === 'function' ? wardSk(L.ws && WARD.skin[L.ws] ? L.ws : 'base', L.cimg || 'crown_m') : '';
  const w = f.eq && f.eq.weapon && ITEMS[f.eq.weapon.key] ? f.eq.weapon.key : null, V = K.veh;
  const wpn = `<div class="zg3wpn${w ? ' r' + ITEMS[w].tier : ''}"${w ? (typeof itemTip === 'function' ? tipAttr(itemTip(w, f.eq.weapon.plus || 0) + '<br><small>Оружие командира: ✕ — снять в основной рюкзак, надеть — из основного рюкзака</small>') : '') : ' title="Оружие командира — в основном рюкзаке"'}>${w ? '<button class="zg3wx" data-act="unequip" data-slot="weapon" data-fid="' + f.id + '" aria-label="Снять оружие" title="Снять в основной рюкзак">✕</button>' : ''}${w ? weaponIconH(w) : (typeof slotSil === 'function' ? slotSil('weapon') : '<span class="muted">Оружие</span>')}<small>Оружие</small></div>`;
  return `<div class="zg3doll"${zgBg('bg_zone')}>
    ${V ? `<div class="zg3car">${zgVehImg(V.k)}</div>` : ''}
    ${sk ? `<img class="zg3sk" src="${sk}" alt="" draggable="false">` : ''}
    <div class="zg3col l">${ZG_DOLL.l.map(s => zg3Slot(G, s)).join('')}${zg3Slot(G, 'wpn').replace('class="zg3sl ', 'class="zg3sl zg3wsl ')}</div>
    <div class="zg3col r">${ZG_DOLL.r.map(s => zg3Slot(G, s)).join('')}</div>
    <div class="zg3veh">${zg3i('fuel')}<span><small>Техника</small><b>${V ? esc(ZGV[V.k] ? ZGV[V.k].name : V.k) : 'Пешком'}</b></span><button class="btn sm" data-act="zoneTab" data-id="veh">Сменить</button></div>
  </div>`;
}
function zg3Cell(it, worn, G) {
  const D = ZGI[it.k], wk = G.wq.some(j => j.item === it.id);
  return `<div class="zg3c${worn ? ' worn' : ''}${zgCtx && zgCtx.id === it.id ? ' sel' : ''}" data-zgi="${it.id}" style="--qc:${zgQc(it.q)}"${zgTipA(zgItemTip(it) + zg3Cmp(G, it))}>${zgPic(it.k, D.slot)}${it.q ? `<i class="qb">${zgRom(it.q)}</i>` : ''}${worn ? '<i class="zgw">надето</i>' : wk ? '<i class="zgw wk">в работе</i>' : ''}</div>`;
}
/* сравнение с надетым в том же слоте */
function zg3Cmp(G, it) {
  const D = ZGI[it.k], cur = zgItem(G, G.eq[D.slot]); if (!cur || cur.id === it.id) return '';
  const a = zgItemStats(it), b = zgItemStats(cur), keys = [...new Set(Object.keys(a).concat(Object.keys(b)))];
  if (D.slot === 'pack') { const pa = zgPackSlots(it), pb = zgPackSlots(cur); a.n = pa.n; b.n = pb.n; a.r = pa.r; b.r = pb.r; keys.push('n', 'r'); }
  const rows = keys.map(k => { const d = Math.round(((a[k] || 0) - (b[k] || 0)) * 10) / 10; if (!d) return ''; const nm = k === 'n' ? 'Обычные слоты' : k === 'r' ? 'Красные слоты' : ZG.stat[k] ? ZG.stat[k].n : k;
    return `<br><span style="color:${d > 0 ? '#8fe07a' : '#ff7a62'}">${nm} ${d > 0 ? '+' : ''}${d}</span>`; }).join('');
  return rows ? '<hr><small>Сравнение с надетым «' + esc(ZGI[cur.k].name) + '»:</small>' + rows : '<hr><small>Как надетое.</small>';
}
function zg3Right(G) {
  const worn = new Set(Object.values(G.eq));
  const tab = (k, n, c) => `<button class="${zgRt === k ? 'on' : ''}" data-act="zg3Rt" data-id="${k}">${n}${c != null ? ` <i>${c}</i>` : ''}</button>`;
  const mats = Object.keys(ZGM).filter(k => (G.mat[k] || 0) > 0), zc = S.zc || {}, cons = (typeof ZC_ORDER !== 'undefined' ? ZC_ORDER : []).concat(Object.keys(zc).filter(k => typeof ZC_ORDER === 'undefined' || !ZC_ORDER.includes(k))).filter(k => (zc[k] || 0) > 0 && typeof ZCONS !== 'undefined' && ZCONS[k]);
  let body = '';
  if (zgRt === 'store') {
    const SL = ['all'].concat(ZG.slots);
    let list = G.it.filter(it => ZGI[it.k] && (zgStoreF === 'all' || ZGI[it.k].slot === zgStoreF));
    const so = { slot: (a, b) => ZG.slots.indexOf(ZGI[a.k].slot) - ZG.slots.indexOf(ZGI[b.k].slot) || b.q - a.q, q: (a, b) => b.q - a.q || ZGI[b.k].lvl - ZGI[a.k].lvl, lvl: (a, b) => ZGI[b.k].lvl - ZGI[a.k].lvl || b.q - a.q };
    list.sort(so[zgStoreSort] || so.slot);
    body = `<div class="zg3flt"><select data-zgf="f" aria-label="Фильтр">${SL.map(s => `<option value="${s}"${zgStoreF === s ? ' selected' : ''}>${s === 'all' ? 'Все слоты' : ZG.slotN[s]}</option>`).join('')}</select>
      <select data-zgf="s" aria-label="Сортировка">${[['slot', 'По слоту'], ['q', 'По качеству'], ['lvl', 'По уровню']].map(([k, n]) => `<option value="${k}"${zgStoreSort === k ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="zg3grid">${list.map(it => zg3Cell(it, worn.has(it.id), G)).join('')}${Array.from({ length: Math.max(0, 20 - list.length) }, () => '<div class="zg3c empty"></div>').join('')}</div>
      <small class="muted zg3foot">Склад ${G.it.length}/${ZG.store} · перетащите на персонажа, чтобы надеть</small>`;
  } else if (zgRt === 'cons') {
    body = `<div class="zg3grid">${cons.map(k => `<div class="zg3c cons"${zgTipA('<b>' + esc(ZCONS[k].name) + '</b><br>' + esc(ZCONS[k].text || ''))}>${typeof zImg === 'function' ? zImg(k) : ''}<i class="ct">${zc[k]}</i></div>`).join('')}${Array.from({ length: Math.max(0, 12 - cons.length) }, () => '<div class="zg3c empty"></div>').join('')}</div>
      <small class="muted zg3foot">Расходка похода не занимает слоты.</small><button class="btn sm full" data-act="zgSup" data-id="cons">Купить расходку</button>`;
  } else {
    body = `<div class="zg3grid">${mats.map(k => `<div class="zg3c mat${ZGM[k].rare ? ' rare' : ''}"${zgTipA('<b>' + ZGM[k].n + '</b><br>' + ZGM[k].text)}>${zgPic(k)}<i class="ct">${G.mat[k]}</i></div>`).join('')}${Array.from({ length: Math.max(0, 12 - mats.length) }, () => '<div class="zg3c empty"></div>').join('')}</div>
      <small class="muted zg3foot">Материалы и схемы из Зоны — для «Мастерской». Резерв топлива: ${Math.floor(G.fuel)} л.</small>`;
  }
  return `<div class="seg zg3tabs">${tab('store', 'Склад', G.it.length)}${tab('cons', 'Расходка', cons.reduce((a, k) => a + zc[k], 0) || null)}${tab('mat', 'Добыча', mats.length || null)}</div>${body}`;
}
function zg3Kits(G) {
  return `<div class="zg3kits">${[0, 1, 2].map(i => { const k = G.kits[i];
    return `<div class="zg3kit">${k ? `<button class="btn sm" data-act="zg3KitLoad" data-id="${i}" title="Надеть комплект">${esc(k.n)}</button>` : `<span class="muted">Пусто</span>`}<button class="btn dim sm ico" data-act="zg3KitSave" data-id="${i}" title="Сохранить текущее снаряжение и технику как комплект ${i + 1}">💾</button></div>`; }).join('')}</div>`;
}
function zgPackView() {
  const G = zgOf(S), K = zgKit(S), free = zgFree0();
  return `<div class="zg3 pack">
    <section class="zg3p zg3left">${zg3Stats(K)}</section>
    <section class="zg3p zg3mid">${zg3Doll(G, K)}${free ? '' : '<p class="zg3lock">Идёт поход — снаряжение менять нельзя.</p>'}</section>
    <section class="zg3p zg3rgt"${zgRt === 'store' ? ' data-zgdrop="store"' : ''}>${zg3Right(G)}<div class="zg3h sm">Комплекты</div>${zg3Kits(G)}</section>${zg3CtxHtml(G)}
  </div>`;
}
/* меню предмета */
function zg3CtxHtml(G) {
  if (!zgCtx) return '';
  const it = zgItem(G, zgCtx.id); if (!it || !ZGI[it.k]) return '';
  const D = ZGI[it.k], on = Object.values(G.eq).includes(it.id), free = zgFree0(), L = S.fighters[0].lvl, C = zgUpCost(it), busy = G.wq.some(j => j.item === it.id);
  const sell = !(on || (it.k === 'zp_hike' && G.it.filter(x => x.k === 'zp_hike').length <= 1));
  const W = Math.min(window.innerWidth || 1200, 4000), H = Math.min(window.innerHeight || 800, 4000), x = Math.max(8, Math.min(W - 290, zgCtx.x)), y = Math.max(8, Math.min(H - 330, zgCtx.y));
  return `<div class="zg3ctxbg" data-act="zg3CtxOff"></div><div class="zg3ctx" style="--qc:${zgQc(it.q)}">
    <div class="h"><span class="p">${zgPic(it.k, D.slot)}</span><span><b style="color:${zgQc(it.q)}">${esc(D.name)}</b><small>${ZG.slotN[D.slot]} · ${ZG.q[it.q | 0].n.toLowerCase()} · с ${D.lvl} ур.</small></span></div>
    <div class="zgsts">${zgStatLine(zgItemStats(it))}${D.slot === 'pack' ? `<span class="zgst">Слоты ${zgPackSlots(it).n} + <b style="color:#ff6a4a">${zgPackSlots(it).r}</b></span>` : ''}</div>
    ${zg3Cmp(G, it) ? `<div class="cmp">${zg3Cmp(G, it).replace('<hr>', '')}</div>` : ''}
    <div class="acts">
      ${on ? (D.slot === 'pack' ? '<span class="muted">Рюкзак снимается заменой</span>' : `<button class="btn dim sm" data-act="zg3Off" data-id="${D.slot}" ${free ? '' : 'disabled'}>Снять</button>`) : `<button class="btn hot sm" data-act="zg3Equip" data-id="${it.id}" ${free && L >= D.lvl && !busy ? '' : 'disabled'}>${L < D.lvl ? 'С ' + D.lvl + ' ур.' : busy ? 'В мастерской' : 'Надеть'}</button>`}
      ${C ? `<button class="btn sm" data-act="zgTab" data-id="work" data-sel="i:${it.id}">Улучшить<small>до «${ZG.q[C.to].s}»</small></button>` : ''}
      ${sell ? (armed === 'zgs' + it.id ? `<button class="btn hot sm" data-act="zgSell" data-id="${it.id}">Точно продать?<small>+${zpT(Math.floor(zpPs(D.price || 20000) * ZG.sell * ZG.q[it.q | 0].m))}</small></button>` : `<button class="btn dim sm" data-act="arm" data-id="zgs${it.id}" ${free && !busy ? '' : 'disabled'}>Продать</button>`) : ''}
    </div></div>`;
}

/* ---------- ГАРАЖ ---------- */
let zgGar = null, zgShopOpen = false, zgModSel = null;
const zgRank = v => Math.min(5, 1 + Math.floor(ZVM_KEYS.reduce((a, m) => a + zgModL(v, m), 0) / 6));   // ранг техники I…V по сумме уровней модулей
function zg3VehStatsHtml(v) {
  const VS = zgVehStats(v), pct = x => (x > 0 ? '+' : '') + x + '%';
  let segs = ''; for (let i = 0; i < VS.n; i++) segs += '<i class="g"></i>'; for (let i = 0; i < VS.r; i++) segs += '<i class="r"></i>';
  return `<div class="zg3h">Характеристики</div><div class="zg3rows">
    ${zg3Row('spd', 'Скорость', pct(VS.spd), VS.spd / 40, 'Прибавка к скорости отряда.' + (VS.wheel ? ' Колёса на трудной местности сохраняют ' + VS.hard + '% (подвеска).' : ''))}
    ${VS.winter ? zg3Row('winter', 'Зимой', pct(VS.winter), VS.winter / 50, 'Скорость на снегу и льду вместо обычной.') : ''}
    ${zg3Row('prot', 'Защита', pct(VS.prot), VS.prot / 12, 'Враги в боях Зоны слабее (вместе со снаряжением — до ' + ZG.stat.prot.cap + '%).')}
    ${zg3Row('stealth', 'Скрытность', VS.st, Math.min(1, -VS.st / 30), 'Шум техники: патрули замечают чаще.', true)}
    ${zg3Row('load', 'Разгрузка', pct(VS.load), VS.load / 30, 'Перегрузка ощущается меньше.')}
    ${zg3Row('fuel', 'Расход топлива', Math.round(VS.fuel * 100) / 100 + ' л/шаг', VS.fuel / 0.5, 'Без топлива технику толкают — медленнее.', VS.fuel > 0.25)}
    ${zg3Row('tank', 'Запас топлива', VS.tank + ' л', VS.tank / 200, 'Объём бака (модуль «Топливный бак»).')}
    ${zg3Row('dur', 'Прочность', Math.round(v.dur) + ' / ' + VS.dur, v.dur / VS.dur, 'Изнашивается от бездорожья, мин, аномалий и засад. На нуле — едет медленнее, слоты остаются.', v.dur < VS.dur * 0.3)}
    ${VS.cache || VS.search || VS.det ? zg3Row('det', 'Сканер', [VS.cache ? 'тайники +' + VS.cache + '%' : '', VS.search ? 'поиск +' + VS.search + '%' : '', VS.det ? 'детектор +' + VS.det : ''].filter(Boolean).join(', '), zgModL(v, 'scan') / 4, 'Модуль «Сканер».') : ''}
  </div>
  <div class="zg3cap gs"${zgTipA('Слоты техники добавляются к рюкзаку в походе. <span style="color:#ff6a4a">Красные</span> — перегрузка: каждый занятый +' + ZG.over.per + '% ко времени шага.')}><div class="zg3caph">${zg3i('slots')}<span>Грузовые слоты:</span><b>${VS.n}<em>+${VS.r}</em></b></div><div class="zg3box">${segs}</div></div>`;
}
function zgVehView() {
  const G = zgOf(S), free = zgFree0();
  if (!zgGar || !zgVeh(G, zgGar)) zgGar = G.vc || (G.veh[0] && G.veh[0].id) || null;
  const v = zgGar ? zgVeh(G, zgGar) : null, own = G.veh.filter(x => ZGV[x.k]);
  const short = n => n.replace(/^[^«]*«/, '').replace(/»$/, '');
  const list = own.map(x => { const V = ZGV[x.k], rk = zgRank(x), busy = G.wq.some(j => j.item === x.id);
    return `<button class="zg3vl${x.id === zgGar ? ' sel' : ''}${G.vc === x.id ? ' on' : ''}" data-act="zg3Gar" data-id="${x.id}"><span class="p">${zgVehImg(x.k)}</span><span class="t"><b>${esc(short(V.name))}${G.vc === x.id ? ' <i class="ok">✓</i>' : ''}${V.winter ? ' <i class="sn">❄</i>' : ''}</b><small lang="ru">${busy ? 'в мастерской' : esc(V.cls)}</small><i class="lv">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= rk ? 'on' : ''}"></i>`).join('')}</i></span></button>`; }).join('');
  const listHtml = `<div class="zg3h">Мой гараж <small>(${own.length}/6)</small><button class="btn sm ico hot" data-act="zg3Shop" title="Магазин техники">＋</button></div>
    <div class="zg3vls">${list}${Array.from({ length: Math.max(0, 6 - own.length) }, () => `<button class="zg3vl empty" data-act="zg3Shop"><span class="p">＋</span><span class="t"><b>Свободное место</b><small>Магазин техники</small></span></button>`).join('')}</div>
    <div class="zg3fuelres">${zg3i('fuel')}<span>Резерв канистр: <b>${Math.floor(G.fuel)} л</b></span></div>`;
  if (!v) return `<div class="zg3 gar"><section class="zg3p zg3list">${listHtml}</section>
    <section class="zg3p zg3mid"><div class="zg3stage"${zgBg('bg_garage')}><div class="zg3empty"><b>Здесь будет ваша техника</b><small class="muted">Пешком тоже можно, но с техникой — быстрее и больше слотов.</small><button class="btn hot" data-act="zg3Shop">Магазин техники</button></div></div></section>
    <section class="zg3p zg3stat"><div class="zg3h">Характеристики</div><p class="muted zg3txt">Выберите технику в магазине.</p></section>${zgShopOpen ? zg3ShopPop(G) : ''}</div>`;
  const V = ZGV[v.k], VS = zgVehStats(v), busy = G.wq.some(j => j.item === v.id), sel = G.vc === v.id, rk = zgRank(v);
  const miss = Math.ceil(VS.dur - v.dur), rcr = miss > 0 ? zpPs(Math.round(miss * ZG.veh.repairCr)) : 0, rme = Math.ceil(miss * ZG.veh.repairMech);
  const need = Math.max(0, VS.tank - v.fuel), fbuy = Math.max(0, need - (G.fuel || 0)), fcost = fbuy > 0.01 ? Math.ceil(fbuy / ZG.fuel.can) : 0;
  const i0 = own.indexOf(v), prev = own.length > 1 ? own[(i0 - 1 + own.length) % own.length].id : '', next = own.length > 1 ? own[(i0 + 1) % own.length].id : '';
  const mods = ZVM_KEYS.map(m => { const q = zgModL(v, m); return `<button class="zg3mod${zgModSel === m ? ' sel' : ''}" data-act="zg3Mod" data-id="${m}" style="--qc:${zgQc(q)}"${zgTipA('<b>' + zgModN(v, m) + '</b> · ' + ZG.q[q].n.toLowerCase() + '<br>' + ZVM[m].text)}><span class="sq">${zgPic(zgModPic(v, m), 'veh')}</span><small>${zgModN(v, m)}</small></button>`; }).join('');
  let modPop = '';
  if (zgModSel && ZVM[zgModSel]) { const m = zgModSel, q = zgModL(v, m), C = zgModCost(v, m), nx = C ? zgVehStats(Object.assign({}, v, { mods: Object.assign({}, v.mods, { [m]: C.to }) })) : null;
    const diff = nx ? ['spd', 'winter', 'prot', 'st', 'load', 'fuel', 'tank', 'dur', 'n', 'r', 'hard', 'cache', 'search', 'det'].filter(k => nx[k] !== VS[k]).map(k => { const d = Math.round((nx[k] - VS[k]) * 100) / 100, good = k === 'fuel' ? d < 0 : d > 0;
      return `<span class="${good ? 'up' : 'dn'}">${{ spd: 'Скорость', winter: 'Зимой', prot: 'Защита', st: 'Скрытность', load: 'Разгрузка', fuel: 'Расход', tank: 'Бак', dur: 'Прочность', n: 'Обычные слоты', r: 'Красные слоты', hard: 'Бездорожье', cache: 'Тайники', search: 'Поиск', det: 'Детектор' }[k]} ${d > 0 ? '+' : ''}${d}</span>`; }).join('') : '';
    modPop = `<div class="zg3modi" style="--qc:${zgQc(q)}"><div class="h"><b>${zgModN(v, m)}</b> <span style="color:${zgQc(q)}">${ZG.q[q].n}</span>${C ? ` → <span style="color:${zgQc(C.to)}">${ZG.q[C.to].n}</span>` : ' · максимум'}</div><div class="d">${diff || `<span class="muted">${esc(ZVM[m].text)}</span>`}</div>${C ? `<button class="btn sm hot" data-act="zgTab" data-id="work" data-sel="m:${v.id}:${m}">${zgDur(C.ms)} →</button>` : ''}</div>`; }
  const bSel = sel ? `<button class="btn sm ok" data-act="zgVehSet" data-id="" ${free ? '' : 'disabled'} title="Нажмите, чтобы идти пешком">✓ Выбрана</button>` : `<button class="btn sm hot" data-act="zgVehSet" data-id="${v.id}" ${free && !busy ? '' : 'disabled'}>${busy ? 'В мастерской' : 'Выбрать'}</button>`;
  const bMod = `<button class="btn sm hot2" data-act="zgTab" data-id="work" data-sel="m:${v.id}:${zgModSel || (ZVM_KEYS.find(m => zgModL(v, m) < 4) || 'eng')}">${zg3i('kit')}Модернизация</button>`;
  const bFuel = `<button class="btn sm" data-act="zg3Fuel" data-id="${v.id}" ${free && !busy && need > 0.01 && zpHave() >= fcost ? '' : 'disabled'}${zgTipA('Сначала из резерва канистр (' + Math.floor(G.fuel) + ' л), недостающее — 1 Р-осколок за ' + ZG.fuel.can + ' л.')}>Заправить<small>${need <= 0.01 ? 'полный' : fcost ? fcost + ' оск.' : 'из резерва'}</small></button>`;
  const bRep = `<button class="btn sm" data-act="zgRepair" data-id="${v.id}" ${free && !busy && miss > 0 && zpHave() >= rcr && (G.mat.zm_mech || 0) >= rme ? '' : 'disabled'}${zgTipA(miss > 0 ? 'Ремонт: ' + rcr + ' Р-оск. и ' + rme + ' мех.' : 'Техника исправна')}>Ремонт<small>${miss > 0 ? rcr + ' оск. · ' + rme + ' мех.' : 'исправна'}</small></button>`;
  const mid = `<div class="zg3stage"${zgBg('bg_garage')}>
      <div class="zg3vhead"><span class="zg3emb">${zgPic('ic_garage', 'veh')}</span><span class="t"><b>${esc(short(V.name))}</b><small>${esc(V.cls)} · ${esc(V.text)}</small></span>
      <span class="zg3hb">${bSel}${bMod}</span><span class="zg3rank" style="--rc:${zgQc(rk - 1)}"${zgTipA('Ранг техники растёт с уровнями модулей (сумма уровней всех 7 модулей).')}><b>${zgRom(rk - 1)}</b><small>Ранг техники</small></span></div>
      ${busy ? '<i class="zg3busy">в мастерской</i>' : ''}
      <div class="zg3big">${zgVehImg(v.k)}</div>
      ${prev ? `<button class="zg3arr l" data-act="zg3Gar" data-id="${prev}" aria-label="Предыдущая">‹</button><button class="zg3arr r" data-act="zg3Gar" data-id="${next}" aria-label="Следующая">›</button>` : ''}
      ${modPop}
      <div class="zg3bars"><span${zgTipA('Прочность техники')}>${zg3i('dur')}<em>${Math.round(v.dur)} / ${VS.dur}</em><i class="bar"><i style="width:${Math.round(v.dur / VS.dur * 100)}%" class="${v.dur < VS.dur * 0.3 ? 'low' : ''}"></i></i>${bRep}</span><span${zgTipA('Топливо в баке')}>${zg3i('fuel')}<em>${Math.floor(v.fuel)} / ${VS.tank} л</em><i class="bar f"><i style="width:${Math.round(v.fuel / VS.tank * 100)}%"></i></i>${bFuel}</span></div>
    </div>
    <div class="zg3mods"><div>${mods}</div></div>`;
  return `<div class="zg3 gar">
    <section class="zg3p zg3list">${listHtml}</section>
    <section class="zg3p zg3mid">${mid}</section>
    <section class="zg3p zg3stat">${zg3VehStatsHtml(v)}</section>
    ${zgShopOpen ? zg3ShopPop(G) : ''}
  </div>`;
}
/* магазин техники — компактное окно */
function zg3ShopRows(G) {
  const L = S.fighters[0].lvl, free = zgFree0();
  return Object.keys(ZGV).map(k => { const V = ZGV[k], have = G.veh.some(v => v.k === k), lock = L < V.lvl, ny = V.ny && !NY_SCALE.on, R = ZGR[k];
    let btn = '';
    if (have) btn = '<span class="zg3have">в гараже</span>';
    else if (V.sup) { const ok = supLvC() >= V.sup; btn = `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="sup" ${!ok || !free || G.veh.length >= 6 ? 'disabled' : ''}>${ok ? 'Получить' : '🔒 Boosty'}<small>«${SUP[V.sup]}»</small></button>`; }
    else if (V.craft) btn = `<button class="btn sm" data-act="zgTab" data-id="work" data-sel="r:${k}">Собрать<small>${R ? Object.entries(R.need).filter(([m]) => /^zs_/.test(m)).map(([m, n]) => 'схемы ' + zgMatN(G, m) + '/' + n).join('') : ''}</small></button>`;
    else { if (V.price) btn += `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="c" ${lock || !free || (S.pc || 0) < zpPc(V.price) || G.veh.length >= 6 ? 'disabled' : ''}>${lock ? 'С ' + V.lvl + ' ур.' : 'Купить'}<small>${zpCT(zpPc(V.price))}</small></button>`;
      if (V.nx) btn += `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="nx" ${lock || !free || (S.nx || 0) < V.nx || G.veh.length >= 6 ? 'disabled' : ''}>Nexus<small>${V.nx}</small></button>`;
      if (V.flk) btn += `<button class="btn sm" data-act="zgVehBuy" data-id="${k}" data-cur="flk" ${lock || !free || ny || (S.flk || 0) < V.flk || G.veh.length >= 6 ? 'disabled' : ''}>Снежинки<small>${ny ? 'в сезон' : V.flk + ' ❄'}</small></button>`; }
    return `<div class="zg3sr${have ? ' have' : ''}"><span class="p">${zgVehImg(k)}</span><span class="t"><b>${esc(V.name)}</b><small>${esc(V.cls)} · с ${V.lvl} ур.${V.craft ? ' · сборка по схеме' : ''}${V.ny ? ' · сезонная' : ''}${V.sup ? ' · <b style="color:#ffb347">эксклюзив Boosty</b>' : ''}</small>
      <span class="zgsts"><span class="zgst">Слоты ${V.n}+<b style="color:#ff6a4a">${V.r}</b></span><span class="zgst">${V.winter ? 'Зимой +' + V.winter : 'Скорость +' + V.spd}%</span>${V.prot ? `<span class="zgst">Защита +${V.prot}%</span>` : ''}<span class="zgst neg">Скрытность ${V.st}</span><span class="zgst">${V.fuel} л/шаг · бак ${V.tank}</span></span></span><span class="b">${btn}</span></div>`; }).join('');
}
function zg3ShopPop(G) {
  return `<div class="zg3modal"><div class="zg3mbg" data-act="zg3ShopOff"></div><div class="zg3shop"><h3>Магазин техники <button class="btn dim sm" data-act="zg3ShopOff">✕</button></h3>
    <p class="muted zg3txt">Купленная техника встаёт в гараж (до 6 мест). «Скорпион», «Титан» и «Полярный экспресс» собираются в «Мастерской» по схемам из Зоны.</p>
    <div class="zg3srs">${zg3ShopRows(G)}</div></div></div>`;
}
function zgVehShop() {
  const G = zgOf(S);
  return `<p class="muted zgnote">Техника добавляет слоты, ускоряет и облегчает перегрузку, но шумит и тратит топливо. Купленная встаёт в «Гараж».</p>${zgFuelBox()}<div class="zg3srs">${zg3ShopRows(G)}</div>`;
}
function zgFuelBox() {
  const G = zgOf(S), free = zgFree0(), canBuy = Math.floor((ZG.fuel.max - G.fuel) / ZG.fuel.can);
  return `<div class="zgfuel"><span>${zg3i('fuel')} Резерв канистр: <b>${Math.floor(G.fuel)} л</b> из ${ZG.fuel.max} · заправка машин — в «Гараже»</span>${canBuy > 0 ? `<button class="btn sm" data-act="zgFuel" data-id="1" ${free && S.credits >= ZG.fuel.price ? '' : 'disabled'}>Канистра +${ZG.fuel.can} л<small>${fmt(ZG.fuel.price)} кр</small></button>${canBuy >= 4 ? `<button class="btn sm" data-act="zgFuel" data-id="4" ${free && S.credits >= ZG.fuel.price * 4 ? '' : 'disabled'}>×4<small>${fmt(ZG.fuel.price * 4)} кр</small></button>` : ''}` : '<small class="muted">резерв полон</small>'}</div>`;
}

/* ---------- СНАБЖЕНИЕ: единый магазин (2026-12-09) — расходка, снаряжение, транспорт одной лентой ---------- */
zgSupSub = 'all';
function zg3VehBtn(k, G) {
  const V = ZGV[k], L = S.fighters[0].lvl, free = zgFree0(), lock = L < V.lvl, ny = V.ny && !NY_SCALE.on, Rr = ZGR[k], full = G.veh.length >= 6;
  if (G.veh.some(v => v.k === k)) return '<span class="zg3have">в гараже</span>';
  if (V.sup) { const ok = supLvC() >= V.sup; return `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="sup" ${!ok || !free || full ? 'disabled' : ''}>${ok ? 'Получить' : '🔒 Boosty'}<small>«${SUP[V.sup]}»</small></button>`; }
  if (V.craft) return `<button class="btn sm" data-act="zgTab" data-id="work" data-sel="r:${k}">Собрать<small>${Rr ? Object.entries(Rr.need).filter(([m]) => /^zs_/.test(m)).map(([m, n]) => 'схемы ' + zgMatN(G, m) + '/' + n).join('') : 'в мастерской'}</small></button>`;
  let b = '';
  if (V.price) b += `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="c" ${lock || !free || (S.pc || 0) < zpPc(V.price) || full ? 'disabled' : ''}>${lock ? 'С ' + V.lvl + ' ур.' : 'Купить'}<small>${zpCT(zpPc(V.price))}</small></button>`;
  if (V.nx) b += `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="nx" ${lock || !free || (S.nx || 0) < V.nx || full ? 'disabled' : ''}>Nexus<small>${V.nx}</small></button>`;
  if (V.flk) b += `<button class="btn sm" data-act="zgVehBuy" data-id="${k}" data-cur="flk" ${lock || !free || ny || (S.flk || 0) < V.flk || full ? 'disabled' : ''}>Снежинки<small>${ny ? 'в сезон' : V.flk + ' ❄'}</small></button>`;
  return b;
}
// одна карточка: картинка, название, строка-описание, характеристики, кнопки
const zgUCard = (o) => `<article class="zgu ${o.cat}${o.cls ? ' ' + o.cls : ''}"><span class="zgu-p" style="--qc:${o.qc || '#5a4e3c'}"${o.tip ? zgTipA(o.tip) : ''}>${o.pic}${o.badge != null ? `<i class="zgu-n">${o.badge}</i>` : ''}</span>
  <div class="zgu-t"><b>${o.name}</b><small><em class="zgu-c">${o.catN}</em>${o.meta ? ' · ' + o.meta : ''}</small>${o.text ? `<p>${o.text}</p>` : ''}${o.stats ? `<div class="zgsts">${o.stats}</div>` : ''}</div>
  <div class="zgu-b">${o.btn}</div></article>`;
function zgShopView() {
  const G = zgOf(S), L = S.fighters[0].lvl, free = zgFree0(), zc = S.zc || {}, f = zgSupSub, cards = [];
  if (f === 'all' || f === 'cons') for (const k of ZC_ORDER) { const d = ZCONS[k], n = zc[k] || 0, pr = zcPrice(k, L), full = n >= d.max;
    cards.push(zgUCard({ cat: 'cons', catN: 'Расходка', name: esc(d.name), pic: zImg(k), badge: n, qc: '#4f7a3a', text: esc(d.text), meta: 'в запасе ' + n + ' из ' + d.max + (d.passive ? ' · срабатывает сам' : '') + (d.ny ? ' · только «Полярная ночь»' : ''),
      btn: `${full ? '' : `<input type="number" class="zqty" id="zq-${k}" min="1" max="${Math.min(10, d.max - n)}" value="1" aria-label="Сколько купить">`}<button class="btn ${full ? 'dim' : 'hot'} sm" data-act="zcBuy" data-id="${k}" ${full || !free || zpHave() < zpPs(pr) ? 'disabled' : ''}>${full ? 'Полный запас' : 'Купить'}<small>${zpT(zpPs(pr))} / шт.</small></button>` })); }
  if (f === 'all' || f === 'gear') for (const k of Object.keys(ZGI).filter(k => ZGI[k].price > 0 && (f !== 'gear' || zgShopSlot === 'all' || ZGI[k].slot === zgShopSlot)).sort((a, b) => ZGI[a].lvl - ZGI[b].lvl)) {
    const D = ZGI[k], lock = L < D.lvl, have = G.it.some(x => x.k === k);
    cards.push(zgUCard({ cat: 'gear', cls: lock ? 'lock' : '', catN: ZG.slotN[D.slot], name: esc(D.name), pic: zgPic(k, D.slot), qc: zgQc(0), tip: zgItemTip({ k, q: 0 }), meta: (D.set ? '«' + ZGSET[D.set].n + '»' : 'снаряжение') + (have ? ' · <b class="zgu-have">есть</b>' : ''),
      stats: zgStatLine(D.st) + (D.slot === 'pack' ? `<span class="zgst">Слоты ${D.n} + <b style="color:#ff6a4a">${D.r}</b></span>` : ''),
      btn: `<button class="btn ${lock ? 'dim' : 'hot'} sm" data-act="zgBuy" data-id="${k}" ${lock || !free || zpHave() < zpPs(D.price) ? 'disabled' : ''}>${lock ? 'С ' + D.lvl + ' ур.' : 'Купить'}<small>${zpT(zpPs(D.price))}</small></button>` })); }
  if (f === 'all' || f === 'veh') {
    const canBuy = Math.floor((ZG.fuel.max - G.fuel) / ZG.fuel.can);
    cards.push(zgUCard({ cat: 'veh', catN: 'Топливо', name: 'Канистры', pic: zg3i('fuel', 'zgu-ico'), qc: '#8a6a1a', badge: Math.floor(G.fuel) + ' л', meta: 'резерв ' + Math.floor(G.fuel) + ' из ' + ZG.fuel.max + ' л', text: 'Запас топлива для техники. Заправка машин — в «Гараже».',
      btn: canBuy > 0 ? `<button class="btn hot sm" data-act="zgFuel" data-id="1" ${free && zpHave() >= 1 ? '' : 'disabled'}>+${ZG.fuel.can} л<small>${zpT(1)}</small></button>${canBuy >= 4 ? `<button class="btn sm" data-act="zgFuel" data-id="4" ${free && zpHave() >= 4 ? '' : 'disabled'}>+${ZG.fuel.can * 4} л<small>${zpT(4)}</small></button>` : ''}` : '<span class="zg3have">полный запас</span>' }));
    for (const k of Object.keys(ZGV)) { const V = ZGV[k];
      cards.push(zgUCard({ cat: 'veh', cls: 'vh' + (G.veh.some(v => v.k === k) ? ' have' : ''), catN: 'Транспорт', name: esc(V.name), pic: zgVehImg(k), meta: esc(V.cls) + ' · с ' + V.lvl + ' ур.' + (V.craft ? ' · сборка по схеме' : '') + (V.ny ? ' · сезонная' : '') + (V.sup ? ' · <b style="color:#ffb347">эксклюзив Boosty</b>' : ''),
        stats: `<span class="zgst">Слоты ${V.n}+<b style="color:#ff6a4a">${V.r}</b></span><span class="zgst">${V.winter ? 'Зимой +' + V.winter : 'Скорость +' + V.spd}%</span>${V.prot ? `<span class="zgst">Защита +${V.prot}%</span>` : ''}<span class="zgst neg">Скрытность ${V.st}</span><span class="zgst">${V.fuel} л/шаг · бак ${V.tank}</span>`,
        btn: zg3VehBtn(k, G) })); } }
  const tabs = [['all', 'Всё'], ['cons', 'Расходка'], ['gear', 'Снаряжение'], ['veh', 'Транспорт']].map(([k, n]) => `<button class="${f === k ? 'on' : ''}" data-act="zgSup" data-id="${k}">${n}</button>`).join('');
  const sub = f === 'gear' ? `<div class="seg zgseg zgusub">${['all'].concat(ZG.slots).map(s => `<button class="${zgShopSlot === s ? 'on' : ''}" data-act="zgShop" data-id="${s}">${s === 'all' ? 'Всё' : ZG.slotN[s]}</button>`).join('')}</div>` : '';
  return `<div class="panel zguide zgustore"><div class="zgu-h"><h2 class="pt">Снабжение — магазин Зоны</h2><div class="seg zgseg zgsup">${tabs}</div><span class="zgu-cash" title="Р-осколки (в рюкзаке и его ящиках) и Р-кристаллы">${zpT(zpHave())} ${zpCT(S.pc || 0)}</span></div>${sub}
    <p class="muted zgnote">В Зоне платят Р-валютой: всё — за Р-осколки из рюкзака, техника — за Р-кристаллы. Осколки дают за каждую удачную эвакуацию (+${ZP.extract}), сектор Z06, «Состав Р» и «Битву сильнейших». Купленное работает только в Зоне: расходка — в запас похода, снаряжение — на склад «Рюкзака», техника — в «Гараж».${free ? '' : ' <b>Сейчас идёт поход — покупки после возвращения.</b>'}</p>
    <div class="zgus">${cards.join('') || '<p class="muted">Здесь пока ничего.</p>'}</div></div>`;
}

/* ---------- МАСТЕРСКАЯ ---------- */
let zgWorkTab = 'gear';
function zg3NeedList(G, need, cr) {
  return `<div class="zg3need">${Object.entries(need).map(([k, n]) => { const h = zgMatN(G, k); return `<div class="${h >= n ? 'ok' : 'no'}"${zgTipA('<b>' + ZGM[k].n + '</b><br>' + ZGM[k].text)}><span class="p">${zgPic(k)}</span><span>${esc(ZGM[k].n)}</span><b>${h}/${n}</b></div>`; }).join('')}<div class="${zpHave() >= zpPs(cr) ? 'ok' : 'no'}"><span class="p">${zpI}</span><span>Р-осколки</span><b>${zpHave()}/${zpPs(cr)}</b></div></div>`;
}
function zgWorkView() {
  const G = zgOf(S), now = Date.now(), free = zgFree0(), full = G.wq.length >= ZG.jobs.max;
  let ws = zgWorkSel || ''; if (/^g/.test(ws)) ws = 'i:' + ws;   // старые ссылки
  if (/^r:/.test(ws) && zgWorkTab !== 'craft') zgWorkTab = 'craft'; else if (/^m:/.test(ws) && zgWorkTab !== 'veh') zgWorkTab = 'veh'; else if (/^i:/.test(ws) && zgWorkTab !== 'gear') zgWorkTab = 'gear';
  const tab = (k, n) => `<button class="${zgWorkTab === k ? 'on' : ''}" data-act="zg3WTab" data-id="${k}">${n}</button>`;
  if (!ws) {   // ничего не выбрано — первый подходящий
    if (zgWorkTab === 'gear') { const f = G.it.filter(it => ZGI[it.k] && it.q < 4).sort((a, b) => b.q - a.q)[0]; if (f) ws = 'i:' + f.id; }
    else if (zgWorkTab === 'veh') { const v = G.veh.find(x => ZGV[x.k]); if (v) ws = 'm:' + v.id + ':' + (ZVM_KEYS.find(m => zgModL(v, m) < 4) || 'eng'); }
    else ws = 'r:' + Object.keys(ZGR)[0];
  }
  let list = '';
  if (zgWorkTab === 'gear') list = G.it.filter(it => ZGI[it.k]).sort((a, b) => b.q - a.q || ZG.slots.indexOf(ZGI[a.k].slot) - ZG.slots.indexOf(ZGI[b.k].slot)).map(it => { const D = ZGI[it.k], wk = G.wq.some(j => j.item === it.id);
    return `<button class="zg3wl${ws === 'i:' + it.id ? ' sel' : ''}" data-act="zgWork" data-id="i:${it.id}" style="--qc:${zgQc(it.q)}"><span class="p">${zgPic(it.k, D.slot)}</span><span class="t"><b>${esc(D.name)}</b><small style="color:${zgQc(it.q)}">${ZG.q[it.q | 0].n}${wk ? ' · в работе' : it.q >= 4 ? ' · максимум' : ''}</small></span></button>`; }).join('') || '<p class="muted zg3txt">Нет предметов.</p>';
  else if (zgWorkTab === 'veh') list = G.veh.filter(v => ZGV[v.k]).map(v => `<div class="zg3wv"><b>${esc(ZGV[v.k].name)}</b>${ZVM_KEYS.map(m => { const q = zgModL(v, m); return `<button class="zg3wl sm${ws === 'm:' + v.id + ':' + m ? ' sel' : ''}" data-act="zgWork" data-id="m:${v.id}:${m}" style="--qc:${zgQc(q)}"><span class="p">${zgPic(zgModPic(v, m), 'veh')}</span><span class="t"><b>${zgModN(v, m)}</b><small style="color:${zgQc(q)}">${ZG.q[q].n}</small></span></button>`; }).join('')}</div>`).join('') || '<p class="muted zg3txt">Гараж пуст.</p>';
  else list = Object.keys(ZGR).map(k => { const R = ZGR[k]; return `<button class="zg3wl${ws === 'r:' + k ? ' sel' : ''}" data-act="zgWork" data-id="r:${k}"><span class="p">${zgPic(k, ZGV[k] ? 'veh' : 'camo')}</span><span class="t"><b>${esc(R.n)}</b><small>${Object.entries(R.need).filter(([m]) => /^zs_/.test(m)).map(([m, n]) => 'схемы ' + zgMatN(G, m) + '/' + n).join(', ')}</small></span></button>`; }).join('');
  // центр и правая колонка
  let pic = '', title = '', sub = '', btn = '', right = '';
  const cmpRows = (a, b, names, lowGood) => Object.keys(names).filter(k => (a[k] || 0) !== (b[k] || 0) || a[k]).map(k => { const x = a[k] || 0, y = b[k] || 0, d = Math.round((y - x) * 1000) / 1000;
    return `<div class="zg3cmp1"><span>${names[k]}</span><b>${Math.round(x * 100) / 100}</b><i>→</i><b class="${!d ? '' : (lowGood || []).includes(k) ? (d < 0 ? 'up' : 'dn') : d > 0 ? 'up' : 'dn'}">${Math.round(y * 100) / 100}</b></div>`; }).join('');
  if (/^i:/.test(ws) && zgItem(G, ws.slice(2))) {
    const it = zgItem(G, ws.slice(2)), D = ZGI[it.k], C = zgUpCost(it), busy = G.wq.some(j => j.item === it.id);
    pic = zgPic(it.k, D.slot); title = D.name; sub = `<span style="color:${zgQc(it.q)}">${ZG.q[it.q | 0].n}</span>${C ? ` → <b style="color:${zgQc(C.to)}">${ZG.q[C.to].n}</b> · ${zgDur(C.ms)}` : ' · максимальное качество'}`;
    if (C) { const a = zgItemStats(it), b = zgItemStats({ k: it.k, q: C.to }), names = {}; for (const k of new Set(Object.keys(a).concat(Object.keys(b)))) names[k] = ZG.stat[k] ? ZG.stat[k].n : k;
      if (D.slot === 'pack') { a.n = zgPackSlots(it).n; b.n = zgPackSlots({ k: it.k, q: C.to }).n; names.n = 'Обычные слоты'; }
      right = `<div class="zg3h sm">Нужно</div>${zg3NeedList(G, C.need, C.cr)}<div class="zg3h sm">После улучшения</div><div class="zg3cmp">${cmpRows(a, b, names)}</div>${zgPri(D).length ? `<p class="muted zg3txt">Растёт назначение предмета (${zgPri(D).map(k => ZG.stat[k].n.toLowerCase()).join(', ')}); остальное — слабее, минусы не уменьшаются.</p>` : ''}${C.to === 4 ? '<p class="banner zg3txt">Легендарное: редкие схемы и кристаллы — только из опасных секторов и у боссов.</p>' : ''}`;
      btn = `<button class="btn hot" data-act="zgUp" data-id="${it.id}" ${!free || busy || full || !zgMatHave(G, C.need) || zpHave() < zpPs(C.cr) ? 'disabled' : ''}>${busy ? 'Уже в работе' : full ? 'Очередь заполнена' : 'Улучшить'}</button>`; }
    else right = '<p class="muted zg3txt">Это уже легендарное качество.</p>';
  } else if (/^m:/.test(ws)) {
    const [, vid, m] = ws.split(':'), v = zgVeh(G, vid);
    if (v && ZVM[m]) { const q = zgModL(v, m), C = zgModCost(v, m), busy = G.wq.some(j => j.item === v.id), a = zgVehStats(v);
      pic = zgPic(zgModPic(v, m), 'veh'); title = zgModN(v, m) + ' · ' + ZGV[v.k].name; sub = `<span style="color:${zgQc(q)}">${ZG.q[q].n}</span>${C ? ` → <b style="color:${zgQc(C.to)}">${ZG.q[C.to].n}</b> · ${zgDur(C.ms)}` : ' · максимум'}`;
      if (C) { const b = zgVehStats(Object.assign({}, v, { mods: Object.assign({}, v.mods, { [m]: C.to }) }));
        const names = { spd: 'Скорость', winter: 'Зимой', prot: 'Защита', st: 'Скрытность', load: 'Разгрузка', fuel: 'Расход, л/шаг', tank: 'Бак, л', dur: 'Прочность', n: 'Обычные слоты', r: 'Красные слоты', hard: 'Бездорожье, %', cache: 'Тайники', search: 'Поиск', det: 'Детектор' };
        const nm = {}; for (const k in names) if (a[k] !== b[k]) nm[k] = names[k];
        right = `<div class="zg3h sm">Нужно</div>${zg3NeedList(G, C.need, C.cr)}<div class="zg3h sm">После модернизации</div><div class="zg3cmp">${cmpRows(a, b, nm, ['fuel'])}</div><p class="muted zg3txt">${esc(ZVM[m].text)} На время работы машина в мастерской.</p>${C.to === 4 ? '<p class="banner zg3txt">Легендарный модуль: редкие схемы, кристаллы и 2 суток.</p>' : ''}`;
        btn = `<button class="btn hot" data-act="zg3ModUp" data-id="${v.id}" data-m="${m}" ${!free || busy || full || !zgMatHave(G, C.need) || zpHave() < zpPs(C.cr) ? 'disabled' : ''}>${busy ? 'Машина в работе' : full ? 'Очередь заполнена' : 'Модернизировать'}</button>`; }
      else right = '<p class="muted zg3txt">Модуль уже легендарный.</p>'; }
  } else if (/^r:/.test(ws) && ZGR[ws.slice(2)]) {
    const k = ws.slice(2), R = ZGR[k], V = ZGV[k], have = V && G.veh.some(v => v.k === k);
    pic = zgPic(k, V ? 'veh' : 'camo'); title = 'Сборка: ' + R.n; sub = (V ? esc(V.cls) + ' · ' : ZG.q[R.q].n.toLowerCase() + ' качество · ') + zgDur(R.min * 60000);
    right = `<div class="zg3h sm">Нужно</div>${zg3NeedList(G, R.need, R.cr)}${V ? `<div class="zg3h sm">Характеристики</div><div class="zgsts"><span class="zgst">Слоты ${V.n}+${V.r}</span><span class="zgst">${V.winter ? 'Зимой +' + V.winter : 'Скорость +' + V.spd}%</span>${V.prot ? `<span class="zgst">Защита +${V.prot}%</span>` : ''}<span class="zgst neg">Скрытность ${V.st}</span><span class="zgst">${V.fuel} л/шаг</span></div><p class="muted zg3txt">${esc(V.text)}</p>` : `<p class="muted zg3txt">${esc((ZGI[k] && ZGI[k].text) || '')}</p>`}`;
    btn = `<button class="btn hot" data-act="zgCraft" data-id="${k}" ${!free || full || have || !zgMatHave(G, R.need) || zpHave() < zpPs(R.cr) ? 'disabled' : ''}>${have ? 'Уже есть' : full ? 'Очередь заполнена' : 'Собрать'}</button>`;
  }
  const jobs = G.wq.slice().sort((a, b) => a.start - b.start).map(j => `<div class="zgjob"><b>${esc(j.n)}</b><div class="agbar">${zProg(j.start, j.end, now)}${j.start > now ? `<span>в очереди · через <span data-until="${j.start}"></span></span>` : `<span data-until="${j.end}"></span>`}</div>${armed === 'zgj' + j.id ? `<button class="btn hot sm" data-act="zgCancel" data-id="${j.id}">Отменить? Всё вернётся</button>` : `<button class="btn dim sm" data-act="arm" data-id="zgj${j.id}" ${free ? '' : 'disabled'}>Отмена</button>`}</div>`).join('');
  return `<div class="zg3 work">
    <section class="zg3p zg3left"><div class="seg zg3tabs">${tab('gear', 'Снаряжение')}${tab('veh', 'Техника')}${tab('craft', 'Сборка')}</div><div class="zg3wls">${list}</div></section>
    <section class="zg3p zg3mid"><div class="zg3wc">${title ? `<div class="zg3wpic">${pic}</div><b class="zg3wt">${esc(title)}</b><p class="zg3ws">${sub}</p>${btn}` : '<p class="muted zg3txt">Выберите слева предмет, модуль техники или схему сборки.</p>'}</div>
      <div class="zg3h sm">Очередь ${G.wq.length}/${ZG.jobs.max}</div><div class="zgjobs">${jobs || '<p class="muted zg3txt">Пусто. Работы идут, даже когда вы не в игре; отмена возвращает всё.</p>'}</div></section>
    <section class="zg3p zg3rgt">${right || '<p class="muted zg3txt">Здесь будут материалы, схемы и характеристики после улучшения.</p>'}</section>
  </div>`;
}

/* ---------- подготовка к походу: топливо из бака ---------- */
function zgPrepBox() {
  const K = zgKit(S), G = zgOf(S), V = K.veh, car = V ? zgVeh(G, V.id) : null;
  return `<div class="zgprep"><div class="seg zgkind">${Object.entries(ZG.kinds).map(([k, d]) => `<button class="${zgKind === k ? 'on' : ''}" data-act="zgKind" data-id="${k}">${d.n}</button>`).join('')}</div>
    <p class="muted zgnote">${esc(ZG.kinds[zgKind].text)}</p>
    <div class="zgprepk"><span>${zg3i('slots')} Слоты <b>${K.n + (V ? V.n : 0)}</b> + <b style="color:#ff6a4a">${K.r + (V ? V.r : 0)}</b></span><span>${V ? esc(ZGV[V.k] ? ZGV[V.k].name : V.k) + (V.dur <= 0 ? ' <b style="color:#ff6a4a">сломана</b>' : '') + (car ? ' · ' + Math.floor(car.fuel) + '/' + V.tank + ' л' : '') : 'Пешком'}</span>${K.sets.map(x => `<span>«${ZGSET[x.id].n}» ${x.n}/4</span>`).join('')}
    <button class="btn dim sm" data-act="zoneTab" data-id="pack">Рюкзак</button><button class="btn dim sm" data-act="zoneTab" data-id="veh">Гараж</button></div>
    ${V && car && car.fuel < V.fuel * 30 ? '<p class="banner" style="margin:6px 0">Мало топлива в баке — заправьте технику в «Гараже».</p>' : ''}</div>`;
}

/* ---------- время маршрута в походе: подсказка при наведении на клетку ---------- */
function zgRouteMs(Z, M, path) {
  let t = 0, at = zoneNow(); for (let i = 1; i < path.length; i++) { const [x, y] = path[i]; let ms = zTerr(M, x, y).hard ? ZONE_CFG.hardMs : ZONE_CFG.stepMs; if (Z.kit) ms = zgStepMs(Z, M, x, y, at + t, ms); t += ms; } return t;
}
let zgHint = null;
document.addEventListener('mouseover', e => {
  const c = e.target.closest && e.target.closest('.zgrid [data-act="zoneCell"]'); const Z = S && S.zone;
  if (!c || !Z || Z.state !== 'active' || !Z.kit || typeof zPath !== 'function') { if (zgHint) { zgHint.remove(); zgHint = null; } return; }
  const M = ZONE_MAPS[Z.map], p = zPath(Z, M, [+c.dataset.x, +c.dataset.y]); if (!p || p.length < 2) { if (zgHint) { zgHint.remove(); zgHint = null; } return; }
  const ms = zgRouteMs(Z, M, p), over = zgOverPct(Z), s = Math.round(ms / 1000);
  if (!zgHint) { zgHint = document.createElement('div'); zgHint.className = 'zg3hint'; document.body.appendChild(zgHint); }
  zgHint.innerHTML = `${p.length - 1} кл. · ≈ ${s >= 60 ? Math.floor(s / 60) + ' мин ' + (s % 60) + ' с' : s + ' с'}${over ? ` <b>+${over}% перегрузка</b>` : ''}`;
  const r = c.getBoundingClientRect(); zgHint.style.left = Math.round(r.left + r.width / 2) + 'px'; zgHint.style.top = Math.round(r.top - 6) + 'px';
});

/* ---------- перетаскивание предметов (мышь и палец) + меню ---------- */
let zgPd = null;
document.addEventListener('pointerdown', e => {
  const t = e.target.closest && e.target.closest('.zg3 [data-zgi]'); if (!t || !t.dataset.zgi || e.button > 0) return;
  zgPd = { id: t.dataset.zgi, x: e.clientX, y: e.clientY, el: t, ghost: null, at: Date.now(), from: t.closest('[data-zgdrop]') ? t.closest('[data-zgdrop]').dataset.zgdrop : '' };
  if (t.matches('[data-zgdrop^="slot:"]')) zgPd.from = t.dataset.zgdrop;
}, true);
document.addEventListener('pointermove', e => {
  const d = zgPd; if (!d) return;
  if (!d.ghost && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) {   // копия плитки под пальцем: размер — как у плитки, не больше 72 px (на телефоне картинка раздувалась до своих 512 px)
    const r = d.el.getBoundingClientRect(), k = Math.min(1, 72 / Math.max(r.width, r.height, 1)); d.ghost = d.el.cloneNode(true); d.ghost.className += ' zg3ghost';
    d.ghost.style.width = Math.round(r.width * k) + 'px'; d.ghost.style.height = Math.round(r.height * k) + 'px'; document.body.appendChild(d.ghost); document.body.classList.add('zg3dragging');
    document.dispatchEvent(new Event('scroll'));   // закрыть подсказку предмета (долгое нажатие)
  }
  if (d.ghost) { e.preventDefault(); d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
    document.querySelectorAll('.zg3drop').forEach(x => x.classList.remove('zg3drop')); const el = document.elementFromPoint(e.clientX, e.clientY), tg = el && el.closest && el.closest('[data-zgdrop]'); if (tg) tg.classList.add('zg3drop'); }
}, { passive: false, capture: true });
document.addEventListener('pointerup', e => {
  const d = zgPd; zgPd = null; if (!d) return;
  document.querySelectorAll('.zg3drop').forEach(x => x.classList.remove('zg3drop')); document.body.classList.remove('zg3dragging');
  if (!d.ghost) { if (Date.now() - d.at < 600) { zgCtx = { id: d.id, x: e.clientX + 8, y: e.clientY + 8 }; render(); } return; }
  d.ghost.remove();
  const el = document.elementFromPoint(e.clientX, e.clientY), tg = el && el.closest && el.closest('[data-zgdrop]'); if (!tg) return;
  const to = tg.dataset.zgdrop, G = zgOf(S), it = zgItem(G, d.id); if (!it) return;
  if (to.startsWith('slot:')) { const sl = to.slice(5); if (ZGI[it.k].slot !== sl) { toast('Сюда — только «' + ZG.slotN[ZGI[it.k].slot] + '».', true); return; } if (G.eq[sl] !== it.id) doAct('zoneGearEquip', { id: it.id }); }
  else if (to === 'store' && d.from.startsWith('slot:')) { const sl = d.from.slice(5); if (sl === 'pack') { toast('Рюкзак не снять — наденьте другой.', true); return; } doAct('zoneGearOff', { slot: sl }); }
}, true);
document.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('.zg3 [data-zgi]')) e.preventDefault(); }, true);   // без системного перетаскивания картинки
document.addEventListener('pointercancel', () => { if (zgPd && zgPd.ghost) zgPd.ghost.remove(); zgPd = null; document.body.classList.remove('zg3dragging'); });
document.addEventListener('contextmenu', e => { const t = e.target.closest && e.target.closest('.zg3 [data-zgi]'); if (!t || !t.dataset.zgi) return; e.preventDefault(); zgCtx = { id: t.dataset.zgi, x: e.clientX + 8, y: e.clientY + 8 }; render(); });
document.addEventListener('change', e => { const t = e.target.closest && e.target.closest('[data-zgf]'); if (!t) return; if (t.dataset.zgf === 'f') zgStoreF = t.value; else zgStoreSort = t.value; render(); });

Object.assign(ZG_H, {
  zg3Rt: d => { zgRt = d.id; render(); },
  zg3Down: () => { const m = document.querySelector('.zg3.gar .zg3mid'); if (m) m.scrollTo({ top: m.scrollHeight, behavior: 'smooth' }); },
  zg3CtxOff: () => { zgCtx = null; render(); },
  zg3Equip: async d => { const r = await doAct('zoneGearEquip', { id: d.id }); zgCtx = null; if (r) toast('Надето.'); else render(); },
  zg3Off: async d => { await doAct('zoneGearOff', { slot: d.id }); zgCtx = null; render(); },
  zg3KitSave: async d => { const r = await doAct('zoneKitSave', { i: +d.id }); if (r) toast('Комплект ' + (+d.id + 1) + ' сохранён.'); },
  zg3KitLoad: async d => { const r = await doAct('zoneKitLoad', { i: +d.id }); if (r) toast(r.miss && r.miss.length ? 'Надето, кроме: ' + r.miss.join(', ') + '.' : 'Комплект надет.', !!(r.miss && r.miss.length)); },
  zg3Gar: d => { zgGar = d.id; zgModSel = null; render(); },
  zg3Mod: d => { zgModSel = zgModSel === d.id ? null : d.id; render(); },
  zg3Shop: () => { zgShopOpen = true; render(); },
  zg3ShopOff: () => { zgShopOpen = false; render(); },
  zg3Fuel: async d => { const r = await doAct('zoneVehFuel', { id: d.id }); if (r) toast('Бак полный: ' + Math.floor(r.fuel) + ' л' + (r.cost ? ' · ' + r.cost + ' Р-оск.' : ' (из резерва)') + '.'); },
  zg3WTab: d => { zgWorkTab = d.id; zgWorkSel = null; render(); },
  zg3ModUp: async d => { const r = await doAct('zoneVehMod', { id: d.id, m: d.m }); if (r) toast('Модернизация началась.'); },
  zgVehBuy: async d => { const r = await doAct('zoneVehBuy', { key: d.id, cur: d.cur || 'c' }); if (r) { toast('Новая техника: ' + ZGV[d.id].name); zgShopOpen = false; zgGar = r.id; zoneTab = 'veh'; render(); } },
  zgTab: d => { zoneTab = d.id; zgShopOpen = false; zgCtx = null; if (d.sel) zgWorkSel = d.sel; render(); },
  zgRepair: async d => { const r = await doAct('zoneVehRepair', { id: d.id }); if (r) toast('Техника отремонтирована.'); }
});
