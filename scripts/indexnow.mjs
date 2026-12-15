// IndexNow 제출: 사이트맵의 핵심 URL을 네이버·빙 등 참여 검색엔진에 알립니다.
// 사용: node scripts/indexnow.mjs [최대개수]  (기본 10000 = 전체, 핵심 페이지 우선)
// 키 파일은 빌드가 public/<key>.txt 로 생성합니다(scripts/build.mjs INDEXNOW_KEY).
import fs from 'node:fs';

const SITE = 'https://noluga.com';
const KEY = 'a28ea97462da47c199fec7b846338788';
const limit = Number(process.argv[2] || 10000);

const xml = fs.existsSync('public/sitemap.xml')
  ? fs.readFileSync('public/sitemap.xml', 'utf8')
  : await (await fetch(SITE + '/sitemap.xml')).text();
const all = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
// 핵심 페이지(홈·지역·해외·블로그·테마)를 장소 상세보다 먼저 제출
const rank = u => /\/place\//.test(u) ? 2 : /\/(blog|theme|column|guide|overseas)\/|^https:\/\/noluga\.com\/[a-z-]+$/.test(u) ? 0 : 1;
const urlList = [...new Set(all)].sort((a, b) => rank(a) - rank(b)).slice(0, limit);

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'noluga.com', key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
});
console.log('IndexNow', res.status, 'submitted', urlList.length, 'of', all.length);
if (![200, 202].includes(res.status)) { console.log(await res.text()); process.exit(1); }
