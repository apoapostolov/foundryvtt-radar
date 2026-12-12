import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import AdmZip from 'adm-zip';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sonar-install-response-'));
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.mkdirSync(path.join(root, 'foundry'), { recursive: true });
process.env.RADAR_DATA = path.join(root, 'data');
process.env.RADAR_FOUNDRY_DATA = path.join(root, 'foundry');
const { openDb, getDb, closeDb } = await import(new URL('../server/db.js', import.meta.url).href);
openDb();
getDb().prepare('INSERT OR IGNORE INTO packages (key, type, slug, name, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)').run('module:seed', 'module', 'seed', 'Seed', new Date().toISOString(), new Date().toISOString());
closeDb();

const zipPath = path.join(root, 'test.zip');
const zip = new AdmZip();
zip.addFile('test-block/module.json', Buffer.from('{"id":"test-block","name":"Test Block","version":"1.0.0"}'));
for (let index = 0; index < 12000; index += 1) {
  zip.addFile(`test-block/files/f${String(index).padStart(5, '0')}.txt`, Buffer.alloc(256, 'x'));
}
zip.writeZip(zipPath);

const zipBytes = fs.readFileSync(zipPath);
const manifest = JSON.stringify({ id: 'test-block', name: 'Test Block', version: '1.0.0', download: 'http://127.0.0.1:4181/test.zip' });
const artifact = http.createServer((req, res) => {
  if (req.url === '/manifest.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(manifest);
  } else {
    res.writeHead(200, { 'Content-Type': 'application/zip' });
    res.end(zipBytes);
  }
});
await new Promise((resolve) => artifact.listen(4181, '127.0.0.1', resolve));

const child = spawn(process.execPath, ['server/index.js'], {
  cwd: repo,
  env: { ...process.env, PORT: '4175', RADAR_STORE_PRODUCT_LIMIT: '1' },
  stdio: 'ignore',
});
const base = 'http://127.0.0.1:4175';
for (let attempt = 0; attempt < 100; attempt += 1) {
  try {
    const response = await fetch(base + '/api/settings', { signal: AbortSignal.timeout(500) });
    if (response.ok) break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 100));
}

const installing = fetch(base + '/api/install/artifact', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: 'http://127.0.0.1:4181/manifest.json' }),
}).then((response) => response.json()).catch((error) => ({ error: error.message }));
let done = false;
installing.finally(() => { done = true; });

function probe() {
  return new Promise((resolve, reject) => {
    const request = http.get(base + '/api/settings', { agent: false, timeout: 2000 }, (response) => {
      response.resume();
      response.on('end', resolve);
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}

let maxLatency = 0;
let timeouts = 0;
while (!done) {
  const start = Date.now();
  try { await probe(); } catch { timeouts += 1; }
  maxLatency = Math.max(maxLatency, Date.now() - start);
  await new Promise((resolve) => setTimeout(resolve, 100));
}
const result = await installing;
child.kill('SIGTERM');
await once(child, 'exit');
await new Promise((resolve) => artifact.close(resolve));
for (let attempt = 0; attempt < 20; attempt += 1) {
  try { fs.rmSync(root, { recursive: true, force: true }); break; }
  catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
}
console.log(JSON.stringify({ install: result.status || result.error, maxLatency, timeouts }));
process.exit(result.status === 'installed' && timeouts === 0 && maxLatency < 1500 ? 0 : 1);
