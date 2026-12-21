#!/usr/bin/env node
// Descarga los canales hermanos de 影视飓风 para la sección 飓风家族.
// Escribe data/family.json (ficha de cada canal) y data/family-<mid>.json (sus vídeos).
//   node scripts/family.mjs          incremental
//   node scripts/family.mjs --full   listas completas
import { spawnSync } from 'node:child_process';
import { writeFile, readFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '..', 'data');
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
// El canal principal va primero; `tag` es la frase corta que se enseña bajo el nombre
// y `theme` el objeto en que se convierte su tormenta (lupa, medalla, bolsa, birrete).
const CHANNELS = [
  { mid: 946974, name: '影视飓风', tag: '无限进步', file: 'videos.json', main: true },
  { mid: 407054668, theme: 'curious', name: '亿点点不一样', tag: '一起发现不一样' },
  { mid: 1780480185, theme: 'challenge', name: '飓多多StormCrew', tag: '大型挑战和整活' },
  { mid: 700634784, theme: 'shop', name: '飓风商店MediaStore', tag: '飓风官方店铺' },
  { mid: 3546893036554626, theme: 'class', name: '飓风课堂Stormclass', tag: '影像课堂' },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const out = [];
for (const c of CHANNELS) {
  const file = c.file || `family-${c.mid}.json`;
  if (!c.main) {
    const args = [join(HERE, 'fetch.mjs'), `--mid=${c.mid}`, `--out=${file}`];
    if (process.argv.includes('--full')) args.push('--full');
    const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
    console.log(`${c.mid}: ${(r.stdout + r.stderr).trim().split('\n').pop().slice(0, 120)}`);
    await sleep(2500);
  }
  // La ficha completa del canal está tras el control de riesgo; el número de seguidores no.
  const res = await fetch(`https://api.bilibili.com/x/relation/stat?vmid=${c.mid}`, {
    headers: { 'User-Agent': UA, Referer: 'https://space.bilibili.com/' },
  });
  const j = await res.json().catch(() => ({}));
  const fans = j.data?.follower;
  if (typeof fans !== 'number') {
    console.error(`${c.mid}: sin seguidores (${j.code} ${j.message})`);
    continue;
  }
  let count = 0;
  try {
    count = JSON.parse(await readFile(join(DATA, file), 'utf8')).videos.length;
  } catch {}
  out.push({
    mid: c.mid,
    name: c.name,
    fans,
    count,
    tag: c.tag,
    theme: c.theme || 'main',
    file,
    main: !!c.main,
  });
  await sleep(1200);
}
if (out.length < CHANNELS.length) {
  console.error('Faltan canales; no se guarda family.json');
  process.exit(1);
}
const target = join(DATA, 'family.json');
await writeFile(target + '.tmp', JSON.stringify({ updated: Math.floor(Date.now() / 1000), channels: out }));
await rename(target + '.tmp', target);
console.log(`family.json: ${out.map((c) => `${c.name} ${c.count}`).join(', ')}`);
