/* ===== Лагерь 2.0 (этап 3, 2026-11-26): стадии лагеря и Контейнерный цех — интерфейс. Правила — js/storage.js, таймеры — по времени сервера.
   Стадии — те же пять картинок, что видят соперники в рейде (assets/raid/camp1–5, campTier): стоянка → застава → база → крепость → цитадель. */
const CAMP_STAGES = STAGE_NAMES;   // этап 6: стадии «Лагеря 3.0» (C3.stages в js/core.js)
const stageNeed = t => { const X = C3.stages[t]; if (!X) return ''; const n = BUILD_ORDER.filter(id => (S.b[id] | 0) >= X.at).length; return 'Штаб ' + X.hq + ' (сейчас ' + (S.b.hq | 0) + ') и ' + X.n + ' зданий ≥ ' + X.at + ' ур. (сейчас ' + n + ')'; };
const CW_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
let cwTab = 'make';

function campStageBox() {
  const t = stageOf(S), real = stageReal(S.b), nxt = real < 5 ? real : null;
  return `<div class="cstage"><img src="assets/raid/camp${t}.webp" alt="" loading="lazy"><div class="cstb"><small class="lab">Стадия лагеря ${t} из 5${S.vet ? ' · «Ветеран лагеря»' : ''}</small><b>${CAMP_STAGES[t - 1]}</b>
    <div class="cststeps">${CAMP_STAGES.map((n, i) => `<span class="${i < t ? 'on' : ''}${i === t - 1 ? ' cur' : ''}"${tipAttr('<b>' + n + '</b><br>' + (i ? stageNeed(i) : 'начало'))}></span>`).join('')}</div>
    ${nxt != null ? `<small class="muted">${t > real ? 'Стадия сохранена после обновления лагеря; по новым условиям — «' + CAMP_STAGES[real - 1] + '». ' : ''}До «${CAMP_STAGES[nxt]}»: ${stageNeed(nxt)}</small>` : '<small class="muted">Высшая стадия — лагерь внушает уважение.</small>'}</div></div>`;
}

/* стадия лагеря — маленькая метка в нижней полосе лагеря (карта лагеря — как раньше); подробности — во всплывающей подсказке */
function campStageChip() {
  const t = stageOf(S), real = stageReal(S.b);
  const tip = '<b>Стадия лагеря ' + t + ' из 5: ' + CAMP_STAGES[t - 1] + '</b><br>' + (real < 5 ? 'До «' + CAMP_STAGES[real] + '»: ' + stageNeed(real) : 'Высшая стадия') + '<br><img src="assets/raid/camp' + t + '.webp" style="width:150px;border-radius:6px;margin-top:4px;display:block">';
  return `<span class="cdiv"></span><span class="cstchip"${tipAttr(tip)}><span class="lab">Стадия</span><b>${CAMP_STAGES[t - 1]}</b><span class="cststeps">${CAMP_STAGES.map((n, i) => `<span class="${i < t ? 'on' : ''}"></span>`).join('')}</span></span>`;
}
/* ---------- Контейнерный цех ---------- */
/* постройка «Контейнерный цех»: плитка во вкладке «Постройки», здание на карте лагеря; нажатие — окно цеха (cwView).
   Картинка здания — assets/camp/cratefab.webp (зимой w_cratefab), пока её нет — мастерская. */
