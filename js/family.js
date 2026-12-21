// 飓风宇宙: un tornado en 3D hecho de portadas. El anillo de arriba, el más ancho, es
// 影视飓风; cada capa hacia abajo es un canal hermano, de más a menos seguidores.
import { $, thumb, videoUrl, loadImage, makeQueue, card, fitCanvas, fmtCount, clamp } from './common.js';

const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FONT = `-apple-system, 'PingFang SC', sans-serif`;
const INK = '#111110';
const RED = '#e1001a';
const PAPER = '#f3f0e9';
const TILT = (20 * Math.PI) / 180; // la cámara mira un poco desde arriba
const DIST = 4.2; // distancia de la cámara, en radios del anillo superior
const BANDS = [0.27, 0.2, 0.19, 0.17, 0.17]; // alto de cada capa, de arriba abajo
const GAP = 0.036; // entre capas va una tira de película
const radius = (u) => 0.15 + 0.85 * Math.pow(1 - u, 1.7); // perfil del embudo, u de 0 (arriba) a 1

export async function initFamily() {
  const canvas = $('#family');
  const ctx = canvas.getContext('2d');
  const queue = makeQueue(8);
  let view = { w: 0, h: 0, dpr: 1 };
  let visible = false;
  let started = false;
  let introAt = 0;
  let last = 0;
  let hover = null; // { layer, tile } | { layer, link: true }
  let pointer = null;
  let G = null; // geometría en pantalla
  let layers = [];
  // Título con las letras del logo: 飓风 sale del propio rótulo (tinta y rayo por separado)
  // y 家族 se escribe trazo a trazo con el mismo grosor.
  const title = { ink: null, bolt: null, word: null };
  const SRC = [899, 0, 818, 480]; // 飓风 dentro de assets/wordmark.png
  loadImage('assets/wordmark.png').then((img) => {
    const mk = () => Object.assign(document.createElement('canvas'), { width: SRC[2], height: SRC[3] });
    const ink = mk(), bolt = mk();
    const c = ink.getContext('2d');
    c.drawImage(img, SRC[0], SRC[1], SRC[2], SRC[3], 0, 0, SRC[2], SRC[3]);
    const a = c.getImageData(0, 0, SRC[2], SRC[3]);
    const b = new ImageData(SRC[2], SRC[3]);
    for (let i = 0; i < a.data.length; i += 4) {
      const red = clamp((a.data[i] - a.data[i + 1]) * 3, 0, 255) / 255; // cuánto de rayo tiene el píxel
      b.data.set([222, 50, 66, a.data[i + 3] * red], i);
      a.data.set([17, 17, 16, a.data[i + 3] * (1 - red)], i);
    }
    c.putImageData(a, 0, 0);
    bolt.getContext('2d').putImageData(b, 0, 0);
    title.ink = ink;
    title.bolt = bolt;
  }, () => {});
  // «universe» con el trazo de «recap»: grueso, esquinas romas, leve inclinación. [avance, trazos]
  // letras estrechas, para que la palabra tenga casi la altura de 飓风 sin alargarse
  // La barra de la «e» queda dentro de la letra; todas las letras dejan el mismo hueco entre sí.
  const E = ['M56 59V22q0-10-10-10H22q-10 0-10 10v56q0 10 10 10h34', 'M21 50h35'];
  const LETTERS = [
    [78, ['M12 12v66q0 10 10 10h24q10 0 10-10V12']], // u
    [78, ['M12 100V22q0-10 10-10h24q10 0 10 10v78']], // n
    [34, ['M12 12v88']], // i: su punto es un planeta
    [78, ['M12 12v44L34 90L56 56V12']], // v: como la u, con el pie en punta
    [78, E],
    [58, ['M12 100V22q0-10 10-10h24']], // r
    [78, ['M56 12H22q-10 0-10 10v18q0 10 10 10h24q10 0 10 10v18q0 10-10 10H12']], // s
    [68, E],
  ];
  {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let x = 0;
    title.word = LETTERS.map(([adv, ds], li) => {
      const strokes = ds.map((d, j) => {
        probe.setAttribute('d', d);
        return { path: new Path2D(d), len: probe.getTotalLength(), red: li === LETTERS.length - 1 && j === 1 };
      });
      const o = { x, strokes };
      x += adv;
      return o;
    });
  }

  let eyeImg = null;
  loadImage('assets/mask.png').then((img) => (eyeImg = img), () => {});
  const team = [1, 2, 3, 4, 5, 6].map(() => null);
  let heads = [];
  fetch('assets/team.json').then((r) => r.json()).then((m) => (heads = m), () => {});
  team.forEach((_, i) => loadImage(`assets/team-${i + 1}.png`).then((img) => (team[i] = img), () => {}));

  let meta = { channels: [] };
  try {
    meta = await fetch(`data/family.json?t=${Date.now()}`).then((r) => r.json());
  } catch {}
  const lists = await Promise.all(
    meta.channels.map((c) => (c.main ? null : fetch(`data/${c.file}`).then((r) => r.json()).then((d) => d.videos, () => []))),
  );
  // el principal arriba y los demás por seguidores
  const order = meta.channels.map((ch, i) => ({ ch, source: lists[i] })).sort((a, b) => b.ch.main - a.ch.main || b.ch.fans - a.ch.fans);
  layers = order.map((o, i) => ({
    ...o,
    i,
    pool: [], // vídeos más vistos, con su imagen
    tiles: [],
    rot: i * 0.9,
    speed: 1,
    label: null,
  }));

  function setPool(L, videos) {
    const keep = new Map(L.pool.map((t) => [t.v.bvid, t]));
    L.pool = [...videos].sort((a, b) => b.play - a.play).slice(0, 220).map((v) => keep.get(v.bvid) || { v, img: null, asked: false });
    build(L);
  }
  layers.forEach((L) => L.source && setPool(L, L.source));

  // Reparte las portadas de una capa en filas sobre la superficie del embudo.
  function build(L) {
    if (!G) return;
    const y0 = BANDS.slice(0, L.i).reduce((a, b) => a + b, 0) + GAP / 2;
    const band = BANDS[L.i] - GAP;
    const rMid = radius(y0 + band / 2);
    const target = 0.2 * (0.55 + 0.45 * rMid); // ancho de portada, en radios
    const cols = Math.max(6, Math.round((2 * Math.PI * rMid) / target));
    const tw = (2 * Math.PI * rMid) / cols;
    const rows = Math.max(2, Math.round((band * G.H) / ((tw * 9) / 16)));
    L.cols = cols;
    L.rows = rows;
    L.y0 = y0;
    L.band = band;
    L.tiles = [];
    if (!L.pool.length) return;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const n = r * cols + c;
        L.tiles.push({ r, c, t: L.pool[n % L.pool.length] });
      }
    if (started) request(L);
  }

  function request(L) {
    for (const { t } of L.tiles) {
      if (t.asked) continue;
      t.asked = true;
      queue(() => loadImage(thumb(t.v.pic, 160, 90)).then((img) => (t.img = img), () => {}));
    }
  }

  function resize() {
    view = fitCanvas(canvas);
    const top = $('header').getBoundingClientRect().bottom;
    const wide = view.w >= 760;
    view.top = top;
    const yTop = top + (wide ? 58 : 70);
    const yBot = view.h - (wide ? 70 : 96);
    const S = Math.min(wide ? view.w * 0.21 : view.w * 0.4, (yBot - yTop) / 1.9);
    const H = clamp((yBot - yTop) / S / Math.cos(TILT) - 0.5, 1.7, 3.0); // alto del embudo, en radios
    G = { S, H, cx: view.w * (wide ? 0.47 : 0.5), yTop: yTop + S * Math.sin(TILT) * 1.1, wide };
    layers.forEach(build);
  }

  // Mundo -> pantalla. X a la derecha, Y hacia abajo, Z hacia el fondo.
  function project(X, Y, Z) {
    // vista desde arriba: lo cercano (Z negativa) queda más abajo y se ve la boca del embudo
    const depth = Z * Math.cos(TILT) + Y * Math.sin(TILT);
    const p = DIST / (DIST + depth);
    return [G.cx + X * G.S * p, G.yTop + (Y * Math.cos(TILT) - Z * Math.sin(TILT)) * G.S * p, depth, p];
  }
  // El eje del tornado serpentea, más cuanto más abajo.
  function axis(u, t) {
    const k = Math.pow(u, 1.4);
    return [0.2 * k * Math.sin(t * 0.7 + u * 2.6), 0.12 * k * Math.cos(t * 0.9 + u * 2.1)];
  }

  const outBack = (t) => {
    t = clamp(t, 0, 1);
    return 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
  };
  const outCubic = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;

  // Título de la sección: 飓风 se despliega, 家族 se escribe y el rayo cae al final.
  function drawTitle(t) {
    if (!title.ink || !title.word) return;

    const wide = view.w >= 760;
    const tt = CALM ? 1e6 : t - 1500;
    // en escritorio encabeza la columna de canales, a la derecha: mismo margen izquierdo que las fichas
    const colX = Math.min(G.cx + G.S * 1.52, view.w - 250) - 4;
    const first = layers[0];
    const colY = first ? G.yTop + (first.y0 + first.band / 2) * G.H * Math.cos(TILT) * G.S * 0.98 : view.top + 120;
    // en escritorio va en dos líneas, 飓风 arriba y «universe» debajo, así que el ancho lo marca «universe»
    const H = wide ? Math.min(62, ((view.w - colX - 22) * SRC[3]) / (2.75 * 540)) : 34; // alto de 飓风 en pantalla
    const k = H / SRC[3];
    const x0 = wide ? colX : 14;
    const y0 = wide ? Math.max(view.top + 8, colY - 46 - H * 1.6) : view.h - 64; // en móvil abajo, donde queda sitio
    const fw = SRC[2] * k;
    const wipe = outCubic(tt / 450);
    if (wipe > 0) {
      ctx.globalAlpha = clamp(wipe * 2.5, 0, 1);
      ctx.drawImage(title.ink, 0, 0, SRC[2] * wipe, SRC[3], x0 - (1 - wipe) * 18, y0, fw * wipe, H);
      ctx.globalAlpha = 1;
    }
    // «universe», debajo (o a continuación en móvil): cada letra se escribe con su trazo creciendo
    const U = 2.75 * k; // la altura de x queda en torno al 75 % de los caracteres
    const skew = Math.tan((-5 * Math.PI) / 180);
    ctx.save();
    if (wide) ctx.translate(x0 + 14 * k, y0 + H + 4 * k);
    else ctx.translate(x0 + fw + 34 * k, y0 + 402 * k - 98 * U);
    ctx.scale(U, U);
    ctx.transform(1, 0, skew, 1, -skew * 98, 0);
    ctx.lineWidth = 18;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.lineDashOffset = 0; // las rachas de viento lo dejan desplazado
    let n = 0;
    for (const L of title.word) {
      for (const st of L.strokes) {
        const p = outCubic((tt - 380 - n * 70) / 260);
        n++;
        if (p <= 0) continue;
        ctx.save();
        ctx.translate(L.x, 0);
        ctx.strokeStyle = st.red ? RED : INK;
        ctx.setLineDash([st.len * p, st.len + 10]);
        ctx.stroke(st.path);
        ctx.restore();
      }
    }
    ctx.setLineDash([]);
    // el punto de la «i» es un planeta rojo con anillo y una luna que lo rodea
    const pp = outBack((tt - 380 - n * 70 - 100) / 500);
    if (pp > 0) {
      const sec = CALM ? 0 : t / 1000;
      ctx.save();
      ctx.translate(title.word[2].x + 12, -26);
      ctx.scale(pp * 1.3, pp * 1.3);
      ctx.rotate(-0.38);
      const ring = (a0, a1) => {
        ctx.beginPath();
        ctx.ellipse(0, 0, 27, 7.5, 0, a0, a1);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4.5;
        ctx.stroke();
      };
      ring(Math.PI, Math.PI * 2); // mitad del anillo por detrás
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, 6.3);
      ctx.fill();
      ring(0, Math.PI);
      const ma = sec * 1.4;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(Math.cos(ma) * 27, Math.sin(ma) * 7.5, 4, 0, 6.3);
      if (Math.sin(ma) > 0 || Math.abs(Math.cos(ma)) > 0.5) ctx.fill(); // se oculta al pasar por detrás
      ctx.restore();
      // dos destellos que titilan sobre la palabra
      for (const [sx, sy, r, ph] of [[262, -24, 12, 0], [452, -14, 8, 2.1]]) {
        const tw = pp * (CALM ? 1 : 0.65 + 0.35 * Math.sin(sec * 3 + ph));
        ctx.fillStyle = ph ? RED : INK;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const rr = (i % 2 ? r * 0.28 : r) * tw, a = (i * Math.PI) / 4;
          ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
        }
        ctx.fill();
      }
    }
    ctx.restore();
    // el rayo: cae de arriba abajo, parpadea y deja un resplandor
    const bt = tt - 380 - n * 70 - 200;
    if (bt >= 0) {
      const drop = clamp(bt / 80, 0, 1);
      const flick = bt >= 120 && bt < 160 ? 0.3 : 1;
      ctx.save();
      const glow = (1 - clamp(bt / 700, 0, 1)) ** 2;
      if (glow > 0.01) {
        ctx.shadowColor = RED;
        ctx.shadowBlur = 26 * glow;
      }
      ctx.globalAlpha = flick;
      ctx.drawImage(title.bolt, 0, 0, SRC[2], SRC[3] * drop, x0, y0, fw, H * drop);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  let drawn = []; // portadas de la cara visible, para detectar el cursor

  function frame(now) {
    if (!visible) return;
    requestAnimationFrame(frame);
    const dt = Math.min(50, now - last);
    last = now;
    const { w, h, dpr } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const t = CALM ? 1e6 : now - introAt;
    const sec = CALM ? 0 : now / 1000;
    const H = G.H;

    // sombra y polvo en el suelo
    const [bx0, bz0] = axis(1, sec);
    const foot = project(bx0, H, bz0);
    ctx.fillStyle = 'rgba(17,17,16,0.13)';
    ctx.beginPath();
    ctx.ellipse(foot[0], foot[1] + 6, G.S * 0.55, G.S * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();

    // todas las portadas, con su profundidad
    const items = [];
    for (const L of layers) {
      const hot = hover && hover.layer === L;
      L.speed += ((hot ? 0.06 : 1) - L.speed) * 0.08;
      const spinUp = CALM ? 0 : 5 * (1 - outCubic(t / 2200)); // arranca girando rápido
      if (!CALM) L.rot += (dt / 1000) * L.speed * (0.16 + 0.11 * L.i + spinUp) * (L.i % 2 ? 1 : 1);
      const pop = CALM ? 1 : outBack((t - (layers.length - 1 - L.i) * 170) / 800); // se forma de abajo arriba
      L.pop = pop;
      if (pop <= 0) continue;
      const rowH = L.band / L.rows;
      {
        // tira de película sobre la capa: perforaciones y el nombre del canal como código de borde
        const u = L.y0 - GAP / 2;
        const n = L.cols * 2;
        const name = [...L.ch.name];
        const per = name.length + 7;
        const r = radius(u) * pop * 1.012;
        const [ox, oz] = axis(u, sec);
        const hw = (Math.PI * r) / n, hh = (GAP * H) / 2 * 0.86;
        for (let k = 0; k < n; k++) {
          const a = L.rot + (k / n) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const front = sa < 0, dir = front ? 1 : -1;
          const P = project(ox + r * ca, u * H, oz + r * sa);
          const U = project(ox + r * ca - sa * hw * dir, u * H, oz + r * sa + ca * hw * dir);
          const V = project(ox + r * ca, u * H + hh, oz + r * sa);
          const j = k % per;
          items.push({ L, film: true, ch: j < name.length && k < n - (n % per) ? name[j] : null, front, z: P[2] - 0.001, m: [(U[0] - P[0]) / hw, (U[1] - P[1]) / hw, (V[0] - P[0]) / hh, (V[1] - P[1]) / hh, P[0], P[1]], hw, hh });
        }
      }
      for (const tile of L.tiles) {
        const u = L.y0 + (tile.r + 0.5) * rowH;
        const r = radius(u) * pop;
        const a = L.rot + ((tile.c + (tile.r % 2) * 0.5) / L.cols) * Math.PI * 2 + tile.r * 0.22;
        const [ox, oz] = axis(u, sec);
        const ca = Math.cos(a), sa = Math.sin(a);
        const front = sa < 0;
        const hw = (Math.PI * r) / L.cols * 0.94;
        const hh = (rowH * H) / 2 * 0.92;
        const slope = (radius(u + 0.01) - radius(u - 0.01)) / (0.02 * H); // cuánto se cierra el embudo
        const P = project(ox + r * ca, u * H, oz + r * sa);
        const dir = front ? 1 : -1; // por dentro se voltea para que la portada no salga en espejo
        const U = project(ox + r * ca - sa * hw * dir, u * H, oz + r * sa + ca * hw * dir);
        const V = project(ox + (r + slope * hh) * ca, u * H + hh, oz + (r + slope * hh) * sa);
        items.push({ L, tile, front, z: P[2], m: [(U[0] - P[0]) / hw, (U[1] - P[1]) / hw, (V[0] - P[0]) / hh, (V[1] - P[1]) / hh, P[0], P[1]], hw, hh, face: Math.abs(sa) });
      }
    }
    items.sort((a, b) => b.z - a.z);
    drawn = [];
    drawFlyers(sec, t, false);
    for (const it of items) {
      const { m, hw, hh, tile, L } = it;
      const hot = hover && hover.tile === tile && hover.layer === L && it.front;
      ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
      const dim = hover && hover.layer !== L ? 0.45 : 1;
      ctx.globalAlpha = (it.front ? 1 : 0.42) * dim;
      if (it.film) {
        ctx.fillStyle = INK;
        ctx.fillRect(-hw * 1.06, -hh, hw * 2.12, hh * 2);
        if (it.ch) {
          if (it.front) {
            ctx.scale(hh / 10, hh / 10);
            ctx.font = `700 13px ${FONT}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = it.L.i === 0 ? '#ff5a6c' : PAPER;
            ctx.fillText(it.ch, 0, 1);
          }
        } else {
          ctx.fillStyle = PAPER;
          ctx.fillRect(-hw * 0.42, -hh * 0.5, hw * 0.84, hh);
        }
        continue;
      }
      ctx.fillStyle = INK;
      ctx.fillRect(-hw * 1.07, -hh * 1.09, hw * 2.14, hh * 2.18);
      if (tile.t.img) ctx.drawImage(tile.t.img, -hw, -hh, hw * 2, hh * 2);
      if (it.front) {
        // sombreado hacia los bordes para dar volumen
        ctx.fillStyle = `rgba(17,17,16,${(1 - it.face) * 0.55})`;
        ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
        drawn.push(it);
      }
      if (hot) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = hh * 0.09;
        ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;

    // rachas de viento alrededor del embudo
    if (!CALM) {
      ctx.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const u = ((i * 0.137 + sec * 0.03) % 1) * 0.98;
        const r = radius(u) * (1.1 + 0.08 * (i % 3));
        const a0 = -sec * (0.9 + (i % 4) * 0.25) + i * 1.9;
        const [ox, oz] = axis(u, sec);
        ctx.beginPath();
        let pen = false;
        for (let k = 0; k <= 14; k++) {
          const a = a0 + (k / 14) * 1.1;
          if (Math.sin(a) > 0.1) { pen = false; continue; } // solo por delante
          const p = project(ox + r * Math.cos(a), u * H, oz + r * Math.sin(a));
          if (pen) ctx.lineTo(p[0], p[1]);
          else ctx.moveTo(p[0], p[1]);
          pen = true;
        }
        ctx.strokeStyle = i % 4 === 0 ? 'rgba(225,0,26,0.55)' : 'rgba(17,17,16,0.28)';
        ctx.lineWidth = i % 4 === 0 ? 2 : 1.4;
        ctx.globalAlpha = clamp((t - 1200) / 600, 0, 1);
        ctx.stroke();
      }
      // polvo que levanta en la base
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4 + sec * (1.2 + (i % 5) * 0.3);
        const r = 0.2 + ((i * 0.071) % 0.5);
        const lift = ((i * 0.13 + sec * 0.25) % 1) * 0.28;
        const p = project(bx0 + r * Math.cos(a), H - lift * H * 0.3, bz0 + r * Math.sin(a));
        ctx.globalAlpha = (1 - lift / 0.28) * 0.5 * clamp((t - 900) / 500, 0, 1);
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 1.2 + (i % 3) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawFlyers(sec, t, true);
    drawLabels(sec, t);
    drawTitle(t);
    if (pointer) pick(pointer[0], pointer[1]);
  }

  // --- El equipo, de cazatormentas ---
  const body = (x, y, w, h, r, fill) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
  };
  const limb = (x1, y1, x2, y2, w = 10) => {
    for (const [c, lw] of [[INK, w + 5], ['#f4f1ea', w]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  };
  // En el suelo queda la cámara en trípode, grabando sola: el equipo entero va por los aires.
  function drawTim(foot, sec, t) {
    const a = clamp((t - 1700) / 500, 0, 1);
    if (a <= 0) return;
    const wide = G.wide;
    const s = (wide ? 1 : 0.62) * clamp(G.S / 260, 0.7, 1.15);
    const side = wide ? -1 : 1; // en móvil se pone a la derecha, donde hay sitio
    const gust = CALM ? 0 : Math.sin(sec * 2.3) * 0.5 + Math.sin(sec * 5.1) * 0.5;
    ctx.save();
    ctx.translate(foot[0] + side * G.S * (wide ? 1.72 : 1.0), foot[1] + (wide ? 16 : 34));
    ctx.scale(s * -side, s); // siempre de cara al tornado
    ctx.globalAlpha = a;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(17,17,16,0.12)';
    ctx.beginPath();
    ctx.ellipse(18, 2, 62, 8, 0, 0, 6.3);
    ctx.fill();
    // trípode y cámara
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (const x of [38, 54, 72]) {
      ctx.moveTo(54, -74);
      ctx.lineTo(x, 0);
    }
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(36, -98, 36, 24, 4);
    ctx.roundRect(72, -94, 16, 16, 2);
    ctx.roundRect(44, -104, 14, 8, 2);
    ctx.fill();
    ctx.fillStyle = RED;
    ctx.globalAlpha = a * (CALM || sec % 1 < 0.6 ? 1 : 0.2);
    ctx.beginPath();
    ctx.arc(43, -91, 3, 0, 6.3);
    ctx.fill();
    ctx.globalAlpha = a;
    ctx.restore();
  }

  // Compañeros y material de rodaje que el tornado se lleva por delante.
  const THEME = {
    main: ['clap', 'cam', 'drone'], // rodaje
    curious: ['bulb', 'mag', 'q'], // curiosidades
    challenge: ['trophy', 'cone', 'watch'], // retos
    shop: ['tee', 'cap', 'bag'], // tienda
    class: ['pencil', 'book', 'grad'], // clases
  };
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
  };
  const disc = (x, y, r, fill, lw = 2.5) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.fillStyle = fill;
    ctx.fill();
    if (!lw) return; // un grosor 0 no se aplica y heredaría el anterior
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    ctx.stroke();
  };
  const seg = (x1, y1, x2, y2, lw, c = INK) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  const ICONS = {
    bulb() {
      body(-6, 8, 12, 10, 2, INK);
      disc(0, -5, 14, '#ffd84a');
      seg(-4, -2, 0, 6, 2);
      seg(4, -2, 0, 6, 2);
    },
    mag() {
      seg(6, 6, 19, 19, 7);
      disc(-4, -4, 13, 'rgba(255,255,255,0.75)', 4);
    },
    q() {
      ctx.font = `900 46px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      ctx.strokeText('?', 0, 0);
      ctx.fillStyle = RED;
      ctx.fillText('?', 0, 0);
    },
    trophy() {
      disc(-13, -8, 6, PAPER, 3);
      disc(13, -8, 6, PAPER, 3);
      body(-3, 2, 6, 10, 1, INK);
      body(-10, 12, 20, 6, 2, INK);
      poly([[-13, -18], [13, -18], [9, 2], [0, 6], [-9, 2]], '#e8b64c');
    },
    cone() {
      poly([[0, -20], [11, 12], [-11, 12]], '#ff7a1a');
      seg(-6, -1, 6, -1, 4, PAPER);
      body(-16, 11, 32, 6, 2, INK);
    },
    watch() {
      body(-3, -22, 6, 7, 1, INK);
      disc(0, 0, 15, PAPER, 3.5);
      seg(0, 0, 0, -9, 2.5);
      seg(0, 0, 6, 3, 2.5, RED);
    },
    tee() {
      poly([[-8, -15], [-21, -8], [-15, 2], [-10, -1], [-10, 17], [10, 17], [10, -1], [15, 2], [21, -8], [8, -15], [0, -10]], '#f4f1ea');
      if (eyeImg) ctx.drawImage(eyeImg, -6, -4, 12, 12);
    },
    cap() {
      ctx.beginPath();
      ctx.arc(0, 4, 15, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#e07b4a';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      body(8, 1, 20, 6, 3, '#e07b4a');
    },
    bag() {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -8, 7, Math.PI, 0);
      ctx.stroke();
      body(-13, -8, 26, 25, 3, RED);
    },
    pencil() {
      poly([[12, -6], [25, 0], [12, 6]], SKIN);
      body(-22, -6, 34, 12, 2, '#ffd84a');
      body(-24, -6, 7, 12, 2, RED);
    },
    book() {
      body(-17, -13, 34, 26, 3, '#3d6fd8');
      body(-11, -8, 22, 16, 1, PAPER);
      seg(-7, -3, 7, -3, 2);
      seg(-7, 3, 4, 3, 2);
    },
    grad() {
      body(-10, 0, 20, 11, 3, INK);
      poly([[0, -13], [23, -3], [0, 7], [-23, -3]], INK);
      seg(18, -3, 18, 12, 2.5, RED);
    },
  };
  const FLYERS = [
    { who: 0, pose: 'wave', shirt: '#8d9484', u: 0.1, r: 1.34, w: 0.34, ph: 0.2 },
    { who: 1, pose: 'cheer', shirt: '#b9b3dc', u: 0.36, r: 1.12, w: 0.4, ph: 1.2 },
    { who: 2, pose: 'wave', shirt: '#f4f1ea', u: 0.58, r: 0.92, w: 0.46, ph: 2.3 },
    { who: 3, pose: 'photo', shirt: '#26262a', u: 0.22, r: 1.28, w: 0.3, ph: 3.3 },
    { who: 4, pose: 'fly', shirt: '#aeb3ad', u: 0.72, r: 0.84, w: 0.5, ph: 4.3 },
    { who: 5, pose: 'cheer', shirt: '#26262a', u: 0.46, r: 1.24, w: 0.37, ph: 5.4 },
    // cada capa arrastra objetos de su temática
    ...layers.flatMap((L) => (THEME[L.ch.theme] || []).map((kind, j) => ({ kind, layer: L, j, w: 0.55 + 0.13 * j + 0.05 * L.i, ph: L.i * 1.3 + j * 2.1 }))),
  ];
  const SKIN = '#f0c8a6';
  // Manga con mano: borde blanco de pegatina, tinta y color.
  const arm = (pts, shirt, w = 11) => {
    for (const [c, lw] of [['#fff', w + 9], [INK, w + 4.5], [shirt, w]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  };
  const hand = ([hx, hy]) => {
    disc(hx, hy, 9.5, '#fff', 0);
    disc(hx, hy, 6.5, SKIN, 2.2);
  };
  const shape = (draw, fill) => {
    // la misma forma tres veces: halo blanco, tinta y relleno
    ctx.lineJoin = 'round';
    for (const [c, lw] of [['#fff', 9], [INK, 4.5]]) {
      ctx.beginPath();
      draw();
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.beginPath();
    draw();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  // Una persona del equipo flotando: cabeza grande recortada de su foto y cuerpo pequeño, estilo pegatina.
  function person(f, sec) {
    const wv = CALM ? 0 : Math.sin(sec * 7 + f.ph);
    const kick = CALM ? 0 : Math.sin(sec * 3 + f.ph) * 5;
    const P = f.pose;
    const dark = f.shirt === '#26262a';
    // piernas dobladas hacia atrás, como flotando
    for (const [x, dx] of [[-7, -9 - kick], [7, 9 + kick]]) {
      arm([[x, 22], [x + dx * 0.5, 36], [x + dx, 46]], '#33343c', 10);
      shape(() => ctx.roundRect(x + dx - 9, 43, 19, 10, 5), RED);
      ctx.fillStyle = '#fff';
      ctx.fillRect(x + dx - 7, 50, 15, 2.5);
    }
    // 'photo': las manos ya vienen en el recorte de la foto; solo se dibujan las mangas hasta ellas
    const back = P === 'photo' ? [[-16, -12], [-26, -16], [-35, -21]] : P === 'cheer' ? [[-16, -12], [-27, -24], [-32, -40 - wv * 4]] : P === 'fly' ? [[-16, -10], [-28, 0], [-38, 8]] : [[-16, -10], [-27, -2], [-31, 10 + wv * 2]];
    arm(back, f.shirt);
    if (P !== 'photo') hand(back[2]);
    // sudadera: hombros redondos, algo más ancha abajo, bolsillo y cordones
    shape(() => {
      ctx.moveTo(-17, -20);
      ctx.quadraticCurveTo(0, -27, 17, -20);
      ctx.quadraticCurveTo(22, 4, 19, 24);
      ctx.quadraticCurveTo(0, 29, -19, 24);
      ctx.quadraticCurveTo(-22, 4, -17, -20);
    }, f.shirt);
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,16,0.3)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-10, 22);
    ctx.quadraticCurveTo(-9, 13, 0, 13);
    ctx.quadraticCurveTo(9, 13, 10, 22);
    ctx.moveTo(-4, -20);
    ctx.lineTo(-5, -10);
    ctx.moveTo(4, -20);
    ctx.lineTo(5, -10);
    ctx.stroke();
    if (eyeImg) {
      disc(0, -1, 8.6, '#fff', 0);
      ctx.drawImage(eyeImg, -8, -9, 16, 16);
    }
    const front = P === 'photo' ? [[16, -12], [27, -16], [37, -21]] : P === 'salute' ? [[16, -12], [30, -18], [20, -40]] : P === 'fly' ? [[16, -12], [30, -24], [44, -36]] : [[16, -12], [28, -24], [34 + wv * 6, -42]];
    arm(front, f.shirt);
    // cabeza: la barbilla se apoya en el cuello de la sudadera
    const img = team[f.who], h = heads[f.who];
    if (img && h) {
      const k = 50 / h.face;
      ctx.save();
      ctx.translate(0, -17);
      ctx.rotate(CALM ? 0 : Math.sin(sec * 2.2 + f.ph) * 0.07);
      ctx.drawImage(img, -h.cx * k, -h.cy * k, h.w * k, h.h * k);
      ctx.restore();
    }
    if (P !== 'photo') hand(front[2]);
  }
  function drawFlyers(sec, t, frontPass) {
    // Entrada: cada uno llega volando desde fuera de la pantalla, atrapado por el embudo. Viene en espiral,
    // dando tumbos, y se va cerrando hasta quedar en su órbita de siempre.
    let n = -1;
    for (const f of FLYERS) {
      n++;
      const e = CALM ? 1 : clamp((t - 700 - n * 130) / 2100, 0, 1);
      if (e <= 0) continue;
      const far = (1 - e) * (1 - e); // 1 lejos, 0 ya en órbita
      const a0 = clamp(e * 5, 0, 1);
      const a = f.ph + (CALM ? 0 : sec * f.w) - far * 5.5;
      const sa = Math.sin(a);
      if (sa < 0 !== frontPass) continue;
      const u = f.layer ? f.layer.y0 + f.layer.band * (0.2 + 0.3 * f.j) : f.u;
      const [ox, oz] = axis(u, sec);
      const r = (f.r ?? radius(u) * 1.08 + 0.1 + 0.05 * f.j) + far * 4.5;
      const y = u * G.H + (CALM ? 0 : Math.sin(sec * 1.3 + f.ph) * 0.06) - far * 0.5;
      const P = project(ox + r * Math.cos(a), y, oz + r * sa);
      const s = (G.S / 270) * P[3] * (f.pose ? (G.wide ? 0.76 : 0.56) : G.wide ? 0.8 : 0.6);
      ctx.save();
      ctx.translate(P[0], P[1]);
      ctx.scale(frontPass || f.pose ? s : -s, s); // el material se voltea por detrás; las caras, nunca
      ctx.rotate(CALM ? -0.2 : Math.sin(sec * 1.7 + f.ph) * (f.pose ? 0.3 : 0.35) - 0.15 + far * (n % 2 ? 7 : -7));
      ctx.globalAlpha = a0 * (frontPass ? 1 : f.pose ? 0.8 : 0.5) * (hover && hover.layer !== f.layer ? 0.4 : 1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (f.pose) person(f, sec);
      else if (ICONS[f.kind]) ICONS[f.kind]();
      else if (f.kind === 'clap') {
        body(-24, -12, 48, 30, 3, INK);
        ctx.save();
        ctx.translate(-24, -12);
        ctx.rotate(-0.35);
        body(0, -11, 48, 10, 2, INK);
        ctx.fillStyle = PAPER;
        for (let i = 0; i < 4; i++) ctx.fillRect(4 + i * 12, -9, 5, 6);
        ctx.restore();
        ctx.fillStyle = PAPER;
        ctx.fillRect(-18, -2, 36, 2);
        ctx.fillRect(-18, 6, 22, 2);
      } else if (f.kind === 'drone') {
        body(-14, -6, 28, 12, 5, INK);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-30, -8);
        ctx.lineTo(30, -8);
        ctx.stroke();
        ctx.fillStyle = 'rgba(17,17,16,0.3)';
        for (const x of [-30, 30]) {
          ctx.beginPath();
          ctx.ellipse(x, -11, 15, 3, 0, 0, 6.3);
          ctx.fill();
        }
        ctx.fillStyle = RED;
        ctx.fillRect(-3, 6, 6, 5);
      } else {
        body(-20, -13, 40, 26, 4, INK);
        body(20, -8, 14, 16, 2, INK);
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.arc(-12, -6, 3, 0, 6.3);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // Rótulo de cada capa, a un lado, con una línea hasta su anillo.
  function drawLabels(sec, t) {
    const wide = G.wide;
    for (const L of layers) {
      const u = L.y0 + L.band / 2;
      const [ox, oz] = axis(u, sec);
      const right = wide ? true : L.i % 2 === 1 || L.i === 0;
      const side = right ? 1 : -1;
      const edge = project(ox + side * radius(u) * (L.pop || 0), u * G.H, oz);
      const a = clamp((t - 900 - L.i * 120) / 500, 0, 1) * (hover && hover.layer !== L ? 0.4 : 1);
      if (a <= 0) continue;
      const hot = hover && hover.layer === L;
      const big = L.i === 0 ? (wide ? 21 : 15) : wide ? 15 : 12;
      const tx = wide ? Math.min(G.cx + G.S * 1.52, view.w - 250) : right ? view.w - 12 : 12;
      const ty = wide ? G.yTop + (u * G.H * Math.cos(TILT)) * G.S * 0.98 : edge[1];
      const narrowTop = !wide && L.i === 0;
      const lx = narrowTop ? 14 : tx;
      const ly = narrowTop ? view.top + 28 : ty;
      ctx.globalAlpha = a;
      ctx.textBaseline = 'middle';
      ctx.textAlign = wide || narrowTop ? 'left' : right ? 'right' : 'left';
      ctx.font = `800 ${big}px ${FONT}`;
      const nw = ctx.measureText(L.ch.name).width;
      if (!narrowTop) {
        ctx.strokeStyle = hot ? RED : 'rgba(17,17,16,0.4)';
        ctx.lineWidth = hot ? 2 : 1.2;
        ctx.setLineDash([2, 5]);
        ctx.lineDashOffset = 0;
        ctx.beginPath();
        ctx.moveTo(edge[0] + side * 6, edge[1]);
        ctx.lineTo(wide ? tx - 12 : tx - side * (nw + 8), ty);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = hot ? RED : INK;
        ctx.beginPath();
        ctx.arc(edge[0] + side * 6, edge[1], 3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (wide) {
        // ficha de escritorio, solo tipografía: un filete a la izquierda, nombre con su lema, cifras y barra
        ctx.fillStyle = L.i === 0 || hot ? RED : INK;
        ctx.fillRect(tx - 4, ty - 15, 3, 48);
        const x = tx + 10;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.font = `800 ${big}px ${FONT}`;
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 6;
        ctx.strokeText(L.ch.name, x, ty + 1);
        ctx.fillStyle = hot && hover.link ? RED : INK;
        ctx.fillText(L.ch.name, x, ty + 1);
        if (L.ch.tag) {
          ctx.font = `600 11px ${FONT}`;
          ctx.fillStyle = 'rgba(17,17,16,0.5)';
          ctx.fillText(L.ch.tag, x + nw + 9, ty + 1);
        }
        const fans = fmtCount(L.ch.fans);
        ctx.font = `800 13px ${FONT}`;
        ctx.fillStyle = L.i === 0 ? RED : INK;
        ctx.fillText(fans, x, ty + 20);
        const fw2 = ctx.measureText(fans).width;
        ctx.font = `600 11px ${FONT}`;
        ctx.fillStyle = 'rgba(17,17,16,0.55)';
        ctx.fillText(`粉丝　${L.ch.count} 支视频`, x + fw2 + 4, ty + 20);
        // barra: proporción de seguidores frente al canal principal (raíz, para que los pequeños se vean)
        const full = 170, grow = CALM ? 1 : outCubic((t - 1300 - L.i * 120) / 700);
        const frac = Math.sqrt(L.ch.fans / layers[0].ch.fans);
        ctx.fillStyle = 'rgba(17,17,16,0.1)';
        ctx.fillRect(x, ty + 28, full, 4);
        ctx.fillStyle = L.i === 0 || hot ? RED : INK;
        ctx.fillRect(x, ty + 28, full * frac * grow, 4);
        L.label = [tx - 18, ty - 20, full + 60, 56];
        ctx.globalAlpha = 1;
        continue;
      }
      ctx.lineJoin = 'round';
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 6;
      ctx.strokeText(L.ch.name, lx, ly);
      ctx.fillStyle = hot && hover.link ? RED : INK;
      ctx.fillText(L.ch.name, lx, ly);
      ctx.font = `600 ${wide ? 11.5 : 10}px ${FONT}`;
      ctx.fillStyle = 'rgba(17,17,16,0.6)';
      const sub = `${fmtCount(L.ch.fans)}粉丝  ${L.ch.count}支视频`;
      ctx.strokeText(sub, lx, ly + big * 0.6 + 9);
      ctx.fillText(sub, lx, ly + big * 0.6 + 9);
      if (wide && L.ch.tag) ctx.fillText(L.ch.tag, lx, ly + big * 0.6 + 25);
      const bw = Math.max(nw, ctx.measureText(sub).width) + 12;
      const left = ctx.textAlign === 'right' ? lx - bw : lx - 6;
      L.label = [left, ly - big, bw + 6, big * 1.6 + (wide ? 38 : 20)];
      ctx.globalAlpha = 1;
    }
  }

  function hit(x, y) {
    for (const L of layers) {
      const l = L.label;
      if (l && x >= l[0] && x <= l[0] + l[2] && y >= l[1] && y <= l[1] + l[3]) return { layer: L, link: true };
    }
    for (let i = drawn.length - 1; i >= 0; i--) {
      const { m, hw, hh, L, tile } = drawn[i];
      const det = m[0] * m[3] - m[1] * m[2];
      if (Math.abs(det) < 1e-6) continue;
      const dx = x - m[4], dy = y - m[5];
      const lx = (dx * m[3] - dy * m[2]) / det, ly = (dy * m[0] - dx * m[1]) / det;
      if (Math.abs(lx) <= hw * 1.07 && Math.abs(ly) <= hh * 1.09) return { layer: L, tile };
    }
    return null;
  }

  function pick(x, y) {
    hover = hit(x, y);
    canvas.classList.toggle('pointing', !!hover);
    if (hover?.tile) card.show(hover.tile.t.v, x, y, hover.layer.ch.name);
    else card.hide();
  }

  canvas.style.cursor = 'default';
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') pointer = [e.offsetX, e.offsetY];
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = hover = null;
    card.hide();
    canvas.classList.remove('pointing');
  });
  canvas.addEventListener('click', (e) => {
    const h = hit(e.offsetX, e.offsetY);
    if (h?.link) open(`https://space.bilibili.com/${h.layer.ch.mid}`, '_blank', 'noopener');
    else if (h?.tile) open(videoUrl(h.tile.t.v), '_blank', 'noopener');
  });
  addEventListener('resize', () => visible && resize());

  return {
    setVideos(videos) {
      const main = layers.find((L) => L.ch.main);
      if (main) {
        main.ch.count = videos.length;
        setPool(main, videos);
      }
    },
    setVisible(v) {
      const was = visible;
      visible = v;
      if (!v) {
        hover = pointer = null;
        return;
      }
      resize();
      if (!started) {
        started = true;
        layers.forEach(request);
      }
      introAt = performance.now() + 200;
      last = performance.now();
      if (!was) requestAnimationFrame(frame);
    },
  };
}
