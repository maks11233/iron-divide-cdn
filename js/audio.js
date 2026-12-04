'use strict';
/* AudioManager «Iron Divide: New Era» (2026-11-30, ТЗ «звуковая система»).
   Только клиент: звук не ходит на сервер и не создаёт запросов, кроме загрузки самих файлов (кэш браузера + sw).
   Каналы: master → music, weapons, combat, ambient, events, notify. Настройки — localStorage 'rz-audio' (как прочие настройки ⚙).
   Ресурсы описаны в реестре AUDIO_REG (js/audio-reg.js): новые звуки/темы добавляются туда, менеджер не меняется.
   Нет файла — звук молча пропускается (один раз помечается как отсутствующий, без повторных запросов).
   Музыка — через <audio> (потоково, без декодирования всего файла в память), два плеера с плавным переходом.
   Короткие звуки — Web Audio: декодированные буферы в LRU-кэше, лимиты голосов, приоритеты, случайный вариант ± тональность. */
/* ВЫКЛЮЧАТЕЛЬ (2026-12-01, просьба владельца «скрой пока звук с сервера»): AUDIO_LIVE = false — у игроков звука нет,
   раздел «Звук» в ⚙ скрыт, файлы не загружаются. Проверка у себя: в консоли localStorage.setItem('rz-audio-test','1') и обновить страницу. */
