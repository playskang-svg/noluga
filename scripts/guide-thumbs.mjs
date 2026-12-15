// 가이드 썸네일: data/guides/*.json 의 thumb_text {bg, l1, l2} 로 1200x630 후킹 썸네일을 만든다(배경은 사이트 AI 이미지, 문구는 글 내용 그대로)
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
for (const f of fs.readdirSync('data/guides').filter(f => f.endsWith('.json'))) {
  const g = JSON.parse(fs.readFileSync(path.join('data/guides', f), 'utf8'));
  if (!g.thumb || !g.thumb_text) continue;
  const { bg, l1, l2, tag } = g.thumb_text;
  const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".15"/><stop offset="1" stop-color="#000" stop-opacity=".78"/></linearGradient></defs><rect width="1200" height="630" fill="url(#d)"/>
${tag ? `<rect x="60" y="250" rx="10" width="${tag.length * 40 + 48}" height="64" fill="#ffd400"/><text x="84" y="296" font-family="WenQuanYi Zen Hei" font-size="38" font-weight="bold" fill="#111">${esc(tag)}</text>` : ''}
<text x="60" y="410" font-family="WenQuanYi Zen Hei" font-size="78" font-weight="bold" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">${esc(l1)}</text>
<text x="60" y="510" font-family="WenQuanYi Zen Hei" font-size="58" font-weight="bold" fill="#ffd400">${esc(l2)}</text>
<text x="1140" y="596" text-anchor="end" font-family="WenQuanYi Zen Hei" font-size="26" fill="#fff" fill-opacity=".85">noluga.com</text></svg>`;
  await sharp(path.join('public', bg)).resize(1200, 630, { fit: 'cover' }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 80, mozjpeg: true }).toFile(path.join('public', g.thumb));
  console.log('thumb', g.thumb);
}
