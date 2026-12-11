// 해외 도시 데이터 점검: node scripts/check-overseas.mjs [slug...]
// 1) 형식(필수 필드·개수·라이선스) 점검  2) 빌드가 쓰는 위키미디어 썸네일 주소(330/500/1280px)가 실제로 열리는지 확인
// 결과: data/overseas/_img-check.json { "<원본 URL>": { "500": true, "1280": false, ... } }  → 빌드는 열리지 않는 사진을 빼고 씀
import fs from 'node:fs';
const DIR = 'data/overseas';
const only = process.argv.slice(2);
const files = fs.readdirSync(DIR).filter(f => /^[a-z]+\.json$/.test(f)).filter(f => !only.length || only.includes(f.replace('.json', '')));
const CHECK = `${DIR}/_img-check.json`;
const cache = fs.existsSync(CHECK) ? JSON.parse(fs.readFileSync(CHECK, 'utf8')) : {};
const OK_LIC = /^(CC0|Public domain|CC BY(-SA)? [1-4]\.0( [a-z]{2})?|CC BY(-SA)? 2\.5( [a-z]{2})?)$/i;
const thumb = (u, w) => { const m = String(u).match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/); return m ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${m[3]}/${w}px-${m[3]}${/\.(tiff?|svg)$/i.test(m[3]) ? '.jpg' : ''}` : null; };
async function ok(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'noluga-build-check/1.0 (https://noluga.com; contact via site)' } }); if (r.status === 429) { await new Promise(s => setTimeout(s, 3000)); continue; } const t = r.headers.get('content-type') || ''; await r.arrayBuffer(); return r.ok && t.startsWith('image/'); }
    catch { await new Promise(s => setTimeout(s, 1500)); }
  }
  return false;
}
let problems = 0;
for (const f of files) {
  const c = JSON.parse(fs.readFileSync(`${DIR}/${f}`, 'utf8'));
  const errs = [];
  for (const k of ['slug', 'name', 'country', 'checked', 'tagline', 'intro']) if (!c[k]) errs.push(`no ${k}`);
  if ((c.places || []).length < 15) errs.push(`places ${(c.places || []).length}`);
  const imgs = [];
  if (c.hero) imgs.push([c.hero, [330, 1280]]); else errs.push('no hero');
  for (const p of c.places || []) {
    if (!p.name || !p.type || !p.one_liner) errs.push(`place fields: ${p.name}`);
    if (/—|–/.test(JSON.stringify(p))) errs.push(`dash: ${p.name}`);
    if (p.image) imgs.push([p.image, [500]]);
  }
  for (const [im] of imgs) if (!OK_LIC.test(String(im.license || '').trim())) errs.push(`license? ${im.license} ${im.url}`);
  let bad = 0;
  for (const [im, ws] of imgs) {
    const e = cache[im.url] = cache[im.url] || {};
    for (const w of ws) { if (e[w] === undefined) { const t = thumb(im.url, w); e[w] = t ? await ok(t) : false; } if (!e[w]) bad++; }
  }
  problems += errs.length;
  console.log(`${c.slug}: places ${(c.places || []).length}, images ${imgs.length}, thumb-fail ${bad}${errs.length ? '\n  ' + errs.join('\n  ') : ''}`);
}
fs.writeFileSync(CHECK, JSON.stringify(cache, null, 1));
console.log(problems ? `problems ${problems}` : 'ok');
