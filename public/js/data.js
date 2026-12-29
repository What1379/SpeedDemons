// Game content (skins, gym stations, economy) and the saved player profile.

const SKIN_TONES = ['#f6d3b3', '#e8b48a', '#c68642', '#8d5524', '#5c3a1e'];

// shirt/shorts/shoes colours; optional stripe, headband, glow, trail ('flame' | 'ice' | 'gold') and horns.
const SKINS = [
  { id: 'rookie', name: 'Rookie', price: 0, shirt: '#e23b3b', shorts: '#1d2b53', shoes: '#ffffff' },
  { id: 'ocean', name: 'Ocean', price: 150, shirt: '#1e88e5', shorts: '#0d47a1', shoes: '#ffeb3b' },
  { id: 'forest', name: 'Forest', price: 150, shirt: '#2e7d32', shorts: '#1b3d1f', shoes: '#fafafa', band: '#a5d6a7' },
  { id: 'sunset', name: 'Sunset', price: 250, shirt: '#ff7043', shorts: '#6a1b9a', shoes: '#ffd54f', band: '#ffd54f' },
  { id: 'classic', name: 'Classic Stripe', price: 300, shirt: '#fafafa', shorts: '#111111', shoes: '#e53935', stripe: '#e53935' },
  { id: 'midnight', name: 'Midnight', price: 450, shirt: '#1c1c24', shorts: '#1c1c24', shoes: '#00e5ff', band: '#00e5ff', stripe: '#00e5ff' },
  { id: 'neon', name: 'Neon Rush', price: 650, shirt: '#76ff03', shorts: '#111111', shoes: '#ff4081', band: '#ff4081', glow: '#76ff03' },
  { id: 'ice', name: 'Ice Breaker', price: 900, shirt: '#b3e5fc', shorts: '#0277bd', shoes: '#ffffff', stripe: '#ffffff', trail: 'ice' },
  { id: 'flame', name: 'Afterburner', price: 1000, shirt: '#ff3d00', shorts: '#212121', shoes: '#ffab00', stripe: '#ffab00', trail: 'flame' },
  { id: 'gold', name: 'Golden Era', price: 1600, shirt: '#ffc107', shorts: '#ff8f00', shoes: '#fff8e1', band: '#fff8e1', glow: '#ffd54f', trail: 'gold' },
  { id: 'demon', name: 'Speed Demon', price: 2500, shirt: '#b71c1c', shorts: '#0a0a0a', shoes: '#ff1744', stripe: '#0a0a0a', glow: '#ff1744', trail: 'flame', horns: true },
];
const skinById = id => SKINS.find(s => s.id === id) || SKINS[0];

const ATTRS = {
  accel: { name: 'Acceleration', short: 'ACC', color: '#ffb300', hud: 'Acceleration' },
  speed: { name: 'Top Speed', short: 'SPD', color: '#ef5350', hud: 'Strength' },
  stamina: { name: 'Stamina', short: 'STA', color: '#42a5f5', hud: 'Endurance' },
};

// game: 'rhythm' (hold a cadence zone), 'timing' (hit the green zone), 'mash' (tap fast to finish reps)
const STATIONS = [
  { id: 'treadmill', name: 'Treadmill', attr: 'stamina', game: 'rhythm', desc: 'Keep your stride rate inside the green zone as the pace drifts.' },
  { id: 'bike', name: 'Exercise Bike', attr: 'stamina', game: 'rhythm', desc: 'Interval training: the target cadence jumps every few seconds.' },
  { id: 'squat', name: 'Squat Rack', attr: 'accel', game: 'timing', desc: 'Drive up when the marker is in the green. Explosive legs, faster starts.' },
  { id: 'pullup', name: 'Pull-up Bar', attr: 'accel', game: 'mash', desc: 'Tap fast to haul yourself over the bar before gravity wins.' },
  { id: 'deadlift', name: 'Weights', attr: 'speed', game: 'timing', desc: 'Lock out each lift on the green. Raw strength raises top speed.' },
  { id: 'sled', name: 'Sprint Sled', attr: 'speed', game: 'mash', desc: 'Tap fast to drive the loaded sled down the turf.' },
];

const TIERS = [
  { name: 'Basic', mult: 1.0, cost: 0, color: '#8a8f98' },
  { name: 'Club', mult: 1.35, cost: 150, color: '#c9ced6' },
  { name: 'Pro', mult: 1.75, cost: 400, color: '#4fc3f7' },
  { name: 'Elite', mult: 2.2, cost: 900, color: '#ab47bc' },
  { name: 'Olympic', mult: 3.0, cost: 1800, color: '#ffc107' },
];

