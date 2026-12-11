// 이미지 변형 만들기: node scripts/images.mjs  (sharp 필요, 네트워크 필요)
// 1) 자체 이미지(public/img/{hero,situ,stay}/*.jpg) → 여러 폭 WebP (public/img/w/)
// 2) 한국관광공사 TourAPI 사진 중 공공누리 '제1유형'(변경 허용) 사진만 → 여러 폭 WebP (public/img/t/)
//    제3유형(변경금지) 사진은 크기·형식을 바꾸지 않고 원본 주소 그대로 씁니다.
// 3) 제3유형 등 나머지 TourAPI 사진은 파일을 만들지 않고 크기만 잰 뒤, 한국관광공사가 같이 올려 둔 작은 판(_image3_1)이 있으면 기록
//    → 빌드가 srcset="작은판 300w, 원본 1024w" 로 써서 작은 칸에는 작은 판이 실림(원본·작은 판 모두 공사 파일 그대로)
// 결과: data/img-variants.json { "<원본 경로 또는 URL>": { b: "/img/.../이름", w: [폭...], W: 원본폭, H: 원본높이 } 또는 { o: 1, W, H, s: "작은 판 URL", sw, sh } }
//       data/img-license.json  { "<TourAPI 사진 URL>": "Type1" | "Type3" }  (사진별 공공누리 유형, data/raw 에서 생성)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const exists = f => fs.existsSync(f);
const https = u => String(u || '').replace(/^http:/, 'https:');
const REGIONS = read('config/regions.json').regions.filter(r => r.active).map(r => r.slug);
const VAR_FILE = 'data/img-variants.json';
const LIC_FILE = 'data/img-license.json';
const old = exists(VAR_FILE) ? read(VAR_FILE) : {};
const out = {};
const keep = new Set();

// ---------- 사진별 공공누리 유형 ----------
let LIC = exists(LIC_FILE) ? read(LIC_FILE) : {};
if (REGIONS.every(r => exists(`data/raw/${r}.json`))) {
  LIC = {};
  for (const r of REGIONS) {
    const d = read(`data/raw/${r}.json`);
    for (const x of Object.values(d.detail || {})) {
      if (!x) continue;
      if (x.firstimage && x.cpyrhtDivCd) LIC[https(x.firstimage)] = x.cpyrhtDivCd;
      for (const m of x.images || []) if (m.url && m.cpyrht) LIC[https(m.url)] = m.cpyrht;
    }
  }
  fs.writeFileSync(LIC_FILE, JSON.stringify(LIC));
}
console.log('license map', Object.keys(LIC).length, 'Type1', Object.values(LIC).filter(v => v === 'Type1').length);

// ---------- 1) 자체 이미지 ----------
const LOCAL = { hero: [320, 640, 1024, 1600], situ: [320, 480, 800, 1200, 1600], stay: [400, 800] };
for (const [dir, widths] of Object.entries(LOCAL)) {
  const src = path.join('public/img', dir);
  if (!exists(src)) continue;
  fs.mkdirSync(path.join('public/img/w', dir), { recursive: true });
  for (const f of fs.readdirSync(src).filter(f => /\.(jpe?g|png)$/i.test(f))) {
    const buf = fs.readFileSync(path.join(src, f));
    const h = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
    const meta = await sharp(buf).metadata();
    const ws = widths.filter(w => w <= meta.width);
    if (!ws.length) ws.push(meta.width);
    else if (meta.width > ws[ws.length - 1] && meta.width < widths[widths.length - 1]) ws.push(meta.width);
    const base = `/img/w/${dir}/${f.replace(/\.[^.]+$/, '')}-${h}`;
    for (const w of [...new Set(ws)]) {
      const file = path.join('public', `${base}-${w}.webp`);
      keep.add(path.resolve(file));
      if (!exists(file)) await sharp(buf).resize({ width: w, withoutEnlargement: true }).webp({ quality: dir === 'hero' ? 70 : 72, effort: 5 }).toFile(file);
    }
    out[`/img/${dir}/${f}`] = { b: base, w: [...new Set(ws)], W: meta.width, H: meta.height };
  }
}

