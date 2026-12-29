// The race: countdown, local physics, bots (solo) or server states (online), the track view and HUD.
const Race = (() => {
  const COUNTDOWN = 3;            // seconds from "on your marks" to the gun
  const tracker = new StepTracker();
  let cfg = null, runners = [], me = null, t = 0, done = false, finishWait = 0;
  let particles = [], banner = null, lastSend = 0, hudAt = 0, lastRead = { cadence: 0, rhythm: 0.5 };
  let crowd = null, crowdH = 0;
  let canvas, ctx, mini, mctx, W = 0, H = 0, dpr = 1;
  const rng = Math.random;

  function init() {
    canvas = document.getElementById('raceCanvas');
    ctx = canvas.getContext('2d');
    mini = document.getElementById('miniCanvas');
    mctx = mini.getContext('2d');
    Input.bindArea(document.getElementById('raceArea'));
  }

  // c: { L, mode: 'solo' | 'online', runners: [{ id, name, skin, tone, attrs, lane, bot, you }] }
  function start(c) {
    cfg = c;
    t = -COUNTDOWN; done = false; finishWait = 0; particles = []; banner = null; lastSend = 0;
    tracker.reset();
    runners = c.runners.map(p => {
      const skin = skinById(p.skin);
      const r = {
        id: p.id, name: p.name, lane: p.lane, attrs: p.attrs, you: !!p.you, isBot: !!p.bot,
        look: { skin, tone: p.tone }, color: skin.shirt, target: null,
      };
      if (c.mode === 'solo' && p.bot) {
        r.bot = Sim.makeBot(p.id, p.name, p.attrs, p.skin, c.L, rng);
        r.r = r.bot.r;
      } else r.r = Sim.newRunner();
      return r;
    });
    me = runners.find(r => r.you);
    document.getElementById('hudKeys').hidden = Input.isTouch;
    document.getElementById('hudTap').hidden = !Input.isTouch;
    for (const a of ['accel', 'speed', 'stamina']) {
      document.getElementById('hud_' + a).textContent = me.attrs[a];
      document.getElementById('hudbar_' + a).style.width = me.attrs[a] + '%';
    }
    document.getElementById('hudFinish').hidden = true;
    Input.handler = {
      step: foot => onStep(foot),
      back: () => App.confirmQuitRace(),
    };
    resize();
  }

  function onStep(foot) {
    if (t < 0 || !me || me.r.finished) return;
    const now = performance.now();
    const ok = tracker.step(foot, now);
    const key = document.getElementById(foot === 'R' ? 'keyD' : 'keyA');
    if (foot) { key.classList.add('on'); setTimeout(() => key.classList.remove('on'), 90); }
    if (!ok) {
      me.r.v *= 0.82;
      banner = { text: 'STUMBLE! Alternate A and D', color: '#ff7043', until: t + 0.9 };
      Sfx.play('stumble');
    } else Sfx.play('step');
  }

  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    W = rect.width; H = rect.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const mr = mini.getBoundingClientRect();
    mini.width = Math.round(mr.width * dpr); mini.height = Math.round(mr.height * dpr);
    crowd = null;
  }

  // ------------------------------------------------------------ simulation
  function update(dt) {
    if (!cfg) return;
    const prevT = t;
    t += dt;
    if (prevT < -COUNTDOWN / 2 && t >= -COUNTDOWN / 2) Sfx.play('set');
    if (prevT < 0 && t >= 0) { Sfx.play('gun'); banner = { text: 'GO!', color: '#76ff03', until: 0.8, big: true }; }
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

    // trails
    for (const r of runners) Draw.emitTrail(particles, r.look.skin, r.r.d - 0.3, r.lane, r.r.v);
    for (const p of particles) { p.x += p.vx * dt; p.h += p.vh * dt; p.life -= dt * 1.6; }
    particles = particles.filter(p => p.life > 0);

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
    const place = runners.filter(r => r.r.finished && r.r.time < me.r.time).length + 1;
    banner = { text: `${ordinal(place)}  ·  ${me.r.time.toFixed(2)}s`, color: place === 1 ? '#ffd54f' : '#fff', until: t + 4, big: true };
    if (cfg.mode === 'online') Net.send('fin', { time: +me.r.time.toFixed(3) });
    document.getElementById('hudFinish').hidden = false;
  }

  function fastForwardBots() {
    let tt = t;
    for (let i = 0; i < 60 * 600 && runners.some(r => r.bot && !r.r.finished); i++) {
      tt += 1 / 60;
      for (const r of runners) if (r.bot && !r.r.finished) Sim.botTick(r.bot, cfg.L, 1 / 60, tt, rng);
    }
  }

  function finishLocal() {
    const list = runners.map(r => ({ id: r.id, name: r.name, time: r.r.finished ? r.r.time : null, you: r.you, bot: r.isBot }));
    end(list);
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
    if (r) r.name += ' (left)';
  }

  function stop() { cfg = null; Input.handler = null; }

  // ------------------------------------------------------------ rendering
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');

  function buildCrowd(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w); c.height = Math.ceil(h);
    const g = c.getContext('2d');
    const colors = ['#ef5350', '#42a5f5', '#ffee58', '#66bb6a', '#ffffff', '#ab47bc', '#ffa726', '#26c6da', '#8d6e63'];
    g.fillStyle = '#2a2f3d'; g.fillRect(0, 0, c.width, c.height);
    const cell = 9;
    for (let y = 4, row = 0; y < h; y += cell, row++) {
      g.fillStyle = row % 2 ? '#323849' : '#2a2f3d';
      g.fillRect(0, y - 4, c.width, cell);
      for (let x = (row % 2) * 4; x < w; x += cell) {
        const hsh = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
        if (hsh < 0.12) continue;
        g.fillStyle = colors[Math.floor(hsh * 997) % colors.length];
        g.fillRect(x, y, 5, 4);
        g.fillStyle = SKIN_TONES[Math.floor(hsh * 131) % SKIN_TONES.length];
        g.fillRect(x + 1, y - 3, 3, 3);
      }
    }
    return c;
  }

  function render() {
    if (!cfg) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const L = cfg.L;
    const top = H * 0.4, bottom = H * 0.97, laneH = (bottom - top) / Sim.LANES;
    const fs = laneH * 0.95;                              // figure pixels per metre
    const ppm = Math.max(W / 34, fs * 0.6);               // track pixels per metre
    const camX = me.r.d - (W * 0.38) / ppm;
    const sx = d => (d - camX) * ppm;
    const laneY = lane => top + laneH * (Sim.LANES - lane + 0.78);

    // sky and stands
    const sky = ctx.createLinearGradient(0, 0, 0, top);
    sky.addColorStop(0, '#0e1630'); sky.addColorStop(1, '#2c3e66');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, top);
    const standTop = top * 0.18, standH = top * 0.66;
    if (!crowd || crowdH !== standH) { crowd = buildCrowd(Math.max(600, W), standH); crowdH = standH; }
    const off = ((camX * ppm * 0.35) % crowd.width + crowd.width) % crowd.width;
    for (let x = -off; x < W; x += crowd.width) ctx.drawImage(crowd, x, standTop);
    // floodlights
    ctx.fillStyle = 'rgba(255,255,220,0.9)';
    for (let i = 0; i < 4; i++) {
      const lx = ((i * 260 - camX * ppm * 0.15) % (W + 260) + W + 260) % (W + 260) - 130;
      ctx.fillRect(lx, standTop - 16, 40, 8);
    }
    // ad boards
    const adY = standTop + standH, adH = top - adY;
    ctx.fillStyle = '#0b0d14'; ctx.fillRect(0, adY, W, adH);
    ctx.font = `800 ${Math.max(10, adH * 0.55)}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    const adW = 230;
    for (let i = Math.floor(camX * ppm / adW) - 1; i * adW - camX * ppm < W; i++) {
      const x = i * adW - camX * ppm;
      ctx.fillStyle = i % 2 ? '#ff1744' : '#ffd54f';
      ctx.fillText(i % 2 ? 'SPEED DEMONS' : 'TRAIN · RACE · WIN', x + 12, adY + adH / 2);
    }

    // track
    ctx.fillStyle = '#c1502e'; ctx.fillRect(0, top, W, bottom - top);
    ctx.fillStyle = '#2f8f3a'; ctx.fillRect(0, bottom, W, H - bottom);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    for (let i = 0; i <= Sim.LANES; i++) {
      const y = top + i * laneH;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    // distance marks
    ctx.font = `700 ${Math.max(10, laneH * 0.22)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const first = Math.max(0, Math.ceil(camX / 10) * 10);
    for (let d = first; sx(d) < W + 20 && d < L; d += 10) {
      if (d === 0) continue;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx(d), top); ctx.lineTo(sx(d), bottom); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(`${d}m`, sx(d), bottom - laneH * 0.12);
    }
    // start line and lane numbers
    if (sx(0) > -60) {
      ctx.fillStyle = '#fff'; ctx.fillRect(sx(0) - 2, top, 4, bottom - top);
      ctx.font = `800 ${laneH * 0.4}px system-ui, sans-serif`;
      for (let i = 1; i <= Sim.LANES; i++) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillText(i, sx(0) - laneH * 0.45, top + laneH * (Sim.LANES - i + 0.5));
      }
    }
    // finish line
    const fx = sx(L);
    if (fx > -40 && fx < W + 200) {
      const sq = laneH / 4;
      for (let row = 0; row * sq < bottom - top; row++) {
        for (let col = 0; col < 2; col++) {
          ctx.fillStyle = (row + col) % 2 ? '#111' : '#fff';
          ctx.fillRect(fx + col * sq - sq, top + row * sq, sq, Math.min(sq, bottom - top - row * sq));
        }
      }
      ctx.fillStyle = '#ddd';
      ctx.fillRect(fx - 3, top - laneH * 1.6, 6, laneH * 1.6);
      ctx.fillStyle = '#ff1744';
      ctx.fillRect(fx - 70, top - laneH * 1.6, 140, laneH * 0.5);
      ctx.fillStyle = '#fff';
      ctx.font = `900 ${laneH * 0.36}px system-ui, sans-serif`;
      ctx.fillText('FINISH', fx, top - laneH * 1.35);
    }

    // trails behind the runners
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = Draw.trailColor(p);
      const s = fs * 0.12 * (0.5 + p.life);
      ctx.fillRect(sx(p.x) - s / 2, laneY(p.lane) - p.h * fs, s, s);
    }
    ctx.globalAlpha = 1;

    // runners, back lanes first
    const order = [...runners].sort((a, b) => b.lane - a.lane);
    const setting = t < 0 && t >= -COUNTDOWN / 2;
    for (const r of order) {
      const x = sx(r.r.d), y = laneY(r.lane);
      if (x < -fs * 2 || x > W + fs * 2) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(x, y, fs * 0.45, fs * 0.08, 0, 0, Math.PI * 2); ctx.fill();
      const amp = Math.min(1, r.r.v / 7);
      const pose = setting ? Draw.setPose() : Draw.runPose(r.r.phase, amp);
      Draw.athlete(ctx, x, y, fs, pose, r.look);
      // name tag
      ctx.font = `700 ${Math.max(10, fs * 0.2)}px system-ui, sans-serif`;
      const label = r.you ? 'YOU' : r.name;
      const tw = ctx.measureText(label).width + 10, ty = y - fs * 2.05;
      ctx.fillStyle = r.you ? 'rgba(255,213,79,0.95)' : 'rgba(0,0,0,0.55)';
      ctx.fillRect(x - tw / 2, ty - fs * 0.13, tw, fs * 0.26);
      ctx.fillStyle = r.you ? '#111' : '#fff';
      ctx.fillText(label, x, ty);
    }
    // runners off screen: arrow at the edge with the gap
    ctx.font = `700 ${Math.max(10, laneH * 0.22)}px system-ui, sans-serif`;
    for (const r of runners) {
      const x = sx(r.r.d);
      if (x >= -fs * 0.3 && x <= W + fs * 0.3) continue;
      const ahead = x > W, y = laneY(r.lane) - laneH * 0.4, ex = ahead ? W - 8 : 8;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.moveTo(ex, y); ctx.lineTo(ex + (ahead ? -14 : 14), y - 9); ctx.lineTo(ex + (ahead ? -14 : 14), y + 9);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = ahead ? 'right' : 'left';
      ctx.fillText(`${ahead ? '+' : '-'}${Math.abs(r.r.d - me.r.d).toFixed(0)}m`, ex + (ahead ? -18 : 18), y);
    }
    ctx.textAlign = 'center';

    // countdown and banners
    let text = null, color = '#fff', big = true;
    if (t < -COUNTDOWN / 2) text = 'ON YOUR MARKS';
    else if (t < 0) text = 'SET…';
    else if (banner && t < banner.until) { text = banner.text; color = banner.color; big = !!banner.big; }
    if (text) {
      ctx.font = `900 ${big ? Math.min(64, W / 11) : Math.min(30, W / 20)}px system-ui, sans-serif`;
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(text, W / 2, H * 0.3);
      ctx.fillStyle = color; ctx.fillText(text, W / 2, H * 0.3);
    }

    // minimap
    Draw.minimap(mctx, mini.width, mini.height, L, runners.map(r => ({ d: r.r.d, lane: r.lane, color: r.color, you: r.you })));
    if (performance.now() - hudAt > 66) { hudAt = performance.now(); hud(); }
  }

  function hud() {
    const r = me.r, L = cfg.L;
    const place = [...runners].sort((a, b) => {
      if (a.r.finished && b.r.finished) return a.r.time - b.r.time;
      if (a.r.finished !== b.r.finished) return a.r.finished ? -1 : 1;
      return b.r.d - a.r.d;
    }).indexOf(me) + 1;
    const $ = id => document.getElementById(id);
    $('hudPlace').textContent = ordinal(place);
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
    const rh = lastRead.rhythm;
    const rhEl = $('hudRhythm');
    if (cad < 0.5) { rhEl.textContent = 'TAP TO RUN'; rhEl.style.color = '#ccc'; }
    else if (cad > Sim.CAD_MAX * 1.12) { rhEl.textContent = 'OVER-STRIDING · wasting energy'; rhEl.style.color = '#ef5350'; }
    else if (rh > 0.75) { rhEl.textContent = 'SMOOTH RHYTHM'; rhEl.style.color = '#76ff03'; }
    else if (rh > 0.45) { rhEl.textContent = 'STEADY'; rhEl.style.color = '#ffd54f'; }
    else { rhEl.textContent = 'CHOPPY · keep an even beat'; rhEl.style.color = '#ff7043'; }
  }

  return { init, start, update, render, resize, stop, onStates, onResults, playerLeft, get active() { return !!cfg; }, get mode() { return cfg ? cfg.mode : null; } };
})();
