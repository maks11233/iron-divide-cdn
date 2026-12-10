/* ===== Зона 2.0 — интерфейс (docs/ZONE_2.md). Правила — js/zone-gear.js, все расчёты — на сервере. =====
   Хаб Зоны: «Рюкзак» (снаряжение Зоны: кукла из 10 слотов, склад, комплекты, материалы), «Транспорт» (гараж), «Мастерская» (улучшение и сборка).
   Поход: полоса состояния (слоты, перегрузка, скорость, скрытность, транспорт, погода), окно рюкзака со слотами, торговец. */

/* ---------- картинки: готовые — assets/zone2/<ключ>.webp (список ZG_ART), остальное — временные значки (честно помечены) ---------- */
const ZG_ART = new Set(typeof ZG_ART_LIST !== 'undefined' ? ZG_ART_LIST : []);
const ZG_SVG = {
  pack: '<path d="M7 7a5 5 0 0 1 10 0"/><rect x="5" y="7" width="14" height="14" rx="3"/><path d="M8 12h8M9 16h6"/>',
  head: '<path d="M4 15a8 8 0 0 1 16 0v2H4z"/><path d="M8 17v2h8v-2"/>',
  body: '<path d="M8 3l-4 3v14h16V6l-4-3-2 3h-4z"/><path d="M9 11h6"/>',
  legs: '<path d="M7 3h10l1 18h-4l-2-12-2 12H6z"/>',
  boots: '<path d="M6 3h5v10l8 3v4H6z"/>',
  camo: '<path d="M12 3c-4 0-6 3-6 6v12h12V9c0-3-2-6-6-6z"/><circle cx="10" cy="12" r="1.3"/><circle cx="14" cy="15" r="1.6"/><circle cx="11" cy="18" r="1"/>',
  mask: '<circle cx="12" cy="11" r="7"/><circle cx="9" cy="10" r="2"/><circle cx="15" cy="10" r="2"/><path d="M10 16h4v4h-4z"/>',
  det: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8a4 4 0 0 1 6 0M10.5 10a2 2 0 0 1 3 0"/><circle cx="12" cy="16" r="1.5"/>',
  nvg: '<rect x="3" y="9" width="18" height="7" rx="2"/><circle cx="8" cy="12.5" r="2"/><circle cx="16" cy="12.5" r="2"/><path d="M9 9V6h6v3"/>',
  acc: '<circle cx="12" cy="12" r="8"/><path d="M12 6v6l4 2"/>',
  veh: '<path d="M3 15l2-5h10l4 5v3H3z"/><circle cx="7" cy="18" r="2"/><circle cx="16" cy="18" r="2"/>',
  mat: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>'
};
const zgSvg = (k, cls) => `<svg class="zgsv${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ZG_SVG[k] || ZG_SVG.mat}</svg>`;
function zgPic(key, fb) {   // fb — ключ временного значка
  if (typeof ZGM !== 'undefined' && ZGM[key] && ZGM[key].pic) key = ZGM[key].pic;   // общий счёт схем — картинка схемы
  if (typeof ZC_IMG !== 'undefined' && ZC_IMG[key]) return `<img src="${ZC_IMG[key]}" alt="" draggable="false" loading="lazy">`;   // своя картинка из админки
  if (ZG_ART.has(key)) return `<img src="assets/zone2/${key}.webp${typeof ZG_ART_V !== 'undefined' ? '?v=' + ZG_ART_V : ''}" alt="" draggable="false" loading="lazy">`;
  if (ZGM[key] && !fb) return `<span class="zgemo" title="временный значок">${ZGM[key].ico}</span>`;
  return zgSvg(fb || 'mat', 'tmp');
}
const zgQc = q => ZG.q[q | 0].c;
const zgFmt = (k, v) => { const S = ZG.stat[k]; if (!S) return ''; const sg = v > 0 && k !== 'vis' && k !== 'det' ? '+' : v > 0 ? '+' : ''; return S.n + ' ' + sg + (Math.round(v * 10) / 10) + (S.u || ''); };
const zgStatLine = st => Object.entries(st || {}).filter(([, v]) => v).map(([k, v]) => `<span class="zgst${v < 0 ? ' neg' : ''}">${zgFmt(k, v)}</span>`).join('');
function zgItemTip(it) {
  const D = ZGI[it.k]; if (!D) return '';
  const st = zgItemStats(it), P = D.slot === 'pack' ? zgPackSlots(it) : null, S = D.set && ZGSET[D.set];
  return `<b style="color:${zgQc(it.q)}">${esc(D.name)}</b><br><small>${ZG.slotN[D.slot]} · ${ZG.q[it.q | 0].n.toLowerCase()} качество · с ${D.lvl} ур.</small>`
    + (P ? `<br>Слоты: ${P.n} обычных + ${P.r} красных` : '')
    + (D.camo ? '<br>Маскировка: ' + Object.entries(ZCAMO[D.camo]).map(([b, v]) => ZG.biome[b] + ' ' + Math.round(v * 100) + '%').join(', ') : '')
    + Object.entries(st).filter(([, v]) => v).map(([k, v]) => '<br>' + zgFmt(k, v)).join('')
    + (S ? `<br><i>Комплект «${S.n}»: ${S.text}</i>` : '') + (D.text ? '<br><small>' + esc(D.text) + '</small>' : '');
}
const zgTipA = h => (typeof tipAttr === 'function' ? tipAttr(h) : ` title="${esc(h.replace(/<[^>]+>/g, ' '))}"`);

