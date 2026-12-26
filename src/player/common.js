// Shared by the line film (player.js) and the repository film (map.js).
const common = (() => {
'use strict';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const PALETTE = {
  light: { agent: ['#d83c14', '#ea5a33', '#bd2f0b'], base: ['#2f6690', '#457ba4', '#24557b'],
    authors: ['#2f6690', '#c4560f', '#2f7d57', '#8a4a92', '#a07a00', '#b13a56', '#0a7f8c'], other: '#7b8a94', age: [[168, 190, 203], [19, 45, 66]] },
  dark: { agent: ['#ff7f55', '#ff9a78', '#ee673a'], base: ['#6ba4cc', '#86b7da', '#5590b9'],
    authors: ['#6ba4cc', '#f09a55', '#74c59a', '#c691d0', '#d9b544', '#ec8199', '#4fc0cc'], other: '#93a6b3', age: [[58, 82, 98], [214, 234, 246]] },
};
const theme = () => document.documentElement.dataset.theme;
const EARLIER = 'Older than this film';
/** Author names, the one with the most commits first. */
function rank(writers) {
  const count = new Map();
  for (const c of writers) count.set(c.author, (count.get(c.author) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(a => a[0]);
}
const dateOf = c => new Date(c.date).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
function link(text, href) {
  if (!href || !/^https:\/\//.test(href)) return document.createTextNode(text);
  const a = el('a', '', text);
  a.href = href; a.target = '_blank'; a.rel = 'noreferrer';
  return a;
}
/** "Author with Agent, date, +n −n, hash, #pr" */
function byline(meta, c, remoteUrl) {
  meta.textContent = '';
  meta.append(el('strong', '', c.author));
  if (c.origin.kind === 'agent') {
    const by = el('span', 'by', `with ${c.origin.name}`);
    by.title = `Found in: ${c.origin.evidence}`;
    meta.append(' ', by);
  }
  meta.append(`, ${dateOf(c)}, +${c.added} −${c.removed}, `);
  meta.append(link(c.short, remoteUrl && `${remoteUrl}/commit/${c.hash}`));
  if (c.pr && remoteUrl && /^https:\/\/github\.com\//.test(remoteUrl)) meta.append(', ', link(`#${c.pr}`, `${remoteUrl}/pull/${c.pr}`));
}
return { clamp, span, el, PALETTE, theme, EARLIER, rank, dateOf, link, byline };
})();