const CW_ID = 'cratefab';
const cwImg = () => (typeof CAMP_ART !== 'undefined' && CAMP_ART.cratefab ? 'cratefab' : 'workshop');
function cwArt(L) {   // как bArt: кусок фона лагеря и картинка здания
  const id = cwImg(), V = typeof CAMP_ART_V !== 'undefined' ? CAMP_ART_V : 1;
  if (typeof CAMP_ART === 'undefined' || !CAMP_ART[id] || !CAMP_ART.bg) return '<div class="bsvg"></div>';
  const [aw, ah] = CAMP_ART[id], k = Math.min(196 / aw, 118 / ah), w = aw * k, h = ah * k;
  return `<svg viewBox="0 0 220 140" class="bsvg bart2${L ? '' : ' off'}" role="img" aria-label="Контейнерный цех"><image href="assets/camp/bg.webp?v=${V}" x="-170" y="-12" width="560" height="262" preserveAspectRatio="xMidYMid slice"/><image class="bspr" href="assets/camp/${id}.webp?v=${V}" x="${(110 - w / 2).toFixed(1)}" y="${(136 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/></svg>`;
}
function cwTile() {
  const W = CW(), L = W.L, need = RZStore.STORE_CFG.ws.need[0], locked = !L && (S.b.hq || 0) < need;
  const st = W.b ? 'Строится…' : locked ? 'Нужен Штаб ' + need : L ? 'ур. ' + L : 'Не построено';
  const busy = W.q.length ? ' · в работе: ' + W.q.length : W.done.some(d => d.item) ? ' · готово!' : '';
  return `<button class="btile${L ? '' : ' ghost'}" data-act="bOpen" data-id="${CW_ID}">${cwArt(L)}<span class="btb"><b>Контейнерный цех</b><em>${st}${busy}</em><small>Изготовление и улучшение контейнеров</small></span></button>`;
}
function cwMapSprite(s, KX, WIN, src) {   // здание на карте лагеря (свободное место в заднем ряду)
  if (typeof CAMP_ART === 'undefined') return '';
  const id = cwImg(), art = WIN && CAMP_ART['w_' + id] ? 'w_' + id : id; if (!CAMP_ART[art]) return '';
  const W = s.cw || { L: 0 }, L = W.L || 0, building = !!W.b, ghost = !L && !building;
  const [x0s, y, w0] = WIN ? [845, 176, 112] : [668, 176, 100], x = x0s * KX, [aw, ah] = CAMP_ART[art], w = w0 * (0.9 + 0.1 * Math.min(1, L / 5)), h = w * ah / aw;
  const V = typeof CAMP_ART_V !== 'undefined' ? CAMP_ART_V : 1;
  return `<g class="cbld${ghost ? ' ghost' : ''}" data-act="campBld" data-id="${CW_ID}" role="button" tabindex="0"><title>Контейнерный цех${ghost ? ' — не построен' : ', уровень ' + L}</title><image href="assets/camp/${art}.webp?v=${V}" x="${(x - w / 2).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/></g>${campLab(x, Math.max(16, y - h + 2), 'Контейнерный цех', ghost ? 'не построено' : building ? 'стройка' : 'ур. ' + L, ghost, building)}`;
}
const CW = () => S.cw || { L: 0, b: null, q: [], done: [], bp: [], n: 0 };
const ctCard = (id, body, foot, cls) => { const c = RZStore.STORE_CFG.ct.find(x => x.id === id);
  return `<div class="cwc r${c.tier}${cls ? ' ' + cls : ''}"><span class="cwi cell r${c.tier}"><span class="ic">${itemIcon(id)}</span></span><div class="cwb"><b>${esc(c.name)}</b><small><span style="color:${TIERCOL[c.tier]}">${TIER_RU[c.tier]}</span> · ${c.cap} ячеек</small>${body}</div>${foot}</div>`; };