/* ---------- хаб: вкладки ---------- */
let zgSel = null, zgShopSlot = 'all', zgVehSel = null, zgSupSub = 'cons';
const zgSupSeg = () => `<div class="seg zgseg zgsup">${[['cons', '🧰 Расходка похода'], ['gear', '🎒 Снаряжение'], ['veh', '🚙 Транспорт и топливо']].map(([k, n]) => `<button class="${zgSupSub === k ? 'on' : ''}" data-act="zgSup" data-id="${k}">${n}</button>`).join('')}</div>`;
function zgShopView() { return `<div class="panel zguide zg2"><h2 class="pt">Снабжение — магазин Зоны</h2>${zgSupSeg()}${zgSupSub === 'veh' ? zgVehShop() : zgGearShop()}</div>`; }
function zgSummary(K) {   // сводка снаряжения: слоты, скорость, скрытность, защиты, комплекты
  const st = K.st, row = (ico, n, v, tip) => `<div class="zgsum1"${zgTipA(tip)}><i>${ico}</i><small>${n}</small><b>${v}</b></div>`;
  const spd = Math.max(-30, Math.min(ZG.spdMax, (st.spd || 0) + (K.veh && K.veh.dur > 0 ? K.veh.spd : 0)));
  return `<div class="zgsum">${row('🎒', 'Слоты', `${K.n + (K.veh ? K.veh.n : 0)}<em class="r">+${K.r + (K.veh ? K.veh.r : 0)}</em>`, '<b>Вместимость в походе</b><br>Обычные слоты (без штрафа) и <span style="color:#ff6a4a">красные</span> — каждый занятый красный +' + ZG.over.per + '% к времени шага и −' + ZG.over.redStealth + ' скрытности.' + (K.veh ? '<br>Из них транспорт: ' + K.veh.n + ' + ' + K.veh.r : ''))}
    ${row('👣', 'Скорость', (spd > 0 ? '+' : '') + spd + '%', 'Скорость передвижения по Зоне: снаряжение' + (K.veh ? ' и транспорт' : '') + '. Предел +' + ZG.spdMax + '%.')}
    ${row('🌫', 'Скрытность', Math.round((st.stealth || 0) + (K.camo ? K.camo.st : 0) + (K.veh ? K.veh.st : 0)), 'Скрытность (с маскхалатом на подходящей местности). Патрули реже замечают отряд, засады реже. Маскхалат работает по-разному на разной местности, перегрузка и шумный транспорт снижают скрытность.')}
    ${row('🛡', 'Защита', (st.prot || 0) + '%', 'Враги в боях Зоны слабее. Предел ' + ZG.stat.prot.cap + '%. Вне Зоны не действует.')}
    ${row('☢', 'Аномалии', (st.anom || 0) + '%', 'Защита от аномалий и растяжек.')}
    ${row('☣', 'Химия', (st.chem || 0) + '%', 'Радиация, газ и выбросы.')}
    ${row('⚖', 'Разгрузка', Math.min(ZG.stat.load.cap, (st.load || 0) + (K.veh ? K.veh.load : 0)) + '%', 'Насколько меньше штраф перегрузки. Предел ' + ZG.stat.load.cap + '%.')}
    ${row('🔎', 'Тайники', (st.cache || 0) + '%', 'Шанс заметить тайник и заброшенный склад.')}
    ${row('🧭', 'Поиск', (st.search || 0) + '%', 'Обыск быстрее, шанс найти ещё одну вещь.')}
    ${row('📡', 'Детектор', (st.det || 0) + ' кл.', 'Показывает ловушки вокруг отряда, в аномалии попадаете реже.')}</div>
    ${K.sets.length ? `<div class="zgsets">${K.sets.map(x => `<span class="zgset${x.full ? ' full' : ''}"${zgTipA('<b>«' + ZGSET[x.id].n + '»</b> — ' + ZGSET[x.id].text + '<br>2 части: ' + zgSetB(ZGSET[x.id].b2) + '<br>4 части: ' + zgSetB(ZGSET[x.id].b4))}>«${ZGSET[x.id].n}» ${x.n}/4</span>`).join('')}</div>` : ''}`;
}
const zgSetB = b => Object.entries(b).map(([k, v]) => k === 'ambush' ? 'засады −' + v + '%' : k === 'wspd' ? 'скорость зимой +' + v + '%' : k === 'wst' ? 'скрытность зимой +' + v : k === 'noLeak' ? 'выбросы не ранят' : k === 'n' ? '+' + v + ' обычных слота' : zgFmt(k, v)).join(', ');

