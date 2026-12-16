/* Центр рейтингов 3.0 (2026-11-27) — раздел «Рейтинги»: Общий, PvP, PvE, Кланы, Фракции, Активность, Сезоны.
   Данные — только с сервера (GET /api/rating, server/src/rating.js); здесь ничего не считается. Подключается из rz-new-era.html:
   маршрут #rating → viewRating(), обработчики RT_H добавляются в H. Картинки — assets/rating/*.webp (js/rating-art.js). */
'use strict';
const RT = { tab: 'total', q: '', fac: '', league: '', period: 'season', mode: 'pvp', season: 0, side: 'me', hist: 'matches', sel: null, selC: null, data: {}, busy: {}, at: {}, last: {}, lastH: {}, pre: 0, want: {}, openN: 0 };
const RT_TABS = [['total', 'Общий', 'up'], ['pvp', 'PvP', 'rifle'], ['pve', 'PvE', 'map'], ['clan', 'Кланы', 'people'], ['faction', 'Фракции', 'compass'], ['act', 'Активность', 'full'], ['seasons', 'Сезоны', 'book']];
const RT_LG_COL = { rec: '#9aa4ae', fighter: '#d98a3a', vet: '#4f9ad0', storm: '#b07ae0', cmd: '#e0603c', legend: '#f0b43c', sup: '#ff7a1c' };
const RT_FAC = { crown: 'ZENITH', scarlet: 'RED LEGION' };
const RT_SRC = { battle: 'Бои', mission: 'Миссии', cop: 'Операции клана', zone: 'Зона', event: 'События', raid: 'Рейды' };
const rtArt = id => typeof RT_ART !== 'undefined' && RT_ART[id] ? `assets/rating/${id}.webp?v=${typeof RT_ART_V !== 'undefined' ? RT_ART_V : 1}` : '';
function rtBadge(L, n) {   // эмблема лиги: картинка из ChatGPT или запасной значок
  n = n || 34;
  // лиги ещё нет (квалификация: 5 рейтинговых боёв) — серая эмблема Рекрута вместо «?»
  if (!L) { const s0 = rtArt('lg_rec'); return s0 ? `<img class="rtb rtbq" src="${s0}" alt="Квалификация" title="Квалификация: лига появится после 5 рейтинговых PvP-боёв" width="${n}" height="${n}" draggable="false">` : `<span class="rtb rtb0" style="width:${n}px;height:${n}px" title="Квалификация">?</span>`; }
  const src = rtArt('lg_' + L.id), col = RT_LG_COL[L.id] || '#9aa4ae';
  return src ? `<img class="rtb" src="${src}" alt="${esc(L.n)}" title="${esc(L.name || L.n)}" width="${n}" height="${n}" draggable="false">` : `<span class="rtb" style="--lc:${col};width:${n}px;height:${n}px" title="${esc(L.name || L.n)}">${'★'.repeat(Math.min(3, (L.i || 0) % 3 + 1))}</span>`;
}
const rtFacImg = (f, n) => { const src = rtArt('fac_' + f); return src ? `<img class="rtfi" src="${src}" alt="" width="${n || 28}" height="${n || 28}" draggable="false">` : (typeof emb === 'function' ? emb(f) : ''); };
const rtMedal = p => { if (p > 3) return `<span class="rtp">${p}</span>`; const src = rtArt('md_' + p); return src ? `<img class="rtmd" src="${src}" alt="${p}" width="30" height="30" draggable="false">` : `<span class="rtp p${p}">${p}</span>`; };
const rtLeft = ms => { const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4); return d ? d + ' дн ' + h + ' ч' : h ? h + ' ч ' + m + ' мин' : m + ' мин'; };
const rtDate = t => { const d = new Date(t); return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); };
const rtDay = t => new Date(t).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });

/* ---------- загрузка (кэш 30 с на запрос) ---------- */
function rtUrl() {
  const t = RT.tab, p = new URLSearchParams();
  if (t === 'seasons') return 'api/rating?seasons=1';
  p.set('cat', t === 'pvp' ? RT.mode : t);
  if (RT.q) p.set('q', RT.q); if (RT.fac) p.set('fac', RT.fac); if (RT.league && (t === 'pvp' || t === 'total')) p.set('league', RT.league);
  if (t === 'act') p.set('period', RT.period); if (RT.season) p.set('season', RT.season);
  return 'api/rating?' + p.toString();
}
async function rtGet(url, force) {
  if (!Online.on) return null;
  if (!force && RT.data[url] && Date.now() - (RT.at[url] || 0) < 30000) return RT.data[url];
  if (RT.busy[url]) return RT.busy[url];
  const p = rtFetch(url); RT.busy[url] = p; return p;
}
async function rtFetch(url) {
  // перерисовываем, только если ответ нужен на экране и действительно изменился (без лишнего «обновления» и сброса прокрутки)
  const sig = d => { if (!d) return ''; const c = Object.assign({}, d); delete c.at; return JSON.stringify(c); };
  const old = sig(RT.data[url]); let r = null;
  try { r = await Online.authed('GET', url); RT.data[url] = r; }
  catch (e) { RT.data[url] = { err: e.message || 'Ошибка загрузки.' }; }
  RT.at[url] = Date.now(); delete RT.busy[url];
  if (route === 'rating' && RT.want[url] && sig(RT.data[url]) !== old) render();
  return r;
}
// при первом входе в раздел — сразу подгружаем все вкладки и историю, чтобы переключение было мгновенным
function rtPrefetch() {
  RT.pre = 1; const t0 = RT.tab;
  for (const t of ['total', 'pvp', 'pve', 'clan', 'faction', 'act', 'seasons']) { RT.tab = t; const u = rtUrl(); if (!RT.data[u]) rtGet(u); }
  RT.tab = t0;
  for (const k of ['matches', 'pve', 'act', 'rewards']) { const u = 'api/rating?me=' + k; if (!RT.data[u]) rtGet(u); }
}
const rtHave = url => { RT.want[url] = 1; const d = RT.data[url]; if (!d || Date.now() - (RT.at[url] || 0) > 30000) rtGet(url); return d || null; };