const ECON = {
  startCoins: 100,
  energyMax: 100,
  energyRegenSec: 20,       // +1 energy every 20s, even while the game is closed
  trainCost: 15,
  raceEnergy: 25,
  raceBase: { 100: 20, 200: 30, 400: 45, 800: 60 },
  placeMult: [3, 2, 1.5, 1, 1, 1],
  onlineMult: 1.5,
  pbBonus: 20,
  trainSeconds: 20,
  afkSecPerXP: 5,           // AFK treadmill: 1 Stamina XP every 5s (times the treadmill tier), no energy cost
  afkMaxHours: 8,           // a session stops earning after this long
};

const xpNeed = level => 30 + level * 8;

// ------------------------------------------------------------ profile
const Profile = {
  KEY: 'sd_profile',
  data: null,

  load() {
    try { this.data = JSON.parse(localStorage.getItem(this.KEY)); } catch (e) { this.data = null; }
    if (this.data) this.fill();
    return this.data;
  },
  create(name, tone) {
    this.data = { name, tone };
    this.fill();
    this.save();
  },
  // Fill in defaults so older saves pick up new fields.
  fill() {
    const d = this.data;
    d.tone ??= 0;
    d.skin ??= 'rookie';
    d.owned ??= ['rookie'];
    d.coins ??= ECON.startCoins;
    d.energy ??= ECON.energyMax;
    d.energyAt ??= Date.now();
    d.attrs ??= { accel: 1, speed: 1, stamina: 1 };
    d.xp ??= { accel: 0, speed: 0, stamina: 0 };
    d.equip ??= {};
    for (const s of STATIONS) d.equip[s.id] ??= 0;
    d.pbs ??= {};
    d.races ??= 0;
    d.wins ??= 0;
    d.trials ??= {};
  },
  save() {
    try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) { /* private mode: progress lasts this session */ }
  },

  // Passive energy regen, worked out from timestamps so it also accrues while the game is closed.
  energy() {
    const d = this.data, step = ECON.energyRegenSec * 1000;
    if (d.energy >= ECON.energyMax) { d.energyAt = Date.now(); return d.energy; }
    const gained = Math.floor((Date.now() - d.energyAt) / step);
    if (gained > 0) {
      d.energy = Math.min(ECON.energyMax, d.energy + gained);
      d.energyAt += gained * step;
      this.save();
    }
    return d.energy;
  },
  secondsToNextEnergy() {
    if (this.energy() >= ECON.energyMax) return 0;
    return Math.ceil((ECON.energyRegenSec * 1000 - (Date.now() - this.data.energyAt)) / 1000);
  },
  addEnergy(n) {
    this.energy();
    const d = this.data;
    if (d.energy >= ECON.energyMax) d.energyAt = Date.now();
    d.energy = Math.max(0, Math.min(ECON.energyMax, d.energy + n));
    this.save();
  },

  // Returns the number of levels gained.
  addXP(attr, xp) {
    const d = this.data;
    let ups = 0;
    d.xp[attr] += xp;
    while (d.attrs[attr] < Sim.MAX_LEVEL && d.xp[attr] >= xpNeed(d.attrs[attr])) {
      d.xp[attr] -= xpNeed(d.attrs[attr]);
      d.attrs[attr]++;
      ups++;
    }
    if (d.attrs[attr] >= Sim.MAX_LEVEL) d.xp[attr] = 0;
    this.save();
    return ups;
  },

  // AFK treadmill: credit the XP earned since the session started, worked out from timestamps so it also
  // counts while the tab is in the background or the game is closed. Returns { xp, ups } for this call.
  afkCredit() {
    const a = this.data.afk;
    if (!a) return { xp: 0, ups: 0 };
    const elapsed = Math.min(Date.now() - a.since, ECON.afkMaxHours * 3600e3);
    const units = Math.floor(elapsed / (ECON.afkSecPerXP * 1000));
    if (units <= a.units) return { xp: 0, ups: 0 };
    const mult = TIERS[this.data.equip.treadmill].mult;
    const xp = Math.floor(units * mult) - Math.floor(a.units * mult);
    a.units = units;
    a.xp += xp;
    return { xp, ups: this.addXP('stamina', xp) };
  },
  afkCapped() { return !!this.data.afk && Date.now() - this.data.afk.since >= ECON.afkMaxHours * 3600e3; },

  spend(coins) {
    if (this.data.coins < coins) return false;
    this.data.coins -= coins;
    this.save();
    return true;
  },

  level() {
    const a = this.data.attrs;
    return Math.round((a.accel + a.speed + a.stamina) / 3);
  },

  // What other players and the server need to know about us.
  public() {
    const d = this.data;
    return { name: d.name, skin: d.skin, tone: d.tone, attrs: { ...d.attrs } };
  },
};
