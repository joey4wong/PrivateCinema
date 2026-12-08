const $ = (id) => document.getElementById(id);
const grid = $('grid'), empty = $('empty'), search = $('search');
let entries = [];

function safeMediaUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try { const url = new URL(value, location.href); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}
function render() {
  const query = search.value.trim().toLocaleLowerCase();
  const shown = entries.filter(item => item.title.toLocaleLowerCase().includes(query));
  grid.replaceChildren();
  for (const item of shown) {
    const card = document.createElement('button'); card.className = 'card'; card.type = 'button';
    card.setAttribute('aria-label', `Play ${item.title}`);
    const poster = document.createElement('div'); poster.className = 'poster';
    if (item.poster) {
      const img = document.createElement('img'); img.src = item.poster; img.alt = ''; img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer'; img.onerror = () => { img.remove(); poster.append(fallback()); };
      poster.append(img);
    } else poster.append(fallback());
    const name = document.createElement('div'); name.className = 'card-title'; name.textContent = item.title;
    const sub = document.createElement('div'); sub.className = 'card-sub'; sub.textContent = item.subtitle || '';
    card.append(poster, name, sub); card.addEventListener('click', () => play(item)); grid.append(card);
  }
  $('count').textContent = `${entries.length} ${entries.length === 1 ? 'video' : 'videos'}`;
  $('status').textContent = query ? `${shown.length} found` : '';
  empty.hidden = shown.length > 0;
  empty.querySelector('h2').textContent = query ? 'No matching videos' : 'Your library is ready';
  empty.querySelector('p').textContent = query ? 'Try another search.' : 'No videos have been connected yet. This page contains no media or account information.';
}
function fallback() { const node = document.createElement('span'); node.className = 'poster-fallback'; node.setAttribute('aria-hidden','true'); node.textContent = '◈'; return node; }
function play(item) {
  $('playerTitle').textContent = item.title;
  $('overlay').hidden = false; document.body.style.overflow = 'hidden'; $('close').focus();
  const video = $('player'), url = safeMediaUrl(item.video);
  $('playerMessage').hidden = Boolean(url);
  if (url) { video.src = url; video.load(); video.play().catch(() => {}); }
  else $('playerMessage').textContent = 'No video source connected yet.';
}
function close() {
  const video = $('player'); video.pause(); video.removeAttribute('src'); video.load();
  $('overlay').hidden = true; document.body.style.overflow = '';
}
$('close').addEventListener('click', close);
$('overlay').addEventListener('click', event => { if (event.target === $('overlay')) close(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('overlay').hidden) close(); });
search.addEventListener('input', render);

try {
  const response = await fetch('./catalog.json', {cache:'no-store'});
  if (!response.ok) throw new Error('Catalog unavailable');
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('Catalog must be an array');
  entries = data.filter(item => item && typeof item.title === 'string' && item.title.trim()).map(item => ({
    title: item.title.trim(), subtitle: typeof item.subtitle === 'string' ? item.subtitle : '',
    poster: safeMediaUrl(item.poster), video: safeMediaUrl(item.video)
  }));
} catch (error) { $('status').textContent = 'Catalog unavailable'; console.error(error); }
if (new URLSearchParams(location.search).get('demo') === '1') {
  entries = [{title: 'Playback demo', subtitle: 'Sample video · no personal media', poster: '', video: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'}];
}
render();
