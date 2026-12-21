#!/usr/bin/env node
// Graba escenas de la web fotograma a fotograma con Chrome sin ventana, para el vídeo de presentación.
//   node scripts/promo_capture.mjs <escenas.json> <carpeta de salida> [nombre de escena…]
// El reloj de la página es virtual: cada fotograma avanza 1/fps, se ejecutan los requestAnimationFrame,
// se colocan las animaciones CSS en ese instante y se toma la captura. Así el vídeo sale fluido aunque
// la captura sea lenta.
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

const [, , sceneFile, OUT, ...only] = process.argv;
const scenes = JSON.parse(await readFile(sceneFile, 'utf8')).filter((s) => !only.length || only.includes(s.name));
const PORT = 9347;
const W = 1920, H = 1080, FPS = 30;

const SHIM = `(() => {
  let T = 1000;
  const cbs = new Map(); let id = 0;
  performance.now = () => T;
  window.requestAnimationFrame = (f) => (cbs.set(++id, f), id);
  window.cancelAnimationFrame = (i) => cbs.delete(i);
  const seen = new WeakMap();
  const sync = () => {
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) seen.set(a, T);
      try { a.pause(); a.currentTime = T - seen.get(a); } catch {}
    }
  };
  window.__step = (dt) => {
    T += dt;
    const run = [...cbs.values()]; cbs.clear();
    for (const f of run) { try { f(T); } catch (e) { console.error(e); } }
    sync();
    return T;
  };
  window.__caption = (zh, en) => {
    let c = document.getElementById('promo-cap');
    if (c) c.remove();
    if (!zh) return;
    c = document.createElement('div');
    c.id = 'promo-cap';
    c.innerHTML = '<i></i><b></b><span></span>';
    c.querySelector('b').textContent = zh;
    c.querySelector('span').textContent = en || '';
    document.body.append(c);
  };
  addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style');
    st.textContent = \`
      #promo-cap { position: fixed; left: 86px; bottom: 96px; z-index: 99999; display: grid; grid-template-columns: auto 1fr; column-gap: 22px; align-items: center; pointer-events: none; }
      #promo-cap i { grid-row: 1 / 3; width: 8px; height: 100%; background: #e1001a; transform-origin: bottom; animation: cap-bar .45s cubic-bezier(.2,.8,.2,1) both; }
      #promo-cap b { font: 800 64px/1.15 -apple-system, 'PingFang SC', sans-serif; color: var(--cap, #111110); letter-spacing: 2px; animation: cap-in .6s .12s cubic-bezier(.2,.8,.2,1) both; text-shadow: 0 2px 24px var(--cap-glow, rgba(243,240,233,.9)); }
      #promo-cap span { font: 500 22px/1.4 'Helvetica Neue', sans-serif; color: var(--cap, #111110); opacity: .7; letter-spacing: 7px; text-transform: uppercase; animation: cap-in .6s .26s cubic-bezier(.2,.8,.2,1) both; text-shadow: 0 2px 18px var(--cap-glow, rgba(243,240,233,.9)); }
      body[data-view='qa'] #promo-cap { --cap: #fff; --cap-glow: rgba(0,0,0,.8); }
      @keyframes cap-bar { from { transform: scaleY(0); } }
      @keyframes cap-in { from { opacity: 0; transform: translateX(-40px); clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 -20% 0 0); } }
    \`;
    document.head.append(st);
  });
})();`;

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, `--window-size=${W},${H}`,
  '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required',
  `--user-data-dir=${join(OUT, '..', 'chrome-capture')}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(250);
    target = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page'), () => null);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const wait = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++n;
    wait.set(id, (d) => (d.error ? rej(new Error(method + ': ' + d.error.message)) : res(d.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SHIM });

  for (const s of scenes) {
    const dir = join(OUT, s.name);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(200);
    await send('Page.navigate', { url: s.url });
    // carga con el reloj parado: las imágenes llegan, pero la entrada no avanza
    const until = Date.now() + (s.load ?? 5000);
    while (Date.now() < until) { await js('window.__step && __step(0)'); await sleep(80); }
    if (s.before) await js(s.before);
    const frames = Math.round(s.seconds * FPS);
    const acts = [...(s.actions || [])].sort((a, b) => a.at - b.at);
    const t0 = Date.now();
    for (let f = 0; f < frames; f++) {
      const sec = f / FPS;
      while (acts.length && acts[0].at <= sec) { await js(acts.shift().js); await sleep(acts.realWait ?? 60); }
      if (s.each) await js(`(${s.each})(${sec})`);
      await js(`__step(${1000 / FPS})`);
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
      await writeFile(join(dir, String(f).padStart(5, '0') + '.jpg'), Buffer.from(shot.data, 'base64'));
    }
    console.log(`${s.name}: ${frames} fotogramas en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  ws.close();
} finally {
  chrome.kill();
}
