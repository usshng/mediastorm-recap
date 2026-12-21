// Muro de equipo: todos los vídeos de 上手 / 评测, cada marca en su estantería.
// Es un tablero perforado de estudio: cada vídeo cuelga de una chincheta como una foto instantánea
// y cada marca lleva su etiqueta de rotuladora.
import { $, thumb, videoUrl, card } from './common.js';

const GEAR = /上手|评测|测评|开箱/;
const NOT_GEAR = /达芬奇|教程|评测问题|做评测|改造|对谈/;
const MIN_SHELF = 3; // con menos vídeos, la marca va a la estantería de "其他"

// El orden importa: gana la primera marca que aparezca en el título.
const BRANDS = [
  ['大疆', /大疆|DJI|Mavic|Osmo|Ronin|如影|Inspire|Avata|Pocket|御\s?\d|悟\s?\d|精灵/i],
  ['苹果', /苹果|iPhone|iPad|Mac|Vision Pro|Apple|AirPods/i],
  ['索尼', /索尼|SONY|A7|FX\d|FS7|PS5|PS ?VR/i],
  ['影石', /影石|Insta360/i],
  ['GoPro', /GoPro/i],
  ['富士', /富士|Fuji|GFX|X-?T\d|X-?H\d/i],
  ['松下', /松下|Lumix|GH\d|S1H/i],
  ['佳能', /佳能|Canon|EOS/i],
  ['尼康', /尼康|Nikon/i],
  ['BMD', /BMD|Blackmagic|BMPCC|URSA/i],
  ['RED', /\bRED\b|Red乌鸦|KOMODO|RAPTOR/],
  ['哈苏', /哈苏|Hasselblad/i],
  ['爱图仕', /爱图仕|Aputure/i],
  ['vivo', /vivo/i],
  ['华为', /华为|HUAWEI/i],
  ['小米', /小米|Xiaomi/i],
  ['OPPO', /OPPO|一加/i],
  ['特斯拉', /特斯拉|Tesla/i],
];


const LATIN = {
  大疆: 'DJI', 苹果: 'APPLE', 索尼: 'SONY', 影石: 'INSTA360', 富士: 'FUJIFILM', 松下: 'LUMIX', 佳能: 'CANON', 尼康: 'NIKON',
  哈苏: 'HASSELBLAD', 爱图仕: 'APUTURE', 华为: 'HUAWEI', 小米: 'XIAOMI', 特斯拉: 'TESLA', 其他: 'AND MORE',
};
// Número fijo por vídeo, para que cada foto cuelgue siempre con la misma inclinación.
function hue(v) {
  let h = 0;
  for (const c of v.bvid) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export async function initGear() {
  const wall = $('#gear-wall');
  let signature = '';

  function build(videos) {
    const gear = videos.filter((v) => GEAR.test(v.title) && !NOT_GEAR.test(v.title));
    const sig = gear.map((v) => v.bvid).join();
    if (sig === signature) return;
    signature = sig;

    const groups = new Map();
    for (const v of gear) {
      const brand = BRANDS.find(([, re]) => re.test(v.title))?.[0] ?? '其他';
      if (!groups.has(brand)) groups.set(brand, []);
      groups.get(brand).push(v);
    }
    const other = groups.get('其他') ?? [];
    for (const [brand, vs] of [...groups]) {
      if (brand !== '其他' && vs.length < MIN_SHELF) {
        other.push(...vs);
        groups.delete(brand);
      }
    }
    groups.delete('其他');
    const shelves = [...groups].sort((a, b) => b[1].length - a[1].length);
    if (other.length) shelves.push(['其他', other]);

    wall.replaceChildren();
    const head = document.createElement('div');
    head.className = 'wall-head';
    const h = document.createElement('h2');
    h.setAttribute('aria-label', '器材墙');
    // cada carácter, una placa clavada en el tablero
    [...'器材墙'].forEach((ch, k) => {
      const tile = document.createElement('span');
      tile.textContent = ch;
      tile.style.setProperty('--r', `${[-3, 2, -1.5][k]}deg`);
      tile.style.setProperty('--i', k);
      h.append(tile);
    });
    const p = document.createElement('p');
    for (const [n, unit] of [[gear.length, '期上手与评测'], [shelves.length, '个品牌']]) {
      const b = document.createElement('b');
      b.textContent = n;
      p.append(b, unit);
    }
    const order = document.createElement('i');
    order.textContent = '从新到旧';
    p.append(order);
    head.append(h, p);
    wall.append(head);

    for (const [brand, vs] of shelves) {
      vs.sort((a, b) => b.created - a.created);
      const shelf = document.createElement('section');
      shelf.className = 'shelf';
      const name = document.createElement('div');
      name.className = 'shelf-name';
      const strong = document.createElement('strong');
      strong.textContent = brand;
      const span = document.createElement('span');
      const first = new Date(vs[vs.length - 1].created * 1000).getFullYear();
      const last = new Date(vs[0].created * 1000).getFullYear();
      span.textContent = `${vs.length} 期，${first === last ? first : `${first}–${last}`}`;
      // etiqueta colgante: nombre, nombre latino si lo tiene, y cifras
      const tag = document.createElement('div');
      tag.className = 'tag';
      tag.append(strong);
      if (LATIN[brand]) {
        const en = document.createElement('em');
        en.textContent = LATIN[brand];
        tag.append(en);
      }
      tag.append(span);
      name.append(tag);
      const row = document.createElement('div');
      row.className = 'shelf-row';
      for (const v of vs) {
        const a = document.createElement('a');
        a.className = 'box';
        a.style.setProperty('--r', `${((hue(v) % 9) - 4) * 0.7}deg`);
        a.style.setProperty('--i', Math.min(row.children.length, 24));
        a.href = videoUrl(v);
        a.target = '_blank';
        a.rel = 'noopener';
        a.setAttribute('aria-label', v.title);
        const img = document.createElement('img');
        img.referrerPolicy = 'no-referrer';
        img.loading = 'lazy';
        img.alt = '';
        img.src = thumb(v.pic, 320, 180);
        const cap = document.createElement('span');
        cap.className = 'cap';
        const d = new Date(v.created * 1000);
        const when = document.createElement('b');
        when.textContent = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
        cap.append(when, v.title);
        a.append(img, cap);
        a.addEventListener('mousemove', (e) => card.show(v, e.clientX, e.clientY));
        a.addEventListener('mouseleave', () => card.hide());
        row.append(a);
      }
      shelf.append(name, row);
      wall.append(shelf);
      seen.observe(shelf);
    }
  }

  // Las fotos se cuelgan cuando su fila entra en pantalla.
  const seen = new IntersectionObserver(
    (es) => {
      for (const e of es)
        if (e.isIntersecting) {
          e.target.classList.add('in');
          seen.unobserve(e.target);
        }
    },
    { root: wall, rootMargin: '0px 0px -8% 0px' },
  );

  return {
    setVideos: build,
    setVisible(v) {
      if (!v) card.hide();
    },
  };
}
