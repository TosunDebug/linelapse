(() => {
'use strict';
const D = window.__LINELAPSE__;
const $ = id => document.getElementById(id);
const { commits, lines, frames } = D;
const LAST = frames.length - 1;
// A line that came in through a merge was written by a commit that is not a frame of the film.
// Writers are the film's commits followed by those side commits.
const writers = commits.concat(D.sources || []);
const writerOf = id => lines[id].src == null ? lines[id].born : commits.length + lines[id].src;
const arrived = commits.map((_, i) => i);
for (const l of lines) if (l.src != null) arrived[commits.length + l.src] ??= l.born;
const ROW = 22;
const SPEEDS = [0.5, 1, 2, 4, 8];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const view = $('view'), sheet = $('sheet'), scrub = $('scrub');
let p = 0;              // position in commits; the fraction is progress of the move to the next one
let playing = false, clock = 0, speed = 1;
let glide = null;       // one-step animation started by the user
let follow = true, selected = null, shown = -1;
let mode = writers.some(c => c.origin.kind === 'agent') ? 'origin' : 'author';

// ---------- colors ----------
const PALETTE = {
  light: { agent: ['#d83c14', '#ea5a33', '#bd2f0b'], base: ['#2f6690', '#457ba4', '#24557b'],
    authors: ['#2f6690', '#c4560f', '#2f7d57', '#8a4a92', '#a07a00', '#b13a56', '#0a7f8c'], other: '#7b8a94', age: [[168, 190, 203], [19, 45, 66]] },
  dark: { agent: ['#ff7f55', '#ff9a78', '#ee673a'], base: ['#6ba4cc', '#86b7da', '#5590b9'],
    authors: ['#6ba4cc', '#f09a55', '#74c59a', '#c691d0', '#d9b544', '#ec8199', '#4fc0cc'], other: '#93a6b3', age: [[58, 82, 98], [214, 234, 246]] },
};
const byAuthor = new Map();
for (const c of writers) byAuthor.set(c.author, (byAuthor.get(c.author) || 0) + 1);
const ranked = [...byAuthor].sort((a, b) => b[1] - a[1]).map(a => a[0]);
const theme = () => document.documentElement.dataset.theme;

const authorColor = name => PALETTE[theme()].authors[ranked.indexOf(name)] || PALETTE[theme()].other;
// When older commits were left out, the first frame holds lines nobody can be named for.
const unknown = ci => D.truncated && ci === 0;
const EARLIER = 'Older than this film';
function groupOf(ci) {
  if (unknown(ci)) return EARLIER;
  const c = writers[ci];
  if (mode === 'origin') return c.origin.kind === 'agent' ? c.origin.name : 'No agent trace';
  if (mode === 'author') return ranked.indexOf(c.author) < PALETTE.light.authors.length ? c.author : 'Others';
  return null;
}
function colorOf(ci) {
  const P = PALETTE[theme()], c = writers[ci];
  if (unknown(ci) && mode !== 'age') return P.other;
  if (mode === 'origin') return P[c.origin.kind === 'agent' ? 'agent' : 'base'][ci % 3];
  if (mode === 'author') return tone(authorColor(c.author), [0, 0.14, -0.14][ci % 3]);
  const t = LAST ? arrived[ci] / LAST : 1;
  return `rgb(${P.age[0].map((v, i) => Math.round(v + (P.age[1][i] - v) * t)).join(',')})`;
}

// Neighboring commits get slightly different tones, so separate edits stay visible in the weave.
function tone(hex, k) {
  const to = k > 0 ? 255 : 0, a = Math.abs(k);
  return '#' + [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(v + (to - v) * a).toString(16).padStart(2, '0');
  }).join('');
}

// ---------- highlighted text, one entry per line ----------
const html = new Array(lines.length);
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function paint(fi) {
  const ids = frames[fi];
  if (ids.every(id => html[id] !== undefined)) return;
  const lang = window.hljs && D.language && hljs.getLanguage(D.language) && ids.length <= 4000 ? D.language : null;
  if (!lang) { for (const id of ids) html[id] ??= esc(lines[id].text); return; }
  const out = hljs.highlight(ids.map(id => lines[id].text).join('\n'), { language: lang, ignoreIllegals: true }).value;
  // A token can cross lines: close its spans at each line end and open them again on the next line.
  let open = [];
  out.split('\n').forEach((raw, i) => {
    const before = open.join('');
    for (const tag of raw.match(/<span[^>]*>|<\/span>/g) || []) tag[1] === '/' ? open.pop() : open.push(tag);
    if (i < ids.length) html[ids[i]] ??= before + raw + '</span>'.repeat(open.length);
  });
}

// ---------- row index per frame, two frames kept ----------
const cache = new Map();
function rowsOf(fi) {
  let m = cache.get(fi);
  if (!m) {
    m = new Map(frames[fi].map((id, i) => [id, i]));
    if (cache.size > 3) cache.delete(cache.keys().next().value);
    cache.set(fi, m);
  }
  return m;
}

// ---------- camera: where the code view should rest at each commit ----------
let cam = [];
function aim() {
  const h = view.clientHeight, vis = Math.max(1, Math.floor(h / ROW));
  cam = [0];
  for (let f = 1; f <= LAST; f++) {
    const ids = frames[f];
    let best = null, cur = null;
    for (let i = 0; i < ids.length; i++) {
      if (lines[ids[i]].born !== f) continue;
      if (cur && i - cur.end <= 3) { cur.end = i; cur.n++; } else cur = { start: i, end: i, n: 1 };
      if (!best || cur.n > best.n) best = cur;
    }
    if (!best) {
      const gone = frames[f - 1].findIndex(id => lines[id].died === f);
      best = gone < 0 ? null : { start: Math.min(gone, ids.length), end: Math.min(gone, ids.length) };
    }
    const max = Math.max(0, ids.length * ROW - h), prev = Math.min(cam[f - 1], max);
    if (!best) { cam.push(prev); continue; }
    const top = prev / ROW;
    if (best.start >= top + 1 && best.end <= top + vis - 2) { cam.push(prev); continue; }
    const size = best.end - best.start + 1;
    const want = size > vis - 4 ? best.start - 2 : best.start - (vis - size) / 2;
    cam.push(clamp(Math.round(want) * ROW, 0, max));
  }
}

// ---------- code view ----------
const pool = new Map();
function makeRow(id) {
  const r = el('div', 'row'), text = lines[id].text;
  r.append(el('span', 'hot'), el('i'), el('b'));
  const code = el('code');
  code.innerHTML = html[id] || ' ';
  const from = lines[id].from;
  // shortcut: the changed part is placed in ch units, so only plain ASCII without tabs gets a mark.
  if (from != null && /^[ -~]*$/.test(text)) {
    const old = lines[from].text;
    let a = 0, b = 0;
    while (a < text.length && text[a] === old[a]) a++;
    while (b < text.length - a && b < old.length - a && text[text.length - 1 - b] === old[old.length - 1 - b]) b++;
    while (text[a] === ' ') a++;
    if (text.length - a - b > 0) {
      const m = el('mark');
      m.style.left = a + 'ch';
      m.style.width = text.length - a - b + 'ch';
      code.prepend(m);
    }
  }
  r.append(code);
  r.dataset.id = id;
  sheet.append(r);
  const parts = { r, hot: r.children[0], num: r.children[1], mark: r.querySelector('mark'), id };
  pool.set(id, parts);
  return parts;
}

const heirs = new Map();
lines.forEach((l, i) => { if (l.from != null) heirs.set(l.from, i); });
let widest = 0;
for (const l of lines) widest = Math.max(widest, l.text.length);

function draw() {
  const i = Math.min(Math.floor(p), LAST), t = p - i;
  const A = frames[i], B = t > 0 ? frames[i + 1] : A;
  paint(i);
  if (t > 0) paint(i + 1);
  const rb = rowsOf(i + (t > 0 ? 1 : 0)), ra = rowsOf(i);
  const move = ease(span(t, 0.2, 0.7)), out = 1 - span(t, 0.05, 0.35), inn = span(t, 0.55, 0.95);
  const height = (A.length + (B.length - A.length) * move) * ROW;
  sheet.style.height = Math.max(height, view.clientHeight) + 'px';
  if (follow) {
    const to = t > 0 ? cam[i + 1] : cam[i];
    const top = Math.round(cam[i] + (to - cam[i]) * move);
    if (Math.abs(view.scrollTop - top) >= 1) { expected = top; view.scrollTop = top; }
  }
  const lo = view.scrollTop - ROW * 4, hi = view.scrollTop + view.clientHeight + ROW * 4;
  const seen = new Set();
  // A rewritten line fades over its old version, so the row is never empty.
  const swapOut = 1 - span(t, 0.4, 0.75), swapIn = span(t, 0.3, 0.65);
  const put = (id, y, alpha, n, fresh, dying) => {
    if (y < lo || y > hi || alpha <= 0) return;
    const q = pool.get(id) || makeRow(id);
    seen.add(id);
    q.r.style.transform = `translateY(${y.toFixed(2)}px)`;
    q.r.style.opacity = alpha;
    q.r.style.setProperty('--who', colorOf(writerOf(id)));
    q.r.classList.toggle('dying', dying);
    q.r.classList.toggle('sel', id === selected);
    q.num.textContent = n + 1;
    q.hot.style.opacity = fresh * 0.17;
    if (q.mark) q.mark.style.opacity = fresh * 0.3;
  };
  for (let n = 0; n < A.length; n++) {
    const id = A[n], fresh = lines[id].born === i && i > 0 ? 1 - span(t, 0, 0.3) : 0;
    const m = rb.get(id);
    if (m === undefined) {
      const heir = heirs.get(id), at = heir === undefined ? undefined : rb.get(heir);
      if (at === undefined) put(id, n * ROW, out, n, 0, t > 0);
      else put(id, (n + (at - n) * move) * ROW, swapOut, n, 0, false);
    }
    else put(id, (n + (m - n) * move) * ROW, 1, move < 0.5 ? n : m, fresh, false);
  }
  if (t > 0) for (let n = 0; n < B.length; n++) {
    const id = B[n], from = ra.get(lines[id].from);
    if (ra.has(id)) continue;
    if (from === undefined) put(id, n * ROW, inn, n, inn, false);
    else put(id, (from + (n - from) * move) * ROW, swapIn, n, swapIn, false);
  }
  for (const [id, q] of pool) if (!seen.has(id)) { q.r.remove(); pool.delete(id); }

  const now = Math.min(LAST, Math.round(p + 0.05));
  if (now !== shown) { shown = now; tell(now); }
  if (+scrub.value !== now) scrub.value = now;
  drawOver();
}

// ---------- caption and legend ----------
const dateOf = c => new Date(c.date).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
function tell(ci) {
  const c = commits[ci], meta = $('meta');
  $('subject').textContent = c.subject || '(no message)';
  $('subject').title = c.body || c.subject;
  meta.textContent = '';
  if (c.origin.kind === 'agent') {
    const by = el('span', 'by', `with ${c.origin.name}`);
    by.title = `Found in: ${c.origin.evidence}`;
    meta.append(el('strong', '', c.author), ' ', by);
  } else meta.append(el('strong', '', c.author));
  meta.append(`, ${dateOf(c)}, +${c.added} −${c.removed}, `);
  meta.append(link(c.short, D.remoteUrl && `${D.remoteUrl}/commit/${c.hash}`));
  if (c.pr && D.remoteUrl && /^https:\/\/github\.com\//.test(D.remoteUrl)) meta.append(', ', link(`#${c.pr}`, `${D.remoteUrl}/pull/${c.pr}`));
  if (c.path !== D.file) meta.append(`, then named ${c.path}`);
  scrub.setAttribute('aria-valuetext', `${ci + 1} of ${LAST + 1}: ${c.subject}`);
  $('count').textContent = `commit ${ci + 1} of ${LAST + 1}, ${frames[ci].length} lines`;
  legend(ci);
}
function link(text, href) {
  if (!href || !/^https:\/\//.test(href)) return document.createTextNode(text);
  const a = el('a', '', text);
  a.href = href; a.target = '_blank'; a.rel = 'noreferrer';
  return a;
}
function legend(ci) {
  const box = $('legend'), ids = frames[ci];
  box.textContent = '';
  const add = (name, color, share) => {
    const li = el('li', '', name + ' ');
    li.style.setProperty('--who', color);
    if (share != null) li.append(el('em', '', share));
    box.append(li);
  };
  if (mode === 'age') { add('oldest commit', colorOf(0)); if (LAST) add('newest commit', colorOf(LAST)); return; }
  const sum = new Map();
  for (const id of ids) {
    const w = writerOf(id), g = groupOf(w), s = sum.get(g) || { n: 0, ci: w };
    s.n++; sum.set(g, s);
  }
  const list = [...sum].sort((a, b) => b[1].n - a[1].n);
  for (const [g, s] of list.slice(0, 5)) {
    const pc = s.n / ids.length * 100;
    const flat = g === EARLIER ? PALETTE[theme()].other : mode === 'origin' ? PALETTE[theme()][writers[s.ci].origin.kind === 'agent' ? 'agent' : 'base'][0] : authorColor(writers[s.ci].author);
    add(g, flat, pc < 1 ? '<1%' : Math.round(pc) + '%');
  }
  if (list.length > 5) add(`and ${list.length - 5} more`, 'transparent');
}

// ---------- the weave: every commit is a column, every line a thread ----------
const weave = $('weave'), over = $('over');
let W = 0, H = 0, tall = 1;
for (const f of frames) tall = Math.max(tall, f.length);
const X = c => LAST ? c / LAST * W : W / 2;
const Y = n => n / tall * H;
function size() {
  const box = $('cloth').getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2);
  W = box.width; H = box.height;
  for (const c of [weave, over]) {
    c.width = Math.round(W * k); c.height = Math.round(H * k);
    c.getContext('2d').setTransform(k, 0, 0, k, 0, 0);
  }
}
function drawWeave() {
  const g = weave.getContext('2d');
  g.clearRect(0, 0, W, H);
  const colors = writers.map((_, i) => colorOf(i));
  if (!LAST) {
    g.fillStyle = colors[0]; g.fillRect(0, 0, W, Y(frames[0].length));
    return;
  }
  for (let f = 0; f < LAST; f++) {
    const x0 = X(f), x1 = X(f + 1), A = frames[f], B = frames[f + 1], at = rowsOf(f + 1);
    const mid = x0 + (x1 - x0) * 0.5;
    const band = (a0, a1, b0, b1, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x0, Y(a0));
      g.bezierCurveTo(mid, Y(a0), mid, Y(b0), x1 + 0.4, Y(b0));
      g.lineTo(x1 + 0.4, Y(b1));
      g.bezierCurveTo(mid, Y(b1), mid, Y(a1), x0, Y(a1));
      g.fill();
    };
    for (let n = 0; n < A.length;) {
      const by = writerOf(A[n]), m = at.get(A[n]);
      let e = n + 1;
      while (e < A.length && writerOf(A[e]) === by && at.get(A[e]) === (m === undefined ? undefined : m + e - n)) e++;
      if (m !== undefined) band(n, e, m, m + e - n, colors[by]);
      else band(n, e, ...(q => [q, q])(anchor(A, n, at)), colors[by]);
      n = e;
    }
    const old = rowsOf(f);
    for (let n = 0; n < B.length;) {
      if (old.has(B[n])) { n++; continue; }
      let e = n + 1;
      const by = writerOf(B[n]);
      while (e < B.length && !old.has(B[e]) && writerOf(B[e]) === by) e++;
      const q = anchor(B, n, old);
      band(q, q, n, e, colors[by]);
      n = e;
    }
    grain(g, f, at);
  }
}
// Short and blank lines let the ground through, which gives the cloth the outline of the real code.
function grain(g, f, at) {
  const x0 = X(f), x1 = X(f + 1), mid = (x0 + x1) / 2, A = frames[f];
  g.lineWidth = Math.max(H / tall, 0.6);
  g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--cloth');
  let last = -1;
  for (let n = 0; n < A.length; n++) {
    const m = at.get(A[n]), y = Y(n + 0.5), px = Math.floor(y * 1.5);
    if (m === undefined || px === last) continue;
    last = px;
    g.globalAlpha = lines[A[n]].text.trim() ? 0.3 * (1 - Math.min(lines[A[n]].text.trim().length, 70) / 70) : 0.55;
    g.beginPath(); g.moveTo(x0, y); g.bezierCurveTo(mid, y, mid, Y(m + 0.5), x1, Y(m + 0.5)); g.stroke();
  }
  g.globalAlpha = 1;
}
// Where a block that exists on one side only closes to a point on the other side.
function anchor(ids, n, other) {
  for (let i = n - 1; i >= 0; i--) { const r = other.get(ids[i]); if (r !== undefined) return r + 1; }
  return 0;
}
function drawOver() {
  const g = over.getContext('2d'), css = getComputedStyle(document.documentElement);
  const ink = css.getPropertyValue('--ink'), x = clamp(X(p), 1, W - 1);
  g.clearRect(0, 0, W, H);
  if (LAST) {
    g.globalAlpha = 0.72; g.fillStyle = css.getPropertyValue('--cloth');
    g.fillRect(x, 0, W - x, H);
  }
  g.globalAlpha = 1;
  if (selected != null) thread(g, ink);
  g.fillStyle = ink;
  g.fillRect(x - 1, 0, 2, H);
  const a = Y(view.scrollTop / ROW), b = Y(Math.min((view.scrollTop + view.clientHeight) / ROW, tall));
  g.fillRect(x - 4, a, 8, Math.max(4, b - a));
}
function thread(g, ink) {
  g.beginPath();
  for (const id of chain(selected)) {
    const l = lines[id], end = l.died ?? LAST + 1;
    for (let f = l.born; f < end; f++) {
      const y = Y(rowIn(f, id) + 0.5);
      f === l.born && l.from == null ? g.moveTo(X(f), y) : g.lineTo(X(f), y);
    }
  }
  g.lineJoin = 'round';
  g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--sheet'); g.lineWidth = 5; g.stroke();
  g.strokeStyle = ink; g.lineWidth = 2; g.stroke();
}
let threadRows = new Map();
const rowIn = (f, id) => {
  const k = f + ':' + id;
  if (!threadRows.has(k)) threadRows.set(k, frames[f].indexOf(id));
  return threadRows.get(k);
};

// ---------- one line's life ----------
function chain(id) {
  const first = [];
  for (let c = id; c != null; c = lines[c].from) first.unshift(c);
  for (let next = heirs.get(id); next !== undefined; next = heirs.get(next)) first.push(next);
  return first;
}

function select(id) {
  selected = id; threadRows = new Map();
  const bio = $('bio'), wasOpen = !bio.hidden;
  bio.hidden = id == null;
  bio.textContent = '';
  if (id != null) {
    const all = chain(id), end = lines[all[all.length - 1]].died;
    const x = el('button', 'x', 'Close');
    x.type = 'button'; x.onclick = () => { select(null); view.focus(); };
    bio.append(x, el('h2', '', all.length === 1 ? (unknown(lines[id].born) ? 'Not edited in this film' : 'Written once, never edited') : `Edited ${all.length - 1} time${all.length > 2 ? 's' : ''}`));
    const ol = el('ol');
    for (const v of all) ol.append(entry(lines[v].born, writerOf(v), lines[v].text, all.indexOf(v) ? 'changed by' : unknown(lines[v].born) ? null : 'written by'));
    if (end != null) ol.append(entry(end, end, null, 'removed by'));
    bio.append(ol);
  }
  if (wasOpen === bio.hidden) { aim(); size(); drawWeave(); }
  draw();
}
function entry(ci, by, text, verb) {
  const c = writers[by], li = el('li'), b = el('button');
  li.style.setProperty('--who', colorOf(by));
  b.type = 'button';
  b.append(el('span', 's', c.subject), el('span', 'm', verb === null ? `already there before ${dateOf(c)}` : `${verb} ${c.author}${c.origin.kind === 'agent' ? ' with ' + c.origin.name : ''}, ${dateOf(c)}`));
  if (by !== ci) b.append(el('span', 'm', `arrived with ${commits[ci].short}, ${commits[ci].subject}`));
  b.onclick = () => { pause(); jump(ci); };
  li.append(b);
  if (text != null) li.append(el('pre', '', text.trim() || '(blank line)'));
  return li;
}

// ---------- transport ----------
function icon() {
  $('playicon').setAttribute('d', playing ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 3l12 7-12 7z');
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
}
function play() {
  if (!LAST) return;
  if (p >= LAST) p = 0;
  p = Math.floor(p); clock = 0; glide = null; playing = true;
  setFollow(true); icon(); wake();
}
function pause() { playing = false; glide = null; p = Math.round(p); icon(); }
function jump(i) { glide = null; p = clamp(i, 0, LAST); clock = 0; setFollow(true); draw(); }
function step(d) {
  const from = Math.round(p), to = clamp(from + d, 0, LAST);
  pause();
  if (to === from || reduced.matches) return jump(to);
  p = from; setFollow(true); glide = { from, to, t: 0 }; wake();
}
function setFollow(on) { follow = on; $('follow').hidden = on; }

let ticking = false, before = 0;
function wake() { if (!ticking) { ticking = true; before = performance.now(); requestAnimationFrame(tick); } }
function tick(now) {
  const dt = clamp(now - before, 0, 100); // the first frame's timestamp can be older than wake()
  before = now;
  if (playing) {
    clock += dt * speed / 1700;
    if (clock >= 1) { p = Math.min(LAST, Math.floor(p + 1e-6) + 1); clock = 0; }
    const t = reduced.matches ? 0 : span(clock, 0.35, 1);
    p = Math.min(LAST, Math.floor(p + 1e-6) + Math.min(t, 0.9999));
    if (p >= LAST) { p = LAST; playing = false; icon(); }
  } else if (glide) {
    glide.t = Math.min(1, glide.t + dt / 620);
    p = glide.from + (glide.to - glide.from) * glide.t;
    if (glide.t === 1) { p = glide.to; glide = null; }
  }
  draw();
  if (playing || glide) requestAnimationFrame(tick); else ticking = false;
}

// ---------- events ----------
let expected = -1;
view.addEventListener('scroll', () => {
  if (follow && Math.abs(view.scrollTop - expected) > 2 && Math.abs(view.scrollTop - cam[Math.round(p)]) > 2) setFollow(false);
  if (!ticking) draw();
}, { passive: true });
$('follow').onclick = () => { setFollow(true); draw(); };
sheet.addEventListener('click', e => {
  const r = e.target.closest('.row');
  if (!r || String(getSelection())) return;
  if (playing) pause();
  select(+r.dataset.id === selected ? null : +r.dataset.id);
});
$('play').onclick = () => playing ? (pause(), draw()) : play();
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
const showSpeed = () => { $('speed').textContent = speed + '×'; $('speed').setAttribute('aria-label', `Playback speed ${speed}`); };
const setSpeed = s => { speed = s; showSpeed(); };
$('speed').onclick = () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]);
scrub.max = LAST;
scrub.addEventListener('input', () => { const v = +scrub.value; pause(); jump(v); });
for (const r of document.querySelectorAll('[name=mode]')) {
  r.checked = r.value === mode;
  r.onchange = () => { mode = r.value; recolor(); };
}
function recolor() { drawWeave(); shown = -1; if (selected != null) select(selected); else draw(); }
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $('theme').textContent = t === 'dark' ? 'Light' : 'Dark';
}
$('theme').onclick = () => { setTheme(theme() === 'dark' ? 'light' : 'dark'); recolor(); };
// Rows come and go while scrolling, so the code view itself takes the keys and moves the selection.
view.addEventListener('keydown', e => {
  const ids = frames[Math.round(p)], up = e.key === 'ArrowUp', now = ids.indexOf(selected);
  if (e.ctrlKey || e.metaKey || e.altKey || !ids.length) return;
  let to;
  if (e.key === 'Enter' && now < 0) {
    const top = Math.ceil(view.scrollTop / ROW), end = top + Math.floor(view.clientHeight / ROW);
    to = ids.findIndex((id, i) => i >= top && i < end && lines[id].born === Math.round(p));
    if (to < 0) to = Math.min(top, ids.length - 1);
  } else if ((up || e.key === 'ArrowDown') && now >= 0) to = clamp(now + (up ? -1 : 1), 0, ids.length - 1);
  else return;
  e.preventDefault();
  if (playing) pause();
  select(ids[to]);
  const y = to * ROW;
  if (y < view.scrollTop || y + ROW * 2 > view.scrollTop + view.clientHeight) { setFollow(false); view.scrollTop = y - view.clientHeight / 2; }
});
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const onButton = e.target.closest('button,a'), onInput = e.target.matches('input');
  const act = {
    ' ': () => !onButton && !(onInput && e.target.type === 'radio') && ($('play').click(), true),
    ArrowLeft: () => !onInput && (step(-1), true),
    ArrowRight: () => !onInput && (step(1), true),
    Home: () => !onInput && (pause(), jump(0), true),
    End: () => !onInput && (pause(), jump(LAST), true),
    Escape: () => selected != null && (select(null), view.focus(), true),
  }[e.key];
  if (act && act()) e.preventDefault();
});
addEventListener('resize', () => { aim(); size(); drawWeave(); draw(); });

// ---------- start ----------
const h1 = $('file'), cut = D.file.lastIndexOf('/') + 1;
h1.append(el('span', '', D.file.slice(0, cut)), D.file.slice(cut));
h1.title = `${D.repo}: ${D.file}`;
document.title = `${D.file} · linelapse`;
$('note').textContent = D.truncated ? `${D.repo}, last ${LAST + 1} commits only` : D.repo;
setTheme(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
// Long histories start faster, so a first viewing stays near a minute.
setSpeed(SPEEDS.find(s => s >= 1 && LAST * 1.7 / s <= 75) || 8);
sheet.style.minWidth = `calc(${Math.min(widest, 2000)}ch + 130px)`;
aim(); size(); drawWeave();
const wanted = commits.findIndex(c => location.hash.length > 4 && c.hash.startsWith(location.hash.slice(1)));
if (wanted >= 0) jump(wanted);
else { draw(); if (!reduced.matches) play(); }
icon();
document.fonts?.ready.then(draw);
window.linelapse = { seek(v) { playing = false; glide = null; p = clamp(v, 0, LAST); setFollow(true); icon(); draw(); }, play, pause, select, last: LAST };
})();