// магазин снаряжения Зоны (раздел «Снабжение»): только белое качество
function zgGearShop() {
  const G = zgOf(S), L = S.fighters[0].lvl, free = !(S.zone && S.zone.state !== 'done');
  const SL = ['all'].concat(ZG.slots);
  const shopKeys = Object.keys(ZGI).filter(k => ZGI[k].price > 0 && (zgShopSlot === 'all' || ZGI[k].slot === zgShopSlot)).sort((a, b) => ZGI[a].lvl - ZGI[b].lvl);
  const shop = shopKeys.map(k => { const D = ZGI[k], lock = L < D.lvl, have = G.it.some(x => x.k === k);
    return `<article class="zgsh${lock ? ' lock' : ''}"><span class="zgshi" style="--qc:${zgQc(0)}"${zgTipA(zgItemTip({ k, q: 0 }))}>${zgPic(k, D.slot)}</span><div class="zgsht"><b>${esc(D.name)}</b><small>${ZG.slotN[D.slot]}${D.set ? ' · «' + ZGSET[D.set].n + '»' : ''}${have ? ' · есть' : ''}</small><div class="zgsts">${zgStatLine(D.st)}${D.slot === 'pack' ? `<span class="zgst">Слоты ${D.n} + <b style="color:#ff6a4a">${D.r}</b></span>` : ''}</div></div>
      <button class="btn ${lock ? 'dim' : 'hot'} sm" data-act="zgBuy" data-id="${k}" ${lock || !free || S.credits < D.price ? 'disabled' : ''}>${lock ? D.lvl + ' ур.' : 'Купить'}<small>${costLine({ c: D.price }, S.credits, S.supplies)}</small></button></article>`; }).join('');
  return `<p class="muted zgnote">Снаряжение Зоны действует только в Зоне. В магазине — обычное (белое) качество; лучше — в «Мастерской» из материалов Зоны. Купленное попадает на склад раздела «Рюкзак».${free ? '' : ' <b>Сейчас идёт поход — покупки после возвращения.</b>'}</p>
    <div class="seg zgseg">${SL.map(s => `<button class="${zgShopSlot === s ? 'on' : ''}" data-act="zgShop" data-id="${s}">${s === 'all' ? 'Всё' : ZG.slotN[s]}</button>`).join('')}</div>
    <div class="zgshop">${shop || '<p class="muted">Здесь пока ничего.</p>'}</div>`;
}
function zgPackView() {
  const G = zgOf(S), K = zgKit(S), L = S.fighters[0].lvl, free = !(S.zone && S.zone.state !== 'done');
  const doll = ZG.slots.map(sl => { const it = zgItem(G, G.eq[sl]), D = it && ZGI[it.k];
    return `<button class="zgsl s-${sl}${it ? ' on' : ''}${zgSel === 'slot:' + sl ? ' sel' : ''}" data-act="zgSel" data-id="slot:${sl}" style="--qc:${it ? zgQc(it.q) : '#4a4237'}"${it ? zgTipA(zgItemTip(it)) : ` title="${ZG.slotN[sl]} — пусто"`}>${it ? zgPic(it.k, sl) : zgSvg(sl, 'empty')}<small>${ZG.slotN[sl]}</small></button>`; }).join('');
  const own = G.it.slice().sort((a, b) => ZG.slots.indexOf(ZGI[a.k].slot) - ZG.slots.indexOf(ZGI[b.k].slot) || b.q - a.q);
  const worn = new Set(Object.values(G.eq));
  const store = own.map(it => `<button class="zgit${worn.has(it.id) ? ' worn' : ''}${zgSel === it.id ? ' sel' : ''}" data-act="zgSel" data-id="${it.id}" style="--qc:${zgQc(it.q)}"${zgTipA(zgItemTip(it))}>${zgPic(it.k, ZGI[it.k].slot)}${worn.has(it.id) ? '<i class="zgw">надето</i>' : ''}${G.wq.some(j => j.item === it.id) ? '<i class="zgw wk">в работе</i>' : ''}</button>`).join('');
  let card = '';
  const it = zgSel && !zgSel.startsWith('slot:') && !zgSel.startsWith('shop:') ? zgItem(G, zgSel) : zgSel && zgSel.startsWith('slot:') ? zgItem(G, G.eq[zgSel.slice(5)]) : null;
  if (it) { const D = ZGI[it.k], on = worn.has(it.id), C = zgUpCost(it);
    card = `<div class="zgcard" style="--qc:${zgQc(it.q)}"><div class="zgcp">${zgPic(it.k, D.slot)}</div><div class="zgct"><b>${esc(D.name)}</b><small>${ZG.slotN[D.slot]} · <span style="color:${zgQc(it.q)}">${ZG.q[it.q | 0].n}</span> · с ${D.lvl} ур.</small>
      <div class="zgsts">${zgStatLine(zgItemStats(it))}${D.slot === 'pack' ? `<span class="zgst">Слоты ${zgPackSlots(it).n} + <b style="color:#ff6a4a">${zgPackSlots(it).r}</b></span>` : ''}</div>${D.text ? `<p class="muted">${esc(D.text)}</p>` : ''}
      <div class="btnrow">${on ? (D.slot === 'pack' ? '' : `<button class="btn dim sm" data-act="zgOff" data-id="${D.slot}" ${free ? '' : 'disabled'}>Снять</button>`) : `<button class="btn hot sm" data-act="zgEquip" data-id="${it.id}" ${free && L >= D.lvl ? '' : 'disabled'}>Надеть</button>`}
      ${C ? `<button class="btn sm" data-act="zgTab" data-id="work" data-sel="${it.id}">Улучшить<small>до «${ZG.q[C.to].s}»</small></button>` : ''}
      ${on || (it.k === 'zp_hike' && G.it.filter(x => x.k === 'zp_hike').length <= 1) ? '' : (armed === 'zgs' + it.id ? `<button class="btn hot sm" data-act="zgSell" data-id="${it.id}">Точно продать?<small>+${Math.round((D.price || 20000) * ZG.sell * ZG.q[it.q | 0].m)} кр</small></button>` : `<button class="btn dim sm" data-act="arm" data-id="zgs${it.id}" ${free ? '' : 'disabled'}>Продать</button>`)}</div></div></div>`; }
  const mats = Object.keys(ZGM).filter(k => (G.mat[k] || 0) > 0);
  return `<div class="panel zg2"><h2 class="pt">Рюкзак и снаряжение Зоны</h2>
    <p class="muted zgnote">Снаряжение Зоны действует <b>только в Зоне</b>: на бои за её пределами и PvP оно не влияет. Купить — в разделе «Снабжение», улучшить — в «Мастерской» из материалов Зоны.${free ? '' : ' <b>Сейчас идёт поход — менять снаряжение нельзя.</b>'}</p>
    <div class="zgtop"><div class="zgdoll">${doll}</div><div class="zgright">${zgSummary(K)}${card}</div></div>
    <h3 class="sqsub">Склад Зоны · ${G.it.length}/${ZG.store}</h3><div class="zgstore">${store}</div>
    <h3 class="sqsub">Материалы</h3>${mats.length ? `<div class="zgmats">${mats.map(k => `<span class="zgmat${ZGM[k].rare ? ' rare' : ''}"${zgTipA('<b>' + ZGM[k].n + '</b><br>' + ZGM[k].text)}>${zgPic(k)}<b>${G.mat[k]}</b><small>${ZGM[k].n}</small></span>`).join('')}</div>` : '<p class="muted zgnote">Пока пусто. Материалы находят в контейнерах, тайниках, на заброшенных складах и у охраны — в опасных секторах больше. Выносятся только при эвакуации.</p>'}
    <div class="btnrow" style="margin-top:10px"><button class="btn sm" data-act="zgSup" data-id="gear">🛒 Купить снаряжение — «Снабжение»</button></div></div>`;
}
function zgVehCard(k, v) {
  const G = zgOf(S), L = S.fighters[0].lvl, free = !(S.zone && S.zone.state !== 'done');
  { const V = ZGV[k], on = v && G.vc === v.id, busy = v && G.wq.some(j => j.item === v.id), R = ZGR[Object.keys(ZGR).find(r => ZGR[r].from === k)] , up = Object.keys(ZGR).find(r => ZGR[r].from === k);
    const dur = v ? Math.round(v.dur) : V.dur, miss = v ? Math.ceil(V.dur - v.dur) : 0;
    const stats = `<div class="zgsts"><span class="zgst">Слоты ${V.n} + <b style="color:#ff6a4a">${V.r}</b></span>${V.spd ? `<span class="zgst">Скорость +${V.spd}%</span>` : ''}${V.winter ? `<span class="zgst">Зимой +${V.winter}%</span>` : ''}${V.load ? `<span class="zgst">Разгрузка ${V.load}%</span>` : ''}${V.prot ? `<span class="zgst">Защита +${V.prot}%</span>` : ''}<span class="zgst neg">Скрытность ${V.st}</span><span class="zgst${V.fuel ? ' neg' : ''}">${V.fuel ? 'Топливо ' + V.fuel + ' л/шаг' : 'Без топлива'}</span></div>`;
    let btns = '';
    if (v) {
      btns += on ? `<button class="btn dim sm" data-act="zgVehSet" data-id="" ${free ? '' : 'disabled'}>Оставить в гараже</button>` : `<button class="btn hot sm" data-act="zgVehSet" data-id="${v.id}" ${free && !busy ? '' : 'disabled'}>${busy ? 'В мастерской' : 'Взять в поход'}</button>`;
      if (miss > 0) btns += `<button class="btn sm" data-act="zgRepair" data-id="${v.id}" ${free ? '' : 'disabled'}>Ремонт<small>${Math.round(miss * ZG.veh.repairCr)} кр · ${Math.ceil(miss * ZG.veh.repairMech)} мех.</small></button>`;
      if (up && !busy) btns += `<button class="btn sm" data-act="zgTab" data-id="work" data-sel="r:${up}">Улучшить<small>${esc(ZGR[up].n)}</small></button>`;
    } else {
      const lock = L < V.lvl, ny = V.ny && !NY_SCALE.on, base = V.from;
      if (base) btns += `<span class="muted zgnote">Собирается в мастерской из «${esc(ZGV[base].name)}» по схеме.</span>`;
      else {
        if (V.price) btns += `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="c" ${lock || !free || S.credits < V.price ? 'disabled' : ''}>${lock ? V.lvl + ' ур.' : 'Купить'}<small>${costLine({ c: V.price }, S.credits, S.supplies)}</small></button>`;
        if (V.nx) btns += `<button class="btn hot sm" data-act="zgVehBuy" data-id="${k}" data-cur="nx" ${lock || !free || (S.nx || 0) < V.nx ? 'disabled' : ''}>За Nexus<small>${V.nx} Nexus</small></button>`;
        if (V.flk) btns += `<button class="btn sm" data-act="zgVehBuy" data-id="${k}" data-cur="flk" ${lock || !free || ny || (S.flk || 0) < V.flk ? 'disabled' : ''}>За снежинки<small>${ny ? 'в праздничный сезон' : V.flk + ' ❄'}</small></button>`;
      }
    }
    return `<article class="zgveh${on ? ' on' : ''}${v ? '' : ' shop'}"><div class="zgvp">${zgPic(k, 'veh')}${on ? '<i class="zgw">в походе</i>' : ''}</div><div class="zgvt"><b>${esc(V.name)}</b>${V.ny ? '<span class="tag">сезонный</span>' : ''}<p class="muted">${esc(V.text)}</p>${stats}
      ${v ? `<div class="zgdur" title="Прочность: на нуле транспорт сломан — слоты остаются, но едет медленнее"><i style="width:${Math.round(dur / V.dur * 100)}%" class="${dur <= 0 ? 'bad' : dur < V.dur * 0.3 ? 'low' : ''}"></i><span>Прочность ${dur}/${V.dur}</span></div>` : ''}<div class="btnrow">${btns}</div></div></article>`; }
}
function zgFuelBox() {
  const G = zgOf(S), free = !(S.zone && S.zone.state !== 'done'), fuelMax = ZG.fuel.max, canBuy = Math.floor((fuelMax - G.fuel) / ZG.fuel.can);
  return `<div class="zgfuel"><span>⛽ Топливо: <b>${Math.floor(G.fuel)} л</b> из ${fuelMax}</span>${canBuy > 0 ? `<button class="btn sm" data-act="zgFuel" data-id="1" ${free && S.credits >= ZG.fuel.price ? '' : 'disabled'}>Канистра +${ZG.fuel.can} л<small>${costLine({ c: ZG.fuel.price }, S.credits, S.supplies)}</small></button>${canBuy >= 4 ? `<button class="btn sm" data-act="zgFuel" data-id="4" ${free && S.credits >= ZG.fuel.price * 4 ? '' : 'disabled'}>×4<small>${costLine({ c: ZG.fuel.price * 4 }, S.credits, S.supplies)}</small></button>` : ''}` : '<small class="muted">полный бак</small>'}</div>`;
}
function zgVehShop() {
  const G = zgOf(S), shop = Object.keys(ZGV).filter(k => !ZGV[k].from && !G.veh.some(v => v.k === k || ZGV[v.k].from === k)).map(k => zgVehCard(k, null)).join('');
  return `<p class="muted zgnote">Транспорт добавляет слоты, ускоряет и облегчает перегрузку, но шумит. Купленный ставится в гараж (раздел «Транспорт»). Квадроциклам нужно топливо.</p>${zgFuelBox()}${shop ? `<div class="zgvehs">${shop}</div>` : '<p class="banner">Весь транспорт из магазина уже в вашем гараже. Улучшенные версии собираются в «Мастерской».</p>'}`;
}
function zgVehView() {
  const G = zgOf(S), card = zgVehCard;
  const mine = G.veh.map(v => card(v.k, v)).join('');
  const crafts = Object.keys(ZGV).filter(k => ZGV[k].from).map(k => card(k, null)).join('');
  return `<div class="panel zg2"><h2 class="pt">Транспорт</h2>
    <p class="muted zgnote">Транспорт добавляет слоты к рюкзаку, ускоряет (кроме трудной местности для колёс) и облегчает перегрузку, но шумит. Изнашивается от растяжек, аномалий, засад и бездорожья. Сменить можно только вне похода — добыча никогда не пропадает.</p>
    <div class="zgfuel"><span>⛽ Топливо: <b>${Math.floor(G.fuel)} л</b> из ${ZG.fuel.max}</span><button class="btn sm" data-act="zgSup" data-id="veh">Купить топливо</button></div>
    ${mine ? `<h3 class="sqsub">Ваш гараж</h3><div class="zgvehs">${mine}</div>` : '<p class="banner">Гараж пуст. Пешком тоже можно — но с транспортом унесёте больше.</p>'}
    <div class="btnrow" style="margin:8px 0"><button class="btn sm" data-act="zgSup" data-id="veh">🛒 Купить транспорт — «Снабжение»</button></div>
    <h3 class="sqsub">Улучшенные версии (мастерская)</h3><div class="zgvehs">${crafts}</div></div>`;
}
let zgWorkSel = null;
function zgNeedHtml(G, need, cr) {
  return `<div class="zgneed">${Object.entries(need).map(([k, n]) => { const h = zgMatN(G, k); return `<span class="${h >= n ? 'ok' : 'no'}"${zgTipA('<b>' + ZGM[k].n + '</b><br>' + ZGM[k].text)}>${zgPic(k)}<b>${h}/${n}</b></span>`; }).join('')}<span class="${S.credits >= cr ? 'ok' : 'no'}">💰<b>${fmt(cr)}</b></span></div>`;
}
function zgWorkView() {
  const G = zgOf(S), now = Date.now(), free = !(S.zone && S.zone.state !== 'done'), full = G.wq.length >= ZG.jobs.max;
  const jobs = G.wq.slice().sort((a, b) => a.start - b.start).map(j => `<div class="zgjob"><b>${esc(j.n)}</b><div class="agbar">${zProg(j.start, j.end, now)}${j.start > now ? `<span>в очереди · начнётся через <span data-until="${j.start}"></span></span>` : `<span data-until="${j.end}"></span>`}</div>${armed === 'zgj' + j.id ? `<button class="btn hot sm" data-act="zgCancel" data-id="${j.id}">Отменить? Всё вернётся</button>` : `<button class="btn dim sm" data-act="arm" data-id="zgj${j.id}" ${free ? '' : 'disabled'}>Отмена</button>`}</div>`).join('');
  const items = G.it.filter(it => (it.q | 0) < 4).sort((a, b) => b.q - a.q || ZG.slots.indexOf(ZGI[a.k].slot) - ZG.slots.indexOf(ZGI[b.k].slot));
  const sel = zgWorkSel && !zgWorkSel.startsWith('r:') ? zgItem(G, zgWorkSel) : null, rk = zgWorkSel && zgWorkSel.startsWith('r:') ? zgWorkSel.slice(2) : null;
  let det = '';
  if (sel) { const D = ZGI[sel.k], C = zgUpCost(sel), busy = G.wq.some(j => j.item === sel.id), cur = zgItemStats(sel), nx = zgItemStats({ k: sel.k, q: C.to });
    det = `<div class="zgup" style="--qc:${zgQc(sel.q)}"><div class="zgcp">${zgPic(sel.k, D.slot)}</div><div class="zgct"><b>${esc(D.name)}</b>
      <p><span style="color:${zgQc(sel.q)}">${ZG.q[sel.q].n}</span> → <b style="color:${zgQc(C.to)}">${ZG.q[C.to].n}</b> · ${C.ms >= 3600000 ? Math.round(C.ms / 3600000) + ' ч' : Math.round(C.ms / 60000) + ' мин'}</p>
      <div class="zgcmp">${Object.keys(nx).filter(k => nx[k]).map(k => `<span>${ZG.stat[k].n}: ${cur[k] || 0} → <b>${nx[k]}</b></span>`).join('')}${D.slot === 'pack' && ZG.packQ[C.to] > ZG.packQ[sel.q] ? `<span>Обычные слоты: ${zgPackSlots(sel).n} → <b>${zgPackSlots({ k: sel.k, q: C.to }).n}</b></span>` : ''}</div>
      ${zgNeedHtml(G, C.need, C.cr)}${C.to === 4 ? '<p class="muted zgnote">Легендарное качество требует редких схем — их находят только в опасных секторах и у боссов.</p>' : ''}
      <button class="btn hot" data-act="zgUp" data-id="${sel.id}" ${!free || busy || full || !zgMatHave(G, C.need) || S.credits < C.cr ? 'disabled' : ''}>${busy ? 'Уже в работе' : full ? 'Очередь заполнена' : 'Улучшить'}</button></div></div>`; }
  else if (rk && ZGR[rk]) { const R = ZGR[rk], V = ZGV[rk] || null, base = R.from && G.veh.find(v => v.k === R.from);
    det = `<div class="zgup"><div class="zgcp">${zgPic(rk, V ? 'veh' : 'camo')}</div><div class="zgct"><b>Сборка: ${esc(R.n)}</b><p class="muted">${V ? esc(V.text) : esc(ZGI[rk].text || '')}</p>
      <p>${R.from ? (base ? 'Из вашего «' + esc(ZGV[R.from].name) + '» — на время сборки он в мастерской.' : '<b>Нужен базовый транспорт: ' + esc(ZGV[R.from].name) + '.</b>') : 'Новый предмет: ' + ZG.q[R.q].n.toLowerCase() + ' качество.'} · ${R.min >= 60 ? Math.round(R.min / 60) + ' ч' : R.min + ' мин'}</p>
      ${zgNeedHtml(G, R.need, R.cr)}<button class="btn hot" data-act="zgCraft" data-id="${rk}" ${!free || full || (R.from && !base) || !zgMatHave(G, R.need) || S.credits < R.cr ? 'disabled' : ''}>${full ? 'Очередь заполнена' : 'Собрать'}</button></div></div>`; }
  return `<div class="panel zg2"><h2 class="pt">Мастерская Зоны</h2>
    <p class="muted zgnote">Улучшение никогда не ломает предмет. Ресурсы списываются при запуске, отмена возвращает всё. Работы идут по очереди (до ${ZG.jobs.max}) и продолжаются, пока вы не в игре.</p>
    ${jobs ? `<h3 class="sqsub">В работе</h3><div class="zgjobs">${jobs}</div>` : ''}
    ${det}
    <h3 class="sqsub">Улучшить снаряжение</h3><div class="zgstore">${items.map(it => `<button class="zgit${zgWorkSel === it.id ? ' sel' : ''}" data-act="zgWork" data-id="${it.id}" style="--qc:${zgQc(it.q)}"${zgTipA(zgItemTip(it))}>${zgPic(it.k, ZGI[it.k].slot)}${G.wq.some(j => j.item === it.id) ? '<i class="zgw wk">в работе</i>' : ''}</button>`).join('') || '<p class="muted">Нет предметов для улучшения.</p>'}</div>
    <h3 class="sqsub">Сборка по схемам</h3><div class="zgrec">${Object.keys(ZGR).map(k => { const R = ZGR[k]; return `<button class="zgr${zgWorkSel === 'r:' + k ? ' sel' : ''}" data-act="zgWork" data-id="r:${k}">${zgPic(k, ZGV[k] ? 'veh' : 'camo')}<b>${esc(R.n)}</b><small>${zgMatHave(G, R.need) ? 'материалы есть' : Object.entries(R.need).filter(([m]) => /^zs_/.test(m)).map(([m, n]) => 'схемы ' + zgMatN(G, m) + '/' + n).join(', ') || 'нужны материалы'}</small></button>`; }).join('')}</div>
    <h3 class="sqsub">Качество</h3><div class="zgqs">${ZG.q.map((q, i) => `<span style="--qc:${q.c}"><b>${q.n}</b><small>${i ? '×' + q.m.toFixed(2) + ' к параметрам · ' + (ZG.up.min[i - 1] >= 60 ? ZG.up.min[i - 1] / 60 + ' ч' : ZG.up.min[i - 1] + ' мин') : 'в магазине'}</small></span>`).join('')}</div></div>`;
}

