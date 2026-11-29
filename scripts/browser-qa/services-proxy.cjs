// Keep the browser on one loopback origin while serving the production build.
const http = require('node:http');

const server = http.createServer((request, response) => {
  const pathname = request.url.split('?', 1)[0];
  const api = pathname === '/health' || pathname === '/api/v1' || pathname.startsWith('/api/v1/');
  const upstream = http.request({
    hostname: '127.0.0.1',
    port: api ? 8001 : 3003,
    method: request.method,
    path: request.url,
    headers: request.headers,
  }, incoming => {
    response.writeHead(incoming.statusCode, incoming.headers);
    incoming.on('error', () => response.destroy());
    incoming.pipe(response);
  });

  upstream.setTimeout(45_000, () => upstream.destroy(new Error('Loopback upstream timed out')));
  upstream.on('error', () => {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(502).end();
  });
  response.on('close', () => {
    if (!response.writableFinished) upstream.destroy();
  });
  request.pipe(upstream);
});

server.listen(3001, '127.0.0.1');
