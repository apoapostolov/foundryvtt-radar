import http from 'node:http';

const PORT = 30002;
const API = 'http://127.0.0.1:4173';

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  if (url.pathname !== '/callback') {
    res.writeHead(404);
    return res.end('Not found');
  }
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  if (!code) {
    return res.end('<!doctype html><title>Patreon connection failed</title><p>No authorization code was returned.</p>');
  }
  try {
    const response = await fetch(`${API}/api/patreon/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, state }),
      signal: AbortSignal.timeout(60000),
    });
    const body = await response.text();
    if (!response.ok) throw new Error(body.slice(0, 200));
    res.end('<!doctype html><title>Patreon connected</title><p>Patreon connected. Return to Foundry Sonar.</p>');
    console.log('patreon callback connected');
  } catch (error) {
    res.end(`<!doctype html><title>Patreon connection failed</title><p>${String(error.message || error).replace(/</g, '&lt;')}</p>`);
    console.log('patreon callback failed');
  } finally {
    server.close();
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`patreon callback listening on ${PORT}`));
