// Light mode: the floating glass (round tool buttons, search) is nearly clear, so dark text on it vanishes over a
// dark cover. Instead of a white glow around the letters, read what is behind each piece of glass and switch it to
// white text (class .on-dark) when that is mostly dark. Covers are same-origin, so their pixels can be read.
const light = matchMedia('(prefers-color-scheme: light)');
const thumbs = new WeakMap();   // img -> {src, w, h, data} downscaled copy for pixel lookups
const SIDE = 48;

function thumb(img) {
  const src = img.currentSrc || img.src;
  let t = thumbs.get(img);
  if (t && t.src === src) return t;
  if (!img.complete || !img.naturalWidth) return null;
  const w = SIDE, h = Math.max(1, Math.round(SIDE * img.naturalHeight / img.naturalWidth));
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    t = { src, w, h, data: x.getImageData(0, 0, w, h).data };
  } catch { t = { src, dark: true }; }   // unreadable (cross-origin): assume a dark cover
  thumbs.set(img, t);
  return t;
}

// Luminance (0-1) of an <img> at a viewport point, following object-fit cover/contain and object-position.
function imgLum(img, px, py) {
  const t = thumb(img);
  if (!t) return null;
  if (t.dark) return 0.2;
  const r = img.getBoundingClientRect(), cs = getComputedStyle(img);
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const fit = cs.objectFit;
  let s = fit === 'cover' ? Math.max(r.width / nw, r.height / nh) : fit === 'contain' ? Math.min(r.width / nw, r.height / nh) : null;
  let dw = r.width, dh = r.height;
  if (s) { dw = nw * s; dh = nh * s; }
  const [ax = '50%', ay = '50%'] = cs.objectPosition.split(' ');
  const pos = (v, free) => v.endsWith('%') ? free * parseFloat(v) / 100 : parseFloat(v) || 0;
  const u = (px - r.left - pos(ax, r.width - dw)) / dw, v = (py - r.top - pos(ay, r.height - dh)) / dh;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const i = (Math.min(t.h - 1, Math.floor(v * t.h)) * t.w + Math.min(t.w - 1, Math.floor(u * t.w))) * 4, d = t.data;
  if (d[i + 3] < 128) return null;
  return (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
}

function colorLum(c) {
  const m = c.match(/[\d.]+/g);
  if (!m) return null;
  const [r, g, b, a = 1] = m.map(Number);
  return a < 0.5 ? null : (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// What is behind the glass at one point: the first thing under it that is an image, a video or an opaque fill.
function lumAt(glass, x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (glass.contains(el)) continue;
    if (el.tagName === 'IMG') { const l = imgLum(el, x, y); if (l != null) return l; continue; }
    if (el.tagName === 'VIDEO' || el.tagName === 'CANVAS') return 0.15;
    const l = colorLum(getComputedStyle(el).backgroundColor);
    if (l != null) return l;
  }
  return colorLum(getComputedStyle(document.body).backgroundColor) ?? 1;
}

function tint(glass) {
  const r = glass.getBoundingClientRect();
  if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
  const cols = Math.max(2, Math.round(r.width / 40)), pts = [];
  for (let i = 0; i < cols; i++) for (const fy of [0.35, 0.65]) pts.push([r.left + r.width * (i + 0.5) / cols, r.top + r.height * fy]);
  const avg = pts.reduce((s, [x, y]) => s + lumAt(glass, x, y), 0) / pts.length;
  // Hysteresis, so a mid-grey background does not make the text flicker while scrolling.
  const dark = glass.classList.contains('on-dark');
  if (!dark && avg < 0.42) glass.classList.add('on-dark');
  else if (dark && avg > 0.55) glass.classList.remove('on-dark');
}

let queued = false;
function update() {
  queued = false;
  if (!light.matches) { document.querySelectorAll('.on-dark').forEach(e => e.classList.remove('on-dark')); return; }
  document.querySelectorAll('.tool-btn, .searchbar').forEach(tint);
}
function schedule() { if (!queued) { queued = true; requestAnimationFrame(update); } }

addEventListener('scroll', schedule, { capture: true, passive: true });
addEventListener('resize', schedule);
addEventListener('load', schedule, true);   // a cover finished loading
light.addEventListener('change', schedule);
// Shelves slide by transform (no scroll event), so also look again a few times a second while the page is visible.
setInterval(() => { if (!document.hidden) schedule(); }, 600);
schedule();
