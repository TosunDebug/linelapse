(() => {
'use strict';
const D = window.__LINELAPSE__;
const { clamp, span, el, PALETTE, theme, EARLIER, rank, dateOf, byline } = common;
const $ = id => document.getElementById(id);
const { commits, changes, files } = D;
const writers = commits.concat(D.sources);
const N = files.length, LAST = commits.length - 1;
const SPEEDS = [0.5, 1, 2, 4];
const RATE = clamp(LAST / 40, 1.4, 60);   // commits per second at 1×: a long history still takes about 40 seconds
const FONT = "'Commit Mono',ui-monospace,Menlo,Consolas,monospace";
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const view = $('view'), scrub = $('scrub'), tip = $('tip');
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const num = n => n.toLocaleString('en');

let p = 0, playing = false, speed = 1, shown = -1, picked = null;
let mode = writers.some(c => c.origin.kind === 'agent') ? 'origin' : 'author';

// ---------- who wrote it: every writer belongs to one group ----------
const ranked = rank(writers);
let groups = [], groupOf = [], older = 0;
function group() {
  const names = new Map();
  const id = (name, color) => { if (!names.has(name)) names.set(name, { name, color }); return [...names.keys()].indexOf(name); };
  // Agents are drawn first, so they always fill a block from the bottom.
  if (mode === 'origin') for (const c of writers) if (c.origin.kind === 'agent') id(c.origin.name, P => P.agent[[...names.keys()].indexOf(c.origin.name) % 3]);
  groupOf = writers.map(c => {
    if (mode === 'origin') return c.origin.kind === 'agent' ? id(c.origin.name) : id('No agent trace', P => P.base[0]);
    const r = ranked.indexOf(c.author);
    return r < PALETTE.light.authors.length ? id(c.author, P => P.authors[r]) : id('Others', P => P.other);
  });
  older = D.start.length ? id(EARLIER, P => P.other) : -1;
  groups = [...names.values()];
}

// ---------- state after a commit, built by replaying the changes ----------
// `by` counts the lines each group ever added to a file: which of them survive is only known in the line film.
let at = -2, size, by, touched, total, alive, heat;
function reset() {
  size = new Float64Array(N); by = new Float64Array(N * groups.length); touched = new Uint32Array(N);
  total = 0; alive = 0; at = -1;
  size.fill(-1);
  for (const [f, n] of D.start) { size[f] = n; by[f * groups.length + older] = n; total += n; alive++; }
}
function apply(c, G = groups.length) {
  for (const [f, added, , after, from] of changes[c]) {
    if (size[f] >= 0) { total -= size[f]; alive--; } else by.fill(0, f * G, f * G + G);
    size[f] = after ?? -1;
    if (after !== null) { total += after; alive++; }
    let rest = added;
    for (const [s, n] of from || []) { by[f * G + groupOf[commits.length + s]] += n; rest -= n; }
    by[f * G + groupOf[c]] += rest;
    touched[f]++;
  }
}
function goto(c, glow) {
  if (at < -1 || c < at) { reset(); glow = false; }
  while (at < c) {
    apply(++at);
    if (glow || at === c) for (const [f] of changes[at]) heat[f] = 1;
  }
}

// ---------- the tree of folders, and a treemap whose structure never changes ----------
// Rows are chosen once from the biggest size of every file. Only their proportions move, so nothing ever jumps.
const area = n => n < 0 ? 0 : Math.pow(n + 2, 0.62);
const root = { name: '', kids: new Map(), peak: 0 };
const peak = new Float64Array(N);
for (const [f, n] of D.start) peak[f] = area(n);
for (const list of changes) for (const [f, , , after] of list) if (after !== null) peak[f] = Math.max(peak[f], area(after));
files.forEach(({ path }, f) => {
  if (!peak[f]) return;
  let node = root;
  const parts = (D.dir && path.startsWith(D.dir + '/') ? path.slice(D.dir.length + 1) : path).split('/');
  parts.forEach((name, i) => {
    node.peak += peak[f];
    // Two entries of the film can end on the same path, so a file is keyed by its index.
    const key = i === parts.length - 1 ? f : name + '/';
    if (!node.kids.has(key)) node.kids.set(key, { name, kids: new Map(), peak: 0, file: key === f ? f : -1 });
    node = node.kids.get(key);
  });
  node.peak = peak[f];
});
(function flatten(node, depth) {
  node.depth = depth;
  while (node !== root && node.kids.size === 1 && [...node.kids.values()][0].file < 0) {
    const only = [...node.kids.values()][0];
    node.name += '/' + only.name; node.kids = only.kids;
  }
  node.kids = [...node.kids.values()].sort((a, b) => b.peak - a.peak);
  for (const kid of node.kids) flatten(kid, depth + 1);
})(root, 0);

const HEAD = 18;
const head = (node, w, h) => node.depth && node.depth < 3 ? HEAD * span(h, 34, 60) * span(w, 44, 70) : 0;
const pad = node => node.depth === 1 ? 2 : node.depth ? 1 : 0;
/** Squarified rows for this surface, from the peak sizes. */
function plan(node, w, h, rows = new Map()) {
  const list = [];
  let x = w, y = h, left = node.peak;
  for (let i = 0; i < node.kids.length;) {
    const short = Math.min(x, y), scale = x * y / left;
    let sum = 0, worst = Infinity, n = i;
    for (; n < node.kids.length; n++) {
      const s = sum + node.kids[n].peak, thick = s * scale / short;
      const bad = Math.max(thick * thick / (node.kids[i].peak * scale), node.kids[n].peak * scale / (thick * thick));
      const ratio = Math.max(bad, 1 / bad);
      if (ratio > worst) break;
      sum = s; worst = ratio;
    }
    const thick = short ? sum * scale / short : 0, across = x >= y;
    list.push({ across, kids: node.kids.slice(i, n) });
    for (const kid of node.kids.slice(i, n)) if (kid.file < 0) {
      const long = kid.peak / sum * short, W = across ? thick : long, H = across ? long : thick, q = pad(kid) * 2;
      plan(kid, Math.max(1, W - q), Math.max(1, H - q - head(kid, W, H)), rows);
    }
    if (across) x -= thick; else y -= thick;
    left -= sum; i = n;
  }
  return rows.set(node, list);
}
const now = new Float64Array(N);          // the size drawn, on its way to the real one
/** Place every live file and folder for the sizes in `now`. */
function place(surface) {
  const { rows, W, H } = surface, sum = new Map();
  (function add(node) {
    let s = 0;
    if (node.file >= 0) s = now[node.file]; else for (const kid of node.kids) s += add(kid);
    sum.set(node, s);
    return s;
  })(root);
  const boxes = [], folders = [];
  (function lay(node, x, y, w, h) {
    let left = sum.get(node);
    for (const row of rows.get(node)) {
      let s = 0;
      for (const kid of row.kids) s += sum.get(kid);
      if (s <= 0.01) continue;
      const thick = (row.across ? w : h) * Math.min(1, s / left);
      let k = row.across ? y : x;
      for (const kid of row.kids) {
        const share = sum.get(kid);
        if (share <= 0.01) continue;
        const long = (row.across ? h : w) * share / s;
        const X = row.across ? x : k, Y = row.across ? k : y, bw = row.across ? thick : long, bh = row.across ? long : thick;
        k += long;
        if (kid.file >= 0) boxes.push({ f: kid.file, name: kid.name, x: X, y: Y, w: bw, h: bh });
        else {
          const top = head(kid, bw, bh), q = Math.min(pad(kid), bw / 4, bh / 4);
          if (top > 8) folders.push({ name: kid.name, depth: kid.depth, x: X + q, y: Y + q, w: bw - q * 2, h: top });
          lay(kid, X + q, Y + q + top, Math.max(0, bw - q * 2), Math.max(0, bh - q * 2 - top));
        }
      }
      if (row.across) { x += thick; w = Math.max(0, w - thick); } else { y += thick; h = Math.max(0, h - thick); }
      left -= s;
    }
  })(root, 0, 0, W, H);
  return { boxes, folders };
}
const surface = (W, H) => ({ W, H, rows: plan(root, W, H) });

// ---------- drawing ----------
let rest = 0;                             // 0 while the film runs, 1 when it rests: then every block has its full color
const fit = (text, room) => text.length <= room ? text : room < 4 ? '' : text.slice(0, room - 1) + '…';
// Files of one folder often start alike (test_…), so a long name loses its extension first and then whole words from its start.
const nameFit = (name, room) => {
  const stem = name.replace(/(?!^)\.[^.]*$/, '');
  if (name.length <= room) return name;
  if (stem.length <= room) return stem;
  for (const m of stem.matchAll(/[_.-]+(?=[^_.-])/g)) {
    const tail = '…' + stem.slice(m.index + m[0].length);
    if (tail.length <= room && tail.length > 3) return tail;
  }
  return fit(stem, room);
};
function paint(g, { boxes, folders }, c) {
  const G = groups.length, last = c.colors.length;
  g.textBaseline = 'middle';
  for (const b of boxes) {
    const w = b.w > 3 ? b.w - 1 : b.w, h = b.h > 3 ? b.h - 1 : b.h, full = Math.max(rest, heat[b.f]);
    let sum = 0;
    for (let i = 0; i < last; i++) sum += by[b.f * G + i];
    g.globalAlpha = 0.34 + 0.66 * full;
    let y = b.y + h;
    if (!sum) { g.fillStyle = c.none; g.fillRect(b.x, b.y, w, h); }
    else for (let i = 0; i < last; i++) {
      const part = by[b.f * G + i] / sum * h;
      if (part <= 0) continue;
      g.fillStyle = c.colors[i];
      g.fillRect(b.x, y - part, w, part + (i ? 0.5 : 0));
      y -= part;
    }
    g.globalAlpha = 1;
    if (w > 46 && h > 17) {
      const px = w > 190 && h > 60 ? 14 : 11.5;
      g.font = `700 ${px}px ${FONT}`;
      g.fillStyle = full > 0.45 ? c.on : c.ink;
      g.fillText(nameFit(b.name, Math.floor((w - 11) / (px * 0.6))), b.x + 6, b.y + (px === 14 ? 14 : Math.min(h / 2, 11)) + 0.5);
    }
  }
  for (const d of folders) {
    g.globalAlpha = span(d.h, 8, HEAD);
    g.font = `${d.depth === 1 ? 700 : 400} 12.5px ${FONT}`;
    g.fillStyle = d.depth === 1 ? c.ink : c.soft;
    g.fillText(fit(d.name + '/', Math.floor((d.w - 6) / 7.5)), d.x + 3, d.y + d.h / 2 + 0.5);
  }
  g.globalAlpha = 1;
}
let ink = null;                           // resolved colors of the theme
const colors = () => ink ??= {
  colors: groups.map(g => g.color(PALETTE[theme()])), none: PALETTE[theme()].other,
  on: theme() === 'dark' ? '#121c24' : '#ffffff', ink: css('--ink'), soft: css('--soft'), ground: css('--ground'), cloth: css('--cloth'),
};

const map = $('map'), weave = $('weave'), over = $('over');
let screen = null, scene = { boxes: [], folders: [] }, TW = 0, TH = 0;
function fitCanvas(canvas, w, h) {
  const k = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  canvas.getContext('2d').setTransform(k, 0, 0, k, 0, 0);
}
function resize() {
  screen = surface(Math.max(1, view.clientWidth), Math.max(1, view.clientHeight));
  fitCanvas(map, screen.W, screen.H);
  const box = $('cloth').getBoundingClientRect();
  TW = box.width; TH = box.height;
  fitCanvas(weave, TW, TH); fitCanvas(over, TW, TH);
}
function draw() {
  const g = map.getContext('2d');
  scene = place(screen);
  g.clearRect(0, 0, screen.W, screen.H);
  paint(g, scene, colors());
  if (picked !== null) mark(g);
  const o = over.getContext('2d');
  o.clearRect(0, 0, TW, TH);
  needle(o, TW, TH);
}

// ---------- the timeline: one band per top folder, as thick as its lines ----------
let bands = [], tall = 1;
function weigh() {
  const G = groups.length, top = root.kids.slice(0, 14), of = new Int32Array(N).fill(top.length);
  top.forEach((node, i) => (function walk(n) { if (n.file >= 0) of[n.file] = i; else n.kids.forEach(walk); })(node));
  reset();
  const B = top.length + 1, sums = new Float64Array(B * G), dir = new Float64Array(B);
  // Lines of a file, shared between the groups the way its block on the map is.
  const add = (f, sign) => {
    if (size[f] <= 0) return;
    let s = 0;
    for (let i = 0; i < G; i++) s += by[f * G + i];
    dir[of[f]] += sign * size[f];
    if (s) for (let i = 0; i < G; i++) sums[of[f] * G + i] += sign * size[f] * by[f * G + i] / s;
  };
  for (let f = 0; f < N; f++) add(f, 1);
  bands = []; tall = 1;
  for (let c = 0; c <= LAST; c++) {
    const set = new Set(changes[c].map(x => x[0]));
    for (const f of set) add(f, -1);
    apply(c); at = c;
    for (const f of set) add(f, 1);
    bands.push({ sums: Float32Array.from(sums), total });
    tall = Math.max(tall, total);
  }
  at = -2;
}
function cloth(g, W, H, c) {
  const G = groups.length, B = bands[0].sums.length / G;
  g.fillStyle = c.cloth; g.fillRect(0, 0, W, H);
  const step = 0.5;
  for (let x = 0; x < W; x += step) {
    const { sums } = bands[Math.round(x / W * LAST)];
    let y = H;
    for (let b = 0; b < B; b++) {
      const from = y;
      for (let i = 0; i < G; i++) {
        const h = Math.max(0, sums[b * G + i]) / tall * H;
        if (h <= 0) continue;
        g.fillStyle = c.colors[i];
        g.fillRect(x, y - h, step + 0.3, h + 0.4);
        y -= h;
      }
      if (from - y > 4) { g.fillStyle = c.cloth; g.fillRect(x, y, step + 0.3, 1); }
    }
  }
}
function needle(g, W, H) {
  const c = colors(), x = clamp(LAST ? p / LAST * W : W / 2, 1, W - 1);
  g.globalAlpha = 0.72; g.fillStyle = c.cloth; g.fillRect(x, 0, W - x, H);
  g.globalAlpha = 1; g.fillStyle = c.ink; g.fillRect(x - 1, 0, 2, H);
}

// ---------- caption, legend, count ----------
let told = -1, toldAt = 0;
/** While many commits pass in a second, show the biggest one of the last moment long enough to read it. */
function tell(ci, time) {
  const c = $('count');
  c.textContent = `commit ${num(ci + 1)} of ${num(LAST + 1)}, ${num(alive)} files, ${num(total)} lines`;
  if (playing && RATE * speed > 2 && time - toldAt < 1100) return;
  let best = ci;
  if (playing) for (let i = Math.max(0, told + 1); i <= ci; i++) if (commits[i].added > commits[best].added) best = i;
  told = ci; toldAt = time;
  said = commits[best];
  $('subject').textContent = said.subject || '(no message)';
  $('subject').title = said.body || said.subject;
  byline($('meta'), said, D.remoteUrl);
  scrub.setAttribute('aria-valuetext', `${ci + 1} of ${LAST + 1}: ${commits[ci].subject}`);
  legend();
}
let said = commits[0];
function shares() {
  const sums = groups.map(() => 0);
  for (let f = 0; f < N; f++) if (size[f] >= 0) for (let i = 0; i < sums.length; i++) sums[i] += by[f * sums.length + i];
  const all = sums.reduce((a, b) => a + b, 0) || 1;
  return groups.map((g, i) => ({ name: g.name, color: colors().colors[i], share: sums[i] / all * 100 }))
    .filter(g => g.share > 0).sort((a, b) => b.share - a.share);
}
const percent = v => v < 1 ? '<1%' : `${Math.round(v)}%`;
function legend() {
  const box = $('legend'), list = shares();
  box.textContent = '';
  if (list.length) box.append(el('li', 'of', 'lines added by'));
  for (const g of list.slice(0, 5)) {
    const li = el('li', '', g.name + ' ');
    li.style.setProperty('--who', g.color);
    li.append(el('em', '', percent(g.share)));
    box.append(li);
  }
  if (list.length > 5) box.append(el('li', 'of', `and ${list.length - 5} more`));
}

// ---------- one file under the pointer ----------
function mark(g) {
  const b = scene.boxes.find(b => b.f === picked);
  if (!b) return pick(null);
  g.strokeStyle = colors().ink; g.lineWidth = 3;
  g.strokeRect(b.x + 1, b.y + 1, Math.max(2, b.w - 3), Math.max(2, b.h - 3));
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  const x = clamp(b.x, 0, Math.max(0, screen.W - tw)), y = b.y + b.h + 6 + th < screen.H ? b.y + b.h + 6 : b.y - th - 6 > 0 ? b.y - th - 6 : clamp(b.y + 24, 0, screen.H - th);
  tip.style.transform = `translate(${x}px,${y}px)`;
}
function pick(f) {
  if (f === picked) return;
  picked = f; tip.hidden = f === null; $('spoken').textContent = '';
  if (f !== null) describe();
}
function describe() {
  const G = groups.length, own = groups.map((g, i) => [g.name, by[picked * G + i]]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const all = own.reduce((s, x) => s + x[1], 0) || 1, n = touched[picked];
  tip.textContent = '';
  tip.append(el('strong', '', files[picked].path),
    el('span', '', `${num(size[picked])} line${size[picked] === 1 ? '' : 's'}, changed ${num(n)} time${n === 1 ? '' : 's'} so far`));
  if (own.length) tip.append(el('span', '', `added by ${own.slice(0, 3).map(([name, v]) => `${name} ${percent(v / all * 100)}`).join(', ')}`));
  if (D.live) tip.append(el('span', '', 'Click to replay it line by line'));
}
const hit = e => {
  const r = view.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  return scene.boxes.find(b => size[b.f] >= 0 && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)?.f ?? null;
};
function open(f) {
  if (!D.live || f === null) return;
  pause();
  history.replaceState(null, '', '#' + commits[Math.floor(p)].hash);
  location.href = `/file/${f}`;
}

// ---------- the clock ----------
let ticking = false, before = 0;
function wake() { if (!ticking) { ticking = true; before = performance.now(); requestAnimationFrame(tick); } }
function settle(dt) {
  let moving = false;
  const k = reduced.matches ? 1 : 1 - Math.exp(-dt / 170);
  for (let f = 0; f < N; f++) {
    const to = area(size[f]), d = to - now[f];
    if (Math.abs(d) > 0.02) { now[f] += d * k; moving = true; } else now[f] = to;
    if (heat[f] > 0) { heat[f] = Math.max(0, heat[f] - dt / 1100); moving = true; }
  }
  const to = playing ? 0 : 1;
  if (rest !== to) { rest = reduced.matches ? to : clamp(rest + Math.sign(to - rest) * dt / 700, 0, 1); moving = true; }
  return moving;
}
function show(time) {
  const ci = Math.floor(p);
  goto(ci, playing);
  if (ci !== shown || !playing && told !== ci) { shown = ci; tell(ci, time); if (picked !== null) size[picked] < 0 ? pick(null) : describe(); }
  if (+scrub.value !== ci) scrub.value = ci;
}
function tick(time) {
  const dt = clamp(time - before, 0, 100);
  before = time;
  if (playing) {
    p = Math.min(LAST, p + dt / 1000 * RATE * speed);
    if (p >= LAST) { playing = false; toldAt = 0; icon(); }
  }
  show(time);
  const moving = settle(dt);
  draw();
  if (film) film.frame();
  if (playing || moving || film) requestAnimationFrame(tick); else ticking = false;
}
function icon() {
  $('playicon').setAttribute('d', playing ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 3l12 7-12 7z');
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
}
function play() {
  if (!LAST) return;
  if (p >= LAST) { p = 0; now.fill(0); told = -1; }
  playing = true; toldAt = 0; icon(); wake();
}
function pause() { if (film) film.stop(); playing = false; p = Math.floor(p); toldAt = 0; told = -1; icon(); wake(); }
function jump(c) { p = clamp(c, 0, LAST); pause(); }

// ---------- save the film as a video, drawn off screen at a fixed size ----------
let film = null;
const TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
const type = window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && TYPES.find(t => MediaRecorder.isTypeSupported(t));
$('video').hidden = !type || !LAST;
function record() {
  const W = 1280, H = 720, M = 28, mapTop = 62, mapH = 452, lineTop = 600, lineH = 84;
  const canvas = el('canvas'), strip = el('canvas'), g = canvas.getContext('2d');
  canvas.width = strip.width = W; canvas.height = H; strip.height = lineH;
  const inner = W - M * 2, stage = surface(inner, mapH), c = colors();
  cloth(strip.getContext('2d'), inner, lineH, c);
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 8e6 });
  const chunks = [], keep = speed;
  let end = 0, cancelled = false;
  const text = (s, x, y, font, color, room) => { g.font = `${font} ${FONT}`; g.fillStyle = color; const w = parseFloat(font.split(' ')[1]) * 0.6; g.fillText(fit(s, Math.floor(room / w)), x, y); };
  const hidden = () => { if (recorder.state !== 'inactive') document.hidden ? recorder.pause() : recorder.resume(); };
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onstop = () => {
    document.removeEventListener('visibilitychange', hidden);
    if (cancelled) return;
    const url = URL.createObjectURL(new Blob(chunks, { type })), a = el('a');
    a.href = url; a.download = `${D.repo}-linelapse.${type.includes('mp4') ? 'mp4' : 'webm'}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const finish = () => { film = null; setSpeed(keep); $('video').textContent = 'Save video'; if (recorder.state !== 'inactive') recorder.stop(); };
  film = {
    stop() { cancelled = true; finish(); },
    frame() {
      g.fillStyle = c.ground; g.fillRect(0, 0, W, H);
      g.textBaseline = 'middle';
      text(D.dir ? `${D.repo}/${D.dir}` : D.repo, M, 32, '700 22px', c.ink, 700);
      const date = dateOf(said);
      g.textAlign = 'right'; text(date, W - M, 32, '400 18px', c.soft, 400); g.textAlign = 'left';
      g.save(); g.translate(M, mapTop); paint(g, place(stage), c); g.restore();
      text(said.subject || '(no message)', M, mapTop + mapH + 25, '700 21px', c.ink, inner);
      text(`${said.author}${said.origin.kind === 'agent' ? ` with ${said.origin.name}` : ''}`, M, mapTop + mapH + 54, '400 15px', said.origin.kind === 'agent' ? c.colors[0] : c.soft, 560);
      let x = W - M;
      g.textAlign = 'right';
      for (const s of shares().slice(0, 3).reverse()) {
        const label = `${s.name} ${percent(s.share)}`;
        text(label, x, mapTop + mapH + 54, '700 15px', c.ink, 400);
        x -= label.length * 9 + 12;
        g.fillStyle = s.color; g.fillRect(x, mapTop + mapH + 46, 6, 16); x -= 22;
      }
      g.textAlign = 'left';
      g.drawImage(strip, 0, 0, inner, lineH, M, lineTop, inner, lineH);
      g.save(); g.translate(M, lineTop); needle(g, inner, lineH); g.restore();
      $('video').textContent = `Stop, ${Math.round(p / LAST * 100)}%`;
      if (!playing) { end ||= performance.now(); if (performance.now() - end > 2600) finish(); }
    },
  };
  document.addEventListener('visibilitychange', hidden);
  p = LAST; play();
  setSpeed(clamp(LAST / RATE / 24, 0.5, 4));  // about 24 seconds, whatever the length of the history
  recorder.start(1000);
}
$('video').onclick = () => film ? film.stop() : record();

// ---------- events ----------
view.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { pick(hit(e)); if (!ticking) draw(); } });
// A finger lifting also "leaves": only the mouse clears, so a tap stays picked for the second one.
view.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { pick(null); if (!ticking) draw(); } });
view.addEventListener('click', e => {
  const f = hit(e), touch = e.pointerType && e.pointerType !== 'mouse';
  if (!touch || f === picked) return open(f);
  pick(f); if (!ticking) draw();          // a first touch shows the file, a second one opens it
});
view.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Enter' && picked !== null) { e.preventDefault(); return open(picked); }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  if (playing && !film) pause();        // picking a file does not spoil a recording
  const list = scene.boxes.map(b => b.f).filter(f => size[f] >= 0).sort((a, b) => size[b] - size[a]), i = list.indexOf(picked);
  if (list.length) pick(list[clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, list.length - 1)]);
  // Only a keyboard pick is read out; the pointer would chatter.
  if (picked !== null) $('spoken').textContent = [...tip.children].map(c => c.textContent).join('. ');
  draw();
});
$('play').onclick = () => { if (film) film.stop(); playing ? pause() : play(); };
$('prev').onclick = () => jump(Math.floor(p) - 1);
$('next').onclick = () => jump(Math.floor(p) + 1);
const setSpeed = s => { speed = s; const n = +s.toFixed(1); $('speed').textContent = n + '×'; $('speed').setAttribute('aria-label', `Playback speed ${n}`); };
$('speed').onclick = () => { if (!film) setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]); };
scrub.max = LAST;
scrub.addEventListener('input', () => jump(+scrub.value));
for (const r of document.querySelectorAll('[name=mode]')) {
  r.checked = r.value === mode;
  r.onchange = () => { if (film) film.stop(); mode = r.value; regroup(); };
}
function regroup() {
  group(); ink = null; weigh();
  cloth(weave.getContext('2d'), TW, TH, colors());
  const glow = heat; heat = new Float32Array(N);
  goto(Math.floor(p)); heat = glow;
  shown = told = -1; toldAt = 0; wake();
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $('theme').textContent = t === 'dark' ? 'Light' : 'Dark';
  ink = null;
}
$('theme').onclick = () => {
  if (film) film.stop();
  setTheme(theme() === 'dark' ? 'light' : 'dark');
  cloth(weave.getContext('2d'), TW, TH, colors()); legend(); wake();
};
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const onButton = e.target.closest('button,a'), onInput = e.target.matches('input');
  const act = {
    ' ': () => !onButton && !(onInput && e.target.type === 'radio') && ($('play').click(), true),
    ArrowLeft: () => !onInput && ($('prev').click(), true),
    ArrowRight: () => !onInput && ($('next').click(), true),
    Home: () => !onInput && (jump(0), true),
    End: () => !onInput && (jump(LAST), true),
    Escape: () => picked !== null && (pick(null), wake(), true),
  }[e.key];
  if (act && act()) e.preventDefault();
});
addEventListener('resize', () => { resize(); cloth(weave.getContext('2d'), TW, TH, colors()); wake(); });

// ---------- start ----------
const title = D.dir ? `${D.repo}/${D.dir}` : D.repo;
$('file').textContent = title;
$('file').title = title;
document.title = `${title} · linelapse`;
$('note').textContent = [D.truncated && `last ${num(LAST + 1)} commits only`, D.skipped.binary && `${num(D.skipped.binary)} binary files left out`].filter(Boolean).join(', ');
view.classList.toggle('live', !!D.live);
setTheme(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
heat = new Float32Array(N);
resize();
const wanted = commits.findIndex(c => location.hash.length > 4 && c.hash.startsWith(location.hash.slice(1)));
if (wanted >= 0) p = wanted; else if (reduced.matches) p = LAST;
regroup(); icon();
if (wanted < 0 && !reduced.matches) play();
document.fonts?.ready.then(wake);
window.linelapse = { seek(c) { jump(c); goto(Math.floor(p)); for (let f = 0; f < N; f++) now[f] = area(size[f]); heat.fill(0); rest = 1; show(performance.now()); draw(); }, play, pause, last: LAST };
})();