/* ---------- поход: полоса состояния, рюкзак со слотами, торговец ---------- */
function zgRunChips(Z, M, now) {
  if (!Z.kit) return '';
  const used = zgUsed(Z), C = zgCapOf(Z), red = zgRed(Z), over = zgOverPct(Z), [cx, cy] = zCellOf(Z), V = Z.kit.veh, wx = zgWx(Z, now);
  const st = zgStealth(Z, M, cx, cy, now), bio = zgBiome(M, cx, cy);
  let spd = Z.kit.st.spd || 0; if (V && V.dur > 0 && !(V.fuel > 0 && !(Z.fuel > 0))) spd += V.winter && bio === 'winter' ? V.winter : V.spd;
  return ''   // слоты — на кнопке рюкзака внизу
    + (red ? zChip('⚠', '+' + over + '%', '', 'Перегрузка: занято красных слотов ' + red + ' — шаг дольше на ' + over + '%, скрытность −' + ZG.over.redStealth * red + '. Выбросьте лишнее или освободите обычные слоты.', true) : '')
    + zChip('👣', (spd > 0 ? '+' : '') + Math.round(spd) + '%', '', 'Скорость: снаряжение' + (V ? ' и транспорт' : '') + (V && V.wheel ? '. Колёса не ускоряют на трудной местности' : ''), spd < 0)
    + zChip('🌫', st, '', 'Скрытность здесь (' + ZG.biome[bio] + '): ' + (Z.kit.camo && Z.kit.camo.k ? 'маскхалат ' + Math.round(((ZCAMO[Z.kit.camo.k] || {})[bio] || 0) * 100) + '% на этой местности, ' : '') + 'шанс разминуться с патрулём ' + Math.round(Math.min(ZG.sneak.patrolMax, st * ZG.sneak.patrolPer) * 100) + '%')
    + (V ? zChip(V.dur <= 0 ? '🛠' : '🚙', Math.round(V.dur), '/' + V.max, (V.dur <= 0 ? 'Транспорт сломан: едет медленнее. Ремкомплект или ремонт в гараже.' : 'Прочность транспорта') + (V.fuel ? ' · топливо ' + Math.floor(Z.fuel || 0) + ' л' : ''), V.dur <= V.max * 0.25, V.dur / V.max) : '')
    + (V && V.fuel ? zChip('⛽', Math.floor(Z.fuel || 0), 'л', 'Топливо квадроцикла: ' + V.fuel + ' л за шаг. Без топлива транспорт толкают — медленнее.', (Z.fuel || 0) < 5, Math.min(1, (Z.fuel || 0) / 40)) : '')
    + (Z.wx && Z.wx.length ? `<span class="zchip" title="${esc('Погода: ' + wx.n + (wx.vis ? ' · обзор ' + wx.vis : '') + (wx.st ? ' · скрытность ' + (wx.st > 0 ? '+' : '') + wx.st : '') + (wx.ms > 1 ? ' · шаг дольше на ' + Math.round((wx.ms - 1) * 100) + '%' : ''))}"><i>${wx.ico}</i><small>${wx.n}</small></span>` : '')
    + (Z.kind === 'scout' ? '<span class="zchip" title="Разведка: короткая вылазка, событий меньше"><i>🔭</i><small>Разведка</small></span>' : '');
}
let zgDrag = null, zgSplitId = null;
function zgCargoPop(Z) {
  const C = zgCapOf(Z), used = zgUsed(Z), cargo = Z.cargo, red = zgRed(Z), over = zgOverPct(Z);
  // раскладка по слотам: предметы по порядку занимают обычные, затем красные слоты (части задания — отдельно, места не занимают)
  const items = cargo.filter(c => c.k !== 'quest'), quests = cargo.filter(c => c.k === 'quest');
  const slot = (i, kind, grp) => { const c = items[i];
    const tile = c ? `<div class="zgc${zgDrag === c.id ? ' drag' : ''}" draggable="true" data-zgc="${c.id}">${zgCargoIco(c)}${c.n > 1 ? `<i class="ct">${c.n}</i>` : ''}</div>` : '';
    return `<div class="zgslot ${kind}${grp ? ' veh' : ''}" data-zgs="${i}"${c ? zgTipA('<b>' + esc(c.name) + '</b>' + (c.k === 'zm' && ZGM[c.key] ? '<br>' + ZGM[c.key].text : '') + '<br><small>Ценность ~' + c.v + ' кр · перетащите, чтобы переставить</small>') : ''}>${tile}</div>`; };
  let html = '', i = 0;
  const grp = (title, n, kind, veh) => { if (!n) return; let s = ''; for (let k = 0; k < n; k++) s += slot(i++, kind, veh); html += `<div class="zggrp"><small>${title}</small><div class="zgslots">${s}</div></div>`; };
  grp('Рюкзак · обычные', C.pn, 'n'); grp('Транспорт · обычные', C.vn, 'n', 1); grp('Рюкзак · красные (перегрузка)', C.pr, 'r'); grp('Транспорт · красные', C.vr, 'r', 1);
  const sel = Z.cargo.find(c => c.id === zgSplitId);
  const act = sel ? `<div class="zgact"><b>${esc(sel.name)}</b>${sel.n > 1 ? `<label>Отделить <input type="number" id="zgsplitn" min="1" max="${sel.n - 1}" value="${Math.floor(sel.n / 2)}"></label><button class="btn sm" data-act="zgSplit" data-id="${sel.id}">Разделить</button>` : ''}
    ${Z.cargo.some(c => c !== sel && zgItemKey(c) && zgItemKey(c) === zgItemKey(sel) && c.n < zgStackOf(c)) ? `<button class="btn sm" data-act="zgMergeAll" data-id="${sel.id}">Объединить</button>` : ''}
    ${sel.k === 'zm' && ZGM[sel.key] && ZGM[sel.key].use ? `<button class="btn hot sm" data-act="zgUseC" data-id="${sel.id}">Использовать</button>` : ''}
    ${armed === 'zgd' + sel.id ? `<button class="btn hot sm" data-act="zoneDrop" data-id="${sel.id}">Точно выбросить?</button><button class="btn dim sm" data-act="disarm">Нет</button>` : `<button class="btn dim sm" data-act="arm" data-id="zgd${sel.id}">Выбросить</button>`}</div>` : '<p class="muted zgnote">Нажмите на предмет — разделить, объединить, использовать или выбросить. Перетаскивайте, чтобы менять порядок: первые предметы лежат в обычных слотах.</p>';
  return `<div class="zpop"><div class="zpopb zgpop"><h3>Рюкзак похода · ${used}/${C.tot}</h3>
    <p class="muted" style="font-size:12px">Добыча станет вашей после эвакуации.${red ? ` <b style="color:#ff8a6a">Перегрузка: ${red} красн. — шаг дольше на ${over}%, скрытность −${ZG.over.redStealth * red}.</b>` : ' Обычные слоты не замедляют.'}</p>
    <div class="zgbag" id="zgbag">${html}</div>
    ${quests.length ? `<div class="zggrp"><small>Задания (места не занимают)</small><div class="zgslots">${quests.map(c => `<div class="zgslot q">${zgCargoIco(c)}</div>`).join('')}</div></div>` : ''}
    ${act}<div class="btnrow"><button class="btn dim sm" data-act="zgSort" data-id="type">Сортировать по типу</button><button class="btn dim sm" data-act="zgSort" data-id="value">По ценности</button><button class="btn dim sm" data-act="zPop" data-id="">Закрыть</button></div></div></div>`;
}
function zgCargoIco(c) {
  if (c.k === 'zm' && ZGM[c.key]) return `<span class="ic">${zgPic(c.key)}</span>`;
  if (c.k === 'item' && ITEMS[c.key]) return `<span class="ic">${itemIcon(c.key)}</span>`;
  if (c.k === 'mat' && RI[c.res]) return `<span class="ic">${RI[c.res]}</span>`;
  if (c.k === 'quest') return `<span class="ic">${ZQ_ART[c.key] ? '<img src="assets/items/' + ZQ_ART[c.key] + '.webp" alt="">' : '🗝️'}</span>`;
  return `<span class="ic">${GEAR}</span>`;
}
function zgTraderPop(Z) {
  const T = Z.trader; if (!T || zoneNow() > T.until || Z.cell[0] !== T.x || Z.cell[1] !== T.y) return '';
  return `<div class="zpop"><div class="zpopb zgtrade"><h3>🧥 Тайный торговец</h3><p class="muted" style="font-size:12.5px">«Свои люди, свои цены». Уйдёт через <b data-until="${T.until}"></b> — или как только вы двинетесь дальше.</p>
    <div class="zgoffers">${T.offers.map((o, i) => `<div class="zgoff${o.left ? '' : ' sold'}"><span class="zgoi">${zgPic(o.k)}</span><b>${esc(ZGM[o.k].n)} ×${o.n}</b><small>${o.left ? 'осталось ' + o.left : 'продано'}</small><button class="btn ${o.left ? 'hot' : 'dim'} sm" data-act="zgTrade" data-id="${i}" ${o.left && invCount(S, 'pr_shard') >= zpPs(o.price) ? '' : 'disabled'}>${zpPs(o.price)} Р-оск.</button></div>`).join('')}</div>
    <button class="btn dim full" data-act="zgTraderOff">Уйти</button></div></div>`;
}
let zgTraderHide = '';
/* уведомления похода: перегрузка, рюкзак полон, транспорт */
let zgNoteKey = '';
function zgNotes(Z) {
  if (!Z.kit) return;
  const C = zgCapOf(Z), used = zgUsed(Z), red = zgRed(Z), V = Z.kit.veh, k = [Z.id, used >= C.tot ? 'full' : '', red ? 'red' + red : '', V && V.dur <= 0 ? 'broken' : V && V.dur < V.max * 0.25 ? 'low' : '', V && V.fuel && (Z.fuel || 0) <= 0 ? 'nofuel' : '', Z.fullAt || 0].join('|');
  if (!zgNoteKey) { zgNoteKey = k; return; }
  if (k === zgNoteKey) return; const old = zgNoteKey.split('|'); zgNoteKey = k; const n = k.split('|');
  if (n[0] !== old[0]) return;
  if (n[1] && !old[1]) toast('Рюкзак полон — новая добыча будет оставаться на земле.', true);
  else if (n[2] && n[2] !== old[2] && (+n[2].slice(3) > +String(old[2]).slice(3) || !old[2])) toast('Перегрузка: занят красный слот — отряд идёт медленнее (+' + zgOverPct(Z) + '%).', true);
  if (n[3] === 'broken' && old[3] !== 'broken') toast('Транспорт сломан — едет медленнее. Ремкомплект или ремонт в гараже.', true);
  else if (n[3] === 'low' && !old[3]) toast('Транспорт сильно изношен.', true);
  if (n[4] && !old[4]) toast('Топливо кончилось — квадроцикл приходится толкать.', true);
  if (+n[5] > +old[5]) toast('Рюкзак полон: часть добычи осталась на земле в этой клетке.', true);
}
/* перетаскивание в рюкзаке: мышь (HTML5 drag) и палец (pointer) — порядок отправляется на сервер */
function zgBagOrder(fromId, toIdx) {
  const Z = S.zone; if (!Z || !Z.kit) return;
  const items = Z.cargo.filter(c => c.k !== 'quest'), quests = Z.cargo.filter(c => c.k === 'quest');
  const fi = items.findIndex(c => c.id === fromId); if (fi < 0) return;
  const to = Math.max(0, Math.min(items.length - 1, toIdx)); if (to === fi) return;
  const [c] = items.splice(fi, 1); items.splice(to, 0, c);
  doAct('zoneSort', { order: items.concat(quests).map(x => x.id) });
}
document.addEventListener('dragstart', e => { const t = e.target.closest && e.target.closest('[data-zgc]'); if (!t) return; zgDrag = t.dataset.zgc; try { e.dataTransfer.setData('text/plain', zgDrag); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
document.addEventListener('dragover', e => { if (zgDrag && e.target.closest && e.target.closest('[data-zgs]')) e.preventDefault(); });
document.addEventListener('drop', e => { const s = e.target.closest && e.target.closest('[data-zgs]'); if (!zgDrag || !s) return; e.preventDefault(); const id = zgDrag; zgDrag = null; zgBagOrder(id, +s.dataset.zgs); });
document.addEventListener('dragend', () => { zgDrag = null; });
let zgTouch = null;
document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; const t = e.target.closest && e.target.closest('[data-zgc]'); if (t) zgTouch = { id: t.dataset.zgc, x: e.clientX, y: e.clientY, at: Date.now() }; }, true);
document.addEventListener('pointerup', e => { const d = zgTouch; zgTouch = null; if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 14) return; const el = document.elementFromPoint(e.clientX, e.clientY), s = el && el.closest && el.closest('[data-zgs]'); if (s) zgBagOrder(d.id, +s.dataset.zgs); }, true);
document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-zgc]'); if (!t) return; zgSplitId = zgSplitId === t.dataset.zgc ? null : t.dataset.zgc; render(); });

