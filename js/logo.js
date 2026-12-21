// El logo formado por todos los vídeos. Unidades: el lienzo de la máscara va de -1 a 1
// y el círculo exterior del logo tiene radio 0,96.
import { $, clamp, smooth, thumb, videoUrl, loadImage, makeQueue, card, Camera, fitCanvas, fmtDate, fmtCount } from './common.js';

const AR = 9 / 16; // alto / ancho de cada miniatura
const GRID = 256; // resolución con la que se consulta la máscara
const MIN_COVER = 0.35; // parte de la celda que debe caer dentro del logo
const GAP = 0.05;
const VEIL = 0.68; // cuánto se oscurecen las miniaturas vistas de lejos
const DAY = 86400;
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches; // sin vuelos ni giros
const POP_MS = 1100; // tiempo en color tras aterrizar
const FLY_MS = 1900;
const FIN_MS = 2200; // remate al completar la historia // vuelo de cada vídeo hasta su celda
const GUSTS = 16; // rachas de viento visibles durante la tormenta
const PLAY_SECONDS = 20; // lo que dura la historia completa

export async function initLogo() {
  const canvas = $('#logo');
  const ctx = canvas.getContext('2d');
  const mask = await loadImage('assets/mask.png');

  // Cobertura del logo, para decidir qué celdas de la rejilla se ocupan.
  const probe = document.createElement('canvas');
  probe.width = probe.height = GRID;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  pctx.drawImage(mask, 0, 0, GRID, GRID);
  const pixels = pctx.getImageData(0, 0, GRID, GRID).data;
  const alpha = new Uint8Array(GRID * GRID);
  for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
  const alphaAt = (x, y) => {
    const i = Math.floor(((x + 1) / 2) * GRID);
    const j = Math.floor(((y + 1) / 2) * GRID);
    return i < 0 || j < 0 || i >= GRID || j >= GRID ? 0 : alpha[j * GRID + i] / 255;
  };

  function scan(w, out) {
    const h = w * AR;
    const rows = Math.ceil(1 / h);
    const cols = Math.ceil(1 / w) + 1;
    let n = 0;
    for (let j = -rows; j < rows; j++) {
      const y = (j + 0.5) * h;
      const off = j & 1 ? w / 2 : 0;
      for (let i = -cols; i < cols; i++) {
        const x = (i + 0.5) * w + off;
        if (x * x + y * y > 1.15) continue;
        let c = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) c += alphaAt(x + (a * w) / 3, y + (b * h) / 3);
        c /= 9;
        if (c >= MIN_COVER) {
          n++;
          out?.push({ x, y, c });
        }
      }
    }
    return n;
  }

  // Para N vídeos: el tamaño de miniatura más grande con el que caben N celdas en el logo.
  // Así, cada vídeo nuevo encoge un poco la rejilla y todo se recoloca.
  const layouts = new Map();
  function layoutFor(n) {
    if (layouts.has(n)) return layouts.get(n);
    let lo = 0.004;
    let hi = 1.6;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      if (scan(mid) >= n) lo = mid;
      else hi = mid;
    }
    let cells = [];
    let w = lo;
    for (;;) {
      cells = [];
      if (scan(w, cells) >= n) break;
      w *= 0.995;
    }
    cells.sort((a, b) => b.c - a.c);
    cells.length = n;
    // Orden en espiral desde el centro: anillos del grosor de una miniatura y, dentro de cada uno,
    // por ángulo. Dos celdas seguidas son vecinas, así que al entrar un vídeo nuevo en el centro
    // todas las miniaturas avanzan un paso girando, en vez de cruzar el logo.
    for (const c of cells) c.k = Math.floor(Math.hypot(c.x, c.y) / w) + (Math.atan2(c.y, c.x) + Math.PI) / (2 * Math.PI);
    cells.sort((a, b) => a.k - b.k);
    const layout = { w, h: w * AR, cells };
    layouts.set(n, layout);
    return layout;
  }

  // Estado
  const tiles = new Map(); // bvid -> miniatura animada
  let videos = [];
  let sortMode = 'date';
  let query = '';
  let hover = null;
  let minDay = 0;
  let maxDay = 1;
  let day = 1;
  let atEnd = true;
  let limitTs = 0;
  let popUntil = 0;
  let finale = 0;
  let hoverIn = 0;
  let reshuffle = false;
  let eraHold = 0;
  let storm = 0; // intensidad del viento: 1 mientras se reproduce, 0 en calma
  let bolt = null; // rayo en curso: { at, pts }
  let nextBolt = 0;


  let eraTop = '';
  // Barras por año: las reproducciones que lleva cada año hasta el día mostrado, sobre el
  // máximo anual de toda la historia. El año en curso va en rojo y crece en directo.
  function eraBars(all, set, current) {
    const yearOf = (v) => new Date(v.created * 1000).getFullYear();
    const totals = new Map();
    for (const v of all) totals.set(yearOf(v), (totals.get(yearOf(v)) ?? 0) + v.play);
    const years = [...totals.keys()].sort((a, b) => a - b);
    const max = Math.max(...totals.values());
    const sums = new Map();
    for (const v of set) sums.set(yearOf(v), (sums.get(yearOf(v)) ?? 0) + v.play);
    const box = $('#era-bars');
    if (box.children.length !== years.length) {
      box.replaceChildren(...years.map(() => document.createElement('i')));
      $('#era-y0').textContent = years[0];
      $('#era-y1').textContent = years[years.length - 1];
    }
    years.forEach((y, i) => {
      const bar = box.children[i];
      bar.style.height = `${((sums.get(y) ?? 0) / max) * 100}%`;
      bar.classList.toggle('now', y === current);
    });
  }

  // Rellena las tres cifras del panel y el vídeo más visto del conjunto.
  function eraStats(set, cells, topLabel) {
    cells.forEach(([value, label], i) => {
      const id = ['n', 'plays', 'total'][i];
      $(`#era-${id}`).textContent = value;
      $(`#era-${id}-label`).textContent = label;
    });
    const top = set.reduce((a, v) => (!a || v.play > a.play ? v : a), null);
    $('.era-top').classList.toggle('on', !!top);
    if (!top) return;
    $('#era-top-label').textContent = topLabel;
    $('#era-top-plays').textContent = `${fmtCount(top.play)}播放`;
    if (eraTop === top.bvid) return;
    eraTop = top.bvid;
    // Relevo: el nuevo líder entra con un pequeño salto.
    const el = $('.era-top');
    el.classList.remove('swap');
    void el.offsetWidth;
    el.classList.add('swap');
    $('#era-top-title').textContent = top.title;
    // La miniatura anterior se oculta hasta que carga la nueva, para que no acompañe a otro título.
    const img = $('#era-top-img');
    img.style.opacity = 0;
    img.onload = () => (img.style.opacity = 1);
    img.src = thumb(top.pic, 320, 180);
  }
  let fin = 0; // inicio del remate: giro del logo y onda de color
  let arm = false;
  let solid = 1; // cuánto se rellena la silueta entera (1 con la historia completa)
  let chrono = [];
  let playing = null;
  let view = { w: 0, h: 0, dpr: 1 };
  let dirty = true;
  let visible = true;
  let last = performance.now();
  const enqueue = makeQueue(28);

  const cam = new Camera(canvas, {
    maxZoom: 16,
    bounds: [-0.96, -0.96, 0.96, 0.96],
    onChange: () => (dirty = true),
    onHover: (x, y) => setHover(x == null ? null : pick(x, y), x, y),
    onTap: (x, y, e) => {
      const t = pick(x, y);
      if (!t) return setHover(null);
      if (e.pointerType === 'mouse' || hover === t) window.open(videoUrl(t.v), '_blank', 'noopener');
      else setHover(t, x, y);
    },
  });

  function pick(x, y) {
    const [wx, wy] = cam.toWorld(x, y);
    if (alphaAt(wx, wy) < 0.5) return null;
    for (const t of tiles.values()) {
      if (t.ta < 0.5) continue;
      if (Math.abs(wx - t.x) <= t.w / 2 && Math.abs(wy - t.y) <= t.h / 2) return t;
    }
    return null;
  }

  function setHover(t, x, y) {
    if (hover !== t) {
      dirty = true;
      hoverIn = 0;
    }
    hover = t;
    canvas.classList.toggle('pointing', !!t);
    if (t) card.show(t.v, x + canvas.offsetLeft, y + canvas.offsetTop);
    else card.hide();
  }

  const sorters = {
    date: (a, b) => b.created - a.created,
    play: (a, b) => b.play - a.play,
    length: (a, b) => b.length - a.length,
  };

  function relayout() {
    const limit = atEnd ? Infinity : limitTs;
    const shown = videos.filter((v) => v.created <= limit);
    const latest = shown.reduce((a, v) => (!a || v.created > a.created ? v : a), null);
    // Cada vídeo tiene su sitio fijo en el logo completo. Al recorrer la historia no se mueve
    // nada: las miniaturas se van encendiendo en su sitio, por orden de publicación.
    const all = [...videos].sort(sorters[sortMode]);
    const { w, h, cells } = layoutFor(all.length);
    const q = query.trim().toLowerCase();
    const present = new Set();
    const now = performance.now();
    all.forEach((v, i) => {
      const cell = cells[i];
      let t = tiles.get(v.bvid);
      if (!t) {
        t = { v, x: cell.x, y: cell.y, w, h, a: 0, fade: 0, img: null };
        tiles.set(v.bvid, t);
        enqueue(() =>
          loadImage(thumb(v.pic, 192, 108)).then(
            (img) => {
              t.img = img;
              dirty = true;
            },
            () => {},
          ),
        );
      }
      t.v = v;
      if (reshuffle && (t.tx !== cell.x || t.ty !== cell.y)) {
        // Sin viajes cruzando el logo: aparece ya en su nuevo sitio, en onda desde el centro.
        t.x = cell.x;
        t.y = cell.y;
        t.w = w;
        t.h = h;
        t.a = 0;
        t.delay = now + (CALM ? 0 : Math.hypot(cell.x, cell.y) * 620);
      }
      t.tx = cell.x;
      t.ty = cell.y;
      t.tw = w;
      t.th = h;
      t.match = !q || v.title.toLowerCase().includes(q);
      const was = t.ta;
      t.ta = v.created > limit ? 0 : t.match ? 1 : 0.12;
      if (playing && was === 0 && t.ta > 0) {
        if (CALM) t.born = now;
        else t.fly = now;
        t.arm = arm = !arm;
        t.a = t.ta;
        popUntil = now + FLY_MS + POP_MS + 100;
      } else if (t.ta === 0) t.fly = 0;
      present.add(v.bvid);
    });
    for (const [id, t] of tiles) if (!present.has(id)) t.ta = 0;
    if (hover && hover.ta < 0.5) setHover(null);

    // La fecha viaja en una etiqueta sobre el cursor y solo se ve al recorrer la historia.
    $('#when-date').textContent = fmtDate(limitTs);
    $('.dock').classList.toggle('scrub', !atEnd);
    // Rótulo grande del año mientras se recorre la historia.
    $('#era').classList.toggle('on', (!atEnd && !!latest) || now < eraHold);
    // Al terminar, el panel pasa a las cifras de toda la historia.
    if (atEnd && now < eraHold) {
      eraStats(all, [
        [all.length, '全部视频'],
        [fmtCount(all.reduce((a, v) => a + v.play, 0)), '总播放'],
        [`${Math.round(all.reduce((a, v) => a + v.length, 0) / 3600)}`, '小时内容'],
      ], '历史播放最高');
      eraBars(all, all, null);
    }
    if (!atEnd && latest) {
      const yearEl = $('#era-year');
      const year = String(new Date(limitTs * 1000).getFullYear());
      if (yearEl.textContent !== year) {
        yearEl.textContent = year;
        yearEl.classList.remove('tick');
        void yearEl.offsetWidth;
        yearEl.classList.add('tick');
      }
      // Lo que lleva el año hasta este día, y su vídeo más visto: datos que da tiempo a leer.
      const from = new Date(Number(year), 0, 1) / 1000;
      const ofYear = shown.filter((v) => v.created >= from);
      eraStats(ofYear, [
        [ofYear.length, '本年视频'],
        [fmtCount(ofYear.reduce((a, v) => a + v.play, 0)), '本年播放'],
        [shown.length, '累计视频'],
      ], '本年播放最高');
      eraBars(all, shown, Number(year));
    }
    const hits = q ? shown.filter((v) => v.title.toLowerCase().includes(q)).length : 0;
    $('#when-count').textContent = q ? `${hits} 个结果` : '';
    const ratio = (day - minDay) / Math.max(1, maxDay - minDay);
    $('.dock').style.setProperty('--fill', `${ratio * 100}%`);
    $('.dock').style.setProperty('--f', ratio);
    dirty = true;
  }

  function resize() {
    view = fitCanvas(canvas);
    const top = $('header').offsetHeight;
    const floor = $('.dock').getBoundingClientRect().top;
    const bottom = view.h - floor + 14;
    const availH = Math.max(200, view.h - top - bottom);
    const k = Math.min(view.w - 16, availH) / 2;
    cam.setHome({ k, cx: view.w / 2, cy: top + availH / 2 });
    dirty = true;
  }

  function drawMask() {
    ctx.drawImage(mask, cam.cx - cam.k, cam.cy - cam.k, cam.k * 2, cam.k * 2);
  }

  function drawTile(t, alphaMul = 1, scale = 1) {
    const w = t.w * (1 - GAP) * cam.k * scale;
    const h = t.h * (1 - GAP) * cam.k * scale;
    const x = cam.cx + t.x * cam.k - w / 2;
    const y = cam.cy + t.y * cam.k - h / 2;
    if (x > view.w || y > view.h || x + w < 0 || y + h < 0) return null;
    ctx.globalAlpha = alphaMul;
    ctx.drawImage(t.img, x, y, w, h);
    return [x, y, w, h];
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible) return;

    if (playing) {
      // Avanza vídeo a vídeo a ritmo constante: el logo crece de forma continua
      // aunque los primeros años tengan pocas subidas. Arranca suave.
      const total = chrono.length;
      playing.t += dt;
      // Los primeros vídeos entran de uno en uno, luego acelera, y frena para los últimos.
      const ramp = 0.08 + 0.92 * smooth(0.4, 3, playing.t);
      const brake = Math.min(1, (total - playing.i + 3) / 22);
      playing.i += dt * Math.max(4, (total / PLAY_SECONDS) * 1.12 * ramp * brake);
      const n = Math.min(total, Math.floor(playing.i));
      if (n !== playing.n) {
        playing.n = n;
        if (n >= total) {
          atEnd = true;
          day = maxDay;
          stopPlay();
          finale = now + (CALM ? 0 : FLY_MS);
          eraHold = now + FLY_MS + FIN_MS + 1600;
        } else {
          atEnd = false;
          limitTs = chrono[Math.max(0, n - 1)].created;
          day = Math.floor(limitTs / DAY);
        }
        slider.value = day;
        relayout();
      }
    }

    // Remate: cuando aterriza el último vídeo, el logo ya completo da un pequeño latido.
    if (finale && now >= finale) {
      finale = 0;
      if (!CALM) fin = now;
      if (!CALM && Math.abs(cam.zoom - 1) < 0.02) {
        cam.k = cam.home.k * 1.06;
        cam.flyTo(cam.home, FIN_MS);
      }
    }
    let moving = cam.tick(now);
    const ease = 1 - Math.exp(-dt * 7);
    for (const [id, t] of tiles) {
      // Cada vídeo tiene su órbita fija en la tormenta (dos números propios, sacados de su id).
      if (t.o1 === undefined) {
        let h = 2166136261;
        for (let c = 0; c < id.length; c++) h = Math.imul(h ^ id.charCodeAt(c), 16777619);
        t.o1 = ((h >>> 0) % 10007) / 10007;
        t.o2 = ((h >>> 9) % 7919) / 7919;
        t.orb = 0;
      }
      // Mientras se reproduce, los vídeos que aún no han llegado giran en la tormenta.
      const orbTo = playing && t.ta === 0 && !CALM ? 1 : 0;
      if (Math.abs(orbTo - t.orb) > 0.002) {
        t.orb += (orbTo - t.orb) * (1 - Math.exp(-dt * 2.2));
        moving = true;
      } else t.orb = orbTo;
      // Al arrancar, el vídeo deja su celda en el acto: lo que se ve es él mismo saliendo hacia
      // la tormenta, no un resto de celdas negras apagándose.
      if (orbTo && t.a > 0) t.a = 0;
      if (t.img && t.fade < 1) {
        t.fade = Math.min(1, t.fade + dt * 2.5);
        moving = true;
      }
      const dx = t.tx - t.x;
      const dy = t.ty - t.y;
      const dw = t.tw - t.w;
      const waiting = t.delay && now < t.delay;
      if (waiting) moving = true;
      const da = waiting ? 0 : t.ta - t.a;
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dw) > 1e-4 || Math.abs(da) > 0.004) {
        t.x += dx * ease;
        t.y += dy * ease;
        t.w += dw * ease;
        t.h += (t.th - t.h) * ease;
        t.a += da * ease;
        moving = true;
      } else if (t.ta === 0 && t.a !== 0) {
        t.a = 0;
      }
    }
    const solidTo = atEnd && !playing && !finale ? 1 : 0;
    if (Math.abs(solidTo - solid) > 0.003) {
      solid += (solidTo - solid) * (1 - Math.exp(-dt * 4));
      moving = true;
    } else solid = solidTo;
    if (hover && hoverIn < 1) {
      hoverIn = Math.min(1, hoverIn + (1 - hoverIn) * (1 - Math.exp(-dt * 16)) + 0.002);
      moving = true;
    }
    if (eraHold && now > eraHold) {
      eraHold = 0;
      if (atEnd) $('#era').classList.remove('on');
    }
    if (fin && now - fin >= FIN_MS) {
      fin = 0;
      dirty = true;
    }
    const stormTo = !CALM && (playing || now < popUntil - POP_MS) ? 1 : 0;
    if (Math.abs(stormTo - storm) > 0.004) storm += (stormTo - storm) * (1 - Math.exp(-dt * 2.5));
    else storm = stormTo;
    if (now < popUntil || finale || fin || storm > 0) moving = true;
    if (!moving && !dirty) return;
    dirty = false;

    const { dpr } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, view.w, view.h);
    ctx.imageSmoothingQuality = 'high';

    // Remate: el logo completo da una vuelta entera, como un huracán, mientras una onda
    // de color lo recorre del centro hacia fuera.
    const fp = fin ? (now - fin) / FIN_MS : 0;
    if (fin) {
      const e = fp < 0.5 ? 4 * fp * fp * fp : 1 - Math.pow(-2 * fp + 2, 3) / 2;
      ctx.translate(cam.cx, cam.cy);
      ctx.rotate(Math.PI * 2 * e);
      ctx.translate(-cam.cx, -cam.cy);
    }

    // El logo solo existe donde ya hay vídeos: cada uno aporta su celda entera de tinta y su
    // miniatura encima. Con la historia completa, `solid` rellena además toda la silueta.
    const near = smooth(1.2, 3.4, cam.zoom);
    const landed = [];
    const flying = [];
    for (const t of tiles.values()) {
      if (t.fly) {
        if (now - t.fly >= FLY_MS) {
          t.fly = 0;
          t.born = now;
        } else {
          flying.push(t);
          continue;
        }
      }
      if (t.a > 0.01) landed.push(t);
    }
    const cells = new Path2D();
    for (const t of landed) {
      const w = t.w * cam.k + 0.6;
      const h = t.h * cam.k + 0.6;
      const x = cam.cx + t.x * cam.k - w / 2;
      const y = cam.cy + t.y * cam.k - h / 2;
      if (x > view.w || y > view.h || x + w < 0 || y + h < 0) continue;
      cells.rect(x, y, w, h);
      if (solid < 0.99) {
        ctx.globalAlpha = Math.min(1, t.a * 9) * (1 - solid);
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(x, y, w, h);
      }
      if (t.img) drawTile(t, t.a * t.fade);
    }

    // De lejos, tinta: sin color y bajo un velo negro o rojo. Al acercarse, los vídeos tal cual.
    if (near < 1) {
      ctx.globalCompositeOperation = 'saturation';
      ctx.globalAlpha = 1 - near;
      ctx.fillStyle = '#000';
      ctx.fill(cells);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = VEIL * (1 - near);
      drawMask();
    }
    if (solid > 0.01) {
      ctx.globalAlpha = solid;
      ctx.globalCompositeOperation = 'destination-over';
      drawMask();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-in';
    drawMask();
    ctx.globalCompositeOperation = 'source-over';

    if (query.trim()) for (const t of landed) if (t.img && t.match && t.ta === 1) drawTile(t, t.a * t.fade);

    if (fin) {
      const front = (1 - Math.pow(1 - fp, 2)) * 1.3;
      const fade = 1 - fp * fp * fp;
      for (const t of landed) {
        if (!t.img) continue;
        const d = Math.abs(Math.hypot(t.x, t.y) - front) / 0.22;
        if (d < 1) drawTile(t, (1 - d) * fade);
      }
    }

    // Recién aterrizados: un instante en color antes de fundirse con la tinta.
    if (now < popUntil) {
      for (const t of landed) {
        if (!t.img || !t.born || t.ta === 0) continue;
        const age = (now - t.born) / POP_MS;
        if (age < 1) drawTile(t, 1 - age * age);
      }
    }

    // Tormenta. El logo es el ojo del huracán: el viento gira a su alrededor, más rápido cuanto
    // más cerca del centro, y arrastra los vídeos en dos bandas espirales hasta su celda.
    const far = Math.hypot(view.w, view.h) / 2 / cam.k + 0.4;
    if (storm > 0) {
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#111110';
      const sec = now / 1000;
      for (let i = 0; i < GUSTS; i++) {
        // Cada racha es un jirón: varias hebras finas que ondulan cada una a su aire sobre un
        // velo ancho y muy tenue, y que nacen y mueren desvaneciéndose.
        const u = (i * 0.618034) % 1;
        const r0 = 1.12 + u * (far - 1.12);
        const a0 = i * 2.39996 + sec * (1.1 / (0.4 + r0));
        const len = 0.9 + 0.8 * ((i * 0.37) % 1);
        const pulse = 0.5 + 0.5 * Math.sin(sec / 0.9 + i * 1.7);
        const N = 18;
        for (let strand = -1; strand < 3; strand++) {
          const soft = strand < 0; // el velo
          const lift = soft ? 0 : (strand - 1) * 0.014 * (1 + u);
          const point = (n) => {
            const f = n / N;
            const wob = soft ? 0 : 0.011 * Math.sin(f * 6 + i * 2.1 + strand * 1.9 + sec * 0.8) + 0.005 * Math.sin(f * 15 + i + strand * 4 - sec * 1.3);
            const r = r0 * (1 - 0.1 * f) + lift * (0.4 + f) + wob;
            const a = a0 + len * f + (soft ? 0 : strand * 0.04);
            return [cam.cx + Math.cos(a) * r * cam.k, cam.cy + Math.sin(a) * r * cam.k];
          };
          let prev = point(0);
          for (let n = 0; n < N; n++) {
            const edge = Math.pow(Math.sin((Math.PI * (n + 0.5)) / N), 1.6);
            const next = point(n + 1);
            ctx.globalAlpha = storm * pulse * edge * (soft ? 0.022 : 0.075);
            ctx.lineWidth = soft ? 9 * edge + 2 : 0.4 + 1.1 * edge;
            ctx.beginPath();
            ctx.moveTo(prev[0], prev[1]);
            ctx.lineTo(next[0], next[1]);
            ctx.stroke();
            prev = next;
          }
        }
      }
      // Polvo arrastrado por el viento: motas con una cola corta, más rápidas cerca del ojo.
      for (let i = 0; i < 150; i++) {
        const u = (i * 0.754877) % 1;
        const r = 1.08 + u * (far - 1.08) + 0.03 * Math.sin(sec * 0.7 + i);
        const w = 0.75 / r;
        const a = i * 1.83 + sec * w;
        const tail = 0.018 + 0.05 * w;
        ctx.globalAlpha = storm * (0.04 + 0.09 * (0.5 + 0.5 * Math.sin(sec * 1.3 + i * 2.7)));
        ctx.lineWidth = 0.6 + 0.8 * ((i * 0.31) % 1);
        ctx.beginPath();
        ctx.moveTo(cam.cx + Math.cos(a - tail) * r * cam.k, cam.cy + Math.sin(a - tail) * r * cam.k);
        ctx.lineTo(cam.cx + Math.cos(a) * r * cam.k, cam.cy + Math.sin(a) * r * cam.k);
        ctx.stroke();
      }

      // Rayos: de vez en cuando cae uno desde la tormenta hasta el borde del logo. Es un trazo
      // fractal (cada tramo se parte por la mitad y se desvía), con ramas que se apagan.
      if (playing && storm > 0.7 && now > nextBolt) {
        const jag = (a, b, depth, sway) => {
          if (!depth) return [a, b];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const off = (Math.random() - 0.5) * sway * Math.hypot(dx, dy);
          const mid = [(a[0] + b[0]) / 2 - dy * off, (a[1] + b[1]) / 2 + dx * off];
          return [...jag(a, mid, depth - 1, sway), ...jag(mid, b, depth - 1, sway).slice(1)];
        };
        const a = Math.random() * Math.PI * 2;
        const a2 = a + (Math.random() - 0.5) * 0.5;
        const main = jag([Math.cos(a) * far * 0.95, Math.sin(a) * far * 0.95], [Math.cos(a2) * 1.0, Math.sin(a2) * 1.0], 6, 0.5);
        const paths = [{ pts: main, w: 1 }];
        for (let n = 0; n < 3; n++) {
          // Rama: sale de un punto del tronco y se abre hacia un lado, más corta y más fina.
          const k = 8 + Math.floor(Math.random() * (main.length - 24));
          const from = main[k];
          const dir = Math.atan2(main[k + 6][1] - from[1], main[k + 6][0] - from[0]) + (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.5);
          const len = (0.18 + Math.random() * 0.3) * (1 - k / main.length + 0.3);
          paths.push({ pts: jag(from, [from[0] + Math.cos(dir) * len, from[1] + Math.sin(dir) * len], 4, 0.55), w: 0.45 });
        }
        bolt = { at: now, paths };
        nextBolt = now + 1700 + Math.random() * 2600;
      }
      if (bolt) {
        const age = (now - bolt.at) / 520;
        if (age >= 1) bolt = null;
        else {
          // Descarga, parpadeo y resplandor que se apaga.
          const flick = age < 0.1 ? 1 : age < 0.16 ? 0.25 : age < 0.26 ? 0.9 : Math.pow(1 - (age - 0.26) / 0.74, 2) * 0.7;
          // Fogonazo: toda la escena se tiñe un instante.
          ctx.globalAlpha = 0.06 * flick;
          ctx.fillStyle = '#e1001a';
          ctx.fillRect(0, 0, view.w, view.h);
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.shadowColor = '#e1001a';
          // Tres pasadas: halo difuso, cuerpo rojo y núcleo casi blanco.
          for (const [width, alpha, color, blur] of [[9, 0.22, '#e1001a', 26], [3.4, 0.9, '#e1001a', 10], [1.3, 1, '#fff1ec', 0]]) {
            ctx.strokeStyle = color;
            ctx.shadowBlur = blur;
            for (const { pts, w } of bolt.paths) {
              // Las ramas se apagan antes que el tronco.
              ctx.globalAlpha = flick * alpha * (w < 1 ? Math.max(0, 1 - age * 2.2) : 1);
              // Por tramos, para que el trazo se afile hacia la punta.
              for (let s = 0; s < pts.length - 1; s += 4) {
                const taper = 1 - 0.65 * (s / pts.length);
                ctx.lineWidth = Math.max(0.5, width * w * taper);
                ctx.beginPath();
                for (let n = s; n <= Math.min(s + 4, pts.length - 1); n++) ctx.lineTo(cam.cx + pts[n][0] * cam.k, cam.cy + pts[n][1] * cam.k);
                ctx.stroke();
              }
            }
          }
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }
    // Los vídeos son la tormenta. Al empezar, el logo se deshace y todos pasan a girar a su
    // alrededor en dos brazos espirales; después, uno a uno por orden de fecha, el ojo los
    // absorbe hasta su celda. Ninguno aparece de la nada: siempre están en pantalla.
    const TAU = Math.PI * 2;
    const rim = Math.max(1.5, far - 0.25);
    const orbitOf = (t) => {
      const ro = 1.16 + (rim - 1.16) * Math.sqrt(t.o1);
      const a0 = (t.o2 < 0.5 ? 0 : Math.PI) - 2.6 * Math.log(ro) + (((t.o2 * 2) % 1) - 0.5) * 1.4;
      return [ro, a0, 0.42 / ro]; // radio, ángulo de partida y velocidad: más rápido cerca del ojo
    };
    // Dónde está un vídeo que gira (o que va camino de girar, con t.orb entre 0 y 1).
    const pose = (t) => {
      const [ro, a0, w] = orbitOf(t);
      const rc = Math.hypot(t.tx, t.ty);
      const ac = Math.atan2(t.ty, t.tx);
      const e = t.orb * t.orb * (3 - 2 * t.orb);
      const d0 = ((((a0 - ac) % TAU) + TAU + Math.PI) % TAU) - Math.PI;
      return [rc + (ro - rc) * e, ac + (d0 + (now / 1000) * w) * e, 1 + 0.75 * e];
    };
    // Camino de absorción: una espiral suave, siempre a favor del giro, que arranca despacio
    // desde la órbita, acelera y frena al encajar.
    const flight = (t, p) => {
      const rc = Math.hypot(t.tx, t.ty);
      const ac = Math.atan2(t.ty, t.tx);
      let d = (((ac - t.fa) % TAU) + TAU) % TAU;
      if (d < Math.PI * 0.8) d += TAU;
      const q = Math.min(1, Math.max(0, p));
      const e = q * q * q * (q * (q * 6 - 15) + 10);
      return [t.fr + (rc - t.fr) * e, t.fa + d * e, t.fs + (1 - t.fs) * e, ac];
    };
    // Sobre el panel de datos los vídeos se atenúan, para que las cifras se sigan leyendo.
    let hud = null;
    if (storm > 0 && $('#era').classList.contains('on')) {
      const a = $('#era').getBoundingClientRect();
      const b = canvas.getBoundingClientRect();
      hud = [a.left - b.left - 14, a.top - b.top - 14, a.right - b.left + 14, a.bottom - b.top + 14];
    }
    const veil = (x, y) => {
      if (!hud) return 1;
      const d = Math.max(hud[0] - x, x - hud[2], hud[1] - y, y - hud[3]);
      return 0.07 + 0.93 * smooth(0, 70, d);
    };
    const put = (t, r, a, scale, rot, alpha, shadow) => {
      const x = cam.cx + Math.cos(a) * r * cam.k;
      const y = cam.cy + Math.sin(a) * r * cam.k;
      const w = t.tw * (1 - GAP) * cam.k * scale;
      const h = t.th * (1 - GAP) * cam.k * scale;
      if (x < -w || y < -w || x > view.w + w || y > view.h + w) return;
      alpha *= veil(x, y);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      if (shadow > 0.02) {
        ctx.globalAlpha = alpha * 0.16 * shadow;
        ctx.fillStyle = '#000';
        ctx.fillRect(-w / 2 + 1.5 * scale, -h / 2 + 2.5 * scale, w, h);
      }
      ctx.globalAlpha = alpha;
      if (t.img) ctx.drawImage(t.img, -w / 2, -h / 2, w, h);
      else {
        ctx.fillStyle = '#1c1c1b';
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
      ctx.restore();
    };
    if (storm > 0 || playing) {
      for (const t of tiles.values()) {
        if (t.fly || t.orb < 0.01) continue;
        const [r, a, scale] = pose(t);
        put(t, r, a, scale, a - Math.atan2(t.ty, t.tx), (playing ? 1 : storm) * Math.min(1, t.orb * 8), 0);
      }
    }
    if (flying.length) {
      ctx.lineCap = 'round';
      for (const t of flying) {
        // Al soltarse, el vuelo parte de donde el vídeo estaba girando.
        if (t.from !== t.fly) {
          [t.fr, t.fa, t.fs] = pose(t);
          t.from = t.fly;
          t.orb = 0;
        }
        const p = (now - t.fly) / FLY_MS;
        const [r, a, scale, ac] = flight(t, p);
        const x = cam.cx + Math.cos(a) * r * cam.k;
        const y = cam.cy + Math.sin(a) * r * cam.k;
        // Estela: el tramo de espiral que acaba de recorrer.
        const speed = Math.sin(Math.PI * Math.min(1, Math.max(0, p))); // 0 al salir y al llegar
        if (speed > 0.05) {
          // Ancha y tenue junto al vídeo, se estrecha y se apaga hacia la cola.
          ctx.strokeStyle = '#111110';
          const fadeAll = speed * veil(x, y);
          const size = t.th * cam.k * scale;
          let prev = [x, y];
          for (let s = 1; s <= 7; s++) {
            const [tr, ta] = flight(t, p - s * 0.014);
            const next = [cam.cx + Math.cos(ta) * tr * cam.k, cam.cy + Math.sin(ta) * tr * cam.k];
            const k = 1 - (s - 1) / 7;
            ctx.globalAlpha = 0.07 * fadeAll * k * k;
            ctx.lineWidth = Math.max(0.6, size * 0.7 * k);
            ctx.beginPath();
            ctx.moveTo(prev[0], prev[1]);
            ctx.lineTo(next[0], next[1]);
            ctx.stroke();
            prev = next;
          }
        }
        put(t, r, a, scale, a - ac, 1, scale - 1);
      }
      ctx.globalAlpha = 1;
    }
    if (hover?.img) {
      // La miniatura bajo el cursor se levanta: crece hasta un tamaño legible si es muy pequeña.
      const grow = Math.max(1, 58 / (hover.w * cam.k));
      const r = drawTile(hover, 1, 1 + (grow - 1) * hoverIn);
      if (r) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fff';
        ctx.strokeRect(r[0] - 1, r[1] - 1, r[2] + 2, r[3] + 2);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0,0,0,.55)';
        ctx.strokeRect(r[0] - 2.5, r[1] - 2.5, r[2] + 5, r[3] + 5);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Controles
  const slider = $('#time');
  // Los extremos de la barra llevan el primer y el último año.
  function buildTimeline() {
    $('#time-from').textContent = new Date(minDay * DAY * 1000).getFullYear();
    $('#time-to').textContent = new Date(maxDay * DAY * 1000).getFullYear();
  }
  const playIcon = $('#play-icon');
  function stopPlay() {
    playing = null;
    playIcon.setAttribute('d', 'M8 5v14l11-7z');
  }
  slider.addEventListener('input', () => {
    stopPlay();
    day = Number(slider.value);
    atEnd = day >= maxDay;
    limitTs = (day + 1) * DAY - 1;
    relayout();
  });
  $('#play').addEventListener('click', () => {
    if (playing) return stopPlay();
    const from = atEnd ? 1 : Math.max(1, chrono.filter((v) => v.created <= limitTs).length);
    playing = { i: from, n: -1, t: 0 };
    playIcon.setAttribute('d', 'M7 5h4v14H7zM13 5h4v14h-4z');
  });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || !visible || e.target.closest('input, button')) return;
    e.preventDefault();
    $('#play').click();
  });
  $('#sort').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (sortMode === b.dataset.s) return;
    sortMode = b.dataset.s;
    for (const o of $('#sort').children) o.classList.toggle('on', o === b);
    reshuffle = true;
    relayout();
    reshuffle = false;
  });
  $('#q').addEventListener('input', (e) => {
    query = e.target.value;
    relayout();
  });
  addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);

  return {
    setVideos(list) {
      videos = list;
      chrono = [...videos].sort((a, b) => a.created - b.created);
      if (videos.length) {
        minDay = Math.floor(Math.min(...videos.map((v) => v.created)) / DAY);
        maxDay = Math.floor(Date.now() / 1000 / DAY);
        slider.min = minDay;
        slider.max = maxDay;
        buildTimeline();
        if (atEnd) day = maxDay;
        slider.value = clamp(day, minDay, maxDay);
      }
      relayout();
    },
    setVisible(v) {
      visible = v;
      if (v) {
        resize();
        dirty = true;
      } else {
        stopPlay();
        setHover(null);
      }
    },
  };
}
