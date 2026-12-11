// 상세 보강(재시작 가능): node scripts/fill-details.mjs  — 초당 제한 때문에 순차 + 지연
import fs from 'node:fs';
const KEY = process.env.TOURAPI_KEY; if (!KEY) throw new Error('TOURAPI_KEY 필요');
const B = 'https://apis.data.go.kr/B551011/KorService2/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(op, params) {
  const q = new URLSearchParams({ MobileOS: 'ETC', MobileApp: 'noluga', _type: 'json', ...params });
  for (let t = 0; t < 8; t++) {
    await sleep(220);
    try {
      const r = await fetch(`${B}${op}?serviceKey=${KEY}&${q}`);
      if (r.status === 429) { await sleep(1500 * (t + 1)); continue; }
      const j = await r.json();
      const it = j?.response?.body?.items?.item;
      return { ok: true, items: Array.isArray(it) ? it : it ? [it] : [] };
    } catch (e) { await sleep(1000 * (t + 1)); }
  }
  return { ok: false, items: [] };
}
for (const slug of ['cheonan', 'gangneung', 'sokcho']) {
  const f = `data/raw/${slug}.json`; const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  let n = 0;
  for (const x of raw.detail) {
    if (x._done) continue;
    const c = await call('detailCommon2', { contentId: x.contentid });
    const intro = await call('detailIntro2', { contentId: x.contentid, contentTypeId: x.contenttypeid });
    const pet = await call('detailPetTour2', { contentId: x.contentid });
    const imgs = await call('detailImage2', { contentId: x.contentid, imageYN: 'Y', numOfRows: 6 });
    if (!(c.ok && intro.ok)) { console.log('fail', slug, x.title); continue; }
    x.common = c.items[0] || {}; x.intro = intro.items[0] || {}; x.pet = pet.items[0] || null;
    x.images = imgs.items.map(m => ({ url: m.originimgurl, small: m.smallimageurl, cpyrht: m.cpyrhtDivCd }));
    x._done = true; n++;
    if (n % 20 === 0) { fs.writeFileSync(f, JSON.stringify(raw, null, 1)); console.log(slug, n); }
  }
  fs.writeFileSync(f, JSON.stringify(raw, null, 1)); console.log(slug, 'done', raw.detail.filter(x => x._done).length, '/', raw.detail.length);
}
