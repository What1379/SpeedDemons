// A jointed 3D athlete built from primitives and animated procedurally. Faces +z; the root sits on the ground.
const Athlete3D = (() => {
  const TAU = Math.PI * 2;
  const HIP_Y = 0.96;
  const geo = {};
  const G = (key, make) => geo[key] || (geo[key] = make());
  const capsule = (r, len) => G(`c${r}_${len}`, () => new THREE.CapsuleGeometry(r, len, 3, 8));

  function mesh(geometry, mat, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(0, y, z);
    m.castShadow = true;
    return m;
  }

  // Name tag sprite drawn on a canvas.
  function tag(text, you) {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = '700 44px system-ui, sans-serif';
    const w = Math.ceil(g.measureText(text).width) + 36;
    c.width = w; c.height = 64;
    g.font = '700 44px system-ui, sans-serif';
    g.fillStyle = you ? 'rgba(255,213,79,0.95)' : 'rgba(0,0,0,0.55)';
    g.beginPath(); g.roundRect ? g.roundRect(0, 0, w, 64, 18) : g.rect(0, 0, w, 64); g.fill();
    g.fillStyle = you ? '#111' : '#fff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, 34);
    const tex = new THREE.CanvasTexture(c);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    s.scale.set(0.42 * w / 64, 0.42, 1);
    s.position.y = 2.25;
    s.renderOrder = 10;
    return s;
  }

  class Athlete {
    // look = { skin, tone }
    constructor(look, name, you) {
      this.root = new THREE.Group();
      this.mats = {
        skin: new THREE.MeshLambertMaterial(), shirt: new THREE.MeshLambertMaterial(), shorts: new THREE.MeshLambertMaterial(),
        shoes: new THREE.MeshLambertMaterial(), hair: new THREE.MeshLambertMaterial({ color: 0x2b1d14 }),
        band: new THREE.MeshLambertMaterial(), stripe: new THREE.MeshLambertMaterial(), horn: new THREE.MeshLambertMaterial({ color: 0xff1744, emissive: 0x550000 }),
      };
      this.build();
      this.setLook(look);
      if (name) this.setName(name, you);
      this.phase = 0;
    }

    build() {
      const m = this.mats;
      this.hips = new THREE.Group(); this.hips.position.y = HIP_Y; this.root.add(this.hips);
      this.torso = new THREE.Group(); this.hips.add(this.torso);
      this.torso.add(mesh(capsule(0.17, 0.32), m.shirt, 0.3));
      this.stripeMesh = mesh(G('stripe', () => new THREE.BoxGeometry(0.07, 0.42, 0.02)), m.stripe, 0.3, 0.165);
      this.torso.add(this.stripeMesh);
      this.hips.add(mesh(capsule(0.175, 0.08), m.shorts, 0.03));
      const head = new THREE.Group(); head.position.y = 0.66; this.torso.add(head);
      head.add(mesh(G('head', () => new THREE.SphereGeometry(0.12, 14, 10)), m.skin));
      const hair = mesh(G('hair', () => new THREE.SphereGeometry(0.125, 14, 8, 0, TAU, 0, Math.PI * 0.55)), m.hair, 0.01, -0.012);
      head.add(hair);
      this.bandMesh = mesh(G('band', () => new THREE.TorusGeometry(0.122, 0.022, 6, 18)), m.band, 0.045);
      this.bandMesh.rotation.x = Math.PI / 2;
      head.add(this.bandMesh);
      this.horns = new THREE.Group();
      for (const s of [-1, 1]) {
        const h = mesh(G('horn', () => new THREE.ConeGeometry(0.035, 0.14, 8)), m.horn, 0.14);
        h.position.x = s * 0.06; h.rotation.z = -s * 0.35;
        this.horns.add(h);
      }
      head.add(this.horns);
      this.limbs = [];
      for (const side of [-1, 1]) {
        const shoulder = new THREE.Group(); shoulder.position.set(side * 0.23, 0.5, 0); this.torso.add(shoulder);
        shoulder.add(mesh(capsule(0.065, 0.06), m.shirt, -0.05));
        shoulder.add(mesh(capsule(0.052, 0.2), m.skin, -0.16));
        const elbow = new THREE.Group(); elbow.position.y = -0.3; shoulder.add(elbow);
        elbow.add(mesh(capsule(0.047, 0.18), m.skin, -0.13));
        elbow.add(mesh(G('hand', () => new THREE.SphereGeometry(0.052, 8, 6)), m.skin, -0.29));
        const hip = new THREE.Group(); hip.position.set(side * 0.1, -0.02, 0); this.hips.add(hip);
        hip.add(mesh(capsule(0.088, 0.14), m.shorts, -0.1));
        hip.add(mesh(capsule(0.078, 0.28), m.skin, -0.24));
        const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
        knee.add(mesh(capsule(0.064, 0.3), m.skin, -0.22));
        knee.add(mesh(G('shoe', () => new THREE.BoxGeometry(0.11, 0.08, 0.25)), m.shoes, -0.46, 0.05));
        this.limbs.push({ side, shoulder, elbow, hip, knee });
      }
    }

    setLook(look) {
      const s = look.skin, m = this.mats;
      m.skin.color.set(SKIN_TONES[look.tone] || SKIN_TONES[0]);
      m.shirt.color.set(s.shirt);
      m.shorts.color.set(s.shorts);
      m.shoes.color.set(s.shoes);
      m.shirt.emissive.set(s.glow || '#000000');
      m.shirt.emissiveIntensity = s.glow ? 0.45 : 0;
      m.shoes.emissive.set(s.glow ? s.shoes : '#000000');
      m.shoes.emissiveIntensity = s.glow ? 0.4 : 0;
      this.stripeMesh.visible = !!s.stripe;
      if (s.stripe) m.stripe.color.set(s.stripe);
      this.bandMesh.visible = !!s.band;
      if (s.band) m.band.color.set(s.band);
      this.horns.visible = !!s.horns;
      this.skin = s;
    }

    setName(name, you) {
      if (this.tag) { this.root.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
      this.tag = tag(name, you);
      this.root.add(this.tag);
    }

    // phase in stride cycles, amp 0 (standing) .. 1 (full sprint), crouch 0..1 blends into the starting-block pose.
    pose(phase, amp, crouch = 0) {
      const th = phase * TAU, c = crouch, r = 1 - c;
      this.hips.position.y = (HIP_Y + 0.035 * amp * Math.cos(2 * th) - 0.03 * amp) * r + (HIP_Y - 0.42) * c;
      this.torso.rotation.x = (0.05 + 0.2 * amp) * r + 1.15 * c;
      for (const l of this.limbs) {
        const ph = th + (l.side > 0 ? Math.PI : 0), front = l.side < 0;
        const thigh = -Math.sin(ph) * 0.85 * amp;
        const knee = (0.12 + 1.35 * Math.max(0, Math.cos(ph))) * amp;
        l.hip.rotation.x = thigh * r + (front ? -1.35 : -0.25) * c;
        l.knee.rotation.x = knee * r + (front ? 1.5 : 1.9) * c;
        l.shoulder.rotation.x = Math.sin(ph) * 0.95 * amp * r - 1.25 * c;
        l.shoulder.rotation.z = l.side * (0.07 + 0.05 * (1 - amp));
        l.elbow.rotation.x = -(0.25 + 1.15 * amp) * r - 0.1 * c;
      }
    }

    dispose() {
      if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); }
      for (const m of Object.values(this.mats)) m.dispose();
    }
  }

  return { Athlete };
})();