// ---------- 2) TourAPI 제1유형 사진 ----------
const jobs = [];
for (const r of REGIONS) {
  const f = `data/places/${r}.json`; if (!exists(f)) continue;
  for (const p of read(f)) {
    (p.images || []).slice(0, 4).forEach((u, i) => {
      u = https(u);
      if (LIC[u] !== 'Type1') return; // 3유형(변경금지)·유형 미상은 변환하지 않음
      jobs.push({ u, widths: i === 0 ? [200, 480, 960] : [200, 480] });
    });
  }
}
const uniq = [...new Map(jobs.map(j => [j.u, j])).values()];
fs.mkdirSync('public/img/t', { recursive: true });
let done = 0, fail = 0, made = 0;
async function work(j) {
  const h = crypto.createHash('sha1').update(j.u).digest('hex').slice(0, 12);
  const base = `/img/t/${h}`;
  const prev = old[j.u];
  const wantFiles = () => (out[j.u]?.w || []).map(w => path.join('public', `${base}-${w}.webp`));
  if (prev && prev.b === base && j.widths.every(w => prev.w.includes(w) || w >= prev.W) && prev.w.every(w => exists(path.join('public', `${base}-${w}.webp`)))) {
    out[j.u] = prev; wantFiles().forEach(f => keep.add(path.resolve(f))); done++; return;
  }
  let buf;
  for (let k = 0; k < 3 && !buf; k++) {
    try { const res = await fetch(j.u, { signal: AbortSignal.timeout(20000) }); if (res.ok) buf = Buffer.from(await res.arrayBuffer()); } catch {}
  }
  if (!buf) { fail++; return; }
  try {
    const meta = await sharp(buf).metadata();
    const ws = [...new Set(j.widths.map(w => Math.min(w, meta.width)))];
    for (const w of ws) {
      const file = path.join('public', `${base}-${w}.webp`);
      keep.add(path.resolve(file));
      if (!exists(file)) { await sharp(buf).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 72, effort: 5 }).toFile(file); made++; }
    }
    out[j.u] = { b: base, w: ws, W: meta.width, H: meta.height };
    done++;
  } catch { fail++; }
}
const queue = uniq.slice();
await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) await work(queue.shift()); }));
console.log('tourapi Type1 images', uniq.length, 'ok', done, 'new files', made, 'failed', fail);

// ---------- 3) 나머지 TourAPI 사진: 크기와 작은 판만 기록 ----------
const PROBE_FILE = 'data/raw/img-probe.json';
const probe = exists(PROBE_FILE) ? read(PROBE_FILE) : {};
function dims(buf) {
  if (buf.length > 24 && buf.slice(1, 4).toString() === 'PNG') return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xFF) { i++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}
async function grab(u, range) {
  for (let k = 0; k < 3; k++) {
    try {
      const res = await fetch(u, { headers: range ? { Range: `bytes=0-${range - 1}` } : {}, signal: AbortSignal.timeout(20000) });
      if (res.status === 404) return { status: 404 };
      if (res.ok) return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
    } catch {}
  }
  return { status: 0 };
}
const t3 = [];
for (const r of REGIONS) {
  const f = `data/places/${r}.json`; if (!exists(f)) continue;
  for (const p of read(f)) for (const u0 of (p.images || []).slice(0, 4)) { const u = https(u0); if (LIC[u] !== 'Type1' && !out[u]) t3.push(u); }
}
const t3u = [...new Set(t3)];
let pOk = 0, pSmall = 0, pFail = 0;
async function probeOne(u) {
  let rec = probe[u];
  if (!rec) {
    rec = {};
    let d = null;
    for (const size of [16384, 131072, 0]) { const g = await grab(u, size); if (!g.buf) break; d = dims(g.buf); if (d || !size) break; }
    if (d) { rec.W = d.w; rec.H = d.h; }
    const sm = /_image2_1\.(jpe?g|png)$/i.test(u) ? u.replace(/_image2_1\./i, '_image3_1.') : '';
    if (sm) { const g = await grab(sm, 0); const sd = g.buf && g.buf.length > 500 ? dims(g.buf) : null; if (sd) { rec.s = sm; rec.sw = sd.w; rec.sh = sd.h; } }
    probe[u] = rec;
  }
  if (rec.W) { out[u] = { o: 1, W: rec.W, H: rec.H, ...(rec.s && rec.sw < rec.W ? { s: rec.s, sw: rec.sw, sh: rec.sh } : {}) }; pOk++; if (out[u].s) pSmall++; } else pFail++;
}
const q3 = t3u.slice();
await Promise.all(Array.from({ length: 8 }, async () => { while (q3.length) await probeOne(q3.shift()); }));
fs.mkdirSync('data/raw', { recursive: true });
fs.writeFileSync(PROBE_FILE, JSON.stringify(probe));
console.log('tourapi other images', t3u.length, 'sized', pOk, 'with small', pSmall, 'unknown', pFail);

// ---------- 정리 ----------
let removed = 0;
for (const dir of ['public/img/w/hero', 'public/img/w/situ', 'public/img/w/stay', 'public/img/t']) {
  if (!exists(dir)) continue;
  for (const f of fs.readdirSync(dir)) { const fp = path.resolve(dir, f); if (!keep.has(fp)) { fs.unlinkSync(fp); removed++; } }
}
fs.writeFileSync(VAR_FILE, JSON.stringify(out));
console.log('variants', Object.keys(out).length, 'stale removed', removed);