/* подготовка к походу: тип похода и сводка снаряжения */
let zgKind = 'exped';
function zgPrepBox() {
  const K = zgKit(S), G = zgOf(S), V = K.veh;
  return `<div class="zgprep"><div class="seg zgkind">${Object.entries(ZG.kinds).map(([k, d]) => `<button class="${zgKind === k ? 'on' : ''}" data-act="zgKind" data-id="${k}">${k === 'scout' ? '🔭' : '🎒'} ${d.n}</button>`).join('')}</div>
    <p class="muted zgnote">${esc(ZG.kinds[zgKind].text)}</p>
    <div class="zgprepk"><span>🎒 Слоты <b>${K.n + (V ? V.n : 0)}</b> + <b style="color:#ff6a4a">${K.r + (V ? V.r : 0)}</b></span><span>${V ? '🚙 ' + esc(ZGV[V.k].name) + (V.dur <= 0 ? ' <b style="color:#ff6a4a">сломан</b>' : '') + (V.fuel ? ' · ⛽ ' + Math.floor(G.fuel) + ' л' : '') : '🚶 Без транспорта'}</span>${K.sets.map(x => `<span>«${ZGSET[x.id].n}» ${x.n}/4</span>`).join('')}
    <button class="btn dim sm" data-act="zoneTab" data-id="pack">Снаряжение</button><button class="btn dim sm" data-act="zoneTab" data-id="veh">Транспорт</button></div>
    ${V && V.fuel && G.fuel < 10 ? '<p class="banner" style="margin:6px 0">Мало топлива для квадроцикла — купите канистры в разделе «Транспорт».</p>' : ''}</div>`;
}

