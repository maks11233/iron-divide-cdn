'use strict';
/* Переходник старого API Snd (вызовы в rz-new-era.html) на новый менеджер Audio2 (js/audio.js + js/audio-reg.js), 2026-11-30.
   Старый синтез удалён (копия — server/data/manual-backups/code-pre-audio2/sound.js). Здесь только «какой звук на какое событие». */
const Snd = (() => {
  const A = () => (typeof Audio2 !== 'undefined' ? Audio2 : null);
  const P = (id, o) => { const a = A(); return a ? a.play(id, o) : false; };
  const has = id => { const a = A(); return !!(a && a.has(id)); };
  const first = (ids, o) => { for (const id of ids) if (has(id)) return P(id, o); return false; };
  const WPN = () => (typeof AUDIO_REG !== 'undefined' && AUDIO_REG.weapon) || {};
  let lastShot = 0, shotsWin = 0;
  return {
    off: typeof AUDIO_ON !== 'undefined' ? !AUDIO_ON : true,   // звук скрыт выключателем в js/audio.js
    get cfg() { const a = A(); return a ? a.cfg : {}; },
    set: (k, v) => { const a = A(); if (a) a.set(k, v); },
    unlock: () => { const a = A(); if (a) a.unlock(); },
    /* выстрел: wt — класс оружия; o.pan — стерео, o.far — дальняя сторона (тише), o.crit — крит */
    shot(wt, o = {}) {
      const now = performance.now(); if (now - lastShot > 120) { lastShot = now; shotsWin = 0; } if (++shotsWin > 8) return;   // массовый бой: не больше 8 выстрелов за 120 мс
      const id = WPN()[wt] || 'rifle_burst', vol = o.far ? 0.72 : 1;
      if (!first([id, ['smg_burst', 'lmg_burst', 'rifle_single'].includes(id) ? 'rifle_burst' : 'pistol'], { pan: o.pan, vol })) return;
      if (o.crit) P('crit', { pan: o.pan, delay: 0.05, vol: 0.8 });
      else if (Math.random() < 0.06) P(Math.random() < 0.5 ? 'flyby' : 'ricochet', { pan: -(o.pan || 0), delay: 0.12 });
    },
    boom(o = {}) { const id = o.big ? 'grenade_big' : 'grenade'; first([id, 'grenade'], { pan: o.pan, delay: o.delay || 0, vol: o.small && !o.big ? 0.85 : 1 }); },
    airstrike() { first(['airstrike', 'artillery', 'grenade_big', 'grenade'], {}); },
    stun() { first(['flashbang', 'grenade'], { vol: 0.8 }); },
    heal() { P('medkit', {}); },
    shield() { P('shield', {}); },
    revive() { first(['revive', 'medkit'], {}); },
    down(o = {}) { P('death', { delay: o.delay || 0 }); },
    item(fam) { if (fam === 'stim') P('stim', {}); else if (fam === 'med') P('medkit', {}); else if (fam === 'rev') first(['revive', 'medkit'], {}); else if (fam === 'ammo') P('reload', {}); },
    ability() { P('ability', {}); },
    /* попадание/промах по цели: armor — в бронепластину (не каждое, чтобы не было каши), pierce — пробитие (крит), cover — пуля в укрытие */
    impact(k, o = {}) { if (k === 'cover') { if (Math.random() < 0.5) first(['hit_cover', 'ricochet'], o); } else if (k === 'pierce') P('pierce', o); else if (Math.random() < 0.35) P('hit_armor', Object.assign({ vol: 0.8 }, o)); },
    /* события и уведомления */
    fx(k, o = {}) {
      switch (k) {
        case 'win': case 'lose': { const a = A(); if (a) a.stinger(k); return; }
        case 'levelup': return P('levelup', o);
        case 'levelup_merc': return first(['levelup_merc', 'levelup'], o);
        case 'msg': return P('pm', o);
        case 'mention': return first(['mention', 'pm'], o);
        case 'tier': { const t = o.tier | 0; return first(t >= 4 ? ['loot_legend', 'loot_epic', 'loot_rare'] : t === 3 ? ['loot_epic', 'loot_rare'] : t === 2 ? ['loot_rare', 'loot_common'] : ['loot_common'], {}); }
        case 'loot': return P('loot_common', o);
        default: return P(k, o);   // achievement, medal, league_up, special, system, battle_invite, clan_invite …
      }
    },
    test(ch) { const T = { weapons: ['pistol', 'rifle_burst'], combat: ['grenade'], events: ['levelup', 'loot_rare'], notify: ['pm'] }; first(T[ch] || [], {}); },
    music: () => null, state: () => { const a = A(); return a ? a.state() : { off: true }; }
  };
})();