const msTxt = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + ' мин' : Math.floor(m / 60) + ' ч' + (m % 60 ? ' ' + (m % 60) + ' мин' : ''); };
function cwView() {
  const W = CW(), C = RZStore.STORE_CFG, L = W.L, max = C.ws.max, now = Date.now();
  const tabs = [['make', 'Производство'], ['up', 'Улучшение'], ['bp', 'Чертежи'], ['queue', 'Очередь' + (W.q.length ? ' · ' + W.q.length : '')], ['done', 'Готовое' + (W.done.some(d => d.item) ? ' ·!' : '')]];
  // здание: уровень, стройка, требования, стоимость
  const need = L < max ? C.ws.need[L] : 0, cost = L < max ? C.ws.cost[L] : null, hqOk = (S.b.hq || 0) >= need;
  const lack = cost && costLack(cost), ok = cost && hqOk && !lack && !W.b;
  const opens = lv => C.ct.filter(c => c.ws === lv && !c.bp).map(c => c.name).concat(lv === 5 ? ['производство по редким чертежам'] : []).join(', ');
  const bld = W.b ? `<div class="cwbuild"><b>${L ? 'Улучшение до уровня ' + CW_ROMAN[W.b.to] : 'Стройка цеха'}</b> · осталось <span class="mono" data-untilh="${W.b.end}"></span><i hidden data-until="${W.b.end}"></i>
      <i class="cstbar"><b style="width:${Math.min(100, (now - W.b.start) / (W.b.end - W.b.start) * 100).toFixed(1)}%"></b></i></div>` : '';
  const head = `<div class="panel cwhead"><div class="cwart">${cwArt(L)}</div>
    <div class="cwinfo"><div class="bih" style="margin:0 0 4px"><button class="btn dim sm" data-act="bBack">‹ Постройки</button></div><h2 class="pt" style="margin:0">Контейнерный цех <span class="mono muted" style="font-size:13px">${L ? 'ур. ' + CW_ROMAN[L] + ' из ' + CW_ROMAN[max] : 'не построен'}</span></h2>
      <p style="font-size:13.5px">Изготовление и улучшение контейнеров: любой хранит что угодно и занимает одну ячейку рюкзака.</p>
      <p class="muted" style="font-size:13px;margin:2px 0">${L ? 'Сейчас: ' + C.ct.filter(c => c.ws <= L && !c.bp).map(c => c.name).join(', ') + (L >= 5 ? ' и рецепты по изученным чертежам' : '') + '.' : 'После постройки: ' + opens(1) + '.'}</p>
      ${L < max ? `<p class="muted" style="font-size:13px;margin:2px 0">Уровень ${CW_ROMAN[L + 1]}: ${opens(L + 1)}.</p>` : '<p class="muted" style="font-size:13px">Максимальный уровень.</p>'}
      ${bld}
      ${L < max && !W.b ? `<div class="cwup"><button class="btn hot" data-act="cwBuild" ${ok ? '' : 'disabled'}>${L ? 'Улучшить до ' + CW_ROMAN[L + 1] : 'Построить'}<small>${costLine(cost, S.credits, S.supplies)} · ${msTxt(C.ws.ms[L])}</small></button>
        ${!hqOk ? `<p class="unote">Нужен Штаб ${need} уровня (сейчас ${S.b.hq || 0}).</p>` : lack ? `<p class="unote">Не хватает: ${lack}</p>` : ''}</div>` : ''}</div></div>`;
  let body = '';
  if (!L) body = '<p class="muted">Постройте цех, чтобы открыть производство контейнеров.</p>';
  else if (cwTab === 'make') {
    body = `<div class="cwgrid">${C.ct.filter(c => c.make).map(c => {
      const why = RZStore.ctRecipeLock(S, c.id), cost = Object.assign({}, c.make); delete cost.ms; const lk = !why && costLack(cost), full = W.q.length >= C.queue;
      const cond = c.bp ? 'Чертёж: ' + C.bp[c.bp].name + (W.bp.includes(c.id) ? ' — изучен' : '') : 'Цех ' + CW_ROMAN[c.ws] + ' уровня';
      return ctCard(c.id, `<p class="cwt">${esc(c.text)}</p><div class="cwcost">${costLine(cost, S.credits, S.supplies)}</div><small class="muted">⏱ ${msTxt(c.make.ms)} · ${cond}</small>${why ? `<p class="cwwhy">🔒 ${esc(why)}</p>` : lk ? `<p class="unote">Не хватает: ${lk}</p>` : ''}`,
        `<button class="btn ${why || lk || full ? 'dim' : 'hot'} sm" data-act="cwMake" data-id="${c.id}" ${why || lk || full ? 'disabled' : ''}>${full ? 'Очередь полна' : 'Изготовить'}</button>`, why ? 'locked' : '');
    }).join('')}</div>`;
  } else if (cwTab === 'up') {
    const mine = S.inv.filter(x => RZStore.isCt(x));
    body = mine.length ? `<p class="muted" style="font-size:13px">Содержимое, название и правила автозаполнения сохраняются. На время улучшения контейнер закрыт.</p><div class="cwgrid">${mine.map(it => {
      const nx = RZStore.CT_NEXT[it.key], c = nx && RZStore.STORE_CFG.ct.find(x => x.id === nx), nm = it.ct.nm ? '«' + esc(it.ct.nm) + '» · ' : '';
      if (!nx) return ctCard(it.key, `<p class="cwt">${nm}Высшее качество.</p>`, '', '');
      const why = RZStore.ctRecipeLock(S, nx), cost = Object.assign({}, c.up); delete cost.ms; const lk = !why && costLack(cost);
      return ctCard(it.key, `<p class="cwt">${nm}${it.ct.it.length} предм. внутри → <b style="color:${TIERCOL[c.tier]}">${esc(c.name)}</b> (${c.cap} ячеек)</p><div class="cwcost">${costLine(cost, S.credits, S.supplies)}</div><small class="muted">⏱ ${msTxt(c.up.ms)}</small>${it.ct.lk ? '<p class="cwwhy">⚙ Улучшается…</p>' : why ? `<p class="cwwhy">🔒 ${esc(why)}</p>` : lk ? `<p class="unote">Не хватает: ${lk}</p>` : ''}`,
        `<button class="btn ${it.ct.lk || why || lk ? 'dim' : 'hot'} sm" data-act="cwUp" data-id="${it.uid}" ${it.ct.lk || why || lk ? 'disabled' : ''}>Улучшить</button>`, '');
    }).join('')}</div>` : '<p class="muted">В рюкзаке нет контейнеров. Изготовьте первый во вкладке «Производство».</p>';
  } else if (cwTab === 'bp') {
    body = `<p class="muted" style="font-size:13px">Чертёж изучается один раз: рецепт открывается навсегда, сам чертёж расходуется.</p><div class="cwgrid">${Object.entries(RZStore.STORE_CFG.bp).map(([k, B]) => {
      const have = S.inv.filter(x => x.key === k).reduce((a, x) => a + x.n, 0), done = W.bp.includes(B.ct), why = done ? '' : L < B.ws ? 'Нужен цех ' + CW_ROMAN[B.ws] + ' уровня' : !have ? 'Чертежа нет в рюкзаке' : '';
      return `<div class="cwc r${B.tier}"><span class="cwi cell r${B.tier}"><span class="ic">${itemIcon(k)}</span></span><div class="cwb"><b>${esc(B.name)}</b><small>Открывает: ${esc(RZStore.STORE_CFG.ct.find(c => c.id === B.ct).name)} · в рюкзаке: ${have}</small>${done ? '<p class="cwok">✔ Изучен</p>' : why ? `<p class="cwwhy">${esc(why)}</p>` : ''}</div>${done ? '' : `<button class="btn ${why ? 'dim' : 'hot'} sm" data-act="cwLearn" data-id="${k}" ${why ? 'disabled' : ''}>Изучить</button>`}</div>`;
    }).join('')}</div>`;
  } else if (cwTab === 'queue') {
    body = W.q.length ? `<p class="muted" style="font-size:13px">Очередь: ${W.q.length} из ${C.queue}, одновременно в работе: ${C.slots}. Производство идёт и без вас — закрывать игру можно.</p><div class="cwq">${W.q.map(j => {
      const c = RZStore.STORE_CFG.ct.find(x => x.id === j.ct), run = j.start != null, end = run ? j.start + j.ms : 0, pct = run ? Math.min(100, (now - j.start) / j.ms * 100) : 0;
      return `<div class="cwqr"><span class="cwi cell r${c.tier}"><span class="ic">${itemIcon(j.ct)}</span></span><div class="cwb"><b>${j.kind === 'up' ? 'Улучшение → ' : ''}${esc(c.name)}</b>${run ? `<small>осталось <span class="mono" data-untilh="${end}"></span><i hidden data-until="${end}"></i></small><i class="cstbar"><b style="width:${pct.toFixed(1)}%"></b></i>` : `<small class="muted">ждёт очереди · ${msTxt(j.ms)}</small>`}</div></div>`;
    }).join('')}</div>` : '<p class="muted">Очередь пуста.</p>';
  } else {
    const D = W.done;
    body = D.length ? `<div class="cwq">${D.map(d => { const c = RZStore.STORE_CFG.ct.find(x => x.id === d.ct);
      return `<div class="cwqr"><span class="cwi cell r${c.tier}"><span class="ic">${itemIcon(d.ct)}</span></span><div class="cwb"><b>${d.up ? 'Улучшено: ' : ''}${esc(c.name)}</b><small class="muted">${new Date(d.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${d.item ? '<b style="color:#ffb04d">ждёт в цехе — рюкзак был полон</b>' : 'получено'}</small></div>${d.item ? `<button class="btn hot sm" data-act="cwClaim" data-id="${d.id}">Забрать</button>` : ''}</div>`; }).join('')}</div>` : '<p class="muted">Здесь появится готовая продукция.</p>';
  }
  return `<div class="mcol">${head}<div class="panel"><div class="seg cwtabs" role="tablist">${tabs.map(([id, n]) => `<button data-act="cwTab" data-id="${id}" aria-pressed="${cwTab === id}">${n}</button>`).join('')}</div>${body}</div></div>`;
}
const CW_H = {
  cwTab: d => { cwTab = d.id; render(); },
  cwBuild: () => doAct('cwBuild', {}).then(r => { if (r) toast('Контейнерный цех: стройка начата.'); }),
  cwMake: d => doAct('cwMake', { id: d.id }).then(r => { if (r) toast('Добавлено в очередь цеха.'); }),
  cwUp: d => doAct('cwUp', { uid: d.id }).then(r => { if (r) toast('Контейнер отправлен на улучшение.'); }),
  cwClaim: d => doAct('cwClaim', { id: d.id }).then(r => { if (r) toast('Получено: ' + r.got + '.'); }),
  cwLearn: d => doAct('cwLearn', { key: d.id }).then(r => { if (r) toast('Чертёж изучен — рецепт открыт.'); })
};
(function () {
  const st = document.createElement('style');
  st.textContent = `
.cstage{display:flex;gap:12px;align-items:center;background:#14120e99;border:1px solid #4a4234;border-radius:10px;padding:6px 10px 6px 6px;margin:0 0 8px}
.cstage img{width:min(130px,30%);aspect-ratio:16/9;object-fit:cover;border-radius:8px;border:1px solid #6b5a36}
.cstb{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.cstb b{font:600 18px/1.2 'Segoe UI';color:#f0dcae}
.cststeps{display:flex;gap:4px}.cststeps span{flex:1;height:6px;border-radius:3px;background:#3a3328}.cststeps .on{background:#c98a1e}.cststeps .cur{box-shadow:0 0 6px #f0a040}
.cstchip{display:inline-flex;align-items:center;gap:6px;cursor:help}.cstchip b{color:#f0dcae;font-size:13px}.cstchip .cststeps{width:60px;gap:2px}.cstchip .cststeps span{height:5px}
.cstbar{display:block;height:7px;border-radius:4px;background:#2a251d;overflow:hidden}.cstbar b{display:block;height:100%;background:linear-gradient(90deg,#c98a1e,#f0c060)}
.mcol.cwcol{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain}.mcol.cwcol>.panel{flex:none!important;overflow:visible!important;max-height:none!important}
.cwhead{display:flex;gap:14px;flex-wrap:wrap;flex:none!important;overflow:visible!important}.cwart{flex:0 0 min(170px,100%)}.cwart .bsvg{width:100%;height:auto;border-radius:8px;border:1px solid #4a4234;display:block}.cwinfo p{margin:2px 0!important}.cwinfo{flex:1 1 280px;min-width:0}
.cwbuild{background:#1d1a14;border:1px solid #6b5a36;border-radius:8px;padding:8px;margin:8px 0;display:flex;flex-direction:column;gap:6px}
.cwup .btn{min-width:240px}.cwtabs{flex-wrap:wrap;margin-bottom:10px}
.cwgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:8px}
.cwc{display:flex;gap:10px;align-items:flex-start;background:linear-gradient(#211d17,#16130f);border:1px solid #3e372b;border-left:3px solid var(--c1);border-radius:8px;padding:10px}
.cwc.locked{opacity:.72}.cwi{width:64px;height:64px;flex:none}.cwb{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}.cwb b{font-size:15px}.cwb small{font-size:12px}
.cwt{font-size:12.5px;color:#cbbf9f;margin:2px 0}.cwcost{display:flex;flex-wrap:wrap;gap:4px 8px;font-size:13px}.cwwhy{font-size:12.5px;color:#e0a060;margin:2px 0}.cwok{color:#8fd46a;font-size:13px;margin:2px 0}
.cwc .btn{align-self:center;flex:none}
.cwq{display:flex;flex-direction:column;gap:6px}.cwqr{display:flex;gap:10px;align-items:center;background:#1b1813;border:1px solid #3e372b;border-radius:8px;padding:8px}.cwqr .cwi{width:52px;height:52px}
@media (max-width:760px){.cstage img{width:42%}.cwgrid{grid-template-columns:1fr}.cwc{flex-wrap:wrap}.cwc .btn{width:100%;min-height:42px}.cwup .btn{width:100%;min-width:0}}
`;
  document.head.appendChild(st);
})();