/* ---------- раздел ---------- */
function viewRating() {
  if (!Online.on) return `<div class="panel"><h2 class="pt">Рейтинги</h2><p class="muted">Центр рейтингов работает только в онлайн-игре.</p></div>`;
  const nav = RT_TABS.map(([id, nm, ic]) => `<button class="vt${RT.tab === id ? ' on' : ''}" data-act="rtTab" data-id="${id}" ${RT.tab === id ? 'aria-current="true"' : ''}>${ico(ic, 24)}<span>${nm}</span></button>`).join('');
  RT.want = {}; if (!RT.pre) rtPrefetch();
  let D = rtHave(rtUrl()); const wait = !D && !!RT.last[RT.tab];
  if (D && !D.err && !D.off) RT.last[RT.tab] = D; else if (wait) D = RT.last[RT.tab];
  let center, right;
  if (!D) { center = `<div class="panel"><h2 class="pt">Рейтинги</h2><p class="muted">Загрузка…</p></div>`; right = ''; }
  else if (D.err) { center = `<div class="panel"><h2 class="pt">Рейтинги</h2><p class="banner">${esc(D.err)}</p><button class="btn dim" data-act="rtReload">Повторить</button></div>`; right = ''; }
  else if (D.off) { center = `<div class="panel"><h2 class="pt">Рейтинги</h2><p class="muted">${esc(D.msg)}</p></div>`; right = ''; }
  else if (RT.tab === 'seasons') { center = rtSeasons(D); right = rtRewardsPanel(); }
  else if (RT.tab === 'faction') { center = rtFaction(D); right = rtSide(D); }
  else if (RT.tab === 'clan') { center = rtClanBoard(D); right = RT.selC ? rtClanCard(RT.selC) : rtSide(D); }
  else { center = rtBoard(D); right = RT.sel ? rtPlayerCard(RT.sel) : rtSide(D); }
  return `<div class="mwrap rtc"><nav class="vtabs" aria-label="Разделы рейтингов">${nav}</nav><div class="mcont"><div class="cols c21${wait ? ' rtwait' : ''}">${center}${right}</div></div></div>`;
}
function rtHead(D, title) {
  const S = D.season, past = D.cur && S.id !== D.cur;
  const opts = D.cur ? Array.from({ length: D.cur }, (_, i) => D.cur - i).map(n => `<option value="${n === D.cur ? 0 : n}"${(RT.season || D.cur) === n ? ' selected' : ''}>Сезон ${n}${n === D.cur ? ' (текущий)' : ''}</option>`).join('') : '';
  return `<div class="rth2"><h2 class="pt">${esc(title)}</h2>${opts && D.cur > 1 ? `<select class="rtsel" data-rtsel="season" aria-label="Сезон">${opts}</select>` : ''}</div>
    <div class="rtseason"><b>Сезон ${S.id}</b>${past ? '<span>завершён · архив</span>' : `<span>день ${S.day} из 28 · до конца ${rtLeft(S.left)}</span><i class="rtsp"><i style="width:${Math.min(100, S.day / 28 * 100).toFixed(1)}%"></i></i>`}<small>обновлено ${new Date(D.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</small></div>`;
}
function rtFilters(D, opt) {
  const fac = `<div class="seg rtseg" role="group" aria-label="Фракция">${[['', 'Все'], ['crown', 'ZENITH'], ['scarlet', 'RED LEGION']].map(([k, n]) => `<button data-act="rtFac" data-id="${k}" aria-pressed="${RT.fac === k}">${n}</button>`).join('')}</div>`;
  // лиги — полоска: «Все лиги» и иконки лиг (нажатие на выбранную снимает фильтр)
  const lg = opt.league ? `<div class="rtlgbar" role="group" aria-label="Лига"><button class="rtlgall" data-act="rtLg" data-id="" aria-pressed="${!RT.league}">Все лиги</button>${D.leagues.map(L => `<button class="rtlgi" data-act="rtLg" data-id="${L.id}" aria-pressed="${RT.league === L.id}" title="${esc(L.n)}" aria-label="${esc(L.n)}">${rtBadge(L, 30)}</button>`).join('')}</div>` : '';
  const per = opt.period ? `<div class="seg rtseg" role="group" aria-label="Период">${[['day', 'Сегодня'], ['week', 'Неделя'], ['season', 'Сезон']].map(([k, n]) => `<button data-act="rtPer" data-id="${k}" aria-pressed="${RT.period === k}">${n}</button>`).join('')}</div>` : '';
  const mode = opt.mode ? `<div class="seg rtseg" role="group" aria-label="Режим">${[['pvp', 'Личный (дуэли)'], ['team', 'Командный (стычки)']].map(([k, n]) => `<button data-act="rtMode" data-id="${k}" aria-pressed="${RT.mode === k}">${n}</button>`).join('')}</div>` : '';
  return `<div class="rtf">${mode}${per}<div class="rtq"><input id="rtQ" type="search" placeholder="${opt.clan ? 'Клан или тег' : 'Позывной или тег клана'}" value="${esc(RT.q)}" maxlength="24" aria-label="Поиск"><button class="btn sm" data-act="rtFind">Найти</button>${RT.q ? '<button class="btn sm dim" data-act="rtClear">✕</button>' : ''}</div>${fac}${lg}</div>`;
}
const RT_TITLE = { total: 'Общий рейтинг', pvp: 'PvP', team: 'PvP', pve: 'PvE', act: 'Активность', clan: 'Кланы', faction: 'Фракции' };
const RT_HINT = {
  total: 'Сумма сезонных достижений: PvP + 0,6 × командный PvP + 0,5 × PvE + 0,3 × активность.',
  pvp: 'RP зависят от силы соперника (скрытый MMR), а не от числа боёв. Первые 5 боёв сезона — квалификация. Бои с ботами и повторные бои с одним соперником (больше 3 за сутки) рейтинг не меняют.',
  pve: 'Засчитывается лучший результат по каждой миссии и сложности: сложность, потери отряда, боссы, рейды, «Море волн», Зона. Повтор простой миссии рейтинг не накручивает.',
  act: 'Только завершённые действия: бои, миссии, операции клана, Зона, события, рейды. Пределы в сутки по каждому источнику, всего не больше 100 очков в день.'
};
/* портрет командира — как эмблема у кланов (CMD_IMG по c.img; нет — буква на цвете фракции) */
const rtFace = (x, n) => x.ward && x.img && (x.ward.bg !== 'cit' || x.ward.skin !== 'base') && typeof wardFace === 'function' ? `<span class="rtfc" style="width:${n}px;height:${n}px">${wardFace(x.ward.bg, x.ward.skin, x.img)}</span>` : typeof CMD_IMG !== 'undefined' && x.img && CMD_IMG[x.img] ? `<span class="rtfc" style="width:${n}px;height:${n}px"><img src="${CMD_IMG[x.img].face}" alt="" draggable="false"></span>` : (typeof avaOf === 'function' ? avaOf(x.name, x.fac === 'crown' ? '#3f78b8' : x.fac === 'scarlet' ? '#8a2a20' : '#5a4a26') : '');
function rtRow(x, cat) {
  const sc = cat === 'pvp' || cat === 'team';
  return `<div class="rtr${x.me ? ' me' : ''}${x.place <= 3 ? ' top' : ''}" role="button" tabindex="0" data-act="rtPl" data-uid="${x.uid}">
    ${rtMedal(x.place)}<span class="rtlg">${rtFace(x, 30)}</span>
    <span class="rtnm"><b>${x.league ? rtBadge(x.league, 18) + ' ' : ''}${typeof nickH === 'function' ? nickH(x.name, x.sup, x.nf) : esc(x.name)}</b><small>ур. ${x.lvl}${x.tag ? ' · [' + esc(x.tag) + ']' : ''} · ${rtFacImg(x.fac, 14)} ${RT_FAC[x.fac] || ''}${x.online ? ' · <i class="rton">в сети</i>' : ''}</small></span>
    ${cat === 'total' && x.parts ? `<span class="rtst"><small>PvP ${fmt((x.parts.pvp || 0) + (x.parts.team || 0))} · PvE ${fmt(x.parts.pve || 0)}</small><small>активность ${fmt(x.parts.act || 0)}</small></span>` : sc ? `<span class="rtst"><small>${x.cal ? 'квалификация' : esc(x.league ? x.league.name : '')}</small><small>${x.wins}/${x.games} · ${x.wr}%</small></span>` : `<span class="rtst"><small>${cat === 'act' ? 'действий' : cat === 'pve' ? 'улучшений' : 'боёв'}</small><small>${fmt(cat === 'pve' ? x.wins || 0 : x.games || 0)}</small></span>`}
    <span class="rtrp"><b>${x.cal ? '—' : fmt(x.rp)}</b><small>${sc ? 'RP' : 'очков'}</small></span></div>`;
}
function rtBoard(D) {
  const cat = D.cat, title = RT_TITLE[cat] + (cat === 'pvp' ? ' — личный' : cat === 'team' ? ' — командный' : '');
  const rows = D.rows.length ? D.rows.map(x => rtRow(x, cat)).join('') : `<p class="muted" style="padding:14px 4px">${RT.q || RT.fac || RT.league ? 'Никого не найдено по этим фильтрам.' : 'В этом сезоне здесь пока никого нет — сыграйте первым!'}</p>`;
  const more = D.found > D.rows.length ? `<p class="muted rtmore">Показаны ${D.rows.length} из ${D.found}</p>` : '';
  return `<div class="panel rtpanel">${rtHead(D, title)}${rtFilters(D, { league: cat === 'pvp' || cat === 'team' || cat === 'total', period: cat === 'act', mode: RT.tab === 'pvp' })}
    <p class="muted rthint">${RT_HINT[RT.tab] || ''}</p>
    <div class="rtrows">${rows}</div>${more}</div>`;
}

