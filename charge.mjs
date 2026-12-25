// Continue Watching timeline: one light pink beam charges the row from left to right, like a battery filling up.
// The grey lines are gone; the beam runs across the visible part of the row, through every date, then holds full,
// fades out and starts again. Each line segment gets --fill (px of it already charged); dots light up as it passes.
const FILL = 3200, HOLD = 600, FADE = 500, REST = 400, CYCLE = FILL + HOLD + FADE + REST;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
let start = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  const rows = document.querySelectorAll('.shelf-row');
  if (!rows.length) return;
  const t = (now - start) % CYCLE;
  const p = still.matches ? 1 : ease(Math.min(1, t / FILL));
  const fade = still.matches ? 1 : t < FILL + HOLD ? 1 : Math.max(0, 1 - (t - FILL - HOLD) / FADE);
  for (const row of rows) {
    const box = row.getBoundingClientRect();
    if (!box.width || box.bottom < 0 || box.top > innerHeight) continue;
    const left = Math.max(0, box.left), right = Math.min(innerWidth, box.right);
    const front = left + p * (right - left);
    row.style.setProperty('--charge-o', fade.toFixed(3));
    for (const tl of row.querySelectorAll('.tl')) {
      const b = tl.querySelector('b'), i = tl.querySelector('i');
      const r = b.getBoundingClientRect();
      if (r.right < left - 40 || r.left > right + 40) continue;
      const f = Math.max(0, Math.min(r.width, front - r.left));
      b.style.setProperty('--fill', f.toFixed(1) + 'px');
      b.classList.toggle('head', f > 0 && f < r.width && p < 1);
      const ir = i.getBoundingClientRect();
      i.classList.toggle('lit', fade > 0 && front >= ir.left + ir.width / 2);
    }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) start = performance.now(); });
requestAnimationFrame(frame);
