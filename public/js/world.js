// The open world: terrain, stadium, gym, shop, park, coins, time trials, joggers, other players and the camera.
const World = (() => {
  const STAD = { x: 0, z: -150 };           // stadium centre; the track uses real 400m dimensions (1 unit = 1 m)
  const BOUND = 255;
  const SPAWN = { x: 0, z: 12, h: Math.PI };
  const GYM = { x0: -72, x1: -38, z0: -36, z1: -14 };
  const SHOP = { x0: 43, x1: 67, z0: -34, z1: -16 };
  const TRIALS = [
    { id: 'park', name: 'Park Loop', start: [0, 34], points: [[-40, 62], [-85, 105], [-35, 150], [40, 165], [95, 115], [60, 55], [0, 34]] },
    { id: 'city', name: 'City Dash', start: [22, 6], points: [[72, -4], [118, -90], [115, -200], [0, -232], [-115, -200], [-118, -90], [-72, -4], [-22, 6]] },
  ];
  const TRIAL_REWARD = { gold: 80, silver: 45, bronze: 25, none: 10 };
  const TAU = Math.PI * 2;

  let renderer, scene, camera, sun, canvas;
  const cam = { yaw: Math.PI, pitch: 0.32, dist: 6.5 };
  const player = { x: SPAWN.x, z: SPAWN.z, h: SPAWN.h, v: 0, stamina: 100, tired: false, phase: 0, athlete: null, restT: 0 };
  const boxes = [], circles = [];            // static colliders
  const zones = [];                          // interaction spots
  const coins = [], joggers = [], remotes = new Map();
  let stationMeshes = {}, trialObjs = {}, trial = null, racing = false, nearZone = null;
  let afk = null;                            // id of the machine the player is idling on
  let miniBg = null, lastPos = 0, particles = null;

  const hud = id => document.getElementById(id);

  // ------------------------------------------------------------ helpers
  function lambert(color, extra) { return new THREE.MeshLambertMaterial({ color, ...extra }); }
  function box(w, h, d, mat, x, y, z, parent = scene, shadow = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function textTexture(text, w, h, bg, fg, font) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = font || `900 ${Math.floor(h * 0.6)}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }
  function sign(text, w, h, bg, fg, x, y, z, ry = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: textTexture(text, 512, Math.round(512 * h / w), bg, fg), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.y = ry;
    scene.add(m);
    return m;
  }
  const trackToWorld = (px, py) => ({ x: STAD.x + px, z: STAD.z + py });

  // Is (x, z) open ground? Used to scatter trees and coins.
  function open(x, z, margin = 3) {
    if (Math.abs(x) > BOUND - 10 || Math.abs(z) > BOUND - 10) return false;
    if (Math.hypot(x, z) < 26) return false;
    if (x > -110 && x < 110 && z > -222 && z < -84) return false;                 // stadium
    if (x > GYM.x0 - 6 && x < GYM.x1 + 6 && z > GYM.z0 - 6 && z < GYM.z1 + 10) return false;
    if (x > SHOP.x0 - 6 && x < SHOP.x1 + 6 && z > SHOP.z0 - 6 && z < SHOP.z1 + 12) return false;
    if (Math.abs(x) < 6 + margin && z < 0 && z > -96) return false;              // road to the stadium
    if (Math.abs(z + 4) < 6 + margin && Math.abs(x) < 60) return false;          // road to gym and shop
    for (const b of boxes) if (x > b.x0 - margin && x < b.x1 + margin && z > b.z0 - margin && z < b.z1 + margin) return false;
    return true;
  }
  function randomOpen(margin) {
    for (let i = 0; i < 200; i++) {
      const x = (Math.random() * 2 - 1) * (BOUND - 15), z = (Math.random() * 2 - 1) * (BOUND - 15);
      if (open(x, z, margin)) return [x, z];
    }
    return [0, 40];
  }

  // ------------------------------------------------------------ building the world
  function init() {
    canvas = document.getElementById('worldCanvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fd0ff);
    scene.fog = new THREE.Fog(0x9fd0ff, 120, 420);
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);

    scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a6b3a, 0.75));
    sun = new THREE.DirectionalLight(0xfff3dd, 0.85);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 160 });
    scene.add(sun, sun.target);

    buildGround();
    buildStadium();
    buildGym();
    buildShop();
    buildTrees();
    buildTrials();
    buildCoins();
    buildJoggers();
    buildParticles();
    zones.push({ x: 0, z: -90, r: 5, label: 'Race at the stadium', act: () => App.openRaceSelect() });
    zones.push({ x: (SHOP.x0 + SHOP.x1) / 2, z: SHOP.z1 + 3, r: 4, label: 'Shop', act: () => App.openShop() });

    player.athlete = new Athlete3D.Athlete({ skin: skinById('rookie'), tone: 0 });
    scene.add(player.athlete.root);

    Input.bindWorld(canvas, hud('joyBase'), hud('joyKnob'));
    resize();
  }

  function buildGround() {
    // grass texture
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#4c9a3f'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(30,90,30,0.35)' : 'rgba(140,200,90,0.25)';
      g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2 + Math.random() * 3);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(90, 90);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(BOUND * 2 + 200, BOUND * 2 + 200), lambert(0xffffff, { map: tex }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const road = lambert(0x6b6f78), flat = (w, d, x, z, mat = road) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z); m.receiveShadow = true; scene.add(m);
      return m;
    };
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(22, 48), lambert(0xb9b2a4));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.03; plaza.receiveShadow = true; scene.add(plaza);
    flat(10, 80, 0, -56);                  // north to the stadium
    flat(120, 10, 0, -4);                  // west to the gym, east to the shop
    // fountain in the plaza
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.3, 0.7, 32), lambert(0xd8d2c4));
    basin.position.set(0, 0.35, 0); basin.castShadow = basin.receiveShadow = true; scene.add(basin);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 0.1, 32), lambert(0x4fc3f7, { emissive: 0x0b3a55 }));
    water.position.set(0, 0.68, 0); scene.add(water);
    const statue = box(0.6, 3, 0.6, lambert(0xd8d2c4), 0, 2, 0);
    statue.castShadow = true;
    circles.push({ x: 0, z: 0, r: 4.5 });
    // world edge: a low fence
    const fence = lambert(0xe0e0e0);
    for (const s of [-1, 1]) {
      box(BOUND * 2, 1, 0.3, fence, 0, 0.5, s * BOUND, scene, false);
      box(0.3, 1, BOUND * 2, fence, s * BOUND, 0.5, 0, scene, false);
    }
  }

  function buildStadium() {
    const { R, HALF, LANE_W } = Draw.TRACK;
    const at = (s, lane) => { const [px, py] = Draw.trackPoint(s, lane); return trackToWorld(px, py); };
    // track surface as a strip between the inside of lane 1 and the outside of lane 6
    const pos = [], idx = [];
    const N = 200;
    for (let i = 0; i <= N; i++) {
      const s = i * 400 / N, a = at(s, 0.75), b = at(s, 7.4);
      pos.push(a.x, 0.05, a.z, b.x, 0.05, b.z);
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const trackMat = lambert(0xc1502e, { side: THREE.DoubleSide });
    const track = new THREE.Mesh(g, trackMat); track.receiveShadow = true; scene.add(track);
    // 100m straight extension
    const ext = new THREE.Mesh(new THREE.PlaneGeometry(20, 6 * LANE_W + 0.8), trackMat);
    ext.rotation.x = -Math.PI / 2;
    const e = trackToWorld(-HALF - 10, R + 3 * LANE_W);
    ext.position.set(e.x, 0.045, e.z); ext.receiveShadow = true; scene.add(ext);
    // infield
    const shape = new THREE.Shape();
    for (let i = 0; i <= N; i++) { const p = Draw.trackPoint(i * 400 / N, 0.75); i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1]); }
    const infield = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), lambert(0x3f9a46));
    infield.rotation.x = Math.PI / 2; infield.position.set(STAD.x, 0.04, STAD.z); infield.receiveShadow = true; scene.add(infield);
    // lane lines
    const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    for (let lane = 1; lane <= 7; lane++) {
      const pts = [];
      for (let i = 0; i <= N; i++) { const p = at(i * 400 / N, lane); pts.push(new THREE.Vector3(p.x, 0.07, p.z)); }
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
      const a = trackToWorld(-HALF - 20, R + (lane - 1) * LANE_W), b = trackToWorld(-HALF, R + (lane - 1) * LANE_W);
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, 0.07, a.z), new THREE.Vector3(b.x, 0.07, b.z)]), lineMat));
    }
    // finish line (checkered) and gantry
    const chk = document.createElement('canvas'); chk.width = 16; chk.height = 64;
    const cg = chk.getContext('2d');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 4; x++) { cg.fillStyle = (x + y) % 2 ? '#111' : '#fff'; cg.fillRect(x * 4, y * 4, 4, 4); }
    const fin = new THREE.Mesh(new THREE.PlaneGeometry(1, 6 * LANE_W + 0.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(chk) }));
    fin.rotation.x = -Math.PI / 2;
    const f = trackToWorld(HALF, R + 3 * LANE_W);
    fin.position.set(f.x, 0.08, f.z); scene.add(fin);
    const post = lambert(0xdddddd);
    box(0.3, 5, 0.3, post, f.x, 2.5, f.z - 4.4); box(0.3, 5, 0.3, post, f.x, 2.5, f.z + 4.4);
    sign('FINISH', 9.2, 1.2, '#ff1744', '#ffffff', f.x, 5, f.z, Math.PI / 2);

    // stands: segments around the outside, with a gap on the home straight for the entrance
    const standMat = lambert(0x5a6378), seatMat = lambert(0x8a93a8);
    const crowdGeo = new THREE.BoxGeometry(0.45, 0.6, 0.45);
    const crowdCols = ['#ef5350', '#42a5f5', '#ffee58', '#66bb6a', '#ffffff', '#ab47bc', '#ffa726', '#26c6da'];
    const people = [];
    const STEP = 9, LANE = 11.5;                     // stand centre line, in lanes from the inside edge
    const gap = s => s > 342 && s < 369;             // entrance on the home straight
    for (let s = 0; s < 400; s += STEP) {
      if (gap(s + STEP / 2)) continue;
      const a = at(s + STEP / 2, LANE), a2 = at(s + STEP / 2 + 0.5, LANE);
      const segLen = Math.hypot(at(s + STEP, LANE).x - at(s, LANE).x, at(s + STEP, LANE).z - at(s, LANE).z);
      const seg = new THREE.Group();
      seg.position.set(a.x, 0, a.z);
      seg.rotation.y = Math.atan2(a2.x - a.x, a2.z - a.z);   // local +z runs along the track, local -x points outward
      for (let tier = 0; tier < 4; tier++) {
        const h = 1.2 + tier * 1.2, out = -3.6 + tier * 2.4;
        const m = new THREE.Mesh(new THREE.BoxGeometry(2.4, h, segLen * (1 + tier * 0.09) + 0.5), tier % 2 ? seatMat : standMat);
        m.position.set(-out, h / 2, 0);
        m.castShadow = tier === 3; m.receiveShadow = true;
        seg.add(m);
        for (let k = 0; k < 7; k++) if (Math.random() < 0.8) people.push({ seg, x: -out + (Math.random() - 0.5) * 1.2, y: h + 0.3, z: (k / 6 - 0.5) * (segLen - 1.2) });
      }
      scene.add(seg);
      seg.updateMatrixWorld();
    }
    for (let s = 0; s < 400; s += 3) {
      if (gap(s)) continue;
      const c = at(s, LANE);
      circles.push({ x: c.x, z: c.z, r: 4.8 });
    }
    const crowd = new THREE.InstancedMesh(crowdGeo, lambert(0xffffff), people.length);
    const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), col = new THREE.Color();
    people.forEach((p, i) => {
      v.set(p.x, p.y, p.z).applyMatrix4(p.seg.matrixWorld);
      m4.makeTranslation(v.x, v.y, v.z);
      crowd.setMatrixAt(i, m4);
      crowd.setColorAt(i, col.set(crowdCols[i % crowdCols.length]));
    });
    scene.add(crowd);
    // floodlights
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = STAD.x + sx * (HALF + R + 22), z = STAD.z + sz * (R + 20);
      box(0.8, 26, 0.8, lambert(0x9aa0aa), x, 13, z);
      box(5, 2.5, 0.6, lambert(0xffffff, { emissive: 0xffffcc }), x, 26, z, scene, false);
    }
    // entrance arch and sign
    const archZ = STAD.z + R + 7.32 + 16;
    box(1, 7, 1, lambert(0xff1744), -7, 3.5, archZ); box(1, 7, 1, lambert(0xff1744), 7, 3.5, archZ);
    sign('STADIUM', 15, 2.2, '#ff1744', '#ffffff', 0, 7.6, archZ, 0);
    circles.push({ x: -7, z: archZ, r: 0.8 }, { x: 7, z: archZ, r: 0.8 });
  }

  function buildGym() {
    const { x0, x1, z0, z1 } = GYM, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    const wall = lambert(0x37474f);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lambert(0x263238));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0.03, cz); floor.receiveShadow = true; scene.add(floor);
    box(w, 6, 0.5, wall, cx, 3, z0);                 // back
    box(0.5, 6, d, wall, x0, 3, cz);                 // sides
    box(0.5, 6, d, wall, x1, 3, cz);
    box(w + 1, 0.4, d + 1, lambert(0x263238), cx, 6.2, cz);   // roof
    for (const x of [x0 + 0.3, x1 - 0.3]) box(0.5, 6, 0.5, wall, x, 3, z1);
    boxes.push({ x0: x0 - 0.3, x1: x1 + 0.3, z0: z0 - 0.3, z1: z0 + 0.3 }, { x0: x0 - 0.3, x1: x0 + 0.3, z0, z1 }, { x0: x1 - 0.3, x1: x1 + 0.3, z0, z1 });
    sign('GYM', 10, 2, '#ffb300', '#111111', cx, 7.6, z1 + 0.6, 0);
    STATIONS.forEach((s, i) => {
      const x = x0 + 4 + i * ((w - 8) / (STATIONS.length - 1)), z = z0 + 6;
      const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
      stationMeshes[s.id] = { group: g, x, z };
      buildMachine(s.id);
      zones.push({ x, z: z + 3.5, r: 2.4, label: `${s.name} · ${ATTRS[s.attr].name}`, act: () => App.openStation(s) });
      const pad = new THREE.Mesh(new THREE.CircleGeometry(1.2, 24), new THREE.MeshBasicMaterial({ color: ATTRS[s.attr].color, transparent: true, opacity: 0.35 }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(x, 0.05, z + 3.5); scene.add(pad);
      sign(s.name.toUpperCase(), 3.6, 0.6, '#11141c', ATTRS[s.attr].color, x, 4.2, z0 + 0.3, 0);
    });
  }

  // Station equipment; the metal colour shows the equipment tier.
  function buildMachine(id) {
    const st = stationMeshes[id], g = st.group;
    while (g.children.length) g.remove(g.children[0]);
    const metal = lambert(TIERS[Profile.data ? Profile.data.equip[id] : 0].color), dark = lambert(0x15171d);
    const B = (w, h, d, m, x, y, z) => box(w, h, d, m, x, y, z, g);
    const plate = (x, y, z, r = 0.25) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.08, 20), dark); c.rotation.z = Math.PI / 2; c.position.set(x, y, z); c.castShadow = true; g.add(c); };
    if (id === 'treadmill') { B(1, 0.2, 2.2, dark, 0, 0.1, 0); B(0.08, 1.2, 0.08, metal, -0.45, 0.7, -1); B(0.08, 1.2, 0.08, metal, 0.45, 0.7, -1); B(1, 0.3, 0.2, dark, 0, 1.35, -1); }
    if (id === 'bike') { B(0.3, 0.1, 1.6, metal, 0, 0.05, 0); B(0.08, 0.8, 0.08, metal, 0, 0.45, 0.35); B(0.3, 0.08, 0.35, dark, 0, 0.9, 0.35); B(0.08, 1.1, 0.08, metal, 0, 0.6, -0.5); B(0.6, 0.06, 0.06, dark, 0, 1.15, -0.5); const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 20), dark); w.rotation.z = Math.PI / 2; w.position.set(0, 0.4, -0.35); g.add(w); }
    if (id === 'squat') { B(0.1, 2.3, 0.1, metal, -0.8, 1.15, 0); B(0.1, 2.3, 0.1, metal, 0.8, 1.15, 0); B(2.2, 0.05, 0.05, metal, 0, 1.45, 0.1); plate(-0.95, 1.45, 0.1, 0.3); plate(0.95, 1.45, 0.1, 0.3); }
    if (id === 'pullup') { B(0.1, 2.6, 0.1, metal, -0.7, 1.3, 0); B(0.1, 2.6, 0.1, metal, 0.7, 1.3, 0); B(1.5, 0.06, 0.06, metal, 0, 2.5, 0); }
    if (id === 'deadlift') { B(1.8, 0.04, 1.8, lambert(0x3e2723), 0, 0.02, 0); B(2, 0.05, 0.05, metal, 0, 0.25, 0); plate(-0.8, 0.25, 0); plate(0.8, 0.25, 0); plate(-0.7, 0.25, 0); plate(0.7, 0.25, 0); }
    if (id === 'sled') { B(1, 0.3, 0.8, dark, 0, 0.15, 0); B(0.06, 1.1, 0.06, metal, -0.4, 0.75, 0.4); B(0.06, 1.1, 0.06, metal, 0.4, 0.75, 0.4); plate(0, 0.42, 0, 0.3); plate(0, 0.55, 0, 0.25); }
  }
  function refreshEquipment() { for (const s of STATIONS) buildMachine(s.id); }

  function buildShop() {
    const { x0, x1, z0, z1 } = SHOP, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    box(x1 - x0, 7, z1 - z0, lambert(0x7e57c2), cx, 3.5, cz);
    box(x1 - x0 + 1.5, 0.5, z1 - z0 + 1.5, lambert(0x4527a0), cx, 7.2, cz);
    box(4, 3.4, 0.2, lambert(0x2b1d14), cx, 1.7, z1 + 0.05, scene, false);
    box(6, 2.4, 0.2, lambert(0x90caf9, { emissive: 0x1a3a5a }), cx - 7, 2.6, z1 + 0.05, scene, false);
    box(6, 2.4, 0.2, lambert(0x90caf9, { emissive: 0x1a3a5a }), cx + 7, 2.6, z1 + 0.05, scene, false);
    boxes.push({ x0, x1, z0, z1 });
    sign('SHOP', 8, 1.8, '#ffd54f', '#4527a0', cx, 8.6, z1 + 0.8, 0);
    // mannequins showing off premium kits
    [['gold', -10], ['flame', 7.5], ['demon', 11]].forEach(([id, dx], i) => {
      const a = new Athlete3D.Athlete({ skin: skinById(id), tone: i + 1 }, skinById(id).name);
      a.root.position.set(cx + dx, 0.4, z1 + 4.5);
      a.root.rotation.y = 0.2 - i * 0.2;
      a.pose(0.1, 0.5);
      box(1.6, 0.4, 1.6, lambert(0xeeeeee), cx + dx, 0.2, z1 + 4.5);
      circles.push({ x: cx + dx, z: z1 + 4.5, r: 1 });
      scene.add(a.root);
    });
  }

  function buildTrees() {
    const spots = [];
    for (let i = 0; i < 230; i++) { const p = randomOpen(4); if (p) spots.push(p); }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6), lambert(0x6d4c41), spots.length);
    const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.8, 0), lambert(0xffffff, { flatShading: true }), spots.length);
    trunk.castShadow = leaves.castShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const k = 0.8 + Math.random() * 0.7;
      m.compose(p.set(x, 1.2 * k, z), q, s.set(k, k, k)); trunk.setMatrixAt(i, m);
      m.compose(p.set(x, 3.2 * k, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * TAU), s.set(k, k * 1.1, k)); leaves.setMatrixAt(i, m);
      leaves.setColorAt(i, c.setHSL(0.27 + Math.random() * 0.08, 0.5, 0.3 + Math.random() * 0.12));
      q.identity();
      circles.push({ x, z, r: 0.5 * k });
    });
    scene.add(trunk, leaves);
  }

  function buildTrials() {
    for (const t of TRIALS) {
      const pts = [t.start, ...t.points];
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      t.length = len;
      t.gold = len / 7.2; t.silver = len / 5.8; t.bronze = len / 4.6;
      const rings = t.points.map((p, i) => {
        const prev = i ? t.points[i - 1] : t.start;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.2, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.9 }));
        ring.position.set(p[0], 2.6, p[1]);
        ring.rotation.y = Math.atan2(p[0] - prev[0], p[1] - prev[1]);
        ring.visible = false;
        scene.add(ring);
        return ring;
      });
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.25, depthWrite: false }));
      beacon.visible = false; scene.add(beacon);
      const start = new THREE.Mesh(new THREE.RingGeometry(2.2, 3, 32), new THREE.MeshBasicMaterial({ color: 0x76ff03, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      start.rotation.x = -Math.PI / 2; start.position.set(t.start[0], 0.06, t.start[1]); scene.add(start);
      const label = sign(`🏁 ${t.name.toUpperCase()}`, 6, 1, '#11141c', '#76ff03', t.start[0], 3.4, t.start[1], 0);
      trialObjs[t.id] = { rings, beacon, start, label };
      zones.push({ x: t.start[0], z: t.start[1], r: 3, label: `Time trial: ${t.name} (${Math.round(len)}m)`, act: () => startTrial(t), trial: true });
    }
  }

  function buildCoins() {
    const geo = new THREE.CylinderGeometry(0.45, 0.45, 0.1, 20), mat = lambert(0xffc107, { emissive: 0x6b4a00 });
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = Math.PI / 2; m.castShadow = true;
      const [x, z] = randomOpen(1);
      m.position.set(x, 1, z);
      scene.add(m);
      coins.push({ mesh: m, respawn: 0 });
    }
  }

  // Cosmetic joggers: around the plaza, the park, and laps of the stadium track.
  function buildJoggers() {
    const paths = [
      { f: t => [Math.cos(t / 24) * 24, Math.sin(t / 24) * 24], speed: 4.2 },
      { f: t => [Math.cos(-t / 60) * 75, 100 + Math.sin(-t / 60) * 55], speed: 5 },
      { f: t => [Math.cos(t / 60 + 2) * 75, 100 + Math.sin(t / 60 + 2) * 55], speed: 3.6 },
      { f: t => { const p = Draw.trackPoint(-t, 3.5); const w = trackToWorld(p[0], p[1]); return [w.x, w.z]; }, speed: 6.5, track: true },
      { f: t => { const p = Draw.trackPoint(-t - 120, 5.5); const w = trackToWorld(p[0], p[1]); return [w.x, w.z]; }, speed: 5.5, track: true },
    ];
    paths.forEach((p, i) => {
      const skin = SKINS[(i * 3 + 1) % 7];
      const a = new Athlete3D.Athlete({ skin, tone: i % SKIN_TONES.length });
      scene.add(a.root);
      joggers.push({ ...p, a, d: Math.random() * 300 });
    });
  }

  function buildParticles() {
    const N = 400, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, depthWrite: false }));
    pts.frustumCulled = false;
    scene.add(pts);
    particles = { pts, list: [], N };
  }
  const TRAIL = { flame: [0xffeb3b, 0xff9800, 0xff3d00], ice: [0xffffff, 0xb3e5fc, 0x4fc3f7], gold: [0xfff8e1, 0xffd54f, 0xffb300] };
  function emitTrail(skin, x, z, h, speed) {
    if (!skin.trail || speed < 2.5 || Math.random() > speed / 9 || particles.list.length >= particles.N) return;
    particles.list.push({ x: x - Math.sin(h) * 0.4 + (Math.random() - 0.5) * 0.3, y: 0.3 + Math.random() * 1.1, z: z - Math.cos(h) * 0.4 + (Math.random() - 0.5) * 0.3, vy: 0.4 + Math.random() * 0.6, life: 1, kind: skin.trail });
  }
  function updateParticles(dt) {
    const pos = particles.pts.geometry.attributes.position, col = particles.pts.geometry.attributes.color, c = new THREE.Color();
    particles.list = particles.list.filter(p => (p.life -= dt * 1.5) > 0);
    for (let i = 0; i < particles.N; i++) {
      const p = particles.list[i];
      if (!p) { pos.setXYZ(i, 0, -50, 0); continue; }
      p.y += p.vy * dt;
      pos.setXYZ(i, p.x, p.y, p.z);
      c.setHex(TRAIL[p.kind][Math.min(2, Math.floor((1 - p.life) * 3))]);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    pos.needsUpdate = col.needsUpdate = true;
  }

  // ------------------------------------------------------------ player
  function collide(o, r = 0.4) {
    for (const b of boxes) {
      if (o.x > b.x0 - r && o.x < b.x1 + r && o.z > b.z0 - r && o.z < b.z1 + r) {
        const pen = [o.x - (b.x0 - r), b.x1 + r - o.x, o.z - (b.z0 - r), b.z1 + r - o.z];
        const m = Math.min(...pen);
        if (m === pen[0]) o.x = b.x0 - r; else if (m === pen[1]) o.x = b.x1 + r; else if (m === pen[2]) o.z = b.z0 - r; else o.z = b.z1 + r;
      }
    }
    for (const c of circles) {
      const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz), min = c.r + r;
      if (d < min && d > 1e-6) { o.x = c.x + dx / d * min; o.z = c.z + dz / d * min; }
    }
    o.x = Sim.clamp(o.x, -BOUND + 1, BOUND - 1);
    o.z = Sim.clamp(o.z, -BOUND + 1, BOUND - 1);
  }

  function movePlayer(dt, control) {
    const a = Profile.data.attrs;
    let mx = 0, mz = 0;
    if (control && !(trial && trial.t < 0)) {
      const f = (Input.held('w', 'arrowup') ? 1 : 0) - (Input.held('s', 'arrowdown') ? 1 : 0) - Input.joy.y;
      const s = (Input.held('d', 'arrowright') ? 1 : 0) - (Input.held('a', 'arrowleft') ? 1 : 0) + Input.joy.x;
      const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
      mx = fx * f - fz * s;
      mz = fz * f + fx * s;
      const len = Math.hypot(mx, mz);
      if (len > 1) { mx /= len; mz /= len; }
    }
    const want = Math.hypot(mx, mz);
    const sprinting = want > 0.2 && (Input.held('shift') || Input.sprintHeld) && !player.tired;
    const top = sprinting ? Sim.topSpeed(a.speed) * 0.92 : 4.6;
    const target = top * Math.min(1, want);
    const acc = sprinting ? Sim.accel(a.accel) : 9;
    player.v += Sim.clamp(target - player.v, -14 * dt, acc * dt);
    if (sprinting) {
      player.stamina -= 13 / Sim.endurance(a.stamina) * dt;
      player.restT = 0.7;
      if (player.stamina <= 0) { player.stamina = 0; player.tired = true; }
    } else {
      player.restT -= dt;
      if (player.restT <= 0) player.stamina = Math.min(100, player.stamina + (8 + a.stamina * 0.08) * dt);
      if (player.tired && player.stamina > 25) player.tired = false;
    }
    if (want > 0.05) {
      const h = Math.atan2(mx, mz);
      let d = h - player.h;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      player.h += d * Math.min(1, dt * 12);
    }
    player.x += Math.sin(player.h) * player.v * dt;
    player.z += Math.cos(player.h) * player.v * dt;
    collide(player);
    player.phase += player.v * dt / 2.2;
    const at = player.athlete;
    at.root.position.set(player.x, 0, player.z);
    at.root.rotation.y = player.h;
    at.pose(player.phase, Math.min(1, player.v / 7.5));
    emitTrail(at.skin, player.x, player.z, player.h, player.v);
  }

  // AFK on a machine: run in place on the treadmill deck until a movement key is pressed.
  function setAfk(id) {
    afk = id;
    const st = stationMeshes.treadmill;
    if (id) { cancelTrial(); player.x = st.x; player.z = st.z; player.h = Math.PI; }
    else { player.x = st.x; player.z = st.z + 2.6; player.h = 0; }
    player.v = 0;
  }
  function runAfk(dt) {
    const j = Input.joy;
    if (Input.held('w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright') || (j.active && Math.hypot(j.x, j.y) > 0.4)) {
      App.stopAfk();
      return;
    }
    player.phase += 5 * dt / 2.2;
    player.stamina = Math.min(100, player.stamina + 10 * dt);
    const at = player.athlete;
    at.root.position.set(player.x, 0.2, player.z);
    at.root.rotation.y = player.h;
    at.pose(player.phase, 0.65);
  }

  function updateCamera(dt, target, heading, follow) {
    cam.yaw -= Input.look.dx * 0.006;
    cam.pitch = Sim.clamp(cam.pitch + Input.look.dy * 0.004, 0.08, 1.2);
    cam.dist = Sim.clamp(cam.dist + Input.look.zoom * 0.6, 3.5, 16);
    Input.look.dx = Input.look.dy = Input.look.zoom = 0;
    if (follow) {
      let d = heading - cam.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      cam.yaw += d * Math.min(1, dt * follow);
    }
    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    camera.position.set(target.x - fx * cam.dist * cp, target.y + cam.dist * sp, target.z - fz * cam.dist * cp);
    camera.lookAt(target.x, target.y, target.z);
    sun.position.set(target.x + 30, 55, target.z + 20);
    sun.target.position.set(target.x, 0, target.z);
  }

  // ------------------------------------------------------------ world systems
  function updateCoins(dt) {
    const t = performance.now() / 1000;
    for (const c of coins) {
      if (c.respawn > 0) {
        c.respawn -= dt;
        if (c.respawn <= 0) { const [x, z] = randomOpen(1); c.mesh.position.set(x, 1, z); c.mesh.visible = true; }
        continue;
      }
      c.mesh.rotation.z = t * 2.5;
      c.mesh.position.y = 1 + Math.sin(t * 2 + c.mesh.position.x) * 0.15;
      if (!racing && Math.hypot(c.mesh.position.x - player.x, c.mesh.position.z - player.z) < 1.4) {
        c.mesh.visible = false; c.respawn = 45;
        Profile.data.coins += 5; Profile.save();
        Sfx.play('coin');
        App.floatText('+5 🪙');
        App.refreshBar();
      }
    }
  }

  function updateJoggers(dt) {
    for (const j of joggers) {
      j.a.root.visible = !racing;
      if (racing) continue;
      j.d += j.speed * dt;
      const [x, z] = j.f(j.d), [x2, z2] = j.f(j.d + 0.5);
      j.a.root.position.set(x, 0, z);
      j.a.root.rotation.y = Math.atan2(x2 - x, z2 - z);
      j.a.pose(j.d / 2.2, Math.min(1, j.speed / 7.5));
    }
  }

  function startTrial(t) {
    if (trial) return;
    trial = { def: t, next: 0, t: -3 };
    App.closePanels();
    player.x = t.start[0]; player.z = t.start[1]; player.v = 0;
    const p = t.points[0];
    player.h = Math.atan2(p[0] - player.x, p[1] - player.z);
    cam.yaw = player.h;
    showTrialRings();
    Sfx.play('set');
  }
  function showTrialRings() {
    for (const t of TRIALS) {
      const o = trialObjs[t.id], on = trial && trial.def === t;
      o.rings.forEach((r, i) => {
        r.visible = on && i >= trial.next && i <= trial.next + 1;
        r.material.opacity = on && i === trial.next ? 0.95 : 0.3;
      });
      o.beacon.visible = on;
      if (on && trial.next < t.points.length) { const p = t.points[trial.next]; o.beacon.position.set(p[0], 30, p[1]); }
      o.start.visible = o.label.visible = !trial;
    }
  }
  function cancelTrial() {
    if (!trial) return;
    trial = null;
    showTrialRings();
    hud('trialHud').hidden = true;
  }
  function updateTrial(dt) {
    if (!trial) { hud('trialHud').hidden = true; return; }
    const prev = trial.t;
    trial.t += dt;
    if (prev < 0 && Math.ceil(prev) !== Math.ceil(trial.t)) Sfx.play(trial.t >= 0 ? 'gun' : 'set');
    const t = trial.def, p = t.points[trial.next];
    if (trial.t >= 0 && Math.hypot(p[0] - player.x, p[1] - player.z) < 3.4) {
      trial.next++;
      Sfx.play('rep');
      if (trial.next >= t.points.length) {
        const time = trial.t;
        trial = null;
        showTrialRings();
        hud('trialHud').hidden = true;
        finishTrial(t, time);
        return;
      }
      showTrialRings();
    }
    hud('trialHud').hidden = false;
    hud('trialName').textContent = t.name;
    hud('trialTime').textContent = trial.t < 0 ? String(Math.ceil(-trial.t)) : trial.t.toFixed(1) + 's';
    hud('trialCp').textContent = `Checkpoint ${Math.min(trial.next + 1, t.points.length)}/${t.points.length}`;
    const dist = Math.hypot(p[0] - player.x, p[1] - player.z);
    hud('trialDist').textContent = `${Math.round(dist)}m to the next ring · 🥇 ${t.gold.toFixed(0)}s`;
  }
  function finishTrial(t, time) {
    const medal = time <= t.gold ? 'gold' : time <= t.silver ? 'silver' : time <= t.bronze ? 'bronze' : 'none';
    const d = Profile.data;
    d.trials ??= {};
    const best = d.trials[t.id];
    const pb = !best || time < best;
    if (pb) d.trials[t.id] = time;
    const coinsWon = TRIAL_REWARD[medal];
    d.coins += coinsWon;
    Profile.save();
    Sfx.play('finish');
    App.trialResults({ trial: t, time, medal, coins: coinsWon, pb, best: d.trials[t.id] });
  }

  // ------------------------------------------------------------ other players
  function setRoster(list, myId) {
    const ids = new Set();
    for (const p of list) {
      if (p.id === myId) continue;
      ids.add(p.id);
      let r = remotes.get(p.id);
      if (!r) {
        r = { a: new Athlete3D.Athlete({ skin: skinById(p.skin), tone: p.tone }, p.name), x: 0, z: 0, h: 0, v: 0, t: null, phase: 0, name: p.name, skinId: p.skin };
        r.a.root.visible = false;
        scene.add(r.a.root);
        remotes.set(p.id, r);
      } else {
        if (r.skinId !== p.skin || r.tone !== p.tone) { r.a.setLook({ skin: skinById(p.skin), tone: p.tone }); r.skinId = p.skin; r.tone = p.tone; }
        if (r.name !== p.name) { r.a.setName(p.name); r.name = p.name; }
      }
    }
    for (const [id, r] of remotes) if (!ids.has(id)) { scene.remove(r.a.root); r.a.dispose(); remotes.delete(id); }
  }
  function onWorldStates(list) {
    const seen = new Set();
    for (const [id, x, z, h, v] of list) {
      const r = remotes.get(id);
      if (!r) continue;
      seen.add(id);
      if (!r.t) { r.x = x; r.z = z; r.h = h; }
      r.t = { x, z, h, v };
    }
    for (const [id, r] of remotes) if (!seen.has(id)) r.t = null;   // racing or gone quiet
  }
  function updateRemotes(dt) {
    for (const r of remotes.values()) {
      const vis = !racing && !!r.t;
      r.a.root.visible = vis;
      if (!vis) continue;
      const k = Math.min(1, dt * 8);
      r.x += (r.t.x - r.x) * k; r.z += (r.t.z - r.z) * k;
      let d = r.t.h - r.h; d = Math.atan2(Math.sin(d), Math.cos(d)); r.h += d * k;
      r.v += (r.t.v - r.v) * k;
      r.phase += r.v * dt / 2.2;
      r.a.root.position.set(r.x, 0, r.z);
      r.a.root.rotation.y = r.h;
      r.a.pose(r.phase, Math.min(1, r.v / 7.5));
      emitTrail(r.a.skin, r.x, r.z, r.h, r.v);
    }
  }

  // ------------------------------------------------------------ minimap
  const MAP_R = BOUND;
  function drawMiniBg(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), k = w / (MAP_R * 2), X = x => (x + MAP_R) * k, Z = z => (z + MAP_R) * k;
    g.fillStyle = '#3f7f37'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#7a7f88';
    g.fillRect(X(-5), Z(-96), 10 * k, 80 * k); g.fillRect(X(-60), Z(-9), 120 * k, 10 * k);
    g.beginPath(); g.arc(X(0), Z(0), 22 * k, 0, TAU); g.fill();
    g.fillStyle = '#c1502e'; g.beginPath();
    for (let s = 0; s <= 400; s += 8) { const p = Draw.trackPoint(s, 7.4), q = trackToWorld(p[0], p[1]); s ? g.lineTo(X(q.x), Z(q.z)) : g.moveTo(X(q.x), Z(q.z)); }
    g.fill();
    g.fillStyle = '#3f9a46'; g.beginPath();
    for (let s = 0; s <= 400; s += 8) { const p = Draw.trackPoint(s, 0.75), q = trackToWorld(p[0], p[1]); s ? g.lineTo(X(q.x), Z(q.z)) : g.moveTo(X(q.x), Z(q.z)); }
    g.fill();
    g.fillStyle = '#ffb300'; g.fillRect(X(GYM.x0), Z(GYM.z0), (GYM.x1 - GYM.x0) * k, (GYM.z1 - GYM.z0) * k);
    g.fillStyle = '#7e57c2'; g.fillRect(X(SHOP.x0), Z(SHOP.z0), (SHOP.x1 - SHOP.x0) * k, (SHOP.z1 - SHOP.z0) * k);
    g.fillStyle = '#fff'; g.font = `700 ${Math.max(9, w / 18)}px system-ui`; g.textAlign = 'center';
    g.fillText('GYM', X((GYM.x0 + GYM.x1) / 2), Z(GYM.z1) + 12);
    g.fillText('SHOP', X((SHOP.x0 + SHOP.x1) / 2), Z(SHOP.z1) + 12);
    for (const t of TRIALS) { g.fillStyle = '#76ff03'; g.beginPath(); g.arc(X(t.start[0]), Z(t.start[1]), 3, 0, TAU); g.fill(); }
    return c;
  }
  function drawMini() {
    const c = hud('worldMini'), w = c.width, h = c.height, g = c.getContext('2d');
    if (!miniBg || miniBg.width !== w) miniBg = drawMiniBg(w, h);
    const k = w / (MAP_R * 2), X = x => (x + MAP_R) * k, Z = z => (z + MAP_R) * k;
    g.drawImage(miniBg, 0, 0);
    g.fillStyle = '#ffd54f';
    for (const co of coins) if (co.mesh.visible) g.fillRect(X(co.mesh.position.x) - 1, Z(co.mesh.position.z) - 1, 2, 2);
    if (trial) { const p = trial.def.points[trial.next]; g.strokeStyle = '#ffd54f'; g.lineWidth = 2; g.beginPath(); g.arc(X(p[0]), Z(p[1]), 5, 0, TAU); g.stroke(); }
    g.fillStyle = '#4fc3f7';
    for (const r of remotes.values()) if (r.t) { g.beginPath(); g.arc(X(r.x), Z(r.z), 3, 0, TAU); g.fill(); }
    g.save(); g.translate(X(player.x), Z(player.z)); g.rotate(-player.h + Math.PI);
    g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(0, 2); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }

  // ------------------------------------------------------------ frame
  // control: the player can move (no panel open). Returns nothing; renders the frame.
  function update(dt, control) {
    if (racing) return;
    const me = player.athlete;
    if (me.skin !== skinById(Profile.data.skin) || me.tone !== Profile.data.tone) {
      me.setLook({ skin: skinById(Profile.data.skin), tone: Profile.data.tone });
      me.tone = Profile.data.tone;
    }
    if (afk) runAfk(dt); else movePlayer(dt, control);
    updateCamera(dt, { x: player.x, y: 1.5, z: player.z }, player.h, 0);
    updateCoins(dt);
    updateJoggers(dt);
    updateRemotes(dt);
    updateParticles(dt);
    updateTrial(dt);

    // nearest interaction spot
    nearZone = null;
    if (control && !trial && !afk) {
      let best = Infinity;
      for (const z of zones) { const d = Math.hypot(z.x - player.x, z.z - player.z); if (d < z.r && d < best) { best = d; nearZone = z; } }
    }
    const prompt = hud('prompt');
    prompt.hidden = !nearZone;
    if (nearZone) hud('promptText').textContent = nearZone.label;
    hud('actBtn').hidden = !nearZone;

    hud('roamStamina').style.width = player.stamina + '%';
    hud('roamStamina').style.background = player.tired ? '#ef5350' : player.stamina > 40 ? '#42a5f5' : '#ffb300';
    hud('roamSpeed').textContent = (player.v * 3.6).toFixed(0) + ' km/h';
    drawMini();

    if (Net.sock && Net.sock.connected && performance.now() - lastPos > 100) {
      lastPos = performance.now();
      Net.send('pos', { x: +player.x.toFixed(2), z: +player.z.toFixed(2), h: +player.h.toFixed(2), v: afk ? 5 : +player.v.toFixed(1) });
    }
  }

  function render() { renderer.render(scene, camera); }

  // Character creation: a slow orbit around the idle athlete.
  function preview(dt, look) {
    const a = player.athlete;
    a.setLook(look); a.tone = look.tone;
    a.root.position.set(player.x, 0, player.z);
    a.root.rotation.y = player.h;
    a.pose(performance.now() / 1400, 0);
    cam.yaw += dt * 0.25; cam.pitch = 0.12; cam.dist = 4.2;
    updateCamera(dt, { x: player.x, y: 1.1, z: player.z }, 0, 0);
  }

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const mc = hud('worldMini'), dpr = Math.min(2, devicePixelRatio || 1);
    mc.width = Math.round(mc.clientWidth * dpr) || 160; mc.height = mc.width;
    miniBg = null;
  }

  function interact() { if (nearZone) nearZone.act(); }
  function camPreset(yaw, pitch, dist) { cam.yaw = yaw; cam.pitch = pitch; cam.dist = dist; }

  // Races take over the stadium: hide the free-roam world's people and hand the camera to the race.
  function setRacing(on) {
    racing = on;
    player.athlete.root.visible = !on;
    for (const c of coins) if (c.respawn <= 0) c.mesh.visible = !on;
    for (const r of remotes.values()) r.a.root.visible = false;
    if (on) { cancelTrial(); particles.list = []; }
    for (const t of TRIALS) { trialObjs[t.id].start.visible = trialObjs[t.id].label.visible = !on; }
    if (!on) {
      // back out through the stadium entrance
      player.x = 0; player.z = -88; player.h = 0; player.v = 0;
      cam.yaw = 0;
    }
  }

  return {
    init, update, render, preview, resize, interact, camPreset, setRacing, setAfk, cancelTrial, refreshEquipment, setRoster, onWorldStates,
    updateCamera, emitTrail, updateParticles, trackToWorld,
    get scene() { return scene; }, get camera() { return camera; }, get inTrial() { return !!trial; },
    get player() { return player; }, TRIALS,
  };
})();
