// Step input (A/D, arrow keys, taps, clicks) and the cadence / rhythm it produces.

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
  handler: null,     // { step(foot), action(), back() } supplied by the active screen
  isTouch: false,

  init() {
    addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      const h = this.handler;
      if (!h) return;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') { h.back?.(); return; }
      if (e.repeat) return;
      if (k === 'a' || e.key === 'ArrowLeft') { h.step?.('L'); e.preventDefault(); }
      else if (k === 'd' || e.key === 'ArrowRight') { h.step?.('R'); e.preventDefault(); }
      else if (e.key === ' ' || e.key === 'Enter') { h.action?.(); e.preventDefault(); }
    });
  },

  // Taps and clicks on a play area count as steps.
  bindArea(el) {
    el.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      if (e.pointerType === 'touch') this.isTouch = true;
      e.preventDefault();
      const h = this.handler;
      if (!h) return;
      if (h.tap) h.tap(); else h.step?.(null);
    });
  },
};
