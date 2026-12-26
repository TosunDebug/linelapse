import { existsSync, readFileSync } from 'node:fs';
import { UserError } from './errors.js';

export const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'";

const player = (name) => new URL(`./player/${name}`, import.meta.url);
const PARTS = {
  file: ['index.html', 'font.css', 'player.css', 'common.js', 'player.js', 'hljs.min.js'],
  repo: ['map.html', 'font.css', 'player.css', 'common.js', 'map.js', 'map.css'],
};

const ESCAPES = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const script = (code) => `<script>${code.replace(/<\/(script)/gi, '<\\/$1')}</script>`;

export function assemble(template, { style, hljs, data, script: code }) {
  const json = JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => ESCAPES[c]);
  const parts = {
    STYLE: `<style>${style}</style>`,
    HLJS: script(hljs),
    DATA: script(`window.__LINELAPSE__=${json};`),
    SCRIPT: script(code),
  };
  // One pass with a function: inserted text is never rescanned and `$&` stays literal.
  return template
    .replace(/<!--(STYLE|HLJS|DATA|SCRIPT)-->/g, (_, key) => parts[key])
    .replace(/<head[^>]*>/i, (head) => (/http-equiv=["']Content-Security-Policy/i.test(template) ? head : `${head}<meta http-equiv="Content-Security-Policy" content="${CSP}">`));
}

export function renderHtml(data) {
  if (!renderHtml.ready()) throw new UserError('Player files are missing from this installation (src/player)');
  const repo = data.kind === 'repo';
  const [template, font, css, common, code, extra] = PARTS[repo ? 'repo' : 'file'].map((name) => readFileSync(player(name), 'utf8'));
  return assemble(template, {
    style: `${font}\n${css}\n${repo ? extra : ''}`,
    hljs: repo ? '' : extra,
    data,
    script: `${common}\n${code}`,
  });
}
renderHtml.ready = () => Object.values(PARTS).flat().every((name) => existsSync(player(name)));