/* ---------- правая панель: моя позиция и история ---------- */
function rtSide(D) {
  const me = D.me, cat = D.cat;
  let top = '';
  if (cat === 'pvp' || cat === 'team') {
    const L = me && me.league, cal = !me || me.cal, nx = L && L.next != null ? L.next : null, pct = L && nx ? Math.max(0, Math.min(100, (me.rp - L.min) / (nx - L.min) * 100)) : 100;
    top = `<div class="rtme" style="--lc:${RT_LG_COL[L ? L.id : 'rec']}"><div class="rtmh">${rtBadge(cal ? null : L, 64)}<div><small>${cat === 'pvp' ? 'Личный рейтинг' : 'Командный рейтинг'}</small><b>${cal ? 'Квалификация' : esc(L.name)}</b>
      <span>${cal ? 'Осталось боёв: ' + (me && me.qualLeft != null ? me.qualLeft : D.cfg.qualN) : fmt(me.rp) + ' RP' + (me.place ? ' · ' + me.place + '-е место' : '')}</span></div></div>
      ${cal ? `<p class="muted rtsmall">После ${D.cfg.qualN} боёв сервер определит стартовую лигу по силе ваших соперников.</p>` : `<div class="rtpb"><i style="width:${pct.toFixed(0)}%"></i><span>${nx != null ? 'до следующего дивизиона: ' + fmt(nx - me.rp) + ' RP' : 'высшая лига'}</span></div>`}
      <div class="rtbk"><div><small>Побед</small><b>${me ? me.wins || 0 : 0}</b></div><div><small>Поражений</small><b>${me ? (me.games || 0) - (me.wins || 0) : 0}</b></div><div><small>Процент</small><b>${me && me.games ? Math.round(100 * me.wins / me.games) : 0}%</b></div><div><small>Серия / лучшая</small><b>${me ? (me.streak || 0) + ' / ' + (me.best || 0) : '0 / 0'}</b></div></div>
      ${me && me.shield ? `<p class="rtshield">Защита от понижения: ещё ${me.shield} бо${me.shield === 1 ? 'й' : 'я'}</p>` : ''}</div>`;
  } else if (cat === 'clan') {
    top = me ? `<div class="rtme"><div class="rtmh">${rtClanEmb(me, 56)}<div><small>Ваш клан</small><b>${esc(me.name)} [${esc(me.tag)}]</b><span>${me.place}-е место · ${fmt(me.rp)} очков</span></div></div>
      <div class="rtbk"><div><small>Клановый MMR</small><b>${me.mmr}</b></div><div><small>Бои 3×3</small><b>${me.wins}/${me.games}</b></div><div><small>Операций</small><b>${me.ops}</b></div><div><small>Активность (ср. топ-10)</small><b>${me.act}</b></div></div>
      <button class="btn dim full" data-act="rtClan" data-id="${me.id}">Карточка клана</button></div>` : `<div class="rtme"><p class="muted">Вы не в клане. Клановый рейтинг считается по рейтинговым боям 3×3 (5 этапов), операциям и средней активности 10 самых активных бойцов — размер клана сам по себе преимущества не даёт.</p></div>`;
  } else if (cat === 'faction') {
    const F = D.factions[D.myFac];
    top = F ? `<div class="rtme"><div class="rtmh">${rtFacImg(D.myFac, 56)}<div><small>Ваша фракция</small><b>${F.n}</b><span>ваш вклад: ${fmt(D.myPts)} очков</span></div></div><p class="muted rtsmall">Вклад: победы в PvP, улучшения в PvE, операции кланов и бои в Зоне (контроль территорий), рейтинговые бои кланов.</p></div>` : '';
  } else {
    top = me ? `<div class="rtme"><div class="rtmh">${me.league ? rtBadge(me.league, 56) : rtMedal(Math.min(4, me.place || 4))}<div><small>Ваша позиция</small><b>${me.place ? me.place + '-е место' : '—'}</b><span>${fmt(me.rp)} очков из ${D.total} участников</span></div></div></div>`
      : `<div class="rtme"><p class="muted">Вас пока нет в этой таблице — сыграйте бой или пройдите миссию.</p></div>`;
  }
  const hs = [['matches', 'Бои PvP'], ['pve', 'PvE'], ['act', 'Активность'], ['rewards', 'Награды']];
  const tabs = `<div class="seg rtseg" role="group" aria-label="История">${hs.map(([k, n]) => `<button data-act="rtHist" data-id="${k}" aria-pressed="${RT.hist === k}">${n}</button>`).join('')}</div>`;
  return `<div class="panel rtpanel">${top}<h3 class="rth3">История и статистика</h3>${tabs}<div class="rthist">${rtHistBody()}</div></div>`;
}
function rtHistBody() {
  const k = RT.hist, url = k === 'matches' ? 'api/rating?me=matches' + (RT.tab === 'pvp' ? '&mode=' + RT.mode : '') : 'api/rating?me=' + k; let H = rtHave(url);
  if (H && !H.err) RT.lastH[url] = H; else if (!H && RT.lastH[url]) H = RT.lastH[url];
  if (!H) return '<p class="muted">Загрузка…</p>';
  if (H.err) return `<p class="banner">${esc(H.err)}</p>`;
  if (k === 'matches') return H.rows.length ? H.rows.map(r => `<div class="rthr ${r.won ? 'w' : 'l'}"><b>${r.won ? 'Победа' : 'Поражение'}</b><span>${r.mode === 'team' ? 'Стычка' : 'Дуэль'} · ${r.opp.length ? esc(r.opp.join(', ')) : 'бойцы гарнизона'}</span>
      <i>${r.flags === 'bots' ? 'без рейтинга' : r.flags ? 'без RP · на проверке' : (r.rp > 0 ? '+' : '') + r.rp + ' RP'}</i><small>${rtDate(r.at)}${r.oppMmr ? ' · сила соперника ≈ ' + r.oppMmr : ''}</small></div>`).join('') : '<p class="muted">Боёв в этом сезоне пока нет. Битвы → Дуэль или Стычка.</p>';
  if (k === 'pve') return H.rows.length ? H.rows.map(r => `<div class="rthr w"><b>${esc(rtPveName(r.k))}</b><span>лучший результат</span><i>${fmt(r.score)}</i><small>${rtDate(r.at)}</small></div>`).join('') : '<p class="muted">Пока нет результатов. Победы в миссиях, рейдах, «Море волн» и Зоне засчитываются автоматически.</p>';
  if (k === 'act') return rtActChart(H);
  if (k === 'rewards') return (H.titles.length ? `<div class="rttitles">${H.titles.map(t => `<span class="rttl">${esc(t.n)}</span>`).join('')}</div>` : '') + (H.rows.length ? H.rows.map(r => `<div class="rthr ${r.granted_at ? 'w' : ''}"><b>${esc(r.title)}</b><span>${rtRwText(r.payload)}</span><i>${r.granted_at ? 'выдано' : 'ожидает'}</i><small>сезон ${r.season} · ${rtDate(r.created_at)}</small></div>`).join('') : '<p class="muted">Наград пока нет. Они выдаются сами: за первую в сезоне лигу, места в итогах сезона, клановые места и участие.</p>');
  return '';
}
const rtRwText = p => [p.c ? fmt(p.c) + ' кр.' : '', ...(p.items || []).map(([k, n]) => (typeof ITEMS !== 'undefined' && ITEMS[k] ? ITEMS[k].name : k === 'box_cq' ? 'Ящик расходки' : k) + (n > 1 ? ' ×' + n : '')), p.title ? 'звание «' + p.title.n + '»' : ''].filter(Boolean).join(' · ');
function rtPveName(k) {
  const [t, id, d] = k.split(':'), DN = { easy: 'лёгкая', normal: 'нормальная', hard: 'сложная', extreme: 'экстрим' };
  const mn = id && typeof MISSION_BY_ID !== 'undefined' && MISSION_BY_ID[id] ? MISSION_BY_ID[id].name : id;
  if (t === 'm') return 'Миссия «' + mn + '» · ' + (DN[d] || d); if (t === 'boss') return 'Босс: «' + mn + '» · ' + (DN[d] || d);
  if (t === 'surge') return '«Море волн»: лучшая волна'; if (t === 'surgeboss') return '«Море волн»: босс волны ' + id;
  if (t === 'raid') return 'Рейд (за день)'; if (t === 'zone') return 'Зона (за день)'; if (t === 'ev' || t === 'evboss') return 'Событие' + (t === 'evboss' ? ': босс' : '');
  return k;
}
function rtActChart(H) {
  const mx = Math.max(H.cap, ...H.days.map(d => d.pts)), W = 280, Hh = 90, bw = W / H.days.length;
  const bars = H.days.map((d, i) => { const h = Math.round(d.pts / mx * (Hh - 14)); return `<rect x="${(i * bw + 1).toFixed(1)}" y="${Hh - h}" width="${(bw - 2).toFixed(1)}" height="${Math.max(h, d.pts ? 2 : 0)}" rx="1" class="${i === H.days.length - 1 ? 'tod' : ''}"><title>${rtDay(d.at)}: ${d.pts} очков, действий ${d.n}</title></rect>`; }).join('');
  const capY = Hh - Math.round(H.cap / mx * (Hh - 14));
  const by = Object.entries(H.caps).map(([k, [p, c]]) => `<div class="rtcap"><span>${RT_SRC[k] || k}</span><i class="rtsp"><i style="width:${Math.min(100, ((H.by[k] || 0) / c) * 100).toFixed(0)}%"></i></i><b>${H.by[k] || 0}/${c}</b></div>`).join('');
  return `<div class="rtbk"><div><small>Сегодня</small><b>${H.today}/${H.cap}</b></div><div><small>За 7 дней</small><b>${H.week}</b></div><div><small>За сезон</small><b>${H.season}</b></div></div>
    <svg class="rtchart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Активность за 28 дней"><line x1="0" x2="${W}" y1="${capY}" y2="${capY}" class="cap"/>${bars}</svg>
    <div class="rtax"><span>${rtDay(H.days[0].at)}</span><span>сегодня</span></div><h3 class="rth3">Сегодня по источникам</h3>${by}`;
}

