// Canvas drawing: the athlete figure (posed with 2-bone IK), the track view and the minimap.
const Draw = (() => {
  // Body proportions in metres. Poses use the same units with the origin on the ground, y pointing down.
  const B = { thigh: 0.46, shin: 0.46, torso: 0.56, upper: 0.3, fore: 0.29, head: 0.12, neck: 0.07 };
  const TAU = Math.PI * 2;

  // Two-bone IK: joint and end point for a limb rooted at (ax, ay) reaching for (tx, ty).
  // bend -1 puts the joint forward (knees), +1 backward (elbows), for a figure facing +x.
  function ik(ax, ay, tx, ty, l1, l2, bend) {
    let dx = tx - ax, dy = ty - ay, d = Math.hypot(dx, dy);
    const max = l1 + l2 - 1e-4;
    if (d > max) { dx *= max / d; dy *= max / d; d = max; }
    d = Math.max(d, 1e-4);
    const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const j = Math.atan2(dy, dx) + bend * Math.acos(Math.max(-1, Math.min(1, cos)));
    return [ax + Math.cos(j) * l1, ay + Math.sin(j) * l1, ax + dx, ay + dy];
  }

  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), m = f < 0 ? 0 : 255, k = Math.abs(f);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (m - v) * k));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }

  function line(ctx, x1, y1, x2, y2, w, color) {
    ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  const shoulderOf = (hip, lean) => [hip[0] + Math.sin(lean) * B.torso, hip[1] - Math.cos(lean) * B.torso];

  // ------------------------------------------------------------ poses
  // A pose is { hip:[x,y], lean, feet:[near, far], hands:[near, far] }.
  function runPose(phase, amp, lean = 0.16) {
    const hip = [0, -0.86 + 0.035 * amp * Math.cos(2 * phase * TAU)];
    const lean2 = lean + 0.12 * amp;
    const sh = shoulderOf(hip, lean2);
    const feet = [], hands = [];
    for (let i = 0; i < 2; i++) {
      const th = (phase + i * 0.5) * TAU;
      const swing = Math.max(0, Math.cos(th));
      feet.push([Math.sin(th) * 0.4 * amp + 0.05 - i * 0.08 * (1 - amp), -swing * 0.34 * amp]);
      const a = Math.sin(th + Math.PI);
      hands.push([sh[0] + a * 0.3 * amp + 0.03, sh[1] + 0.5 - 0.2 * amp - 0.1 * amp * a]);
    }
    return { hip, lean: lean2, feet, hands };
  }

  function setPose() {
    const hip = [-0.12, -0.52], lean = 1.25;
    return { hip, lean, feet: [[0.18, 0], [-0.38, 0]], hands: [[0.46, -0.02], [0.42, -0.02]] };
  }

  // ------------------------------------------------------------ figure
  // look = { skin, tone }; s = pixels per metre; opts.flip mirrors, opts.alpha fades.
  function athlete(ctx, x, y, s, pose, look, opts = {}) {
    const skin = look.skin, tone = SKIN_TONES[look.tone] || SKIN_TONES[0];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(opts.flip ? -s : s, s);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    if (skin.glow) { ctx.shadowColor = skin.glow; ctx.shadowBlur = Math.max(4, s * 0.18); }

    const [hx, hy] = pose.hip;
    const [sx, sy] = shoulderOf(pose.hip, pose.lean);
    const dirX = Math.sin(pose.lean), dirY = -Math.cos(pose.lean);
    const headX = hx + dirX * (B.torso + B.neck + B.head), headY = hy + dirY * (B.torso + B.neck + B.head);

    const arm = (i, dim) => {
      const [tx, ty] = pose.hands[i];
      const [ex, ey, wx, wy] = ik(sx, sy, tx, ty, B.upper, B.fore, 1);
      const t = dim ? shade(tone, -0.25) : tone;
      line(ctx, sx, sy, ex, ey, 0.1, t);
      line(ctx, ex, ey, wx, wy, 0.085, t);
      line(ctx, sx, sy, sx + (ex - sx) * 0.4, sy + (ey - sy) * 0.4, 0.13, dim ? shade(skin.shirt, -0.25) : skin.shirt);
      ctx.fillStyle = t; ctx.beginPath(); ctx.arc(wx, wy, 0.055, 0, TAU); ctx.fill();
    };
    const leg = (i, dim) => {
      const [tx, ty] = pose.feet[i];
      const [kx, ky, fx, fy] = ik(hx, hy, tx, ty, B.thigh, B.shin, -1);
      const t = dim ? shade(tone, -0.25) : tone;
      line(ctx, hx, hy, kx, ky, 0.15, t);
      line(ctx, kx, ky, fx, fy, 0.115, t);
      line(ctx, hx, hy, hx + (kx - hx) * 0.5, hy + (ky - hy) * 0.5, 0.18, dim ? shade(skin.shorts, -0.25) : skin.shorts);
      // shoe, tilted a little with the shin
      const a = (Math.atan2(fy - ky, fx - kx) - Math.PI / 2) * 0.6;
      ctx.save(); ctx.translate(fx, fy); ctx.rotate(a);
      line(ctx, -0.04, 0, 0.11, 0.005, 0.085, dim ? shade(skin.shoes, -0.25) : skin.shoes);
      ctx.restore();
    };

    arm(1, true);
    leg(1, true);
    // torso and hips
    line(ctx, hx, hy, sx, sy, 0.3, skin.shirt);
    if (skin.stripe) line(ctx, hx + dirX * 0.08, hy + dirY * 0.08, sx - dirX * 0.02, sy - dirY * 0.02, 0.07, skin.stripe);
    line(ctx, hx, hy, hx + dirX * 0.1, hy + dirY * 0.1, 0.31, skin.shorts);
    // head
    ctx.fillStyle = tone;
    ctx.beginPath(); ctx.arc(headX, headY, B.head, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#2b1d14';
    ctx.beginPath(); ctx.arc(headX - 0.015, headY - 0.02, B.head * 1.02, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(headX + 0.07, headY + 0.005, 0.017, 0, TAU); ctx.fill();
    if (skin.band) line(ctx, headX - B.head * 0.95, headY - 0.045, headX + B.head * 0.95, headY - 0.045, 0.045, skin.band);
    if (skin.horns) {
      ctx.fillStyle = '#ff1744';
      for (const o of [-0.06, 0.05]) {
        ctx.beginPath();
        ctx.moveTo(headX + o - 0.03, headY - 0.09);
        ctx.lineTo(headX + o + 0.035, headY - 0.24);
        ctx.lineTo(headX + o + 0.04, headY - 0.08);
        ctx.fill();
      }
    }
    if (skin.glow) ctx.shadowBlur = Math.max(4, s * 0.18);
    leg(0, false);
    arm(0, false);
    ctx.restore();
  }

  // Trail particles for skins that have one.
  // x in metres along the track, h metres above the ground.
  function emitTrail(list, skin, x, lane, speed) {
    if (!skin.trail || speed < 2 || Math.random() > speed / 10) return;
    list.push({ x, lane, h: 0.3 + Math.random() * 1.1, vx: -0.5 - Math.random(), vh: Math.random() * 0.6, life: 1, kind: skin.trail });
  }
  const TRAIL_COLORS = { flame: ['#ffeb3b', '#ff9800', '#ff3d00'], ice: ['#ffffff', '#b3e5fc', '#4fc3f7'], gold: ['#fff8e1', '#ffd54f', '#ffb300'] };
  function trailColor(p) {
    const c = TRAIL_COLORS[p.kind];
    return c[Math.min(2, Math.floor((1 - p.life) * 3))];
  }

  // ------------------------------------------------------------ minimap
  // A standard 400m track: two 84.39m straights and two bends. s = metres along lane 1 from the finish line,
  // running anticlockwise with the home straight along the bottom.
  const STRAIGHT = 84.39, R = (400 - 2 * STRAIGHT) / (2 * Math.PI), HALF = STRAIGHT / 2, LANE_W = 1.22;
  function trackPoint(s, lane) {
    s = ((s % 400) + 400) % 400;
    const off = (lane - 1) * LANE_W, b = Math.PI * R;
    if (s < b) { const t = Math.PI / 2 - s / R; return [HALF + (R + off) * Math.cos(t), (R + off) * Math.sin(t)]; }
    s -= b;
    if (s < STRAIGHT) return [HALF - s, -(R + off)];
    s -= STRAIGHT;
    if (s < b) { const t = -Math.PI / 2 - s / R; return [-HALF + (R + off) * Math.cos(t), (R + off) * Math.sin(t)]; }
    s -= b;
    return [-HALF + s, R + off];
  }
  // Where a runner is on the map. The 100m runs on the home straight's extension, as on a real track.
  function racePoint(d, L, lane) {
    if (L === 100) return [HALF - (L - d), R + (lane - 1) * LANE_W];
    return trackPoint(d - L, lane);
  }

  // runners: [{ d, lane, color, you }]
  function minimap(ctx, w, h, L, runners) {
    ctx.clearRect(0, 0, w, h);
    const span = HALF + R + 8 + (L === 100 ? 16 : 0);
    const k = Math.min((w - 16) / (2 * span), (h - 16) / (2 * (R + 8)));
    ctx.save();
    ctx.translate(w / 2 - (L === 100 ? 8 * k : 0), h / 2);
    ctx.scale(k, k);
    // infield and track
    ctx.lineJoin = 'round';
    const loop = (lane, close = true) => {
      ctx.beginPath();
      for (let s = 0; s <= 400; s += 4) { const [x, y] = trackPoint(s, lane); s ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      if (close) ctx.closePath();
    };
    ctx.fillStyle = '#c1502e'; loop(7.2); ctx.fill();
    ctx.fillStyle = '#2f8f3a'; loop(0.8); ctx.fill();
    if (L === 100) {
      ctx.fillStyle = '#c1502e';
      ctx.fillRect(-HALF - 16, R - 1, 16, 6 * LANE_W + 1.5);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 0.5;
    loop(1); ctx.stroke(); loop(7); ctx.stroke();
    // finish line and start line
    const mark = (d, color) => {
      const a = racePoint(d, L, 0.6), b = racePoint(d, L, 7.4);
      ctx.strokeStyle = color; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    };
    mark(L, '#ffffff');
    if (L < 400) mark(0, '#ffd54f');
    // runners: you on top
    const sorted = [...runners].sort((a, b) => (a.you ? 1 : 0) - (b.you ? 1 : 0));
    for (const r of sorted) {
      const [x, y] = racePoint(Math.min(r.d, L + 30), L, r.lane + 0.5);
      ctx.fillStyle = r.color;
      ctx.strokeStyle = r.you ? '#fff' : 'rgba(0,0,0,0.6)';
      ctx.lineWidth = r.you ? 1.4 : 0.6;
      ctx.beginPath(); ctx.arc(x, y, r.you ? 3.6 : 2.6, 0, TAU); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  return { B, ik, shade, line, runPose, setPose, athlete, emitTrail, trailColor, minimap, shoulderOf, trackPoint, racePoint, TRACK: { STRAIGHT, R, HALF, LANE_W } };
})();
