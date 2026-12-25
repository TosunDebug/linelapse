import { createServer } from 'node:http';
import { CSP } from './html.js';

/** Serve one page on loopback. The Host check blocks DNS rebinding. */
export function startServer(html, port = 0) {
  const server = createServer((req, res) => {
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
    if (req.url !== '/') return reply(404, 'Not found');
    reply(200, html, 'text/html');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}
