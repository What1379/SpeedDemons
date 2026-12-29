// The race, run on the world's stadium track: countdown, local physics, bots (solo) or server states
// (online), the chase camera and the HUD.
const Race = (() => {
  const COUNTDOWN = 3;            // seconds from "on your marks" to the gun
  const tracker = new StepTracker();
  let cfg = null, runners = [], me = null, t = 0, done = false, finishWait = 0;
  let banner = null, lastSend = 0, hudAt = 0, lastRead = { cadence: 0, rhythm: 0.5 };
  let mini, mctx;
  const rng = Math.random;
  const $ = id => document.getElementById(id);

  function init() {
    mini = $('miniCanvas');
    mctx = mini.getContext('2d');
    Input.bindArea($('raceArea'));
  }

  // c: { L, mode: 'solo' | 'online', runners: [{ id, name, skin, tone, attrs, lane, bot, you }] }
  function start(c) {
    cfg = c;
    t = -COUNTDOWN; done = false; finishWait = 0; banner = null; lastSend = 0;
    tracker.reset();
    World.setRacing(true);
    runners = c.runners.map(p => {
      const skin = skinById(p.skin);
      const r = {
        id: p.id, name: p.name, lane: p.lane, attrs: p.attrs, you: !!p.you, isBot: !!p.bot,
        color: skin.shirt, skin, target: null,
        a: new Athlete3D.Athlete({ skin, tone: p.tone }, p.you ? 'YOU' : p.name, p.you),
      };
      World.scene.add(r.a.root);
      if (c.mode === 'solo' && p.bot) {
        r.bot = Sim.makeBot(p.id, p.name, p.attrs, p.skin, c.L, rng);
        r.r = r.bot.r;
      } else r.r = Sim.newRunner();
      return r;
    });
    me = runners.find(r => r.you);
    $('hudKeys').hidden = Input.isTouch;
    $('hudTap').hidden = !Input.isTouch;
    for (const a of ['accel', 'speed', 'stamina']) {
      $('hud_' + a).textContent = me.attrs[a];
      $('hudbar_' + a).style.width = me.attrs[a] + '%';
    }
    $('hudFinish').hidden = true;
    Input.handler = {
      step: foot => onStep(foot),
      back: () => App.confirmQuitRace(),
    };
    place();
    World.camPreset(heading(me), 0.3, 6.5);
    resize();
  }

  function onStep(foot) {
    if (t < 0 || !me || me.r.finished) return;
    const now = performance.now();
    const ok = tracker.step(foot, now);
    const key = $(foot === 'R' ? 'keyD' : 'keyA');
    if (foot) { key.classList.add('on'); setTimeout(() => key.classList.remove('on'), 90); }
    if (!ok) {
      me.r.v *= 0.82;
      banner = { text: 'STUMBLE! Alternate A and D', color: '#ff7043', until: t + 0.9 };
      Sfx.play('stumble');
    } else Sfx.play('step');
  }

  function resize() {
    if (!mini) return;
    const dpr = Math.min(2, devicePixelRatio || 1), mr = mini.getBoundingClientRect();
    mini.width = Math.round(mr.width * dpr); mini.height = Math.round(mr.height * dpr);
  }

  // ------------------------------------------------------------ simulation
  function update(dt) {
    if (!cfg) return;
    const prevT = t;
    t += dt;
    if (prevT < -COUNTDOWN / 2 && t >= -COUNTDOWN / 2) Sfx.play('set');
    if (prevT < 0 && t >= 0) { Sfx.play('gun'); banner = { text: 'GO!', color: '#76ff03', until: 0.8 }; }
    if (t < 0) return;
    const run = Math.min(dt, t);   // only the part of this frame after the gun

    // you
    const now = performance.now();
    lastRead = tracker.read(now);
    if (!me.r.finished) {
      Sim.step(me.r, me.attrs, lastRead.cadence, lastRead.rhythm, run, t, cfg.L);
      me.r.phase += lastRead.cadence * 0.5 * run;
      if (me.r.finished) onFinish();
    } else {
      Sim.step(me.r, me.attrs, 2.5, 1, run, t, cfg.L);   // jog it out
      me.r.phase += 1.25 * run;
    }

    // everyone else
    for (const r of runners) {
      if (r === me) continue;
      if (r.bot) {
        Sim.botTick(r.bot, cfg.L, run, t, rng);
      } else if (r.target) {
        const g = r.target, ext = g.d + g.v * Math.min(0.5, (now - g.at) / 1000);
        r.r.v += (g.v - r.r.v) * Math.min(1, run * 6);
        r.r.d += r.r.v * run;
        r.r.d += (ext - r.r.d) * Math.min(1, run * 5);
        r.r.phase += r.r.v * run / 2.2;
      }
    }

    if (cfg.mode === 'online') {
      if (now - lastSend > 100) { Net.send('st', { d: +me.r.d.toFixed(2), v: +me.r.v.toFixed(2) }); lastSend = now; }
      if (me.r.finished) {
        finishWait += dt;
        if (finishWait > 30 && !done) finishLocal();   // server went quiet: fall back to what we saw
      }
    } else if (me.r.finished && !done) {
      finishWait += dt;
      const allIn = runners.every(r => r.r.finished);
      if (allIn && finishWait > 1.5) finishLocal();
      else if (finishWait > 6) { fastForwardBots(); finishLocal(); }
    }
  }

  function onFinish() {
    Sfx.play('finish');
    const pl = runners.filter(r => r.r.finished && r.r.time < me.r.time).length + 1;
    banner = { text: `${ordinal(pl)}  ·  ${me.r.time.toFixed(2)}s`, color: pl === 1 ? '#ffd54f' : '#fff', until: t + 4 };
    if (cfg.mode === 'online') Net.send('fin', { time: +me.r.time.toFixed(3) });
    $('hudFinish').hidden = false;
  }

  function fastForwardBots() {
    let tt = t;
    for (let i = 0; i < 60 * 600 && runners.some(r => r.bot && !r.r.finished); i++) {
      tt += 1 / 60;
      for (const r of runners) if (r.bot && !r.r.finished) Sim.botTick(r.bot, cfg.L, 1 / 60, tt, rng);
    }
  }

  function finishLocal() {
    end(runners.map(r => ({ id: r.id, name: r.name, time: r.r.finished ? r.r.time : null, you: r.you, bot: r.isBot })));
  }

  // Online: the server's word on the finishing order.
  function onResults(list) {
    if (!cfg || done) return;
    end(list.map(x => ({ ...x, you: x.id === me.id })));
  }

  function end(list) {
    done = true;
    list.sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9));
    const c = cfg;
    setTimeout(() => App.raceResults({ L: c.L, mode: c.mode, list }), 400);
  }

  // Online: positions of the other runners (players and server bots).
  function onStates(list) {
    if (!cfg) return;
    const at = performance.now();
    for (const [id, d, v, time] of list) {
      const r = runners.find(x => x.id === id);
      if (r && r !== me) {
        if (!r.target) { r.r.d = d; r.r.v = v; }
        r.target = { d, v, at };
        if (time && !r.r.finished) { r.r.finished = true; r.r.time = time; }
      }
    }
  }

  function playerLeft(id) {
    const r = runners.find(x => x.id === id);
    if (r) { r.name += ' (left)'; r.a.root.visible = false; }
  }

  function stop() {
    if (cfg) {
      for (const r of runners) { World.scene.remove(r.a.root); r.a.dispose(); }
      runners = [];
      World.setRacing(false);
    }
    cfg = null;
    $('raceBanner').hidden = true;
  }

  // ------------------------------------------------------------ rendering
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');

  function spot(r, d) {
    const [px, py] = Draw.racePoint(Math.min(d, cfg.L + 40), cfg.L, r.lane + 0.5);
    return World.trackToWorld(px, py);
  }
  function heading(r) {
    const a = spot(r, r.r.d), b = spot(r, r.r.d + 0.5);
    return Math.atan2(b.x - a.x, b.z - a.z);
  }
  function place() {
    const crouch = t < -COUNTDOWN / 2 ? 0.55 : t < 0 ? 1 : Math.max(0, 1 - t * 4);
    for (const r of runners) {
      const p = spot(r, r.r.d), h = heading(r);
      r.a.root.position.set(p.x, 0, p.z);
      r.a.root.rotation.y = h;
      r.a.pose(r.r.phase, Math.min(1, r.r.v / 7.5), crouch);
      World.emitTrail(r.skin, p.x, p.z, h, r.r.v);
    }
  }

  function render(dt) {
    if (!cfg) return;
    place();
    const p = me.a.root.position;
    World.updateCamera(dt, { x: p.x, y: 1.3, z: p.z }, heading(me), 5);
    World.updateParticles(dt);

    let text = null, color = '#fff';
    if (t < -COUNTDOWN / 2) text = 'ON YOUR MARKS';
    else if (t < 0) text = 'SET…';
    else if (banner && t < banner.until) { text = banner.text; color = banner.color; }
    const b = $('raceBanner');
    b.hidden = !text;
    if (text) { b.textContent = text; b.style.color = color; }

    Draw.minimap(mctx, mini.width, mini.height, cfg.L, runners.map(r => ({ d: r.r.d, lane: r.lane, color: r.color, you: r.you })));
    if (performance.now() - hudAt > 66) { hudAt = performance.now(); hud(); }
  }

  function hud() {
    const r = me.r, L = cfg.L;
    const pl = [...runners].sort((a, b) => {
      if (a.r.finished && b.r.finished) return a.r.time - b.r.time;
      if (a.r.finished !== b.r.finished) return a.r.finished ? -1 : 1;
      return b.r.d - a.r.d;
    }).indexOf(me) + 1;
    $('hudPlace').textContent = ordinal(pl);
    $('hudOf').textContent = '/' + runners.length;
    $('hudTime').textContent = (r.finished ? r.time : Math.max(0, t)).toFixed(2) + 's';
    $('hudLeft').textContent = r.finished ? 'Finished' : `${Math.max(0, L - r.d).toFixed(0)}m to go`;
    $('hudSpeed').textContent = (r.v * 3.6).toFixed(1);
    // stamina and how long it lasts at the current pace
    const st = r.stamina;
    $('hudStamina').style.width = st + '%';
    $('hudStamina').style.background = st > 50 ? '#42a5f5' : st > 25 ? '#ffb300' : '#ef5350';
    $('hudStaminaPct').textContent = Math.round(st) + '%';
    const c = lastRead.cadence / Sim.CAD_MAX;
    const rate = Sim.staminaRate(me.attrs, Math.min(c, 1.4), lastRead.rhythm);
    $('hudStaminaLeft').textContent = r.finished ? '' : rate > 0.05 ? `≈ ${Math.round(st / rate)}s at this pace` : 'recovering';
    // cadence meter
    const cad = lastRead.cadence;
    $('hudCadNeedle').style.left = Math.min(100, cad / 12 * 100) + '%';
    $('hudCad').textContent = cad.toFixed(1);
    const rh = lastRead.rhythm, rhEl = $('hudRhythm');
    if (cad < 0.5) { rhEl.textContent = 'TAP TO RUN'; rhEl.style.color = '#ccc'; }
    else if (cad > Sim.CAD_MAX * 1.12) { rhEl.textContent = 'OVER-STRIDING · wasting energy'; rhEl.style.color = '#ef5350'; }
    else if (rh > 0.75) { rhEl.textContent = 'SMOOTH RHYTHM'; rhEl.style.color = '#76ff03'; }
    else if (rh > 0.45) { rhEl.textContent = 'STEADY'; rhEl.style.color = '#ffd54f'; }
    else { rhEl.textContent = 'CHOPPY · keep an even beat'; rhEl.style.color = '#ff7043'; }
  }

  return { init, start, update, render, resize, stop, onStates, onResults, playerLeft, get active() { return !!cfg; }, get mode() { return cfg ? cfg.mode : null; } };
})();
