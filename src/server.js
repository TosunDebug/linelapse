import { createServer } from 'node:http';
import { CSP } from './html.js';

/**
 * Serve one page on loopback. The Host check blocks DNS rebinding.
 * With `fileFilm(index)` (the repository film), GET /file/<index> returns that file's line film as JSON.
 */
export function startServer(html, port = 0, fileFilm) {
  // The repository page fetches from this server; its meta CSP has to allow the same.
  const policy = fileFilm ? CSP.replace("connect-src 'none'", "connect-src 'self'") : CSP;
  const server = createServer(async (req, res) => {
    const reply = (status, body, type = 'text/plain') => {
      res.writeHead(status, {
        'Content-Type': `${type}; charset=utf-8`,
        'Content-Security-Policy': policy,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    };
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host ?? '')) return reply(403, 'Forbidden');
    if (req.method !== 'GET') return reply(405, 'Method not allowed');
    if (req.url === '/') return reply(200, html, 'text/html');
    const index = fileFilm && /^\/file\/(\d{1,7})$/.exec(req.url)?.[1];
    if (!index) return reply(404, 'Not found');
    try {
      const film = await fileFilm(Number(index));
      return film ? reply(200, JSON.stringify(film), 'application/json') : reply(404, 'Not found');
    } catch (error) {
      reply(500, error.exitCode ? error.message : 'Could not read this file');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}
