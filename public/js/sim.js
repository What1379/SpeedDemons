// Shared running physics and bot AI. The browser uses it as window.Sim, server.js through require().
(function (root) {
  const CAD_MAX = 7;          // steps per second that unlock full top speed
  const LANES = 6;
  const DISTANCES = [100, 200, 400, 800];
  const MAX_LEVEL = 100;

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  // Attribute levels (1..100) to physical values.
  const topSpeed = lvl => 7.4 + (lvl - 1) * 0.042;   // m/s, 7.4 → 11.6
  const accel = lvl => 2.4 + (lvl - 1) * 0.05;       // m/s², 2.4 → 7.35
  const endurance = lvl => 1 + (lvl - 1) * 0.02;     // stamina drain divisor, 1 → 2.98

  function newRunner() {
    return { d: 0, v: 0, stamina: 100, phase: 0, finished: false, time: 0 };
  }

  // Stamina used per second (negative while recovering). c is cadence as a fraction of CAD_MAX.
  // Uneven steps waste energy; stepping faster than CAD_MAX burns stamina without adding speed.
  function staminaRate(attrs, c, rhythm) {
    const drain = 5 * Math.pow(c, 2.4) * (1.25 - 0.35 * rhythm) / endurance(attrs.stamina);
    const recover = (0.8 + attrs.stamina * 0.015) * clamp(1 - c / 0.5, 0, 1);
    return drain - recover;
  }

  function targetSpeed(attrs, c, rhythm, stamina) {
    const fatigue = stamina >= 25 ? 1 : 0.5 + 0.5 * (stamina / 25);
    return topSpeed(attrs.speed) * Math.pow(Math.min(c, 1), 0.6) * (0.8 + 0.2 * rhythm) * fatigue;
  }

  // Advance one runner. cadence in steps/s, rhythm 0..1 (1 = perfectly even steps).
  // t is the race clock after this step; L the race length, used to time the finish exactly.
  function step(r, attrs, cadence, rhythm, dt, t, L) {
    const top = topSpeed(attrs.speed);
    const c = clamp(cadence / CAD_MAX, 0, 1.4);
    const target = targetSpeed(attrs, c, rhythm, r.stamina);
    if (r.v < target) r.v = Math.min(target, r.v + accel(attrs.accel) * dt * (1 - 0.55 * r.v / top));
    else r.v = Math.max(target, r.v - 3 * dt);
    r.stamina = clamp(r.stamina - staminaRate(attrs, c, rhythm) * dt, 0, 100);
    r.d += r.v * dt;
    if (!r.finished && r.d >= L) {
      r.finished = true;
      r.time = t - (r.v > 0 ? (r.d - L) / r.v : 0);
    }
  }

  // ------------------------------------------------------------ bots
  const BOT_NAMES = ['Bolt-ish', 'Flo Jo Jr', 'Turbo Tom', 'Quick Quinn', 'Dash Dani', 'Rapid Ravi', 'Zoom Zara',
    'Sprinty Sam', 'Lightning Liv', 'Jet Jonas', 'Hurricane Hana', 'Rocket Rio', 'Blaze Bea', 'Swift Sasha'];

  function botAttrs(level, rng) {
    const r = () => Math.round(clamp(level + (rng() * 10 - 6), 1, MAX_LEVEL));
    return { accel: r(), speed: r(), stamina: r() };
  }

  function makeBot(id, name, attrs, skin, L, rng) {
    const kickBase = { 100: 100, 200: 50, 400: 80, 800: 140 }[L] || L * 0.15;
    return {
      id, name, skin, attrs, bot: true,
      r: newRunner(),
      rhythm: 0.78 + rng() * 0.18,
      greed: 0.9 + rng() * 0.3,         // above 1 the bot spends stamina it doesn't have, then fades
      kick: kickBase * (0.8 + rng() * 0.4),
      effort: 1, think: 0, jitter: 0,
    };
  }

  // Pick the hardest effort whose projected stamina use fits what's left.
  function botEffort(b, L) {
    const r = b.r, a = b.attrs, R = L - r.d;
    if (R < b.kick && r.stamina > 8) return 1;
    const budget = r.stamina * b.greed - 8;
    let best = 0.3;
    for (let e = 0.3; e <= 1.0001; e += 0.025) {
      const v = Math.max(1, targetSpeed(a, e, b.rhythm, 100));
      if (staminaRate(a, e, b.rhythm) * (R / v) <= budget) best = e;
    }
    return best;
  }

  function botTick(b, L, dt, t, rng) {
    if (b.r.finished && b.r.d > L + 15) return;
    b.think -= dt;
    if (b.think <= 0) {
      b.think = 0.25;
      b.effort = b.r.finished ? 0.35 : botEffort(b, L);
      b.jitter = (rng() - 0.5) * 0.06;
    }
    const cadence = Math.max(0, b.effort + b.jitter) * CAD_MAX;
    step(b.r, b.attrs, cadence, b.rhythm, dt, t, L);
    b.r.phase += cadence * 0.5 * dt;
  }

  const Sim = {
    CAD_MAX, LANES, DISTANCES, MAX_LEVEL, BOT_NAMES,
    clamp, topSpeed, accel, endurance, staminaRate, targetSpeed,
    newRunner, step, botAttrs, makeBot, botTick,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
  else root.Sim = Sim;
})(typeof window !== 'undefined' ? window : this);
