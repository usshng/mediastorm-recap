#!/usr/bin/env node
// Sirve la página y mantiene data/videos.json al día.
//   node server.mjs            http://localhost:5178
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5178;
const EVERY_MIN = 30; // busca vídeos nuevos
const FULL_EVERY_H = 24; // refresca todas las cifras
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT) || /\/(scripts|\.claude)\//.test(file)) throw new Error('fuera');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('No encontrado');
  }
}).listen(PORT, () => console.log(`MediaStorm Logo en http://localhost:${PORT}`));

let running = false;
function refresh(full) {
  if (running) return;
  running = true;
  const child = spawn(process.execPath, [join(ROOT, 'scripts', 'fetch.mjs'), ...(full ? ['--full'] : [])], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  child.on('close', (code) => {
    running = false;
    const line = out.trim().split('\n').pop() || '';
    console.log(`[${new Date().toLocaleTimeString()}] ${code === 0 ? 'actualizado' : 'fallo al actualizar'}: ${line}`);
  });
}

// Los canales hermanos (飓风家族) cambian poco: una vez al arrancar y luego cada día.
function refreshFamily() {
  const child = spawn(process.execPath, [join(ROOT, 'scripts', 'family.mjs')], { stdio: 'ignore' });
  child.on('close', (code) => console.log(`[${new Date().toLocaleTimeString()}] familia ${code === 0 ? 'actualizada' : 'sin actualizar'}`));
}
setTimeout(refreshFamily, 90_000);
setInterval(refreshFamily, FULL_EVERY_H * 3_600_000);

refresh(false);
setInterval(() => refresh(false), EVERY_MIN * 60_000);
setInterval(() => refresh(true), FULL_EVERY_H * 3_600_000);
