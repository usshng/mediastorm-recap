export const $ = (sel, el = document) => el.querySelector(sel);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const smooth = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// Las miniaturas de Bilibili se pueden pedir recortadas a cualquier tamaño.
export const thumb = (pic, w, h) => `${pic}@${w}w_${h}h_1c.webp`;
export const videoUrl = (v) => `https://www.bilibili.com/video/${v.bvid}`;

const dateFmt = new Intl.DateTimeFormat('zh-CN', { day: 'numeric', month: 'long', year: 'numeric' });
const countFmt = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
export const fmtDate = (ts) => dateFmt.format(new Date(ts * 1000));
export const fmtCount = (n) => countFmt.format(n);
export const fmtLen = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Cola de carga con concurrencia limitada.
export function makeQueue(limit) {
  const pending = [];
  let active = 0;
  const next = () => {
    while (active < limit && pending.length) {
      const job = pending.shift();
      active++;
      job().finally(() => {
        active--;
        next();
      });
    }
  };
  return (job) => {
    pending.push(job);
    next();
  };
}

// Tarjeta flotante compartida por las dos vistas.
const cardEl = $('#card');
let cardFor = null;
export const card = {
  show(v, x, y, note = '') {
    if (cardFor !== v.bvid) {
      cardFor = v.bvid;
      const img = $('img', cardEl);
      img.src = thumb(v.pic, 160, 90);
      const big = thumb(v.pic, 640, 360);
      loadImage(big).then(() => cardFor === v.bvid && (img.src = big), () => {});
      $('.card-title', cardEl).textContent = v.title;
      $('.card-meta', cardEl).textContent = `${fmtDate(v.created)}   ${fmtCount(v.play)}播放   ${fmtLen(v.length)}`;
    }
    $('.card-note', cardEl).textContent = note;
    cardEl.hidden = false;
    const w = cardEl.offsetWidth;
    const h = cardEl.offsetHeight;
    let left = x + 18;
    let top = y + 18;
    if (left + w > innerWidth - 10) left = x - w - 18;
    if (top + h > innerHeight - 10) top = y - h - 18;
    cardEl.style.transform = `translate(${Math.max(10, left)}px, ${Math.max(10, top)}px)`;
  },
  hide() {
    cardEl.hidden = true;
  },
};

const toastEl = $('#toast');
let toastTimer;
export function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 7000);
}

// Cámara 2D: pantalla = mundo * k + (cx, cy). Arrastrar, rueda y pellizco.
export class Camera {
  constructor(canvas, { maxZoom = 14, bounds, onChange, onTap, onHover }) {
    this.canvas = canvas;
    this.bounds = bounds; // [x0, y0, x1, y1] en unidades del mundo
    this.maxZoom = maxZoom;
    this.onChange = onChange;
    this.k = 1;
    this.cx = 0;
    this.cy = 0;
    this.home = { k: 1, cx: 0, cy: 0 };
    this.anim = null;
    const pts = new Map();
    let moved = 0;
    let pinch = 0;

    const local = (e) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, local(e));
      if (pts.size === 1) moved = 0;
      if (pts.size === 2) pinch = this.#spread(pts);
      this.anim = null;
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = local(e);
      const prev = pts.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === 'mouse') onHover?.(p[0], p[1]);
        return;
      }
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        moved += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        if (moved > 4) {
          canvas.classList.add('grabbing');
          this.cx += p[0] - prev[0];
          this.cy += p[1] - prev[1];
          this.clamp();
          onHover?.(null);
          this.onChange();
        }
      } else if (pts.size === 2) {
        moved = 99;
        const [a, b] = [...pts.values()];
        const d = this.#spread(pts);
        this.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch);
        pinch = d;
      }
    });
    const up = (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      pts.delete(e.pointerId);
      canvas.classList.remove('grabbing');
      if (e.type === 'pointerup' && pts.size === 0 && moved <= 4) onTap?.(p[0], p[1], e);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => onHover?.(null));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const [x, y] = local(e);
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this.zoomAt(x, y, Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022)));
        onHover?.(x, y);
      },
      { passive: false },
    );
    canvas.addEventListener('dblclick', () => this.flyTo(this.home));
  }

  #spread(pts) {
    const [a, b] = [...pts.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  }

  get zoom() {
    return this.k / this.home.k;
  }

  setHome(home, snap) {
    const wasHome = Math.abs(this.zoom - 1) < 0.02;
    this.home = home;
    if (snap || wasHome) Object.assign(this, home);
    else this.clamp();
    this.onChange();
  }

  zoomAt(x, y, factor) {
    const k = clamp(this.k * factor, this.home.k * 0.6, this.home.k * this.maxZoom);
    const f = k / this.k;
    this.cx = x - (x - this.cx) * f;
    this.cy = y - (y - this.cy) * f;
    this.k = k;
    this.anim = null;
    this.clamp();
    this.onChange();
  }

  // Impide perder el contenido de vista. Si cabe en pantalla, no puede salirse de ella;
  // si es más grande (con zoom), solo puede quedar un tercio de pantalla en blanco por cada lado.
  clamp() {
    if (!this.bounds) return;
    const [x0, y0, x1, y1] = this.bounds;
    const axis = (c, lo, hi, size) => {
      const a = lo * this.k + c;
      const b = hi * this.k + c;
      if (b - a <= size) return c + (a < 0 ? -a : b > size ? size - b : 0);
      const slack = size * 0.33;
      return c + (a > slack ? slack - a : b < size - slack ? size - slack - b : 0);
    };
    this.cx = axis(this.cx, x0, x1, this.canvas.clientWidth);
    this.cy = axis(this.cy, y0, y1, this.canvas.clientHeight);
  }

  toWorld(x, y) {
    return [(x - this.cx) / this.k, (y - this.cy) / this.k];
  }

  flyTo(target, ms = 700) {
    this.anim = { from: { k: this.k, cx: this.cx, cy: this.cy }, to: target, t0: performance.now(), ms };
    this.onChange();
  }

  // Devuelve true mientras siga en movimiento.
  tick(now) {
    if (!this.anim) return false;
    const { from, to, t0, ms } = this.anim;
    const t = clamp((now - t0) / ms, 0, 1);
    const e = 1 - Math.pow(1 - t, 3);
    // El zoom se interpola en logaritmo para que el vuelo sea uniforme.
    this.k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e);
    const s = from.k === to.k ? e : (this.k - from.k) / (to.k - from.k);
    this.cx = from.cx + (to.cx - from.cx) * s;
    this.cy = from.cy + (to.cy - from.cy) * s;
    if (t >= 1) this.anim = null;
    return true;
  }
}

// Ajusta el tamaño real del lienzo y devuelve el contexto ya escalado.
export function fitCanvas(canvas) {
  // Al grabar vídeo (scripts/qa_video.mjs) se permite más densidad para poder ampliar.
  const dpr = Math.min(window.devicePixelRatio || 1, document.documentElement.dataset.capture ? 4 : 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return { w, h, dpr };
}
