#!/usr/bin/env node
// Graba la animación del cohete (粉丝问答) fotograma a fotograma.
//   node scripts/qa_video.mjs <carpeta de fotogramas>     y abrir http://localhost:5179/capture
// La página avanza un reloj virtual a 60 fps y envía aquí cada fotograma como PNG;
// las portadas pasan por /proxy para que el lienzo se pueda leer.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || join(ROOT, 'video', 'frames');
const PORT = 5179;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };
await mkdir(OUT, { recursive: true });

const CAPTURE = `
<style>
  html, body { overflow: auto !important; }
  header, #qa-list, .slogan, #card, #toast { display: none !important; }
  #v-qa { position: absolute !important; inset: auto !important; left: 0; top: 0; width: 1280px; height: 720px; }
</style>
<script>
  document.documentElement.dataset.capture = '1';
  const FPS = 60, SECONDS = Number(new URLSearchParams(location.search).get('s')) || 17;
  let T = 1000;
  const cbs = [];
  performance.now = () => T;
  window.requestAnimationFrame = (f) => cbs.push(f);
  Object.defineProperty(window, 'innerWidth', { get: () => 1280 });
  Object.defineProperty(window, 'innerHeight', { get: () => 720 });
  Object.defineProperty(window, 'devicePixelRatio', { get: () => 3 });
  const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    get() { return desc.get.call(this); },
    set(v) { desc.set.call(this, /hdslb\\.com/.test(v) ? '/proxy?u=' + encodeURIComponent(v) : v); },
  });
  const tick = () => { const run = cbs.splice(0); for (const f of run) f(T); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__state = 'cargando';
  (async () => {
    const { initQA } = await import('/js/qa.js');
    const qa = await initQA();
    const data = await fetch('/data/videos.json').then((r) => r.json());
    document.body.dataset.view = 'qa';
    qa.setVideos(data.videos);
    tick();
    await sleep(6000); // las portadas llegan con el reloj parado
    qa.setVisible(true);
    const src = document.querySelector('#qa');
    const out = document.createElement('canvas');
    out.width = 1920; out.height = 1080;
    const c = out.getContext('2d');
    const sky = c.createLinearGradient(0, 0, 0, 1080);
    sky.addColorStop(0, '#0a1428'); sky.addColorStop(0.62, '#12264a'); sky.addColorStop(1, '#1c2c52');
    // Cámara del vídeo: empieza pegada al cohete, lo sigue de cerca durante el recorrido
    // y al llegar al final se abre hasta enseñar la línea entera.
    const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
    const t0 = T + 250;
    for (let n = 0; n < FPS * SECONDS; n++) {
      tick();
      const t = T - t0, end = window.__qaIntro || 10000;
      const z = t < end ? 2.5 - 0.6 * ease(t / 1800) : 1.9 - 0.9 * ease((t - end) / 2000);
      const w = src.width / z, h = src.height / z;
      const fx = 560 * 3, fy = 305 * 3; // el cohete, en píxeles del lienzo
      const x = Math.min(src.width - w, Math.max(0, fx - w / 2));
      const y = Math.min(src.height - h, Math.max(0, fy - h / 2));
      c.fillStyle = sky; c.fillRect(0, 0, 1920, 1080);
      c.imageSmoothingQuality = 'high';
      c.drawImage(src, x, y, w, h, 0, 0, 1920, 1080);
      const blob = await new Promise((r) => out.toBlob(r, 'image/png'));
      await fetch('/frame?n=' + n, { method: 'POST', body: blob });
      window.__state = 'fotograma ' + (n + 1);
      T += 1000 / FPS;
    }
    window.__state = 'hecho';
  })().catch((e) => (window.__state = 'error: ' + e.message));
</script>`;

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/capture') {
      const html = (await readFile(join(ROOT, 'index.html'), 'utf8')).replace(/<script type="module"[^>]*><\/script>/, CAPTURE);
      res.writeHead(200, { 'Content-Type': TYPES['.html'] });
      return res.end(html);
    }
    if (url.pathname === '/proxy') {
      const target = new URL(url.searchParams.get('u'));
      if (target.protocol !== 'https:' || !target.hostname.endsWith('.hdslb.com')) throw new Error('fuera');
      const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'image/webp', 'Cache-Control': 'max-age=3600' });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (url.pathname === '/frame' && req.method === 'POST') {
      const chunks = [];
      for await (const ch of req) chunks.push(ch);
      const n = String(Number(url.searchParams.get('n')) | 0).padStart(4, '0');
      await writeFile(join(OUT, `f${n}.png`), Buffer.concat(chunks));
      res.writeHead(204);
      return res.end();
    }
    const file = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (!file.startsWith(ROOT)) throw new Error('fuera');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    if (res.headersSent) return res.end();
    res.writeHead(404);
    res.end('No encontrado');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Captura en http://localhost:${PORT}/capture -> ${OUT}`));
