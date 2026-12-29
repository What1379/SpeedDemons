// App flow: the world is home; places in it open panels (race, gym station, shop). Also sound and the main loop.
const $ = id => document.getElementById(id);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------ sound
const Sfx = {
  ctx: null,
  muted: false,
  unlock() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.linearRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf; g.gain.value = vol; s.connect(g).connect(c.destination); s.start();
  },
  play(name) {
    switch (name) {
      case 'step': return this.tone(150 + Math.random() * 30, 0.05, 'triangle', 0.05);
      case 'stumble': return this.tone(160, 0.2, 'sawtooth', 0.08, -90);
      case 'set': return this.tone(660, 0.12, 'square', 0.06);
      case 'gun': return this.noise(0.4, 0.5);
      case 'rep': return this.tone(520, 0.1, 'triangle', 0.1);
      case 'perfect': this.tone(660, 0.08, 'triangle', 0.1); return this.tone(990, 0.12, 'triangle', 0.1, 0, 0.07);
      case 'coin': this.tone(990, 0.06, 'square', 0.05); return this.tone(1320, 0.12, 'square', 0.05, 0, 0.06);
      case 'finish': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.09, 0, i * 0.09)); return;
      case 'click': return this.tone(440, 0.04, 'triangle', 0.04);
    }
  },
};

const STATION_ICONS = { treadmill: '🏃', bike: '🚴', squat: '🏋️', pullup: '🤸', deadlift: '💪', sled: '🛷' };

