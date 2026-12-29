// Gym mini-games. Each station trains one attribute; the score (0..1) times the equipment tier gives XP.
const Training = (() => {
  const tracker = new StepTracker();
  let canvas, ctx, W = 0, H = 0, dpr = 1;
  let st = null;

  function init() {
    canvas = document.getElementById('trainCanvas');
    ctx = canvas.getContext('2d');
    Input.bindArea(document.getElementById('trainArea'));
  }

  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }

  function start(station) {
    const tier = TIERS[Profile.data.equip[station.id]];
    tracker.reset();
    st = {
      station, tier, game: station.game, t: -3, dur: ECON.trainSeconds, done: false,
      // rhythm
      inZone: 0, cadence: 0, phase: 0, belt: 0,
      // timing
      marker: 0, dir: 1, reps: 0, quality: 0, misses: 0, rep: 0, fail: 0, flash: null,
      // mash
      power: 0, dist: 0, tapRate: 0, lastTap: 0,
    };
    Input.handler = {
      step: () => press(),
      tap: () => press(),
      action: () => press(),
      back: () => App.quitTraining(),
    };
    if (st.game === 'rhythm') Input.handler.step = foot => { if (st.t >= 0) tracker.step(foot, performance.now()) || flash('Alternate A and D!', '#ff7043'); };
    if (st.game === 'rhythm') Input.handler.tap = () => { if (st.t >= 0) tracker.step(null, performance.now()); };
    resize();
  }

  function flash(text, color) { st.flash = { text, color, until: st.t + 0.7 }; }

  // ------------------------------------------------------------ games
  // Treadmill: a slowly drifting pace. Bike: intervals that jump every 3.5s.
  function zone(t) {
    if (st.station.id === 'bike') {
      const c = [3.5, 5.5, 4, 6.5, 3, 6, 4.5][Math.floor(Math.max(0, t) / 3.5) % 7];
      return [c - 0.8, c + 0.8];
    }
    const c = 4.6 + 1.3 * Math.sin(Math.max(0, t) * 0.4);
    return [c - 0.75, c + 0.75];
  }
  const timingZone = () => Math.max(0.08, 0.26 - st.reps * 0.012);

  function press() {
    if (!st || st.t < 0 || st.done) return;
    if (st.game === 'timing') {
      if (st.rep > 0 || st.fail > 0) return;
      const half = timingZone() / 2, off = Math.abs(st.marker - 0.5);
      if (off <= half) {
        const q = 1 - (off / half) * 0.5;
        st.reps++; st.quality += q; st.rep = 1;
        flash(q > 0.9 ? 'PERFECT!' : 'GOOD', q > 0.9 ? '#76ff03' : '#ffd54f');
        Sfx.play(q > 0.9 ? 'perfect' : 'rep');
      } else {
        st.misses++; st.fail = 1;
        flash('MISSED', '#ef5350');
        Sfx.play('stumble');
      }
    } else if (st.game === 'mash') {
      const now = performance.now();
      if (st.lastTap) st.tapRate += (1000 / Math.max(60, now - st.lastTap) - st.tapRate) * 0.3;
      st.lastTap = now;
      if (st.rep > 0) return;
      st.power = Math.min(1, st.power + 0.085);
      Sfx.play('step');
    }
  }

  function update(dt) {
    if (!st || st.done) return;
    const prev = st.t;
    st.t += dt;
    if (prev < 0 && Math.ceil(prev) !== Math.ceil(st.t)) Sfx.play(st.t >= 0 ? 'gun' : 'set');
    if (st.t < 0) return;

    if (st.game === 'rhythm') {
      const { cadence, rhythm } = tracker.read(performance.now());
      st.cadence = cadence;
      st.phase += cadence * 0.5 * dt;
      st.belt += dt * (1 + cadence * 0.5);
      const [lo, hi] = zone(st.t);
      if (cadence >= lo && cadence <= hi && rhythm > 0.3) st.inZone += dt;
    } else if (st.game === 'timing') {
      const speed = 0.75 + st.reps * 0.06;
      st.marker += st.dir * speed * dt;
      if (st.marker > 1) { st.marker = 2 - st.marker; st.dir = -1; }
      if (st.marker < 0) { st.marker = -st.marker; st.dir = 1; }
      if (st.rep > 0) st.rep = Math.max(0, st.rep - dt / 0.7);
      if (st.fail > 0) st.fail = Math.max(0, st.fail - dt / 0.6);
    } else {
      if (performance.now() - st.lastTap > 400) st.tapRate *= Math.pow(0.1, dt);
      if (st.rep > 0) {
        st.rep = Math.max(0, st.rep - dt / 0.5);
        if (st.rep === 0) st.power = 0;
      } else {
        st.power = Math.max(0, st.power - (0.3 + st.reps * 0.02) * dt);
        if (st.power >= 1) {
          st.reps++; st.rep = 1;
          flash(st.station.id === 'sled' ? '+10m!' : 'REP!', '#76ff03');
          Sfx.play('rep');
        }
      }
      st.phase += st.tapRate * 0.5 * dt;
    }

    if (st.t >= st.dur) finish();
  }

  function score() {
    if (st.game === 'rhythm') return Math.min(1, st.inZone / st.dur);
    if (st.game === 'timing') return Math.min(1, st.quality / 14);
    return Math.min(1, (st.reps + st.power * 0.5) / 8);
  }

  function finish() {
    st.done = true;
    Input.handler = null;
    const sc = score(), attr = st.station.attr;
    const xp = Math.round(10 + sc * 50 * st.tier.mult);
    const before = Profile.data.attrs[attr];
    const ups = Profile.addXP(attr, xp);
    Sfx.play('finish');
    const s = st;
    setTimeout(() => App.trainResults({ station: s.station, score: sc, xp, ups, before, after: Profile.data.attrs[attr], reps: s.reps }), 500);
  }

  function stop() { st = null; Input.handler = null; }

  // ------------------------------------------------------------ drawing
  function render() {
    if (!st) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const look = { skin: skinById(Profile.data.skin), tone: Profile.data.tone };
    const floor = H * 0.84, fs = Math.min(H * 0.24, W * 0.3), cx = W * 0.5;
    const metal = st.tier.color;

    // room
    ctx.fillStyle = '#1d2230'; ctx.fillRect(0, 0, W, floor);
    ctx.fillStyle = '#252b3c';
    for (let x = 0; x < W; x += 120) ctx.fillRect(x, 0, 60, floor);
    ctx.fillStyle = '#3a3f4f'; ctx.fillRect(0, floor, W, H - floor);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let x = 0; x < W; x += 90) ctx.fillRect(x, floor, 2, H - floor);

    const L = (x1, y1, x2, y2, w, c) => Draw.line(ctx, x1, y1, x2, y2, w, c);
    const plate = (x, y, r) => {
      ctx.fillStyle = '#15171d'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = metal; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ccc'; ctx.beginPath(); ctx.arc(x, y, 0.035, 0, Math.PI * 2); ctx.fill();
    };
    const id = st.station.id;
    const k = st.rep > 0 ? Math.sin(Math.PI * (1 - st.rep)) : 0;          // 0 → 1 → 0 over a rep
    const shake = st.fail > 0 ? Math.sin(st.t * 60) * 0.02 * st.fail : 0;

    const fig = (pose, dx = 0, dy = 0) => Draw.athlete(ctx, cx + dx * fs, floor + dy * fs, fs, pose, look);
    const inWorld = fn => { ctx.save(); ctx.translate(cx, floor); ctx.scale(fs, fs); ctx.lineCap = 'round'; fn(); ctx.restore(); };

    if (id === 'treadmill') {
      inWorld(() => {
        L(0.95, -0.12, 1.05, -1.15, 0.07, metal);
        ctx.fillStyle = '#111'; ctx.fillRect(0.85, -1.4, 0.4, 0.26);
        ctx.fillStyle = '#4fc3f7'; ctx.fillRect(0.9, -1.35, 0.3, 0.1);
        ctx.fillStyle = '#2b2f3a'; ctx.fillRect(-1.0, -0.14, 2.1, 0.14);
        ctx.fillStyle = '#111'; ctx.fillRect(-0.95, -0.16, 2.0, 0.05);
        ctx.fillStyle = '#555';
        for (let i = 0; i < 12; i++) { const x = ((i * 0.2 - st.belt * 1.4) % 2.0 + 2.0) % 2.0 - 0.95; ctx.fillRect(x, -0.16, 0.03, 0.05); }
      });
      fig(Draw.runPose(st.phase, Math.min(1, st.cadence / 6)), -0.1, -0.16);
    } else if (id === 'bike') {
      const ang = st.phase * Math.PI * 2;
      const crank = [0.15, -0.32], pr = 0.17;
      inWorld(() => {
        L(-0.5, -0.02, 0.85, -0.02, 0.08, metal);
        L(-0.05, -0.78, crank[0], crank[1], 0.07, metal);
        L(crank[0], crank[1], 0.55, -0.32, 0.06, metal);
        L(0.48, -0.32, 0.6, -1.02, 0.07, metal);
        L(0.6, -1.02, 0.7, -1.04, 0.06, '#222');
        ctx.fillStyle = '#15171d'; ctx.beginPath(); ctx.arc(0.6, -0.3, 0.27, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = metal; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.arc(0.6, -0.3, 0.22, ang, ang + 4); ctx.stroke();
        L(-0.16, -0.8, 0.06, -0.8, 0.08, '#222');
        L(-0.1, -0.02, -0.05, -0.75, 0.06, metal);
      });
      const pedal = i => [crank[0] + Math.cos(ang + i * Math.PI) * pr, crank[1] + Math.sin(ang + i * Math.PI) * pr];
      fig({ hip: [-0.05, -0.86], lean: 0.6, feet: [pedal(0), pedal(1)], hands: [[0.68, -1.06], [0.66, -1.06]] });
    } else if (id === 'squat') {
      const s = Math.max(k, st.fail * 0.85);
      const hip = [-0.18 * s + shake, -0.88 + 0.42 * s], lean = 0.15 + 0.55 * s;
      const sh = Draw.shoulderOf(hip, lean), bar = [sh[0] - 0.06, sh[1] - 0.03];
      inWorld(() => { L(-0.45, 0, -0.45, -2.1, 0.08, metal); L(-0.45, -1.55, -0.3, -1.55, 0.06, metal); });
      fig({ hip, lean, feet: [[0.07, 0], [-0.02, 0]], hands: [[bar[0] + 0.05, bar[1] + 0.06], [bar[0] + 0.03, bar[1] + 0.06]] });
      inWorld(() => plate(bar[0], bar[1], 0.24));
    } else if (id === 'deadlift') {
      const s = st.fail > 0 ? 0.15 * st.fail : k;
      const hip = [-0.22 + 0.22 * s, -0.5 - 0.38 * s], lean = 1.1 * (1 - s) + 0.03;
      const sh = Draw.shoulderOf(hip, lean), hand = [sh[0] + shake, sh[1] + 0.56];
      fig({ hip, lean, feet: [[0.1, 0], [0.02, 0]], hands: [hand, [hand[0] - 0.02, hand[1]]] });
      inWorld(() => plate(hand[0], Math.min(-0.22, hand[1]), 0.22));
    } else if (id === 'pullup') {
      const s = st.rep > 0 ? 1 - (1 - st.rep) * 0.3 : st.power;
      const barY = -2.35;
      const sh = [0.0, barY + 0.57 - 0.52 * s], lean = -0.06;
      const hip = [sh[0] - Math.sin(lean) * Draw.B.torso, sh[1] + Math.cos(lean) * Draw.B.torso];
      inWorld(() => {
        L(-0.7, 0, -0.7, barY - 0.1, 0.08, metal); L(0.75, 0, 0.75, barY - 0.1, 0.08, metal);
        L(-0.7, barY, 0.75, barY, 0.06, metal);
      });
      fig({ hip, lean, feet: [[hip[0] - 0.28, hip[1] + 0.72], [hip[0] - 0.22, hip[1] + 0.76]], hands: [[0.12, barY], [0.08, barY]] });
    } else if (id === 'sled') {
      const dist = st.reps * 10 + st.power * 10 + (st.rep > 0 ? (1 - st.rep) * 2 : 0);
      inWorld(() => {
        ctx.fillStyle = '#2e7d32'; ctx.fillRect(-W / fs, 0, (W / fs) * 2, 0.08);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        for (let i = -6; i < 7; i++) { const x = i * 1.5 - ((dist * 0.5) % 1.5); ctx.fillRect(x, 0, 0.05, 0.08); }
      });
      const pose = Draw.runPose(st.phase, Math.min(1, 0.3 + st.tapRate / 8), 0.55);
      const sh = Draw.shoulderOf(pose.hip, pose.lean);
      pose.hands = [[sh[0] + 0.48, sh[1] + 0.1], [sh[0] + 0.46, sh[1] + 0.12]];
      fig(pose, -0.3, 0);
      inWorld(() => {
        L(0.6, -0.02, 0.6, -1.12, 0.06, metal);
        ctx.fillStyle = '#333'; ctx.fillRect(0.55, -0.3, 0.8, 0.28);
        L(0.5, -0.02, 1.45, -0.02, 0.06, metal);
        plate(1.0, -0.52, 0.24); plate(1.0, -0.86, 0.2);
      });
    }

    // HUD: meter, timer, score
    const t = st.t;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const mw = Math.min(W * 0.8, 520), mx = (W - mw) / 2, my = Math.max(70, H * 0.12), mh = 26;
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(mx - 10, my - 44, mw + 20, mh + 64);
    ctx.font = '700 15px system-ui, sans-serif'; ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(`${st.station.name} · ${ATTRS[st.station.attr].name}`, mx, my - 26);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.max(0, st.dur - Math.max(0, t)).toFixed(1)}s`, mx + mw, my - 26);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#11141c'; ctx.fillRect(mx, my, mw, mh);
    let caption = '';
    if (st.game === 'rhythm') {
      const max = 9, [lo, hi] = zone(t);
      ctx.fillStyle = '#2e7d32'; ctx.fillRect(mx + mw * lo / max, my, mw * (hi - lo) / max, mh);
      const inside = st.cadence >= lo && st.cadence <= hi;
      ctx.fillStyle = inside ? '#76ff03' : '#fff';
      ctx.fillRect(mx + mw * Math.min(1, st.cadence / max) - 2, my - 4, 4, mh + 8);
      caption = `In the zone ${Math.round(score() * 100)}%  ·  ${st.cadence.toFixed(1)} steps/s`;
    } else if (st.game === 'timing') {
      const z = timingZone();
      ctx.fillStyle = '#2e7d32'; ctx.fillRect(mx + mw * (0.5 - z / 2), my, mw * z, mh);
      ctx.fillStyle = '#76ff03'; ctx.fillRect(mx + mw * 0.5 - 1, my, 2, mh);
      ctx.fillStyle = '#fff'; ctx.fillRect(mx + mw * st.marker - 3, my - 5, 6, mh + 10);
      caption = `Reps ${st.reps}  ·  Misses ${st.misses}  ·  Score ${Math.round(score() * 100)}%`;
    } else {
      ctx.fillStyle = st.rep > 0 ? '#76ff03' : '#ffb300';
      ctx.fillRect(mx, my, mw * (st.rep > 0 ? 1 : st.power), mh);
      caption = st.station.id === 'sled' ? `Distance ${st.reps * 10}m  ·  Score ${Math.round(score() * 100)}%` : `Reps ${st.reps}  ·  Score ${Math.round(score() * 100)}%`;
    }
    ctx.font = '600 14px system-ui, sans-serif'; ctx.fillStyle = '#cfd6e4';
    ctx.fillText(caption, W / 2, my + mh + 16);

    let big = null, color = '#fff';
    if (t < 0) big = String(Math.ceil(-t));
    else if (t < 0.6) { big = 'GO!'; color = '#76ff03'; }
    else if (st.flash && t < st.flash.until) { big = st.flash.text; color = st.flash.color; }
    if (big) {
      ctx.font = `900 ${Math.min(56, W / 9)}px system-ui, sans-serif`;
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(big, W / 2, H * 0.4); ctx.fillStyle = color; ctx.fillText(big, W / 2, H * 0.4);
    }
  }

  return { init, start, update, render, resize, stop, get active() { return !!st && !st.done; } };
})();