const AUDIO_LIVE = false;
const AUDIO_ON = AUDIO_LIVE || (() => { try { return localStorage.getItem('rz-audio-test') === '1'; } catch (e) { return false; } })();
const Audio2 = (() => {
  const DEF = { master: 80, music: 35, weapons: 70, combat: 65, ambient: 40, events: 60, notify: 50, mute: false, musicOff: false, bgMute: true };
  const CH = ['music', 'weapons', 'combat', 'ambient', 'events', 'notify'];
  let cfg = Object.assign({}, DEF);
  try { const o = JSON.parse(localStorage.getItem('rz-audio') || 'null'); if (o) Object.assign(cfg, o); else { const old = JSON.parse(localStorage.getItem('rz-snd') || 'null'); if (old && old.on === false) cfg.mute = true; } } catch (e) {}
  const save = () => { try { localStorage.setItem('rz-audio', JSON.stringify(cfg)); } catch (e) {} };
  const REG = () => (typeof AUDIO_REG !== 'undefined' ? AUDIO_REG : { sfx: {}, music: {}, stingers: {}, ambient: {} });
  const BASE = 'assets/audio/';

  let ctx = null, master = null, bus = {}, unlocked = false, hidden = false;
  function init() {
    if (!AUDIO_ON) return false;
    if (ctx) return true; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return false; }
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.25;   // защита от перегруза в массовом бою
    master = ctx.createGain(); master.connect(lim); lim.connect(ctx.destination);
    for (const c of CH) { bus[c] = ctx.createGain(); bus[c].connect(master); }
    duckG = ctx.createGain(); bus.music.disconnect(); bus.music.connect(duckG); duckG.connect(master);
    applyVol(true); return true;
  }
  let duckG = null;
  const lv = k => Math.max(0, Math.min(100, +cfg[k] || 0)) / 100;
  const curve = v => v * v;   // громкость на слух — квадратичная шкала ползунка
  function chVol(c) { if (cfg.mute) return 0; if (c === 'music' && cfg.musicOff) return 0; return curve(lv(c)); }
  function applyVol(now) { if (!ctx) return; const t = ctx.currentTime;
    master.gain.setTargetAtTime(cfg.mute ? 0 : curve(lv('master')), t, now ? 0.001 : 0.04);
    for (const c of CH) bus[c].gain.setTargetAtTime(chVol(c), t, now ? 0.001 : 0.04);
    Music.vol(); Amb.vol(); }

  /* ---------- разблокировка (браузер даёт звук только после жеста), сворачивание ---------- */
  function unlock() { if (!init()) return; if (ctx.state === 'suspended' && !hidden) ctx.resume(); if (!unlocked) { unlocked = true; Scene.tick(); } else Music.kick(); }
  ['pointerdown', 'keydown', 'touchend'].forEach(ev => addEventListener(ev, unlock, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; if (!ctx) return;
    if (hidden && cfg.bgMute) { ctx.suspend(); Music.pause(); Amb.pause(); } else if (!hidden && unlocked) { ctx.resume(); Music.resume(); Amb.resume(); } });
  const live = () => ctx && unlocked && !cfg.mute && ctx.state !== 'closed';

  /* ---------- загрузка и кэш буферов (LRU) ---------- */
  const BUF = new Map(), LOADING = new Map(), MISSING = new Set(), BUF_MAX = 160, MEM_MAX = 40e6;   // декодированные звуки: не больше 160 штук и ~40 МБ (телефоны)
  const bytes = b => b.length * b.numberOfChannels * 4;
  function trim() { let mem = 0; for (const b of BUF.values()) mem += bytes(b);
    for (const k of [...BUF.keys()]) { if (BUF.size <= BUF_MAX && mem <= MEM_MAX) break; if (Amb.uses(k)) continue; mem -= bytes(BUF.get(k)); BUF.delete(k); } }
  /* очередь загрузки: не больше 3 файлов одновременно (у сервера общий лимит запросов на адрес);
     404 — файла нет (больше не просим); 429/сеть — временно, повтор через 2–4 с (до 3 раз) */
  let active = 0; const QUEUE = [];
  const pump = () => { while (active < 3 && QUEUE.length) { const j = QUEUE.shift(); active++; j().finally(() => { active--; pump(); }); } };
  const fetchBuf = (path, tries) => fetch(BASE + path).then(r => {
      if (r.status === 404) { MISSING.add(path); return null; }
      if (!r.ok) throw r.status; return r.arrayBuffer().then(a => new Promise((ok, no) => ctx.decodeAudioData(a, ok, no))); })
    .catch(e => { if (tries < 3 && !(e instanceof DOMException)) return new Promise(ok => setTimeout(ok, 2000 * (tries + 1))).then(() => fetchBuf(path, tries + 1)); MISSING.add(path); return null; });   // DOMException — файл не декодируется
  function load(path) {
    if (BUF.has(path)) { const b = BUF.get(path); BUF.delete(path); BUF.set(path, b); return Promise.resolve(b); }
    if (MISSING.has(path) || !init()) return Promise.resolve(null);
    if (LOADING.has(path)) return LOADING.get(path);
    const p = new Promise(done => { QUEUE.push(() => fetchBuf(path, 0).then(b => { if (b) { BUF.set(path, b); trim(); } LOADING.delete(path); done(b); })); pump(); });
    LOADING.set(path, p); return p;
  }
  function preload(ids) { if (!init()) return; const S = REG().sfx; for (const id of ids) { const d = S[id]; if (d) for (const f of d.files || []) load(f); } }
  /* в бою заранее — только оружие участников и частые боевые звуки; редкие (авиаудар, техника) догружаются при первом случае */
  function preloadBattle() {
    const W = REG().weapon || {}, ids = new Set(['grenade', 'death', 'crit', 'hit_armor', 'hit_cover', 'pierce', 'flyby', 'ricochet', 'ability', 'medkit']);
    try { for (const f of battle.b.f) { const L = f.look || {}; ids.add(W[f.rat ? 'bite' : L.plasma ? 'plasma' : L.weapon || 'rifle'] || 'rifle_burst'); } } catch (e) {}
    preload([...ids]);
  }
  function preloadCat(cat) { const S = REG().sfx; preload(Object.keys(S).filter(k => S[k].cat === cat)); }

  /* ---------- короткие звуки ---------- */
  const VOICES = new Set(), LAST = {}, LASTI = {}, ONCE = new Set();
  const CAT_MAX = { weapons: 14, combat: 10, events: 4, notify: 3, ambient: 4 };
  const catN = c => { let n = 0; for (const v of VOICES) if (v.cat === c) n++; return n; };
  /* play(id, opt): opt.pan (−1…1), opt.vol (0…1+), opt.delay (с), opt.key — защита от повтора одного события (повтор ключа не играет),
     opt.tail (0…1 — укоротить хвост, для очередей). Возвращает true, если звук запущен (или ждёт загрузки). */
  function play(id, opt = {}) {
    const d = REG().sfx[id]; if (!d || !d.files || !d.files.length) return false;
    if (opt.key) { if (ONCE.has(opt.key)) return false; ONCE.add(opt.key); if (ONCE.size > 3000) ONCE.clear(); }
    if (!live() || hidden) return false; const ch = d.cat; if (!chVol(ch)) return false;
    const now = performance.now(); if (now - (LAST[id] || 0) < (d.gap || 0)) return false; LAST[id] = now;
    let same = 0; for (const v of VOICES) if (v.id === id) same++;
    if (same >= (d.max || 4)) { const old = [...VOICES].find(v => v.id === id); if (old && (d.pri || 1) >= old.pri) stopV(old, 0.03); else return false; }
    if (catN(ch) >= (CAT_MAX[ch] || 8)) {   // канал занят: вытесняем самый старый с приоритетом не выше
      const low = [...VOICES].filter(v => v.cat === ch && v.pri <= (d.pri || 1)).sort((a, b) => a.t - b.t)[0]; if (!low) return false; stopV(low, 0.03); }
    let i = Math.floor(Math.random() * d.files.length); if (d.files.length > 1 && i === LASTI[id]) i = (i + 1) % d.files.length; LASTI[id] = i;   // без повтора подряд
    const path = d.files[i], go = b => { if (!b || !live()) return; start(id, d, b, opt); };
    const b = BUF.get(path); if (b) go(b); else load(path).then(b2 => { if (b2 && performance.now() - now < (ch === 'weapons' ? 400 : 1500)) go(b2); });   // не успел загрузиться (выстрел 0.4 с, прочее 1.5 с) — пропуск: звук уже не к месту
    if (d.duck) Music.duck(d.duck, d.duckMs || 1500);
    return true;
  }
  function start(id, d, b, opt) {
    const t = ctx.currentTime + (opt.delay || 0), s = ctx.createBufferSource(); s.buffer = b;
    const pr = d.pitch || 0.04; s.playbackRate.value = (opt.rate || 1) * (1 + (Math.random() * 2 - 1) * pr);
    const g = ctx.createGain(), vol = (d.vol == null ? 1 : d.vol) * (opt.vol == null ? 1 : opt.vol);
    g.gain.setValueAtTime(vol, t);
    if (opt.tail != null && opt.tail < 1) { const L = b.duration / s.playbackRate.value, cut = Math.max(0.08, L * opt.tail); g.gain.setValueAtTime(vol, t + cut * 0.6); g.gain.exponentialRampToValueAtTime(0.0005, t + cut); s.stop(t + cut + 0.02); }
    let node = g; s.connect(g);
    if (opt.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, opt.pan)); g.connect(p); node = p; }
    node.connect(bus[d.cat] || bus.events);
    const v = { id, cat: d.cat, pri: d.pri || 1, t: performance.now(), s, g };
    VOICES.add(v); s.onended = () => { VOICES.delete(v); try { node.disconnect(); } catch (e) {} };
    s.start(t);
  }
  function stopV(v, fade) { try { const t = ctx.currentTime; v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + fade); v.s.stop(t + fade + 0.01); } catch (e) {} VOICES.delete(v); }
  function stopCat(...cats) { for (const v of [...VOICES]) if (cats.includes(v.cat)) stopV(v, 0.25); }

  /* ---------- музыка: два <audio>, плейлист раздела, плавные переходы, заставки результата ---------- */
  const Music = {
    els: [], cur: 0, sec: null, list: [], idx: -1, fadeT: 2.5, stingUntil: 0, paused: false,
    el(i) { if (!this.els[i]) { const a = new window.Audio(); a.preload = 'none'; a.crossOrigin = 'anonymous'; a._g = 0; a.volume = 0;
        a.addEventListener('timeupdate', () => { if (i === this.cur && a.duration && a.duration - a.currentTime < this.fadeT + 0.3 && !a._next) { a._next = 1; this.next(); } });
        // трек из кэша устройства: длительность бывает неизвестна (Infinity) — тогда переход к следующему по окончании (2026-12-04)
        a.addEventListener('ended', () => { if (i === this.cur && !a._next) { a._next = 1; this.next(); } });
        a.addEventListener('error', () => { if (i === this.cur && !a._next) { a._next = 1; MISSING.add(a._p); setTimeout(() => this.next(), 300); } });
        this.els[i] = a; } return this.els[i]; },
    target() { return chVol('music') * curve(lv('master')) * (cfg.mute ? 0 : 1) * this.duckK; },
    duckK: 1, duckUntil: 0,
    vol() { for (const a of this.els) if (a) a.volume = Math.max(0, Math.min(1, a._g * this.target())); },
    ramp(a, to, sec, done) { clearInterval(a._ri); const from = a._g, t0 = performance.now();
      a._ri = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / (sec * 1000)); a._g = from + (to - from) * k; this.vol(); if (k >= 1) { clearInterval(a._ri); if (done) done(); } }, 50); },
    section(sec) {   // смена раздела; тот же раздел — музыка не начинается заново
      if (sec === this.sec) return; this.sec = sec;
      const M = REG().music, L = (sec === 'fest' ? (M.fest || []).concat(M.camp || []) : M[sec] || []).filter(f => !MISSING.has(f));   // в праздник в лагере — новогодние вперемешку с лагерными
      this.list = L.slice().sort(() => Math.random() - 0.5); this.idx = -1;
      if (performance.now() < this.stingUntil) return;   // идёт заставка результата — раздел включится после неё
      this.next(true); },
    next(cut) {
      const old = this.els[this.cur]; if (old && !old.paused) { const o = old; this.ramp(o, 0, cut ? 1.2 : this.fadeT, () => { o.pause(); }); }
      if (!this.list.length || !unlocked || cfg.mute || cfg.musicOff) return;
      this.idx = (this.idx + 1) % this.list.length; const p = this.list[this.idx];
      this.cur = this.cur ? 0 : 1; const a = this.el(this.cur); a._next = 0; a._p = p; a._g = 0; a.src = BASE + p; a.currentTime = 0;
      const pr = a.play(); if (pr && pr.catch) pr.catch(() => {}); this.ramp(a, 1, cut ? 1.5 : this.fadeT); },
    stinger(id) {   // заставка победы/поражения: музыка раздела затухает, заставка, потом музыка раздела снова
      const L = (REG().stingers[id] || []).filter(f => !MISSING.has(f)); if (!L.length || !unlocked || cfg.mute) return;
      for (const a of this.els) if (a && !a.paused) { const o = a; this.ramp(o, 0, 0.8, () => o.pause()); }
      const s = this.el(2); s._g = 1; s.src = BASE + L[Math.floor(Math.random() * L.length)]; s.currentTime = 0; this.vol();
      const pr = s.play(); if (pr && pr.catch) pr.catch(() => {});
      this.stingUntil = performance.now() + 8000; const sec = this.sec;
      s.onended = () => { this.stingUntil = 0; if (this.sec === sec) { this.idx = -1; this.next(true); } else { const n = this.sec; this.sec = null; this.section(n); } }; },
    duck(k, ms) { this.duckK = Math.min(this.duckK, k); this.duckUntil = performance.now() + ms; this.vol();
      clearTimeout(this._dt); this._dt = setTimeout(() => { const t0 = performance.now(), from = this.duckK; const f = () => { const q = Math.min(1, (performance.now() - t0) / 900); this.duckK = from + (1 - from) * q; this.vol(); if (q < 1) requestAnimationFrame(f); }; f(); }, ms); },
    kick() {   // браузер отклонил запуск без жеста — повторить при следующем касании
      const a = this.els[this.cur]; if (a && a.paused && a.src && a._g > 0 && !hidden && !cfg.mute && !cfg.musicOff && performance.now() > this.stingUntil) { const p = a.play(); if (p && p.catch) p.catch(() => {}); } },
    pause() { for (const a of this.els) if (a && !a.paused) { a.pause(); a._bg = 1; } },
    resume() { for (const a of this.els) if (a && a._bg) { a._bg = 0; const p = a.play(); if (p && p.catch) p.catch(() => {}); } },
    stopAll() { for (const a of this.els) if (a && !a.paused) { const o = a; this.ramp(o, 0, 1, () => o.pause()); } }
  };

  /* ---------- атмосфера: до двух слоёв (основа + погода), плавная смена ---------- */
  const Amb = {
    layers: {},   // слот ('base'|'wx') → { id, src, g }
    set(slot, id) {
      const cur = this.layers[slot]; if (cur && cur.id === id) return;
      if (cur) { const c = cur; try { c.g.gain.setTargetAtTime(0, ctx.currentTime, 0.6); setTimeout(() => { try { c.src.stop(); } catch (e) {} }, 2500); } catch (e) {} delete this.layers[slot]; }
      if (!id || !live()) return; const d = (REG().ambient || {})[id]; if (!d || !d.files || !d.files.length) return;
      const f = d.files[Math.floor(Math.random() * d.files.length)], me = { id, f }; this.layers[slot] = me;
      load(f).then(b => { if (!b || this.layers[slot] !== me) return; const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
        const g = ctx.createGain(); g.gain.value = 0; s.connect(g); g.connect(bus.ambient); s.start(0, Math.random() * Math.max(0, b.duration - 1));
        g.gain.setTargetAtTime(d.vol == null ? 1 : d.vol, ctx.currentTime, 1.2); me.src = s; me.g = g; });
    },
    uses(f) { return Object.values(this.layers).some(l => l && l.f === f); },
    vol() {}, pause() {}, resume() {},
    clear() { this.set('base', null); this.set('wx', null); }
  };

  /* ---------- сцена: какой раздел сейчас (музыка + атмосфера) — опрос раз в секунду, без привязки к каждому экрану ---------- */
  const Scene = {
    sec: null, amb: null,
    pick() {
      let B = null; try { B = typeof battle !== 'undefined' ? battle : null; } catch (e) {}
      if (B && !B.done) { const I = B.info || {}, k = I.kind || ''; return (I.live || I.spect || ['pvp', 'duel', 'raid'].includes(k) || (k === 'zone' && I.pvp)) ? 'pvp' : 'pve'; }
      let R = 'home', hasS = false; try { R = route; hasS = !!S; } catch (e) {}
      if (!hasS) return 'menu';
      if (R === 'clan') return 'clan';
      if (R === 'zone') return 'zone';
      try { if (typeof sqTab !== 'undefined' && sqTab === 'exp' && R === 'squad') return 'exped'; } catch (e) {}
      try { if (NY_SCALE.on && (R === 'home' || R === 'camp')) return 'fest'; } catch (e) {}
      return 'camp';
    },
    ambOf(sec) {   // атмосфера раздела; в бою — по региону карты и погоде
      if (sec === 'pve' || sec === 'pvp') { let m = null; try { m = battle.b.map || battle.info.map || null; } catch (e) {}
        const A = REG().regionAmb || {}, base = m && A[m.region] || 'amb_wind', wx = m && m.weather ? ({ rain: 'amb_rain', snow: 'amb_blizzard', storm: 'amb_storm' })[m.weather] || null : null; return [base, wx]; }
      return [({ camp: 'amb_base', fest: 'amb_base', clan: 'amb_base', zone: 'amb_ruins', exped: 'amb_wind', menu: null })[sec] || null, null];
    },
    tick() {
      if (!unlocked) return; const s = this.pick();
      if (s !== this.sec) { const wasBattle = this.sec === 'pve' || this.sec === 'pvp'; this.sec = s; Music.section(s); const [a, w] = this.ambOf(s); Amb.set('base', a); Amb.set('wx', w);
        if (wasBattle && s !== 'pve' && s !== 'pvp') stopCat('weapons', 'combat'); if (s === 'pve' || s === 'pvp') preloadBattle(); }
    }
  };
  if (AUDIO_ON) setInterval(() => Scene.tick(), 700);

  /* ---------- API ---------- */
  return {
    get cfg() { return Object.assign({}, cfg); }, DEF,
    set(k, v) { if (!(k in DEF)) return; cfg[k] = typeof DEF[k] === 'boolean' ? !!v : Math.max(0, Math.min(100, Math.round(+v || 0))); save(); applyVol();
      if (k === 'musicOff' || k === 'mute') { if (cfg.mute || cfg.musicOff) Music.stopAll(); else { const s = Music.sec; Music.sec = null; Music.section(s); } } },
    reset() { cfg = Object.assign({}, DEF); save(); applyVol(); const s = Music.sec; Music.sec = null; Music.section(s); },
    play, preload, preloadCat, stopCat, unlock, stinger: id => Music.stinger(id),
    has: id => { const d = REG().sfx[id]; return !!(d && d.files && d.files.length); },
    state: () => ({ ctx: ctx ? ctx.state : 'нет', unlocked, sec: Scene.sec, music: Music.list[Music.idx] || null, mlist: Music.list.length, mplay: Music.els.map(a => a ? (a.paused ? 'пауза' : 'играет') + ' ' + (a._p || '') : '-'), voices: VOICES.size, bufs: BUF.size, missing: [...MISSING] })
  };
})();
