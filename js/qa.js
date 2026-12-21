// Q&A como ascenso: el cohete sube en vertical desde las montañas hasta Marte y cada Q&A
// (600万, 700万… 1800万) es una parada del camino. Los hitos del canal van intercalados por fecha.
import { $, thumb, videoUrl, loadImage, card, fitCanvas, fmtDate } from './common.js';

const QA = /Q\s*&\s*A|问答/i;
const PLEA = 'Tim，Q&A 别停更！';
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Al grabar el vídeo (scripts/qa_video.mjs) no hay panel lateral que esquivar.
const PANEL = document.documentElement.dataset.capture ? 0 : 336;
const RED = '#e1001a';
const FONT = `-apple-system, 'PingFang SC', sans-serif`;
const TOUR = 17000; // ms que tarda la subida automática
const FIXED = new URLSearchParams(location.search).has('qa') ? Number(new URLSearchParams(location.search).get('qa')) : null;
const FREEZE = new URLSearchParams(location.search).has('t') ? Number(new URLSearchParams(location.search).get('t')) : null; // congela la salida de Tim, para capturas
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export async function initQA() {
  const canvas = $('#qa');
  const ctx = canvas.getContext('2d');
  const list = $('#qa-list');
  const config = await fetch('data/milestones.json').then((r) => r.json());

  let events = []; // Q&A e hitos, por fecha
  let ready = false;
  let introAt = 0;
  let touring = false; // subida automática al entrar
  let eye = null; // el ojo del logo del canal
  loadImage('assets/mask.png').then((img) => (eye = img), () => {});
  let face = null;
  loadImage('assets/tim.png').then((img) => (face = img), () => {});
  // La tela de la bandera se pinta una vez y luego se ondula por tiras.
  const FLAG = '影视飓风到火星了';
  const FLAG_W = 156;
  const FLAG_H = 44;
  const cloth = document.createElement('canvas');
  cloth.width = FLAG_W * 3;
  cloth.height = FLAG_H * 3;
  {
    const c = cloth.getContext('2d');
    c.scale(3, 3);
    c.fillStyle = RED;
    c.fillRect(0, 0, FLAG_W, FLAG_H);
    c.fillStyle = '#fff';
    c.font = `900 17px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(FLAG, FLAG_W / 2, FLAG_H / 2 + 1);
  }
  let hover = null;
  let view = { w: 0, h: 0, dpr: 1 };
  let visible = false;
  const images = new Map();
  // Altura recorrida, en píxeles de mundo: 0 es el suelo y `top` la llegada a Marte.
  let pos = 0;
  let target = 0;
  let top = 1;
  let arrivedAt = 0;
  let toured = false;
  let G = { wide: true, LX: 0, RY: 0, TW: 232, TH: 130, fade: 225 };

  const screenY = (y) => G.RY - (y - pos);

  function layout() {
    let y = 150;
    let prev = null;
    for (const ev of events) {
      if (prev) y += ev.qa && prev.qa ? 200 : ev.qa || prev.qa ? 150 : 78;
      ev.y = y;
      prev = ev;
    }
    top = y + 400;
    if (!touring && (CALM || FIXED != null)) pos = target = top * (FIXED ?? 1);
  }

  function pick(x, y) {
    for (let i = events.length - 1; i >= 0; i--) {
      const b = events[i].box;
      if (b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return events[i];
    }
    return null;
  }

  function setHover(ev, x, y) {
    hover = ev;
    canvas.classList.toggle('pointing', !!ev);
    for (const el of list.querySelectorAll('.trip')) el.classList.toggle('on', el.dataset.id === ev?.id);
    if (ev && x != null) card.show(ev.v, x + canvas.offsetLeft, y + canvas.offsetTop, ev.label);
    else card.hide();
  }

  function resize() {
    view = fitCanvas(canvas);
    const wide = innerWidth >= 760;
    const TW = wide ? 248 : Math.min(210, view.w - 130);
    G = {
      wide,
      LX: wide ? (view.w - PANEL) / 2 - 30 : 44,
      RY: view.h * (wide ? 0.62 : 0.66),
      TW,
      TH: (TW * 9) / 16,
      fade: wide ? 225 : 250,
    };
    buildRanges();
  }

  // Tocar, arrastrar o usar la rueda durante la subida automática la detiene ahí mismo.
  const stopTour = () => {
    if (!touring) return;
    touring = false;
    target = pos;
  };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    stopTour();
    target = clamp(target - e.deltaY, 0, top);
  }, { passive: false });
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    stopTour();
    drag = { y: e.offsetY, from: target, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dy = e.offsetY - drag.y;
      drag.moved = Math.max(drag.moved, Math.abs(dy));
      if (drag.moved > 5) {
        target = pos = clamp(drag.from + dy, 0, top);
        setHover(null);
      }
    } else if (e.pointerType === 'mouse') setHover(pick(e.offsetX, e.offsetY), e.offsetX, e.offsetY);
  });
  canvas.addEventListener('pointerup', (e) => {
    const tap = drag && drag.moved <= 5;
    drag = null;
    if (!tap) return;
    const ev = pick(e.offsetX, e.offsetY);
    if (!ev) return setHover(null);
    if (e.pointerType === 'mouse' || hover === ev) window.open(videoUrl(ev.v), '_blank', 'noopener');
    else setHover(ev, e.offsetX, e.offsetY);
  });
  canvas.addEventListener('pointercancel', () => (drag = null));
  canvas.addEventListener('pointerleave', () => !drag && setHover(null));

  // Cordillera roja al pie, como en la cabecera de sus vídeos: tres capas de picos afilados.
  let ranges = [];
  function buildRanges() {
    let seed = 20150117;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const layer = (height, step, color, facet, parallax) => {
      const pts = [];
      let up = true;
      for (let x = -1400; x < view.w + 1400; x += step * (0.5 + rnd())) {
        pts.push([x, up ? height * (0.45 + 0.55 * rnd()) : height * (0.08 + 0.3 * rnd())]);
        up = !up;
      }
      return { pts, color, facet, parallax };
    };
    ranges = [
      layer(view.h * 0.27, 150, '#3a1226', null, 0.02),
      layer(view.h * 0.2, 110, '#8e1f24', '#b32b28', 0.045),
      layer(view.h * 0.13, 80, '#d23a24', '#f0603c', 0.08),
    ];
    stars = Array.from({ length: 90 }, () => [rnd(), rnd() * 0.62, 0.25 + rnd() * 0.6, rnd() < 0.15 ? 2 : 1.2]);
  }
  let stars = [];

  const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;

  function drawScenery(now) {
    const p = pos / top;
    // El cielo se oscurece al subir
    const sky = ctx.createLinearGradient(0, 0, 0, view.h);
    sky.addColorStop(0, mix([13, 24, 56], [4, 6, 13], p));
    sky.addColorStop(1, mix([39, 55, 110], [11, 17, 38], p));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, view.w, view.h);
    const age = CALM ? 1e6 : now - introAt + 250;
    const lit = clamp(age / 900, 0, 1) * (0.4 + 0.6 * p);
    stars.forEach(([x, y, a, size], i) => {
      ctx.globalAlpha = a * lit * (CALM ? 1 : 0.62 + 0.38 * Math.sin(now / (700 + (i % 7) * 160) + i * 1.9));
      ctx.fillStyle = '#fff';
      const py = (((y * 1.6 * view.h + pos * (0.04 + (i % 5) * 0.012)) % view.h) + view.h) % view.h;
      ctx.fillRect(x * view.w, py, size, size);
    });
    ctx.globalAlpha = 1;
  }

  // El despegue es desde la Tierra: su horizonte curvo, azul, con continentes y nubes, se queda abajo al subir.
  function drawGround(now) {
    if (pos > view.h * 0.9) return;
    const r = Math.max(view.w * 1.15, 900);
    const cx = view.w * 0.5;
    // La Tierra está en su sitio desde el primer fotograma: si subiera al entrar, parecería que el cohete baja.
    const topY = view.h * 0.8 + pos * 0.9;
    const cy = topY + r;
    // atmósfera
    const halo = ctx.createRadialGradient(cx, cy, r, cx, cy, r + 90);
    halo.addColorStop(0, 'rgba(120,200,255,.55)');
    halo.addColorStop(0.3, 'rgba(90,160,255,.2)');
    halo.addColorStop(1, 'rgba(90,160,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 90, Math.PI, 0);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 6.3);
    ctx.clip();
    const sea = ctx.createLinearGradient(0, topY, 0, topY + view.h * 0.4);
    sea.addColorStop(0, '#3f8fe0');
    sea.addColorStop(0.5, '#1f5fb8');
    sea.addColorStop(1, '#123a7c');
    ctx.fillStyle = sea;
    ctx.fillRect(0, topY, view.w, view.h);
    // continentes y nubes: manchas alargadas que siguen la curva
    const blob = (ang, depth, w, h, fill) => {
      const a = -Math.PI / 2 + ang;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * (r - depth), cy + Math.sin(a) * (r - depth));
      ctx.rotate(ang);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(0, 0, w, h, 0, 0, 6.3);
      ctx.fill();
      ctx.restore();
    };
    const k = view.w / 1280;
    for (const [ang, depth, w, h] of [[-0.3, 60, 150, 34], [-0.22, 110, 90, 30], [0.02, 75, 120, 28], [0.1, 120, 170, 36], [0.33, 62, 130, 30], [-0.45, 95, 110, 30], [0.47, 110, 120, 32]])
      blob(ang * Math.min(1, 1 / k + 0.25), depth, w * k + 30, h, '#3f9a5c');
    for (const [ang, depth, w, h] of [[-0.27, 66, 70, 14], [0.08, 100, 80, 16], [0.36, 70, 60, 12]])
      blob(ang * Math.min(1, 1 / k + 0.25), depth, w * k + 14, h, '#6fb86a');
    const drift = CALM ? 0 : now / 160000;
    for (const [ang, depth, w, h] of [[-0.38, 34, 120, 11], [-0.12, 48, 160, 13], [0.2, 30, 130, 10], [0.42, 52, 110, 12], [-0.02, 22, 80, 8], [0.28, 84, 150, 12], [-0.3, 92, 130, 11]])
      blob((ang + drift) * Math.min(1, 1 / k + 0.25), depth, w * k + 24, h, 'rgba(255,255,255,.8)');
    // luz rasante en el borde
    const rim = ctx.createRadialGradient(cx, cy, r - 26, cx, cy, r);
    rim.addColorStop(0, 'rgba(170,225,255,0)');
    rim.addColorStop(1, 'rgba(170,225,255,.6)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, topY, view.w, 60);
    ctx.restore();
  }

  // Marte, enorme, a la derecha de la llegada: el cohete entra en su órbita y Tim planta la bandera
  // en el limbo, de pie sobre la curva.
  function drawMars(now) {
    const s = G.wide ? 1 : 0.5;
    const r = 215 * s;
    const mx = G.wide ? G.LX + 345 : view.w - 70;
    const my = screenY(top) + (G.wide ? 70 : 10);
    if (my - r - 260 > view.h) return;
    // atmósfera
    const halo = ctx.createRadialGradient(mx, my, r * 0.96, mx, my, r * 1.22);
    halo.addColorStop(0, 'rgba(255,120,80,.5)');
    halo.addColorStop(0.35, 'rgba(255,90,60,.16)');
    halo.addColorStop(1, 'rgba(255,80,60,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, r * 1.22, 0, 6.3);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, 6.3);
    ctx.clip();
    const g = ctx.createRadialGradient(mx - r * 0.45, my - r * 0.5, r * 0.05, mx - r * 0.2, my - r * 0.2, r * 1.25);
    g.addColorStop(0, '#ff8a5c');
    g.addColorStop(0.35, '#e2502f');
    g.addColorStop(0.7, '#a92a22');
    g.addColorStop(1, '#3d0c16');
    ctx.fillStyle = g;
    ctx.fillRect(mx - r, my - r, 2 * r, 2 * r);
    // el relieve gira muy despacio: manchas oscuras, un cañón y cráteres con su borde iluminado
    const spin = CALM ? 0 : now / 90000;
    const spot = (lon, lat, w, h, fill) => {
      const a = lon + spin * 6.283;
      const c = Math.cos(a);
      if (c <= 0) return;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(mx + Math.sin(a) * Math.cos(lat) * r, my + Math.sin(lat) * r, w * r * c, h * r * Math.cos(lat), -0.2, 0, 6.3);
      ctx.fill();
    };
    for (const [lon, lat, w, h] of [[-0.5, 0.25, 0.34, 0.16], [0.6, -0.3, 0.26, 0.1], [1.9, 0.1, 0.3, 0.2], [3.2, -0.15, 0.36, 0.13], [4.4, 0.4, 0.24, 0.12], [5.3, -0.45, 0.2, 0.09]])
      spot(lon, lat, w, h, 'rgba(90,18,24,.34)');
    for (const [lon, lat, w] of [[-0.9, -0.2, 0.07], [0.1, 0.5, 0.05], [0.35, 0.05, 0.09], [1.3, -0.5, 0.06], [2.6, 0.35, 0.08], [3.9, 0.15, 0.05], [5.0, 0.1, 0.07]]) {
      spot(lon + 0.012, lat + 0.012, w, w * 0.7, 'rgba(255,170,130,.28)');
      spot(lon, lat, w * 0.9, w * 0.62, 'rgba(70,12,20,.5)');
    }
    spot(0.2, -0.62, 0.22, 0.05, 'rgba(255,235,225,.5)'); // casquete polar
    // lado en sombra
    const night = ctx.createLinearGradient(mx - r * 0.3, my - r * 0.3, mx + r, my + r);
    night.addColorStop(0, 'rgba(8,6,18,0)');
    night.addColorStop(1, 'rgba(8,6,18,.78)');
    ctx.fillStyle = night;
    ctx.fillRect(mx - r, my - r, 2 * r, 2 * r);
    ctx.restore();
    // filo iluminado del limbo
    ctx.strokeStyle = 'rgba(255,190,150,.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, r - 1, Math.PI * 0.95, Math.PI * 1.6);
    ctx.stroke();
    // una luna pequeña en órbita
    const ma = CALM ? 1 : now / 5200;
    const front = Math.sin(ma) > 0;
    const moon = () => {
      ctx.fillStyle = '#c9bdb4';
      ctx.beginPath();
      ctx.arc(mx + Math.cos(ma) * r * 1.32, my + Math.sin(ma) * r * 0.22 - r * 0.15, 7 * s + 2, 0, 6.3);
      ctx.fill();
    };
    if (front) moon();
    // Tim sale del cohete al llegar, flota en arco hasta Marte y se posa de pie sobre la curva,
    // arriba a la izquierda. Después clava el mástil y despliega la bandera.
    const at = -2.05;
    const T = FREEZE != null ? FREEZE : CALM ? 1e6 : arrivedAt ? now - arrivedAt : -1;
    if (T >= 500) {
      const u = clamp((T - 500) / 2600, 0, 1);
      const e = u * u * (3 - 2 * u);
      const size = G.wide ? 0.82 : 0.5;
      const x0 = G.LX;
      const y0 = G.RY - 70 * (G.wide ? 1.15 : 0.85); // la escotilla, a media altura del fuselaje
      const x2 = mx + Math.cos(at) * (r - 3);
      const y2 = my + Math.sin(at) * (r - 3);
      const cx = (x0 + x2) / 2 - 20;
      const cy = Math.min(y0, y2) - 120 * s;
      const q = 1 - e;
      ctx.save();
      ctx.translate(q * q * x0 + 2 * q * e * cx + e * e * x2, q * q * y0 + 2 * q * e * cy + e * e * y2);
      // sale tumbado, da una voltereta lenta en el vacío y acaba perpendicular al suelo
      ctx.rotate(at + Math.PI / 2 + q * (-Math.PI * 2 - 0.9));
      ctx.globalAlpha = clamp((T - 500) / 250, 0, 1);
      // drawAstronaut: con 2200 ya está posado; a partir de ahí corre el tiempo del mástil y la bandera
      drawAstronaut(now, 2200 + Math.max(0, T - 3250), 0, 0, size * (0.32 + 0.68 * e));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || !ready) return;
    if (document.documentElement.dataset.capture) window.__qaIntro = TOUR;
    const before = pos;
    if (touring) {
      const t = clamp((now - introAt) / TOUR, 0, 1);
      // Arranca ya en marcha pero despacio (a media velocidad: va en vuelo, no parado sobre la Tierra),
      // coge ritmo por el camino y frena del todo al llegar. Cúbica con pendiente 0,5 al inicio y 0 al final.
      pos = target = top * (0.5 * t + 2 * t * t - 1.5 * t * t * t);
      if (t >= 1) touring = false;
    } else if (!drag) pos += (target - pos) * 0.16;
    if (pos > top - 60 && !arrivedAt) arrivedAt = now;
    const speed = clamp(Math.abs(pos - before) / 14, 0, 1);

    const { dpr } = view;
    const { wide, LX, RY, TW, TH } = G;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScenery(now);
    drawMars(now);

    // La trayectoria: recorrida por debajo del cohete, a trazos por encima
    ctx.save();
    // se desvanece antes de llegar al lema
    const dash = ctx.createLinearGradient(0, G.fade - 20, 0, G.fade + 90);
    dash.addColorStop(0, 'rgba(255,255,255,0)');
    dash.addColorStop(1, 'rgba(255,255,255,.3)');
    ctx.strokeStyle = dash;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 12]);
    ctx.lineDashOffset = CALM ? 0 : (now / 60) % 22;
    ctx.beginPath();
    ctx.moveTo(LX, RY - 150);
    ctx.lineTo(LX, Math.max(G.fade - 20, Math.min(RY - 150, screenY(top) - 230)));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowColor = 'rgba(255,60,50,.9)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(LX, RY);
    ctx.lineTo(LX, RY + pos + view.h * 0.3);
    ctx.stroke();
    ctx.restore();
    drawGround(now);

    // Paradas, apartadas de la línea lo justo para que el cohete pase sin taparlas
    const PAD = wide ? 56 : 40;
    for (const ev of events) {
      const Y = screenY(ev.y);
      ev.box = null;
      if (Y < -120 || Y > view.h + 120) continue;
      const reached = ev.y <= pos + 6;
      const on = ev === hover;
      const a = clamp((Y - (ev.qa ? TH / 2 : 0) - G.fade + 30) / 60, 0, 1) * (reached || on ? 1 : 0.6);
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      ctx.textBaseline = 'middle';
      if (!ev.qa) {
        // Hito: punto y texto, con su fecha
        ctx.fillStyle = on ? '#ff8d80' : '#fff';
        ctx.beginPath();
        ctx.arc(LX, Y, 5, 0, 6.3);
        ctx.fill();
        ctx.textAlign = 'left';
        ctx.font = `700 14px ${FONT}`;
        ctx.fillText(ev.label, LX + PAD, Y);
        const tw = ctx.measureText(ev.label).width;
        ctx.font = `500 11px ${FONT}`;
        ctx.fillStyle = 'rgba(255,255,255,.5)';
        ctx.fillText(fmtDate(ev.v.created), LX + PAD + 10 + tw, Y + 1);
        ev.box = [LX - 10, Y - 14, LX + PAD + 100 + tw, Y + 14];
        continue;
      }
      // Q&A: la cifra en grande y la miniatura del vídeo
      const tx = LX + (wide ? 78 : 40);
      const grow = on ? 1.04 : 1;
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(LX, Y);
      ctx.lineTo(tx, Y);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(LX, Y, 8, 0, 6.3);
      ctx.fill();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(LX, Y, 5, 0, 6.3);
      ctx.fill();
      ctx.save();
      ctx.translate(tx + TW / 2, Y);
      ctx.scale(grow, grow);
      ctx.save();
      ctx.shadowColor = reached || on ? 'rgba(255,50,40,.8)' : 'rgba(0,0,0,.4)';
      ctx.shadowBlur = on ? 30 : 16;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.roundRect(-TW / 2 - 3, -TH / 2 - 3, TW + 6, TH + 6, 14);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(-TW / 2, -TH / 2, TW, TH, 11);
      ctx.clip();
      const img = images.get(ev.v.bvid);
      if (img) ctx.drawImage(img, -TW / 2, -TH / 2, TW, TH);
      else {
        ctx.fillStyle = '#1b2947';
        ctx.fillRect(-TW / 2, -TH / 2, TW, TH);
      }
      ctx.restore();
      if (!wide) {
        // en móvil la cifra va en una pastilla sobre la esquina de la miniatura
        ctx.font = `italic 900 15px ${FONT}`;
        const pw = ctx.measureText(ev.short).width + 18;
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.roundRect(-TW / 2 - 6, -TH / 2 - 12, pw, 24, 12);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'left';
        ctx.fillText(ev.short, -TW / 2 + 3, -TH / 2 + 0.5);
      }
      ctx.restore();
      if (wide) {
        ctx.textAlign = 'right';
        ctx.font = `italic 900 ${ev.followers ? 42 : 30}px ${FONT}`;
        ctx.fillStyle = on ? '#ff8d80' : '#fff';
        ctx.fillText(ev.short, LX - 52, Y - 8);
        ctx.font = `600 12px ${FONT}`;
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        ctx.fillText(`${ev.followers ? '粉丝 Q&A，' : ''}${fmtDate(ev.v.created)}`, LX - 54, Y + 22);
      }
      ev.box = [wide ? LX - 216 : LX - 10, Y - TH / 2 - 12, tx + TW + 6, Y + TH / 2 + 6];
    }
    ctx.globalAlpha = 1;

    // La petición de los fans: alineada con la última parada, bajo su cifra y su fecha
    const last = events.findLast((ev) => ev.qa);
    if (last) {
      const Y = screenY(last.y);
      const py = wide ? Y + 50 : Y + TH / 2 + 26;
      const a = clamp((py - G.fade) / 60, 0, 1) * clamp((pos - last.y + 60) / 120, 0, 1);
      if (a > 0 && py < view.h + 30) {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = `italic 800 16px ${FONT}`;
        ctx.textAlign = wide ? 'right' : 'left';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(255,60,50,.8)';
        ctx.shadowBlur = CALM ? 12 : 10 + 6 * Math.sin(now / 650);
        ctx.fillStyle = '#ffd9d4';
        ctx.fillText(PLEA, wide ? LX - 54 : LX + 40, py);
        ctx.restore();
      }
    }

    // El cohete, siempre a la misma altura de la pantalla: es el mundo el que baja
    const bob = CALM || speed > 0.02 ? 0 : Math.sin(now / 520) * 2.2;
    ctx.save();
    drawRocket(LX, RY + bob, now, 0.4 + speed * 0.95, wide ? 1.15 : 0.85);
    ctx.restore();
  }

  // Tim, de astronauta, aterriza sobre Marte al llegar y planta la bandera.
  function drawAstronaut(now, after, px, py, s) {
    if (after < 900) return;
    const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
    const fall = Math.min(1, (after - 900) / 1300);
    // Caída con rebotes, como en poca gravedad
    const n = 7.5625;
    const d = 2.75;
    let b = fall;
    if (b < 1 / d) b = n * b * b;
    else if (b < 2 / d) b = n * (b -= 1.5 / d) * b + 0.75;
    else if (b < 2.5 / d) b = n * (b -= 2.25 / d) * b + 0.9375;
    else b = n * (b -= 2.625 / d) * b + 0.984375;
    const hop = fall >= 1 && !CALM ? Math.abs(Math.sin((after - 2200) / 1100)) * 5 : 0;
    const pole = ease((after - 2300) / 450);
    const unfurl = ease((after - 2700) / 800);
    const wave = CALM ? 0 : Math.sin(now / 300);

    ctx.save();
    ctx.translate(px, py - (1 - b) * 150 - hop);
    ctx.scale(s, s);
    ctx.globalAlpha *= Math.min(1, fall * 5);
    ctx.lineCap = 'round';

    // Mástil y bandera (detrás de la mano)
    if (pole > 0) {
      ctx.strokeStyle = '#d9dde3';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(37, 4 + hop);
      ctx.lineTo(37, 4 + hop - 178 * pole);
      ctx.stroke();
      if (unfurl > 0) {
        const top = hop - 172;
        const w = FLAG_W * unfurl;
        for (let x = 0; x < w; x += 2) {
          const a = x / 24 - now / 240;
          const dy = CALM ? 0 : Math.sin(a) * 4.5 * (x / FLAG_W);
          ctx.drawImage(cloth, x * 3, 0, 6, FLAG_H * 3, 38 + x, top + dy, 2.4, FLAG_H);
          const shade = CALM ? 0 : Math.cos(a) * 0.16 * (x / FLAG_W);
          if (shade > 0) {
            ctx.fillStyle = `rgba(0,0,0,${shade})`;
            ctx.fillRect(38 + x, top + dy, 2.4, FLAG_H);
          }
        }
      }
    }
    // Mochila
    ctx.fillStyle = '#b9bfc9';
    ctx.beginPath();
    ctx.roundRect(-27, -82, 54, 46, 10);
    ctx.fill();
    // Piernas y botas
    ctx.fillStyle = '#f4f1ea';
    for (const x of [-18, 3]) {
      ctx.beginPath();
      ctx.roundRect(x, -36, 15, 32, 6);
      ctx.fill();
    }
    ctx.fillStyle = '#5b6170';
    for (const x of [-20, 2]) {
      ctx.beginPath();
      ctx.roundRect(x, -9, 19, 10, 4);
      ctx.fill();
    }
    // Brazos: uno saluda, el otro sujeta el mástil
    ctx.strokeStyle = '#f4f1ea';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-19, -68);
    ctx.lineTo(-36, -84 - wave * 7);
    ctx.moveTo(19, -66);
    ctx.lineTo(36, -58);
    ctx.stroke();
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(-37, -86 - wave * 7, 7, 0, 6.3);
    ctx.arc(37, -57, 7, 0, 6.3);
    ctx.fill();
    // Torso con el parche del equipo
    ctx.fillStyle = '#f4f1ea';
    ctx.beginPath();
    ctx.roundRect(-22, -78, 44, 48, 13);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.08)';
    ctx.fillRect(-22, -40, 44, 4);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, -58, 10.5, 0, 6.3);
    ctx.fill();
    if (eye) ctx.drawImage(eye, -10, -68, 20, 20);
    // Casco con la cara dentro
    ctx.fillStyle = '#f4f1ea';
    ctx.beginPath();
    ctx.arc(0, -102, 29, 0, 6.3);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, -102, 23, 0, 6.3);
    ctx.clip();
    ctx.fillStyle = '#10182c';
    ctx.fillRect(-30, -132, 60, 60);
    if (face) {
      // la foto viene con la cabeza ladeada unos 10 grados: se endereza
      ctx.save();
      ctx.translate(0, -102);
      ctx.rotate(-0.18);
      ctx.drawImage(face, -27, -27, 54, 54);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(130,190,255,.13)';
    ctx.fillRect(-30, -132, 60, 60);
    ctx.restore();
    ctx.strokeStyle = '#c3c8d1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -102, 23, 0, 6.3);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -102, 18.5, -2.5, -1.75);
    ctx.stroke();
    ctx.restore();
  }

  // Cohete blanco en volumen, con el morro arriba y la tobera en (x, y). Gira despacio sobre su eje:
  // el ojo del canal recorre el fuselaje y las cuatro aletas pasan por delante y por detrás.
  function drawRocket(x, y, now, thrust, scale) {
    const L = 128;
    const Rr = 18;
    const roll = CALM ? 0.5 : now / 2400;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    // Llama hacia abajo
    const flick = CALM ? 1 : 0.85 + 0.15 * Math.sin(now / 37) + 0.08 * Math.sin(now / 13);
    const fl = (30 + 62 * thrust) * flick;
    ctx.save();
    ctx.shadowColor = 'rgba(255,70,40,.95)';
    ctx.shadowBlur = 26;
    const g = ctx.createLinearGradient(0, 4, 0, fl + 10);
    g.addColorStop(0, '#ffe3a1');
    g.addColorStop(0.45, 'rgba(255,90,50,.9)');
    g.addColorStop(1, 'rgba(255,60,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-10, 4);
    ctx.quadraticCurveTo(-11, fl * 0.5, 0, fl + 10);
    ctx.quadraticCurveTo(11, fl * 0.5, 10, 4);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath();
    ctx.moveTo(-5, 4);
    ctx.quadraticCurveTo(-5, fl * 0.3, 0, fl * 0.55);
    ctx.quadraticCurveTo(5, fl * 0.3, 5, 4);
    ctx.fill();

    // Aletas: planos radiales; las de atrás se pintan antes que el fuselaje
    const fins = [0, 1, 2, 3].map((k) => roll + (k * Math.PI) / 2).map((a) => ({ sx: Math.sin(a), depth: Math.cos(a) }));
    const fin = ({ sx, depth }) => {
      const lit = 0.55 + 0.45 * Math.abs(sx) * (sx < 0 ? 1 : 0.8);
      const c = Math.round(150 + 105 * lit);
      const X = (r) => sx * r;
      ctx.fillStyle = `rgb(${c},${c},${Math.min(255, c + 6)})`;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(X(Rr - 3), -36); // la raíz acaba por debajo del logo
      ctx.lineTo(X(Rr + 26), -4);
      ctx.lineTo(X(Rr + 26), 12);
      ctx.lineTo(X(Rr - 3), -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // canto rojo
      ctx.strokeStyle = RED;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(X(Rr + 26), -4);
      ctx.lineTo(X(Rr + 26), 12);
      ctx.stroke();
      void depth;
    };
    fins.filter((f) => f.depth < 0).forEach(fin);

    // Tobera, vista un poco desde abajo
    ctx.fillStyle = '#3a4258';
    ctx.beginPath();
    ctx.moveTo(-10, -6);
    ctx.lineTo(-13, 3);
    ctx.ellipse(0, 3, 13, 4, 0, Math.PI, 0, true);
    ctx.lineTo(10, -6);
    ctx.fill();
    ctx.fillStyle = '#ffb35c';
    ctx.beginPath();
    ctx.ellipse(0, 3, 9, 2.6, 0, 0, 6.3);
    ctx.fill();

    // Fuselaje: cilindro con ojiva
    const body = new Path2D();
    body.moveTo(-Rr, -4);
    body.lineTo(-Rr, -L * 0.6);
    body.bezierCurveTo(-Rr, -L * 0.84, -Rr * 0.45, -L * 0.97, 0, -L);
    body.bezierCurveTo(Rr * 0.45, -L * 0.97, Rr, -L * 0.84, Rr, -L * 0.6);
    body.lineTo(Rr, -4);
    body.ellipse(0, -4, Rr, 5, 0, 0, Math.PI);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.5)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 4;
    const shade = ctx.createLinearGradient(-Rr, 0, Rr, 0);
    shade.addColorStop(0, '#b9bfcc');
    shade.addColorStop(0.28, '#ffffff');
    shade.addColorStop(0.55, '#eceef2');
    shade.addColorStop(1, '#7d8496');
    ctx.fillStyle = shade;
    ctx.fill(body);
    ctx.restore();
    ctx.save();
    ctx.clip(body);
    // El ojo, pegado al cilindro: se estrecha al acercarse al borde. Va por los dos lados.
    if (eye) {
      // girado 45° respecto a las aletas: queda entre dos de ellas y ninguna le pasa por delante
      for (const a of [roll + Math.PI / 4, roll + Math.PI * 1.25]) {
        const c = Math.cos(a);
        if (c <= 0.05) continue;
        ctx.save();
        ctx.translate(Math.sin(a) * Rr, -L * 0.42);
        ctx.scale(c, 1);
        ctx.globalAlpha *= Math.min(1, c * 2.5);
        ctx.drawImage(eye, -14.5, -14.5, 29, 29);
        ctx.restore();
      }
    }
    // Anillos, curvados como se ven desde abajo
    const ring = (yy, h, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, yy, Rr + 1, 5, 0, 0, Math.PI);
      ctx.ellipse(0, yy - h, Rr + 1, 5, 0, Math.PI, 0, true);
      ctx.fill();
    };
    ring(-L * 0.6, 3.5, '#1a1d24');
    ring(-L * 0.6 - 6, 2, RED);
    ring(-14, 5, '#1a1d24');
    // la sombra vuelve a pasar por encima de logo y anillos, y un brillo fino
    const veil = ctx.createLinearGradient(-Rr, 0, Rr, 0);
    veil.addColorStop(0, 'rgba(40,50,80,.28)');
    veil.addColorStop(0.3, 'rgba(255,255,255,0)');
    veil.addColorStop(0.6, 'rgba(40,50,80,.06)');
    veil.addColorStop(1, 'rgba(20,28,55,.55)');
    ctx.fillStyle = veil;
    ctx.fillRect(-Rr, -L, 2 * Rr, L + 8);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(-Rr * 0.5, -L * 0.9, 2, L * 0.82);
    ctx.restore();

    fins.filter((f) => f.depth >= 0).forEach(fin);
    ctx.restore();
  }

  function renderList() {
    list.replaceChildren();
    for (const ev of [...events].reverse()) {
      const b = document.createElement('button');
      b.className = 'trip' + (ev.qa ? ' qa' : '');
      b.dataset.id = ev.id;
      const img = document.createElement('img');
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.alt = '';
      img.src = thumb(ev.v.pic, 160, 90);
      const d = document.createElement('div');
      const s = document.createElement('strong');
      s.textContent = ev.label;
      const m = document.createElement('span');
      m.textContent = fmtDate(ev.v.created);
      d.append(s, m);
      b.append(img, d);
      b.addEventListener('mouseenter', () => setHover(ev));
      b.addEventListener('mouseleave', () => setHover(null));
      b.addEventListener('click', () => {
        touring = false;
        target = ev.y;
        setHover(ev);
      });
      list.append(b);
    }
  }

  addEventListener('resize', () => visible && resize());
  requestAnimationFrame(frame);

  return {
    setVideos(videos) {
      if (!videos.length) return;
      const byId = new Map(videos.map((v) => [v.bvid, v]));
      const first = videos.reduce((a, v) => (v.created < a.created ? v : a));
      const top = videos.reduce((a, v) => (v.play > a.play ? v : a));
      const found = [{ v: first, label: '第一支视频', followers: 0 }];
      for (const m of config.milestones) {
        const v = byId.get(m.bvid);
        if (v) found.push({ v, label: m.label, followers: m.followers });
      }
      for (const v of videos) {
        if (!QA.test(v.title)) continue;
        const n = v.title.match(/(\d+)\s*万粉丝/);
        found.push(
          n
            ? { v, qa: true, label: `${n[1]} 万粉丝 Q&A`, short: `${n[1]}万`, followers: Number(n[1]) }
            : { v, qa: true, label: '第一次问答', short: '首次问答' },
        );
      }
      if (!found.some((ev) => ev.v === top)) found.push({ v: top, label: '播放最高的一支视频' });
      found.sort((a, b) => a.v.created - b.v.created);

      ready = true;

      events = found.map((ev) => {
        if (!images.has(ev.v.bvid)) {
          images.set(ev.v.bvid, null);
          loadImage(thumb(ev.v.pic, 192, 108)).then((img) => {
            images.set(ev.v.bvid, img);
          }, () => {});
        }
        return { ...ev, id: ev.v.bvid };
      });
      layout();
      renderList();
    },
    setVisible(v) {
      visible = v;
      if (v) {
        resize();
        // La subida automática solo se hace la primera vez. Al volver a la sección el cohete sigue donde
        // estaba: antes se veía el último fotograma (arriba), saltaba al suelo y volvía a subir.
        if (toured) return;
        toured = true;
        introAt = performance.now();
        arrivedAt = 0;
        // ?qa=0.5 fija la altura (para capturas de comprobación)
        touring = !CALM && FIXED == null;
        pos = target = FIXED != null ? top * FIXED : CALM ? top : 0;
      } else {
        setHover(null);
        // si se sale a media subida, se da por terminada: al volver espera arriba, en Marte
        if (touring) {
          touring = false;
          pos = target = top;
        }
      }
    },
  };
}
