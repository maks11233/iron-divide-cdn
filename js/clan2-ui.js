/* Iron Divide: New Era — Кланы 2.0 (этап 5), интерфейс.
   10 вкладок: Обзор, Состав, Лагерь, Казна, Операции, Рейтинговые бои, Задания, Статистика, История, Управление; чат клана — сбоку (широкий экран)
   или кнопкой «Чат» поверх любой вкладки (телефон). Данные — clanV.x5 (server/src/clan5.js). Операции, склад, магазин, чат и рейтинг кланов —
   прежние экраны из rz-new-era.html (viewClan), сюда не дублируются. Все проверки прав — на сервере; здесь кнопки только прячутся. */
const C2_TABS = [['home', 'Обзор'], ['roster', 'Состав'], ['camp', 'Лагерь'], ['bank', 'Казна'], ['store', 'Склад'], ['shop', 'Магазин'], ['ops', 'Операции'], ['rb', 'Рейтинговые бои'], ['tasks', 'Задания'], ['stats', 'Статистика'], ['hist', 'История'], ['set', 'Управление']];
const C2_ICO = {
  camp: '<path d="M3 20h18M5 20V10l7-5 7 5v10"/><path d="M9 20v-5h6v5"/>', rb: '<path d="M5 4l6 6M4 9l5-5M19 4l-6 6M20 9l-5-5"/><path d="M8 14l-4 6M16 14l4 6M12 12v8"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>', stats: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  hist: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  store: '<path d="M3 9l9-5 9 5v11H3z"/><path d="M7 20v-7h10v7M7 16h10"/>', shop: '<path d="M4 8h16l-1.5 12h-13z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'   // 2026-11-29: склад и магазин — отдельными вкладками
};
let c2 = { sub: 'bank', sort: 'role', filt: 'all', open: 0, chat: false, hist: null, hk: '', hw: '', match: 0, order: null, don: null, opDiff: 'normal', disName: '' };
const c2op = () => 'c2' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const c2t = t => { const d = new Date(t); return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); };
const c2left = ms => { ms = Math.max(0, ms); const m = Math.ceil(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? d + ' д ' + h + ' ч' : h ? h + ' ч ' + (m % 60) + ' мин' : m + ' мин'; };
const c2ago = t => { if (!t) return '—'; const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'только что' : m < 60 ? m + ' мин назад' : m < 1440 ? Math.round(m / 60) + ' ч назад' : Math.round(m / 1440) + ' д назад'; };
const c2can = (X, p) => !!(X && X.perms && X.perms.mine.includes(p));
const c2resH = (o, X, have) => Object.entries(o || {}).filter(([, n]) => n > 0).map(([k, n]) => { const nm = k === 'c' ? 'кр' : k === 'nx' ? '💎' : (X.resN[k] || k).toLowerCase(), lack = have && (k === 'c' ? have.c : have[k]) < n;
  return `<span class="c2r${lack ? ' lack' : ''}">${fmt(n)} ${esc(nm)}</span>`; }).join('');

/** вкладки (иконки прежних — из viewClan) */
function c2Tabs(V, TI) {
  const X = V.x5, opRun = V.clan.op && !V.clan.op.done, rbOn = X.rb && ['reg', 'lock', 'run'].includes(X.rb.status), tk = X.tasks.filter(t => t.done && !t.claimed).length;
  const ico = { home: TI.home, roster: TI.roster, bank: TI.bank, ops: TI.ops, set: TI.set };
  return C2_TABS.map(([k, t]) => { const on = clanTab === k || (k === 'stats' && (clanTab === 'rating' || clanTab === 'list')) || (k === 'roster' && clanTab === 'apps');
    const badge = k === 'ops' && opRun ? ' •' : k === 'rb' && rbOn ? ' •' : k === 'tasks' && tk ? ' (' + tk + ')' : k === 'roster' && V.apps.length && c2can(X, 'apps') ? ' (' + V.apps.length + ')' : '';
    return `<button class="${on ? 'on' : ''}" data-act="clanTab" data-id="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${ico[k] || C2_ICO[k]}</svg><span>${t}${badge}</span></button>`; }).join('')
    + `<button class="c2chatt${c2.chat ? ' on' : ''}" data-act="c2Chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v12H9l-5 4z"/></svg><span>Чат</span></button>`;
}

/* ---------- Обзор ---------- */
function c2Home(V) {
  const C = V.clan, X = V.x5, cf = V.cfg || {}, M = V.members, on = M.filter(m => m.online).length, lead = M.find(m => m.role === 'leader');
  const power = Object.values(X.pw || {}).reduce((a, p) => a + (p.p || 0), 0), FAC = { crown: 'ZENITH', scarlet: 'RED LEGION' };
  const op = C.op, D = op && (cf.ops || {})[op.id], rb = X.rb, st = X.camp.stages[X.camp.stage];
  const rbTxt = !rb ? 'Расписание появится скоро' : rb.status === 'wait' ? 'Регистрация откроется через ' + c2left(rb.regOpen - Date.now()) : rb.status === 'reg' ? 'Идёт регистрация — до закрытия ' + c2left(rb.regClose - Date.now()) + (rb.reg ? ' · клан записан' : '') : rb.status === 'lock' ? 'Состав зафиксирован — бой через ' + c2left(rb.start - Date.now()) : rb.status === 'run' ? 'Идёт этап ' + rb.stage + ' из ' + rb.stages : rb.status === 'done' ? '«' + esc(rb.name) + '» завершено' : 'Событие отменено';
  return `<div class="c2home">
    <div class="c2card c2id">${clanEmb(C.emb, C.col, true, C.img, C.id)}<div><small>${FAC[C.faction] ? 'Фракция ' + FAC[C.faction] + ' · ' : ''}основан ${new Date(C.created).toLocaleDateString('ru-RU')} · командир ${esc(lead ? lead.name : '—')}</small>
      <h2>${esc(C.name)} <span class="cltag">[${esc(C.tag)}]</span></h2><p class="c2about" title="${esc(C.about || '')}">${esc(C.about || 'Описание клана пока не задано.')}</p>
      <div class="clxp"><i style="width:${C.xpTo ? Math.min(100, C.xp / C.xpTo * 100) : 100}%"></i><span>Уровень ${C.lvl}${C.lvl < C.maxLvl ? ' · ' + fmt(C.xp) + ' / ' + fmt(C.xpTo) + ' опыта' : ' · максимальный'}</span></div></div></div>
    <div class="c2kpi"><div><small>место</small><b>${C.place}</b></div><div><small>бойцов</small><b>${M.length}/${X.cap2}</b></div><div><small>в сети</small><b>${on}</b></div><div><small>боевая мощь</small><b>${fmt(power)}</b></div><div><small>рейтинговые очки</small><b>${fmt(X.rbTotal.pts)}</b></div><div><small>казна</small><b>${fmt(C.bankC)} кр</b></div></div>
    ${X.notice ? `<div class="c2note"><b>Объявление руководства</b> <small>${c2t(X.noticeAt)}</small><p>${esc(X.notice)}</p></div>` : ''}
    <div class="c2two"><div class="c2card"><h3>Лагерь — «${esc(st.n)}»</h3>${c2Base(X, true)}<p class="muted">${X.camp.jobs.length ? 'Идёт: ' + X.camp.jobs.map(j => esc(j.n) + (j.kind === 'build' ? ' → ' + j.lvl + ' ур.' : '') + ' (' + c2left(j.ends - Date.now()) + ')').join(', ') : 'Строек и производства сейчас нет.'}</p><button class="btn sm" data-act="clanTab" data-id="camp">В лагерь</button></div>
      <div class="c2card"><h3>Операции и бои</h3><p><b>Операция:</b> ${op && !op.done && D ? esc(D.name) + ' — точка ' + (op.i + 1) + ' из ' + D.nodes.length + ', осталось ' + c2left(op.until - Date.now()) : 'сейчас нет'}</p><p><b>Рейтинговые бои:</b> ${rbTxt}</p>
        <div class="btnrow"><button class="btn sm" data-act="clanTab" data-id="ops">Операции</button><button class="btn sm" data-act="clanTab" data-id="rb">Рейтинговые бои</button></div></div></div>
    <div class="c2card"><h3>Последние события</h3>${(V.log || []).slice(0, 6).map(l => `<p class="c2ev"><small>${c2t(l.at)}</small> ${esc(l.text)}</p>`).join('') || '<p class="muted">Пока тихо.</p>'}<button class="btn sm dim" data-act="clanTab" data-id="hist">Вся история</button></div>
  </div>`;
}
/** схема базы: стадия лагеря, здания — кликабельные (на обзоре — уменьшенная) */
/** рисованный клановый лагерь: фон и картинки зданий из личного лагеря (assets/camp), таблички «значок · название · уровень» */
// [x, основание y, ширина картинки] в сцене 1050×360; задний ряд рисуется первым (картинки — свои, assets/clan, js/clan-art.js)
const C2_SPOT = { tower: [80, 150, 120], intel: [290, 152, 165], walls: [430, 126, 190], mines: [610, 140, 150], radar: [800, 152, 160], bunker: [975, 146, 140],
  barracks: [165, 250, 210], hq: [525, 250, 290], depot: [885, 250, 210],
  workshop: [100, 354, 195], train: [310, 354, 200], arsenal: [525, 358, 205], power: [740, 354, 180], med: [950, 354, 195] };
const C2_GLYPH = {
  hq: '<path d="M4 15V8l6-4 6 4v7z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 15v-4h4v4" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  barracks: '<path d="M3 15h14M4 15V8h12v7M6 8V5h8v3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 11h2M11 11h2" stroke="currentColor" stroke-width="1.6"/>',
  depot: '<path d="M3 7l7-3 7 3v8H3z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 15v-5h8v5M6 12.5h8" stroke="currentColor" stroke-width="1.4" fill="none"/>',
  arsenal: '<path d="M5 16V7q1.5-3 3 0v9zM9 16V7q1.5-3 3 0v9zM13 16V7q1.5-3 3 0v9z" fill="currentColor"/>',
  workshop: '<path d="M5 15l6-6M12 4a3 3 0 1 0 3 3l-2 .5-1.5-1.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 15l-7-7" stroke="currentColor" stroke-width="1.8"/>',
  power: '<path d="M11 3L5 11h4l-1 6 6-8h-4z" fill="currentColor"/>',
  med: '<circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 6v8M6 10h8" stroke="currentColor" stroke-width="2.2"/>',
  intel: '<circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="2" fill="currentColor"/><path d="M10 3.5v3M10 13.5v3M3.5 10h3M13.5 10h3" stroke="currentColor" stroke-width="1.4"/>',
  train: '<circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r=".9" fill="currentColor"/>',
  radar: '<path d="M4 15a8 8 0 0 1 8-8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 9l6 6M9 14l5-9 2 1" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  bunker: '<path d="M3 15a7 7 0 0 1 14 0z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 12h6" stroke="currentColor" stroke-width="2"/>',
  tower: '<path d="M6 16l2-9h4l2 9M5 7h10M7 4h6v3H7z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  mines: '<circle cx="10" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 4v3M5 5l2 2M15 5l-2 2" stroke="currentColor" stroke-width="1.6"/>',
  walls: '<path d="M3 15V8h3v2h2V8h4v2h2V8h3v7z" fill="none" stroke="currentColor" stroke-width="1.5"/>'
};
const C2_LOCK = '<path d="M6.5 9V7a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="5" y="9" width="10" height="7.5" rx="1.5" fill="currentColor"/>';
/** табличка здания: круг со значком, название, строка уровня; ghost — серая «(скоро)» */
function c2Plate(x, y, b, sub, cls, mini) {
  const nm = b.n, w = Math.max(nm.length * 8.6, sub.length * 7) + 52, h = 40;
  return `<g class="c2pl ${cls}" transform="translate(${Math.max(6, Math.min(1044 - w, x - w / 2)).toFixed(1)} ${Math.max(4, y - h / 2).toFixed(1)})"${mini ? '' : ` data-act="c2Bld" data-id="${b.id}" role="button" tabindex="0"`}><title>${esc(nm)} — ${esc(sub)}</title>
    <rect width="${w.toFixed(1)}" height="${h}" rx="7" class="bgp"/><circle cx="20" cy="20" r="15" class="ic"/><g transform="translate(8 8) scale(1.2)" class="gl">${cls.includes('lock') ? C2_LOCK : C2_GLYPH[b.id] || ''}</g>
    <text x="42" y="18" class="n">${esc(nm)}</text><text x="42" y="33" class="s">${esc(sub)}</text></g>`;
}
function c2Scene(X, mini) {
  if (typeof CLAN_ART === 'undefined' || !CLAN_ART.bg) return null;
  const A = CLAN_ART, V = CLAN_ART_V, B = Object.fromEntries(X.camp.bld.map(b => [b.id, b])), now = Date.now();
  const order = Object.keys(C2_SPOT).filter(id => B[id]).sort((a, b) => C2_SPOT[a][1] - C2_SPOT[b][1]);
  let spr = '', plates = '';
  for (const id of order) {
    const b = B[id], [x, y, w0] = C2_SPOT[id], built = b.lvl > 0, busy = !!b.job, locked = !!b.lock && !built, sk = id;
    if (A[sk] && w0 && (built || busy)) {
      const [aw, ah] = A[sk], w = w0 * (built ? 1 : 0.92), h = w * ah / aw, x0 = x - w / 2, y0 = y - h;
      spr += `<g class="c2spr${built ? '' : ' ghost'}${busy ? ' busy' : ''}"${mini ? '' : ` data-act="c2Bld" data-id="${id}" role="button" tabindex="-1"`}><image href="assets/clan/${sk}.webp?v=${V}" x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>${busy ? `<rect x="${(x0 + w * .1).toFixed(1)}" y="${(y0 + h * .15).toFixed(1)}" width="${(w * .8).toFixed(1)}" height="${(h * .8).toFixed(1)}" rx="4" class="scaf"/>` : ''}</g>`;
    }
    if (mini && !built) continue;
    const sub = busy ? 'стройка · ' + c2left(b.job.ends - now) : built ? 'ур. ' + b.lvl : locked ? '(скоро)' : 'не построено';
    const py = w0 ? Math.min(336, y - (A[sk] ? w0 * A[sk][1] / A[sk][0] : 60) * .2) : y;
    plates += c2Plate(x, py, b, sub, (built ? 'on' : locked ? 'lock' : 'off') + (busy ? ' busy' : ''), mini);
  }
  return `<div class="c2sw"><svg class="c2scene${mini ? ' c2mini' : ''}" viewBox="0 0 1050 360" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Клановый лагерь: ${esc(X.camp.stages[X.camp.stage].n)}">
    <defs><radialGradient id="c2vig" cx="50%" cy="55%" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".6"/></radialGradient></defs>
    <image href="assets/clan/bg.webp?v=${V}" x="-10" y="-20" width="1070" height="400" preserveAspectRatio="none"/><g transform="scale(-1 1)"><image href="assets/clan/bg.webp?v=${V}" x="10" y="-20" width="1070" height="400" preserveAspectRatio="none"/><image href="assets/clan/bg.webp?v=${V}" x="-2130" y="-20" width="1070" height="400" preserveAspectRatio="none"/></g>${spr}<rect x="-40" y="-30" width="1130" height="420" fill="url(#c2vig)" pointer-events="none"/>${plates}</svg></div>`;
}
function c2Base(X, mini) {
  const sc = c2Scene(X, mini); if (sc) return sc;
  const B = Object.fromEntries(X.camp.bld.map(b => [b.id, b])), st = X.camp.stage;
  const P = { hq: [50, 46], barracks: [24, 30], depot: [76, 30], arsenal: [22, 66], workshop: [78, 66], power: [88, 48], med: [36, 82], intel: [64, 82], train: [12, 48], tower: [8, 12], bunker: [92, 12], radar: [50, 10], mines: [50, 96], walls: [30, 8] };
  const ring = 30 + st * 8;
  const marks = Object.entries(P).map(([id, [x, y]]) => { const b = B[id]; if (!b) return ''; const built = b.lvl > 0, busy = !!b.job, locked = !!b.lock && !built;
    return `<g class="c2bm${built ? ' on' : ''}${busy ? ' busy' : ''}${locked ? ' lock' : ''}" ${mini ? '' : `data-act="c2Bld" data-id="${id}" role="button" tabindex="0"`} transform="translate(${x} ${y})"><rect x="-6" y="-4.5" width="12" height="9" rx="1.5"/><text y="1.6">${built ? b.lvl : locked ? '🔒' : '+'}</text>${mini ? '' : `<text class="c2bn" y="8.5">${esc(b.n.split(' ')[0])}</text>`}</g>`; }).join('');
  return `<svg class="c2base${mini ? ' mini' : ''} st${st}" viewBox="0 0 100 104" role="img" aria-label="Клановый лагерь: ${esc(X.camp.stages[st].n)}">
    <rect x="1" y="1" width="98" height="102" rx="4" class="c2gnd"/><ellipse cx="50" cy="52" rx="${ring + 16}" ry="${ring + 10}" class="c2fence"/>${st >= 2 ? `<ellipse cx="50" cy="52" rx="${ring + 20}" ry="${ring + 14}" class="c2fence c2f2"/>` : ''}
    <path d="M50 52 L24 30 M50 52 L76 30 M50 52 L22 66 M50 52 L78 66 M50 52 L36 82 M50 52 L64 82" class="c2road"/>${marks}</svg>`;
}

/* ---------- Состав ---------- */
function c2Roster(V) {
  const X = V.x5, R = X.roles2, rk = X.rank, my = V.me.role, st = X.stat || {}, pw = X.pw || {};
  const sorts = { role: (a, b) => rk[b.role] - rk[a.role] || b.lvl - a.lvl, lvl: (a, b) => b.lvl - a.lvl, pw: (a, b) => ((pw[b.uid] || {}).p || 0) - ((pw[a.uid] || {}).p || 0), bank: (a, b) => (b.c + b.nx * 1000) - (a.c + a.nx * 1000),
    camp: (a, b) => ((st[b.uid] || {}).camp_pts || 0) - ((st[a.uid] || {}).camp_pts || 0), ops: (a, b) => ((st[b.uid] || {}).ops_n || 0) - ((st[a.uid] || {}).ops_n || 0), rb: (a, b) => ((st[b.uid] || {}).rb_n || 0) - ((st[a.uid] || {}).rb_n || 0), seen: (a, b) => (b.online - a.online) || b.seen - a.seen };
  let L = V.members.slice(); if (c2.filt === 'on') L = L.filter(m => m.online); else if (c2.filt !== 'all') L = L.filter(m => m.role === c2.filt);
  L.sort(sorts[c2.sort] || sorts.role);
  const canKick = c2can(X, 'kick'), canRole = c2can(X, 'roles');
  const appsH = c2can(X, 'apps') && V.apps.length ? `<div class="c2card"><h3>Заявки (${V.apps.length})</h3>${V.apps.map(a => `<div class="clapp"><b class="plk" role="button" tabindex="0" data-act="player" data-uid="${a.uid}" data-name="${esc(a.name)}">${esc(a.name)}</b><span class="muted">ур. ${a.lvl}</span><span class="muted">${c2ago(a.at)}</span><button class="btn sm hot" data-act="clanAccept" data-id="${a.uid}">Принять</button><button class="btn sm dim" data-act="clanDecline" data-id="${a.uid}">Отклонить</button></div>`).join('')}</div>` : '';
  const th = (k, t) => `<button class="${c2.sort === k ? 'on' : ''}" data-act="c2Sort" data-id="${k}">${t}</button>`;
  return appsH + `<div class="c2bar"><span class="muted">Сортировка:</span>${th('role', 'звание')}${th('lvl', 'уровень')}${th('pw', 'мощь')}${th('bank', 'казна')}${th('camp', 'лагерь')}${th('ops', 'операции')}${th('rb', 'рейт. бои')}${th('seen', 'активность')}
    <select data-c2="filt" aria-label="Фильтр"><option value="all">все</option><option value="on"${c2.filt === 'on' ? ' selected' : ''}>в сети</option>${Object.entries(R).map(([k, n]) => `<option value="${k}"${c2.filt === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
  <div class="c2tbl c2ros"><div class="c2th"><span>Боец</span><span>Ур.</span><span>Звание</span><span>Рейтинг</span><span>Мощь</span><span>Активность</span><span>В клане</span><span>Казна</span><span>Лагерь</span><span>Операции</span><span>Рейт. бои</span></div>
  ${L.map(m => { const s = st[m.uid] || {}, p = pw[m.uid] || {}, open = c2.open === m.uid;
    return `<div class="c2tr${m.me ? ' me' : ''}${open ? ' open' : ''}" data-act="c2Mem" data-id="${m.uid}" role="button" tabindex="0"><span><i class="cldot${m.online ? ' on' : ''}"></i><b>${typeof nickH === 'function' ? nickH(m.name, m.sup, m.nf) : esc(m.name)}</b></span><span>${m.lvl}</span><span class="c2role r${rk[m.role]}">${esc(R[m.role] || m.role)}</span><span>${fmt(p.r || 0)}</span><span>${fmt(p.p || 0)}</span>
      <span>${m.online ? '<b class="ok">в сети</b>' : c2ago(m.seen)}</span><span>${new Date(m.joined).toLocaleDateString('ru-RU')}</span><span>${fmt(m.c)} кр${m.nx ? ' · ' + m.nx + ' 💎' : ''}${s.contrib_res ? ' · ' + fmt(s.contrib_res) + ' рес.' : ''}</span><span>${fmt(s.camp_pts || 0)}</span><span>${s.ops_n || 0}</span><span>${s.rb_n || 0}${s.rb_w ? ' (' + s.rb_w + ' поб.)' : ''}</span></div>
    ${open ? `<div class="c2det"><div class="c2dl"><span>Побед в составе клана: <b>${m.wins}</b></span><span>Миссий: <b>${m.missions || 0}</b></span><span>Опыта клану: <b>${fmt(s.xp_given || 0)}</b></span><span>Заданий: <b>${s.tasks_n || 0}</b></span><span>Рейт. урон: <b>${fmt(s.rb_dmg || 0)}</b></span><span>Устранено: <b>${s.rb_kills || 0}</b></span>
      <span>Активность: сегодня <b>${((X.act || {})[m.uid] || {}).d || 0}</b>, неделя <b>${((X.act || {})[m.uid] || {}).w || 0}</b>, месяц <b>${((X.act || {})[m.uid] || {}).m || 0}</b></span></div>
      <div class="btnrow"><button class="btn sm" data-act="player" data-uid="${m.uid}" data-name="${esc(m.name)}">Персонаж</button>
      ${!m.me && canRole && rk[m.role] < rk[my] ? `<select class="clrolesel" data-uid="${m.uid}">${Object.entries(R).filter(([k]) => rk[k] < rk[my]).map(([k, n]) => `<option value="${k}"${m.role === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><button class="btn sm" data-act="clanRole" data-id="${m.uid}">Сменить звание</button>` : ''}
      ${!m.me && my === 'leader' ? (armed === 'c2lead' + m.uid ? `<button class="btn sm hot" data-act="c2Lead" data-id="${m.uid}">Точно передать командование ${esc(m.name)}?</button><button class="btn sm dim" data-act="disarm">Нет</button>` : `<button class="btn sm dim" data-act="arm" data-id="c2lead${m.uid}">Передать командование</button>`) : ''}
      ${!m.me && canKick && rk[m.role] < rk[my] ? `<button class="btn sm dim" data-act="clanKick" data-id="${m.uid}">Исключить</button>` : ''}</div></div>` : ''}`; }).join('')}</div>
  ${c2can(X, 'invite') ? '<p class="muted clhint">Пригласить игрока — кнопка «В клан» в его карточке (ник в чате, рейтинге или битвах).</p>' : ''}`;
}

/* ---------- Лагерь ---------- */
function c2Camp(V) {
  const X = V.x5, K = X.camp, have = Object.assign({ c: V.clan.bankC }, X.res), canB = c2can(X, 'build'), canP = c2can(X, 'prod');
  const st = K.stages, sel = c2.bld && K.bld.find(b => b.id === c2.bld);
  const bcard = b => { const N = b.next, job = b.job, pct = job ? Math.min(100, (Date.now() - job.start) / (job.ends - job.start) * 100) : 0;
    return `<article class="c2b${b.lvl ? ' on' : ''}${b.lock && !b.lvl ? ' lock' : ''}${sel && sel.id === b.id ? ' sel' : ''}" id="c2b-${b.id}"><header><b>${esc(b.n)}</b><span class="muted">${b.lvl}/${b.max}${b.def ? ' · оборона' : ''}</span></header><p>${esc(b.text)}</p>
      ${b.perk ? `<p class="c2eff">Бонус сейчас: <b>${b.eff ? b.eff + ' ур. эффекта' : 'нет'}</b>${b.lvl > 5 ? ' (больше 5 не растёт)' : ''}</p>` : ''}
      ${job ? `<div class="c2prog"><i style="width:${pct.toFixed(1)}%"></i><span>Строится → ${b.lvl + 1} ур. · ${c2left(job.ends - Date.now())}</span></div>`
      : N ? `<div class="c2next"><small>Следующий уровень ${N.lvl}: ${N.min} мин</small><div class="c2rs">${c2resH(N.cost, X, have)}</div>${b.lock ? `<p class="c2why">${esc(b.lock)}</p>` : b.why ? `<p class="c2why">${esc(b.why)}</p>` : ''}
        ${canB && !b.lock && !b.why ? `<button class="btn sm hot" data-act="c2Build" data-id="${b.id}">${b.lvl ? 'Улучшить' : 'Построить'}</button>` : ''}</div>` : '<span class="tag ok">максимум</span>'}</article>`; };
  return `<div class="c2camp"><div class="c2card c2bw"><h3>«${esc(st[K.stage].n)}» <small class="muted">стадия ${K.stage + 1} из 5 · штаб ${K.hq} ур.</small></h3>
      <div class="c2stg">${st.map((s, i) => `<span class="${i === K.stage ? 'on cur' : i < K.stage ? 'on' : ''}" title="Штаб ${s.hq} ур.">${i > K.stage ? '<svg viewBox="0 0 20 20" aria-hidden="true">' + C2_LOCK + '</svg>' : ''}${esc(s.n)}</span>`).join('')}</div>${c2Base(X)}
      <p class="muted clhint">Нажмите здание на схеме. Бригад: ${K.jobs.filter(j => j.kind === 'build').length}/${K.slots} · линий производства: ${K.jobs.filter(j => j.kind === 'prod').length}/${K.lines}. Стройку оплачивает казна, она идёт, даже если все вышли из игры.</p></div>
    <div class="c2res">${Object.entries(X.res).map(([k, n]) => `<div><small>${esc(X.resN[k])}</small><b>${fmt(n)}</b><i style="width:${Math.min(100, n / X.resCap * 100)}%"></i></div>`).join('')}<div><small>Вместимость склада</small><b>${fmt(X.resCap)}</b></div></div>
    <div class="c2bgrid">${K.bld.map(bcard).join('')}</div>
    <div class="c2card"><h3>Производство</h3><p class="muted clhint">Линий: ${K.lines} (генераторная). Сырьё — из казны, продукция — в ресурсы клана или на склад клана.</p>
      ${K.jobs.filter(j => j.kind === 'prod').map(j => `<div class="c2prog"><i style="width:${Math.min(100, (Date.now() - j.start) / (j.ends - j.start) * 100).toFixed(1)}%"></i><span>${esc(j.n)} · ${c2left(j.ends - Date.now())}</span></div>`).join('')}
      <div class="c2plist">${K.prod.map(p => `<div class="c2p${p.ok ? '' : ' lock'}"><b>${esc(p.n)}</b><small>${esc(p.bldN)} ${p.lvl}+ ур. · ${p.min} мин</small><div class="c2rs">${c2resH(p.in, X, have)}</div>${canP && p.ok ? `<button class="btn sm" data-act="c2Prod" data-id="${p.id}">Запустить</button>` : p.ok ? '' : '<small class="c2why">Нужно здание</small>'}</div>`).join('')}</div></div>
    <div class="c2card"><h3>Задания снабжения</h3><p class="muted clhint">Вылазка за ресурсами для клана: тратит энергию, ресурсы — в казну. Осталось сегодня: <b>${X.supply.left}</b> из ${X.supply.max}.</p>
      <div class="c2plist">${X.supply.list.map(s => `<div class="c2p"><b>${esc(s.n)}</b><small>⚡ ${s.energy} энергии</small><div class="c2rs">${c2resH(s.res, X)}</div><button class="btn sm${X.supply.left ? ' hot' : ''}" data-act="c2Supply" data-id="${s.id}" ${X.supply.left ? '' : 'disabled'}>Отправиться</button></div>`).join('')}</div></div></div>`;
}

/* ---------- Казна ---------- */
function c2Bank(V, oldBody) {
  const X = V.x5, C = V.clan, sw = `<div class="clsw"><button class="${c2.sub === 'bank' ? 'on' : ''}" data-act="c2Sub" data-id="bank">Казна</button><button class="${c2.sub === 'store' ? 'on' : ''}" data-act="c2Sub" data-id="store">Склад клана</button><button class="${c2.sub === 'shop' ? 'on' : ''}" data-act="c2Sub" data-id="shop">Магазин клана</button></div>`;
  void sw; c2.sub = 'bank';
  const mine = { c: S.credits, nx: S.nx || 0, wood: (S.res || {}).wood || 0, coal: (S.res || {}).coal || 0, iron: (S.res || {}).iron || 0, chips: (S.res || {}).chips || 0, parts: S.parts || 0, supplies: S.supplies || 0 };
  const top = V.members.slice().sort((a, b) => (b.c + b.nx * 1000 + ((X.stat[b.uid] || {}).contrib_res || 0) * 20) - (a.c + a.nx * 1000 + ((X.stat[a.uid] || {}).contrib_res || 0) * 20)).slice(0, 8);
  const tin = X.tx.filter(t => t.dir === 'in').slice(0, 5), tout = X.tx.filter(t => t.dir === 'out').slice(0, 5);
  const row = t => `<div class="c2tx ${t.dir}"><small>${c2t(t.at)}</small><span>${esc(t.name || 'клан')}</span><b>${t.dir === 'in' ? '+' : '−'}${fmt(t.amount)} ${esc((X.curN[t.cur] || t.cur).toLowerCase())}</b><span class="muted">${fmt(t.bal0)} → ${fmt(t.bal1)}</span><span>${esc(t.purpose)}</span></div>`;
  const D = c2.don;
  return `<div class="c2kpi"><div><small>кредиты</small><b>${fmt(C.bankC)}</b></div><div><small>алмазы</small><b>${fmt(C.bankNx)} 💎</b></div>${Object.entries(X.res).map(([k, n]) => `<div><small>${esc(X.resN[k].toLowerCase())}</small><b>${fmt(n)}</b></div>`).join('')}</div>
    <div class="c2two"><div class="c2card"><h3>Пополнить казну</h3>
      ${D ? `<div class="c2conf"><p><b>Проверьте взнос:</b></p>${Object.entries(D).filter(([, n]) => n > 0).map(([k, n]) => `<p>${esc(X.curN[k] || k)}: <b>${fmt(n)}</b> · у вас останется <b>${fmt(mine[k] - n)}</b></p>`).join('')}<p class="muted">Назначение: общая казна клана — стройка, производство, операции. Вывести обратно в личный баланс нельзя.</p>
        <div class="btnrow"><button class="btn hot" data-act="c2DonGo">Подтвердить взнос</button><button class="btn dim" data-act="c2DonX">Изменить</button></div></div>`
      : `<div class="c2don">${Object.keys(mine).map(k => `<label>${esc(X.curN[k] || k)}<input data-don="${k}" type="number" min="0" max="${Math.floor(mine[k])}" placeholder="0"><small>у вас ${fmt(Math.floor(mine[k]))}</small></label>`).join('')}</div><button class="btn hot" data-act="c2Don">Внести…</button>`}</div>
      <div class="c2card"><h3>Вклад участников</h3>${top.map((m, i) => `<p class="c2ev"><b>${i + 1}. ${esc(m.name)}</b> — ${fmt(m.c)} кр${m.nx ? ', ' + m.nx + ' 💎' : ''}${(X.stat[m.uid] || {}).contrib_res ? ', ресурсов ' + fmt(X.stat[m.uid].contrib_res) : ''}</p>`).join('')}
        <p class="muted">Всего взносов: ${fmt(V.members.reduce((a, m) => a + m.c, 0))} кр, ${fmt(V.members.reduce((a, m) => a + m.nx, 0))} 💎</p></div></div>
    <div class="c2two"><div class="c2card"><h3>Последние поступления</h3>${tin.map(row).join('') || '<p class="muted">Пока нет.</p>'}</div><div class="c2card"><h3>Последние расходы</h3>${tout.map(row).join('') || '<p class="muted">Пока нет.</p>'}</div></div>
    <div class="c2card"><h3>Журнал казны</h3><div class="c2txl">${X.tx.map(row).join('') || '<p class="muted">Записей пока нет.</p>'}</div></div>`;
}

/* ---------- Рейтинговые бои ---------- */
function c2Rb(V) {
  const X = V.x5, R = X.rb, now = Date.now();
  if (!R) return '<div class="c2card"><p class="muted">Ближайшее рейтинговое событие ещё не назначено.</p></div>';
  const ST = { wait: 'скоро регистрация', reg: 'идёт регистрация', lock: 'состав зафиксирован', run: 'идут бои', done: 'завершено', cancelled: 'отменено', paused: 'приостановлено администратором' };
  const canReg = c2can(X, 'rbReg'), canLine = c2can(X, 'rbLine');
  let order = c2.order && c2.order.ev === R.id ? c2.order.ids : R.regs.map(r => r.uid); const byUid = Object.fromEntries(R.regs.map(r => [r.uid, r])); order = order.filter(u => byUid[u]).concat(R.regs.map(r => r.uid).filter(u => !order.includes(u)));
  const times = `<div class="c2kpi"><div><small>регистрация</small><b>${c2t(R.regOpen)}</b></div><div><small>закрытие</small><b>${c2t(R.regClose)}</b></div><div><small>1-й этап</small><b>${c2t(R.start)}</b></div><div><small>этапы</small><b>${R.stage}/${R.stages} · через ${R.gap} мин</b></div><div><small>очки клана</small><b>${R.pts}</b></div>
    ${['reg', 'lock', 'run', 'wait'].includes(R.status) ? `<div><small>${R.status === 'wait' ? 'до регистрации' : R.status === 'reg' ? 'до закрытия' : 'до следующего боя'}</small><b>${c2left((R.status === 'wait' ? R.regOpen : R.status === 'reg' ? R.regClose : R.next) - now)}</b></div>` : ''}</div>`;
  const regH = `<div class="c2card"><h3>Боевой состав (${R.regs.length}/${R.cap})</h3>
    <p class="muted clhint">На поле одновременно — до ${R.onField} бойцов клана. Погибшего сменяет следующий из очереди; у каждого одна жизнь в бою. Можно выйти и вдвоём, и одному — ботов не добавляем. Снимок бойца (снаряжение, характеристики, бонусы его лагеря) фиксируется при закрытии регистрации.</p>
    ${R.status === 'reg' ? `<div class="btnrow">${canReg ? (R.reg ? '<button class="btn sm dim" data-act="c2RbClan" data-id="off">Снять клан с события</button>' : '<button class="btn sm hot" data-act="c2RbClan">Зарегистрировать клан</button>') : ''}
      ${R.reg ? (R.me ? '<button class="btn sm dim" data-act="c2RbReady" data-id="off">Выйти из списка</button>' : '<button class="btn sm hot" data-act="c2RbReady">Подтвердить готовность</button>') : '<span class="muted">Клан ещё не зарегистрирован.</span>'}</div>` : ''}
    <ol class="c2line">${order.map((u, i) => { const r = byUid[u]; return `<li class="${i < R.onField ? 'fld' : 'rsv'}${r.me ? ' me' : ''}"><span>${i < R.onField ? 'на поле' : 'резерв ' + (i - R.onField + 1)}</span><b>${esc(r.name)}</b>${canLine && R.status === 'reg' ? `<button class="btn sm dim" data-act="c2RbMv" data-id="${u}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Выше">↑</button><button class="btn sm dim" data-act="c2RbMv" data-id="${u}" data-d="1" ${i < order.length - 1 ? '' : 'disabled'} aria-label="Ниже">↓</button>` : ''}</li>`; }).join('') || '<li class="muted">Пока никого.</li>'}</ol>
    ${canLine && R.status === 'reg' && c2.order && c2.order.ev === R.id ? '<button class="btn sm hot" data-act="c2RbSave">Сохранить очередь</button>' : ''}</div>`;
  const tbl = `<div class="c2card"><h3>Таблица</h3><div class="c2tbl c2rbt"><div class="c2th"><span>#</span><span>Клан</span><span>Бойцов</span><span>В</span><span>Н</span><span>П</span><span>Устранено</span><span>Очки</span></div>
    ${R.table.map((t, i) => `<div class="c2tr${t.clan === V.clan.id ? ' me' : ''}"><span>${t.place || i + 1}</span><span>${clanEmb(t.emb, t.col, false, t.img, t.clan)} ${esc(t.name)} [${esc(t.tag)}]</span><span>${t.n}</span><span>${t.w}</span><span>${t.d}</span><span>${t.l}</span><span>${t.kills}</span><span><b>${t.pts}</b></span></div>`).join('') || '<p class="muted">Кланы ещё не зарегистрировались.</p>'}</div>
    <p class="muted clhint">Победа — 3 очка, ничья — 1, поражение — 0. При равенстве: победы, устранённые противники, оставшиеся бойцы, сила соперников.</p></div>`;
  const ms = R.matches, cur = ms.find(m => m.id === c2.match) || ms.find(m => m.status === 'run') || null;
  const mlist = `<div class="c2card"><h3>Бои клана</h3>${ms.map(m => `<button class="c2mt${cur && cur.id === m.id ? ' on' : ''}" data-act="c2Match" data-id="${m.id}"><span>Этап ${m.stage}</span><b>${m.foe ? esc(m.foe.name) + ' [' + esc(m.foe.tag) + ']' : 'без соперника'}</b><span>${m.status === 'bye' ? 'пропуск' : m.status === 'wait' ? 'ждёт' : m.status === 'run' ? '<b class="ok">идёт</b>' : m.res === 'W' ? '<b class="ok">победа</b>' : m.res === 'D' ? 'ничья' : 'поражение'}</span></button>`).join('') || '<p class="muted">Боёв пока не было.</p>'}</div>`;
  return `<h3 class="c2h">${esc(R.name)} <small class="muted">— ${ST[R.status] || R.status}</small></h3>${times}<div class="c2two">${regH}<div>${mlist}${cur && cur.units ? c2Fight(cur, V) : ''}</div></div>${tbl}`;
}
/** просмотр боя: бойцы обеих сторон, здоровье по кадрам, выход резерва, счёт, итог (сервер присылает только уже показанные кадры) */
function c2Fight(m, V) {
  const shown = m.status === 'done' ? m.ticks : Math.min(m.ticks || 0, Math.floor((Date.now() - m.at) / (m.tickMs || 250)));
  const fr = m.frames.filter(f => f[0] <= shown).pop() || [0, []], hp = Object.fromEntries(fr[1]), ev = m.ev.filter(e => e[0] <= shown);
  const out = new Set(ev.filter(e => e[1] === 'down').map(e => e[2])), inn = new Set(ev.filter(e => e[1] === 'rsv').map(e => e[2]));
  const me = m.side, foe = me === 'A' ? 'E' : 'A', nm = id => (m.units.find(u => u.id === id) || {}).name || id;
  const col = sd => { const U = m.units.filter(u => u.side === sd); return U.map((u, i) => { const live = hp[u.id] != null, dead = out.has(u.id), wait = !live && !dead;
    return `<div class="c2u${dead ? ' dead' : wait ? ' wait' : ''}"><span>${dead ? '✝' : wait ? 'резерв' : 'на поле'}</span><b>${esc(u.name)}</b><small>${CLROLE ? (CLROLE[u.cls] || '') : ''} · ур. ${u.lvl}</small><i style="width:${live ? hp[u.id] : 0}%"></i></div>`; }).join(''); };
  const left = sd => m.units.filter(u => u.side === sd && !out.has(u.id)).length;
  const log = ev.slice(-8).reverse().map(e => `<p><small>${Math.round(e[0] * (m.tickMs || 250) / 1000)} с</small> ${e[1] === 'down' ? esc(nm(e[2])) + ' выбывает' + (e[3] ? ' (' + esc(nm(e[3])) + ')' : '') : esc(nm(e[2])) + ' выходит из резерва'}</p>`).join('');
  const res = m.status === 'done' ? `<div class="c2res2 ${m.res}"><b>${m.res === 'W' ? 'Победа' : m.res === 'D' ? 'Ничья' : 'Поражение'}</b> · ${Math.round(m.ticks * (m.tickMs || 250) / 1000)} с${m.timeout ? ' (время вышло)' : ''} · осталось бойцов: ${me === 'A' ? m.leftA : m.leftE} против ${me === 'A' ? m.leftE : m.leftA}
      <div class="c2best">${m.units.slice().sort((a, b) => ((m.st[b.id] || {}).k || 0) - ((m.st[a.id] || {}).k || 0) || ((m.st[b.id] || {}).dd || 0) - ((m.st[a.id] || {}).dd || 0)).slice(0, 6).map(u => `<span class="${u.side === me ? 'my' : ''}">${esc(u.name)}: устранил ${(m.st[u.id] || {}).k || 0}, урон ${fmt((m.st[u.id] || {}).dd || 0)}, получил ${fmt((m.st[u.id] || {}).dt || 0)}</span>`).join('')}</div></div>` : `<p class="muted">Бой идёт: ${Math.round(shown * (m.tickMs || 250) / 1000)} с. Наблюдать может весь клан; вмешаться нельзя.</p>`;
  return `<div class="c2card c2fight"><h3>Этап ${m.stage}: ${esc(V.clan.name)} — ${m.foe ? esc(m.foe.name) : '?'} <small class="muted">${left(me)} : ${left(foe)}</small></h3>${res}<div class="c2sides"><div>${col(me)}</div><div class="c2vs">VS</div><div>${col(foe)}</div></div><div class="c2log">${log}</div></div>`;
}

/* ---------- Задания ---------- */
function c2Tasks(V) {
  const X = V.x5, grp = { d: 'Ежедневные', w: 'Еженедельные', a: 'Долгосрочные цели' };
  const rw = r => [r.xp ? '+' + fmt(r.xp) + ' опыта клану' : '', r.c ? fmt(r.c) + ' кр в казну' : '', ...Object.entries(r.res || {}).map(([k, n]) => fmt(n) + ' ' + (X.resN[k] || k).toLowerCase())].filter(Boolean).join(', ');
  return Object.entries(grp).map(([p, t]) => `<div class="c2card"><h3>${t}</h3>${X.tasks.filter(x => x.per === p).map(x => `<div class="c2task${x.done ? ' done' : ''}"><div><b>${esc(x.n)}</b><small>${rw(x.rw)}</small></div><div class="c2prog"><i style="width:${Math.min(100, x.prog / x.goal * 100)}%"></i><span>${fmt(x.prog)} / ${fmt(x.goal)}</span></div>
    ${x.claimed ? '<span class="tag ok">получено</span>' : x.done ? `<button class="btn sm hot" data-act="c2Task" data-id="${x.id}">Забрать</button>` : ''}</div>`).join('')}</div>`).join('') + '<p class="muted clhint">Задания выполняет весь клан: миссии, PvP, взносы, снабжение, операции, рейтинговые бои. Награду забирает любой участник — один раз за период.</p>';
}

/* ---------- Статистика ---------- */
function c2Stats(V) {
  const X = V.x5, st = X.stat || {}, A = X.act || {}, k = c2.sk || 'w';
  const cats = [['d', 'Сегодня'], ['w', 'Неделя'], ['m', 'Месяц'], ['rb', 'Рейтинговые бои'], ['ops', 'Операции'], ['camp', 'Лагерь'], ['bank', 'Казна']];
  const val = m => k === 'd' || k === 'w' || k === 'm' ? ((A[m.uid] || {})[k] || 0) : k === 'rb' ? ((st[m.uid] || {}).rb_kills || 0) * 3 + ((st[m.uid] || {}).rb_w || 0) * 2 + ((st[m.uid] || {}).rb_n || 0) : k === 'ops' ? (st[m.uid] || {}).ops_n || 0 : k === 'camp' ? (st[m.uid] || {}).camp_pts || 0 : m.c + m.nx * 1000 + ((st[m.uid] || {}).contrib_res || 0) * 20;
  const L = V.members.slice().sort((a, b) => val(b) - val(a));
  return `<div class="clsw"><button class="on" data-act="clanTab" data-id="stats">Бойцы клана</button><button data-act="clanTab" data-id="list">Рейтинг кланов</button></div>
    <div class="c2bar">${cats.map(([id, t]) => `<button class="${k === id ? 'on' : ''}" data-act="c2Sk" data-id="${id}">${t}</button>`).join('')}</div>
    <p class="muted clhint">Активность — бои, миссии, снабжение, операции, взносы. Вклад деньгами — только одна из категорий: боевой вклад и активность считаются отдельно.</p>
    <div class="c2tbl c2st"><div class="c2th"><span>#</span><span>Боец</span><span>Очки</span><span>Побед</span><span>Устранено</span><span>Урон</span><span>Опыт клану</span><span>Задания</span></div>
    ${L.map((m, i) => { const s = st[m.uid] || {}; return `<div class="c2tr${m.me ? ' me' : ''}"><span>${i + 1}</span><span>${esc(m.name)}</span><span><b>${fmt(val(m))}</b></span><span>${m.wins}</span><span>${s.rb_kills || 0}</span><span>${fmt(s.rb_dmg || 0)}</span><span>${fmt(s.xp_given || 0)}</span><span>${s.tasks_n || 0}</span></div>`; }).join('')}</div>
    <div class="c2kpi"><div><small>рейтинговые бои клана</small><b>${X.rbTotal.w}В ${X.rbTotal.d}Н ${X.rbTotal.l}П</b></div><div><small>операций завершено</small><b>${V.clan.opsDone || 0}</b></div><div><small>опыт за всё время</small><b>${fmt(V.clan.xp + 0)}</b></div></div>`;
}

/* ---------- История ---------- */
const C2_KINDS = { '': 'Все события', join: 'Вступление', leave: 'Выход', kick: 'Исключение', role: 'Звания и полномочия', bank: 'Казна', build: 'Строительство', prod: 'Производство', supply: 'Снабжение', op: 'Операции', rb: 'Рейтинговые бои', task: 'Задания', notice: 'Объявления', set: 'Настройки', lvl: 'Уровень клана', create: 'Создание' };
function c2Hist(V) {
  if (!c2.hist) { c2HistLoad(); return '<p class="muted">Загружаем историю…</p>'; }
  return `<div class="c2bar"><select data-c2="hk" aria-label="Тип события">${Object.entries(C2_KINDS).map(([k, n]) => `<option value="${k}"${c2.hk === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
    <select data-c2="hw" aria-label="Участник"><option value="">Все участники</option>${V.members.map(m => `<option value="${m.uid}"${String(c2.hw) === String(m.uid) ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div class="c2card c2hl">${c2.hist.map(l => `<p class="c2ev"><small>${c2t(l.at)}</small> <span class="c2k">${esc(C2_KINDS[l.kind] || '')}</span> ${esc(l.text)}</p>`).join('') || '<p class="muted">Нет событий.</p>'}
    ${c2.hist.length && c2.hist.length % 60 === 0 ? '<button class="btn sm dim" data-act="c2HistMore">Показать ещё</button>' : ''}</div>`;
}
async function c2HistLoad(more) {
  const q = 'api/clan?hist=1' + (c2.hk ? '&kind=' + encodeURIComponent(c2.hk) : '') + (c2.hw ? '&who=' + (c2.hw | 0) : '') + (more && c2.hist && c2.hist.length ? '&before=' + c2.hist[c2.hist.length - 1].id : '');
  const r = await socApi('GET', q); if (r) { c2.hist = more ? (c2.hist || []).concat(r.log) : r.log; if (route === 'clan') render(); }
}

/* ---------- Управление (дополнение к прежней форме) ---------- */
function c2Set(V, oldBody) {
  const X = V.x5, my = V.me.role, P = X.perms, R = X.roles2;
  const notice = c2can(X, 'notice') ? `<div class="c2card"><h3>Объявление руководства</h3><textarea id="c2Not" maxlength="300" rows="2" placeholder="Сбор, планы, правила клана…">${esc(X.notice || '')}</textarea><div class="btnrow"><button class="btn sm hot" data-act="c2Notice">Опубликовать</button>${X.notice ? '<button class="btn sm dim" data-act="c2Notice" data-id="clear">Убрать</button>' : ''}</div></div>` : '';
  const join = my === 'leader' ? `<div class="c2card"><h3>Приём в клан</h3><select id="c2Join">${Object.entries((V.cfg || {}).joinModes || {}).map(([k, n]) => `<option value="${k}"${X.joinMode === k ? ' selected' : ''}>${n}</option>`).join('')}</select> <button class="btn sm" data-act="c2Join">Сохранить</button></div>` : '';
  const perms = my === 'leader' ? `<div class="c2card"><h3>Полномочия званий</h3><p class="muted clhint">Командир может всё; менять звания может только командир. Отметьте, что разрешено каждому званию. Проверяет сервер: кнопки без полномочия у бойца просто не сработают.</p>
    <div class="c2perm"><div class="c2pr"><span></span>${Object.entries(R).filter(([k]) => k !== 'leader').map(([k, n]) => `<b>${esc(n)}</b>`).join('')}</div>
    ${Object.entries(P.names).filter(([p]) => p !== 'roles').map(([p, n]) => `<div class="c2pr"><span>${esc(n)}</span>${Object.keys(R).filter(k => k !== 'leader').map(r => `<label><input type="checkbox" data-perm="${r}:${p}"${(P.byRole[r] || []).includes(p) ? ' checked' : ''}></label>`).join('')}</div>`).join('')}</div>
    <div class="btnrow">${Object.entries(R).filter(([k]) => k !== 'leader').map(([k, n]) => `<button class="btn sm dim" data-act="c2Perm" data-id="${k}">Сохранить: ${esc(n)}</button>`).join('')}</div></div>` : `<div class="c2card"><h3>Ваши полномочия</h3><p>${P.mine.length ? P.mine.map(p => esc(P.names[p])).join(', ') : 'Нет особых полномочий.'}</p></div>`;
  const dis = my === 'leader' ? `<div class="c2card c2danger"><h3>Роспуск клана</h3><p class="muted">Все бойцы выйдут из клана, казна и лагерь пропадут. Для защиты от случайного нажатия введите название клана.</p><input id="c2Dis" maxlength="40" placeholder="${esc(V.clan.name)}"> <button class="btn sm dim" data-act="c2Disband">Распустить</button></div>` : '';
  return notice + join + perms + `<div class="c2card">${oldBody()}</div>` + dis;
}

/* ---------- Операции: выбор сложности (над прежним экраном операций) ---------- */
function c2OpsBar(V) {
  const X = V.x5, D = X.opDiff || {}, intel = (X.camp.bld.find(b => b.id === 'intel') || {}).lvl || 0, lvl = V.clan.lvl, run = V.clan.op && !V.clan.op.done;
  if (run) return `<p class="muted clhint">Сложность текущей операции: <b>${esc((D[V.clan.op.diff] || D.normal || {}).n || '')}</b>. Операций сегодня: ${X.opDaily.used}/${X.opDaily.max}.</p>`;
  return `<div class="c2card"><h3>Сложность операции</h3><div class="c2bar">${Object.entries(D).map(([k, d]) => { const lock = intel < d.intel; return `<button class="${c2.opDiff === k ? 'on' : ''}" data-act="c2Diff" data-id="${k}" ${lock ? 'disabled title="Нужен штаб разведки ' + d.intel + ' ур."' : ''}>${esc(d.n)}${lock ? ' 🔒' : ''}<small> ×${d.rw} награды · рек. ур. ${d.rec}+</small></button>`; }).join('')}</div>
    <p class="muted clhint">Операций сегодня: <b>${X.opDaily.used}/${X.opDaily.max}</b>. Противники сильнее в ${(D[c2.opDiff] || D.normal).k}×. Клан выше рекомендуемого уровня на 3+ — награда вполовину. Полную личную награду получают участники 2+ боёв операции.${lvl < (D[c2.opDiff] || D.normal).rec ? ' <b class="c2why">Уровень клана ниже рекомендуемого.</b>' : ''}</p></div>`;
}

/* ---------- обработчики ---------- */
const C2_H = {
  c2Diff: d => { c2.opDiff = d.id; render(); },
  clanOpStart: async d => { await clanCmd({ cmd: 'opStart', id: d.id, diff: c2.opDiff }, 'Операция начата! Каждая победа бойцов приближает клан к цели.'); },
  clanDisband: () => C2_H.c2Disband(),
  c2Chat: () => { c2.chat = !c2.chat; render(); const ch = document.getElementById('clchat'); if (ch) ch.scrollTop = ch.scrollHeight; },
  c2Sub: d => { c2.sub = d.id; render(); },
  c2Sort: d => { c2.sort = d.id; render(); },
  c2Sk: d => { c2.sk = d.id; render(); },
  c2Mem: d => { c2.open = c2.open === +d.id ? 0 : +d.id; render(); },
  c2Bld: d => { c2.bld = d.id; render(); const el = document.getElementById('c2b-' + d.id); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
  c2Build: async d => { await clanCmd({ cmd: 'build', id: d.id, opId: c2op() }, 'Строительство начато — оплачено из казны.'); },
  c2Prod: async d => { await clanCmd({ cmd: 'prod', id: d.id, opId: c2op() }, 'Производство запущено.'); },
  c2Supply: async d => { const r = await clanCmd({ cmd: 'supply', id: d.id, opId: c2op() }, 'Вылазка выполнена — ресурсы в казне клана.'); if (r && r.state) { S = r.state; renderHud(); } },
  c2Task: async d => { await clanCmd({ cmd: 'taskClaim', id: d.id }, 'Награда задания — в казне клана.'); },
  c2Don: () => { const o = {}; document.querySelectorAll('[data-don]').forEach(i => { const n = Math.floor(+i.value || 0); if (n > 0) o[i.dataset.don] = n; }); if (!Object.keys(o).length) { toast('Укажите, что вносите.', true); return; } c2.don = o; c2.donOp = c2op(); render(); },
  c2DonX: () => { c2.don = null; render(); },
  c2DonGo: async () => { const D = c2.don || {}, res = {}; for (const k of ['wood', 'coal', 'iron', 'chips', 'parts', 'supplies']) if (D[k]) res[k] = D[k];
    const r = await clanCmd({ cmd: 'donate', c: D.c || 0, nx: D.nx || 0, res, opId: c2.donOp }, 'Спасибо за вклад в казну!'); if (r) { c2.don = null; if (r.state) { S = r.state; renderHud(); } render(); } },
  c2Notice: async d => { const t = d.id === 'clear' ? '' : ((document.getElementById('c2Not') || {}).value || ''); await clanCmd({ cmd: 'notice', text: t }, t ? 'Объявление опубликовано.' : 'Объявление убрано.'); },
  c2Join: async () => { const v = (document.getElementById('c2Join') || {}).value; await clanCmd({ cmd: 'settings', joinMode: v }, 'Режим приёма сохранён.'); },
  c2Perm: async d => { const list = [...document.querySelectorAll('[data-perm^="' + d.id + ':"]')].filter(i => i.checked).map(i => i.dataset.perm.split(':')[1]); await clanCmd({ cmd: 'perms', role: d.id, perms: list }, 'Полномочия сохранены.'); },
  c2Lead: async d => { armed = null; await clanCmd({ cmd: 'role', uid: +d.id, role: 'leader', confirm: true }, 'Командование передано.'); },
  c2Disband: async () => { const n = (document.getElementById('c2Dis') || {}).value || ''; if (n.trim().toLowerCase() !== clanV.clan.name.toLowerCase()) { toast('Введите точное название клана.', true); return; } await clanCmd({ cmd: 'disband', confirm: true, name: n }, 'Клан распущен.'); },
  c2RbClan: async d => { await clanCmd({ cmd: 'rbClan', off: d.id === 'off' }, d.id === 'off' ? 'Клан снят с события.' : 'Клан зарегистрирован. Бойцы подтверждают готовность.'); },
  c2RbReady: async d => { await clanCmd({ cmd: 'rbReady', off: d.id === 'off' }, d.id === 'off' ? 'Вы вышли из списка.' : 'Готовность подтверждена.'); },
  c2RbMv: d => { const R = clanV.x5.rb; let ids = c2.order && c2.order.ev === R.id ? c2.order.ids.slice() : R.regs.map(r => r.uid); const i = ids.indexOf(+d.id), j = i + (+d.d); if (i < 0 || j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; c2.order = { ev: R.id, ids }; render(); },
  c2RbSave: async () => { const r = await clanCmd({ cmd: 'rbOrder', uids: c2.order.ids }, 'Очередь сохранена.'); if (r) c2.order = null; },
  c2Match: d => { c2.match = +d.id; render(); },
  c2HistMore: () => c2HistLoad(true)
};
// фильтры (select) — без перерисовки всего обработчика
document.addEventListener('change', e => { const k = e.target && e.target.dataset && e.target.dataset.c2; if (!k) return;
  if (k === 'filt') { c2.filt = e.target.value; render(); } else if (k === 'hk' || k === 'hw') { c2[k] = e.target.value; c2.hist = null; c2HistLoad(); } });
// идущий рейтинговый бой: подкачка новых кадров раз в 3 с, пока открыта вкладка
setInterval(() => { if (typeof route !== 'undefined' && route === 'clan' && clanTab === 'rb' && clanV && clanV.x5 && clanV.x5.rb && clanV.x5.rb.matches.some(m => m.status === 'run') && !clanBusy) clanLoad(); }, 3000);

(function c2css() {
  const s = document.createElement('style'); s.textContent = `
.c2home,.c2camp{display:flex;flex-direction:column;gap:10px}.c2card{background:#1b1813;border:1px solid #3d3527;border-radius:10px;padding:10px 12px;margin-bottom:10px}.c2card h3{margin:0 0 6px;font-size:15px}
.c2id{display:flex;gap:12px;align-items:center}.c2id h2{margin:2px 0}.c2id p{margin:2px 0 6px;font-size:13px}.c2id>div{min-width:0;flex:1}.c2id p.c2about{line-height:1.35;max-height:2.7em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere;word-break:break-word}.c2two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.c2two>.c2card,.c2two>div>.c2card{margin-bottom:0}
.c2kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:6px;margin-bottom:10px}.c2kpi>div{background:#16130f;border:1px solid #3a3226;border-radius:8px;padding:6px 8px}.c2kpi small{display:block;color:#a99c80;font-size:11px}.c2kpi b{font-size:15px}
.c2note{background:#2a2414;border:1px solid #8a6d2c;border-radius:10px;padding:8px 12px}.c2note p{margin:4px 0 0}.c2ev{margin:3px 0;font-size:13px}.c2ev small{color:#9a8e74;margin-right:6px}.c2k{color:#d9b866;font-size:11px;margin-right:4px}
.c2bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px}.c2bar button{background:#26211a;border:1px solid #4a4030;color:#e8dcc0;border-radius:6px;padding:4px 8px;font-size:12px;cursor:pointer}.c2bar button.on{border-color:#d9a640;color:#ffd77a}
.c2tbl{display:flex;flex-direction:column;font-size:12.5px;overflow-x:auto}.c2th,.c2tr{display:grid;gap:6px;align-items:center;padding:5px 6px;min-width:max-content}.c2th{color:#a99c80;font-size:11px;border-bottom:1px solid #3a3226}.c2tr{border-bottom:1px solid #2a251d;cursor:pointer}.c2tr.me{background:#2a2414}.c2tr:hover{background:#221e17}
.c2ros .c2th,.c2ros .c2tr{grid-template-columns:150px 34px 96px 64px 64px 96px 78px 150px 56px 64px 78px}.c2rbt .c2th,.c2rbt .c2tr{grid-template-columns:28px minmax(160px,1fr) 56px 30px 30px 30px 74px 50px}.c2st .c2th,.c2st .c2tr{grid-template-columns:28px minmax(120px,1fr) 64px 56px 74px 74px 84px 60px}
.c2tr .cldot{margin-right:6px}.c2role{font-size:11.5px}.c2role.r6{color:#ffd77a}.c2role.r5,.c2role.r4{color:#ffb35a}.c2role.r3{color:#7fd0a0}
.c2det{background:#16130f;border:1px solid #3a3226;border-radius:8px;padding:8px;margin:2px 0 6px}.c2dl{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;margin-bottom:6px}
.c2base{width:100%;max-width:380px;display:block;margin:6px auto}.c2base.mini{max-width:260px}.c2gnd{fill:#211d16;stroke:#3d3527;stroke-width:.4}.c2fence{fill:none;stroke:#8a7650;stroke-width:.8;stroke-dasharray:2 1.2}.c2f2{stroke:#a8945f;stroke-dasharray:none;stroke-width:.5}.c2road{stroke:#3d3527;stroke-width:1.4}
.c2bm rect{fill:#2a251d;stroke:#5a4e3a;stroke-width:.5}.c2bm.on rect{fill:#3b3220;stroke:#d9a640}.c2bm.busy rect{stroke:#7fd0a0;stroke-dasharray:1 .6}.c2bm.lock{opacity:.45}.c2bm text{font:bold 4.4px sans-serif;fill:#f0e2c0;text-anchor:middle}.c2bm .c2bn{font:2.4px sans-serif;fill:#c9b994}.c2bm[role=button]{cursor:pointer}.c2bm[role=button]:hover rect{fill:#4a3d24}
.c2stg{display:flex;flex-wrap:wrap;gap:4px}.c2stg span{font-size:11.5px;padding:2px 7px;border-radius:10px;border:1px solid #4a4030;color:#9a8e74}.c2stg span.on{color:#ffd77a;border-color:#d9a640}
.c2res{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:6px}.c2res>div{background:#16130f;border:1px solid #3a3226;border-radius:8px;padding:5px 8px;position:relative;overflow:hidden}.c2res small{display:block;color:#a99c80;font-size:11px}.c2res i{position:absolute;left:0;bottom:0;height:3px;background:#d9a640}
.c2bgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px}.c2b{background:#1b1813;border:1px solid #3d3527;border-radius:10px;padding:8px 10px;font-size:12.5px}.c2b.on{border-color:#6b5a36}.c2b.lock{opacity:.6}.c2b.sel{box-shadow:0 0 0 2px #d9a640}.c2b header{display:flex;justify-content:space-between}.c2b p{margin:4px 0}
.c2rs{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}.c2r{background:#26211a;border-radius:5px;padding:1px 6px;font-size:11.5px}.c2r.lack{color:#ff8a7a;background:#3a1e1a}.c2why{color:#e0a060;font-size:12px}.c2eff{color:#9fd8a8}
.c2prog{position:relative;height:18px;background:#16130f;border:1px solid #3a3226;border-radius:6px;overflow:hidden;margin:4px 0}.c2prog i{position:absolute;inset:0 auto 0 0;background:linear-gradient(90deg,#5b8a3a,#86b84a)}.c2prog span{position:relative;font-size:11.5px;padding-left:6px;line-height:18px}
.c2plist{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px}.c2p{background:#16130f;border:1px solid #3a3226;border-radius:8px;padding:6px 8px;display:flex;flex-direction:column;gap:2px}.c2p.lock{opacity:.55}.c2p small{color:#a99c80}
.c2don{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px;margin-bottom:8px}.c2don label{display:flex;flex-direction:column;font-size:12px;gap:2px}.c2don input{width:100%}.c2don small{color:#9a8e74;font-size:11px}.c2conf p{margin:3px 0}
.c2tx{display:grid;grid-template-columns:86px 100px 130px 140px 1fr;gap:6px;font-size:12px;padding:3px 0;border-bottom:1px solid #2a251d}.c2tx.in b{color:#9fd8a8}.c2tx.out b{color:#ffb38a}.c2txl{max-height:360px;overflow:auto}
.c2line{list-style:none;padding:0;margin:6px 0}.c2line li{display:flex;gap:8px;align-items:center;padding:4px 6px;border-bottom:1px solid #2a251d;font-size:13px}.c2line li>span{width:76px;font-size:11px;color:#a99c80}.c2line li.fld>span{color:#ffd77a}.c2line li.me{background:#2a2414}.c2line li b{flex:1}
.c2mt{display:flex;gap:8px;width:100%;background:#16130f;border:1px solid #3a3226;border-radius:8px;padding:6px 8px;margin-bottom:4px;color:#e8dcc0;cursor:pointer;font-size:12.5px;text-align:left}.c2mt b{flex:1}.c2mt.on{border-color:#d9a640}
.c2sides{display:grid;grid-template-columns:1fr 40px 1fr;gap:6px;align-items:start}.c2vs{text-align:center;font-weight:700;color:#d9a640;padding-top:20px}.c2u{position:relative;background:#16130f;border:1px solid #3a3226;border-radius:6px;padding:4px 6px 8px;margin-bottom:4px;font-size:12px;overflow:hidden}.c2u span{font-size:10.5px;color:#a99c80;margin-right:6px}.c2u small{display:block;color:#8d826a}
.c2u i{position:absolute;left:0;bottom:0;height:4px;background:#6fbf5a;transition:width .4s}.c2u.dead{opacity:.45;text-decoration:line-through}.c2u.wait{opacity:.7}.c2log{font-size:12px;max-height:150px;overflow:auto}.c2log p{margin:2px 0}
.c2res2{padding:6px 8px;border-radius:8px;margin-bottom:6px}.c2res2.W{background:#1f3320}.c2res2.L{background:#3a1e1a}.c2res2.D{background:#2a2a20}.c2best{display:flex;flex-direction:column;font-size:12px;margin-top:4px}.c2best .my{color:#ffd77a}
.c2task{display:grid;grid-template-columns:minmax(160px,1fr) minmax(140px,1.2fr) auto;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #2a251d}.c2task small{display:block;color:#a99c80;font-size:11.5px}.c2task.done b{color:#9fd8a8}
.c2perm{overflow-x:auto}.c2pr{display:grid;grid-template-columns:200px repeat(6,74px);align-items:center;font-size:12px;border-bottom:1px solid #2a251d;min-width:max-content}.c2pr b{font-size:11px;text-align:center}.c2pr label{text-align:center}
.c2danger{border-color:#6b2c22}.c2h{margin:0 0 8px}textarea#c2Not{width:100%;box-sizing:border-box;background:#16130f;color:#e8dcc0;border:1px solid #4a4030;border-radius:6px;padding:6px}
.clv.c2wide .clvb{display:grid;grid-template-columns:150px minmax(0,1fr) 260px!important;gap:10px}.c2chatcol{border-left:1px solid #3a3226;padding-left:10px;min-width:0}.c2chatcol .clchat{max-height:calc(100vh - 290px)}
.c2chatpop{position:fixed;right:10px;bottom:70px;width:min(380px,calc(100vw - 20px));max-height:min(70vh,560px);z-index:60;background:#1b1813;border:1px solid #6b5a36;border-radius:10px;padding:8px;box-shadow:0 10px 30px #000c;display:flex;flex-direction:column}.c2chatpop .clchat{flex:1;min-height:0;max-height:none}
.c2chatt{margin-top:auto}
.c2chh{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.c2chx,.clvt .c2chatt{display:none}
.c2scene{display:block;width:100%;aspect-ratio:1050/360;max-height:max(200px,calc(100vh - 330px));border-radius:10px;border:1px solid #5a4a30;box-shadow:0 0 0 1px #000,inset 0 0 30px #000;margin:6px 0;background:#1a1611}.c2scene.c2mini{max-height:170px}
.c2spr image{filter:drop-shadow(0 6px 6px #000a)}.c2spr.ghost image{opacity:.28;filter:grayscale(1) brightness(.7)}.c2spr[role=button]{cursor:pointer}.c2spr[role=button]:hover image{filter:drop-shadow(0 0 8px #ffcf6a) brightness(1.08)}.c2spr .scaf{fill:none;stroke:#e9b84a;stroke-width:2;stroke-dasharray:7 4}
.c2pl .bgp{fill:#15120ee6;stroke:#d9a640;stroke-width:1.4}.c2pl .ic{fill:#2a2216;stroke:#e8b54d;stroke-width:1.6}.c2pl .gl{color:#ffd27a}.c2pl text{font-family:var(--font-d,sans-serif);fill:#fff}.c2pl .n{font-size:15.5px;font-weight:700}.c2pl .s{font-size:12.5px;fill:#e8c77e}
.c2pl.off .bgp{stroke:#8a7650}.c2pl.lock .bgp{fill:#100e0bcc;stroke:#5a5040}.c2pl.lock .ic{fill:#1d1a15;stroke:#6a604e}.c2pl.lock .gl{color:#8d826a}.c2pl.lock text{fill:#b8ad96}.c2pl.lock .s{fill:#8d826a}.c2pl.busy .bgp{stroke:#7fd0a0}
.c2pl[role=button]{cursor:pointer}.c2pl[role=button]:hover .bgp{fill:#2a2216}
.c2stg{gap:6px;margin:2px 0 4px}.c2stg span{display:inline-flex;align-items:center;gap:5px;font-size:12.5px;padding:4px 12px;border-radius:6px;border:1px solid #4a4030;background:linear-gradient(#24201a,#17140f);color:#8d826a}.c2stg span svg{width:13px;height:13px;color:#8d826a}
.c2stg span.on{color:#e8d6a8;border-color:#8a6d2c}.c2stg span.cur{color:#fff;border-color:#e8b54d;background:linear-gradient(#5a4114,#2c210e);box-shadow:0 0 8px #d9a64055}
.clv.c2wide.c2nochat .clvb{grid-template-columns:150px minmax(0,1fr)!important}.clv.c2wide.c2nochat .c2chatcol:not(.pop){display:none}.clv.c2wide.c2nochat .clvt .c2chatt{display:flex}.clv.c2wide.c2nochat .c2chatcol.pop{display:flex;flex-direction:column;position:fixed;right:12px;bottom:12px;width:min(400px,calc(100vw - 24px));height:min(72vh,560px);z-index:60;background:#1b1813;border:1px solid #6b5a36;border-radius:10px;padding:8px;box-shadow:0 10px 30px #000c;border-left:1px solid #6b5a36}.clv.c2wide.c2nochat .c2chatcol.pop .clchat{flex:1;min-height:0;max-height:none}.clv.c2wide.c2nochat .c2chx{display:inline-block}
.clv.c2wide .clvt button{font-size:12.5px;letter-spacing:0;text-transform:none;white-space:nowrap;gap:7px;padding:6px 8px}.clv.c2wide .clvt button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.clv.c2wide .clvt button svg{width:16px;height:16px}
@media (max-width:1100px){.clv.c2wide .clvb{grid-template-columns:150px minmax(0,1fr)!important}.c2chatcol{display:none}.clvt .c2chatt{display:flex}.c2chx{display:inline-block}.c2chatcol.pop{display:flex;flex-direction:column;position:fixed;right:8px;bottom:8px;top:auto;width:min(380px,calc(100vw - 16px));height:min(72vh,560px);z-index:60;background:#1b1813;border:1px solid #6b5a36;border-radius:10px;padding:8px;box-shadow:0 10px 30px #000c}.c2chatcol.pop .clchat{flex:1;min-height:0;max-height:none}}
.c2sw{flex:none;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;border-radius:10px}
@media (max-width:900px){.c2sw .c2scene:not(.c2mini){min-width:880px;max-height:none}.c2two{grid-template-columns:1fr}.c2sides{grid-template-columns:1fr 26px 1fr}}
@media (max-height:560px){.c2card{padding:8px}.c2kpi b{font-size:13px}}`;
  document.head.appendChild(s);
})();
