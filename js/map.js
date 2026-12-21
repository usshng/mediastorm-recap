// Mapa de la serie 去了一趟: cada vídeo, en el lugar al que viajaron.
import { $, thumb, videoUrl, loadImage, card, Camera, fitCanvas, fmtDate } from './common.js';

const SERIES = /去了一趟/;
let R = 20; // radio de cada marcador en pantalla (menor en móvil)
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FONT = `-apple-system, 'PingFang SC', sans-serif`;

// Proyección Equal Earth (y hacia abajo, como la pantalla).
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
function project(lon, lat) {
  const t = Math.asin(M * Math.sin((lat * Math.PI) / 180));
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  return [
    ((lon * Math.PI) / 180) * Math.cos(t) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))),
    -t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)),
  ];
}
const WORLD_W = 2.7066, WORLD_H = 1.3174;

// Saca el lugar del título: "去了一趟澳洲-昆士兰" -> 昆士兰 si se conoce, si no 澳洲.
function locate(v, gaz) {
  const o = gaz.overrides?.[v.bvid];
  if (o) return { name: o.name, es: o.es, lat: o.coord[0], lon: o.coord[1], approx: !!o.approx };
  const rest = v.title.split('去了一趟')[1] || '';
  const parts = rest
    .split(/[。.（(，,！!？?\s]/)[0]
    .split(/[-—–·]/)
    .map((s) => s.replace(/[\d.]+$/, '').trim())
    .filter(Boolean);
  for (const name of [...parts].reverse()) {
    const p = gaz.places[name];
    if (p) return { name, es: p[2], lat: p[0], lon: p[1], approx: !!p[3] };
  }
  return { name: parts[0] || v.title, lost: true };
}

export async function initMap() {
  const canvas = $('#map');
  const ctx = canvas.getContext('2d');
  const list = $('#trips');
  const [rings, gaz] = await Promise.all([
    fetch('assets/world.json').then((r) => r.json()),
    fetch('data/places.json').then((r) => r.json()),
  ]);

  const land = new Path2D();
  for (const ring of rings) {
    // Un salto de más de 180° es un cruce del antimeridiano (islas de Fiyi): ese anillo se omite.
    let jump = false;
    for (let i = 2; i < ring.length; i += 2) if (Math.abs(ring[i] - ring[i - 2]) > 180) jump = true;
    if (jump) continue;
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = project(ring[i], ring[i + 1]);
      if (i) land.lineTo(x, y);
      else land.moveTo(x, y);
    }
    land.closePath();
  }
  const globe = new Path2D();
  for (let lat = -90; lat <= 90; lat += 3) globe.lineTo(...project(180, lat));
  for (let lat = 90; lat >= -90; lat -= 3) globe.lineTo(...project(-180, lat));
  globe.closePath();

  // Retícula cada 30°, para dar escala al mapa
  const grid = new Path2D();
  for (let lon = -150; lon <= 150; lon += 30) {
    for (let lat = -90; lat <= 90; lat += 3) {
      const [x, y] = project(lon, lat);
      if (lat === -90) grid.moveTo(x, y);
      else grid.lineTo(x, y);
    }
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    grid.moveTo(...project(-180, lat));
    grid.lineTo(...project(180, lat));
  }

  const base = gaz.places[gaz.base];
  const basePt = project(base[1], base[0]);

  let trips = [];
  let hover = null;
  let picked = null; // viaje elegido en la lista: su ruta queda encendida hasta tocar el mapa
  let view = { w: 0, h: 0, dpr: 1 };
  let dirty = true;
  let visible = false;
  let introAt = 0;
  let introDone = true;
  const images = new Map();

  const cam = new Camera(canvas, {
    maxZoom: 40,
    bounds: [-WORLD_W, -WORLD_H, WORLD_W, WORLD_H],
    onChange: () => (dirty = true),
    onHover: (x, y) => setHover(x == null ? null : pick(x, y), x, y),
    onTap: (x, y, e) => {
      const t = pick(x, y);
      picked = null;
      if (!t) return setHover(null);
      if (e.pointerType === 'mouse' || hover === t) window.open(videoUrl(t.v), '_blank', 'noopener');
      else setHover(t, x, y);
    },
  });

  const pick = (x, y) => trips.findLast((t) => !t.lost && Math.hypot(x - t.sx, y - t.sy) <= R + 3) || null;

  function setHover(t, x, y) {
    if (hover !== t) dirty = true;
    hover = t;
    canvas.classList.toggle('pointing', !!t);
    for (const el of list.querySelectorAll('.trip')) el.classList.toggle('on', el.dataset.id === t?.v.bvid);
    if (t && x != null) {
      const note = t.approx ? `${t.name}，位置为大致范围` : t.name;
      card.show(t.v, x + canvas.offsetLeft, y + canvas.offsetTop, note);
    } else card.hide();
  }

  function resize() {
    view = fitCanvas(canvas);
    const wide = innerWidth >= 760;
    R = wide ? 21 : 13;
    const left = 24;
    const right = wide ? 330 : 24;
    const top = $('header').offsetHeight + 10;
    const bottom = wide ? 24 : 90;
    const w = Math.max(200, view.w - left - right);
    const h = Math.max(160, view.h - top - bottom);
    const k = Math.min(w / (2 * WORLD_W), h / (2 * WORLD_H));
    cam.setHome({ k, cx: left + w / 2, cy: top + h / 2 });
  }

  // Separa los marcadores que se pisan (Londres y Reino Unido, las dos Españas, el este de China).
  function declutter() {
    const pts = trips.filter((t) => !t.lost);
    for (const t of pts) {
      t.ax = cam.cx + t.px * cam.k;
      t.ay = cam.cy + t.py * cam.k;
      t.sx = t.ax;
      t.sy = t.ay;
    }
    const min = R * 2 + 5;
    for (let it = 0; it < 40; it++) {
      let any = false;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i];
          const b = pts[j];
          let dx = b.sx - a.sx;
          let dy = b.sy - a.sy;
          // En vertical se deja más sitio, para la etiqueta.
          let d = Math.hypot(dx, dy * 0.74);
          if (d >= min) continue;
          if (d < 0.01) {
            const ang = (i * 2.4 + j) % 6.283;
            dx = Math.cos(ang);
            dy = Math.sin(ang);
            d = 1;
          }
          const push = (min - d) / 2;
          a.sx -= (dx / d) * push;
          a.sy -= (dy / d) * push;
          b.sx += (dx / d) * push;
          b.sy += (dy / d) * push;
          any = true;
        }
      }
      if (!any) break;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) return;
    const moving = cam.tick(now);
    if (!moving && !dirty && introDone && CALM) return; // el anillo de Hangzhou late: se pinta siempre
    dirty = false;
    // Entrada: los viajes salen de Hangzhou uno tras otro, por orden de fecha.
    const GAP = 95;
    const DRAW = 750;
    const since = now - introAt;
    introDone = CALM || since > trips.length * GAP + DRAW + 500;
    const routeAt = (i) => (introDone ? 1 : Math.min(1, Math.max(0, (since - i * GAP) / DRAW)));
    const popAt = (i) => {
      if (introDone) return 1;
      const p = Math.min(1, Math.max(0, (since - i * GAP - DRAW * 0.8) / 380));
      const c = 1.70158;
      return p <= 0 ? 0 : 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); // rebote
    };

    const { dpr } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);

    ctx.save();
    ctx.translate(cam.cx, cam.cy);
    ctx.scale(cam.k, cam.k);
    // el óvalo del mundo: papel algo más oscuro hacia el borde, con su filo y la retícula
    const sea = ctx.createRadialGradient(0, -0.2, 0.2, 0, 0, WORLD_W);
    sea.addColorStop(0, 'rgba(17,17,16,.025)');
    sea.addColorStop(1, 'rgba(17,17,16,.085)');
    ctx.fillStyle = sea;
    ctx.fill(globe);
    ctx.lineWidth = 1 / cam.k;
    ctx.strokeStyle = 'rgba(17,17,16,.07)';
    ctx.stroke(grid);
    ctx.strokeStyle = 'rgba(17,17,16,.22)';
    ctx.stroke(globe);
    // la tierra, con una sombra corta que la levanta del papel
    ctx.save();
    ctx.shadowColor = 'rgba(17,17,16,.28)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#161615';
    ctx.fill(land);
    ctx.restore();
    ctx.lineWidth = 0.7 / cam.k;
    ctx.strokeStyle = 'rgba(243,240,233,.28)';
    ctx.stroke(land);
    ctx.restore();

    declutter();
    const pts = trips.filter((t) => !t.lost);
    const bx = cam.cx + basePt[0] * cam.k;
    const by = cam.cy + basePt[1] * cam.k;

    // Rutas desde Hangzhou, la base del canal: arcos que se van trazando.
    ctx.lineCap = 'round';
    const focus = hover || picked;
    pts.forEach((t) => {
      const d = Math.hypot(t.ax - bx, t.ay - by);
      const f = routeAt(t.order);
      if (d < 2 || f <= 0) return;
      const mx = (bx + t.ax) / 2;
      const my = (by + t.ay) / 2 - d * 0.22;
      const on = t === focus;
      const at = (u) => {
        const v = 1 - u;
        return [v * v * bx + 2 * v * u * mx + u * u * t.ax, v * v * by + 2 * v * u * my + u * u * t.ay];
      };
      const arc = (u0, u1) => {
        ctx.beginPath();
        ctx.moveTo(...at(u0));
        for (let n = 1; n <= 28; n++) ctx.lineTo(...at(u0 + ((u1 - u0) * n) / 28));
        ctx.stroke();
      };
      ctx.lineWidth = on ? 2.6 : 1.4;
      ctx.strokeStyle = on ? 'rgba(225,0,26,1)' : focus ? 'rgba(225,0,26,.18)' : 'rgba(225,0,26,.6)';
      arc(0, f);
    });

    // La base: un punto rojo con un anillo.
    ctx.fillStyle = '#e1001a';
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, 6.3);
    ctx.fill();
    const beat = CALM ? 0.4 : (now / 1700) % 1;
    ctx.strokeStyle = `rgba(225,0,26,${0.6 * (1 - beat)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(bx, by, 7 + beat * 14, 0, 6.3);
    ctx.stroke();

    for (const t of pts) {
      const pop = popAt(t.order);
      if (pop <= 0) continue;
      ctx.strokeStyle = '#e1001a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(t.ax, t.ay);
      ctx.lineTo(t.ax + (t.sx - t.ax) * pop, t.ay + (t.sy - t.ay) * pop);
      ctx.stroke();
      ctx.fillStyle = '#e1001a';
      ctx.beginPath();
      ctx.arc(t.ax, t.ay, 3.5, 0, 6.3);
      ctx.fill();
    }

    const ordered = pts.filter((t) => t !== hover);
    if (hover && !hover.lost) ordered.push(hover);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of ordered) {
      const pop = popAt(t.order);
      if (pop <= 0) continue;
      const r = (t === hover ? R + 6 : R) * pop;
      const x = t.ax + (t.sx - t.ax) * pop;
      const y = t.ay + (t.sy - t.ay) * pop;
      ctx.globalAlpha = hover && t !== hover ? 0.45 : 1;
      // Sombra suave, aro de papel y aro rojo fino.
      ctx.fillStyle = 'rgba(17,17,16,.16)';
      ctx.beginPath();
      ctx.arc(x, y + 3, r + 3, 0, 6.3);
      ctx.fill();
      ctx.fillStyle = '#e1001a';
      ctx.beginPath();
      ctx.arc(x, y, r + 3.5, 0, 6.3);
      ctx.fill();
      ctx.fillStyle = '#f3f0e9';
      ctx.beginPath();
      ctx.arc(x, y, r + 2, 0, 6.3);
      ctx.fill();
      const img = images.get(t.v.bvid);
      if (img) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.3);
        ctx.clip();
        const s = (2 * r) / img.height;
        ctx.drawImage(img, x - (img.width * s) / 2, y - r, img.width * s, 2 * r);
        ctx.restore();
      }
      if (pop > 0.9) {
        ctx.font = `${t === hover ? 800 : 700} ${t === hover ? 13 : 12}px ${FONT}`;
        ctx.lineWidth = 4;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#f3f0e9';
        ctx.strokeText(t.name, x, y + r + 7);
        ctx.fillStyle = '#111110';
        ctx.fillText(t.name, x, y + r + 7);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Distancia en km por círculo máximo.
  function km(a, b) {
    const rad = Math.PI / 180;
    const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  function renderList() {
    list.replaceChildren();
    // Rótulo de la sección con las cifras de la serie.
    const found = trips.filter((t) => !t.lost);
    const lost = trips.length - found.length;
    let total = 0;
    let far = null;
    for (const t of found) {
      t.km = km([base[0], base[1]], [t.lat, t.lon]);
      total += t.km;
      if (!far || t.km > far.km) far = t;
    }
    for (const t of [...trips].reverse()) {
      const b = document.createElement('button');
      b.className = 'trip' + (t.lost ? ' lost' : '');
      b.dataset.id = t.v.bvid;
      const img = document.createElement('img');
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.alt = '';
      img.src = thumb(t.v.pic, 160, 90);
      const d = document.createElement('div');
      const s = document.createElement('strong');
      s.textContent = t.name;
      const m = document.createElement('span');
      m.textContent = t.lost ? `${fmtDate(t.v.created)}，未定位` : fmtDate(t.v.created);
      d.append(s, m);
      b.append(img, d);
      b.addEventListener('mouseenter', () => !t.lost && setHover(t));
      b.addEventListener('mouseleave', () => setHover(null));
      b.addEventListener('click', () => {
        if (t.lost) return window.open(videoUrl(t.v), '_blank', 'noopener');
        const k = cam.home.k * 4.5;
        const hx = cam.home.cx;
        const hy = cam.home.cy;
        cam.flyTo({ k, cx: hx - t.px * k, cy: hy - t.py * k }, 900);
        setHover(t);
        picked = t;
      });
      list.append(b);
    }
  }

  addEventListener('resize', () => visible && resize());
  requestAnimationFrame(frame);

  return {
    setVideos(videos) {
      trips = videos
        .filter((v) => SERIES.test(v.title))
        .sort((a, b) => a.created - b.created)
        .map((v) => {
          const loc = locate(v, gaz);
          if (!loc.lost) [loc.px, loc.py] = project(loc.lon, loc.lat);
          if (!images.has(v.bvid)) {
            images.set(v.bvid, null);
            loadImage(thumb(v.pic, 192, 108)).then((img) => {
              images.set(v.bvid, img);
              dirty = true;
            }, () => {});
          }
          return { v, ...loc };
        });
      trips.forEach((t, i) => (t.order = i));
      renderList();
      dirty = true;
    },
    setVisible(v) {
      visible = v;
      if (v) {
        resize();
        introAt = performance.now() + 250;
        introDone = false;
        dirty = true;
      } else setHover(null);
    },
  };
}
