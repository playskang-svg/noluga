// TourAPI(KorService2) 수집기: node scripts/collect-tourapi.mjs
// 키는 환경변수 TOURAPI_KEY 로만 받는다(저장소에 넣지 않음).
import fs from 'node:fs';
const KEY = process.env.TOURAPI_KEY; if (!KEY) throw new Error('TOURAPI_KEY 필요');
const B = 'https://apis.data.go.kr/B551011/KorService2/';
const REGIONS = { gangneung: [['51','150']], sokcho: [['51','210']], cheonan: [['44','131'], ['44','133']] };
const TYPES = [12, 14, 28, 38, 39, 32];
const only = process.argv[2];
async function call(op, params) {
  const q = new URLSearchParams({ MobileOS: 'ETC', MobileApp: 'noluga', _type: 'json', ...params });
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(`${B}${op}?serviceKey=${KEY}&${q}`);
      const j = await r.json();
      const it = j?.response?.body?.items?.item;
      return { items: Array.isArray(it) ? it : it ? [it] : [], total: j?.response?.body?.totalCount ?? 0 };
    } catch (e) { await new Promise(r => setTimeout(r, 800 * (t + 1))); }
  }
  return { items: [], total: 0 };
}
for (const [slug, codes] of Object.entries(REGIONS)) {
  if (only && only !== slug) continue;
  const all = [];
  for (const [lDongRegnCd, lDongSignguCd] of codes) for (const ct of TYPES) {
    let page = 1;
    while (true) {
      const { items, total } = await call('areaBasedList2', { lDongRegnCd, lDongSignguCd, contentTypeId: ct, numOfRows: 100, pageNo: page, arrange: 'Q' });
      all.push(...items);
      if (page * 100 >= total || !items.length) break; page++;
    }
  }
  console.log(slug, 'list', all.length, 'withImg', all.filter(x => x.firstimage).length);
  // 상세: 이미지 있는 것 + 음식점 전부
  const byType = {}; for (const x of all.filter(x => x.firstimage)) (byType[x.contenttypeid] ||= []).push(x);
  const CAP = { '12': 60, '14': 35, '28': 20, '38': 10, '39': 45, '32': 20 };
  const targets = Object.entries(byType).flatMap(([t, arr]) => arr.slice(0, CAP[t] || 10));
  let i = 0; const out = [];
  async function worker() {
    while (i < targets.length) {
      const x = targets[i++];
      const [c, intro, pet, imgs] = await Promise.all([
        call('detailCommon2', { contentId: x.contentid }),
        call('detailIntro2', { contentId: x.contentid, contentTypeId: x.contenttypeid }),
        call('detailPetTour2', { contentId: x.contentid }),
        call('detailImage2', { contentId: x.contentid, imageYN: 'Y', numOfRows: 6 }),
      ]);
      out.push({ ...x, common: c.items[0] || {}, intro: intro.items[0] || {}, pet: pet.items[0] || null, images: imgs.items.map(m => ({ url: m.originimgurl, small: m.smallimageurl, cpyrht: m.cpyrhtDivCd })) });
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  fs.writeFileSync(`data/raw/${slug}.json`, JSON.stringify({ fetchedAt: new Date().toISOString(), list: all, detail: out }, null, 1));
  console.log(slug, 'detail', out.length);
}