// ------------------------------------------------------------ app
const App = {
  screen: null,         // 'create' | 'world' | a panel id | 'race' | 'train'
  distance: 100,
  tone: 0,
  shopTab: 'skins',
  lobby: null,
  station: null,

  init() {
    Input.init();
    World.init();
    Race.init();
    Training.init();
    addEventListener('pointerdown', () => Sfx.unlock(), { capture: true });
    addEventListener('keydown', () => Sfx.unlock(), { capture: true });
    addEventListener('resize', () => { World.resize(); Race.resize(); if (this.screen === 'train') Training.resize(); });
    document.addEventListener('click', e => { if (e.target.closest('button')) Sfx.play('click'); });

    // create
    $('toneRow').innerHTML = SKIN_TONES.map((c, i) => `<button class="swatch" data-tone="${i}" style="background:${c}"></button>`).join('');
    $('toneRow').onclick = e => { const b = e.target.closest('[data-tone]'); if (b) { this.tone = +b.dataset.tone; this.markTone(); } };
    $('createBtn').onclick = () => this.createAthlete();
    $('nameInput').onkeydown = e => { if (e.key === 'Enter') this.createAthlete(); };

    // world HUD
    $('muteBtn').onclick = () => { Sfx.muted = !Sfx.muted; $('muteBtn').textContent = Sfx.muted ? '🔇' : '🔊'; };
    $('profileBtn').onclick = () => this.openProfile();
    $('actBtn').onclick = () => World.interact();
    const sprint = $('sprintBtn');
    sprint.addEventListener('pointerdown', e => { e.preventDefault(); Input.sprintHeld = true; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) sprint.addEventListener(ev, () => { Input.sprintHeld = false; });
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => this.closePanels());

    // profile
    $('renameBtn').onclick = () => {
      const n = prompt('New athlete name', Profile.data.name);
      if (n && n.trim()) { Profile.data.name = n.trim().slice(0, 16); Profile.save(); this.sayHello(); this.openProfile(); }
    };

    // race select
    $('distRow').onclick = e => { const b = e.target.closest('[data-dist]'); if (b) { this.distance = +b.dataset.dist; this.markDistance(); } };
    $('soloBtn').onclick = () => this.startSolo();
    $('quickBtn').onclick = () => this.goOnline('quick');
    $('createRoomBtn').onclick = () => this.goOnline('create');
    $('joinBtn').onclick = () => this.goOnline('join');
    $('codeInput').oninput = e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    $('serverRow').hidden = /^https?:$/.test(location.protocol);
    try { $('serverInput').value = localStorage.getItem('sd_server') || ''; } catch (e) { /* none saved */ }

    // lobby
    $('lobbyStart').onclick = () => Net.send('startRoom');
    $('lobbyLeave').onclick = () => { Net.send('leave'); this.lobby = null; this.openRaceSelect(); };

    // race
    $('quitRace').onclick = () => this.confirmQuitRace();
    $('againBtn').onclick = () => this.openRaceSelect();

    // gym station
    $('stTrain').onclick = () => this.train(this.station);
    $('stUpgrade').onclick = () => this.upgrade(this.station.id, () => this.openStation(this.station));
    $('stAfk').onclick = () => this.startAfk();
    $('afkStop').onclick = () => this.stopAfk();
    $('quitTrain').onclick = () => this.quitTraining();
    $('trainAgain').onclick = () => this.train(this.station);

    // shop tabs
    $('shopTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { this.shopTab = b.dataset.tab; this.renderShop(); } };

    setInterval(() => { this.refreshBar(); this.afkTick(); }, 1000);
    this.markTone();
    if (Profile.load()) { this.enterWorld(); this.connectWorld(); this.resumeAfk(); }
    else this.show('create');
    requestAnimationFrame(t => this.loop(t));
  },

  show(id) {
    document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
    const prev = this.screen;
    this.screen = id;
    const inWorld = !['create', 'race', 'train'].includes(id);
    $('worldHud').hidden = !inWorld;
    $('worldHud').classList.toggle('dim', id !== 'world');
    $('worldCanvas').style.visibility = id === 'train' ? 'hidden' : 'visible';
    if (id !== 'race' && prev === 'race') Race.stop();
    if (id !== 'train') Training.stop();
    if (id === 'world') {
      Input.handler = {
        interact: () => World.interact(),
        profile: () => this.openProfile(),
        back: () => {
          if (World.inTrial) { if (confirm('Abandon this time trial?')) World.cancelTrial(); }
          else this.openProfile();
        },
      };
    } else if (inWorld) Input.handler = { back: () => this.closePanels() };
    this.refreshBar();
  },

  enterWorld() { this.show('world'); },
  closePanels() {
    if (this.lobby) { Net.send('leave'); this.lobby = null; }
    this.show('world');
  },

  toast(msg, bad) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    t.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  },

  floatText(text) {
    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  },

  refreshBar() {
    if (!Profile.data) return;
    $('barCoins').textContent = Profile.data.coins;
    const e = Profile.energy(), next = Profile.secondsToNextEnergy();
    $('barEnergy').textContent = `${e}/${ECON.energyMax}`;
    $('barEnergyNext').textContent = next ? `+1 in ${next}s` : 'full';
    $('barName').textContent = `${Profile.data.name} · Lv ${Profile.level()}`;
  },

  // ---------------------------------------------------------- online presence
  async connectWorld() {
    if (!/^https?:$/.test(location.protocol)) return;   // opened from a file: online starts from the race panel
    try { await Net.connect(); } catch (e) { return; }
  },
  sayHello() { if (Profile.data) Net.send('hello', Profile.public()); },
  onRoster(list) {
    World.setRoster(list, Net.sock && Net.sock.id);
    const others = list.length - 1;
    $('onlineCount').hidden = others < 1;
    $('onlineCount').textContent = `🌍 ${others} other${others === 1 ? '' : 's'} in town`;
  },

  // ---------------------------------------------------------- create
  markTone() {
    document.querySelectorAll('#toneRow .swatch').forEach(b => b.classList.toggle('on', +b.dataset.tone === this.tone));
  },
  createAthlete() {
    const name = $('nameInput').value.trim().slice(0, 16);
    if (!name) { this.toast('Give your athlete a name', true); $('nameInput').focus(); return; }
    Profile.create(name, this.tone);
    this.toast(`Welcome to town, ${name}! Head north to the stadium, or train at the gym.`);
    World.camPreset(Math.PI, 0.32, 6.5);
    this.enterWorld();
    this.connectWorld();
  },

  // ---------------------------------------------------------- profile
  attrRows(only) {
    const d = Profile.data;
    return Object.entries(ATTRS).filter(([k]) => !only || k === only).map(([k, a]) => {
      const lvl = d.attrs[k], need = xpNeed(lvl), pct = lvl >= Sim.MAX_LEVEL ? 100 : d.xp[k] / need * 100;
      return `<div class="attr">
        <div class="attr-head"><span style="color:${a.color}">${a.name}</span><b>Lv ${lvl}</b></div>
        <div class="bar"><i style="width:${lvl}%;background:${a.color}"></i></div>
        <div class="xp"><i style="width:${pct}%"></i></div>
        <small>${lvl >= Sim.MAX_LEVEL ? 'MAX' : `${d.xp[k]}/${need} XP to next level`}</small>
      </div>`;
    }).join('');
  },

  openProfile() {
    const d = Profile.data;
    this.show('profile');
    $('pfName').textContent = d.name;
    $('pfLevel').textContent = `Level ${Profile.level()} · ${d.races} races · ${d.wins} wins`;
    $('pfAttrs').innerHTML = this.attrRows();
    $('pfPBs').innerHTML = Sim.DISTANCES.map(L =>
      `<div class="pb"><span>${L}m</span><b>${d.pbs[L] ? d.pbs[L].toFixed(2) + 's' : '—'}</b></div>`).join('') +
      World.TRIALS.map(t => `<div class="pb"><span>${t.name}</span><b>${d.trials && d.trials[t.id] ? d.trials[t.id].toFixed(1) + 's' : '—'}</b></div>`).join('');
  },

  // ---------------------------------------------------------- racing
  openRaceSelect() {
    this.show('raceSelect');
    this.markDistance();
    $('onlineStatus').textContent = '';
  },
  markDistance() {
    document.querySelectorAll('#distRow [data-dist]').forEach(b => b.classList.toggle('on', +b.dataset.dist === this.distance));
    const tips = {
      100: 'Pure sprint. Tap as fast and evenly as you can from the gun.',
      200: 'Sprint hard but watch the stamina bar in the final 50m.',
      400: 'The killer lap. Settle into a strong rhythm, kick at 300m.',
      800: 'Two laps. Pace it! Keep stamina for the last 150m.',
    };
    $('distTip').textContent = tips[this.distance];
  },

  startSolo() {
    const lvl = Profile.level();
    const names = shuffle(Sim.BOT_NAMES).slice(0, Sim.LANES - 1);
    const myLane = Math.random() < 0.5 ? 3 : 4;
    const others = shuffle([1, 2, 3, 4, 5, 6].filter(l => l !== myLane));
    const runners = [{ id: 'you', ...Profile.public(), lane: myLane, you: true }];
    names.forEach((name, i) => runners.push({
      id: 'bot' + i, name, bot: true, lane: others[i],
      skin: SKINS[Math.floor(Math.random() * 6)].id, tone: Math.floor(Math.random() * SKIN_TONES.length),
      attrs: Sim.botAttrs(lvl, Math.random),
    }));
    this.show('race');
    Race.start({ L: this.distance, mode: 'solo', runners });
  },

  async goOnline(kind) {
    const code = $('codeInput').value.trim();
    if (kind === 'join' && code.length < 4) { this.toast('Enter the room code first', true); return; }
    $('onlineStatus').textContent = 'Connecting…';
    try {
      await Net.connect();
    } catch (e) {
      $('onlineStatus').textContent = e.message;
      return;
    }
    $('onlineStatus').textContent = '';
    Net.send(kind, { distance: this.distance, code, profile: Profile.public() });
  },

  onLobby(d) {
    if (this.screen === 'race') return;
    this.lobby = d;
    if (this.screen !== 'lobby') this.show('lobby');
    $('lobbyTitle').textContent = d.quick ? `Quick match · ${d.distance}m` : `Private room · ${d.distance}m`;
    $('lobbyCode').hidden = d.quick;
    $('lobbyCode').innerHTML = `Room code <b>${esc(d.code)}</b> · share it with friends`;
    $('lobbyPlayers').innerHTML = d.players.map(p => {
      const s = skinById(p.skin);
      return `<li><span class="dot" style="background:${s.shirt}"></span>${esc(p.name)}${p.id === d.host && !d.quick ? ' 👑' : ''}${p.id === d.you ? ' <em>(you)</em>' : ''}<small>Lv ${p.level}</small></li>`;
    }).join('');
    const isHost = !d.quick && d.host === d.you;
    $('lobbyStart').hidden = !isHost;
    clearInterval(this.lobbyTimer);
    const until = Date.now() + (d.startsIn || 0);
    const status = () => {
      if (d.quick) {
        const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        $('lobbyStatus').textContent = `Waiting for runners… starting in ${s}s (empty lanes get bots)`;
      } else {
        $('lobbyStatus').textContent = isHost ? 'Press START when everyone is in. Empty lanes get bots.' : 'Waiting for the host to start…';
      }
    };
    status();
    if (d.quick) this.lobbyTimer = setInterval(status, 250);
  },

  onOnlineStart(d) {
    clearInterval(this.lobbyTimer);
    this.lobby = null;
    this.show('race');
    Race.start({ L: d.distance, mode: 'online', runners: d.runners.map(r => ({ ...r, you: r.id === d.you })) });
  },

  onDisconnect() {
    World.setRoster([], null);
    $('onlineCount').hidden = true;
    if (this.screen === 'lobby' || (this.screen === 'race' && Race.mode === 'online')) {
      this.lobby = null;
      this.closePanels();
      this.toast('Lost connection to the server', true);
    }
  },

  confirmQuitRace() {
    if (!confirm('Leave the race? You will not earn anything for it.')) return;
    if (Race.mode === 'online') Net.send('leave');
    this.closePanels();
  },

  raceResults({ L, mode, list }) {
    const d = Profile.data;
    const place = list.findIndex(x => x.you) + 1;
    const mine = list[place - 1];
    let coins = 0, pb = false;
    if (mine && mine.time) {
      coins = Math.round(ECON.raceBase[L] * (ECON.placeMult[place - 1] || 1) * (mode === 'online' ? ECON.onlineMult : 1));
      if (!d.pbs[L] || mine.time < d.pbs[L]) { pb = true; d.pbs[L] = mine.time; coins += ECON.pbBonus; }
    }
    d.coins += coins;
    d.races++;
    if (place === 1) d.wins++;
    Profile.save();
    Profile.addEnergy(ECON.raceEnergy);

    this.show('results');
    const medal = ['🥇', '🥈', '🥉'];
    $('resTitle').textContent = place === 1 ? 'VICTORY!' : place <= 3 ? `${medal[place - 1]} Podium finish!` : `${place}th place`;
    $('resSub').textContent = `${L}m · ${mode === 'online' ? 'Online race' : 'Solo vs bots'}`;
    $('resTable').innerHTML = list.map((x, i) => `<tr class="${x.you ? 'you' : ''}">
      <td>${medal[i] || i + 1}</td><td>${esc(x.name)}${x.bot && mode === 'online' ? ' <small>bot</small>' : ''}</td>
      <td>${x.time ? x.time.toFixed(2) + 's' : 'DNF'}</td></tr>`).join('');
    $('resRewards').innerHTML = `
      <div class="reward"><span>🪙 Coins</span><b>+${coins}</b></div>
      <div class="reward"><span>⚡ Energy</span><b>+${ECON.raceEnergy}</b></div>
      ${pb ? `<div class="reward pb-flash"><span>⭐ Personal best</span><b>${mine.time.toFixed(2)}s</b></div>` : ''}`;
    if (coins) setTimeout(() => Sfx.play('coin'), 300);
  },

  trialResults(r) {
    this.show('trialResults');
    const names = { gold: '🥇 Gold', silver: '🥈 Silver', bronze: '🥉 Bronze', none: 'Finished' };
    $('tqTitle').textContent = `${r.trial.name}: ${names[r.medal]}`;
    $('tqTime').textContent = r.time.toFixed(1) + 's';
    $('tqInfo').innerHTML = `${r.pb ? '⭐ New best time! ' : `Best ${r.best.toFixed(1)}s · `}🥇 ${r.trial.gold.toFixed(0)}s · 🥈 ${r.trial.silver.toFixed(0)}s · 🥉 ${r.trial.bronze.toFixed(0)}s`;
    $('tqCoins').textContent = `+${r.coins} 🪙`;
    setTimeout(() => Sfx.play('coin'), 300);
  },

  // ---------------------------------------------------------- gym
  openStation(s) {
    this.station = s;
    this.show('station');
    const a = ATTRS[s.attr], lvl = Profile.data.equip[s.id], tier = TIERS[lvl], next = TIERS[lvl + 1];
    $('stTitle').textContent = `${STATION_ICONS[s.id]} ${s.name}`;
    $('stChip').textContent = a.name;
    $('stChip').style.background = a.color;
    $('stDesc').textContent = s.desc;
    $('stTier').innerHTML = `<span style="color:${tier.color}">● ${tier.name} equipment</span> <small>×${tier.mult} XP</small>`;
    $('stAttr').innerHTML = this.attrRows(s.attr);
    $('stTrain').textContent = `Train · ${ECON.trainCost}⚡`;
    $('stUpgrade').hidden = !next;
    $('stAfk').hidden = s.id !== 'treadmill';
    if (s.id === 'treadmill') $('stAfk').textContent = `😴 AFK run · no energy · +${Math.round(60 / ECON.afkSecPerXP * tier.mult)} XP/min`;
    if (next) $('stUpgrade').textContent = `Upgrade to ${next.name} (×${next.mult} XP) · ${next.cost}🪙`;
  },

  // ---------------------------------------------------------- AFK treadmill
  startAfk() {
    Profile.data.afk = { since: Date.now(), units: 0, xp: 0 };
    Profile.save();
    World.setAfk('treadmill');
    this.closePanels();
    $('afkBox').hidden = false;
    this.afkTick();
    this.toast('Your athlete is running on the treadmill. Leave them to it, or move to stop.');
  },
  // Picks up a session left running last time, crediting the time the game was closed.
  resumeAfk() {
    if (!Profile.data.afk) return;
    World.setAfk('treadmill');
    $('afkBox').hidden = false;
    const before = Profile.data.afk.xp;
    this.afkTick();
    const gained = Profile.data.afk.xp - before;
    if (gained > 0) this.toast(`While you were away your athlete earned +${gained} Stamina XP on the treadmill.`);
  },
  afkTick() {
    const a = Profile.data && Profile.data.afk;
    if (!a) return;
    const { ups } = Profile.afkCredit();
    if (ups) { Sfx.play('perfect'); this.floatText(`Stamina Lv ${Profile.data.attrs.stamina}!`); }
    const lvl = Profile.data.attrs.stamina, need = xpNeed(lvl);
    const mins = Math.floor((Date.now() - a.since) / 60000);
    $('afkXP').textContent = `+${a.xp} XP`;
    $('afkInfo').textContent = Profile.afkCapped()
      ? `Worn out after ${ECON.afkMaxHours}h. Stop and start again to keep earning`
      : `${mins} min · Stamina Lv ${lvl} (${Profile.data.xp.stamina}/${need})`;
    $('afkBar').style.width = (lvl >= Sim.MAX_LEVEL ? 100 : Profile.data.xp.stamina / need * 100) + '%';
  },
  stopAfk() {
    const a = Profile.data.afk;
    if (!a) return;
    this.afkTick();
    Profile.data.afk = null;
    Profile.save();
    World.setAfk(null);
    $('afkBox').hidden = true;
    this.toast(`Treadmill session over: +${a.xp} Stamina XP`);
  },

  upgrade(id, after) {
    const lvl = Profile.data.equip[id], next = TIERS[lvl + 1];
    if (!next) return;
    if (!Profile.spend(next.cost)) { this.toast(`You need ${next.cost - Profile.data.coins} more coins. Win some races!`, true); return; }
    Profile.data.equip[id]++;
    Profile.save();
    World.refreshEquipment();
    Sfx.play('coin');
    this.toast(`${STATIONS.find(s => s.id === id).name} upgraded to ${next.name}!`);
    after();
  },

  train(station) {
    if (!station) return;
    if (Profile.energy() < ECON.trainCost) {
      const wait = Profile.secondsToNextEnergy() + (ECON.trainCost - Profile.energy() - 1) * ECON.energyRegenSec;
      this.toast(`Too tired! Race to recover energy, or rest ${Math.ceil(wait / 60)} min.`, true);
      return;
    }
    Profile.addEnergy(-ECON.trainCost);
    this.station = station;
    this.show('train');
    const hints = {
      rhythm: Input.isTouch ? 'Tap in a steady rhythm to keep the needle in the green' : 'Alternate A and D to keep the needle in the green',
      timing: Input.isTouch ? 'Tap when the marker is in the green' : 'Press SPACE (or A/D, or click) when the marker is in the green',
      mash: Input.isTouch ? 'Tap as fast as you can!' : 'Hammer A / D (or SPACE, or click) as fast as you can!',
    };
    $('trainHint').textContent = hints[station.game];
    Training.start(station);
  },

  quitTraining() {
    if (!confirm('Stop this session? The energy is already spent.')) return;
    this.openStation(this.station);
  },

  trainResults(r) {
    this.show('trainResults');
    const a = ATTRS[r.station.attr];
    $('trTitle').textContent = r.score > 0.85 ? 'Outstanding session!' : r.score > 0.6 ? 'Great work!' : r.score > 0.3 ? 'Solid effort' : 'Tough day at the gym';
    $('trScore').textContent = Math.round(r.score * 100) + '%';
    $('trXP').innerHTML = `+${r.xp} <span style="color:${a.color}">${a.name}</span> XP`;
    $('trLevel').innerHTML = r.ups ? `<b class="levelup">LEVEL UP! ${a.name} ${r.before} → ${r.after}</b>` : '';
    $('trAttrs').innerHTML = this.attrRows();
    $('trainAgain').textContent = `Train again · ${ECON.trainCost}⚡`;
    if (r.ups) Sfx.play('perfect');
  },

  // ---------------------------------------------------------- shop
  openShop() { this.show('shop'); this.renderShop(); },

  renderShop() {
    document.querySelectorAll('#shopTabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === this.shopTab));
    const d = Profile.data, grid = $('shopGrid');
    if (this.shopTab === 'skins') {
      grid.className = 'shop-grid';
      grid.innerHTML = SKINS.map(s => {
        const owned = d.owned.includes(s.id), on = d.skin === s.id;
        const extras = [s.glow && 'glow', s.trail && `${s.trail} trail`, s.horns && 'horns'].filter(Boolean).join(' · ');
        return `<div class="skin ${on ? 'equipped' : ''}">
          <canvas data-skin="${s.id}" width="140" height="150"></canvas>
          <h4>${s.name}</h4><small>${extras || '&nbsp;'}</small>
          ${on ? '<button class="btn" disabled>Equipped</button>'
            : owned ? `<button class="btn" data-equip="${s.id}">Equip</button>`
            : `<button class="btn primary" data-buy="${s.id}">${s.price} 🪙</button>`}
        </div>`;
      }).join('');
      grid.querySelectorAll('canvas[data-skin]').forEach(c => {
        const g = c.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1);
        c.width = 140 * dpr; c.height = 150 * dpr; c.style.width = '140px'; c.style.height = '150px';
        g.scale(dpr, dpr);
        Draw.athlete(g, 66, 140, 62, Draw.runPose(0.15, 0.9), { skin: skinById(c.dataset.skin), tone: d.tone });
      });
    } else {
      grid.className = 'equip-list';
      grid.innerHTML = STATIONS.map(s => {
        const lvl = d.equip[s.id], next = TIERS[lvl + 1];
        return `<div class="equip-row">
          <div><b>${STATION_ICONS[s.id]} ${s.name}</b> <small>${ATTRS[s.attr].name}</small><br>
          <span style="color:${TIERS[lvl].color}">${TIERS[lvl].name}</span> <small>×${TIERS[lvl].mult} XP</small>
          ${next ? ` → <span style="color:${next.color}">${next.name}</span> <small>×${next.mult} XP</small>` : ''}</div>
          ${next ? `<button class="btn primary" data-upgrade="${s.id}">${next.cost} 🪙</button>` : '<span class="maxed">Top tier</span>'}
        </div>`;
      }).join('');
    }
    grid.onclick = e => {
      const buy = e.target.closest('[data-buy]'), eq = e.target.closest('[data-equip]'), up = e.target.closest('[data-upgrade]');
      if (buy) {
        const s = skinById(buy.dataset.buy);
        if (!Profile.spend(s.price)) { this.toast(`You need ${s.price - d.coins} more coins`, true); return; }
        d.owned.push(s.id); d.skin = s.id; Profile.save(); this.sayHello();
        Sfx.play('coin'); this.toast(`${s.name} unlocked and equipped!`);
        this.renderShop();
      }
      if (eq) { d.skin = eq.dataset.equip; Profile.save(); this.sayHello(); this.renderShop(); }
      if (up) this.upgrade(up.dataset.upgrade, () => this.renderShop());
    };
    this.refreshBar();
  },

  // ---------------------------------------------------------- loop
  loop(now) {
    const dt = Math.min(0.05, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    if (this.screen === 'race') {
      // small fixed steps keep the physics identical at any frame rate
      let left = dt;
      while (left > 1e-6) { const h = Math.min(1 / 120, left); Race.update(h); left -= h; }
      Race.render(dt);
      World.render();
    } else if (this.screen === 'train') {
      Training.update(dt);
      Training.render();
    } else if (this.screen === 'create') {
      World.preview(dt, { skin: skinById('rookie'), tone: this.tone });
      World.render();
    } else {
      World.update(dt, this.screen === 'world');
      World.render();
    }
    requestAnimationFrame(t => this.loop(t));
  },
};

addEventListener('DOMContentLoaded', () => App.init());