const ZG_H = {
  zgSel: d => { zgSel = zgSel === d.id ? null : d.id; render(); },
  zgShop: d => { zgShopSlot = d.id; render(); },
  zgSup: d => { zgSupSub = d.id; zoneTab = 'supply'; render(); },
  zgTab: d => { zoneTab = d.id; if (d.sel) zgWorkSel = d.sel; render(); },
  zgWork: d => { zgWorkSel = zgWorkSel === d.id ? null : d.id; render(); },
  zgKind: d => { zgKind = d.id; render(); },
  zgBuy: async d => { const r = await doAct('zoneGearBuy', { key: d.id }); if (r) { toast('Куплено: ' + ZGI[d.id].name); zgSel = r.id; } },
  zgEquip: async d => { const r = await doAct('zoneGearEquip', { id: d.id }); if (r) toast('Надето.'); },
  zgOff: d => doAct('zoneGearOff', { slot: d.id }),
  zgSell: async d => { armed = null; const r = await doAct('zoneGearSell', { id: d.id }); if (r) { toast('Продано: +' + (r.ps || 0) + ' Р-оск.'); zgSel = null; } },
  zgVehBuy: async d => { const r = await doAct('zoneVehBuy', { key: d.id, cur: d.cur || 'c' }); if (r) toast('Новый транспорт: ' + ZGV[d.id].name); },
  zgVehSet: d => doAct('zoneVehSet', { id: d.id || null }),
  zgRepair: async d => { const r = await doAct('zoneVehRepair', { id: d.id }); if (r) toast('Транспорт отремонтирован.'); },
  zgFuel: async d => { const r = await doAct('zoneFuelBuy', { n: +d.id || 1 }); if (r) toast('Топливо: ' + Math.floor(r.fuel) + ' л'); },
  zgUp: async d => { const r = await doAct('zoneUpStart', { id: d.id }); if (r) toast('Улучшение началось.'); },
  zgCraft: async d => { const r = await doAct('zoneCraft', { key: d.id }); if (r) toast('Сборка началась.'); },
  zgCancel: async d => { armed = null; const r = await doAct('zoneJobCancel', { id: d.id }); if (r) toast('Работа отменена — всё возвращено.'); },
  zgSort: d => doAct('zoneSort', { by: d.id }),
  zgSplit: async d => { const n = Math.trunc(+(($('#zgsplitn') || {}).value) || 1); const r = await doAct('zoneSplit', { id: d.id, n }); if (r) zgSplitId = r.id; },
  zgMergeAll: async d => { const Z = S.zone, a = Z.cargo.find(c => c.id === d.id); if (!a) return; const b = Z.cargo.find(c => c !== a && zgItemKey(c) === zgItemKey(a) && c.n < zgStackOf(c)); if (b) { await doAct('zoneMerge', { a: a.id, b: b.id }); zgSplitId = null; } },
  zgUseC: async d => { const r = await doAct('zoneUseC', { id: d.id }); if (r && r.msg) toast(r.msg); zgSplitId = null; },
  zgTrade: async d => { const r = await doAct('zoneTrade', { i: +d.id }); if (r) toast('Куплено за ' + r.cost + ' Р-оск.'); },
  zgTraderOff: () => { zgTraderHide = S.zone && S.zone.trader ? S.zone.id + ':' + S.zone.trader.until : ''; render(); }
};
