// Input: rhythm steps for racing (A/D, arrows, taps), held movement keys, camera drag and the touch joystick.

class StepTracker {
  constructor() { this.reset(); }
  reset() {
    this.times = [];        // seconds of the last few accepted steps
    this.lastFoot = null;
    this.stumbleAt = -1;
  }
  // foot: 'L' | 'R', or null for taps, which count as whichever foot is next.
  // Returns false for a stumble (the same key twice in a row).
  step(foot, now) {
    if (foot && foot === this.lastFoot) { this.stumbleAt = now; return false; }
    this.lastFoot = foot || (this.lastFoot === 'L' ? 'R' : 'L');
    this.times.push(now / 1000);
    if (this.times.length > 8) this.times.shift();
    return true;
  }
  // cadence in steps/s; rhythm 0..1, how even the recent step intervals are.
  read(now) {
    const t = now / 1000, ts = this.times, n = ts.length;
    if (n < 2) return { cadence: 0, rhythm: 0.5 };
    const gap = t - ts[n - 1];
    if (gap > 1.2) { this.times = []; return { cadence: 0, rhythm: 0.5 }; }
    let sum = 0;
    for (let i = 1; i < n; i++) sum += ts[i] - ts[i - 1];
    const mean = sum / (n - 1);
    let v = 0;
    for (let i = 1; i < n; i++) v += (ts[i] - ts[i - 1] - mean) ** 2;
    const cv = Math.sqrt(v / (n - 1)) / mean;
    let cadence = 1 / mean;
    if (gap > mean) cadence = Math.min(cadence, 1 / gap);   // slowing down shows up before the next step lands
    return { cadence, rhythm: Sim.clamp(1 - cv * 2.5, 0, 1) };
  }
}

const Input = {
  // Supplied by the active mode: { step(foot), tap(), action(), interact(), back() }
  handler: null,
  isTouch: false,
  keys: new Set(),          // held keys, lowercased
  look: { dx: 0, dy: 0, zoom: 0 },   // camera drag accumulated since the world last read it
  joy: { x: 0, y: 0, active: false },
  sprintHeld: false,

  init() {
    addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      const h = this.handler;
      if (!h) return;
      if (e.key === 'Escape') { h.back?.(); return; }
      if (e.repeat) return;
      if (h.step && (k === 'a' || k === 'arrowleft')) { h.step('L'); e.preventDefault(); }
      else if (h.step && (k === 'd' || k === 'arrowright')) { h.step('R'); e.preventDefault(); }
      else if (k === ' ' || k === 'enter') { h.action?.(); e.preventDefault(); }
      else if (k === 'e') h.interact?.();
      else if (k === 'p') h.profile?.();
    });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => { this.keys.clear(); this.sprintHeld = false; });
  },

  held(...names) { return names.some(n => this.keys.has(n)); },

  // Taps and clicks on a play area count as steps (races, training).
  bindArea(el) {
    el.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      if (e.pointerType === 'touch') this.isTouch = true;
      const h = this.handler;
      if (!h || !(h.tap || h.step)) return;
      e.preventDefault();
      if (h.tap) h.tap(); else h.step(null);
    });
  },

  // World view: drag to turn the camera, wheel to zoom; on touch the left half is a joystick.
  bindWorld(el, joyBase, joyKnob) {
    const drags = new Map();
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') { this.isTouch = true; document.body.classList.add('touch'); }
      const joyZone = this.isTouch && e.clientX < innerWidth * 0.45;
      if (joyZone && !this.joy.active) {
        this.joy = { x: 0, y: 0, active: true, id: e.pointerId, ox: e.clientX, oy: e.clientY };
        joyBase.style.left = e.clientX + 'px'; joyBase.style.top = e.clientY + 'px';
        joyBase.hidden = false;
      } else drags.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', e => {
      if (this.joy.active && e.pointerId === this.joy.id) {
        let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
        const d = Math.hypot(dx, dy), max = 50;
        if (d > max) { dx *= max / d; dy *= max / d; }
        this.joy.x = dx / max; this.joy.y = dy / max;
        joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        return;
      }
      const p = drags.get(e.pointerId);
      if (!p) return;
      this.look.dx += e.clientX - p.x; this.look.dy += e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
    });
    const end = e => {
      if (this.joy.active && e.pointerId === this.joy.id) {
        this.joy = { x: 0, y: 0, active: false };
        joyBase.hidden = true; joyKnob.style.transform = '';
      }
      drags.delete(e.pointerId);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => { this.look.zoom += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  },
};