/* ---------- карточки ---------- */
// верхняя панель карточки: «назад» слева, действия справа (2026-12-16: раньше кнопки были внизу и терялись)
const RT_TI = { back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>', prof: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/></svg>', clan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 11h6M12 8v7"/></svg>' };
const rtTop = (back, acts) => `<div class="rttop"><button class="rtact back" data-act="rtBack">${RT_TI.back}${back}</button>${acts ? `<span class="rtacts">${acts}</span>` : ''}</div>`;
function rtPlayerCard(uid) {
  const C = rtHave('api/rating?player=' + uid); if (!C) return '<div class="panel"><p class="muted">Загрузка…</p></div>';
  if (C.err) return `<div class="panel"><p class="banner">${esc(C.err)}</p><button class="btn dim" data-act="rtBack">Назад</button></div>`;
  const cats = [['pvp', 'Личный PvP'], ['team', 'Командный PvP'], ['pve', 'PvE'], ['act', 'Активность']].map(([k, n]) => { const x = C.cats[k]; return `<div><small>${n}</small><b>${x ? (x.cal ? 'квалиф.' : fmt(x.rp)) : '—'}</b>${x && (k === 'pvp' || k === 'team') && !x.cal ? `<span>${esc(x.league.name)}</span>` : ''}</div>`; }).join('');
  const L = C.cats.pvp && !C.cats.pvp.cal ? C.cats.pvp.league : null;
  return `<div class="panel rtpanel">${rtTop('Моя позиция', (C.me ? '' : `<button class="rtact" data-act="player" data-uid="${C.uid}" data-name="${esc(C.name)}">${RT_TI.prof}Профиль игрока</button>`) + (C.clan ? `<button class="rtact" data-act="rtClan" data-id="${C.clan}">${RT_TI.clan}Клан</button>` : ''))}<div class="rtme" style="--lc:${RT_LG_COL[L ? L.id : 'rec']}"><div class="rtmh">${rtBadge(L, 64)}<div><small>${C.online ? '<i class="rton">в сети</i>' : 'Игрок'}${L ? ' · ' + esc(L.name || L.n) : ' · квалификация'}</small><b>${esc(C.name)}</b><span>ур. ${C.lvl}${C.tag ? ' · [' + esc(C.tag) + ']' : ''} · ${RT_FAC[C.fac] || ''}</span></div></div>
    <div class="rtbk">${cats}</div>${C.titles.length ? `<div class="rttitles">${C.titles.map(t => `<span class="rttl">${esc(t.n)}</span>`).join('')}</div>` : ''}</div>
    <h3 class="rth3">Последние бои</h3>${C.last.length ? C.last.map(r => `<div class="rthr ${r.won ? 'w' : 'l'}"><b>${r.won ? 'Победа' : 'Поражение'}</b><span>${r.mode === 'team' ? 'Стычка' : 'Дуэль'}</span><i>${(r.rp > 0 ? '+' : '') + r.rp} RP</i><small>${rtDate(r.at)}</small></div>`).join('') : '<p class="muted">Рейтинговых боёв нет.</p>'}
    </div>`;
}
const rtClanEmb = (c, n) => typeof clanEmb === 'function' ? `<span class="rtce" style="width:${n}px;height:${n}px">${clanEmb(c.emb, c.col || '#5a4a26', n > 40, c.img, c.id)}</span>` : `<span class="rtce" style="--cc:${c.col || '#5a4a26'};width:${n}px;height:${n}px"></span>`;   // эмблема — та же, что в разделе «Клан»
function rtClanBoard(D) {
  const rows = D.rows.length ? D.rows.map(c => `<div class="rtr${c.me ? ' me' : ''}${c.place <= 3 ? ' top' : ''}" role="button" tabindex="0" data-act="rtClan" data-id="${c.id}">${rtMedal(c.place)}<span class="rtlg">${rtClanEmb(c, 30)}</span>
    <span class="rtnm"><b>${esc(c.name)} [${esc(c.tag)}]</b><small>ур. ${c.lvl} · ${c.members} бойцов · ${rtFacImg(c.fac, 14)} ${RT_FAC[c.fac] || 'без фракции'}${c.ach.length ? ' · 🏅' + c.ach.length : ''}</small></span>
    <span class="rtst"><small>MMR ${c.mmr}</small><small>3×3: ${c.wins}/${c.games}</small></span><span class="rtrp"><b>${fmt(c.rp)}</b><small>очков</small></span></div>`).join('') : '<p class="muted">Кланов не найдено.</p>';
  return `<div class="panel rtpanel">${rtHead(D, 'Кланы')}${D.archived ? '' : rtFilters(D, { clan: true })}<p class="muted rthint">Очки: рейтинговые бои 3×3 с резервом (5 этапов; победа над сильным кланом дороже), места в событиях, операции (до 6 побед в сутки) и средняя активность 10 самых активных бойцов. Число участников само по себе очков не даёт.</p><div class="rtrows">${rows}</div></div>`;
}
function rtClanCard(id) {
  const C = rtHave('api/rating?clan=' + id); if (!C) return '<div class="panel"><p class="muted">Загрузка…</p></div>';
  if (C.err) return `<div class="panel"><p class="banner">${esc(C.err)}</p><button class="btn dim" data-act="rtBack">Назад</button></div>`;
  return `<div class="panel rtpanel">${rtTop('К рейтингу', '')}<div class="rtme"><div class="rtmh">${rtClanEmb(C, 60)}<div><small>${C.place}-е место</small><b>${esc(C.name)} [${esc(C.tag)}]</b><span>${RT_FAC[C.fac] || 'без фракции'} · ур. ${C.lvl} · ${C.members.length} бойцов${C.online ? ' · в сети ' + C.online : ''}</span></div></div>
    <div class="rtbk"><div><small>Очки сезона</small><b>${fmt(C.rp)}</b></div><div><small>Клановый MMR</small><b>${C.mmr}</b></div><div><small>Бои 3×3</small><b>${C.wins}/${C.games}</b></div><div><small>Операций</small><b>${C.ops}</b></div></div>
    ${C.ach.length ? `<div class="rttitles">${C.ach.map(a => `<span class="rttl">🏅 ${esc(a.n)}</span>`).join('')}</div>` : ''}</div>
    <h3 class="rth3">Рейтинговые бои</h3>${C.matches.length ? C.matches.map(m => `<div class="rthr ${m.won ? 'w' : m.draw ? '' : 'l'}"><b>${m.won ? 'Победа' : m.draw ? 'Ничья' : 'Поражение'}</b><span>против ${esc(m.foe)} [${esc(m.tag)}]</span><i>+${m.rp}</i><small>${rtDate(m.at)}</small></div>`).join('') : '<p class="muted">В этом сезоне боёв ещё не было.</p>'}
    ${C.events.length ? `<h3 class="rth3">События</h3>${C.events.map(e => `<div class="rthr"><b>${esc(e.name)}</b><span>${e.w}-${e.d}-${e.l}, очков ${e.pts}</span><i>${e.place ? e.place + '-е место' : 'идёт'}</i><small>${rtDay(e.start)}</small></div>`).join('')}` : ''}
    <h3 class="rth3">Бойцы (по активности сезона)</h3><div class="rtmem">${C.members.map(m => `<div class="rtmm" role="button" tabindex="0" data-act="rtPl" data-uid="${m.uid}"><b>${esc(m.name)}</b><small>ур. ${m.lvl} · акт. ${m.act} · PvP ${fmt(m.pvp)}${m.rb ? ' · 3×3 ' + m.rbw + '/' + m.rb : ''}</small></div>`).join('')}</div>
    </div>`;
}
function rtFaction(D) {
  const F = D.factions, ks = ['crown', 'scarlet'].filter(k => F[k]);
  if (!ks.length) return `<div class="panel">${rtHead(D, 'Фракции')}<p class="muted">Данных пока нет.</p></div>`;
  const bar = `<div class="rtvs"><span style="width:${F.crown ? F.crown.share : 50}%" class="z">${F.crown ? F.crown.share : 50}%</span><span class="r">${F.scarlet ? F.scarlet.share : 50}%</span></div>`;
  const card = k => { const X = F[k]; return `<div class="rtfac f-${k}${D.myFac === k ? ' me' : ''}"><div class="rtfh">${rtFacImg(k, 72)}<div><b>${X.n}</b><span>${fmt(X.score)} очков</span><small>игроков ${X.players} · активных за неделю ${X.active}</small></div></div>
    <div class="rtbk"><div><small>PvP</small><b>${fmt(X.pts.pvp)}</b></div><div><small>PvE</small><b>${fmt(X.pts.pve)}</b></div><div><small>Территории</small><b>${fmt(X.pts.terr)}</b></div><div><small>Бои кланов</small><b>${fmt(X.pts.clan)}</b></div></div>
    <h3 class="rth3">Лучшие бойцы</h3>${X.fighters.length ? X.fighters.map((p, i) => `<div class="rtmm" role="button" tabindex="0" data-act="rtPl" data-uid="${p.uid}"><b>${i + 1}. ${esc(p.name)}</b><small>ур. ${p.lvl}${p.tag ? ' · [' + esc(p.tag) + ']' : ''} · ${fmt(p.pts)} очков</small></div>`).join('') : '<p class="muted">—</p>'}
    <h3 class="rth3">Лучшие кланы</h3>${X.clans.length ? X.clans.map((c, i) => `<div class="rtmm" role="button" tabindex="0" data-act="rtClanGo" data-id="${c.id}"><b>${i + 1}. ${esc(c.name)} [${esc(c.tag)}]</b><small>${fmt(c.rp)} очков</small></div>`).join('') : '<p class="muted">—</p>'}</div>`; };
  return `<div class="panel rtpanel">${rtHead(D, 'ZENITH против RED LEGION')}${bar}<p class="muted rthint">Очки фракции — сумма очков всех её игроков: PvP, половина PvE, территории ×2, бои кланов ×2. Операции кланов и победы в Зоне — контроль территорий.</p><div class="rtfacs">${ks.map(card).join('')}</div></div>`;
}
function rtSeasons(D) {
  const C = D.cur;
  const lg = D.leagues.map(L => `<div class="rtlgr">${rtBadge(L, 40)}<div><b>${esc(L.n)}</b><small>${L.i < 6 ? 'от ' + L.min + ' RP · дивизионы III, II, I' : 'от ' + L.min + ' RP'}</small><small>${D.rewards.league[L.id] ? 'Награда: ' + rtRwText({ c: D.rewards.league[L.id].c, items: D.rewards.league[L.id].items, title: D.rewards.league[L.id].title ? { n: D.rewards.league[L.id].title } : null }) : 'стартовая лига'}</small></div></div>`).join('');
  const rows = D.rows.map(S => `<div class="rtsr${S.status === 'active' ? ' me' : ''}"><b>Сезон ${S.id}</b><span>${rtDay(S.start)} — ${rtDay(S.end)} · ${S.status === 'active' ? 'идёт' : 'завершён'}</span>
    ${S.top.total ? `<small>Общий: ${S.top.total.map((x, i) => (i + 1) + '. ' + esc(x.name)).join(', ')}</small>` : ''}${S.top.clan ? `<small>Кланы: ${S.top.clan.map((x, i) => (i + 1) + '. ' + esc(x.name)).join(', ')}</small>` : ''}
    ${S.fac ? `<small>Фракции: ZENITH ${S.fac.crown ? S.fac.crown.share : 0}% · RED LEGION ${S.fac.scarlet ? S.fac.scarlet.share : 0}%</small>` : ''}${S.status !== 'active' ? `<button class="btn sm dim" data-act="rtSeason" data-id="${S.id}">Итоги</button>` : ''}</div>`).join('');
  return `<div class="panel rtpanel"><h2 class="pt">Сезоны</h2><div class="rtseason"><b>Сезон ${C.id}</b><span>день ${C.day} из 28 · до конца ${rtLeft(C.left)}</span><i class="rtsp"><i style="width:${(C.day / 28 * 100).toFixed(1)}%"></i></i></div>
    <p class="muted rthint">Сезон длится 28 дней и начинается сам. В конце: итоги в архив, награды за места (1, 2, 3, до 10, до 50) в каждой категории, клановые и фракционные награды, участникам — звание сезона. RP в PvP сбрасываются наполовину, квалификация переносится; уровни, предметы, кланы и достижения не сбрасываются.</p>
    <h3 class="rth3">Лиги</h3><div class="rtlgs">${lg}</div><h3 class="rth3">История сезонов</h3>${rows}</div>`;
}
function rtRewardsPanel() { RT.hist = 'rewards'; return `<div class="panel rtpanel"><h3 class="rth3">Мои награды и звания</h3><div class="rthist">${rtHistBody()}</div></div>`; }

/* ---------- обработчики ---------- */
const rtRe = () => { RT.sel = null; RT.selC = null; render(); };
const RT_H = {
  rtTab: d => { RT.tab = d.id; RT.sel = null; RT.selC = null; if (d.id !== 'pvp' && d.id !== 'total') RT.league = ''; if (RT.hist === 'rewards' && d.id !== 'seasons') RT.hist = 'matches'; render(); },
  rtLg: d => { RT.league = RT.league === d.id ? '' : d.id; rtRe(); },
  rtFac: d => { RT.fac = d.id; rtRe(); }, rtPer: d => { RT.period = d.id; rtRe(); }, rtMode: d => { RT.mode = d.id; RT.league = ''; rtRe(); },
  rtFind: () => { const i = document.getElementById('rtQ'); RT.q = i ? i.value.trim().slice(0, 24) : ''; rtRe(); },
  rtClear: () => { RT.q = ''; rtRe(); },
  rtHist: d => { RT.hist = d.id; render(); },
  rtPl: d => rtOpen('api/rating?player=' + d.uid, () => { RT.sel = +d.uid; RT.selC = null; }),
  rtClan: d => rtOpen('api/rating?clan=' + d.id, () => { RT.selC = +d.id; RT.sel = null; }),
  rtClanGo: d => { RT.tab = 'clan'; RT.selC = +d.id; RT.sel = null; render(); },
  rtBack: () => { RT.sel = null; RT.selC = null; render(); },
  rtSeason: d => { RT.season = +d.id; RT.tab = 'total'; rtRe(); },
  rtReload: () => { RT.data = {}; RT.at = {}; render(); }
};
// карточка игрока/клана открывается сразу готовой: пока ответ в пути, остаётся текущий экран, строка отмечена
async function rtOpen(url, set) {
  const fresh = RT.data[url] && !RT.data[url].err && Date.now() - (RT.at[url] || 0) < 30000;
  if (!fresh) { const n = ++RT.openN; document.querySelectorAll('.rtpend').forEach(e => e.classList.remove('rtpend')); const el = document.activeElement && document.activeElement.closest ? document.activeElement.closest('[data-act]') : null; if (el) el.classList.add('rtpend'); await rtGet(url, !!(RT.data[url] && RT.data[url].err)); if (n !== RT.openN || route !== 'rating') return; }
  else ++RT.openN;
  set(); render();
}
const rtPreKey = el => { const a = el && el.dataset && el.dataset.act; return a === 'rtPl' && el.dataset.uid ? 'api/rating?player=' + el.dataset.uid : a === 'rtClan' && el.dataset.id ? 'api/rating?clan=' + el.dataset.id : ''; };
let rtHovT = 0;
document.addEventListener('pointerover', e => { if (route !== 'rating' || !e.target.closest) return; const el = e.target.closest('[data-act="rtPl"],[data-act="rtClan"]'); clearTimeout(rtHovT); if (!el) return; const u = rtPreKey(el); if (u) rtHovT = setTimeout(() => rtGet(u), 120); });
document.addEventListener('pointerdown', e => { if (route !== 'rating' || !e.target.closest) return; const el = e.target.closest('[data-act="rtPl"],[data-act="rtClan"]'); if (!el) return; el.classList.add('rtpend'); const u = rtPreKey(el); if (u) rtGet(u); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'rtQ') { e.preventDefault(); RT_H.rtFind(); } });
document.addEventListener('change', e => { const k = e.target && e.target.dataset && e.target.dataset.rtsel; if (!k) return; if (k === 'season') RT.season = +e.target.value || 0; else RT.league = e.target.value; rtRe(); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && (e.target.classList.contains('rtr') || e.target.classList.contains('rtmm'))) { e.preventDefault(); e.target.click(); } });

