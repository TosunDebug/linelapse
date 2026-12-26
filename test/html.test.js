import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { runInNewContext } from 'node:vm';
import { renderHtml, assemble, CSP } from '../src/html.js';
import { startServer } from '../src/server.js';
import { normalizeRemote, repoName } from '../src/git.js';

const template = '<html><head></head><body><!--STYLE--><!--HLJS--><!--DATA--><!--SCRIPT--></body></html>';

test('data survives </script>, $-patterns and line separators', () => {
  const data = { text: '</script><!--SCRIPT--> $& $1 \u2028\u2029 <!-- & >' };
  const html = assemble(template, { style: 's{}', hljs: 'var h="$&</script>";', data, script: 'go()' });
  assert.equal(html.match(/<\/script>/g).length, 3);
  const json = html.match(/<script>(window\.__LINELAPSE__=[\s\S]*?)<\/script>/)[1];
  assert.doesNotMatch(json, /[<>&\u2028\u2029]/);
  const window = {};
  runInNewContext(json, { window });
  assert.equal(window.__LINELAPSE__.text, data.text);
  assert.ok(html.includes(`<head><meta http-equiv="Content-Security-Policy" content="${CSP}">`));
  assert.match(CSP, /font-src data:/);
});

test('renderHtml fills every placeholder of the shipped player', { skip: !renderHtml.ready() }, () => {
  const html = renderHtml({ version: 1 });
  assert.doesNotMatch(html, /<!--(STYLE|HLJS|DATA|SCRIPT)-->/);
});

test('remote URLs lose credentials and unknown hosts are dropped', () => {
  assert.equal(normalizeRemote('git@github.com:o/r.git'), 'https://github.com/o/r');
  assert.equal(normalizeRemote('ssh://git@gitlab.com:22/g/s/r.git'), 'https://gitlab.com/g/s/r');
  assert.equal(normalizeRemote('https://u:p@bitbucket.org/o/r/?x=1'), 'https://bitbucket.org/o/r');
  assert.equal(normalizeRemote('https://u:p@git.corp.example/o/r'), null);
  assert.equal(normalizeRemote('C:\\repos\\r'), null);
});

test('repo name is the last path segment, never a host or credential', () => {
  assert.equal(repoName('git@github.com:o/r.git\n'), 'r');
  assert.equal(repoName('https://u:p@git.corp.example/g/proj/?x=1'), 'proj');
  assert.equal(repoName('C:\\repos\\thing\\.git'), 'thing');
  assert.equal(repoName('https://u:p@host.example'), null);
  assert.equal(repoName(''), null);
});

test('server answers only GET / for a local Host', async (t) => {
  const { server, url } = await startServer('<p>hi</p>');
  t.after(() => server.close());
  const { port, hostname } = new URL(url);
  assert.equal(hostname, '127.0.0.1');
  const get = (path, host, method = 'GET') => new Promise((resolve, reject) => {
    request({ host: hostname, port, path, method, headers: { host }, agent: false }, (res) => {
      res.resume();
      resolve(res);
    }).on('error', reject).end();
  });
  const ok = await get('/', `127.0.0.1:${port}`);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['content-security-policy'], CSP);
  assert.equal((await get('/', `localhost:${port}`)).statusCode, 200);
  assert.equal((await get('/', `evil.example:${port}`)).statusCode, 403);
  assert.equal((await get('/', '127.0.0.1.evil.example')).statusCode, 403);
  assert.equal((await get('/etc', `127.0.0.1:${port}`)).statusCode, 404);
  assert.equal((await get('/', `127.0.0.1:${port}`, 'POST')).statusCode, 405);
});

test('repository data gives the map page, with every placeholder filled', () => {
  const html = renderHtml({ version: 1, kind: 'repo', files: [{ path: 'src/a.js' }] });
  assert.doesNotMatch(html, /<!--(STYLE|HLJS|DATA|SCRIPT)-->/);
  assert.match(html, /aria-label="Map of the files/);
  assert.match(html, /window\.__LINELAPSE__=\{"version":1,"kind":"repo"/);
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`));
  assert.match(CSP, /connect-src 'none'/);
});

test('server: /file/<index> is an HTML page, errors never carry local details', async (t) => {
  const asked = [];
  const { server, url } = await startServer('<p>map</p>', 0, async (index) => {
    asked.push(index);
    if (index === 1) throw new Error('ENOENT: C:\\Users\\someone\\repo\\a.js');
    return index === 0 ? '<p>film</p>' : null;
  });
  t.after(() => server.close());
  const { port, hostname } = new URL(url);
  const get = (path, host = `127.0.0.1:${port}`) => new Promise((resolve, reject) => {
    request({ host: hostname, port, path, headers: { host }, agent: false }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject).end();
  });
  const ok = await get('/file/0');
  assert.deepEqual([ok.status, ok.body, ok.headers['content-type']], [200, '<p>film</p>', 'text/html; charset=utf-8']);
  assert.equal(ok.headers['content-security-policy'], CSP);
  assert.equal((await get('/file/7')).status, 404);
  for (const path of ['/file/', '/file/a.js', '/file/-1', '/file/0/x', '/file/0?x=1', '/file/12345678']) assert.equal((await get(path)).status, 404, path);
  const failed = await get('/file/1');
  assert.deepEqual([failed.status, failed.body], [500, 'Could not read this file']);
  assert.equal((await get('/file/0', `evil.example:${port}`)).status, 403);
  assert.deepEqual(asked, [0, 7, 1]);
});
