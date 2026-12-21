#!/usr/bin/env node
// Descarga la lista de vídeos del canal 影视飓风 (mid 946974) en data/videos.json.
// Sin dependencias: Node 18+.
//
//   node scripts/fetch.mjs          incremental: solo las páginas con vídeos nuevos
//   node scripts/fetch.mjs --full   lista completa (refresca cifras y detecta borrados)
import { createHash } from 'node:crypto';
import { writeFile, readFile, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Con --mid=<id> --out=<archivo> descarga otro canal (lo usa scripts/family.mjs).
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const MID = Number(arg('mid')) || 946974;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', arg('out') || 'videos.json');
const FULL = process.argv.includes('--full');
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MIXIN = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28,
  14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21,
  56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';

async function getJSON(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Referer: `https://space.bilibili.com/${MID}/video`,
      Origin: 'https://space.bilibili.com',
      Cookie: cookie,
    },
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { code: -1, message: `respuesta no JSON (HTTP ${res.status})` };
  }
}

// Bilibili firma estas peticiones ("WBI"): la clave sale de dos nombres de archivo
// que publica /nav, barajados con una tabla fija.
async function init() {
  const spi = await getJSON('https://api.bilibili.com/x/frontend/finger/spi');
  cookie = `buvid3=${spi.data.b_3}; buvid4=${spi.data.b_4}`;
  const nav = await getJSON('https://api.bilibili.com/x/web-interface/nav');
  const key = (u) => u.slice(u.lastIndexOf('/') + 1, u.lastIndexOf('.'));
  const raw = key(nav.data.wbi_img.img_url) + key(nav.data.wbi_img.sub_url);
  return MIXIN.map((i) => raw[i]).join('').slice(0, 32);
}

function sign(params, mixinKey) {
  const p = { ...params, wts: Math.floor(Date.now() / 1000) };
  const query = Object.keys(p)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(p[k]).replace(/[!'()*]/g, ''))}`)
    .join('&');
  return `${query}&w_rid=${createHash('md5').update(query + mixinKey).digest('hex')}`;
}

async function page(pn, mixinKey) {
  const params = {
    mid: MID,
    ps: 40,
    pn,
    order: 'pubdate',
    platform: 'web',
    web_location: 1550101,
    dm_img_list: '[]',
    dm_img_str: 'V2ViR0wgMS4wIChPcGVuR0wgRVMgMi4wIENocm9taXVtKQ',
    dm_cover_img_str:
      'QU5HTEUgKEFwcGxlLCBBTkdMRSBNZXRhbCBSZW5kZXJlcjogQXBwbGUgTTEsIFVuc3BlY2lmaWVkIFZlcnNpb24pR29vZ2xlIEluYy4gKEFwcGxlKQ',
    dm_img_inter: '{"ds":[],"wh":[0,0,0],"of":[0,0,0]}',
  };
  for (let attempt = 1; attempt <= 6; attempt++) {
    const j = await getJSON(`https://api.bilibili.com/x/space/wbi/arc/search?${sign(params, mixinKey)}`);
    if (j.code === 0) return j.data;
    console.error(`  página ${pn}: código ${j.code} (${j.message}), reintento ${attempt}`);
    await sleep(5000 * attempt);
  }
  throw new Error(`Bilibili rechazó la página ${pn}`);
}

const toSeconds = (len) =>
  String(len)
    .split(':')
    .reduce((a, b) => a * 60 + Number(b), 0);

async function main() {
  let previous = [];
  try {
    previous = JSON.parse(await readFile(OUT, 'utf8')).videos;
  } catch {}
  const known = new Map(previous.map((v) => [v.bvid, v]));
  const incremental = !FULL && previous.length > 0;

  const mixinKey = await init();
  const fetched = [];
  let total = Infinity;
  for (let pn = 1; fetched.length < total; pn++) {
    const data = await page(pn, mixinKey);
    total = data.page.count;
    const list = data.list.vlist;
    if (!list.length) break;
    for (const v of list) {
      fetched.push({
        bvid: v.bvid,
        title: v.title,
        pic: v.pic.replace(/^http:/, 'https:'),
        created: v.created,
        play: typeof v.play === 'number' ? v.play : 0,
        danmaku: v.video_review ?? 0,
        comment: v.comment ?? 0,
        length: toSeconds(v.length),
      });
    }
    // En modo incremental basta con llegar a una página sin nada nuevo.
    if (incremental && list.every((v) => known.has(v.bvid))) break;
    if (fetched.length < total) await sleep(1800);
  }

  let videos;
  if (incremental && fetched.length < total) {
    const seen = new Set(fetched.map((v) => v.bvid));
    videos = [...fetched, ...previous.filter((v) => !seen.has(v.bvid))];
  } else {
    if (previous.length && fetched.length < previous.length * 0.9) {
      throw new Error(`Solo llegaron ${fetched.length} vídeos (antes ${previous.length}); no se guarda.`);
    }
    videos = fetched;
  }
  videos.sort((a, b) => b.created - a.created);

  const fresh = videos.filter((v) => !known.has(v.bvid));
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT + '.tmp', JSON.stringify({ mid: MID, updated: Math.floor(Date.now() / 1000), videos }));
  await rename(OUT + '.tmp', OUT);
  console.log(
    `${videos.length} vídeos guardados` +
      (previous.length ? `, ${fresh.length} nuevos${fresh.length ? ': ' + fresh.map((v) => v.title).join(' / ') : ''}` : ''),
  );
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