(function rtCss() {
  const st = document.createElement('style');
  st.textContent = `
.rtc .rtpanel{display:flex;flex-direction:column;min-height:0;overflow:auto}
.rth2{display:flex;align-items:center;justify-content:space-between;gap:8px}.rth2 .pt{margin-bottom:6px}
.rtseason{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;background:#1c1915;border:1px solid var(--edge);border-radius:4px;padding:6px 10px;margin-bottom:8px;font-size:12.5px}
.rtseason b{font:500 15px/1 var(--font-d);color:var(--orange)}.rtseason small{margin-left:auto;color:#8f877a}
.rtsp{display:block;flex:1 1 120px;height:6px;background:#0f0d0b;border-radius:3px;overflow:hidden;border:1px solid #3a342b}.rtsp>i{display:block;height:100%;background:linear-gradient(90deg,var(--olive),var(--orange))}
.rtf{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}.rtf .seg{flex:1 1 auto}.rtseg button{min-height:34px;font-size:11.5px;padding:4px 8px}
.rtseg button[aria-pressed="true"]{color:var(--orange);box-shadow:inset 0 -2px 0 var(--orange)}
.rtq{display:flex;gap:4px;flex:1 1 220px}.rtq input{flex:1;min-width:0;min-height:34px;background:#14120f;border:1px solid var(--edge);border-radius:4px;color:inherit;padding:0 8px;font:inherit}
.rtsel{min-height:34px;background:#14120f;border:1px solid var(--edge);border-radius:4px;color:inherit;padding:0 6px;font:inherit}
.rtlgbar{display:flex;gap:3px;flex:1 1 100%;align-items:stretch}.rtlgbar button{min-height:40px;background:#1c1915;border:1px solid var(--edge);border-radius:4px;cursor:pointer;color:#c9c0b0}
.rtlgall{padding:0 12px;font:500 11.5px/1 var(--font-d);text-transform:uppercase;flex:none}.rtlgi{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;padding:2px}
.rtlgbar button[aria-pressed="true"]{border-color:var(--orange);color:var(--orange);background:#2a1d10;box-shadow:inset 0 -2px 0 var(--orange)}.rtlgi[aria-pressed="false"] .rtb{filter:saturate(.55) brightness(.8)}.rtlgi:hover .rtb{filter:none}
.rtwait .rtrows,.rtwait .rtboard{opacity:.75;transition:opacity .15s}
.rtpend{border-color:var(--orange)!important;box-shadow:inset 0 0 0 1px var(--orange)}
.rtbq{filter:grayscale(1) brightness(.6);opacity:.85}
.rthint{font-size:12px;line-height:1.45;margin:2px 0 8px}.rtsmall{font-size:12px;margin:6px 0 0}
.rtrows{display:flex;flex-direction:column;gap:3px;min-height:0}
.rtr{display:grid;grid-template-columns:34px 34px minmax(0,1fr) auto 74px;align-items:center;gap:8px;padding:5px 8px;background:linear-gradient(#26221d,#201c18);border:1px solid #3a342b;border-radius:4px;cursor:pointer;text-align:left}
.rtr:hover,.rtr:focus-visible{border-color:var(--orange)}.rtr.me{border-color:var(--orange);background:linear-gradient(#3a2a18,#2a2016)}.rtr.top{background:linear-gradient(#2e2a20,#25211a)}
.rtp{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;font:600 13px/1 var(--font-m);color:#c9c0b0}.rtp.p1{color:#ffd27a}.rtp.p2{color:#dfe6ee}.rtp.p3{color:#d0915a}
.rtmd{width:30px;height:30px;object-fit:contain}.rtlg{display:flex;justify-content:center}
.rtb{display:inline-flex;align-items:center;justify-content:center;object-fit:contain;border-radius:50%;flex:none}
span.rtb{background:radial-gradient(circle at 40% 35%,#3d3830,#1a1713);border:2px solid var(--lc);color:var(--lc);font-size:10px;letter-spacing:-1px}.rtb0{border:2px dashed #6a6255;color:#8f877a;background:#1a1713}
.rtnm{min-width:0}.rtnm b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rtnm small{display:block;color:#9a9182;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rtnm small img,.rtnm small .emi{width:14px;height:14px;vertical-align:-2px}.rtnm b:has(.nfx){padding:6px 14px;margin:-6px -14px}.rtnm,.rtr{overflow:visible}
.rtst{display:flex;flex-direction:column;align-items:flex-end;font-size:11px;color:#9a9182;white-space:nowrap}
.rtrp{text-align:right}.rtrp b{display:block;font:600 16px/1 var(--font-m);color:var(--orange)}.rtrp small{font-size:10.5px;color:#8f877a}
.rton{font-style:normal;color:var(--green)}.rtmore{font-size:12px;text-align:center}
.rtme{background:linear-gradient(#2b2620,#1f1b17);border:1px solid #3a342b;border-left:3px solid var(--lc,var(--orange));border-radius:4px;padding:10px;margin-bottom:8px}
.rtmh{display:flex;align-items:center;gap:12px}.rtmh>div{min-width:0}.rtmh small{display:block;color:#9a9182;font-size:11.5px}.rtmh b{display:block;font:500 19px/1.15 var(--font-d);color:var(--lc,var(--orange))}.rtmh span{font-size:12.5px}
.rtpb{position:relative;height:18px;background:#0f0d0b;border:1px solid #3a342b;border-radius:3px;margin-top:10px;overflow:hidden}.rtpb>i{position:absolute;inset:0 auto 0 0;background:linear-gradient(90deg,var(--olive),var(--orange))}.rtpb>span{position:relative;display:block;text-align:center;font-size:11px;line-height:16px;text-shadow:0 1px 1px #000}
.rtbk{display:grid;grid-template-columns:repeat(auto-fit,minmax(78px,1fr));gap:4px;margin-top:8px}.rtbk>div{background:#1a1713;border:1px solid #332e26;border-radius:3px;padding:5px 6px}.rtbk small{display:block;font-size:10.5px;color:#8f877a}.rtbk b{font:600 14px/1.2 var(--font-m)}.rtbk span{display:block;font-size:10.5px;color:var(--orange)}
.rtshield{font-size:12px;color:var(--blue);margin:8px 0 0}
.rth3{font:500 14px/1 var(--font-d);margin:12px 0 6px;color:#d8cfbf;letter-spacing:.03em}
.rthist{display:flex;flex-direction:column;gap:3px;margin-top:6px}
.rthr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 8px;padding:5px 8px;background:#1d1a16;border:1px solid #332e26;border-left:3px solid #5a5246;border-radius:3px;font-size:12px}
.rthr.w{border-left-color:var(--green)}.rthr.l{border-left-color:var(--red)}.rthr b{font-size:12.5px}.rthr span{grid-column:1;color:#a59c8c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rthr i{grid-row:1;grid-column:2;font-style:normal;font-family:var(--font-m);color:var(--orange);text-align:right}.rthr small{grid-column:2;grid-row:2;color:#7f776b;font-size:10.5px;text-align:right}
.rtchart{width:100%;height:96px;margin-top:8px;background:#14120f;border:1px solid #332e26;border-radius:3px}.rtchart rect{fill:var(--olive)}.rtchart rect.tod{fill:var(--orange)}.rtchart .cap{stroke:#d04a39;stroke-dasharray:3 3;stroke-width:1}
.rtax{display:flex;justify-content:space-between;font-size:10.5px;color:#7f776b}
.rtcap{display:grid;grid-template-columns:110px 1fr 46px;align-items:center;gap:6px;font-size:12px;margin:3px 0}.rtcap b{font-family:var(--font-m);text-align:right;font-weight:500}
.rttitles{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}.rttl{font-size:11px;padding:3px 7px;border:1px solid var(--orange);color:var(--orange);border-radius:10px;background:#2a1d10}
.rtbtns{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.rtpanel .rtbk{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:6px;margin-top:10px}.rtpanel .rtbk>div{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:68px;padding:8px 6px 7px;border-radius:8px;background:linear-gradient(#211d17,#16130f);border:1px solid #3a3020;box-shadow:inset 0 1px 0 #ffffff0a;overflow:hidden;min-width:0}.rtpanel .rtbk>div:before{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,#ffb04d88,transparent)}.rtpanel .rtbk small{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:600 10px var(--font-d);letter-spacing:.06em;color:#a99d86;margin:0 0 3px}.rtpanel .rtbk b{font:700 18px/1.1 var(--font-m);color:#fff}.rtpanel .rtbk span{margin-top:3px;font-size:10.5px;line-height:1.1;color:var(--orange);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.rttop{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px;flex-wrap:wrap}.rtacts{display:flex;gap:6px;flex-wrap:wrap}.rtact{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px 0 9px;border-radius:6px;border:1px solid #4a4030;background:linear-gradient(#2e2820,#221d17);color:#e8dcc0;font:600 13px var(--font-d);letter-spacing:.03em;text-transform:uppercase;cursor:pointer;box-shadow:0 2px 6px #0006;transition:border-color .15s,color .15s,background .15s}.rtact svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}.rtact:hover{border-color:var(--orange);color:#ffd27a}.rtact.back{background:transparent;border-color:#3a342b;color:#cfc3a8;padding-left:6px}.rtact.back:hover{color:#ffd27a;border-color:#8a6a32}.rtacts .rtact{border-color:#8a6a32;color:#ffd27a}.rtacts .rtact:hover{background:linear-gradient(#3a2c16,#251c10);box-shadow:0 0 10px #ffb04d33}
.rtfc{display:inline-block;flex:none;border-radius:6px;overflow:hidden;border:1px solid #0008;box-shadow:0 1px 3px #0008;background:#1a1612}.rtfc img{width:100%;height:100%;object-fit:cover;display:block}.rtnm b .rtb{vertical-align:-4px}
.rtce{display:inline-flex;align-items:center;justify-content:center;flex:none}.rtce .clemb{width:100%!important;height:100%!important;margin:0}
.rtmem{display:flex;flex-direction:column;gap:3px}.rtmm{padding:5px 8px;background:#1d1a16;border:1px solid #332e26;border-radius:3px;cursor:pointer}.rtmm:hover,.rtmm:focus-visible{border-color:var(--orange)}.rtmm b{display:block;font-size:12.5px}.rtmm small{color:#9a9182;font-size:11px}
.rtvs{display:flex;height:26px;border-radius:4px;overflow:hidden;border:1px solid var(--edge);margin:4px 0 8px;font:600 12px/26px var(--font-m)}.rtvs span{text-align:center;color:#fff;text-shadow:0 1px 1px #000}.rtvs .z{background:linear-gradient(#2f6fae,#1d4a78)}.rtvs .r{flex:1;background:linear-gradient(#b23a2a,#7a2218)}
.rtfacs{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px}
.rtfac{background:linear-gradient(#2b2620,#1f1b17);border:1px solid #3a342b;border-top:3px solid #3f8ccc;border-radius:4px;padding:10px}.rtfac.f-scarlet{border-top-color:#d04a39}.rtfac.me{box-shadow:0 0 0 1px var(--orange)}
.rtfh{display:flex;gap:10px;align-items:center}.rtfh b{display:block;font:500 20px/1.1 var(--font-d)}.rtfh span{display:block;color:var(--orange);font-size:13px}.rtfh small{display:block;color:#8f877a;font-size:11px}
.rtfi{object-fit:contain;flex:none}
.rtlgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:4px}.rtlgr{display:flex;gap:8px;align-items:center;padding:6px;background:#1d1a16;border:1px solid #332e26;border-radius:3px}.rtlgr b{display:block;font-size:13px}.rtlgr small{display:block;font-size:11px;color:#9a9182}
.rtsr{display:flex;flex-direction:column;gap:2px;padding:8px;background:#1d1a16;border:1px solid #332e26;border-radius:3px;margin-bottom:4px;font-size:12px}.rtsr.me{border-color:var(--orange)}.rtsr b{font:500 15px/1 var(--font-d);color:var(--orange)}.rtsr small{color:#a59c8c}.rtsr .btn{align-self:flex-start;margin-top:4px}
@media (max-width:760px){.rtr{grid-template-columns:28px 28px minmax(0,1fr) 62px;gap:6px}.rtr .rtst{display:none}.rtcap{grid-template-columns:90px 1fr 40px}}
`;
  document.head.appendChild(st);
})();
