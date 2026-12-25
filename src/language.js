import { extname, basename } from 'node:path';

// highlight.js ids, limited to what its "common" build ships.
const EXTENSIONS = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  json: 'json', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml',
  css: 'css', scss: 'scss', less: 'less', md: 'markdown', yml: 'yaml', yaml: 'yaml',
  py: 'python', rb: 'ruby', php: 'php', java: 'java', kt: 'kotlin', swift: 'swift',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp',
  go: 'go', rs: 'rust', sh: 'bash', bash: 'bash', zsh: 'bash', sql: 'sql',
  lua: 'lua', pl: 'perl', r: 'r', m: 'objectivec', ini: 'ini', toml: 'ini',
  diff: 'diff', graphql: 'graphql', wat: 'wasm', vb: 'vbnet',
};

export function languageFor(path) {
  if (basename(path) === 'Makefile') return 'makefile';
  return EXTENSIONS[extname(path).slice(1).toLowerCase()] ?? null;
}
