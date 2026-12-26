import { createServer } from 'node:http';
import { CSP } from './html.js';

/**
 * Serve one page on loopback. The Host check blocks DNS rebinding.
 * With `filePage(index)` (the repository film), GET /file/<index> is the page with that file's line film.
 */
export function startServer(html, port = 0, filePage) {
  const server = createServer(async (req, res) => {
    const reply = (status, body, type = 'text/plain') => {
      res.writeHead(status, {
        'Content-Type': `${type}; charset=utf-8`,
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    };
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host ?? '')) return reply(403, 'Forbidden');
    if (req.method !== 'GET') return reply(405, 'Method not allowed');
    if (req.url === '/') return reply(200, html, 'text/html');
    const index = filePage && /^\/file\/(\d{1,7})$/.exec(req.url)?.[1];
    if (!index) return reply(404, 'Not found');
    try {
      const page = await filePage(Number(index));
      return page ? reply(200, page, 'text/html') : reply(404, 'Not found');
    } catch (error) {
      reply(500, error.exitCode ? error.message : 'Could not read this file');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}
