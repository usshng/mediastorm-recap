import { $, toast } from './common.js';
import { initLogo } from './logo.js';
import { initMap } from './map.js';
import { initQA } from './qa.js';
import { initGear } from './gear.js';
import { initFamily } from './family.js';

const POLL_MS = 5 * 60_000;
const status = $('#status');
let known = null;
let updated = 0;

const [logo, map, qa, gear, family] = await Promise.all([initLogo(), initMap(), initQA(), initGear(), initFamily()]);
const views = { logo, gear, mapa: map, qa, family };

function ago(ts) {
  const min = Math.round((Date.now() / 1000 - ts) / 60);
  if (min < 2) return '刚刚更新';
  if (min < 60) return `${min} 分钟前更新`;
  if (min < 48 * 60) return `${Math.round(min / 60)} 小时前更新`;
  return `${Math.round(min / 1440)} 天前更新`;
}

async function load() {
  let data;
  try {
    data = await fetch(`data/videos.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json());
  } catch {
    if (!known) status.textContent = '无法加载 data/videos.json';
    return;
  }
  if (data.updated !== updated) {
    const fresh = known ? data.videos.filter((v) => !known.has(v.bvid)) : [];
    known = new Set(data.videos.map((v) => v.bvid));
    updated = data.updated;
    for (const v of Object.values(views)) v.setVideos(data.videos);
    if (fresh.length) toast(fresh.length === 1 ? `新视频：${fresh[0].title}` : `新增 ${fresh.length} 支视频`);
  }
  status.textContent = ''; // solo se usa mientras carga o si falla
}

// La pastilla negra del menú se desliza hasta el botón activo.
const pill = $('.nav-pill');
function movePill(animate) {
  const on = $('nav button.on');
  if (!on || !pill) return;
  pill.classList.remove('slide');
  if (animate) {
    void pill.offsetWidth; // reinicia el pequeño aplastamiento en cada cambio
    pill.classList.add('slide');
  }
  pill.style.width = `${on.offsetWidth}px`;
  pill.style.transform = `translateX(${on.offsetLeft}px)`;
  on.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: animate ? 'smooth' : 'auto' });
}
addEventListener('resize', () => movePill(false));
document.fonts?.ready.then(() => movePill(false));

function go(view) {
  if (!views[view]) view = 'logo';
  document.body.dataset.view = view;
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.go === view);
  movePill(true);
  for (const [name, v] of Object.entries(views)) v.setVisible(name === view);
  if (location.hash.slice(1) !== view) history.replaceState(null, '', `#${view}`);
}

$('nav').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) go(b.dataset.go);
});
// el logo de la cabecera lleva al inicio (全部视频)
const brand = $('.brand');
brand.setAttribute('role', 'link');
brand.setAttribute('tabindex', '0');
brand.setAttribute('aria-label', '回到首页');
brand.addEventListener('click', () => go('logo'));
brand.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go('logo')));
addEventListener('hashchange', () => go(location.hash.slice(1)));

go(location.hash.slice(1));
await load();
setInterval(load, POLL_MS);
document.addEventListener('visibilitychange', () => !document.hidden && load());
