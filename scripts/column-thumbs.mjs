// 여행칼럼 썸네일: data/columns/*.json 의 thumb_text {place, img, tag, l1, l2} 로 1200x630 후킹 썸네일을 만든다.
// 배경은 그 장소의 한국관광공사 공공누리 제1유형 사진(사이트에 이미 내려받은 변환본), 문구는 글 내용 그대로.
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ALL = fs.readdirSync('data/places').flatMap(f => { const d = JSON.parse(fs.readFileSync(path.join('data/places', f), 'utf8')); return Array.isArray(d) ? d : (d.items || Object.values(d)); });
const VAR = JSON.parse(fs.readFileSync('data/img-variants.json', 'utf8'));
for (const f of fs.readdirSync('data/columns').filter(f => f.endsWith('.json'))) {
  const g = JSON.parse(fs.readFileSync(path.join('data/columns', f), 'utf8'));
  if (!g.thumb || !g.thumb_text) continue;
  const { place, img = 0, tag, l1, l2 } = g.thumb_text;
  const p = ALL.find(x => x.name === place);
  if (!p || p.image_license !== 'Type1') { console.log('skip (no Type1 photo)', f); continue; }
  const u = String(p.images[img]).replace(/^http:/, 'https:'); const v = VAR[u];
  if (!v?.b) { console.log('skip (no local variant)', f, u); continue; }
  const bg = path.join('public', `${v.b}-${v.w[v.w.length - 1]}.webp`);
  const tw = [...tag].length * 40 + 48;
  const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".82"/></linearGradient></defs><rect width="1200" height="630" fill="url(#d)"/>
<rect x="60" y="250" rx="10" width="${tw}" height="64" fill="#ffd400"/><text x="84" y="296" font-family="WenQuanYi Zen Hei" font-size="38" font-weight="bold" fill="#111">${esc(tag)}</text>
<text x="60" y="410" font-family="WenQuanYi Zen Hei" font-size="76" font-weight="bold" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">${esc(l1)}</text>
<text x="60" y="505" font-family="WenQuanYi Zen Hei" font-size="54" font-weight="bold" fill="#ffd400">${esc(l2)}</text>
<text x="1140" y="596" text-anchor="end" font-family="WenQuanYi Zen Hei" font-size="24" fill="#fff" fill-opacity=".85">사진 한국관광공사 · noluga.com</text></svg>`;
  await sharp(bg).resize(1200, 630, { fit: 'cover' }).modulate({ brightness: 1.05, saturation: 1.15 }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 80, mozjpeg: true }).toFile(path.join('public', g.thumb));
  console.log('thumb', g.thumb, '<-', bg);
}
