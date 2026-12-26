import crypto from 'crypto';
// 놀러가(noluga.com) 정적 사이트 빌더: node scripts/build.mjs
// 입력: config/*.json, data/places/*.json, data/ai/*.json, data/affiliate/*.json
// 출력: public/ (Cloudflare Worker Assets), src/place-map.json (예전 슬러그 리다이렉트용)
import fs from 'node:fs';
import path from 'node:path';

const SITE = 'https://noluga.com';
// IndexNow(네이버·빙 등 참여 검색엔진에 URL 변경을 알리는 프로토콜) 키. 루트 /<key>.txt 로 공개해 소유를 증명해요.
const INDEXNOW_KEY = 'a28ea97462da47c199fec7b846338788';
const OUT = 'public';
const BUILD_DATE = new Date().toISOString().slice(0, 10);
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const exists = f => fs.existsSync(f);
const { regions: REGIONS } = read('config/regions.json');
const { categories: CATS } = read('config/categories.json');
const REL = exists('config/related-links.json') ? read('config/related-links.json') : {};
// 제휴 숙소 제목 정리(내부 메모·플랫폼명 제거): '상요_천안_녹스호텔' → '천안 녹스호텔', '호텔 모텔' → '호텔'
const cleanStay = t => String(t).replace(/^상요_/, '').replace(/_/g, ' ').replace(/\s*야놀자$/, '').replace(/\s*호텔\/리조트$/, '').replace(/호텔 모텔$/, '호텔').replace(/\s+/g, ' ').trim();
const LODGING = (exists('data/affiliate/3ha-lodging.json') ? read('data/affiliate/3ha-lodging.json') : []).map(l => ({ ...l, title: cleanStay(l.title) }));
// 네이버 여행 커넥트 패키지·투어 제휴 링크(config/travelconnect.json, 지역 slug별 1개). href 가 있는 지역만 숙소 비교 바에 버튼·고지를 그림
const TC = (exists('config/travelconnect.json') ? read('config/travelconnect.json').picks : null) || {};
const tcPick = slug => { const t = TC[slug]; return t && /^https:\/\/naver\.me\//.test(t.href || '') ? t : null; };
// 세시간전 투어·입장권 제휴 상품(마이리얼트립, 상품별 발급 링크)
const TOURS = exists('data/affiliate/3ha-tours.json') ? read('data/affiliate/3ha-tours.json') : [];
// 네이버 여행커넥트(브랜드커넥트) 발급 링크: data/affiliate/naver-travel.json items에 실제 발급 링크만 넣는다(빈 배열이면 노출 없음)
const NAVER_TRAVEL = exists('data/affiliate/naver-travel.json') ? (read('data/affiliate/naver-travel.json').items || []).filter(it => it && it.href) : [];
// 지역·도시 허브에 붙일 관련 가이드(지식iN 질문 기반 가이드 포함): slug 첫 단어·region·city 로 연결
const GUIDE_REL = {}; const GUIDE_Q = [];
if (exists('data/guides')) for (const f of fs.readdirSync('data/guides').filter(f => f.endsWith('.json'))) { const g = read('data/guides/' + f); if (!g || !g.url || !g.h1) continue; if (g.cat) GUIDE_Q.push(g); for (const k of new Set([g.region, g.city, g.url.split('/').pop().split('-')[0]].filter(Boolean))) (GUIDE_REL[k] = GUIDE_REL[k] || []).push(g); }
const IMG_MANIFEST = exists('public/img/manifest.json') ? read('public/img/manifest.json') : [];
// 사이트 설정: 카카오맵 JavaScript 키(공개용 키, 카카오디벨로퍼스 앱 '놀러가' 1690450, noluga.com 도메인에서만 동작)
const SITE_CFG = exists('config/site.json') ? read('config/site.json') : {};
const KAKAO_KEY = SITE_CFG.kakao_js_key || '';
// 이미지 변형(scripts/images.mjs): 자체 이미지·공공누리 1유형 사진의 WebP 여러 폭. 3유형(변경금지)은 원본 그대로
const VAR = exists('data/img-variants.json') ? read('data/img-variants.json') : {};
const IMG_LIC = exists('data/img-license.json') ? read('data/img-license.json') : {};
const MIN_INDEX = 8; // Daum 보류 대응: 얇은 상황 페이지는 noindex+사이트맵 제외
// 분석 도구: 티스토리 시절 noluga.com 에 쓰던 GA4·Clarity 속성을 그대로 이어 씁니다(dashboard/data/*-ids-tistory.json)
const GA4_ID = 'G-7D52B9T8N0';
const CLARITY_ID = 'zcb57vwxol';
// 검색엔진 소유확인 태그(티스토리 스킨에 있던 값 그대로): 구글 서치콘솔·네이버 서치어드바이저·빙, 애드센스 계정
const VERIFY = '<meta name="google-site-verification" content="anmxm8zNdfuFuegpE1ROSffkKu05F-dv56Xlw6hpqQ8"><meta name="naver-site-verification" content="a5288b0ca88589f16be54d8f46568b171b6d7a38"><meta name="msvalidate.01" content="86415BFFA0E8468FBD1D2BF2EEAB94C2"><meta name="google-adsense-account" content="ca-pub-4030620718116834">';
// 분석 스크립트는 첫 조작(스크롤·터치·클릭·키) 또는 페이지 로드 1.5초 뒤에 불러옴(첫 화면 속도 우선). 그사이 이벤트는 dataLayer 에 쌓였다가 전송됨
const ANALYTICS = VERIFY + `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA4_ID}');window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments)};(function(){var done=0;function go(){if(done)return;done=1;var d=document,s=d.createElement('script');s.async=1;s.src='https://www.googletagmanager.com/gtag/js?id=${GA4_ID}';d.head.appendChild(s);var c=d.createElement('script');c.async=1;c.src='https://www.clarity.ms/tag/${CLARITY_ID}';d.head.appendChild(c)}['scroll','pointerdown','keydown','touchstart'].forEach(function(e){addEventListener(e,go,{once:true,passive:true})});addEventListener('load',function(){setTimeout(go,1500)})})();</script>`;
// 원본 데이터끼리 모순이 있어 공개하지 않는 장소(external_id). 사유는 config/exclude.json 참고
const EXCLUDE = new Set((exists('config/exclude.json') ? read('config/exclude.json').ids : []).map(x => String(x.id || x)));
// 사람이 확인한 태그 예외(config/tag-fix.json): { "<external_id>": { remove: [...], add: [...], why } }
const TAG_FIX = exists('config/tag-fix.json') ? read('config/tag-fix.json') : {};
// 자매 사이트(핀다여행쿠폰) 본문 문맥 링크(config/sister-links.json): 문장 안 {a} 자리에 링크. 제휴 링크가 아니라 일반 링크
const SISTER = exists('config/sister-links.json') ? read('config/sister-links.json') : {};
// 검색 별칭(config/search-aliases.json): 화면에 보이는 이름 외에 사람들이 실제로 치는 말·로마자 표기를 더함
const ALIAS = exists('config/search-aliases.json') ? read('config/search-aliases.json') : {};
const sisterHtml = (items, cls = 'sib') => items?.length ? `<p class="${cls}">${items.map(x => { const [b, e] = x.text.split('{a}'); return `${esc(b)}<a href="${esc(x.href)}">${esc(x.a)}</a>${esc(e || '')}`; }).join(' ')}</p>` : '';
// 지역별 편집 원고(data/editorial/{지역}.json): 상황 페이지 리드·고르는 법·먼저 볼 곳·FAQ, 허브 소개·FAQ. 공공데이터를 근거로 작성
const EDITORIAL = Object.fromEntries(REGIONS.filter(r => exists(`data/editorial/${r.slug}.json`)).map(r => [r.slug, read(`data/editorial/${r.slug}.json`)]));
// 공식 관광 자료(data/region-official.json): 장소 데이터가 없는 지역의 숙소 페이지에 붙이는 교통·권역·대표 명소·첫날 동선. 시·관광공사·국가유산청·코레일 등 공식 페이지만 근거로 쓴 글
const OFFICIAL = exists('data/region-official.json') ? read('data/region-official.json') : { checked: BUILD_DATE, regions: {} };
const PREP = exists('config/prep-items.json') ? (read('config/prep-items.json').items || []) : [];
const CCTV = exists('config/cctv.json') ? (read('config/cctv.json').spots || []) : [];
const TRANSPORT = exists('config/transport.json') ? (read('config/transport.json').groups || []) : [];
const SIGHT_IMG = exists('config/sight-images.json') ? (read('config/sight-images.json').images || {}) : {};
const GEO_REGIONS = exists('config/geoapify-regions.json') ? (read('config/geoapify-regions.json').regions || []) : [];
const GEO_EUROPE = exists('config/geoapify-europe.json') ? (read('config/geoapify-europe.json').cities || []) : [];
// 해외(유럽) 장소 이름 한국어 표기: config/geoapify-europe-ko.json {원어: 한국어}. 원어는 x.o 에 보관(지도 검색·현지 표기용)
const GEO_EUROPE_KO = exists('config/geoapify-europe-ko.json') ? read('config/geoapify-europe-ko.json') : {};
for (const c of GEO_EUROPE) for (const x of [...(c.sights || []), ...(c.foods || [])]) { const ko = GEO_EUROPE_KO[x.n]; if (ko && ko !== x.n) { x.o = x.n; x.n = ko; } }
// 지역·도시 카드 대표 사진(config/region-images.json, Wikimedia Commons CC·TourAPI 공공데이터, 출처는 파일에 기록)
const STAY_POIS = exists('config/stay-pois.json') ? (read('config/stay-pois.json').cities || {}) : {};
const REGION_IMG = exists('config/region-images.json') ? (read('config/region-images.json').images || {}) : {};
const regionImg = slug => REGION_IMG[slug]?.url || '';
const THEMES = [
  ['family', '가족여행', '👨‍👩‍👧', '아이와 부모가 함께 편한 곳', p => p.tags.includes('kids') || p.tags.includes('kids-chair')],
  ['couple', '연인 데이트', '💑', '둘이서 분위기 있게', p => p.tags.includes('indoor-date') || p.tags.includes('night-view') || p.is_cafe],
  ['parents', '부모님 효도여행', '🌸', '부모님 모시고 무리 없이', p => p.tags.includes('nature-walk') || p.tags.includes('free-admission')],
  ['friends', '친구끼리 여행', '🎉', '친구들과 신나게', p => p.tags.includes('activity') || p.type === 'restaurant'],
  ['solo', '혼자 여행', '🧳', '혼자서도 편한 카페·산책', p => p.is_cafe || p.tags.includes('nature-walk')],
  ['pet', '애견동반 여행', '🐶', '반려견과 함께 갈 수 있는 곳', p => p.tags.includes('pet')],
  ['senior', '어르신·무장애 여행', '♿', '걷기 부담 적은 실내·무료 명소', p => p.tags.includes('rainy-day') || p.tags.includes('free-admission')],
  ['anniversary', '기념일 여행', '🎂', '특별한 날 야경·카페', p => p.tags.includes('night-view') || p.is_cafe],
  ['friendship', '우정여행', '📸', '사진 찍고 먹고 즐기는 코스', p => p.tags.includes('activity') || p.tags.includes('shopping')],
  ['prenatal', '태교여행', '🤰', '편안한 실내·가벼운 산책 위주', p => p.tags.includes('rainy-day') || p.tags.includes('nature-walk')],
];

const PRETENDARD = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';

const esc = s => String(s ?? '').replace(/\u00a0/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trim().replace(/[\s·,/-]+$/, '') + '…' : s; };
// 공공데이터 원문("- 성인 19,000원 - 청소년…", "[개인]- 어른 : 개인 3,000원")을 카드용 한 줄로 정리
const tidy = s => String(s || '').replace(/<br\s*\/?>/gi, ' ').replace(/\[[^\]]{1,20}\]\s*/g, '').replace(/(\S)\s*※.*$/s, '$1').replace(/^\s*※\s*/, '').replace(/\s+:\s+/g, ' ').replace(/(^|\s)-\s*/g, '$1· ').replace(/(\S)-\s+/g, '$1 · ').replace(/(\s*[\/·]\s*){2,}/g, ' · ').replace(/\s+/g, ' ').replace(/^[\s·/]+|[\s·/]+$/g, '').replace(/(\s·\s)+/g, ' · ').replace(/\s*[(（]\s*$/, '');
// 주차 정보: "요금: 무료" → "주차 무료", "가능" → "주차 가능"
const parkTxt = s => { const t = tidy(s).replace(/^(주차\s*)?요금\s*[:：]?\s*/, '').replace(/^[\s·]+/, '').replace(/\s*요금\s*\(([^)]*)\)/, ' · 요금 $1'); return /^주차/.test(t) ? t : `주차 ${t}`; };
const imgOr = (p, fb) => (exists(path.join(OUT, p)) ? '/' + p.replace(/\\/g, '/') : fb);
// ---------- 이미지 태그 ----------
// 원본 경로/URL → WebP 변형(있으면 srcset), 없으면 원본. width/height 는 표시 비율(레이아웃 흔들림 방지)
const httpsU = u => String(u || '').replace(/^http:/, 'https:');
const vOf = u => VAR[httpsU(u)] || VAR[u] || null;
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// 자체 WebP(공공누리 1유형·자체 이미지)는 여러 폭 srcset, 공사 원본만 쓰는 사진(3유형 등)은 공사의 작은 판(_image3_1)과 원본을 srcset 으로 묶음(파일은 손대지 않음)
// o: { alt, w, h, want(기본 src 폭), sizes, prio(첫 화면 큰 사진), eager, cls, defer(가로 스크롤 안쪽: 보일 때 JS 가 채움) }
function pic(u, o = {}) {
  const orig = httpsU(u), v = vOf(u);
  let src = orig, srcset = '', extra = '';
  if (v && v.b) { const want = o.want || 480; const w = v.w.find(x => x >= want) || v.w[v.w.length - 1]; src = `${v.b}-${w}.webp`; if (v.w.length > 1) srcset = v.w.map(x => `${v.b}-${x}.webp ${x}w`).join(', '); }
  else if (v && v.s && v.W > v.sw) { srcset = `${v.s} ${v.sw}w, ${orig} ${v.W}w`; extra = ` onerror="this.onerror=null;this.removeAttribute('srcset')"`; }
  const at = [`alt="${esc(o.alt || '')}"`, `width="${o.w || 400}"`, `height="${o.h || 300}"`, o.cls ? `class="${o.cls}"` : '', (o.eager || o.prio) ? '' : 'loading="lazy"', 'decoding="async"', o.prio ? 'fetchpriority="high"' : ''].filter(Boolean).join(' ');
  const ss = srcset ? ` ${o.defer ? 'data-srcset' : 'srcset'}="${esc(srcset)}" sizes="${o.sizes || '100vw'}"` : '';
  return o.defer ? `<img src="${BLANK}" data-src="${esc(src)}"${ss} ${at}${extra}>` : `<img src="${esc(src)}"${ss} ${at}${extra}>`;
}
// 히어로 사진: CSS 배경 대신 <img>(가장 큰 콘텐츠를 일찍 발견하도록)
const heroPic = (u, alt = '') => u ? pic(u, { alt, w: 1600, h: 900, cls: 'hero-img', prio: true, want: 1600, sizes: '(max-width:767px) 100vw, 1600px' }) : '';
const licOf = u => IMG_LIC[httpsU(u)] || '';
const AI_BADGE = '<span class="ai-badge">AI 생성 이미지</span>';
// 여행칼럼(data/columns/*.json): 가이드와 같은 형식, /column/* 주소와 이미지 카드 목록(/columns)을 쓴다
const COLUMNS = exists('data/columns') ? fs.readdirSync('data/columns').filter(f => f.endsWith('.json')).sort().map(f => read(path.join('data/columns', f))).filter(g => g && g.url && g.h1).map(g => ({ ...g, isCol: true })).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')) || (a.order ?? 99) - (b.order ?? 99)) : [];
// FAQ 합치기: 앞 목록(편집 원고) 우선, 비슷한 질문은 하나만
const qKey = q => String(q || '').replace(/[\s?？.,·!~()\-/]/g, '');
function mergeFaq(first, rest, max = 6) { const out = [], seen = []; for (const [q, a] of [...first, ...rest]) { const k = qKey(q); if (!k || seen.some(s => s === k || s.includes(k) || k.includes(s))) continue; seen.push(k); out.push([q, a]); if (out.length >= max) break; } return out; }
const WRITTEN = new Set();
const write = (url, html) => {
  const p = url === '/' ? path.join(OUT, 'index.html') : path.join(OUT, url.replace(/^\//, '') + '.html');
  WRITTEN.add(path.resolve(p));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html);
};
function dist(a, b) { if (!a.lat || !b.lat) return 1e9; const R = 6371, t = Math.PI / 180; const dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }

// ---------- 데이터 적재 ----------
const active = REGIONS.filter(r => r.active).sort((a, b) => (a.priority || 99) - (b.priority || 99));
const NAV_TOP = [...active].sort((a, b) => (a.nav ?? a.priority ?? 99) - (b.nav ?? b.priority ?? 99)).slice(0, 7);
// 해외 도시(data/overseas/{slug}.json, 출처 확인 데이터)
const OVERSEAS = exists('data/overseas') ? fs.readdirSync('data/overseas').filter(f => /^[a-z]+\.json$/.test(f)).map(f => read('data/overseas/' + f)).filter(c => c.slug && c.name && (c.places || []).length >= 10) : [];
const OV_IMG0 = exists('data/overseas/_img-check.json') ? read('data/overseas/_img-check.json') : {};
const wikiOk0 = (im, w) => !!im && /^https:\/\/upload\.wikimedia\.org\//.test(im.url) && OV_IMG0[im.url]?.[w] !== false;
const isRawWiki = u => /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/.test(String(u || ''));
const wikiImg0 = (u, w = 960) => { const m = String(u || '').match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/); return m ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${m[3]}/${w}px-${m[3]}${/\.(tiff?|svg)$/i.test(m[3]) ? '.jpg' : ''}` : String(u || ''); };
// 해외 나라 인기순: 우리나라 사람이 많이 가는 순서(일본부터), 도시도 방문 수요 순
const COUNTRY_ORDER = ['일본','베트남','태국','필리핀','대만','중국','미국','미국령','싱가포르','말레이시아','인도네시아','홍콩','프랑스','이탈리아','스페인','영국','체코','오스트리아','헝가리','스위스','독일','네덜란드','포르투갈','그리스','크로아티아','터키','벨기에','아일랜드','폴란드','아이슬란드','노르웨이','스웨덴','덴마크','핀란드'];
const countryRank = k => { const i = COUNTRY_ORDER.indexOf(k); return i < 0 ? 999 : i; };
const CITY_ORDER = ['danang','nhatrang','hochiminh','hanoi','phuquoc','dalat','bangkok','chiangmai','phuket','pattaya','cebu','boracay','manila','bohol','taipei','kaohsiung','taichung','shanghai','beijing','qingdao','guam','saipan','singapore','kualalumpur','kotakinabalu','bali','jakarta','hongkong','macau','paris','rome','barcelona','london','prague','vienna','budapest','interlaken','munich','amsterdam','lisbon','athens','madrid','venice','berlin','dubrovnik','istanbul','brussels','dublin','krakow','reykjavik','oslo','stockholm','copenhagen','helsinki','zurich'];
const cityRank = slug => { const i = CITY_ORDER.indexOf(slug); return i < 0 ? 999 : i; };
function overseasCountries() {
  const groups = {};
  for (const c of OVERSEAS) (groups[c.country] = groups[c.country] || []).push({ slug: c.slug, name: c.name, tagline: c.tagline, hero: c.hero, count: (c.places || []).length, geo: false });
  for (const c of GEO_EUROPE) { if (OVERSEAS.some(o => o.slug === c.slug)) continue; (groups[c.country] = groups[c.country] || []).push({ slug: c.slug, name: c.name, tagline: `명소 ${(c.sights || []).length}곳 · 맛집 ${(c.foods || []).length}곳`, hero: regionImg(c.slug) ? { url: regionImg(c.slug) } : null, count: (c.sights || []).length + (c.foods || []).length, geo: true }); }
  return Object.entries(groups).map(([country, cities]) => ({ country, cities: cities.sort((a, b) => cityRank(a.slug) - cityRank(b.slug) || b.count - a.count) })).sort((a, b) => countryRank(a.country) - countryRank(b.country));
}
const countryAnchor = k => 'country-' + encodeURIComponent(k);
const COUPON_URL = 'https://trip.pinda.kr/'; // 핀다여행쿠폰(자매 사이트) 할인쿠폰 바로가기
const COUPON_CITY = { gangneung: 'https://trip.pinda.kr/destinations/gangneung', sokcho: 'https://trip.pinda.kr/destinations/sokcho', cheonan: 'https://trip.pinda.kr/destinations/cheonan' };
const PLACES = {}; const ALL = [];
for (const r of active) {
  const f = `data/places/${r.slug}.json`; if (!exists(f)) { PLACES[r.slug] = []; continue; }
  const ai = exists(`data/ai/${r.slug}.json`) ? read(`data/ai/${r.slug}.json`) : {};
  // 공공데이터 입장료가 '무료'로 시작하는 관광지·문화시설은 무료 입장 상황에도 넣음(가격이 함께 적힌 곳은 제외)
  const freeTag = p => (['attraction', 'culture'].includes(p.type) && /^\s*무료/.test(p.fee || '') && !/\d[\d,]*\s*원/.test(p.fee || '') && !p.tags.includes('free-admission')) ? [...p.tags, 'free-admission'] : p.tags;
  // 사람이 확인한 예외(config/tag-fix.json)를 적용하고, 음식점·숙소는 소개글에 '전망'이 있어도 야경 명소로 보지 않음
  const fixTags = (p, tags) => { const fx = TAG_FIX[String(p.external_id)] || {}; let t = tags.filter(x => !(fx.remove || []).includes(x)); for (const a of fx.add || []) if (!t.includes(a)) t.push(a); if (['restaurant', 'stay'].includes(p.type)) t = t.filter(x => x !== 'night-view'); return t; };
  const list = read(f).map(p => { const tags = fixTags(p, freeTag(p)); return { ...p, tags, free_auto: tags.includes('free-admission') && !p.tags.includes('free-admission'), ai: ai[p.external_id] || null, region_name: r.name, region_slug: r.slug }; })
    .filter(p => p.images.length && p.name && !EXCLUDE.has(String(p.external_id)) && (!p.address || p.address.includes(r.name)));
  // 같은 이름 중복 제거
  const seen = new Set(); PLACES[r.slug] = list.filter(p => (seen.has(p.name) ? false : seen.add(p.name)));
  ALL.push(...PLACES[r.slug]);
}
const tidyVal = v => String(v).replace(/\s*·\s*-\s*/g, ' · ').replace(/^\s*-\s*/, '').replace(/\s{2,}/g, ' ').trim();
const placeUrl = p => `/place/${p.slug}-${p.short_id}`;
const TYPE_KO = { attraction: '관광지', culture: '문화시설', leisure: '레포츠', stay: '숙박', shopping: '쇼핑', restaurant: '음식점' };
const typeKo = p => (p.is_cafe ? '카페' : TYPE_KO[p.type] || '장소');
const catBy = Object.fromEntries(CATS.map(c => [c.slug, c]));
const HALF = { slug: 'half-day-course', type: 'SITUATION', name: '반나절 코스', icon: '🗺️', kw: '{city} 반나절 코스 가볼만한곳', subs: ['{city} 당일치기 코스', '{city} 반나절 여행'], lead: '가까운 명소 2곳과 식사·카페 1곳을 묶어 3~4시간 안에 도는 코스로 만들었어요. 이동 거리는 직선거리 기준이에요.', faq: [['{city} 반나절 코스는 차로 다니나요?', '코스 안 장소들은 직선거리 수 km 안에 있어 차로 10~20분이면 이동할 수 있어요.'], ['코스 순서를 바꿔도 되나요?', '네. 식사 시간에 맞춰 식당을 중간에 넣어도 좋아요.']] };

// 상황별 장소 목록(관련도: 정보 완성도 + 이미지 수)
const FEATURED = exists('config/featured.json') ? read('config/featured.json') : {};
const fameOf = p => { const l = FEATURED[p.region_slug] || []; const i = l.indexOf(p.name); return i < 0 ? 0 : 100 - i * 3; };
function score(p) { return fameOf(p) + (p.ai ? 30 : 0) + Math.min(p.images.length, 5) * 4 + (p.parking_info ? 6 : 0) + (p.opening_hours ? 6 : 0) + (p.overview.length > 150 ? 6 : 0); }
function placesFor(region, slug) {
  return (PLACES[region] || []).filter(p => p.tags.includes(slug)).sort((a, b) => score(b) - score(a));
}
function buildCourses(region) {
  const ps = PLACES[region] || [];
  const anchors = ps.filter(p => ['attraction', 'culture'].includes(p.type) && p.lat).sort((a, b) => score(b) - score(a));
  const eats = ps.filter(p => (p.type === 'restaurant') && p.lat);
  const used = new Set(); const courses = [];
  for (const a of anchors) {
    if (courses.length >= 3) break; if (used.has(a.external_id)) continue;
    const b = anchors.filter(x => x !== a && !used.has(x.external_id)).map(x => [x, dist(a, x)]).filter(([, d]) => d < 6).sort((x, y) => x[1] - y[1])[0];
    const e = eats.map(x => [x, dist(a, x)]).filter(([, d]) => d < 8).sort((x, y) => x[1] - y[1])[0];
    if (!b || !e) continue;
    [a, b[0], e[0]].forEach(x => used.add(x.external_id));
    courses.push({ stops: [a, b[0], e[0]], km: (dist(a, b[0]) + dist(b[0], e[0])).toFixed(1) });
  }
  return courses;
}

// 페이지 목록 계산
const PAGES = []; // {region, cat, places, courses, indexable}
for (const r of active) {
  for (const c of [...CATS, HALF]) {
    let places, courses = null;
    if (c.slug === 'half-day-course') { courses = buildCourses(r.slug); places = courses.flatMap(x => x.stops); }
    else if (c.slug === 'free-admission') {
      // 무료 관광지: 원래 '무료 입장'으로 분류된 전시·기념관(최대 10) + 요금이 '무료'인 대표 명소(최대 10)를 함께
      const all = placesFor(r.slug, c.slug);
      places = [...all.filter(p => !p.free_auto).slice(0, 10), ...all.filter(p => p.free_auto).slice(0, 10)].sort((a, b) => score(b) - score(a));
    }
    else places = placesFor(r.slug, c.slug).slice(0, 15);
    if (places.length < 3) continue; // 3곳 미만은 페이지 자체를 만들지 않음
    PAGES.push({ region: r, cat: c, places, courses, indexable: places.length >= MIN_INDEX });
  }
}
// 상황 목록은 상위 15곳까지만 보여서, 모든 분류에서 순위 밖인 장소는 내부링크가 끊긴다.
// 그런 장소는 첫 번째 태그의 상황 목록 끝에 붙여 최소 한 곳에서는 닿게 한다.
{
  const linked = new Set(PAGES.flatMap(pg => pg.places));
  for (const p of ALL) {
    if (linked.has(p)) continue;
    const pg = p.tags.map(t => PAGES.find(x => x.region.slug === p.region_slug && x.cat.slug === t)).find(Boolean)
      || PAGES.find(x => x.region.slug === p.region_slug);
    if (pg) { pg.places.push(p); pg.indexable = pg.places.length >= MIN_INDEX; linked.add(p); }
  }
}
const pagesOf = slug => PAGES.filter(p => p.region.slug === slug);
const fill = (s, r, top3 = '') => String(s).replace(/\{city\}/g, r.name).replace(/\{top3\}/g, top3);

// ---------- 제휴 ----------
// 제휴 숙소 사진 매칭(config/stay-images.json 키워드)
const STAY_IMG = exists('config/stay-images.json') ? Object.entries(read('config/stay-images.json')).filter(([k]) => !k.startsWith('_')) : [];
function stayImg(l) { const hit = STAY_IMG.find(([f, kws]) => exists(path.join(OUT, 'img', f)) && kws.some(k => l.title.includes(k))); return hit ? '/img/' + hit[0] : null; }
// 숙소 사진: 숙소 데이터에 받아 둔 사진(img) 우선, 없으면 키워드 매칭
// 숙소 사진이 없을 때: 지역 대표 이미지가 있으면 그것, 없으면 공용 숙소 이미지(존재하지 않는 /img/hero/busan.jpg 같은 깨진 주소 방지)
const stayFallback = slug => exists(path.join(OUT, 'img/hero', slug + '.jpg')) ? `/img/hero/${slug}.jpg` : '/img/situ/stay.jpg';
const stayPhoto = l => (l.img && exists(path.join(OUT, 'img', l.img)) ? '/img/' + l.img : stayImg(l));
const isGenericStay = l => l.generic || /^\S+ 숙소$/.test(l.title);
function lodgingFor(region, n = 2, near = '') {
  const list = LODGING.filter(l => l.region === region);
  const specific = list.filter(l => !isGenericStay(l));
  const rname = (REGIONS.find(r => r.slug === region) || {}).name || '';
  // 인기 숙소 순위(rank)가 있으면 그 순서, 없으면 사진 있는 숙소 먼저. 같은 숙소(같은 사진 또는 같은 이름 앞부분)는 한 번만
  const ranked = specific.map(l => ({ l, img: stayPhoto(l) })).sort((a, b) => ((b.l.featured ? 1 : 0) - (a.l.featured ? 1 : 0)) || ((a.l.rank || 99) - (b.l.rank || 99)) || ((b.img ? 1 : 0) - (a.img ? 1 : 0)));
  const nameKey = t => t.replace(/\s|호텔|천안|아산|_/g, '').replace(rname, '').slice(0, 4);
  const seen = new Set(); const uniq = ranked.filter(({ l, img }) => { const k = img || nameKey(l.title); if (seen.has(k)) return false; seen.add(k); return true; }).map(x => x.l);
  const generic = list.find(isGenericStay);
  const img = stayPhoto;
  const picked = uniq.slice(0, n).map(l => ({ ...l, img: img(l) }));
  return { picked, generic };
}
// 제휴 링크 고지: 제휴 링크가 포함된 하위 페이지 본문 최상단과 제휴 영역에 간결하게 표기(홈 전면 상단 제외)
const DISCLOSURE = '제휴 링크 포함 · 예약·구매 시 수수료가 발생할 수 있어요(구매가 동일).';
const AFF_TOP = `<div class="aff-top" role="note"><div class="wrap">${DISCLOSURE}</div></div>`;
function affLink(url, pos, extra = {}) {
  const data = Object.entries({ pos, ...extra }).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
  return `href="${esc(url)}" target="_blank" rel="noopener noreferrer sponsored nofollow" data-aff ${data}`;
}


// ---------- 보조 함수 ----------
const dong = p => {
  const t = String(p.address || '').split(/\s+/);
  const i = t.findIndex(x => /(시|군)$/.test(x));
  const rest = t.slice(i + 1).filter(x => !/구$/.test(x));
  const d = rest.find(x => /(동|읍|면|리|가)$/.test(x) && !/\d/.test(x));
  return d || (rest[0] || '').replace(/\d.*$/, '');
};
const infoIdx = p => Math.round(40 + Math.min(score(p), 68) / 68 * 60);
const FEAT_LABEL = { indoor: '실내', parking: '주차 가능', freepark: '무료주차', kids: '아이 동반', pet: '반려동물', free: '무료 입장', food: '음식점', cafe: '카페' };
function feats(p) {
  const f = [];
  if (p.tags.includes('rainy-day') || p.tags.includes('indoor-date')) f.push('indoor');
  if (p.tags.includes('free-parking')) f.push('freepark');
  if (p.parking_info && !/불가|없음|불가능/.test(p.parking_info)) f.push('parking');
  if (p.tags.includes('kids') || p.tags.includes('kids-chair')) f.push('kids');
  if (p.tags.includes('pet')) f.push('pet');
  if (p.tags.includes('free-admission')) f.push('free');
  if (p.type === 'restaurant' && !p.is_cafe) f.push('food');
  if (p.is_cafe) f.push('cafe');
  return f;
}
const fmtDate = s => String(s || '').slice(0, 8).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
const ymDot = BUILD_DATE.slice(0, 7).replace('-', '.');

function matchStayFor(p, r) { return p.type === 'stay' ? LODGING.find(l => l.region === r.slug && (l.title.includes(p.name) || p.name.includes(l.title.replace(new RegExp('^(' + r.name + '|천안|강릉|속초)\\s*'), '')))) : null; }
const pageOf = (rs, cs) => PAGES.find(p => p.region.slug === rs && p.cat.slug === cs);

// ---------- 공통 레이아웃 ----------
const CSS_VER = crypto.createHash('md5').update(fs.readFileSync('public/assets/site.css')).update(fs.readFileSync('public/assets/site.js')).digest('hex').slice(0, 8);
function layout({ title, desc, canonical, body, jsonld = [], noindex = false, og = '/img/og/default.jpg', ogType = 'website', crumbs = null, back = null, regionSlug = '', catSlug = '', placeId = '', mbar = '', bodyClass = '' }) {
  const ogImg = og.startsWith('http') ? og : SITE + og;
  // 경로가 있으면 BreadcrumbList 구조화 데이터를 자동으로 붙인다(페이지마다 빠뜨리지 않게)
  if (crumbs && !jsonld.some(j => j['@type'] === 'BreadcrumbList')) jsonld = [crumbLd(crumbs), ...jsonld];
  const ogDims = (og.includes('/og/') || og.includes('thumb')) ? '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' : '';
  const reg = active.find(r => r.slug === regionSlug);
  const CAT_GROUPS = [['관광지', ['nature-walk', 'night-view', 'free-admission', 'activity', 'shopping', 'half-day-course']], ['실내', ['rainy-day', 'indoor-date']], ['맛집', ['food', 'breakfast']], ['카페', ['cafe', 'easy-parking-cafe']], ['주차', ['free-parking', 'easy-parking-cafe']], ['아이와', ['kids', 'kids-chair']], ['애견동반', ['pet']], ['숙소', ['stay']]];
  const groupedTabbar = () => {
    const pgs = pagesOf(reg.slug); const bySlug = Object.fromEntries(pgs.map(pg => [pg.cat.slug, pg]));
    const used = new Set();
    const groups = CAT_GROUPS.map(([g, slugs]) => [g, slugs.map(x => bySlug[x]).filter(Boolean)]).filter(([, l]) => l.length);
    groups.forEach(([, l]) => l.forEach(pg => used.add(pg.cat.slug)));
    const rest = pgs.filter(pg => !used.has(pg.cat.slug));
    if (rest.length) groups.push(['그 밖의 조건', rest]);
    const link = pg => `<a href="/${reg.slug}/${pg.cat.slug}"${pg.cat.slug === catSlug ? ' aria-current="page"' : ''}>${esc(pg.cat.name)}</a>`;
    return `<nav class="rtabs" aria-label="${esc(reg.name)} 카테고리"><div class="wrap rtabs-in"><a class="rtab-home" href="/${reg.slug}"${!catSlug ? ' aria-current="page"' : ''}>📍${esc(reg.name)}</a>${groups.map(([g, l]) => l.length === 1 ? link(l[0]).replace('>', ` data-group="${esc(g)}">`) : `<details class="rtab-group"><summary${l.some(pg => pg.cat.slug === catSlug) ? ' class="on"' : ''}>${esc(g)}<span aria-hidden="true">▾</span></summary><div class="rtab-sub">${l.map(link).join('')}</div></details>`).join('')}</div></nav>`;
  };
  const tabbar = reg ? groupedTabbar() : '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${SITE}${canonical}">
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta property="og:type" content="${ogType}"><meta property="og:site_name" content="놀러가"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${SITE}${canonical}"><meta property="og:image" content="${esc(ogImg)}">${ogDims}<meta property="og:locale" content="ko_KR"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(ogImg)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="alternate" type="application/rss+xml" title="놀러가 상황별 여행 가이드" href="${SITE}/feed.xml"><link rel="stylesheet" href="/assets/site.css?v=${CSS_VER}">${body.includes('tong.visitkorea.or.kr') ? '<link rel="preconnect" href="https://tong.visitkorea.or.kr">' : ''}<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin><link rel="preload" as="style" href="${PRETENDARD}" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="${PRETENDARD}"></noscript>
${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('')}
${ANALYTICS}
</head><body class="${bodyClass}${mbar ? ' has-mbar' : ''}" data-region="${esc(regionSlug)}" data-cat="${esc(catSlug)}" data-place="${esc(placeId)}"${KAKAO_KEY && body.includes('data-kmap') ? ` data-kakao="${KAKAO_KEY}"` : ''}>
<header class="hd"><div class="wrap hd-in"><a class="logo" href="/" aria-label="놀러가 홈"><span class="logo-t">놀러가<i class="logo-dot" aria-hidden="true"></i></span></a>
<form class="hsearch" role="search" action="/search" method="get"><label class="sr" for="hq">검색</label><input id="hq" name="q" type="search" placeholder="지역, 상황, 장소명으로 찾기" autocomplete="off"><div class="hs-pop" hidden></div></form>
<nav class="gnb" aria-label="주메뉴"><a href="/regions"${canonical === '/regions' || regionSlug ? ' aria-current="page"' : ''}>국내여행</a>${OVERSEAS.length ? `<a href="/overseas"${canonical.startsWith('/overseas') ? ' aria-current="page"' : ''}>해외여행</a>` : ''}<a href="https://japan.noluga.com/">일본</a><a href="/transport"${canonical === '/transport' ? ' aria-current="page"' : ''}>교통·패키지</a><a href="/cctv"${canonical === '/cctv' ? ' aria-current="page"' : ''}>실시간 CCTV</a><a href="/near-food"${canonical === '/near-food' ? ' aria-current="page"' : ''}>🍽 근처 맛집</a><a href="/columns"${canonical.startsWith('/column') ? ' aria-current="page"' : ''}>여행칼럼</a><a href="/#prep">여행준비물</a><a class="gnb-coupon" href="${COUPON_URL}">🎟 할인쿠폰</a></nav>
<a class="hd-cta" href="/partner">입점·광고 문의</a><button class="burger" id="burgerBtn" type="button" aria-label="메뉴 열기" aria-expanded="false" aria-controls="drawer"><span></span><span></span><span></span></button></div>
<div class="drawer" id="drawer" hidden><nav class="drawer-in" aria-label="전체 메뉴">
<a class="drawer-coupon" href="${COUPON_URL}">🎟 할인쿠폰 바로가기<small>핀다여행쿠폰에서 숙소 할인 확인</small></a>
<strong>여행 카테고리</strong><div class="drawer-grid"><a href="/travel">📂 전체 카테고리</a><a href="/travel/beach">바다·해수욕장</a><a href="/travel/mountain-valley">산·계곡</a><a href="/travel/theme-park">놀이공원·워터파크</a><a href="/travel/stay">숙박시설</a><a href="/area/gangwon">강원도</a><a href="/area/gyeongsang">경상권</a><a href="/world/asia">아시아</a><a href="/world/europe">유럽</a></div>
<strong>국내 주요도시</strong><div class="drawer-grid">${active.map(r => `<a href="/${r.slug}"${r.slug === regionSlug ? ' aria-current="page"' : ''}>${esc(r.name)}</a>`).join('')}<a href="/regions">전체 지역</a></div>
<strong>해외</strong><div class="drawer-grid"><a href="/overseas">해외 도시 전체</a><a href="https://japan.noluga.com/">일본</a>${[...new Set(OVERSEAS.map(c => c.country))].map(k => `<a href="/overseas">${esc(k)}</a>`).join('')}</div>
<strong>실시간·교통</strong><div class="drawer-grid"><a href="/near-food">🍽 근처 맛집</a><a href="/cctv">📹 실시간 CCTV</a><a href="/transport">🚆 교통수단·패키지</a><a href="/#prep">여행 준비물</a></div>
<strong>여행 테마</strong><div class="drawer-grid"><a href="/themes">👨‍👩‍👧 동반자별 테마</a><a href="/theme/family">가족여행</a><a href="/theme/couple">연인 데이트</a><a href="/theme/parents">부모님 효도여행</a><a href="/theme/pet">애견동반</a></div><strong>안내</strong><div class="drawer-grid"><a href="/columns">✍️ 여행칼럼</a><a href="/guides">여행 가이드</a><a href="/blog">여행 블로그</a><a href="/niche">상황별 정보</a><a href="/coupon-guide">쿠폰 이용법</a><a href="/partner">입점·광고 문의</a><a href="/about">소개</a><a href="/contact">문의하기</a></div>
</nav></div>${tabbar}</header>${canonical !== '/' && (body.includes('3ha.in') || body.includes('link.coupang.com') || body.includes('data-aff')) ? AFF_TOP : ''}
${crumbs ? `<nav class="crumbs wrap" aria-label="경로">${crumbs.map((c, i) => i < crumbs.length - 1 ? `<a href="${c[1]}">${esc(c[0])}</a><span>›</span>` : `<span aria-current="page">${esc(c[0])}</span>`).join('')}${back ? `<a class="back" href="${back[1]}">‹ ${esc(back[0])}</a>` : ''}</nav>` : ''}
<main>${body}${relGuideSec(canonical)}${canonical !== '/' && (body.includes('3ha.in') || body.includes('stay-card') || body.includes('link.coupang.com')) ? `<div class="wrap sharebar"><strong>이 페이지 공유하기</strong><button type="button" class="share-btn" data-share="native">카카오톡·공유하기</button><button type="button" class="share-btn" data-share="copy">링크 복사</button></div>` : ''}</main>
<footer class="ft"><div class="wrap ft-in">
<div><a class="logo" href="/"><span class="logo-t">놀러가<i class="logo-dot" aria-hidden="true"></i></span></a><p class="ft-tag">상황에 맞는 국내 여행지를 고르는 가이드. 비 올 때, 아이와, 주차 편한 곳처럼 조건으로 찾아요.</p></div>
<div><strong>지역</strong>${NAV_TOP.map(r => `<a href="/${r.slug}">${r.name} 가볼만한곳</a>`).join('')}<a href="/regions">전체 지역 보기</a><a href="/travel">여행 카테고리</a>${OVERSEAS.length ? '<a href="/overseas">해외 도시 가이드</a>' : ''}</div>
<div><strong>놀러가 네트워크</strong><a href="https://cheonan.noluga.com/">천안 놀러가</a><a href="https://japan.noluga.com/">일본 여행 놀러가</a></div>
<div><strong>안내</strong><a href="/cctv">실시간 CCTV</a><a href="/transport">교통수단</a><a href="/near-food">근처 맛집</a><a href="/themes">동반자별 테마</a><a href="/niche">상황별 정보</a><a href="/columns">여행칼럼</a><a href="/guides">여행 가이드</a><a href="/blog">여행 블로그</a><a href="/coupon-guide">쿠폰 이용법</a><a href="/about">소개</a><a href="/editorial-policy">편집 원칙</a><a href="/contact">문의하기</a><a href="/partner">입점·광고 문의</a><a href="/affiliate-policy">제휴·광고 정책</a><a href="/terms">이용약관</a><a href="/privacy">개인정보처리방침</a><a href="https://site.pinda.kr/">사이트맵</a></div>
</div><p class="wrap ft-small">장소 기본 정보와 장소 사진은 한국관광공사 TourAPI(공공누리 제1유형·제3유형)를 활용했어요. 제3유형 사진은 원본 그대로 보여 드려요. 상황별 대표 이미지는 AI로 만든 이미지예요. 운영 정보는 바뀔 수 있으니 방문 전 확인하세요. <a href="/feed.xml">RSS</a> © ${new Date().getFullYear()} 놀러가<br>사이트 제작 애드블스 adbles.com<br>광고·협업·제휴 문의 contact@adbles.com</p></footer>
${mbar || '<div class="sticky-cta" id="stickyCta" hidden></div>'}
<script src="/assets/site.js?v=${CSS_VER}" defer></script></body></html>`;
}
function qnavHtml() {
  if (!GUIDE_Q.length) return '';
  const ORDER = ['국내 숙소', '국내 코스', '국내 교통', '해외 숙소', '해외 항공', '해외 투어', '여권·비자', '통신', '수하물', '국내 기타', '환전'];
  const cats = ORDER.filter(k => GUIDE_Q.some(g => g.cat === k));
  const pick = cats.flatMap(k => GUIDE_Q.filter(g => g.cat === k).slice(0, 2)).slice(0, 12);
  return `<section class="sec" id="qna">${secHd('많이 묻는 여행 질문', '/guides', `질문 가이드 ${GUIDE_Q.length}편 전체`)}<div class="catnav-chips">${cats.map(k => `<a class="chip" href="/guides#g-${encodeURIComponent(k)}">${esc(k)} <em>${GUIDE_Q.filter(g => g.cat === k).length}</em></a>`).join('')}</div><ul class="rel-list qna-list">${pick.map(g => `<li><a href="${esc(g.url)}">${esc(g.h1)}</a></li>`).join('')}</ul></section>`;
}
function relGuideSec(canonical) {
  const m = canonical.match(/^\/(?:overseas\/)?([a-z]+)(?:\/stay)?$/); if (!m) return '';
  if (![...REGIONS, ...GEO_REGIONS, ...OVERSEAS, ...GEO_EUROPE].some(r => r.slug === m[1])) return '';
  const list = (GUIDE_REL[m[1]] || []).filter(g => g.url !== canonical).slice(0, 8); if (!list.length) return '';
  return `<div class="wrap"><section class="sec rel-guides"><h2>자주 묻는 여행 질문 가이드</h2><ul class="rel-list">${list.map(g => `<li><a href="${esc(g.url)}">${esc(g.h1)}</a></li>`).join('')}</ul></section></div>`;
}
const crumbLd = crumbs => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c[0], item: SITE + c[1] })) });
const articleLd = (headline, description, url, img, date) => ({ '@context': 'https://schema.org', '@type': 'Article', headline, description, datePublished: date || BUILD_DATE, dateModified: date || BUILD_DATE, ...(img ? { image: img.startsWith('http') ? img : SITE + img } : {}), author: { '@type': 'Organization', name: '놀러가' }, publisher: { '@type': 'Organization', name: '놀러가' }, mainEntityOfPage: SITE + url });

// ---------- 컴포넌트 ----------
const tagChip = (r, slug) => { const pg = pageOf(r.slug, slug); if (!pg) return ''; return `<a class="chip" href="/${r.slug}/${slug}">${pg.cat.icon} ${esc(pg.cat.name)}<em>${pg.places.length}</em></a>`; };
const secHd = (h, moreHref = '', moreTxt = '', tag = 'h2') => `<div class="sec-hd"><${tag}>${h}</${tag}>${moreHref ? `<a class="more" href="${moreHref}">${moreTxt} ›</a>` : ''}</div>`;
// 캐러셀·그리드 공용 카드
// 관광공사 숙소 카드 → 이름이 같은 제휴 숙소가 있으면 카드 자체를 제휴 링크로(같은 지역, 이름 정규화 후 일치)
const stayKey = (t, rname = '') => String(t).replace(/^상요_/, '').replace(/야놀자|호텔|_|\s/g, '').replace(new RegExp('^(' + [rname, '천안', '강릉', '속초', '해운대', '애월'].filter(Boolean).join('|') + ')'), '').replace(/(EAST동|해운대)$/, '');
function affOfPlace(p) {
  if (p.type !== 'stay') return null;
  const rname = (REGIONS.find(r => r.slug === p.region) || {}).name || '';
  const k = stayKey(p.name, rname); if (k.length < 3) return null;
  const hits = LODGING.filter(l => l.region === p.region && !isGenericStay(l) && l.affiliate_url && stayKey(l.title, rname) === k);
  return hits.sort((a, b) => a.title.length - b.title.length)[0] || null;
}
function pcCard(p, opts = {}) {
  const f = feats(p).filter(x => !['food', 'cafe'].includes(x)).slice(0, 2);
  const aff = affOfPlace(p);
  return `<a class="pc" ${aff ? affLink(aff.affiliate_url, 'stay_place_card', { region: p.region, place: p.short_id }) : `href="${placeUrl(p)}"`}><div class="pc-img">${pic(p.images[0], { alt: p.name, w: 400, h: opts.square ? 400 : 300, want: 480, sizes: opts.sizes || '(max-width:767px) 46vw, 270px', defer: opts.defer })}${opts.rank ? `<span class="rank r${opts.rank}">${opts.rank}</span>` : `<span class="b-type">${typeKo(p)}</span>`}<span class="fav" aria-hidden="true">♡</span></div>
<div class="pc-body"><p class="meta">${typeKo(p)} · ${esc(dong(p))}</p><strong>${esc(p.name)}</strong>${p.ai?.one_liner ? `<p class="pc-one">${esc(cut(p.ai.one_liner, 34))}</p>` : ''}${f.length ? `<p class="chips-s">${f.map(x => `<span>${FEAT_LABEL[x]}</span>`).join('')}</p>` : ''}</div></a>`;
}
// 목록 카드 (PC 가로형 / 모바일 세로형)
function listCard(p, i, r, opts = {}) {
  const ai = p.ai || {};
  const f = feats(p);
  const thumbs = p.images.slice(1, 4);
  const st = affOfPlace(p) || matchStayFor(p, r);
  const stA = affOfPlace(p); const mainHref = stA ? affLink(stA.affiliate_url, 'list_card_main', { region: r.slug, place: p.short_id }) : `href="${placeUrl(p)}"`;
  const specs = [['🅿', p.parking_info ? cut(parkTxt(p.parking_info), 42) : '주차 정보 없음'], ['🗓', p.rest_day ? cut(tidy(p.rest_day), 42) : '휴무 정보 없음'], ['₩', p.fee ? cut(tidy(p.fee), 42) : (p.menu ? cut(tidy(p.menu), 42) : '요금 정보 없음')], ['🕐', p.opening_hours ? cut(p.opening_hours, 42) : '운영시간 확인 필요']];
  return `<article class="lcard" id="p-${p.short_id}" data-f="${f.join(' ')}" data-i="${i}" data-name="${esc(p.name)}" data-idx="${infoIdx(p)}"${p.lat ? ` data-lat="${p.lat}" data-lng="${p.lng}"` : ''}>
<div class="lcard-media"><a class="lcard-img" ${mainHref}>${pic(p.images[0], { alt: p.name, w: 480, h: 360, want: 480, sizes: thumbs.length ? '(max-width:767px) 33vw, 240px' : '(max-width:767px) 100vw, 240px' })}</a>${thumbs.length ? `<div class="lcard-thumbs">${thumbs.map((u, k) => pic(u, { alt: `${p.name} 사진 ${k + 2}`, w: 76, h: 76, want: 200, sizes: '(max-width:767px) 33vw, 76px' })).join('')}</div>` : ''}</div>
<div class="lcard-body">
<h3>${opts.num === false ? '' : `<span class="num">${i + 1}.</span>`}<a ${mainHref}>${esc(p.name)}</a><button class="save" type="button" data-save="${p.short_id}" aria-label="저장">♡</button></h3>
<p class="lcard-meta">${esc(dong(p))} · ${typeKo(p)}</p>
${f.length ? `<p class="chips-s">${f.slice(0, 4).map((x, k) => `<span${k === 0 ? ' class="on"' : ''}>${FEAT_LABEL[x]}</span>`).join('')}</p>` : ''}
<ul class="specrow">${specs.map(([ic, t]) => `<li><i>${ic}</i>${esc(t)}</li>`).join('')}</ul>
${ai.one_liner || ai.pros ? `<p class="reason">${esc([ai.one_liner, ai.pros?.[0]].filter(Boolean).join('. '))}</p>` : ''}
<div class="lcard-cta"><a class="link" href="${placeUrl(p)}">자세히 보기 ›</a>${st ? `<a class="btn btn-aff btn-s" ${affLink(st.affiliate_url, 'list_card', { region: r.slug, place: p.short_id })}>예약하기</a>` : ''}</div>
</div></article>`;
}
function infeedCard(region, pos, k = 0) {
  const { picked, generic } = lodgingFor(region.slug, 3);
  const l = picked[k] || picked[0] || generic; if (!l) return '';
  return `<aside class="infeed"><div class="infeed-img">${pic(l.img || imgOr('img/situ/stay.jpg', '/img/hero/' + region.slug + '.jpg'), { alt: l.img ? l.title : '', w: 400, h: 300, want: 400, sizes: '(max-width:767px) 100vw, 240px' })}</div>
<div class="infeed-body"><p class="eyebrow">${esc(region.name)} 여행 숙소</p><h3>${esc(l.title)}</h3><p>예약처에서 날짜를 넣으면 객실과 가격을 바로 비교할 수 있어요.</p>
<a class="btn btn-aff" ${affLink(l.affiliate_url, pos, { region: region.slug })}>할인 가격·생생리뷰 보기</a><p class="disc">${DISCLOSURE}</p></div></aside>`;
}
// 네이버 여행 커넥트 패키지 한 줄: 상품명·일정 바로 옆에 버튼, 그 아래 고지. 링크 없는 지역은 빈 문자열
function tcLine(region, pos) {
  const t = tcPick(region.slug); if (!t) return '';
  return `<div class="tc-pick"><p class="tc-name"><span class="tc-badge">네이버 여행 패키지</span>${esc(t.name)}${t.duration ? ` · ${esc(t.duration)}` : ''}</p><a class="plat plat-aff" ${affLink(t.href, pos + '_naver_tc', { region: region.slug })}>숙소·일정 묶은 패키지 보기 ›</a><small class="tc-disc">네이버 여행 커넥트 활동의 일환으로 예약·이용 완료 시 수수료를 받을 수 있습니다.${t.checked ? ` 상품 구성·가격은 ${esc(t.checked)} 확인 기준이라 바뀔 수 있어요.` : ''}</small></div>`;
}
// 예약 플랫폼 비교 바: 여기어때는 기존 제휴링크, 아고다·트립닷컴은 일반 검색 링크(제휴 아님)
function platformBar(region, generic, pos) {
  // 숙소 링크는 모두 제휴 링크로만: 지역 전체 제휴 링크(generic)가 없으면 그 지역 첫 제휴 숙소 링크. 네이버 여행 커넥트 패키지가 있으면 그 줄을 함께, 둘 다 없으면 막대를 그리지 않는다
  const aff = generic || LODGING.find(l => l.region === region.slug && l.affiliate_url);
  const tc = tcLine(region, pos);
  if (!aff && !tc) return '';
  return `<div class="plat-bar"><strong>${esc(region.name)} 숙소, 할인 가격부터 비교해 보세요</strong>${aff ? `<div class="plat-links"><a class="plat plat-aff" ${affLink(aff.affiliate_url, pos + '_plat', { region: region.slug })}>${generic ? `${esc(region.name)} 숙소` : esc(cleanStay(aff.title))} 할인 가격보기 ›</a></div>` : ''}${tc}<small>가격과 리뷰는 예약 화면에서 확인하세요.</small></div>`;
}
// 결제혜택·할인정보: 금액·조건은 공식 페이지에서 확인 (지어내기 금지), 확인일 표기
function benefitBar(region) {
  const cityCoupon = COUPON_CITY[region.slug] || COUPON_URL;
  const items = [
    [`🎟 ${region.name} 숙소 할인쿠폰`, '핀다여행쿠폰에서 지역 쿠폰과 호텔별 조건 확인', cityCoupon, '쿠폰'],
    ['쿠폰 이용법', '예약 전에 쿠폰 적용 순서와 취소 조건 체크', '/coupon-guide', '가이드'],
    ['여기어때 이벤트·쿠폰', '공식 이벤트 페이지에서 쿠폰·카드 결제 혜택 확인', 'https://www.yeogi.com/event', '이벤트'],
  ];
  return `<div class="benefit-bar"><div class="benefit-hd"><strong>예약 전 혜택 확인</strong><span>쿠폰 적용 순서와 조건을 먼저 보세요</span></div><div class="benefit-grid">${items.map(([t, d, u, badge]) => `<a class="benefit-card" href="${esc(u)}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}><span class="benefit-badge">${badge}</span><b>${esc(t)}</b><span>${esc(d)}</span><em>혜택 확인하기 ›</em></a>`).join('')}</div><small>혜택 금액·조건은 각 공식 페이지 기준이며 ${BUILD_DATE}에 링크를 확인했어요. 카드사 결제 할인과 쿠폰은 기간·수량에 따라 달라질 수 있어요.</small></div>`;
}
// 주변 지역: 좌표 거리순 (활성 지역은 장소 중심, 확장 지역은 Geoapify 중심)
function regionCenter(r) {
  const g = GEO_REGIONS.find(x => x.slug === r.slug); if (g) return g;
  const ps = (PLACES[r.slug] || []).filter(x => x.lat && x.lng);
  if (!ps.length) return null;
  return { lat: ps.reduce((a, x) => a + x.lat, 0) / ps.length, lng: ps.reduce((a, x) => a + x.lng, 0) / ps.length };
}
function nearbyRegions(r, n = 8) {
  const c = regionCenter(r); if (!c) return active.filter(x => x !== r).slice(0, n);
  const all = [...active, ...GEO_REGIONS.filter(g => !active.some(a => a.slug === g.slug))];
  return all.filter(x => x.slug !== r.slug).map(x => { const cc = regionCenter(x); return { x, d: cc ? dist({ lat: c.lat, lng: c.lng }, cc) : 1e9 }; }).sort((a, b) => a.d - b.d).slice(0, n).map(o => o.x);
}
// 속성 기반 장단점 (리뷰·평점 지어내기 금지, 데이터 속성만)
function stayProsCons(l) {
  const pros = [], cons = [];
  if (l.area) pros.push(`${l.area} 위치`);
  if (l.grade) pros.push(l.grade);
  if (l.kind) pros.push(l.kind);
  if (l.img) pros.push('사진으로 객실 분위기 확인 가능');
  if (!l.grade) cons.push('등급 정보 없음 — 플랫폼에서 확인');
  if (!l.area) cons.push('위치 정보 부족 — 지도에서 확인');
  cons.push('조식·주차·취소 조건은 날짜별로 달라 예약 화면에서 확인');
  return [pros.slice(0, 3).join(' · ') || '플랫폼에서 상세 확인', cons.slice(0, 2).join(' · ')];
}
function stayCard(l, r, pos) {
  return `<a class="stay-card" ${affLink(l.affiliate_url, pos, { region: r.slug })}><div class="stay-img">${pic(l.img ? '/img/' + l.img : stayFallback(r.slug), { alt: l.img ? l.title : `${r.name} 지역 예시 사진`, w: 400, h: 250, want: 400, sizes: '(max-width:767px) 46vw, 270px' })}</div><div class="stay-body"><strong>${esc(l.title)}</strong><span class="stay-meta">${esc([l.kind, l.grade, l.area].filter(Boolean).join(' · '))}</span><span class="stay-cta">할인 가격·생생리뷰 보기 ›</span></div></a>`;
}
// 지도 데이터 숙소(Geoapify/OSM) 카드: 숙소명·주소는 실제 데이터, 사진은 지역 대표 사진(숙소 사진 아님을 표기)
const POI_STAY_KO = [['accommodation.hotel','호텔'],['accommodation.hostel','호스텔'],['accommodation.guest_house','게스트하우스'],['accommodation.apartment','아파트'],['accommodation.resort','리조트'],['accommodation.motel','모텔'],['accommodation.chalet','샬레'],['camp_site','캠핑장']];
function poiStayCards(region, stays, imgs, distOf) {
  const list = (stays || []).filter(x => x && x.n).slice(0, 6);
  if (!list.length) return '';
  const pics = (imgs || []).filter(Boolean);
  const cards = list.map((st, i) => {
    const kind = (POI_STAY_KO.find(([k]) => (st.cats || []).includes(k)) || [])[1] || '숙소';
    const d = distOf ? distOf(st) : null;
    const img = pics.length ? pics[i % pics.length] : '';
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(region.name + ' ' + st.n)}`;
    return `<article class="stay-card"><a href="${esc(mapUrl)}" target="_blank" rel="noopener"><div class="stay-img">${img ? `<img src="${esc(img)}" alt="${esc(region.name)} 대표 사진" width="800" height="500" loading="lazy" decoding="async" style="object-position:${['center','left','right','top','bottom','center'][i % 6]}">` : ''}${d != null && d < 1e8 ? `<span class="b-type">여기서 약 ${d < 1 ? Math.round(d * 1000) + 'm' : d.toFixed(1) + 'km'}</span>` : `<span class="b-type">${kind}</span>`}</div><div class="stay-body"><strong>${esc(st.n)}</strong><span class="stay-meta">${esc(kind)}${st.addr ? ' · ' + esc(cut(st.addr, 44)) : ''}</span><span class="stay-cta">숙소 위치·주변 보기 ›</span></div></a></article>`;
  }).join('');
  return `<div class="city-grid">${cards}</div><p class="note">숙소명·주소는 지도 데이터(Geoapify Places, OpenStreetMap contributors) 기준이에요. 카드 사진은 ${esc(region.name)} 대표 사진으로, 숙소 자체 사진이 아니에요. 요금·후기·예약 가능 여부는 예약 플랫폼에서 확인하세요.</p>`;
}
function stayCompareTable(r, list, pos) {
  return `<div class="tbl-wrap"><table class="cmp"><caption>${esc(r.name)} 숙소 비교 — 타입·등급·위치·이런 분께 추천·아쉬운 점</caption><thead><tr><th>숙소</th><th>타입·등급</th><th>위치</th><th>이런 분께 추천</th><th>아쉬운 점</th><th>예약</th></tr></thead><tbody>${list.map(l => { const [pr, co] = stayProsCons(l); return `<tr><th scope="row"><a ${affLink(l.affiliate_url, pos, { region: r.slug })}>${esc(l.title)}</a></th><td>${esc([l.kind, l.grade].filter(Boolean).join(' · ') || '정보 없음')}</td><td>${esc(l.area || '정보 없음')}</td><td>${esc(pr)}</td><td>${esc(co)}</td><td><a ${affLink(l.affiliate_url, pos + '_btn', { region: r.slug })}>할인 가격·생생리뷰 보기 ›</a></td></tr>`; }).join('')}</tbody></table></div><p class="note">장단점은 위치·등급·타입 등 데이터 속성 기준이에요. 실제 후기와 평점은 플랫폼 생생리뷰에서 확인하세요.</p>`;
}
function lodgingRow(region, pos, n = 4, id = '') {
  const { picked, generic } = lodgingFor(region.slug, n);
  if (!picked.length && !generic) return '';
  const popular = picked.some(l => l.rank);
  const chk = (picked.find(l => l.checked) || {}).checked || '';
  const how = popular ? `<p class="note">여기어때 추천순과 후기 수로 고른 ${esc(region.name)} 인기 숙소예요(${esc(chk)} 확인, 광고 노출 숙소 제외). 객실 요금과 후기는 날짜마다 달라 예약처에서 확인하세요.</p>` : '';
  const chipsOf = l => [l.kind, ...String(l.grade || '').split('·').map(t => t.trim()).filter(t => t && !String(l.kind || '').includes(t))].filter(Boolean).slice(0, 3).map(x => `<span>${esc(cut(x, 14))}</span>`).join('') || '<span class="on">무료취소 여부 확인</span>';
  return `<section class="sec"${id ? ` id="${id}"` : ''}>${secHd(popular ? `${esc(region.name)} 인기 숙소, 예약 전에 가격부터` : `${esc(region.name)} 숙소, 예약 전에 가격부터`)}${generic || pageOf(region.slug, 'stay') ? `<p class="sec-sub">${pageOf(region.slug, 'stay') ? `<a class="more" href="/${region.slug}/stay">${esc(region.name)} 숙소 ${pageOf(region.slug, 'stay').places.length}곳 정보 정리 ›</a>` : ''}${generic ? `<a class="more" ${affLink(generic.affiliate_url, pos, { region: region.slug })}>${esc(region.name)} 숙소 전체 할인 가격보기 ›</a>` : ''}</p>` : ''}
<div class="hscroll">${picked.map((l, k) => `<a class="stay-card" ${affLink(l.affiliate_url, pos, { region: region.slug })}><div class="stay-img">${pic(l.img || stayFallback(region.slug), { alt: l.img ? l.title : '', w: 400, h: 250, want: 400, sizes: '(max-width:767px) 72vw, 260px', defer: k >= 2 })}</div><div class="stay-body"><strong>${esc(l.title)}</strong><span class="chips-s">${chipsOf(l)}</span>${l.area ? `<small class="stay-area">${esc(cut(l.area, 26))}</small>` : ''}<span class="stay-cta">할인 가격보기 ›</span></div></a>`).join('')}</div>${how}${platformBar(region, generic, pos)}${benefitBar(region)}<p class="disc">${DISCLOSURE}</p></section>`;
}

// 세시간전 투어·입장권 제휴 카드 (지역별 상품 링크)
function tourSection(region, pos = 'tour') {
  const list = TOURS.filter(t => t.region === region.slug);
  if (!list.length) return '';
  return `<section class="sec" id="tour">${secHd(`${esc(region.name)} 투어·입장권, 미리 예약해 두세요`)}<div class="stay-grid">${list.map(t => `<a class="stay-card" ${affLink(t.affiliate_url, pos, { region: region.slug })}><div class="stay-img">${pic(stayFallback(region.slug), { alt: `${esc(region.name)} 지역 예시 사진`, w: 400, h: 250, want: 400, sizes: '(max-width:767px) 46vw, 270px' })}</div><div class="stay-body"><strong>${esc(t.title)}</strong><span class="stay-meta">마이리얼트립 투어·입장권</span><span class="stay-cta">할인 가격·생생리뷰 보기 ›</span></div></a>`).join('')}</div><p class="disc">${DISCLOSURE}</p></section>`;
}
// 여행 준비물 이미지카드 (config/prep-items.json 누적형, 처음 3개 + 더보기)
// 수익 우선순위: 쿠팡파트너스(주수입) 카드를 먼저·명시적으로, 세시간전 숙소·투어와 쿠폰(부수입)은 그 아래에 둔다.
const isCoupang = it => /link\.coupang\.com/.test(it.href || '');
const prepCta = it => isCoupang(it) && !/쿠팡/.test(it.cta || '') ? `쿠팡에서 ${it.cta || '특가 보기'}` : (it.cta || '특가 보기');
function prepCard(it, i, pos) {
  return `<a class="prep-card${i >= 3 ? ' prep-more' : ''}" href="${esc(it.href)}"${it.internal ? '' : ' target="_blank" rel="sponsored nofollow noopener"'}${isCoupang(it) ? ` data-aff data-pos="${esc(pos)}"` : ''}${i >= 3 ? ' hidden' : ''}><span class="prep-img">${pic(/^https?:\/\//.test(it.img || '') ? it.img : imgOr(it.img || 'img/situ/stay.jpg', '/img/hero/home.jpg'), { alt: it.alt || '', w: 480, h: 300, want: 480, sizes: '(max-width:767px) 100vw, 360px' })}${it.tag ? `<span class="b-type">${esc(it.tag)}</span>` : ''}</span><span class="prep-body"><strong>${esc(it.title)}</strong><span>${esc(it.desc)}</span><em>${esc(prepCta(it))} ›</em></span></a>`;
}
// 쿠팡 준비물만 모은 compact strip: 숙소(세시간전) 섹션보다 앞에 배치해 주수입 경로를 먼저 노출
function coupangStrip(pos) {
  const items = PREP.filter(isCoupang);
  if (!items.length) return '';
  return `<section class="sec" id="prep"><p class="eyebrow">여행 준비물 · 쿠팡파트너스</p>${secHd('출발 전에 챙기는 여행 준비물')}<div class="prep-grid">${items.map((it, i) => prepCard(it, i, pos)).join('')}</div><p class="disc">${DISCLOSURE} 준비물 사진은 제품 예시 사진이에요.</p></section>`;
}
// 네이버 여행커넥트 카드: 글 지역(region)이 맞는 항목 먼저, 없으면 전체 항목. 발급 링크만 사용
function naverStrip(pos, regionSlug = '') {
  const items = NAVER_TRAVEL.filter(it => !regionSlug || !it.region || it.region === regionSlug);
  if (!items.length) return '';
  const card = it => `<a class="prep-card" href="${esc(it.href)}" target="_blank" rel="sponsored nofollow noopener" data-aff data-pos="${esc(pos)}"><span class="prep-img">${pic(/^https?:\/\//.test(it.img || '') ? it.img : imgOr(it.img || 'img/situ/stay.jpg', '/img/hero/home.jpg'), { alt: it.alt || '', w: 480, h: 300, want: 480, sizes: '(max-width:767px) 100vw, 360px' })}<span class="b-type">${esc(it.tag || '네이버 여행')}</span></span><span class="prep-body"><strong>${esc(it.title)}</strong><span>${esc(it.desc || '')}</span><em>${esc(it.cta || '네이버에서 보기')} ›</em></span></a>`;
  return `<section class="sec" id="naver-travel"><p class="eyebrow">여행 예약 · 네이버 여행커넥트</p>${secHd('네이버에서 여행 상품 확인하기')}<div class="prep-grid">${items.slice(0, 3).map(card).join('')}</div><p class="disc">${DISCLOSURE}</p></section>`;
}
// 본문 상단 컴팩트 쿠팡 CTA 1개(기존 중단·결론 카드 3개와 합쳐 페이지당 최대 4개, 과반복 방지). 발급 링크만 재사용.
function coupangCta(pos) {
  // 2026-12-16 사용자 지시: 본문 상단(_top) 쿠팡 카드는 모든 페이지에서 뺀다.
  if (/_top$/.test(pos)) return '';
  const items = PREP.filter(isCoupang);
  if (!items.length) return '';
  const it = items[[...pos].reduce((a, c) => a + c.charCodeAt(0), 0) % items.length];
  return `<a class="cp-cta" href="${esc(it.href)}" target="_blank" rel="sponsored nofollow noopener" data-aff data-pos="${esc(pos)}"><span class="cp-cta-tx"><small>여행 준비물 · 쿠팡파트너스</small><strong>${esc(it.title)}</strong><span>${esc(it.desc)}</span></span><em>${esc(prepCta(it))} ›</em></a>`;
}
function prepSection() {
  if (!PREP.length) return '';
  const card = (it, i) => prepCard(it, i, 'prep_section');
  return `<section class="sec" id="prep">${secHd('여행 준비물 챙기기')}<div class="prep-grid" id="prepGrid">${PREP.map(card).join('')}</div>${PREP.length > 3 ? `<p class="prep-more-wrap"><button class="btn btn-line prep-toggle" type="button" data-prep-toggle aria-expanded="false">+ 더보기 (${PREP.length - 3}개 더)</button></p>` : ''}<p class="disc">${DISCLOSURE} 준비물 사진은 제품 예시 사진이에요. 사진 출처: Saucy(CC BY 4.0)·Santeri Viinamäki(CC BY-SA 4.0)·Alina Kakshapati(CC0)·Wikimedia Commons(CC0, CC BY 2.0).</p></section>`;
}
// 실시간 CCTV (공식 페이지 링크, config/cctv.json)
function cctvSection(regionSlug = '') {
  const list = regionSlug ? CCTV.filter(x => !x.region || x.region === regionSlug) : CCTV;
  if (!list.length) return '';
  const card = x => { const src = /^https?:\/\//.test(x.img || '') ? x.img : imgOr(x.img || 'img/hero/home.jpg', '/img/hero/home.jpg'); return `<a class="cctv-card" href="${esc(x.href)}" target="_blank" rel="noopener"><span class="cctv-view"><img src="${esc(src)}"${x.live ? ` data-cctv-img="${esc(src)}"` : ''} alt="${esc(x.name)} 실시간 미리보기" loading="lazy" decoding="async"><span class="cctv-play" aria-hidden="true">▶</span>${x.live ? '<span class="cctv-live">● LIVE</span>' : ''}</span><strong>${esc(x.name)}</strong><span>${esc(x.desc)}</span><em>${esc(x.provider)}에서 크게 보기 ›</em></a>`; };
  return `<section class="sec" id="cctv">${secHd('📹 실시간 CCTV로 바다·날씨 확인', regionSlug ? '/cctv' : '', '전체 보기')}<div class="cctv-grid">${list.map(card).join('')}</div><p class="note">미리보기 사진 출처: 해양수산부 연안포털 모니터링 영상(10초마다 갱신). 누르면 공식 기관 페이지에서 크게 볼 수 있어요. 영상·사진은 제공 기관 사정에 따라 지연되거나 중단될 수 있어요.</p></section>`;
}
// 교통수단 (공식 링크, config/transport.json)
function transportSection(regionSlug = '') {
  const groups = TRANSPORT.map(g => ({ ...g, items: g.items.filter(it => !regionSlug || !it.regions?.length || it.regions.includes(regionSlug)) })).filter(g => g.items.length);
  if (!groups.length) return '';
  return `<section class="sec" id="transport">${secHd('🚆 교통수단·패키지여행', regionSlug ? '/transport' : '', '전체 보기')}<div class="trans-grid">${groups.map(g => `<div class="trans-group">${g.img ? `<img class="trans-img" src="${esc(g.img)}" alt="${esc(g.imgAlt || g.title)}" width="800" height="533" loading="lazy" decoding="async">` : ''}<div class="trans-body"><strong>${esc(g.title)}</strong><p>${esc(g.desc)}</p>${g.items.map(it => `<a class="trans-link" href="${esc(it.href)}"${it.internal ? '' : ' target="_blank" rel="noopener"'}><span><b>${esc(it.name)}</b><small>${esc(it.desc)}</small></span><em>›</em></a>`).join('')}</div></div>`).join('')}</div><p class="note">시간표·요금·운항 여부는 공식 페이지에서 최종 확인하세요. 교통 사진: 위키미디어 공용(CC 라이선스, 출처는 이미지 출처 기록 참조).</p></section>`;
}
const partnerBanner = (where = '') => `<section class="partner-banner"><div><p class="eyebrow">사장님 공간을 소개하세요</p><h2>이 지역 여행객이 놀러가에서 갈 곳을 고르고 있어요</h2><p>상황별 목록 추천 노출, 사진·소개 공식 등록, 예약·할인 링크 연동을 신청할 수 있어요.</p></div><a class="btn btn-white" href="/partner${where ? '?from=' + encodeURIComponent(where) : ''}"${where ? ' rel="nofollow"' : ''}>입점·광고 문의하기</a></section>`;
const faqBlock = (items, id = '') => items.length ? `<section class="sec faq"${id ? ` id="${id}"` : ''}><h2>자주 묻는 질문</h2>${items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>` : '';
function relatedPosts(region, slug) {
  const arr = (REL[region] || {})[slug] || [];
  const seen = new Set(); const list = arr.filter(x => !seen.has(x.title) && seen.add(x.title));
  if (!list.length) return '';
  return `<section class="sec rel">${secHd('천안 놀러가에서 더 읽기', 'https://cheonan.noluga.com/', '천안 놀러가')}<ul class="rel-list">${list.map(x => `<li><a href="${esc(x.url)}">${esc(x.title)}</a></li>`).join('')}</ul></section>`;
}
function bundleCard(r, co, k) {
  return `<article class="bundle"><a class="bundle-img" href="/${r.slug}/half-day-course">${pic(co.stops[0].images[0], { alt: co.stops[0].name, w: 480, h: 270, want: 480, sizes: '(max-width:767px) 100vw, 540px' })}<span class="tab-badge">반나절 코스</span></a>
<div class="bundle-body"><h3>${esc(r.name)} 코스 ${k + 1}. ${esc(co.stops[0].name)} 출발</h3><p class="meta">명소 2곳 + 식사 1곳 · 직선거리 약 ${co.km}km · 3~4시간</p>
<ol class="bundle-stops">${co.stops.map((s, j) => `<li><span class="n">${j + 1}</span>${pic(s.images[0], { alt: '', w: 56, h: 56, want: 200, sizes: '56px' })}<a href="${placeUrl(s)}"><strong>${esc(s.name)}</strong><small>${typeKo(s)}${j < 2 ? ` · 다음 장소까지 ${dist(s, co.stops[j + 1]).toFixed(1)}km` : ''}</small></a></li>`).join('')}</ol>
<a class="btn btn-line" href="/${r.slug}/half-day-course">코스 전체 보기</a></div></article>`;
}

// ---------- 페이지: 지역×키워드 랜딩 ----------
for (const pg of PAGES) {
  const { region: r, cat: c, places, courses, indexable } = pg;
  const url = `/${r.slug}/${c.slug}`;
  const kw = fill(c.kw, r);
  const n = places.length;
  const top3 = places.slice(0, 3).map(p => p.name).join(', ');
  const title = `${/추천$/.test(kw) ? kw : kw + ' 추천'} ${n}곳 - 주차·예약 팁 정리 | 놀러가`;
  const h1 = `${kw}`;
  const intro = cut(`${r.name}에서 ${c.name} 조건에 맞는 곳 ${n}곳을 골랐어요. ${c.lead}`, 120);
  const ro = w => { const ch = w.charCodeAt(w.length - 1); if (ch < 0xAC00 || ch > 0xD7A3) return '로'; const j = (ch - 0xAC00) % 28; return (j === 0 || j === 8) ? '로' : '으로'; };
  const introL1 = [3, 2, 1].map(k => `${kw}${ro(kw)} ${places.slice(0, k).map(p => p.name).join(', ')} 등 ${n}곳을 골랐어요.`).find(s => s.length <= 85) || `${kw}${ro(kw)} ${n}곳을 골랐어요.`;
  const introHtml = `${esc(introL1)}<br>${esc('주소·운영시간·주차는 한국관광공사 공공데이터로 확인했어요.')}`;
  const desc = cut(`${kw} ${n}곳 비교. ${top3} 등 주차·휴무·예약 정보를 한눈에 정리했어요.`, 155);
  // 편집 원고: 리드·고르는 법·먼저 볼 곳·FAQ({n} = 이 페이지 장소 수). 먼저 볼 곳은 이 페이지 목록에 있는 장소만
  const ed = (EDITORIAL[r.slug] || {})[c.slug] || null;
  const fillN = s => String(s || '').replace(/\{n\}/g, n);
  const edPicks = (ed?.picks || []).map(x => ({ why: fillN(x.why), p: places.find(p => p.name === x.name) })).filter(x => x.p);
  const faqs = mergeFaq((ed?.faq || []).map(([q, a]) => [fillN(q), fillN(a)]), c.faq.map(([q, a]) => [fill(q, r), fill(a, r, top3)]));
  const crumbs = [['홈', '/'], [r.name, `/${r.slug}`], [c.name, url]];
  const reserveNeed = p => /예약|사전/.test(p.reservation + p.opening_hours + (p.ai?.con || '')) ? '필요' : (p.type === 'stay' ? '필요' : '현장 이용');
  const cnt = k => places.filter(p => feats(p).includes(k)).length;
  const featsHere = Object.keys(FEAT_LABEL).filter(k => cnt(k) > 0 && cnt(k) < n || (cnt(k) > 0 && ['parking', 'freepark'].includes(k)));
  const summary = [`주차 정보 있는 곳 ${places.filter(p => p.parking_info).length}곳`, cnt('freepark') ? `무료주차 ${cnt('freepark')}곳` : '', cnt('kids') ? `아이 동반 ${cnt('kids')}곳` : '', cnt('indoor') ? `실내 ${cnt('indoor')}곳` : '', cnt('pet') ? `반려동물 ${cnt('pet')}곳` : ''].filter(Boolean).join(', ');
  const table = `<div class="tbl-wrap"><table class="cmp"><caption>${esc(kw)} 상위 ${Math.min(5, n)}곳 비교</caption><thead><tr><th>장소</th><th>핵심 특징</th><th>주차</th><th>휴무</th><th>사전예약</th></tr></thead><tbody>${places.slice(0, 5).map(p => `<tr><th scope="row"><a href="${placeUrl(p)}">${esc(p.name)}</a></th><td>${esc(cut((p.ai && p.ai.one_liner) || typeKo(p), 30))}</td><td>${esc(cut(p.parking_info || '정보 없음', 18))}</td><td>${esc(cut(p.rest_day || '정보 없음', 14))}</td><td>${reserveNeed(p)}</td></tr>`).join('')}</tbody></table></div>`;
  let listHtml = '';
  if (courses) {
    listHtml = courses.map((co, k) => `<section class="course"><h3>코스 ${k + 1}. ${co.stops.map(s => esc(s.name)).join(' → ')}</h3><p class="course-meta">직선거리 합계 약 ${co.km}km · 3~4시간</p><div class="course-steps">${co.stops.map((s, j) => listCard(s, j, r)).join('')}</div></section>${k === 0 ? infeedCard(r, 'list_infeed') : ''}`).join('');
  } else {
    listHtml = places.map((p, i) => listCard(p, i, r) + (i === 1 ? infeedCard(r, 'list_infeed', 0) : '') + (i === 7 ? infeedCard(r, 'list_infeed_2', 1) : '')).join('');
  }
  const others = pagesOf(r.slug).filter(x => x.cat.slug !== c.slug && x.indexable);
  const nearSame = PAGES.filter(x => x.cat.slug === c.slug && x.region.slug !== r.slug);
  const heroImg = imgOr(`img/situ/${c.slug}.jpg`, places[0].images[0]);
  const { generic } = lodgingFor(r.slug, 0);
  const guide = ed ? `<section class="guide" aria-labelledby="g-h"><h2 id="g-h" class="sr">${esc(kw)}, 어디가 좋을까?</h2>${ed.lead?.length ? `<p class="g-lead">${esc(ed.lead.map(fillN).join(' '))}</p>` : ''}<div class="g-cols">${ed.how?.length ? `<div class="g-how"><h3>이렇게 고르면 편해요</h3><ul>${ed.how.map(x => `<li>${esc(fillN(x))}</li>`).join('')}</ul></div>` : ''}${edPicks.length ? `<div class="g-picks"><h3>먼저 볼 곳</h3><ul>${edPicks.map(({ p, why }) => `<li><a href="${placeUrl(p)}">${pic(p.images[0], { alt: '', w: 64, h: 64, want: 200, sizes: '64px' })}<span><strong>${esc(p.name)}</strong><small>${esc(why)}</small></span></a></li>`).join('')}</ul></div>` : ''}</div>${sisterHtml((SISTER[r.slug] || {})[c.slug], 'sib g-sib')}</section>` : '';
  // 지도: 목록 번호 그대로 핀, 반나절 코스는 코스별 선으로 잇기(보일 때만 카카오맵을 불러옴)
  const mapPts = courses ? courses.flatMap((co, k) => co.stops.filter(s => s.lat).map((s, j) => [+s.lat, +s.lng, s.name, placeUrl(s), `${k + 1}-${j + 1}`, k])) : places.map((p, i) => p.lat ? [+p.lat, +p.lng, p.name, `#p-${p.short_id}`, String(i + 1)] : null).filter(Boolean);
  const mapBlock = mapPts.length >= 2 ? `<section class="kmap kmap-${courses ? 'course' : 'list'}" data-kmap="${courses ? 'course' : 'list'}" data-pts="${esc(JSON.stringify(mapPts))}" aria-labelledby="m-h"><div class="kmap-hd"><h2 id="m-h">지도로 보기 <small>${courses ? `코스 ${courses.length}개` : `${mapPts.length}곳`}</small></h2><button class="kmap-open" type="button" aria-expanded="false">지도 펼치기</button></div><div class="kmap-body"><div class="kmap-canvas" role="img" aria-label="${esc(kw)} 위치 지도"></div><button class="kmap-on" type="button" aria-pressed="false">지도 움직이기</button><p class="kmap-note">${courses ? '번호는 코스-순서예요. 선은 직선 연결이에요.' : '번호는 아래 목록 순서예요. 핀을 누르면 해당 장소로 이동해요.'}</p></div></section>` : '';
  const body = `<section class="lp-hero">${heroPic(heroImg)}${heroImg.startsWith('/img/') ? AI_BADGE : ''}<div class="wrap"><p class="tags"><span>#${esc(r.name)}</span><span>#${esc(c.name.replace(/\s/g, ''))}</span></p><p class="lp-hero-copy">${esc(c.icon)} ${esc(r.name)}, ${esc(c.name)}<br>고민될 때 펼쳐 보세요</p></div></section>
<div class="wrap">
<section class="lp-intro"><p class="qline">“${esc(kw)} 어디가 좋을까요?”</p><span class="q" aria-hidden="true">“</span><h1>${esc(h1)},<br><span class="h1-sub">실패 없는 선택 가이드</span></h1>
<p>${introHtml}</p>
<p class="upd">${ymDot} 기준 · ${n}곳${ed?.lead?.length ? '' : ` · ${esc(c.lead)}`}</p></section>
<div class="h1bar"><strong>${esc(kw)} <b>${n}</b>곳</strong><button class="pill share" type="button">공유</button></div>
<div class="sumbox">${esc(summary)}. 휴무와 운영시간은 바뀔 수 있으니 출발 전에 한 번 더 확인하세요.</div>
${coupangCta('cat_top')}
<div class="lp-grid"><div class="lp-main">
${guide}
${table}
${mapBlock}
${courses ? '' : `<div class="fbar" id="fbar"><div class="chips-f"><button type="button" class="on" data-f="">전체</button>${featsHere.map(k => `<button type="button" data-f="${k}">${FEAT_LABEL[k]} <em>${cnt(k)}</em></button>`).join('')}</div>
<div class="sortbar"><span class="cnt"><b id="fcount">${n}</b>곳</span><div class="sorts"><button type="button" class="on" data-sort="rec">추천순</button><button type="button" data-sort="near">가까운순</button><button type="button" data-sort="name">이름순</button></div><details class="sortinfo"><summary>정렬 기준 ⓘ</summary><p>추천순은 지역 대표 명소를 먼저 두고, 나머지는 공공데이터 항목(운영시간·주차·사진·소개)이 얼마나 채워졌는지와 상황 적합도로 정해요. 광고·제휴 여부는 순서에 반영하지 않아요. 가까운순은 브라우저 위치 권한이 필요해요.</p></details></div></div>`}
<section class="sec"><h2 class="sr">${esc(kw)} ${n}곳 목록</h2><div class="plist" id="plist">${listHtml}</div></section>
${relatedPosts(r.slug, c.slug)}
${coupangStrip('cat_prep')}
${c.slug !== 'stay' ? lodgingRow(r, 'cat_lodging', 4) : ''}
${pageOf(r.slug, 'activity') && c.slug !== 'activity' ? `<section class="sec">${secHd(`${esc(r.name)} 즐길거리·체험`, `/${r.slug}/activity`, '전체 보기')}<p class="lead">입장권이 필요한 곳은 방문 전에 운영시간과 요금을 확인하세요. 체험·액티비티 목록에서 골라 보세요.</p><div class="chips">${pageOf(r.slug, 'activity').places.slice(0, 6).map(p => `<a class="chip" href="${placeUrl(p)}">${esc(p.name)}</a>`).join('')}</div></section>` : ''}
${tourSection(r, 'cat_tour')}
<section class="sec coupon-sec">${secHd('관련 쿠폰·할인 챙기기')}<div class="prep-grid">
<a class="prep-card" href="${COUPON_CITY[r.slug] || COUPON_URL}"><strong>🎟 ${esc(r.name)} 숙소 할인쿠폰</strong><span>핀다여행쿠폰에서 지금 받을 수 있는 쿠폰과 호텔별 조건 확인</span><em>쿠폰 보러 가기 ›</em></a>
<a class="prep-card" href="/coupon-guide"><strong>🧾 쿠폰 이용법</strong><span>숙소 할인쿠폰 받는 법과 예약 전 확인할 조건</span><em>이용법 보기 ›</em></a>
</div><p class="disc">이 페이지의 링크에는 제휴 링크가 포함되어 있어, 구매 시 크리에이터에게 수익이 발생할 수 있지만 구매가격에는 전혀 영향이 없으며, 할인 받을 수 있는 정보가 많습니다. 쿠폰 적용 여부와 조건은 예약처에서 최종 확인하세요.</p></section>
<section class="sec">${secHd(`${esc(r.name)} 다른 상황도 볼까요?`)}<div class="chips">${others.map(x => tagChip(r, x.cat.slug)).join('')}</div>${nearSame.length ? `<h3 class="sub-h">주변 지역 ${esc(c.name)}</h3><div class="chips">${nearSame.map(x => `<a class="chip" href="/${x.region.slug}/${c.slug}">${esc(fill(c.kw, x.region))}<em>${x.places.length}</em></a>`).join('')}</div>` : ''}</section>
${faqBlock(faqs)}
</div><aside class="lp-side">
<div class="side-box"><h2>상황 바꾸기</h2><ul class="side-links">${pagesOf(r.slug).map(x => `<li><a href="/${r.slug}/${x.cat.slug}"${x.cat.slug === c.slug ? ' aria-current="page"' : ''}>${x.cat.icon} ${esc(x.cat.name)}<em>${x.places.length}</em></a></li>`).join('')}</ul></div>
${generic ? `<div class="side-box aff-box"><p class="eyebrow">숙소 예약</p><h2>${esc(r.name)} 숙소 찾기</h2><p>여행 날짜를 넣으면 객실별 가격과 취소 조건을 볼 수 있어요.</p><a class="btn btn-aff" ${affLink(generic.affiliate_url, 'list_side', { region: r.slug, category: c.slug })}>${esc(r.name)} 숙소 할인 가격보기</a><p class="disc">${DISCLOSURE}</p></div>` : ''}
<div class="side-box"><h2>사장님이신가요?</h2><p>이 목록에 공식 추천으로 등록할 수 있어요.</p><a class="btn btn-line" href="/partner?from=${encodeURIComponent(url)}" rel="nofollow">입점·광고 문의</a></div>
</aside></div>
<section class="sec cluster"><h2>${esc(r.name)} 상황별 가이드 모아보기</h2><ol>${others.map(x => `<li><a href="/${r.slug}/${x.cat.slug}">${esc(fill(x.cat.kw, r))}</a></li>`).join('')}</ol></section></div>`;
  const jsonld = [crumbLd(crumbs),
    { '@context': 'https://schema.org', '@type': 'ItemList', name: kw, numberOfItems: n, itemListElement: places.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + placeUrl(p), name: p.name })) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  pg.meta = { url, title, desc, kw, h1, intro, faqs };
  write(url, layout({ title, desc, canonical: url, body, jsonld, noindex: !indexable, crumbs, regionSlug: r.slug, catSlug: c.slug, og: imgOr(`img/situ/${c.slug}.jpg`, '/img/og/default.jpg'), bodyClass: 'pg-list' }));
}

// ---------- 페이지: 장소 상세 ----------
const SCHEMA_TYPE = p => p.is_cafe ? 'CafeOrCoffeeShop' : ({ restaurant: 'Restaurant', stay: 'LodgingBusiness', shopping: 'Store' }[p.type] || 'TouristAttraction');
const placeMap = {};
for (const p of ALL) {
  const r = active.find(x => x.slug === p.region);
  const url = placeUrl(p); placeMap[p.short_id] = url;
  const ai = p.ai || {};
  const tagPages = p.tags.map(t => pageOf(r.slug, t)).filter(Boolean);
  const mainCat = tagPages.find(x => x.places.includes(p)) || tagPages[0];
  const rankIn = mainCat ? mainCat.places.indexOf(p) : -1;
  const crumbs = [['홈', '/'], [r.name, `/${r.slug}`], ...(mainCat ? [[mainCat.cat.name, `/${r.slug}/${mainCat.cat.slug}`]] : []), [p.name, url]];
  const near = ALL.filter(x => x !== p && x.region === p.region).map(x => [x, dist(p, x)]).filter(([, d]) => d < 5).sort((a, b) => a[1] - b[1]).slice(0, 6);
  const { picked, generic } = lodgingFor(r.slug, 6);
  const matchStay = matchStayFor(p, r);
  const affMain = matchStay || generic;
  const kakaoTo = p.lat ? `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}` : `https://map.kakao.com/link/search/${encodeURIComponent(p.name + ' ' + r.name)}`;
  const rows = [['주소', p.address], ['전화', p.phone], ['운영시간', p.opening_hours], ['휴무', p.rest_day], ['이용요금', p.fee], ['주차', p.parking_info], ['주차요금', p.parking_fee], ['대표메뉴', [p.menu, p.menu_more].filter(Boolean).join(' / ')], ['포장', p.packing], ['예약', p.reservation], ['체험 안내', p.exp_guide], ['체험 연령', p.exp_age], ['소요시간', p.spendtime], ['장날', p.fairday], ['판매품목', p.saleitem], ['체크인/아웃', p.checkin ? `${p.checkin} / ${p.checkout}` : ''], ['객실', p.rooms], ['부대시설', p.subfacility], ['유모차', p.stroller], ['반려동물', p.pet], ['홈페이지', p.homepage ? `<a href="${esc(p.homepage)}" target="_blank" rel="noopener nofollow">${esc(cut(p.homepage.replace(/^https?:\/\//, ''), 40))}</a>` : ''], ['정보 확인일', fmtDate(p.modified)]].filter(([, v]) => v);
  // 공공데이터 추가 항목(화장실·시설 이용료 등): 위 표와 같은 내용은 빼고, 객실 항목은 아래 객실 안내로
  const seenVals = rows.map(([, v]) => qKey(v)).filter(s => s.length > 1);
  const extraRows = (p.extra_info || []).filter(([k, v]) => v && !/^객실/.test(k) && !rows.some(([rk]) => rk === k) && !seenVals.some(s => s === qKey(v) || s.includes(qKey(v)) || qKey(v).includes(s)));
  { const at = rows.findIndex(([k]) => k === '홈페이지' || k === '정보 확인일'); rows.splice(at < 0 ? rows.length : at, 0, ...extraRows); }
  // 숙소 객실 안내(공공데이터 정상요금은 참고용으로만)
  const RI = p.rooms_info || [];
  const roomYm = ((RI.map(x => x.note || '').find(Boolean) || '').match(/(\d{4})년\s*(\d{1,2})월/) || []).slice(1, 3);
  const won = v => v ? Number(v).toLocaleString('ko-KR') + '원' : '-';
  const hasFee = RI.some(x => x.fees && Object.values(x.fees).some(Boolean));
  const commonAmen = RI.length > 1 ? (RI[0].amenities || []).filter(a => RI.every(x => (x.amenities || []).includes(a))) : (RI[0]?.amenities || []);
  const rooms = RI.length ? `<section class="card" id="rooms"><h2>객실 안내</h2><div class="tbl-wrap"><table class="cmp rooms"><caption class="sr">${esc(p.name)} 객실 종류</caption><thead><tr><th>객실</th><th>크기</th><th>인원(기준/최대)</th><th>객실 수</th>${hasFee ? '<th>비수기 주중/주말</th><th>성수기 주중/주말</th>' : ''}</tr></thead><tbody>${RI.map(x => `<tr><th scope="row">${esc(x.title)}</th><td>${esc(x.size || '-')}</td><td>${x.base || '-'}/${x.max || '-'}명</td><td>${x.count ? x.count + '실' : '-'}</td>${hasFee ? `<td>${won(x.fees?.offseason_weekday)} / ${won(x.fees?.offseason_weekend)}</td><td>${won(x.fees?.peak_weekday)} / ${won(x.fees?.peak_weekend)}</td>` : ''}</tr>`).join('')}</tbody></table></div>${commonAmen.length ? `<p class="note">공통 시설: ${esc(commonAmen.join(', '))}</p>` : ''}<p class="note">${hasFee ? `요금은 숙소가 공공데이터에 등록한 정상요금이에요${roomYm.length ? `(${roomYm[0]}년 ${+roomYm[1]}월 기준)` : ''}. 실제 판매가와 다를 수 있으니 예약처에서 확인하세요.` : `객실 정보는 공공데이터 기준이에요${roomYm.length ? `(${roomYm[0]}년 ${+roomYm[1]}월 작성)` : ''}.`}</p></section>` : '';
  // 위치 지도: 이 장소 + 근처 가볼만한곳 번호 핀
  const nearPts = near.filter(([x]) => x.lat).map(([x], k) => [+x.lat, +x.lng, x.name, placeUrl(x), String(k + 1)]);
  const locMap = p.lat ? `<div class="kmap kmap-detail" data-kmap="detail" data-pts="${esc(JSON.stringify([[+p.lat, +p.lng, p.name, '', ''], ...nearPts]))}"><div class="kmap-canvas" role="img" aria-label="${esc(p.name)} 위치와 근처 장소 지도"></div><button class="kmap-on" type="button" aria-pressed="false">지도 움직이기</button></div>${nearPts.length ? '<p class="kmap-note">번호는 아래 ‘근처 가볼만한곳’ 순서예요.</p>' : ''}` : '';
  const imgs = p.images.slice(0, 5);
  const gSizes = (i, k) => k === 1 ? '(max-width:767px) 100vw, 1100px' : k === 2 ? (i ? '(max-width:767px) 100vw, 370px' : '(max-width:767px) 100vw, 730px') : (i ? '(max-width:767px) 100vw, 280px' : '(max-width:767px) 100vw, 550px');
  const lics = [...new Set(imgs.map(u => licOf(u).replace('Type', '')).filter(Boolean))].sort();
  const gallery = `<div class="gallery g${imgs.length}">${imgs.map((u, i) => `<a href="${esc(httpsU(u))}" target="_blank" rel="noopener" class="g-${i}">${pic(u, { alt: `${p.name} 사진 ${i + 1}`, w: i ? 400 : 960, h: i ? 300 : 720, want: i ? 480 : 960, prio: i === 0, sizes: gSizes(i, imgs.length) })}</a>`).join('')}<span class="g-count">🖼 사진 ${p.images.length}</span><span class="g-credit">사진: 한국관광공사${lics.length ? ` (공공누리 제${lics.join('·')}유형)` : ''}</span></div>`;
  const infoRows = [['📍', p.address ? `${esc(p.address)} <button class="copy" type="button" data-copy="${esc(p.address)}">복사</button>` : ''], ['🕐', p.opening_hours ? esc(cut(p.opening_hours, 80)) : ''], ['🗓', p.rest_day ? `휴무 ${esc(cut(p.rest_day, 60))}` : ''], ['🅿', p.parking_info ? esc(cut(parkTxt(p.parking_info), 60)) : ''], ['📞', p.phone ? `<a href="tel:${esc(p.phone.replace(/[^\d-]/g, ''))}">${esc(p.phone)}</a>` : '']].filter(([, v]) => v);
  const tips = `<div class="tips">${[['🅿', '주차', ai.parking_tip || (p.parking_info ? parkTxt(p.parking_info) : '') || '주차 정보 없음, 인근 공영주차장 확인 권장'], ['⏱', '대기·예약', ai.waiting_tip || '방문 전 운영 여부를 확인하세요.'], ['👥', '이런 분께', ai.best_for?.length ? ai.best_for.join(' · ') : (tagPages.slice(0, 2).map(x => x.cat.name).join(' · ') || '누구나')], ['⚠', '알고 가세요', ai.con || (p.rest_day ? `휴무: ${cut(p.rest_day, 40)}` : '운영 정보는 바뀔 수 있어요.')]].map(([ic, h, t]) => `<div><i>${ic}</i><b>${h}</b><p>${esc(t)}</p></div>`).join('')}</div>`;
  const pros = ai.pros?.length ? `<ul class="pros">${ai.pros.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const faqs = [];
  if (p.parking_info) faqs.push([`${p.name} 주차 되나요?`, cut(p.parking_info, 140)]);
  if (p.opening_hours) faqs.push([`${p.name} 운영시간은 어떻게 되나요?`, cut(p.opening_hours, 140)]);
  if (p.rest_day) faqs.push([`${p.name} 쉬는 날은 언제인가요?`, cut(p.rest_day, 140)]);
  if (p.fee && faqs.length < 3) faqs.push([`${p.name} 이용요금은 얼마인가요?`, cut(p.fee, 140)]);
  const sameCat = mainCat ? mainCat.places.filter(x => x !== p).slice(0, 8) : [];
  const box = `<div class="book-box"><p class="eyebrow">${esc(p.name)} 방문 준비</p>${affMain ? `<h2>${matchStay ? '날짜별 가격·객실 확인' : `${esc(r.name)} 근처 숙소 찾기`}</h2><p class="bb-sub">${matchStay ? '예약처에서 날짜별 가격과 취소 조건을 확인할 수 있어요.' : '예약처에서 여행 날짜를 넣으면 가격과 취소 조건을 볼 수 있어요.'}</p><p class="proof">장소 정보 기준일 ${fmtDate(p.modified) || BUILD_DATE} (공공데이터)</p><a class="btn btn-aff btn-l" ${affLink(affMain.affiliate_url, 'detail_top_box', { region: r.slug, place: p.short_id })}>${matchStay ? '할인 가격·생생리뷰 보기' : '근처 숙소 할인 가격보기'}</a>` : `<h2>가기 전에 확인하세요</h2><p class="proof">공공데이터 기준 정보 · ${fmtDate(p.modified) || BUILD_DATE} 갱신</p>`}
<a class="btn btn-line" href="${kakaoTo}" target="_blank" rel="noopener">길찾기</a>${p.phone ? `<a class="btn btn-line" href="tel:${esc(p.phone.replace(/[^\d-]/g, ''))}">전화 문의</a>` : ''}${affMain ? `<p class="disc">${DISCLOSURE}</p>` : ''}</div>
<div class="side-box"><h2>한눈에</h2><dl class="kv"><dt>운영</dt><dd>${esc(cut(p.opening_hours || '정보 없음', 60))}</dd><dt>휴무</dt><dd>${esc(cut(p.rest_day || '정보 없음', 40))}</dd><dt>주차</dt><dd>${esc(cut(p.parking_info || '정보 없음', 40))}</dd></dl></div>
<div class="side-box"><h2>${esc(r.name)} 다른 상황</h2><div class="chips">${pagesOf(r.slug).filter(x => x.indexable).slice(0, 6).map(x => tagChip(r, x.cat.slug)).join('')}</div></div>`;
  const inlineBox = affMain ? `<div class="book-inline"><p class="eyebrow">${esc(p.name)} 방문 준비</p><p class="bi-t">${matchStay ? '날짜별 가격·객실 확인' : `${esc(r.name)} 근처 숙소 찾기`}</p><a class="btn btn-aff btn-l" ${affLink(affMain.affiliate_url, 'detail_top_box', { region: r.slug, place: p.short_id })}>${matchStay ? '할인 가격·생생리뷰 보기' : '근처 숙소 할인 가격보기'}</a><p class="disc">${DISCLOSURE}</p></div>` : '';
  const third = matchStay ? `<a class="mb-main" ${affLink(matchStay.affiliate_url, 'mobile_sticky_bottom', { region: r.slug, place: p.short_id })}>예약하기</a>` : p.phone ? `<a class="mb-main" href="tel:${esc(p.phone.replace(/[^\d-]/g, ''))}">전화하기</a>` : generic ? `<a class="mb-main" ${affLink(generic.affiliate_url, 'mobile_sticky_bottom', { region: r.slug, place: p.short_id })}>근처 숙소</a>` : '';
  const mbar = `<div class="mbar"><p class="mb-proof">공공데이터 기준 정보 · ${fmtDate(p.modified) || BUILD_DATE} 갱신</p><div class="mb-row"><button class="mb-save save" type="button" data-save="${p.short_id}" aria-label="저장">♡</button><a class="mb-line" href="${kakaoTo}" target="_blank" rel="noopener">길찾기</a>${third}</div></div>`;
  const desc = cut(`${p.name}(${r.name} ${typeKo(p)}) ${ai.one_liner || ''} 운영시간·휴무·주차 정보와 장단점, 근처 가볼만한곳까지 정리했어요.`, 155);
  const body = `<div class="wrap detail">
<div class="d-title"><div><p class="d-tags"><span class="chip-s">${typeKo(p)}</span>${p.tags.slice(0, 4).map(t => catBy[t] ? `<a class="chip-s" href="/${r.slug}/${t}">#${esc(catBy[t].name)}</a>` : '').join('')}</p><h1>${esc(p.name)}</h1>
<p class="d-meta"><b class="idx">정보 완성도 ${infoIdx(p)}</b> · ${esc(dong(p))} · ${typeKo(p)}${mainCat && rankIn >= 0 ? ` · <a href="/${r.slug}/${mainCat.cat.slug}">${esc(fill(mainCat.cat.kw, r))} ${mainCat.places.length}곳 중 ${rankIn + 1}번째</a>` : ''}</p></div>
<div class="d-act"><button class="pill save" type="button" data-save="${p.short_id}">♡ 저장</button><button class="pill share" type="button">공유</button></div></div>
${gallery}
<nav class="dtabs" aria-label="섹션"><a href="#ov">개요</a><a href="#info">이용 정보</a>${rooms ? '<a href="#rooms">객실</a>' : ''}<a href="#tips">방문 팁</a><a href="#loc">위치</a>${near.length ? '<a href="#near">근처</a>' : ''}</nav>
<div class="detail-grid"><div class="detail-main">
<section class="card" id="ov">${ai.one_liner ? `<p class="d-one">${esc(ai.one_liner)}</p>` : ''}<ul class="info-rows">${infoRows.map(([ic, v]) => `<li><i>${ic}</i><span>${v}</span></li>`).join('')}</ul>${pros ? `<h2 class="h-s">이래서 좋아요</h2>${pros}` : ''}</section>${coupangCta('place_top')}${inlineBox}
<section class="card" id="info"><h2>이용 정보</h2><table class="spec">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${k === '홈페이지' ? v : esc(tidyVal(v))}</td></tr>`).join('')}</table><p class="note">정보 기준: 한국관광공사 TourAPI. 현장 사정으로 바뀔 수 있어요.</p></section>
${rooms}
<section class="card" id="tips"><h2>방문 팁</h2>${tips}${sisterHtml((SISTER.place || {})[p.short_id])}</section>
${p.overview ? `<section class="card"><h2>${esc(p.name)} 소개</h2><p class="ov">${esc(p.overview)}</p></section>` : ''}
${tagPages.length ? `<section class="card"><h2>이 장소가 어울리는 상황</h2><div class="chips">${tagPages.map(x => tagChip(r, x.cat.slug)).join('')}</div></section>` : ''}
<section class="card" id="loc"><h2>위치</h2><p class="addr">${esc(p.address || '주소 정보 없음')}</p>${locMap}<div class="map-links"><a class="btn btn-line" href="https://map.naver.com/p/search/${encodeURIComponent(p.name + ' ' + r.name)}" target="_blank" rel="noopener">네이버 지도</a>${p.lat ? `<a class="btn btn-line" href="https://map.kakao.com/link/map/${encodeURIComponent(p.name)},${p.lat},${p.lng}" target="_blank" rel="noopener">카카오맵</a>` : ''}<a class="btn btn-line" href="${kakaoTo}" target="_blank" rel="noopener">길찾기</a></div></section>
${coupangStrip('place_prep')}
${picked.length ? `<section class="card">${secHd('함께 보면 좋은 근처 숙소', pageOf(r.slug, 'stay') ? `/${r.slug}/stay` : '', '숙소 목록')}<div class="city-grid">${picked.map(l => `<a class="stay-card" ${affLink(l.affiliate_url, 'detail_nearby_card', { region: r.slug, place: p.short_id })}><div class="stay-img">${pic(l.img || stayFallback(r.slug), { alt: l.img ? l.title : '', w: 400, h: 250, want: 400, sizes: '(max-width:767px) 100vw, 360px' })}</div><div class="stay-body"><strong>${esc(l.title)}</strong><span class="stay-cta">할인 가격보기 ›</span></div></a>`).join('')}</div><p class="disc">${DISCLOSURE}</p></section>` : ''}
${near.length ? `<section class="card" id="near"><h2>근처 가볼만한곳</h2><ul class="near">${near.map(([x, d], k) => `<li><a href="${placeUrl(x)}"><b class="nn" aria-hidden="true">${k + 1}</b>${pic(x.images[0], { alt: '', w: 72, h: 72, want: 200, sizes: '72px' })}<span><strong>${esc(x.name)}</strong><small>${typeKo(x)} · ${d < 1 ? Math.round(d * 1000) + 'm' : d.toFixed(1) + 'km'}${d < 1.2 ? ` · 걸어서 약 ${Math.max(1, Math.round(d * 1000 / 67))}분` : ''}</small></span></a></li>`).join('')}</ul></section>` : ''}
${sameCat.length ? `<section class="sec">${secHd(`${esc(fill(mainCat.cat.kw, r))} 다른 곳`, `/${r.slug}/${mainCat.cat.slug}`, `${mainCat.places.length}곳 전체 보기`)}<div class="hscroll">${sameCat.map((x, k) => pcCard(x, { square: true, sizes: '(max-width:767px) 72vw, 260px', defer: k >= 2 })).join('')}</div></section>` : ''}
${faqBlock(faqs)}
<p class="owner">이 매장의 사장님이신가요? <a href="/partner?from=${encodeURIComponent(url)}&biz=${encodeURIComponent(p.name)}" rel="nofollow">공식 정보 등록·수정 요청하기 ›</a></p>
</div><aside class="detail-side">${box}</aside></div></div>`;
  const ld = { '@context': 'https://schema.org', '@type': SCHEMA_TYPE(p), name: p.name, image: p.images.slice(0, 3).map(httpsU), address: { '@type': 'PostalAddress', streetAddress: p.address, addressCountry: 'KR' }, url: SITE + url };
  if (p.lat) ld.geo = { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lng };
  if (p.phone) ld.telephone = p.phone;
  if (p.menu && p.type === 'restaurant') ld.servesCuisine = p.menu;
  const jl = [crumbLd(crumbs), ld];
  if (faqs.length) jl.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  write(url, layout({ title: `${p.name} - 운영시간·주차·장단점 정리 | ${r.name} ${typeKo(p)} | 놀러가`, desc, canonical: url, body, jsonld: jl, crumbs, back: mainCat ? [`${r.name} ${mainCat.cat.name} 목록으로`, `/${r.slug}/${mainCat.cat.slug}`] : null, regionSlug: r.slug, placeId: p.short_id, og: httpsU(p.images[0]), mbar, bodyClass: 'pg-detail' }));
}
// 중복으로 빠진 장소(config/exclude.json 의 dup_of)는 남긴 쪽 페이지로 301 (Worker 가 short_id 로 찾음)
for (const x of (exists('config/exclude.json') ? read('config/exclude.json').ids : [])) {
  if (!x.dup_of || !exists(`data/places/${x.region}.json`)) continue;
  const gone = read(`data/places/${x.region}.json`).find(p => String(p.external_id) === String(x.id));
  const kept = ALL.find(p => String(p.external_id) === String(x.dup_of));
  if (gone && kept) placeMap[gone.short_id] = placeUrl(kept);
}
fs.mkdirSync('src', { recursive: true });
fs.writeFileSync('src/place-map.json', JSON.stringify(placeMap));

// ---------- 페이지: 지역 허브 ----------
// 장소 데이터(공공데이터)가 아직 없는 지역은 검증된 제휴 숙소 정보만으로 '숙소·호텔' 페이지를 만든다.
// URL(/지역)은 지역 허브와 같게 두어, data/places/{지역}.json 이 들어오면 이 페이지가 자동으로 지역 허브로 바뀐다.
const staysOf = slug => LODGING.filter(l => l.region === slug);
const realStays = slug => staysOf(slug).filter(l => !isGenericStay(l)).sort((a, b) => ((b.featured ? 1 : 0) - (a.featured ? 1 : 0)) || ((a.rank || 99) - (b.rank || 99)));
const hasPlaces = slug => (PLACES[slug] || []).length > 0;
const stayChecked = slug => { const c = staysOf(slug).map(l => l.checked).filter(Boolean).sort(); return c.length ? c[c.length - 1] : BUILD_DATE; };
const stayThumb = slug => { const l = realStays(slug)[0]; return l && l.img ? '/img/' + l.img : ''; };
const regionThumb = r => imgOr(`img/hero/${r.slug}.jpg`, (PLACES[r.slug] || [])[0]?.images?.[0] || '') || stayThumb(r.slug);
function lodgingPage(r) {
  const list = realStays(r.slug);
  const n = list.length;
  const checked = stayChecked(r.slug);
  const url = `/${r.slug}`;
  const crumbs = [['홈', '/'], ['전체 지역', '/regions'], [`${r.name} 숙소`, url]];
  const kinds = {}; for (const l of list) if (l.kind) kinds[l.kind] = (kinds[l.kind] || 0) + 1;
  const kindTxt = Object.entries(kinds).map(([k, v]) => `${k} ${v}곳`).join(' · ');
  const grades = {};
  for (const l of list) { const g = String(l.grade || '').trim(); if (g) grades[g] = (grades[g] || 0) + 1; }
  const gradeTxt = Object.entries(grades).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([g, v]) => `${g} ${v}곳`).join(' / ');
  const kindTip = [...new Set(Object.keys(kinds).map(k => /한옥|게스트/.test(k) ? '한옥·게스트하우스는 화장실·샤워실 공용 여부' : /펜션|풀빌라/.test(k) ? '펜션·풀빌라는 인원 기준과 독채 여부' : /호텔|리조트/.test(k) ? '호텔·리조트는 조식·주차·부대시설 제공 여부' : ''))].filter(Boolean).join(', ');
  const areas = [...new Set(list.map(l => l.area).filter(Boolean))].slice(0, 6);
  // 지역 소개는 확인된 일반 정보(설정에 적힌 소개) 중 '정리했어요' 같은 이 페이지에 없는 주장을 뺀 문장만 쓴다
  const introTxt = String(r.intro || '').split(/(?<=[.?!])\s+/).filter(s => !/정리했|골랐|모았/.test(s)).join(' ').trim() || r.tagline;
  const hero = stayThumb(r.slug);
  const off = OFFICIAL.regions ? OFFICIAL.regions[r.slug] : null;
  const offSrc = it => (it.links || []).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener nofollow">${esc(l.label)} ↗</a>`).join('');
  const offAreas = off ? `<section class="sec" id="area">${secHd(`${esc(r.name)} 숙소, 어디에 묵을지`)}<p class="note">${esc(off.areas.intro)}</p><div class="off-cards">${off.areas.items.map(a => { const key = Object.keys(SIGHT_IMG).find(k => a.name.includes(k.split('·')[0])); const im = key ? SIGHT_IMG[key] : null; const src = im ? im.img : regionThumb(r); return `<article class="off-card off-img-card"><span class="off-view">${pic(src, { alt: a.name, w: 480, h: 300, want: 480, sizes: '(max-width:767px) 100vw, 360px' })}</span><h3>${esc(a.name)}</h3><p>${esc(a.text)}</p><p class="off-src">${offSrc(a)}${im ? `<span class="img-credit">사진 ${esc(im.credit)}</span>` : ''}</p></article>`; }).join('')}</div></section>` : '';
  const offAccess = off ? `<section class="sec" id="access">${secHd(`${esc(r.name)} 도착과 이동`)}<p class="note">${esc(off.access.intro)}</p><dl class="off-list">${off.access.items.map(a => `<div><dt>${esc(a.name)}</dt><dd><p>${esc(a.text)}</p><p class="off-src">${offSrc(a)}</p></dd></div>`).join('')}</dl></section>` : '';
  const offSights = off ? `<section class="sec" id="sights">${secHd(`${esc(r.name)} 대표 명소 3곳`)}<div class="off-cards">${off.sights.items.map((a, i) => { const im = SIGHT_IMG[a.name]; const src = im ? im.img : regionThumb(r); return `<article class="off-card off-img-card"><span class="off-view">${pic(src, { alt: a.name, w: 480, h: 300, want: 480, sizes: '(max-width:767px) 100vw, 360px' })}<span class="off-no">${i + 1}</span></span><h3>${esc(a.name)}</h3><p>${esc(a.text)}</p><p class="off-src">${offSrc(a)}${im ? `<span class="img-credit">사진 ${esc(im.credit)}</span>` : ''}</p></article>`; }).join('')}</div><p class="note">명소 정보는 아래 자료 출처의 공식 안내를 그대로 옮겼어요. 운영시간·요금은 바뀔 수 있으니 방문 전에 확인하세요.</p></section>` : '';
  const offFirst = off ? `<section class="sec" id="firstday">${secHd('첫날 이동 순서')}<ol class="off-steps">${off.firstDay.items.map(t => `<li>${esc(t)}</li>`).join('')}</ol></section>` : '';
  const offSources = off && (off.sources || []).length ? `<details class="off-srcs"><summary>자료 출처 ${off.sources.length}곳 (${esc(OFFICIAL.checked)} 확인)</summary><ul>${off.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.label)}</a></li>`).join('')}</ul><p>소요 시간·거리는 해당 기관이 안내한 값만 적었어요. 버스 시간표와 관람 시간은 바뀔 수 있으니 이동 전에 확인하세요.</p></details>` : '';
  const chipOf = l => [l.kind, ...String(l.grade || '').split('·').map(s => s.trim()).filter(t => t && !String(l.kind || '').includes(t))].filter(Boolean).slice(0, 3).map(x => `<span>${esc(cut(x, 14))}</span>`).join('');
  const card = (l, i) => `<a class="stay-card" ${affLink(l.affiliate_url, 'stay_list', { region: r.slug })}><div class="stay-img">${pic(l.img ? '/img/' + l.img : stayFallback(r.slug), { alt: l.img ? l.title : `${r.name} 지역 예시 사진`, w: 400, h: 250, want: 400, sizes: '(max-width:767px) 46vw, 270px' })}</div><div class="stay-body"><strong>${i + 1}. ${esc(l.title)}</strong><span class="chips-s">${chipOf(l)}</span>${l.area ? `<small class="stay-area">📍 ${esc(cut(l.area, 26))}</small>` : ''}<span class="stay-cta">할인 가격보기 ›</span></div></a>`;
  const body = `<section class="hub-hero">${hero ? heroPic(hero, `${r.name} 숙소`) : ''}<div class="wrap"><p class="eyebrow" style="color:#bfeee2">${esc(r.province || '국내')} 숙소</p><h1>${esc(r.name)} 숙소·호텔</h1><p>${esc(r.tagline)}</p></div></section>
<nav class="htabs"><div class="wrap"><a href="#stay">숙소 ${n}곳</a><a href="#compare">한눈에 비교</a>${off ? '<a href="#area">권역</a><a href="#access">교통</a><a href="#sights">대표 명소</a><a href="#firstday">첫날 동선</a>' : ''}<a href="#how">어디에 묵을까</a><a href="#more">주변 지역</a></div></nav>
<div class="wrap">
<p class="stat">숙소 ${n}곳 · 가격·등급 확인 ${esc(checked)}${off ? ' · 권역·교통·대표 명소는 공식 안내로 정리했어요' : ' · 지역 명소·맛집 정보는 준비 중이에요'}</p>
<p class="hub-intro">${esc(introTxt)} 이 페이지에서는 ${esc(r.name)} 숙소 ${n}곳을 사진·등급·위치로 정리하고${off ? ', 도착 교통과 숙소를 고를 권역, 대표 명소 3곳을 공식 안내로 함께 붙였어요.' : ' 정리했어요.'}</p>
${coupangCta('lodging_top')}
<section class="sec" id="stay">${secHd(`${esc(r.name)} 숙소·호텔 ${n}곳`)}<p class="note">여기어때 추천순과 후기 수로 고른 ${esc(r.name)} 숙소예요(${esc(checked)} 확인, 광고 노출 숙소 제외). 객실 요금과 후기는 날짜마다 달라 예약처에서 확인하세요.</p>
<div class="grid4">${list.map(card).join('')}</div>${platformBar(r, lodgingFor(r.slug, 1).generic, 'stay_list')}${benefitBar(r)}
<p class="disc">${DISCLOSURE}</p></section>
${coupangStrip('lodging_prep')}
<section class="sec" id="compare">${secHd('숙소 한눈에 비교')}${stayCompareTable(r, list, 'stay_table')}</section>
${tourSection(r, 'stay_tour')}
${offAreas}
${offAccess}
${offSights}
${offFirst}
${offSources}
<section class="sec" id="how">${secHd(`${esc(r.name)} 숙소, 어디에 묵을까?`)}<div class="g-how"><h3>실패 없이 고르는 체크 포인트</h3><ul><li>타입: ${esc(kindTxt || '정보 없음')}. 예약처 분류를 그대로 적었어요.${kindTip ? ` ${esc(kindTip)}를 예약 전에 확인하세요.` : ''}</li><li>등급: ${esc(gradeTxt || '정보 없음')}. 등급은 예약처 표기를 그대로 적었어요.</li><li>위치: 숙소에서 가까운 기준지를 적어 두었어요. ${esc(areas.join(' / '))}.</li><li>가격·후기: ${esc(checked)}에 확인한 뒤로 바뀔 수 있어요. 결제 화면에서 최종 금액을 확인하세요.</li><li>결제 전에 <a href="${COUPON_URL}">🎟 숙소 할인쿠폰</a>도 확인해 보세요. 쿠폰 조건은 예약처마다 달라요.</li></ul></div>
<p class="note">${off ? '맛집·장소 목록은 한국관광공사 TourAPI 공공데이터를 받아 순서대로 채우고 있어요. 대표 명소 3곳과 교통·권역 정보는 위에 공식 안내로 연결했어요.' : '이 지역의 명소·맛집 정보는 한국관광공사 TourAPI 공공데이터를 받아 순서대로 채우고 있어요. 지금은 숙소만 정리되어 있어요.'}</p></section>
<section class="sec cluster" id="more"><h2>주변 지역 보기</h2><ol>${nearbyRegions(r).map(x => `<li><a href="/${x.slug}">${esc(x.name)} 가볼만한곳</a></li>`).join('')}</ol>
<h3 class="sub-h">여행 가이드</h3><ol><li><a href="/guides">놀러가 여행 가이드 전체</a></li></ol></section>
</div>`;
  const jl = [crumbLd([['홈', '/'], ['전체 지역', '/regions'], [r.name, url]]), { '@context': 'https://schema.org', '@type': 'ItemList', name: `${r.name} 숙소·호텔`, itemListElement: list.map((l, i) => ({ '@type': 'ListItem', position: i + 1, name: l.title })) }];
  write(url, layout({ title: `${r.name} 숙소·호텔 ${n}곳 - ${off ? off.titleTail : '등급·위치·사진과 가격 확인'} | 놀러가`, desc: cut(`${r.name} 숙소·호텔 ${n}곳을 사진·등급·위치로 비교하고${off ? `, ${off.titleTail}까지 공식 안내로 정리했어요.` : ' 정리했어요.'} ${checked} 기준 확인, 요금은 예약처에서 확인하세요.`, 155), canonical: url, body, jsonld: jl, crumbs, og: hero || '/img/og/default.jpg', regionSlug: r.slug, bodyClass: 'pg-hub' }));
}
for (const r of active) {
  if (!hasPlaces(r.slug)) { lodgingPage(r); continue; }
  const pgs = pagesOf(r.slug);
  const url = `/${r.slug}`;
  const crumbs = [['홈', '/'], [r.province || '국내', url], [r.name, url]];
  const featured = pgs.filter(p => p.indexable && p.cat.slug !== 'half-day-course').slice(0, 6);
  const ps = PLACES[r.slug] || [];
  const total = ps.length;
  const top3 = ps.filter(p => ['attraction', 'culture'].includes(p.type)).sort((a, b) => score(b) - score(a)).slice(0, 3);
  const sights = ps.filter(p => ['attraction', 'culture', 'leisure'].includes(p.type) && !top3.includes(p)).sort((a, b) => score(b) - score(a)).slice(0, 8);
  const eats = ps.filter(p => p.type === 'restaurant').sort((a, b) => score(b) - score(a)).slice(0, 8);
  const courses = buildCourses(r.slug).slice(0, 2);
  const hubRel = (REL[r.slug] || {})._hub || [];
  const edHub = (EDITORIAL[r.slug] || {})._hub || {};
  const seen = new Set();
  const rainy = pageOf(r.slug, 'rainy-day'), kids = pageOf(r.slug, 'kids'), fp = pageOf(r.slug, 'free-parking');
  const baseFaq = [
    rainy && [`${r.name}에서 비 올 때 갈 만한 곳은?`, `${rainy.places.slice(0, 3).map(p => p.name).join(', ')}처럼 실내에서 오래 머물 수 있는 곳이 좋아요. 전체 ${rainy.places.length}곳은 비올때 가이드에 있어요.`],
    kids && [`${r.name}에서 아이와 가기 좋은 곳은?`, `${kids.places.slice(0, 3).map(p => p.name).join(', ')} 등 ${kids.places.length}곳을 아이와 가볼만한곳 가이드에 모았어요.`],
    fp && [`${r.name} 무료주차 되는 관광지가 있나요?`, `공공데이터에 무료주차로 적힌 곳 ${fp.places.length}곳을 따로 정리했어요. ${fp.places.slice(0, 2).map(p => p.name).join(', ')} 등이 있어요.`],
    [`${r.name} 장소 정보는 언제 기준인가요?`, `한국관광공사 TourAPI 공공데이터를 ${BUILD_DATE} 기준으로 반영했어요. 운영시간과 휴무는 바뀔 수 있으니 방문 전 확인하세요.`]
  ].filter(Boolean);
  const faqs = mergeFaq(edHub.faq || [], baseFaq, 7);
  const hubHero = imgOr(`img/hero/${r.slug}.jpg`, (ps[0] || {}).images?.[0] || '');
  // 허브 지도: 대표 명소·볼거리(초록)와 맛집·카페(주황) 핀, 누르면 장소 페이지로
  const hubPts = [...top3, ...sights, ...eats].filter(p => p.lat).map(p => [+p.lat, +p.lng, p.name, placeUrl(p), '', p.type === 'restaurant' ? 1 : 0]);
  const hubMap = hubPts.length >= 3 ? `<section class="sec kmap kmap-hub" id="map" data-kmap="hub" data-pts="${esc(JSON.stringify(hubPts))}" aria-labelledby="hm-h"><div class="kmap-hd"><h2 id="hm-h">${esc(r.name)} 지도로 보기 <small>명소·맛집 ${hubPts.length}곳</small></h2><button class="kmap-open" type="button" aria-expanded="false">지도 펼치기</button></div><div class="kmap-body"><div class="kmap-canvas" role="img" aria-label="${esc(r.name)} 대표 명소와 맛집 위치 지도"></div><button class="kmap-on" type="button" aria-pressed="false">지도 움직이기</button><p class="kmap-note"><span class="kl kl0"></span>명소 <span class="kl kl1"></span>맛집·카페 · 핀을 누르면 장소 정보로 이동해요.</p></div></section>` : '';
  const body = `<section class="hub-hero">${heroPic(hubHero)}${hubHero.startsWith('/img/') ? AI_BADGE : ''}<div class="wrap"><h1>${esc(r.name)} 가볼만한곳</h1><p>${esc(r.tagline)}. ${esc(r.intro)}</p></div></section>
<nav class="htabs"><div class="wrap"><a href="#situ">상황별</a><a href="#top">대표 명소</a>${hubMap ? '<a href="#map">지도</a>' : ''}<a href="#sights">볼거리</a>${eats.length ? '<a href="#eats">맛집·카페</a>' : ''}<a href="#stay">숙소</a><a href="#guide">가이드</a></div></nav>
<div class="wrap">
<p class="stat">장소 ${total}곳 · 상황 가이드 ${pgs.length}개 · 최근 업데이트 ${BUILD_DATE}</p>${edHub.intro ? `<p class="hub-intro">${esc(edHub.intro)}</p>` : ''}${sisterHtml((SISTER[r.slug] || {})._hub, 'sib hub-sib')}
${coupangCta('hub_top')}
<section class="sec" id="situ">${secHd(`${esc(r.name)} 상황별 바로가기`)}<div class="situ-tiles">${pgs.map(x => `<a href="/${r.slug}/${x.cat.slug}"><i>${x.cat.icon}</i><span><strong>${esc(x.cat.name)}</strong><small>${x.places.length}곳</small></span></a>`).join('')}</div></section>
${top3.length ? `<section class="sec" id="top">${secHd(`${esc(r.name)} 대표 명소 TOP 3`)}<div class="grid3">${top3.map((p, i) => pcCard(p, { rank: i + 1, square: true, sizes: '(max-width:767px) 46vw, 360px' })).join('')}</div><p class="note">지역 대표 명소 중 공공데이터 정보가 충실한 곳 순이에요. 광고와 무관해요.</p></section>` : ''}
${hubMap}
${coupangStrip('hub_prep')}
${featured.map((pg, k) => `<section class="sec">${secHd(`${pg.cat.icon} ${esc(fill(pg.cat.kw, r))}`, `/${r.slug}/${pg.cat.slug}`, `전체 ${pg.places.length}곳 보기`)}<div class="hscroll">${pg.places.slice(0, 8).map((p, j) => pcCard(p, { square: true, sizes: '(max-width:767px) 72vw, 260px', defer: j >= 2 })).join('')}</div></section>${k === 1 ? lodgingRow(r, 'hub_lodging', 10, 'stay') : ''}`).join('')}
${featured.length < 2 ? lodgingRow(r, 'hub_lodging', 10, 'stay') : ''}
${tourSection(r, 'hub_tour')}
${sights.length ? `<section class="sec" id="sights">${secHd(`${esc(r.name)} 볼거리`)}<div class="grid4">${sights.map(p => pcCard(p)).join('')}</div></section>` : ''}
${eats.length ? `<section class="sec" id="eats">${secHd(`${esc(r.name)} 맛집·카페`, pageOf(r.slug, 'food') ? `/${r.slug}/food` : '', '맛집 가이드')}<div class="grid4">${eats.map(p => pcCard(p)).join('')}</div></section>` : ''}
${courses.length ? `<section class="sec">${secHd(`${esc(r.name)} 반나절 코스`, `/${r.slug}/half-day-course`, '코스 전체 보기')}<div class="bundles">${courses.map((co, k) => bundleCard(r, co, k)).join('')}</div></section>` : ''}
${hubRel.length ? `<section class="sec rel">${secHd(`${esc(r.local_site?.name || '')}에서 많이 본 글`, esc(r.local_site?.url || ''), esc(r.local_site?.name || ''))}<ul class="rel-list">${hubRel.filter(x => !seen.has(x.title) && seen.add(x.title)).map(x => `<li><a href="${esc(x.url)}">${esc(x.title)}</a></li>`).join('')}</ul></section>` : ''}
${(() => { const rel = COLUMNS.filter(g => g.region === r.slug || (g.regions || []).includes(r.slug)); return rel.length ? `<section class="sec rel">${secHd(`${esc(r.name)} 여행칼럼`, '/columns', '칼럼 전체 보기')}<ul class="rel-list">${rel.map(g => `<li><a href="${esc(g.url)}">${esc(g.h1)}</a></li>`).join('')}</ul></section>` : ''; })()}
${cctvSection(r.slug)}
${transportSection(r.slug)}
${faqBlock(faqs)}
<section class="sec cluster" id="guide"><h2>${esc(r.name)} 조건별 가이드 전체</h2><ol>${pgs.map(x => `<li><a href="/${r.slug}/${x.cat.slug}">${esc(fill(x.cat.kw, r))}</a> <small>${x.places.length}곳</small></li>`).join('')}</ol>
<h3 class="sub-h">주변 지역</h3><ol>${nearbyRegions(r).map(x => `<li><a href="/${x.slug}">${esc(x.name)} 가볼만한곳</a></li>`).join('')}</ol></section>
</div>`;
  const jl = [crumbLd([['홈', '/'], [r.name, url]]), { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  write(url, layout({ title: `${r.name} 가볼만한곳 상황별 정리 - 비올때·아이와·무료주차 | 놀러가`, desc: cut(`${r.name} 여행지 ${total}곳을 비 올 때, 아이와, 무료주차, 애견동반 같은 상황별로 나눴어요. 주차·휴무·예약 팁까지 한 번에 확인하세요.`, 155), canonical: url, body, jsonld: jl, crumbs: [['홈', '/'], [r.name, url]], regionSlug: r.slug, og: imgOr(`img/hero/${r.slug}.jpg`, '/img/og/default.jpg'), bodyClass: 'pg-hub' }));
}

// ---------- 카테고리 구조(네이버 지식iN 여행 분류 기준: 국내 테마·권역, 해외 대륙) ----------
// 홈 '카테고리로 찾기' + /travel(전체 카테고리) + /travel/{테마} + /area/{권역} + /world/{대륙}
const POPULAR_ORDER = ['jeju','busan','seoul','gangneung','gyeongju','yeosu','sokcho','jeonju','incheon','daegu','daejeon','suwon','cheonan','tongyeong','geoje','suncheon','danyang','chuncheon','gapyeong','yangyang','pohang','ulsan','gwangju','andong','namhae','mokpo','taean','pyeongchang','goseong','cheongju','yangpyeong','paju','hwaseong','boryeong','damyang','gunsan','gongju','buyeo','samcheok','donghae','jeongseon','yeongwol','hongcheon','wonju','jinju','changwon','gimhae','ulleung','wando','haenam','boseong','gwangyang','naju','iksan','namwon','muju','seosan','chungju','jecheon','milyang','gumi','yeongju','mungyeong'];
const popRank0 = slug => { const i = POPULAR_ORDER.indexOf(slug); return i < 0 ? 999 : i; };
const CAT_URLS = [];
let CATNAV_HTML = '';
{
  const lc = p => String(p.lcls || '');
  const outdoor = p => ['attraction', 'leisure', 'culture'].includes(p.type);
  const CT = [
    { slug: 'beach', name: '바다·해수욕장', icon: '🏖️', kw: '국내 바다 여행지 추천', h1: '국내 바다 여행지 추천, 해수욕장·해변 어디가 좋을까?', subs: ['해수욕장 추천', '국내 바다 여행', '바다 보이는 곳', '겨울 바다 여행'], desc: '해수욕장·해변, 섬, 포구, 해안 절경을 지역별로 모았어요',
      pred: p => outdoor(p) && !['daegu', 'daejeon', 'cheonan', 'seoul', 'asan'].includes(p.region_slug) && (/^NA02(05|07|08|09)|^NA030[35]/.test(lc(p)) || /해수욕장|해변|해안/.test(p.name)) },
    { slug: 'mountain-valley', name: '산·계곡', icon: '⛰️', kw: '국내 산 여행지·계곡 추천', h1: '국내 산 여행지·계곡 추천, 등산과 물놀이 어디로 갈까?', subs: ['계곡 추천', '국내 산 여행지', '자연휴양림', '폭포 명소'], desc: '산, 계곡, 폭포, 국립공원과 자연휴양림을 지역별로 모았어요',
      pred: p => outdoor(p) && (/^NA01(01|02|03|04|05)|^NA040[1236]/.test(lc(p)) || /계곡|폭포|휴양림/.test(p.name)) },
    { slug: 'theme-park', name: '놀이공원·워터파크', icon: '🎢', kw: '놀이공원·워터파크 추천', h1: '놀이공원·워터파크 추천, 아이와 하루 종일 놀 곳', subs: ['놀이공원 추천', '워터파크 추천', '테마파크', '눈썰매장'], desc: '놀이공원, 워터파크, 테마파크, 루지·썰매장을 지역별로 모았어요',
      pred: p => outdoor(p) && (/^VE020[12]|^LS010[3]|^LS0110|^LS0401/.test(lc(p)) || /워터파크|놀이공원|테마파크|루지|썰매/.test(p.name)) && !/수목원|식물원|아쿠아리움|동물원|러브랜드/.test(p.name) },
    { slug: 'zoo-garden', name: '동물원·식물원', icon: '🦁', kw: '동물원·식물원·아쿠아리움 추천', h1: '동물원·식물원·아쿠아리움 추천, 비 와도 아이와 가기 좋은 곳', subs: ['국내 아쿠아리움', '수목원 추천', '식물원', '목장 체험'], desc: '동물원, 아쿠아리움, 수목원·식물원, 목장과 생태공원을 모았어요',
      pred: p => outdoor(p) && (/^NA0407|^VE020[34]|^EX0302/.test(lc(p)) || /동물원|식물원|수목원|아쿠아리움|곤충|생태원|목장/.test(p.name)) && !/식당|카페/.test(p.name) },
    { slug: 'heritage-experience', name: '체험관광지·유적지', icon: '🏯', kw: '국내 유적지·체험 여행지 추천', h1: '국내 유적지·체험 여행지 추천, 보고 배우는 여행', subs: ['국내 유적지', '체험여행지', '역사 여행', '온천 여행'], desc: '궁궐·성곽·사찰 같은 유적지와 농촌·어촌·온천 체험 관광지를 모았어요',
      pred: p => outdoor(p) && /^HS|^EX0[1-6]/.test(lc(p)) && !/워터|아쿠아|러브랜드/.test(p.name),
      split: [['유적지·역사 여행', p => /^HS/.test(lc(p))], ['체험관광지', p => /^EX/.test(lc(p))]] },
    { slug: 'stay', name: '숙박시설', icon: '🏨', kw: '국내 숙소 추천 - 호텔·펜션·캠핑장', h1: '국내 숙소 추천, 호텔·펜션·리조트·캠핑장 한눈에', subs: ['국내 숙소 추천', '펜션 추천', '캠핑장 추천', '호텔 추천'], desc: '호텔, 리조트·콘도, 펜션·한옥, 캠핑·글램핑장을 지역별로 모았어요',
      pred: p => p.type === 'stay' || /^AC05/.test(lc(p)),
      split: [['호텔', p => /^AC01/.test(lc(p))], ['리조트·콘도', p => /^AC02|^VE0502/.test(lc(p))], ['펜션·한옥스테이', p => /^AC03/.test(lc(p))], ['캠핑·글램핑·카라반', p => /^AC05/.test(lc(p))], ['모텔·게스트하우스', p => /^AC0[46]/.test(lc(p))]] },
  ];
  for (const t of CT) t.places = ALL.filter(t.pred).sort((a, b) => score(b) - score(a));
  const allRegs = [...active.map(r => ({ r, geo: false })), ...GEO_REGIONS.filter(g => !active.some(a => a.slug === g.slug)).map(r => ({ r, geo: true }))].sort((a, b) => popRank0(a.r.slug) - popRank0(b.r.slug));
  const AREAS = [
    { slug: 'seoul', name: '서울여행', provs: ['서울'], href: '/seoul' },
    { slug: 'gyeonggi-incheon', name: '인천·경기도 여행', provs: ['인천', '경기'], kw: '경기도 여행지 추천·인천 가볼만한곳', h1: '경기도 여행지 추천, 인천까지 당일치기로 갈 만한 곳' },
    { slug: 'gangwon', name: '강원도 여행', provs: ['강원'], kw: '강원도 여행지 추천', h1: '강원도 여행지 추천, 바다·산·스키까지 어디로 갈까?' },
    { slug: 'chungcheong', name: '대전·충청권 여행', provs: ['대전', '세종', '충남', '충북'], kw: '충청도 여행지 추천', h1: '충청도 여행지 추천, 대전·충남·충북 가볼만한곳' },
    { slug: 'jeolla', name: '광주·전라권 여행', provs: ['광주', '전남', '전북'], kw: '전라도 여행지 추천', h1: '전라도 여행지 추천, 광주·전남·전북 가볼만한곳' },
    { slug: 'gyeongsang', name: '부산·경상권 여행', provs: ['부산', '대구', '울산', '경북', '경남'], kw: '경상도 여행지 추천', h1: '경상도 여행지 추천, 부산·대구·경북·경남 가볼만한곳' },
    { slug: 'jeju', name: '제주도여행', provs: ['제주'], href: '/jeju' },
  ];
  for (const a of AREAS) { a.regs = allRegs.filter(x => a.provs.includes(x.r.province)); a.url = a.href || `/area/${a.slug}`; }
  const ovCountries = overseasCountries();
  const EU = new Set(GEO_EUROPE.map(c => c.country).concat(['터키']));
  const WORLD = [
    { slug: 'asia', name: '아시아', icon: '🌏', kw: '동남아·아시아 여행지 추천', h1: '동남아·아시아 여행지 추천, 일본·베트남·태국부터 대만·홍콩까지', countries: ovCountries.filter(c => !EU.has(c.country) && c.country !== '미국령'), japan: true },
    { slug: 'europe', name: '유럽', icon: '🏰', kw: '유럽여행 도시 추천', h1: '유럽여행 도시 추천, 파리·로마·런던부터 북유럽까지', countries: ovCountries.filter(c => EU.has(c.country)) },
    { slug: 'america', name: '아메리카(괌)', icon: '🌴', href: '/overseas/guam', countries: ovCountries.filter(c => c.country === '미국령') },
  ];
  for (const w of WORLD) { w.url = w.href || `/world/${w.slug}`; w.cities = w.countries.reduce((n, c) => n + c.cities.length, 0) + (w.japan ? 1 : 0); }
  const PREP = [['/guide/parata-air-promo-code', '✈️ 항공권·항공사 할인'], ['/coupon-guide', '🏨 숙소 할인·쿠폰'], ['/blog/travel-insurance-guide', '🛡️ 여행자보험'], ['/blog/europe-travel-prep', '🧳 해외여행 준비물'], ['https://japan.noluga.com/', '🗾 일본 여행']];

  const li = (href, label, n) => `<li><a href="${href}">${label}${n != null ? ` <em>${n}</em>` : ''}</a></li>`;
  CATNAV_HTML = `<section class="sec catnav" id="category">${secHd('카테고리로 찾기', '/travel', '전체 카테고리')}<div class="catnav-grid">
<div class="catnav-box"><h3>🏞️ 국내여행</h3><p class="catnav-label">테마별</p><ul class="catnav-list">${CT.map(t => li(`/travel/${t.slug}`, `${t.icon} ${t.name}`, t.places.length)).join('')}</ul>
<p class="catnav-label">권역별</p><ul class="catnav-list">${AREAS.map(a => li(a.url, a.name, a.href ? null : `${a.regs.length}곳`)).join('')}</ul></div>
<div class="catnav-box"><h3>✈️ 해외여행</h3><p class="catnav-label">대륙별</p><ul class="catnav-list">${WORLD.map(w => li(w.url, `${w.icon} ${w.name}`, `${w.cities}도시`)).join('')}</ul>
<p class="catnav-label">항공·숙박·준비</p><ul class="catnav-list">${PREP.map(([h, n]) => li(h, n)).join('')}</ul></div>
</div></section>`;

  const placeLd = (name, url, list) => ({ '@context': 'https://schema.org', '@type': 'ItemList', name, url: SITE + url, numberOfItems: list.length, itemListElement: list.slice(0, 10).map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name, url: SITE + placeUrl(p) })) });
  const themeChips = (cur) => `<div class="catnav-chips">${CT.filter(t => t.slug !== cur).map(t => `<a class="chip" href="/travel/${t.slug}">${t.icon} ${esc(t.name)} <em>${t.places.length}</em></a>`).join('')}</div>`;
  const areaChips = (cur) => `<div class="catnav-chips">${AREAS.filter(a => a.slug !== cur).map(a => `<a class="chip" href="${a.url}">${esc(a.name)}</a>`).join('')}</div>`;
  const regCard = ({ r, geo }) => geo
    ? `<a class="region-card" href="/${r.slug}">${regionImg(r.slug) ? `<img src="${esc(regionImg(r.slug))}" alt="${esc(r.name)} 여행" width="72" height="72" loading="lazy" decoding="async">` : ''}<div><strong>${esc(r.name)}</strong><span>${esc(r.province)} · 명소 ${(r.sights || []).length}곳 · 맛집 ${(r.foods || []).length}곳</span><em>가볼만한곳·숙소 보기 ›</em></div></a>`
    : `<a class="region-card" href="/${r.slug}">${pic(regionThumb(r), { alt: `${r.name} 여행`, w: 72, h: 72, want: 320, sizes: '72px' })}<div><strong>${esc(r.name)}</strong><span>${esc(r.tagline)}</span><em>${hasPlaces(r.slug) ? `장소 ${(PLACES[r.slug] || []).length}곳 · 가이드 ${pagesOf(r.slug).length}개` : `숙소 ${realStays(r.slug).length}곳`}</em></div></a>`;

  // 테마 페이지
  for (const t of CT) {
    const url = `/travel/${t.slug}`;
    const byRegion = [...active].sort((a, b) => popRank0(a.slug) - popRank0(b.slug)).map(r => [r, t.places.filter(p => p.region_slug === r.slug)]).filter(([, l]) => l.length);
    const splitSec = t.split ? t.split.map(([nm, f]) => [nm, t.places.filter(f)]).filter(([, l]) => l.length) : [];
    const top = t.places.slice(0, 8);
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">${t.icon} 국내여행 · 테마별</p><h1>${esc(t.h1)}</h1><p class="lead">${esc(t.desc)}. 한국관광공사 공식 정보로 확인되는 ${t.places.length}곳을 ${byRegion.length}개 지역별로 정리했어요. 운영시간·주차·휴무는 장소를 누르면 볼 수 있어요.</p><p class="catnav-sub">${t.subs.map(s => `<span>#${esc(s)}</span>`).join('')}</p><div class="drawer-grid">${byRegion.map(([r, l]) => `<a href="#${r.slug}">${esc(r.name)} ${l.length}곳</a>`).join('')}</div></section>
${coupangCta('travel_' + t.slug + '_top')}
<section class="sec">${secHd(`${esc(t.name)} 많이 찾는 곳 TOP ${top.length}`)}<div class="grid4">${top.map(p => pcCard(p)).join('')}</div></section>
${splitSec.map(([nm, l]) => `<section class="sec">${secHd(`${esc(nm)} ${l.length}곳`)}<div class="grid4">${l.slice(0, 8).map(p => pcCard(p)).join('')}</div></section>`).join('')}
${byRegion.map(([r, l], i) => `<section class="sec" id="${r.slug}">${secHd(`${esc(r.name)} ${esc(t.name)} ${l.length}곳`, `/${r.slug}${pageOf(r.slug, 'stay') && t.slug === 'stay' ? '/stay' : ''}`, `${esc(r.name)} 전체 보기`)}<div class="grid4">${l.slice(0, 8).map(p => pcCard(p)).join('')}</div>${i < 3 ? lodgingRow(r, `travel_${t.slug}`, 4) : ''}</section>`).join('')}
${coupangStrip('travel_' + t.slug + '_prep')}
<section class="sec">${secHd('다른 테마로 찾기', '/travel', '전체 카테고리')}${themeChips(t.slug)}${areaChips('')}</section></div>`;
    write(url, layout({ title: `${t.kw} ${t.places.length}곳 - 지역별 정리 | 놀러가`, desc: cut(`${t.desc}. ${byRegion.slice(0, 5).map(([r]) => r.name).join('·')} 등 ${t.places.length}곳의 운영시간·주차·근처 숙소 할인까지 확인하세요.`, 155), canonical: url, noindex: t.places.length < 5, crumbs: [['홈', '/'], ['여행 카테고리', '/travel'], [t.name, url]], body, jsonld: [placeLd(t.kw, url, t.places)], bodyClass: 'pg-hub' }));
    if (t.places.length >= 5) CAT_URLS.push(url);
  }
  // 권역 페이지
  for (const a of AREAS.filter(x => !x.href)) {
    const url = a.url;
    const act = a.regs.filter(x => !x.geo).map(x => x.r);
    const themeSecs = CT.map(t => [t, t.places.filter(p => act.some(r => r.slug === p.region_slug))]).filter(([, l]) => l.length);
    const names = a.regs.slice(0, 6).map(x => x.r.name).join('·');
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">🏞️ 국내여행 · 권역별</p><h1>${esc(a.h1)}</h1><p class="lead">${esc(a.provs.join('·'))} 지역 ${a.regs.length}곳(${esc(names)} 등)을 많이 찾는 순서로 모았어요. 지역을 누르면 상황별 가볼만한곳과 숙소 할인 가격까지 이어져요.</p></section>
${coupangCta('area_' + a.slug + '_top')}
<section class="sec">${secHd(`${esc(a.name)} 지역 ${a.regs.length}곳`)}<div class="region-grid">${a.regs.map(regCard).join('')}</div></section>
${themeSecs.map(([t, l]) => `<section class="sec">${secHd(`${esc(a.name.replace(/ 여행$/, ''))} ${t.icon} ${esc(t.name)}`, `/travel/${t.slug}`, '전국 보기')}<div class="grid4">${l.slice(0, 4).map(p => pcCard(p)).join('')}</div></section>`).join('')}
${act[0] ? lodgingRow(act[0], 'area_' + a.slug, 4) : ''}
${coupangStrip('area_' + a.slug + '_prep')}
<section class="sec">${secHd('다른 권역·테마로 찾기', '/travel', '전체 카테고리')}${areaChips(a.slug)}${themeChips('')}</section></div>`;
    write(url, layout({ title: `${a.kw} - ${names} 가볼만한곳 | 놀러가`, desc: cut(`${a.provs.join('·')} 여행지 ${a.regs.length}곳(${names} 등)을 인기순으로 정리했어요. 바다·산·유적지 같은 테마별 장소와 숙소 할인 가격까지 한 번에 확인하세요.`, 155), canonical: url, crumbs: [['홈', '/'], ['여행 카테고리', '/travel'], [a.name, url]], body, bodyClass: 'pg-hub' }));
    CAT_URLS.push(url);
  }
  // 대륙 페이지
  const J0 = REL.japan || {};
  const ovCard = c => `<a class="region-card" href="/overseas/${c.slug}">${c.hero?.url && wikiOk0(c.hero, 500) ? `<img src="${esc(isRawWiki(c.hero.url) ? wikiImg0(c.hero.url, 500) : c.hero.url)}" alt="${esc(c.name)} 여행" width="72" height="72" loading="lazy" decoding="async">` : ''}<div><strong>${esc(c.name)}</strong><span>${esc(c.tagline || '')}</span><em>명소 ${c.count}곳 · 숙소 할인 ›</em></div></a>`;
  for (const w of WORLD.filter(x => !x.href)) {
    const url = w.url;
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">✈️ 해외여행 · 대륙별</p><h1>${esc(w.h1)}</h1><p class="lead">${w.countries.length + (w.japan ? 1 : 0)}개 나라 ${w.cities}개 도시를 우리나라 사람이 많이 가는 순서로 정리했어요. 도시를 누르면 명소·맛집과 숙소 할인 가격, 입장권까지 이어져요.</p><div class="drawer-grid">${w.japan ? '<a href="#japan">일본</a>' : ''}${w.countries.map(c => `<a href="#${countryAnchor(c.country)}">${esc(c.country)} ${c.cities.length}</a>`).join('')}</div></section>
${coupangCta('world_' + w.slug + '_top')}
${w.japan ? `<section class="sec" id="japan">${secHd('일본', 'https://japan.noluga.com/', '일본 여행 놀러가')}<div class="region-grid">${(J0.cities || []).slice(0, 6).map(c => `<a class="region-card" href="${esc(c.url)}"><div><strong>${esc(c.title.replace(/\s*가볼만한곳.*$/, ''))}</strong><span>일본 도시별 여행 가이드</span><em>일본 여행 놀러가 ›</em></div></a>`).join('') || '<a class="region-card" href="https://japan.noluga.com/"><div><strong>일본</strong><span>도쿄·오사카·후쿠오카 등</span><em>일본 여행 놀러가 ›</em></div></a>'}</div></section>` : ''}
${w.countries.map(c => `<section class="sec" id="${countryAnchor(c.country)}">${secHd(`${esc(c.country)} 여행 ${c.cities.length}개 도시`, `/overseas#${countryAnchor(c.country)}`, '나라 전체')}<div class="region-grid">${c.cities.map(ovCard).join('')}</div></section>`).join('')}
<section class="sec">${secHd('출발 전 준비')}<div class="catnav-chips">${PREP.map(([h, n]) => `<a class="chip" href="${h}">${n}</a>`).join('')}</div></section>
${coupangStrip('world_' + w.slug + '_prep')}
<section class="sec">${secHd('다른 대륙 보기', '/travel', '전체 카테고리')}<div class="catnav-chips">${WORLD.filter(x => x.slug !== w.slug).map(x => `<a class="chip" href="${x.url}">${x.icon} ${esc(x.name)}</a>`).join('')}<a class="chip" href="/overseas">해외 나라 전체</a></div></section></div>`;
    write(url, layout({ title: `${w.kw} - ${w.countries.slice(0, 4).map(c => c.country).join('·')} 도시별 | 놀러가`, desc: cut(`${w.countries.map(c => c.country).join('·')} ${w.cities}개 도시의 명소·맛집·숙소 할인 가격을 많이 가는 순서로 정리했어요.`, 155), canonical: url, crumbs: [['홈', '/'], ['여행 카테고리', '/travel'], [w.name, url]], body, bodyClass: 'pg-hub' }));
    CAT_URLS.push(url);
  }
  // 전체 카테고리 허브
  {
    const body = `<div class="wrap"><section class="sec"><h1>여행 카테고리 한눈에 보기</h1><p class="lead">바다·산 같은 테마, 강원도·경상도 같은 권역, 아시아·유럽 같은 대륙으로 여행지를 찾아보세요. 많이 묻는 여행 질문 분류에 맞춰 정리했어요.</p></section>
${CATNAV_HTML.replace(secHd('카테고리로 찾기', '/travel', '전체 카테고리'), '')}${qnavHtml()}
${coupangCta('travel_hub_top')}
${CT.map(t => `<section class="sec">${secHd(`${t.icon} ${esc(t.name)} ${t.places.length}곳`, `/travel/${t.slug}`, '전체 보기')}<div class="grid4">${t.places.slice(0, 4).map(p => pcCard(p)).join('')}</div></section>`).join('')}
<section class="sec">${secHd('권역별 국내여행')}<div class="region-grid">${AREAS.map(a => `<a class="region-card" href="${a.url}"><div><strong>${esc(a.name)}</strong><span>${a.regs.slice(0, 5).map(x => esc(x.r.name)).join('·')}</span><em>지역 ${a.regs.length}곳 ›</em></div></a>`).join('')}</div></section>
<section class="sec">${secHd('대륙별 해외여행', '/overseas', '해외 나라 전체')}<div class="region-grid">${WORLD.map(w => `<a class="region-card" href="${w.url}"><div><strong>${w.icon} ${esc(w.name)}</strong><span>${(w.japan ? ['일본'] : []).concat(w.countries.map(c => c.country)).slice(0, 6).join('·')}</span><em>${w.cities}개 도시 ›</em></div></a>`).join('')}</div></section></div>`;
    write('/travel', layout({ title: '여행 카테고리 - 바다·산·놀이공원, 권역별·대륙별 여행지 | 놀러가', desc: cut(`바다·해수욕장, 산·계곡, 놀이공원·워터파크, 숙박시설 같은 테마와 강원도·경상도·전라도 권역, 아시아·유럽 대륙별로 여행지를 찾아보세요.`, 155), canonical: '/travel', crumbs: [['홈', '/'], ['여행 카테고리', '/travel']], body, bodyClass: 'pg-hub' }));
    CAT_URLS.push('/travel');
  }
}

// ---------- 홈 ----------
{
  const popular = ['rainy-day', 'kids', 'free-parking', 'pet', 'indoor-date', 'half-day-course', 'easy-parking-cafe', 'breakfast', 'nature-walk', 'night-view', 'free-admission', 'food'].filter(s => PAGES.some(p => p.cat.slug === s)).slice(0, 12);
  const J = REL.japan || {};
  const curation = [['jeju', 'rainy-day'], ['busan', 'kids'], ['seoul', 'indoor-date'], ['gangneung', 'pet'], ['gangneung', 'rainy-day'], ['cheonan', 'kids'], ['sokcho', 'free-parking']].map(([a, b]) => pageOf(a, b)).filter(Boolean).slice(0, 4);
  // 많이 찾는 명소: 지역마다 돌아가며 상위 장소(한 지역이 독차지하지 않게)
  const perR = active.map(r => (PLACES[r.slug] || []).filter(p => ['attraction', 'culture'].includes(p.type)).sort((a, b) => score(b) - score(a)));
  const popularPlaces = []; for (let i = 0; i < 4; i++) for (const l of perR) if (l[i]) popularPlaces.push(l[i]);
  const firstCourses = active.map(r => [r, buildCourses(r.slug)[0]]).filter(([, c]) => c).slice(0, 6);
  const homeStay = active.find(r => r.slug === 'jeju' && LODGING.some(l => l.region === 'jeju' && l.rank)) || active.find(r => r.slug === 'cheonan') || active[0];
  const situImg = s => imgOr(`img/situ/${s}.jpg`, (PAGES.find(p => p.cat.slug === s)?.places[0]?.images[0]) || '');
  const homeHero = imgOr('img/hero/home.jpg', '');
  const byCountry = {}; for (const c of OVERSEAS) (byCountry[c.country] = byCountry[c.country] || []).push(c);
  const cityCard = r => `<div class="city-card" data-region-name="${esc(r.name)}"><a class="city-main" href="/${r.slug}">${pic(regionThumb(r), { alt: `${r.name} 여행`, w: 800, h: 533, want: 800, sizes: '(max-width:767px) 50vw, (max-width:1135px) 33vw, 720px' })}<span class="city-txt"><strong>${esc(r.name)}</strong><small>${esc(r.tagline)}</small><em>${hasPlaces(r.slug) ? `장소 ${(PLACES[r.slug] || []).length}곳 · 가이드 ${pagesOf(r.slug).length}개` : `숙소 ${realStays(r.slug).length}곳 · ${OFFICIAL.regions[r.slug] ? '권역·교통 안내' : '지역 명소 준비 중'}`}</em></span></a><p class="city-links"><a href="/${r.slug}">${hasPlaces(r.slug) ? '가볼만한곳' : '숙소·호텔'}</a>${pageOf(r.slug, 'stay') ? `<a href="/${r.slug}/stay">숙소</a>` : ''}</p></div>`;
  const geoCityCard = r => `<div class="city-card" data-region-name="${esc(r.name)} ${esc(r.province)}"><a class="city-main" href="/${r.slug}">${regionImg(r.slug) ? `<img src="${esc(regionImg(r.slug))}" alt="${esc(r.name)} 여행" width="800" height="533" loading="lazy" decoding="async">` : `<span class="geo-thumb" aria-hidden="true">${esc(r.name.slice(0, 2))}</span>`}<span class="city-txt"><strong>${esc(r.name)}</strong><small>${esc(r.province)}</small><em>명소 ${(r.sights || []).length}곳 · 맛집 ${(r.foods || []).length}곳</em></span></a><p class="city-links"><a href="/${r.slug}">가볼만한곳</a><a href="/${r.slug}#stay">숙소 할인 가격보기</a></p></div>`;
  const countryCard = ({ country, cities }) => { const c0 = cities.find(c => wikiOk0(c.hero, 500)) || cities.find(c => c.hero?.url) || cities[0]; const hu = c0?.hero?.url || ''; const imgTag = hu && wikiOk0(c0.hero, 960) ? (isRawWiki(hu) ? `<img src="${esc(wikiImg0(hu, 960))}" srcset="${esc(wikiImg0(hu, 500))} 500w, ${esc(wikiImg0(hu, 960))} 960w, ${esc(wikiImg0(hu, 1280))} 1280w" sizes="(max-width:767px) 50vw, (max-width:1135px) 33vw, 720px" alt="${esc(country)} 여행" width="800" height="533" loading="lazy" decoding="async">` : `<img src="${esc(hu)}" alt="${esc(country)} 여행" width="800" height="533" loading="lazy" decoding="async">`) : `<span class="geo-thumb" aria-hidden="true">${esc(country.slice(0, 2))}</span>`; return `<div class="city-card"><a class="city-main" href="/overseas#${countryAnchor(country)}">${imgTag}<span class="city-txt"><strong>${esc(country)}</strong><small>${cities.map(c => esc(c.name)).join(' · ')}</small><em>도시 ${cities.length}곳 · 눌러서 도시별 보기</em></span></a><p class="city-links">${cities.slice(0, 4).map(c => `<a href="/overseas/${c.slug}">${esc(c.name)}</a>`).join('')}<a href="/overseas#${countryAnchor(country)}">도시 전체</a></p></div>`; };
  const japanCard = `<div class="city-card"><a class="city-main" href="https://japan.noluga.com/"><img src="${esc(J.cities?.[0]?.img ? httpsU(J.cities[0].img) : regionImg('japan'))}" alt="일본 여행" width="800" height="533" loading="lazy" decoding="async"><span class="city-txt"><strong>일본</strong><small>도쿄 · 오사카 · 교토 · 후쿠오카 · 삿포로 · 오키나와</small><em>일본 여행 놀러가 · 도시별 가이드</em></span></a><p class="city-links">${(J.cities || []).slice(0, 4).map(c => `<a href="${esc(c.url)}">${esc(c.title.replace(/\s*가볼만한곳.*$/, ''))}</a>`).join('')}<a href="https://japan.noluga.com/">도시 전체</a></p></div>`;
  const ovCountryCards = [japanCard, ...overseasCountries().map(countryCard)];
  // 국내 도시 인기순(방문 수요 기준): 상단 왼쪽부터 인기 도시 순으로 나열, 더보기 펼침도 같은 순서 유지
  const popRank = popRank0;
  const homeDomestic = [...active.map(r => ({ r, geo: false })), ...GEO_REGIONS.filter(g => !active.some(a => a.slug === g.slug)).map(r => ({ r, geo: true }))].sort((a, b) => popRank(a.r.slug) - popRank(b.r.slug));
  const domesticCard = ({ r, geo }) => geo ? geoCityCard(r) : cityCard(r);
  // 처음 12개(데스크톱 3열x4줄, 모바일 2열x6줄)로 빈칸 없이 꽉 채우고, 나머지는 더보기에서 같은 인기순으로 이어짐
  const homeTop = homeDomestic.slice(0, 12), homeRest = homeDomestic.slice(12);
  // 계절/월별 추천: 선택 UI(기본값 겨울), 지역 이미지카드 6개씩 빈칸 없이
  const SEASONS = [
    ['spring', '🌸 봄', '벚꽃·봄꽃 명소', [['gyeongju','벚꽃 명소'],['jeonju','봄꽃·한옥'],['yeosu','봄 바다'],['suncheon','봄 정원'],['jeju','유채꽃'],['busan','벚꽃·바다']]],
    ['summer', '🏖️ 여름', '해변·계곡·물놀이', [['gangneung','해변'],['sokcho','해변·계곡'],['jeju','해변'],['busan','해수욕장'],['yangyang','서핑·해변'],['geoje','섬·해변']]],
    ['autumn', '🍁 가을', '단풍 명소', [['sokcho','설악 단풍'],['gyeongju','단풍·유적'],['jeonju','단풍·한옥'],['danyang','단풍·강변'],['andong','단풍·고택'],['jeongseon','단풍·산']]],
    ['winter', '❄️ 겨울', '스키·온천·눈꽃·해돋이', [['jeju','동백·겨울 바다'],['gangneung','해돋이·바다'],['sokcho','눈꽃·설악'],['pyeongchang','스키'],['jeongseon','눈꽃·스키'],['muju','스키']]],
  ];
  const seasonCard = ([slug, label]) => { const x = homeDomestic.find(d => d.r.slug === slug); return x ? domesticCard(x).replace('<em>', `<em>${esc(label)} · `) : ''; };
  const seasonSection = `<section class="sec" id="season">${secHd('계절·월별로 골라 가기')}<div class="season-ui" role="tablist" aria-label="계절 선택">${SEASONS.map(([k, name]) => `<button type="button" class="season-btn${k === 'winter' ? ' on' : ''}" data-season-btn="${k}" aria-selected="${k === 'winter'}">${name}</button>`).join('')}</div><div class="month-ui" aria-label="월 선택">${Array.from({ length: 12 }, (_, i) => `<button type="button" class="month-btn${i === 11 ? ' on' : ''}" data-month-btn="${i + 1}">${i + 1}월</button>`).join('')}</div>${SEASONS.map(([k, name, desc, picks]) => `<div class="season-panel" data-season-panel="${k}"${k === 'winter' ? '' : ' hidden'}><h3 class="sub-h">${name} 추천 — ${desc}</h3><div class="city-grid">${picks.map(seasonCard).join('')}</div></div>`).join('')}<p class="note">계절이나 월을 누르면 그 시기에 많이 찾는 지역이 나와요. 지금은 겨울(12월)이 기본값이에요.</p></section>`;

  const body = `<section class="home-hero">${heroPic(homeHero)}${homeHero ? AI_BADGE : ''}<div class="wrap"><h1>국내·해외 여행지, 상황별로 골라 가기<br><span>비 올 때·아이와·무료주차처럼 조건으로 찾고, 숙소·맛집·실시간 CCTV까지 확인하세요</span></h1>
<p class="hero-cta"><a class="hero-coupon" href="${COUPON_URL}">🎟 할인쿠폰 바로가기</a><a class="hero-ov" href="/overseas">✈️ 해외여행 보기</a><button class="hero-near" id="nearBtn" type="button">📍 내 근처 숙소 찾기</button><a class="hero-near hero-food" href="/near-food">🍽 근처 맛집 찾기</a></p>
<form class="hero-search" onsubmit="return false"><label class="sr" for="hsRegion">지역</label><select id="hsRegion">${active.map(r => `<option value="${r.slug}" data-cats="${pagesOf(r.slug).map(pg => pg.cat.slug).filter(s => popular.includes(s)).join(' ')}">${r.name}</option>`).join('')}</select><label class="sr" for="hsCat">상황</label><select id="hsCat">${popular.map(s => `<option value="${s}">${(catBy[s] || HALF).name}</option>`).join('')}</select><button type="button" class="btn btn-aff" id="hsGo">찾기</button></form></div></section>
<div class="wrap"><section class="sec near-sec" id="nearSec" hidden><div class="sec-hd"><h2>내 근처 숙소</h2></div><p class="near-msg" id="nearMsg"></p><div class="near-grid" id="nearGrid"></div><div class="near-fallback" id="nearFallback" hidden><p>위치를 확인할 수 없어요. 도시를 골라 숙소를 보세요.</p><div class="drawer-grid">${active.map(r => `<a href="/${r.slug}#stay">${esc(r.name)} 숙소</a>`).join('')}</div></div><p class="disc">위치 정보는 이 기기에서만 사용해요. ${DISCLOSURE}</p></section>
${coupangCta('home_top')}
<section class="sec">${secHd('국내 여행지', '/regions', `전체 ${homeDomestic.length}개 지역`)}<div class="food-search"><label class="sr" for="homeRegionInput">지역 이름 검색</label><input id="homeRegionInput" type="search" placeholder="지역 이름을 입력하세요 (예: 단양, 통영, 순천)" autocomplete="off" data-region-filter></div><div class="city-grid">${homeTop.map(domesticCard).join('')}</div>
<details class="region-more"><summary>+ 더보기 — 전국 ${homeDomestic.length}개 지역 인기순으로 보기</summary>
<div class="city-grid">${homeRest.map(domesticCard).join('')}</div>
</details></section>
<section class="sec">${secHd('해외 나라별 여행', '/overseas', `전체 ${OVERSEAS.length + GEO_EUROPE.length}개 도시`)}<div class="city-grid">${ovCountryCards.slice(0, 12).join('')}</div>
${ovCountryCards.length > 12 ? `<details class="region-more"><summary>+ 더보기 — 나라 ${ovCountryCards.length}곳 인기순으로 보기</summary><div class="city-grid">${ovCountryCards.slice(12).join('')}</div></details>` : ''}</section>
<section class="sec">${secHd('어떤 여행을 찾으세요?', '/themes', '상황별 여행 전체 보기')}<div class="city-grid">${[['/theme/family','👨‍👩‍👧 가족여행','아이와 가기 좋은 곳','img/hero/jeju.jpg'],['/theme/couple','💑 연인 데이트','야경·실내 데이트','img/hero/busan.jpg'],['/theme/parents','🌿 부모님 효도여행','편한 산책·온천','img/hero/gyeongju.jpg'],['/theme/pet','🐶 애견동반','반려견과 함께','img/hero/gangneung.jpg'],['/theme/solo','🎒 혼자 여행','가볍게 떠나는 코스','img/hero/seoul.jpg'],['/theme/friends','👯 친구끼리','맛집·놀거리 코스','img/hero/jeonju.jpg'],['/niche','🅿️ 무료주차','주차 걱정 없는 곳','img/situ/free-parking.jpg'],['/niche','☔ 비 올 때 실내','비 와도 갈 수 있는 곳','img/situ/rainy-day.jpg'],['/cctv','📹 실시간 CCTV','바다·날씨 지금 확인','img/hero/gangneung.jpg'],['/near-food','🍽️ 근처 맛집','현재 위치 맛집 지도','img/situ/food.jpg'],['/coupon-guide','🎟️ 쿠폰·혜택','숙소 할인 받는 법','img/hero/yeosu.jpg'],['/#season','❄️ 계절·월별 추천','지금 가기 좋은 지역','img/hero/sokcho.jpg']].map(([href, title, desc, img]) => `<div class="city-card"><a class="city-main" href="${href}">${pic(imgOr(img, '/img/hero/home.jpg'), { alt: title, w: 800, h: 533, want: 800, sizes: '(max-width:767px) 50vw, (max-width:1135px) 33vw, 720px' })}<span class="city-txt"><strong>${title}</strong><small>${desc}</small><em>바로 보기</em></span></a><p class="city-links"><a href="${href}">바로 보기</a></p></div>`).join('')}</div></section>
<section class="sec">${secHd('여행 블로그 대표 글', '/blog', '블로그 전체 보기')}<div class="city-grid">${[['japan-travel-prep','일본 여행 준비물 체크리스트','전압·교통카드·현금까지'],['travel-insurance-guide','여행보험 가입 전 꼭 확인할 것','보장 비교 포인트 정리'],['winter-travel-prep','겨울 여행 준비물','스키·온천·해돋이 여행'],['gangneung-hotel-guide','강릉 가성비 호텔 추천','숙소 비교·할인 가격보기'],['jeju-kids-guide','제주 아이와 가볼만한곳','가족여행 코스'],['europe-travel-prep','유럽 여행 준비물','소매치기·전압·유심까지']].map(([slug, title, desc]) => `<div class="city-card"><a class="city-main" href="/blog/${slug}">${pic(imgOr('img/hero/home.jpg', '/img/hero/home.jpg'), { alt: title, w: 800, h: 533, want: 800, sizes: '(max-width:767px) 50vw, (max-width:1135px) 33vw, 720px' })}<span class="city-txt"><strong>${title}</strong><small>${desc}</small><em>글 읽기</em></span></a><p class="city-links"><a href="/blog/${slug}">자세히 보기</a><a href="/blog">블로그 전체</a></p></div>`).join('')}</div></section>
${seasonSection}
${prepSection()}
${cctvSection()}
${transportSection()}
<section class="sec"><div class="situ-chips">${popular.map(s => { const c = catBy[s] || HALF; return `<a class="chip" href="/${active[0].slug}/${s}" data-situ="${s}">${c.icon} ${esc(c.name)}</a>`; }).join('')}</div></section>
<section class="sec">${secHd('상황으로 찾기')}<div class="situ-grid">${popular.map(s => { const c = catBy[s] || HALF; const n = PAGES.filter(p => p.cat.slug === s).reduce((a, p) => a + p.places.length, 0); return `<div class="situ-tile">${pic(situImg(s), { alt: '', w: 320, h: 320, want: 320, sizes: '(max-width:767px) 31vw, (max-width:1135px) 25vw, 180px' })}<div class="st-txt"><strong>${c.icon} ${esc(c.name)}</strong><small>${n}곳</small><p>${active.filter(r => pageOf(r.slug, s)).slice(0, 6).map(r => `<a href="/${r.slug}/${s}">${r.name}</a>`).join('')}</p></div></div>`; }).join('')}</div></section>
${curation.map((pg, k) => `<section class="sec cur"><a class="cur-hd" href="/${pg.region.slug}/${pg.cat.slug}"><b>${k + 1}.</b> ${esc(fill(pg.cat.kw, pg.region))} <span>›</span></a><div class="hscroll">${pg.places.slice(0, 8).map((p, j) => pcCard(p, { square: true, sizes: '(max-width:767px) 44vw, 188px', defer: j >= 3 })).join('')}</div></section>`).join('')}
${firstCourses.length ? `<section class="sec">${secHd('반나절이면 충분한 코스')}<div class="bundles">${firstCourses.map(([r, co]) => bundleCard(r, co, 0)).join('')}</div></section>` : ''}
<section class="sec">${secHd('많이 찾는 명소')}<div class="grid4">${popularPlaces.slice(0, 12).map(p => pcCard(p)).join('')}</div></section>
${lodgingRow(homeStay, 'home_lodging', 8)}
${J.cities?.length ? `<section class="sec">${secHd('해외는 일본부터: 일본 여행 놀러가', 'https://japan.noluga.com/', '전체 보기')}<div class="hscroll">${J.cities.map(c => `<a class="jp-card" href="${esc(c.url)}">${c.img ? `<img src="${esc(httpsU(c.img))}" alt="" loading="lazy" decoding="async" width="400" height="300">` : ''}<strong>${esc(c.title)}</strong></a>`).join('')}</div><ul class="rel-list">${(J.guides || []).slice(0, 6).map(g => `<li><a href="${esc(g.url)}">${esc(g.title)}</a></li>`).join('')}</ul></section>` : ''}
${CATNAV_HTML}
${qnavHtml()}
<section class="sec cluster"><h2>지역별 가볼만한곳</h2><ol>${PAGES.filter(p => p.indexable).sort((a, b) => b.places.length - a.places.length).slice(0, 12).map(p => `<li><a href="/${p.region.slug}/${p.cat.slug}">${esc(fill(p.cat.kw, p.region))}</a></li>`).join('')}</ol></section>
<section class="sec"><div class="net"><a href="https://cheonan.noluga.com/"><strong>천안 놀러가</strong><span>천안 동네별 맛집·숙소·가볼만한곳</span></a><a href="https://japan.noluga.com/"><strong>일본 여행 놀러가</strong><span>일본 도시별 여행 준비 가이드</span></a></div></section></div>`;
  write('/', layout({ title: '놀러가 - 국내·해외 여행지, 숙소 할인·맛집·CCTV 가이드', desc: cut(`${homeTop.slice(0, 6).map(x => x.r.name).join('·')} 등 ${homeDomestic.length}개 지역 여행지를 비 올 때, 아이와, 무료주차, 애견동반 같은 상황별로 골라 드려요. 지역별 인기 숙소와 주차 팁까지 한 번에.`, 155), canonical: '/', body, jsonld: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: '놀러가', url: SITE + '/', publisher: { '@type': 'Organization', name: '놀러가', url: SITE } }], bodyClass: 'pg-home' }));
}

// ---------- 해외 도시 ----------
// 데이터: data/overseas/{slug}.json (공식 관광청·시설·외교부 출처 확인, 사진은 위키미디어 공용 CC 라이선스)
const OV_TAG = { 'rainy-day': ['☔', '비 올 때'], kids: ['👶', '아이와'], 'night-view': ['🌃', '야경·밤'], 'free-admission': ['🎟️', '무료 입장'], 'nature-walk': ['🌿', '자연·산책'], activity: ['🎢', '체험·액티비티'], food: ['🍜', '맛집'], shopping: ['🛍️', '시장·쇼핑'], 'indoor-date': ['💑', '실내 데이트'] };
const OV_TYPE = { attraction: '명소', culture: '문화', leisure: '레저', shopping: '쇼핑', restaurant: '음식점', nature: '자연' };
const OV_IMG = exists('data/overseas/_img-check.json') ? read('data/overseas/_img-check.json') : {};
const wikiOk = (im, w) => !!im && /^https:\/\/upload\.wikimedia\.org\//.test(im.url) && OV_IMG[im.url]?.[w] !== false;
const wikiImg = (u, w = 960) => { const m = String(u || '').match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/); return m ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${m[3]}/${w}px-${m[3]}${/\.(tiff?|svg)$/i.test(m[3]) ? '.jpg' : ''}` : String(u || ''); };
const credit = im => im ? `<small class="ov-credit">사진: <a href="${esc(im.file_page)}" rel="nofollow noopener" target="_blank">${esc(cut(im.author, 40))}</a> · ${esc(im.license)} · 위키미디어 공용</small>` : '';
const ovUrl = c => `/overseas/${c.slug}`;
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const ovPlaceUrl = (c, k) => `/overseas/${c.slug}/place-${k + 1}`;
function ovCard(p, k, c) {
  const im = wikiOk(p.image, 500) ? p.image : null;
  const tags = (p.tags || []).filter(t => OV_TAG[t]).slice(0, 3);
  const rows = [['운영', p.hours], ['요금', p.fee]].filter(([, v]) => v);
  const durl = c ? ovPlaceUrl(c, k) : `#p-${k + 1}`;
  return `<article class="ov-card" id="p-${k + 1}">${im ? `<div class="ov-img"><a href="${durl}"><img src="${esc(wikiImg(im.url, 500))}" alt="${esc(p.name)}" width="500" height="330" loading="lazy" decoding="async"><span class="b-type">${esc(OV_TYPE[p.type] || '장소')}</span></a></div>` : ''}
<div class="ov-body"><p class="meta">${esc(OV_TYPE[p.type] || '장소')} · ${esc(cut(p.area, 30))}</p><h3><a href="${durl}">${esc(p.name)}</a>${p.name_local ? ` <small lang="und">${esc(p.name_local)}</small>` : ''}</h3>${p.one_liner ? `<p class="pc-one">${esc(p.one_liner)}</p>` : ''}
${tags.length ? `<p class="chips-s">${tags.map(t => `<span>${OV_TAG[t][0]} ${OV_TAG[t][1]}</span>`).join('')}</p>` : ''}
${(p.pros || []).length ? `<ul class="ov-pros">${p.pros.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${p.con ? `<p class="ov-con"><b>주의</b> ${esc(p.con)}</p>` : ''}${p.tip ? `<p class="ov-tip"><b>팁</b> ${esc(p.tip)}</p>` : ''}
${rows.length ? `<dl class="ov-dl">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : ''}
<p class="ov-links"><a href="${durl}">소개·근처 숙소 보기 ›</a>${p.official_url ? `<a href="${esc(p.official_url)}" rel="nofollow noopener" target="_blank">공식 안내(${esc(hostOf(p.official_url))}) ›</a>` : ''}</p>${credit(im)}</div></article>`;
}
for (const c of OVERSEAS) {
  const url = ovUrl(c); const places = c.places || [];
  const f = c.facts || {};
  const factRows = [['항공', f.flight], ['시차', f.time_diff], ['통화', f.currency], ['입국', f.visa], ['여행 시기', f.best_season], ['전압', f.power], ['공항에서 시내', f.airport_to_center]].filter(([, v]) => v);
  const tagSecs = Object.keys(OV_TAG).map(t => [t, places.filter(p => (p.tags || []).includes(t))]).filter(([, l]) => l.length >= 3);
  const idx = new Map(places.map((p, i) => [p.name, i]));
  const heroW = wikiOk(c.hero, 1280) ? 1280 : 960; const hero = wikiOk(c.hero, 330) ? c.hero : null;
  const others = OVERSEAS.filter(x => x !== c);
  const faqs = (c.faq || []).filter(q => Array.isArray(q) && q.length === 2);
  const srcs = [...new Set([...(c.sources || []), ...(f.sources || [])])].filter(u => /^https?:\/\//.test(u));
  const body = `<section class="hub-hero ov-hero">${hero ? `<img class="hero-img" src="${esc(wikiImg(hero.url, heroW))}" alt="${esc(c.name)} 풍경" width="1600" height="900" fetchpriority="high" decoding="async">` : ''}<div class="wrap"><p class="eyebrow">${esc(c.country)}</p><h1>${esc(c.name)} 가볼만한곳</h1><p>${esc(c.tagline)}</p></div></section>
<nav class="htabs"><div class="wrap"><a href="#facts">기본 정보</a>${(c.blocks || []).length ? '<a href="#entry">입국 신고·수하물</a>' : ''}<a href="#situ">상황별</a><a href="#places">명소</a>${(c.areas || []).length ? '<a href="#areas">숙소 지역</a>' : ''}${(c.courses || []).length ? '<a href="#courses">코스</a>' : ''}<a href="#faq">질문</a></div></nav>
<div class="wrap">
<p class="stat">명소 ${places.length}곳 · 정보 확인 ${esc(c.checked)} · 요금·운영시간·입국 조건은 바뀔 수 있어 출발 전 다시 확인하세요</p>
<p class="hub-intro">${esc(c.intro)}</p>${hero ? credit(hero) : ''}
${coupangCta('ov_top')}
<section class="sec" id="top">${secHd(`${esc(c.name)} 대표 명소, 사진으로 먼저 보기`, '#places', '명소 전체 보기')}<div class="city-grid">${places.filter(pl => wikiOk(pl.image, 500)).slice(0, 6).map(pl => `<div class="city-card"><a class="city-main" href="${ovPlaceUrl(c, idx.get(pl.name))}"><img src="${esc(wikiImg(pl.image.url, 500))}" alt="${esc(pl.name)}" width="800" height="533" loading="lazy" decoding="async"><span class="city-txt"><strong>${esc(pl.name)}</strong><small>${esc(cut(pl.one_liner || pl.area || '', 42))}</small><em>입장권·운영 정보 보기</em></span></a><p class="city-links"><a href="${ovPlaceUrl(c, idx.get(pl.name))}">명소 소개</a><a href="#stay">숙소 할인·리뷰</a></p></div>`).join('')}</div><p class="note">사진을 누르면 명소 소개와 근처 숙소로 이동해요. 숙소는 할인 가격과 생생리뷰를 플랫폼에서 비교해 보세요.</p></section>
${factRows.length ? `<section class="sec" id="facts">${secHd(`${esc(c.name)} 여행 기본 정보`)}<dl class="ov-facts">${factRows.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></section>` : ''}
${(c.blocks || []).length ? `<section class="sec ov-blocks" id="entry">${c.blocks.map(b => `${b.h2 ? `<h2>${esc(b.h2)}</h2>` : ''}${(b.p || []).map(t => `<p>${esc(t)}</p>`).join('')}${b.ul ? `<ul>${b.ul.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}`).join('')}</section>` : ''}
${tagSecs.length ? `<section class="sec" id="situ">${secHd(`${esc(c.name)} 상황별로 고르기`)}<div class="ov-situ">${tagSecs.map(([t, l]) => `<div class="ov-situ-row"><strong>${OV_TAG[t][0]} ${OV_TAG[t][1]} <small>${l.length}곳</small></strong><p>${l.map(p => `<a href="${ovPlaceUrl(c, idx.get(p.name))}">${esc(p.name)}</a>`).join('')}</p></div>`).join('')}</div></section>` : ''}
<section class="sec" id="places">${secHd(`${esc(c.name)} 명소 ${places.length}곳`)}<div class="ov-grid">${places.map((p, k) => ovCard(p, k, c)).join('')}</div></section>
${(c.areas || []).length ? `<section class="sec" id="areas">${secHd(`${esc(c.name)} 숙소는 어느 동네가 좋을까`)}<div class="city-grid">${c.areas.map((a, ai) => { const imgs = places.filter(pl => wikiOk(pl.image, 500)); const im = imgs.length ? imgs[ai % imgs.length] : null; return `<div class="city-card"><a class="city-main" ${a.stay_url ? affLink(a.stay_url, 'ov_area', { region: c.slug }) : `href="#stay"`}>${im ? `<img src="${esc(wikiImg(im.image.url, 500))}" alt="${esc(c.name)} ${esc(a.name)} 숙소 동네" width="800" height="533" loading="lazy" decoding="async">` : `<span class="geo-thumb" aria-hidden="true">${esc(a.name.slice(0, 2))}</span>`}<span class="city-txt"><strong>${esc(a.name)}</strong><small>${esc(a.good_for || '')}</small><em>할인 가격·생생리뷰 보기</em></span></a><div class="ov-area-txt"><p><b>장점</b> ${esc(a.pros)}</p><p><b>아쉬운 점</b> ${esc(a.cons)}</p></div><p class="city-links">${a.stay_url ? `<a ${affLink(a.stay_url, 'ov_area', { region: c.slug })}>할인 가격보기</a><a ${affLink(a.stay_url, 'ov_area', { region: c.slug })}>생생리뷰 보기</a>` : `<a href="#stay">숙소 할인·리뷰</a>`}</p></div>`; }).join('')}</div>${c.areas.some(a => a.stay_url) ? `<p class="disc">${DISCLOSURE}</p>` : ''}</section>` : ''}
${(c.courses || []).length ? `<section class="sec" id="courses">${secHd(`${esc(c.name)} 추천 동선`)}<div class="ov-courses">${c.courses.map(co => `<div class="ov-course"><strong>${esc(co.title)}</strong><ol>${(co.stops || []).map(n => `<li>${idx.has(n) ? `<a href="${ovPlaceUrl(c, idx.get(n))}">${esc(n)}</a>` : esc(n)}</li>`).join('')}</ol>${co.note ? `<p>${esc(co.note)}</p>` : ''}</div>`).join('')}</div></section>` : ''}
${faqs.length ? `<section class="sec faq" id="faq"><h2>자주 묻는 질문</h2>${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>` : ''}
${srcs.length ? `<section class="sec ov-src"><h2>정보 출처</h2><ul>${srcs.slice(0, 20).map(u => `<li><a href="${esc(u)}" rel="nofollow noopener" target="_blank">${esc(hostOf(u))}</a></li>`).join('')}</ul><p class="note">공식 관광청·시설·외교부 안내를 ${esc(c.checked)}에 확인해 정리했어요. 현지 사정으로 바뀔 수 있어요.</p></section>` : ''}
${coupangStrip('ov_prep')}
<section class="sec" id="stay">${secHd(`${esc(c.name)} 숙소·입장권, 어디서 예약할까?`)}${platformBar(c, null, 'ov_stay')}<div class="plat-bar"><strong>🎟 ${esc(c.name)} 입장권·투어</strong><div class="plat-links"><a class="plat" href="https://www.klook.com/ko/search/?query=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">클룩에서 입장권 찾기 ›</a><a class="plat" href="https://www.myrealtrip.com/search?q=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">마이리얼트립 투어 찾기 ›</a></div><small>일반 링크예요. 가격·취소 조건은 각 플랫폼에서 확인하세요.</small></div>${benefitBar(c)}<p class="disc">${DISCLOSURE}</p></section>
<section class="sec cluster"><h2>다른 해외 도시</h2><ol>${others.map(x => `<li><a href="${ovUrl(x)}">${esc(x.name)} 가볼만한곳</a> <small>${esc(x.country)}</small></li>`).join('')}<li><a href="https://japan.noluga.com/">일본 도시별 여행 가이드</a></li></ol>
<h3 class="sub-h">국내 여행</h3><ol>${NAV_TOP.map(r => `<li><a href="/${r.slug}">${esc(r.name)} 가볼만한곳</a></li>`).join('')}<li><a href="/regions">전체 지역</a></li></ol></section>
</div>`;
  const jl = [crumbLd([['홈', '/'], ['해외', '/overseas'], [c.name, url]]), { '@context': 'https://schema.org', '@type': 'ItemList', name: `${c.name} 가볼만한곳`, itemListElement: places.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name })) }];
  if (faqs.length) jl.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  write(url, layout({ title: `${c.name} 가볼만한곳 ${places.length}곳 - 비올때·아이와·야경, 숙소 동네까지 | 놀러가`, desc: cut(`${c.country} ${c.name} 명소 ${places.length}곳을 비 올 때, 아이와, 야경 같은 상황별로 정리했어요. 비행시간·시차${(c.blocks || []).length ? '와 입국 전 신고(QR)·항공사별 수하물 기준, 숙소 동네까지 ' : '·입국 정보와 숙소 잡기 좋은 동네까지 '}${c.checked} 기준으로 확인하세요.`, 155), canonical: url, body, jsonld: jl, crumbs: [['홈', '/'], ['해외', '/overseas'], [c.name, url]], og: hero ? wikiImg(hero.url, heroW) : '/img/og/default.jpg', bodyClass: 'pg-hub pg-ov' }));
  // 명소 소개 페이지: 카드 클릭 시 소개 + 근처 숙소(숙소 동네·예약 플랫폼·혜택)
  places.forEach((p, k) => {
    const durl = ovPlaceUrl(c, k);
    const im = wikiOk(p.image, 960) ? p.image : (wikiOk(p.image, 500) ? p.image : null);
    const tags = (p.tags || []).filter(t => OV_TAG[t]).slice(0, 4);
    const rows = [['위치', p.area], ['운영', p.hours], ['요금', p.fee]].filter(([, v]) => v);
    const othersP = places.map((x, j) => [x, j]).filter(([, j]) => j !== k).slice(0, 6);
    const dbody = `<div class="wrap"><section class="sec"><p class="eyebrow">${esc(c.country)} · ${esc(c.name)} · ${esc(OV_TYPE[p.type] || '명소')}</p><h1>${esc(p.name)}${p.name_local ? ` <small lang="und">${esc(p.name_local)}</small>` : ''}</h1>${p.one_liner ? `<p class="lead">${esc(p.one_liner)}</p>` : ''}
${im ? `<div class="ov-img"><img src="${esc(wikiImg(im.url, 960))}" alt="${esc(p.name)}" width="960" height="640" fetchpriority="high" decoding="async"></div>${credit(im)}` : ''}
${tags.length ? `<p class="chips-s">${tags.map(t => `<span>${OV_TAG[t][0]} ${OV_TAG[t][1]}</span>`).join('')}</p>` : ''}
${(p.pros || []).length ? `<h2>이래서 좋아요</h2><ul class="ov-pros">${p.pros.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${p.con ? `<p class="ov-con"><b>주의</b> ${esc(p.con)}</p>` : ''}${p.tip ? `<p class="ov-tip"><b>팁</b> ${esc(p.tip)}</p>` : ''}
${rows.length ? `<dl class="ov-dl">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : ''}
<p class="ov-links">${p.official_url ? `<a href="${esc(p.official_url)}" rel="nofollow noopener" target="_blank">공식 안내(${esc(hostOf(p.official_url))}) ›</a>` : ''}<a href="${url}#places">${esc(c.name)} 명소 전체 보기 ›</a></p>
<p class="note">정보 확인 ${esc(c.checked)} · 운영시간·요금은 현지 사정으로 바뀔 수 있어 출발 전 공식 안내로 다시 확인하세요.</p></section>
${coupangCta('ov_place_top')}
<section class="sec" id="stay">${secHd(`${esc(p.name)} 근처 숙소, 어디에 묵을까?`)}${poiStayCards(c, (STAY_POIS[c.slug] || {}).stays, places.filter(pl => wikiOk(pl.image, 500)).map(pl => wikiImg(pl.image.url, 500)))}${(c.areas || []).length ? `<h3 class="sub-h">${esc(c.name)} 숙소 동네 고르기</h3><div class="city-grid">${c.areas.map((a, ai) => { const imgs = places.filter(pl => wikiOk(pl.image, 500)); const aim = imgs.length ? imgs[ai % imgs.length] : null; return `<div class="city-card"><a class="city-main" ${a.stay_url ? affLink(a.stay_url, 'ov_place_area', { region: c.slug }) : `href="${url}#stay"`}>${aim ? `<img src="${esc(wikiImg(aim.image.url, 500))}" alt="${esc(c.name)} ${esc(a.name)} 숙소 동네" width="800" height="533" loading="lazy" decoding="async">` : `<span class="geo-thumb" aria-hidden="true">${esc(a.name.slice(0, 2))}</span>`}<span class="city-txt"><strong>${esc(a.name)}</strong><small>${esc(a.good_for || '')}</small><em>할인 가격·생생리뷰 보기</em></span></a><div class="ov-area-txt"><p><b>장점</b> ${esc(a.pros)}</p><p><b>아쉬운 점</b> ${esc(a.cons)}</p></div><p class="city-links">${a.stay_url ? `<a ${affLink(a.stay_url, 'ov_place_area', { region: c.slug })}>할인 가격보기</a><a ${affLink(a.stay_url, 'ov_place_area', { region: c.slug })}>생생리뷰 보기</a>` : `<a href="${url}#stay">숙소 할인·리뷰</a>`}</p></div>`; }).join('')}</div>` : ''}${platformBar(c, null, 'ov_place_stay')}<div class="plat-bar"><strong>🎟 ${esc(c.name)} 입장권·투어</strong><div class="plat-links"><a class="plat" href="https://www.klook.com/ko/search/?query=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">클룩에서 입장권 찾기 ›</a><a class="plat" href="https://www.myrealtrip.com/search?q=${encodeURIComponent(c.name)}" target="_blank" rel="noopener">마이리얼트립 투어 찾기 ›</a></div><small>일반 링크예요. 가격·취소 조건은 각 플랫폼에서 확인하세요.</small></div>${benefitBar(c)}<p class="disc">${DISCLOSURE}</p></section>
${coupangStrip('ov_place_prep')}
<section class="sec">${secHd(`${esc(c.name)} 다른 명소`, `${url}#places`, '명소 전체 보기')}<div class="ov-grid">${othersP.map(([x, j]) => ovCard(x, j, c)).join('')}</div></section></div>`;
    write(durl, layout({ title: `${p.name} - ${c.name} 명소 소개·운영시간·근처 숙소 | 놀러가`, desc: cut(`${c.country} ${c.name} ${p.name} ${p.one_liner || ''} 운영시간·요금과 근처 숙소 동네, 할인 가격까지 정리했어요.`, 155), canonical: durl, body: dbody, jsonld: [crumbLd([['홈', '/'], ['해외', '/overseas'], [c.name, url], [p.name, durl]])], crumbs: [['홈', '/'], ['해외', '/overseas'], [c.name, url], [p.name, durl]], og: im ? wikiImg(im.url, 960) : '/img/og/default.jpg', bodyClass: 'pg-detail pg-ov' }));
  });
}
if (OVERSEAS.length || GEO_EUROPE.length) {
  const ovCityCard = c => { const hu = c.hero?.url || ''; const imgTag = hu && wikiOk(c.hero, 960) ? (isRawWiki(hu) ? `<img src="${esc(wikiImg(hu, 960))}" srcset="${esc(wikiImg(hu, 500))} 500w, ${esc(wikiImg(hu, 960))} 960w" sizes="(max-width:767px) 50vw, (max-width:1135px) 33vw, 720px" alt="${esc(c.name)} 여행" width="800" height="533" loading="lazy" decoding="async">` : `<img src="${esc(hu)}" alt="${esc(c.name)} 여행" width="800" height="533" loading="lazy" decoding="async">`) : regionImg(c.slug) ? `<img src="${esc(regionImg(c.slug))}" alt="${esc(c.name)} 여행" width="800" height="533" loading="lazy" decoding="async">` : `<span class="geo-thumb" aria-hidden="true">${esc(c.name.slice(0, 2))}</span>`; return `<div class="city-card"><a class="city-main" href="/overseas/${c.slug}">${imgTag}<span class="city-txt"><strong>${esc(c.name)}</strong><small>${esc(c.tagline || '')}</small><em>명소 ${c.count}곳</em></span></a><p class="city-links"><a href="/overseas/${c.slug}">가볼만한곳</a><a href="/overseas/${c.slug}#stay">숙소 할인·리뷰</a><a href="/overseas/${c.slug}#places">입장권·명소</a></p></div>`; };
  const body = `<div class="wrap"><section class="sec"><h1>해외 나라별·도시별 여행</h1><p class="lead">우리나라 사람이 많이 가는 나라 순서로 정리했어요. 나라를 고르면 도시들이 이미지카드로 나오고, 도시를 누르면 주요 명소·숙소를 사진으로 보면서 할인 가격과 생생리뷰까지 이어집니다.</p></section>
${coupangCta('ov_hub_top')}
<section class="sec rg-group" id="${countryAnchor('일본')}">${secHd('일본')}<div class="city-grid"><div class="city-card"><a class="city-main" href="https://japan.noluga.com/"><img src="${esc(regionImg('japan'))}" alt="일본 여행" width="800" height="533" loading="lazy" decoding="async"><span class="city-txt"><strong>일본 여행 놀러가</strong><small>도쿄 · 오사카 · 교토 · 후쿠오카 · 삿포로 · 오키나와</small><em>도시별 여행 준비 가이드</em></span></a><p class="city-links"><a href="https://japan.noluga.com/">도시 전체 보기</a></p></div></div></section>
${overseasCountries().map(({ country, cities }) => `<section class="sec rg-group" id="${countryAnchor(country)}">${secHd(esc(country))}<div class="city-grid">${cities.map(ovCityCard).join('')}</div></section>`).join('')}
${coupangStrip('ov_hub_prep')}</div>`;
  write('/overseas', layout({ title: '해외 나라별·도시별 여행 - 일본·베트남·태국부터 유럽까지 | 놀러가', desc: cut(`일본·베트남·태국·필리핀 등 많이 가는 나라 순서로 도시별 명소·맛집·숙소 할인·리뷰를 정리했어요.`, 155), canonical: '/overseas', body, jsonld: [crumbLd([['홈', '/'], ['해외', '/overseas']])], crumbs: [['홈', '/'], ['해외', '/overseas']], bodyClass: 'pg-regions' }));
}

// ---------- 전체 지역 ----------
{
  const GROUPS = [['서울·수도권', ['서울', '인천', '경기']], ['강원', ['강원']], ['충청', ['충남', '충북', '대전', '세종']], ['경상', ['부산', '대구', '울산', '경북', '경남']], ['전라', ['전남', '전북', '광주']], ['제주', ['제주']]];
  const card = r => `<a class="region-card" href="/${r.slug}">${pic(regionThumb(r), { alt: `${r.name} 여행`, w: 72, h: 72, want: 320, sizes: '72px' })}<div><strong>${esc(r.name)}</strong><span>${esc(r.tagline)}</span><em>${hasPlaces(r.slug) ? `장소 ${(PLACES[r.slug] || []).length}곳 · 가이드 ${pagesOf(r.slug).length}개` : `숙소 ${realStays(r.slug).length}곳 · ${OFFICIAL.regions[r.slug] ? '권역·교통 안내' : '지역 명소 준비 중'}`}</em></div></a>`;
  const groups = GROUPS.map(([g, provs]) => [g, active.filter(r => provs.includes(r.province))]).filter(([, l]) => l.length);
  const rest = active.filter(r => !GROUPS.some(([, p]) => p.includes(r.province)));
  if (rest.length) groups.push(['그 밖의 지역', rest]);
  const soon = REGIONS.filter(r => !r.active);
  const stayOnly = active.filter(r => !hasPlaces(r.slug));
  const body = `<div class="wrap"><section class="sec"><h1>전체 지역 가볼만한곳</h1><p class="lead">국내 ${active.length}개 지역의 가볼만한곳을 비 올 때, 아이와, 무료주차 같은 상황별로 정리했어요. 지역마다 인기 숙소도 함께 골라 두었어요.${stayOnly.length ? ` ${stayOnly.map(r => esc(r.name)).join('·')} ${stayOnly.length}곳은 숙소·호텔 정보를 먼저 정리했어요${stayOnly.some(r => OFFICIAL.regions[r.slug]) ? '(교통·권역·대표 명소 공식 안내 포함)' : '(지역 명소는 준비 중)'}.` : ''}</p></section>
${coupangCta('regions_top')}
${groups.map(([g, l]) => `<section class="sec rg-group">${secHd(esc(g))}<div class="region-grid">${l.map(card).join('')}</div></section>`).join('')}
${coupangStrip('regions_prep')}
<section class="sec rg-group">${secHd('전국 관광지 전체')}<div class="food-search"><label class="sr" for="regionsInput">지역 이름 검색</label><input id="regionsInput" type="search" placeholder="지역 이름을 입력하세요 (예: 단양, 통영, 순천)" autocomplete="off" data-region-filter></div><div class="region-grid" id="geoRegionGrid">${GEO_REGIONS.map(r => `<a class="region-card" href="/${r.slug}" data-region-name="${esc(r.name)} ${esc(r.province)}">${regionImg(r.slug) ? `<img src="${esc(regionImg(r.slug))}" alt="${esc(r.name)} 여행" width="72" height="72" loading="lazy" decoding="async">` : ''}<div><strong>${esc(r.name)}</strong><span>${esc(r.province)} · 명소 ${(r.sights || []).length}곳 · 맛집 ${(r.foods || []).length}곳</span><em>숙소 할인 가격보기 ›</em></div></a>`).join('')}</div></section>
${OVERSEAS.length ? `<section class="sec rg-group">${secHd('해외 도시', '/overseas', `전체 ${OVERSEAS.length}개 도시`)}<div class="region-grid">${OVERSEAS.map(c => `<a class="region-card" href="/overseas/${c.slug}"><div><strong>${esc(c.name)}</strong><span>${esc(c.country)} · ${esc(c.tagline)}</span><em>명소 ${c.places.length}곳</em></div></a>`).join('')}<a class="region-card" href="https://japan.noluga.com/"><div><strong>일본</strong><span>도쿄·오사카·후쿠오카 등 도시별 가이드</span><em>일본 여행 놀러가</em></div></a></div></section>` : ''}
</div>`;
  write('/regions', layout({ title: '전체 지역 가볼만한곳 - 상황별 국내 여행지 가이드 | 놀러가', desc: cut(`${active.map(r => r.name).join('·')} 가볼만한곳을 상황별로 정리했어요. 지역별 인기 숙소와 주차·휴무 정보까지 확인하세요.`, 155), canonical: '/regions', body, jsonld: [crumbLd([['홈', '/'], ['전체 지역', '/regions']])], crumbs: [['홈', '/'], ['전체 지역', '/regions']], bodyClass: 'pg-regions' }));
}

// ---------- 정적 안내 페이지 ----------
const simple = (url, title, h1, html, desc) => write(url, layout({ title: `${title} | 놀러가`, desc, canonical: url, crumbs: [['홈', '/'], [h1, url]], body: `<div class="wrap prose"><h1>${h1}</h1>${html}</div>` }));
{
  const url = '/partner';
  const pfaq = [['비용이 드나요?', '상담과 기본 정보 수정 요청은 무료예요. 상단 광고 노출 같은 유료 상품은 지역과 기간에 따라 상담 후 안내해요.'], ['광고 표시가 붙나요?', '유료로 노출되는 자리에는 항상 "광고" 표시를 붙이고, 추천순 순위와는 따로 보여 드려요. 장점·주의점 정리는 광고 여부와 관계없이 같은 기준으로 써요.'], ['아직 목록에 없는 가게도 신청할 수 있나요?', '네. 지역과 업종이 놀러가 상황 가이드에 맞으면 새로 등록해요. 지금은 강릉·속초·천안부터 받고 있어요.'], ['정보가 틀렸어요. 고칠 수 있나요?', '가게 이름과 고칠 내용을 문의 내용에 적어 주세요. 확인 후 반영해요.']];
  const body = `<section class="pt-hero"><div class="wrap"><p class="eyebrow">for 사장님</p><h1>여행객이 갈 곳을 고르는 순간,<br>우리 가게가 보이게</h1><p>비 올 때, 아이와, 주차 편한 곳처럼 조건으로 찾는 여행객에게 가게를 소개하세요.</p>
<div class="pt-search"><label class="sr" for="ptq">가게 이름으로 찾기</label><input id="ptq" type="search" placeholder="가게 이름으로 찾기 (예: 강릉 카페 이름)" autocomplete="off"><div class="hs-pop" hidden></div></div><p class="pt-hint">이미 놀러가에 있는 가게면 선택하는 순간 문의서에 이름과 지역이 채워져요.</p></div></section>
<div class="wrap">
<section class="sec"><div class="benefits">${[['📌', '상황별 목록 상단 노출', '지역×상황 가이드 위쪽 별도 자리에 "광고" 표시와 함께 보여요. 추천순 순위에는 섞지 않아요.'], ['📷', '사진·소개 공식 등록', '사장님이 주신 사진과 정확한 운영 정보로 상세 페이지를 채워요.'], ['🔗', '예약·할인 링크 연동', '예약 페이지나 할인 쿠폰으로 바로 이어지는 버튼을 달아요.']].map(([ic, h, t]) => `<div><i>${ic}</i><h2>${h}</h2><p>${t}</p></div>`).join('')}</div></section>
<section class="sec">${secHd('진행 순서')}<ol class="steps">${[['문의 접수', '아래 폼에 가게 정보를 남겨 주세요.'], ['상담', '영업일 1~2일 안에 연락드려 원하는 노출을 정해요.'], ['정보 정리', '사진·운영 정보를 받아 상세 페이지를 다듬어요.'], ['노출 시작', '정한 상황 가이드와 상세 페이지에 반영돼요.']].map(([h, t], i) => `<li><span>STEP ${i + 1}</span><strong>${h}</strong><p>${t}</p></li>`).join('')}</ol></section>
<section class="sec">${secHd('어디에 보이나요?')}<div class="wire"><div class="wf"><p class="wf-t">상황별 목록</p><div class="wf-card on"><span class="wf-ad">광고</span><i></i><b></b></div><div class="wf-card"><i></i><b></b></div><div class="wf-card"><i></i><b></b></div><p class="wf-cap">목록 위쪽 광고 자리</p></div><div class="wf"><p class="wf-t">장소 상세</p><div class="wf-gal"></div><div class="wf-2"><div><b></b><b></b><b></b></div><div class="wf-box on"><span class="wf-ad">예약 버튼</span></div></div><p class="wf-cap">상세 오른쪽 예약·할인 버튼</p></div></div></section>
<section class="sec" id="form"><form id="partnerForm" class="pform" novalidate><h2>입점·광고 문의서</h2>
<label>업체명 <b>*</b><input name="business_name" required maxlength="150" placeholder="예: 놀러가 카페"></label>
<div class="row2"><label>지역 <b>*</b><input name="region_name" required maxlength="80" placeholder="예: 강릉 사천면"></label><label>업종 <b>*</b><input name="category_name" required maxlength="80" placeholder="예: 카페, 체험, 숙소"></label></div>
<label>연락처 <b>*</b><input name="contact" required maxlength="120" placeholder="휴대폰 또는 이메일"></label>
<fieldset><legend>관심 있는 상품 (여러 개 선택)</legend><div class="ichips"><label><input type="checkbox" name="inquiry_types" value="상단 광고 노출"><span>상단 광고 노출</span></label><label><input type="checkbox" name="inquiry_types" value="상세 리뷰·사진 공식 등록"><span>사진·소개 공식 등록</span></label><label><input type="checkbox" name="inquiry_types" value="할인/예약 링크 연동"><span>할인/예약 링크 연동</span></label><label><input type="checkbox" name="inquiry_types" value="정보 수정 요청"><span>정보 수정 요청</span></label></div></fieldset>
<label>참고 URL (네이버 플레이스·인스타)<input name="reference_url" maxlength="300" placeholder="https://"></label>
<label>문의 내용<textarea name="message" rows="5" maxlength="2000" placeholder="원하시는 내용을 자유롭게 적어 주세요."></textarea></label>
<label class="ck agree"><input type="checkbox" name="agree" required>문의 처리를 위한 개인정보(업체명·연락처) 수집·이용에 동의해요. <a href="/privacy">자세히</a></label>
<input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<button class="btn btn-l" type="submit">문의 보내기</button><p class="form-msg" role="status"></p></form></section>
${faqBlock(pfaq)}<p class="muted center">더 궁금한 점은 contact@noluga.com 으로 보내 주세요.</p></div>`;
  const mbar = `<div class="mbar pt-bar"><div class="mb-row"><a class="mb-main" href="#form">문의하기</a></div></div>`;
  write(url, layout({ title: '입점·광고 문의 | 놀러가', desc: '놀러가 입점·광고 문의. 상황별 목록 상단 광고 노출, 상세 사진·소개 공식 등록, 할인·예약 링크 연동을 신청하세요.', canonical: url, body, crumbs: [['홈', '/'], ['입점·광고 문의', url]], mbar, bodyClass: 'pg-partner', jsonld: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: pfaq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] }));
}

// ---------- 실시간 CCTV / 교통수단 ----------
write('/cctv', layout({ title: '실시간 CCTV - 강릉 경포·부산 해운대 바다 날씨 확인 | 놀러가', desc: '강릉 경포해변, 부산 해운대, 속초·제주 바다를 출발 전에 실시간 CCTV와 공식 바다 사진으로 확인하세요.', canonical: '/cctv', crumbs: [['홈', '/'], ['실시간 CCTV', '/cctv']], body: `<div class="wrap"><section class="sec"><h1>📹 실시간 CCTV</h1><p class="lead">출발 전에 바다와 날씨를 눈으로 먼저 확인하세요. 해양수산부 연안포털, 경찰청 UTIC, KBS 재난포털 등 공식 기관 페이지로 연결돼요.</p></section>${coupangCta('cctv_top')}${cctvSection()}${transportSection()}${prepSection()}</div>` }));
write('/transport', layout({ title: '교통수단·패키지여행 - 코레일 철도여행, 울릉도·제주 페리 | 놀러가', desc: '코레일 관광열차, 울릉도·제주 여객선, 유람선과 패키지여행 공식 링크를 관광지별로 모았어요.', canonical: '/transport', crumbs: [['홈', '/'], ['교통수단', '/transport']], body: `<div class="wrap"><section class="sec"><h1>🚆 교통수단·패키지여행</h1><p class="lead">철도여행, 페리, 유람선, 패키지까지 — 시간표와 요금은 공식 페이지에서 최종 확인하세요.</p></section>${coupangCta('transport_top')}${transportSection()}${cctvSection()}${prepSection()}</div>` }));
write('/near-food', layout({ title: '근처 맛집 - 현재 위치에서 가까운 맛집·카페 지도 | 놀러가', desc: '현재 위치를 기준으로 가까운 맛집과 카페를 지도 마커와 거리순 목록으로 보여 드려요. 위치 권한을 거부하면 도시를 골라 볼 수 있어요.', canonical: '/near-food', crumbs: [['홈', '/'], ['근처 맛집', '/near-food']], body: `<div class="wrap"><section class="sec"><h1>🍽 근처 맛집</h1><p class="lead">현재 위치에서 가까운 맛집·카페를 지도에 표시해 드려요. 위치 정보는 이 기기에서만 사용하고 서버에 저장하지 않아요.</p><p class="food-actions"><button class="btn btn-aff" id="foodLocate" type="button">📍 현재 위치로 맛집 찾기</button><a class="food-ext" id="foodKakao" href="https://map.kakao.com/link/search/%EB%A7%9B%EC%A7%91" target="_blank" rel="noopener">카카오맵에서 찾기 ›</a><a class="food-ext" id="foodNaver" href="https://map.naver.com/p/search/%EB%A7%9B%EC%A7%91" target="_blank" rel="noopener">네이버지도에서 찾기 ›</a></p><p class="near-msg" id="foodMsg">버튼을 누르면 현재 위치 기준으로, 도시를 고르면 그 도시 중심으로 보여 드려요.</p><div class="drawer-grid food-filters" role="group" aria-label="음식 분류 필터">${['전체','한식','중식','일식','양식','카페'].map((c,i) => `<button type="button" class="food-filter${i===0?' on':''}" data-cat="${c}" aria-pressed="${i===0}">${c}</button>`).join('')}</div><div class="food-search"><label class="sr" for="foodRegionInput">지역 이름 검색</label><input id="foodRegionInput" type="search" placeholder="지역 이름을 입력하세요 (예: 단양, 통영, 여수)" autocomplete="off"><div class="food-suggest" id="foodSuggest" hidden></div></div><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><div id="foodMap" class="food-map" role="application" aria-label="근처 맛집 지도"></div><div class="near-grid food-grid" id="foodGrid"></div><p class="disc">맛집 정보는 한국관광공사 공공데이터를 바탕으로 해요. 영업시간·휴무는 방문 전에 확인하세요. 지도는 OpenStreetMap contributors 자료를 사용해요.</p></section>${prepSection()}</div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" defer></script>` }));
simple('/coupon-guide', '쿠폰 이용법', '숙소 할인쿠폰 이용법', `<p>여행 숙소 할인쿠폰은 예약 전에 챙기면 같은 객실도 조건이 달라질 수 있어요. 실제 쿠폰과 할인 조건은 예약처마다 다르니, 아래 순서로 확인하세요.</p><h2>1. 지역 쿠폰 먼저 확인</h2><p><a href="https://trip.pinda.kr/">핀다여행쿠폰</a>에서 여행 지역을 골라 지금 받을 수 있는 숙소 할인쿠폰과 호텔별 조건을 확인하세요. 강릉·속초·천안은 지역별 모음이 따로 있어요.</p><h2>2. 날짜와 취소 조건 비교</h2><p>쿠폰 적용 후 금액만 보지 말고, 무료 취소 기한과 조식·주차 포함 여부를 함께 비교하세요. 날짜를 바꾸면 쿠폰 적용이 달라질 수 있어요.</p><h2>3. 예약 화면에서 최종 적용 확인</h2><p>결제 직전 화면에서 쿠폰이 실제로 적용됐는지, 최종 결제 금액이 맞는지 확인한 뒤 예약하세요. 쿠폰은 발급 수량과 기간이 정해져 있어 예고 없이 끝날 수 있어요.</p><h2>지금 확인할 수 있는 혜택 모음</h2><ul><li><a href="https://trip.pinda.kr/" target="_blank" rel="noopener">핀다여행쿠폰 — 지역별 숙소 할인쿠폰</a></li><li><a href="https://www.yeogi.com/event" target="_blank" rel="noopener">여기어때 이벤트·쿠폰 공식 페이지</a></li><li><a href="https://www.agoda.com/ko-kr/deals" target="_blank" rel="noopener">아고다 특가·프로모션 공식 페이지</a></li><li><a href="https://kr.trip.com/hotels/" target="_blank" rel="noopener">트립닷컴 호텔 특가·리뷰</a></li></ul><p>혜택 금액과 조건은 각 공식 페이지 기준이며, 카드사 결제 할인과 쿠폰은 기간·수량에 따라 달라질 수 있어요. 링크는 ${BUILD_DATE}에 확인했어요.</p><h2>여행 준비물도 출발 전에</h2><p>보조배터리·손선풍기 같은 준비물은 <a href="/#prep">여행 준비물 챙기기</a>에서 쿠팡 가격과 리뷰를 확인하세요.</p>${coupangStrip('coupon_prep')}<h2>놀러가에서 이어 보기</h2><p><a href="/regions">지역별 가볼만한곳</a>에서 도시를 고르면 숙소 목록과 관련 쿠폰을 함께 볼 수 있어요.</p>`, '숙소 할인쿠폰 받는 법과 예약 전 확인할 조건을 정리했어요.');
simple('/about', '놀러가 소개', '놀러가 소개', `<p>놀러가는 "비 올 때 어디 가지?", "아기의자 있는 식당 있나?"처럼 여행 중 실제로 막히는 조건을 기준으로 장소를 골라 주는 국내 여행 가이드예요.</p><h2>정보는 이렇게 모아요</h2><p>장소 기본 정보(주소·운영시간·휴무·주차·요금)와 장소 사진은 한국관광공사 TourAPI 공공데이터를 써요. 장소마다 '정보 확인일'을 적어 두고, 데이터를 다시 받을 때 함께 고쳐요.</p><h2>AI는 이렇게 써요</h2><p>장소 한줄 요약, 장점·주의점, 방문 팁, 상황별 가이드 글은 공공데이터를 근거로 AI가 초안을 쓰고, 문장마다 원본 데이터와 대조해 근거가 없는 내용은 고치거나 뺐어요. 직접 다녀오지 않은 곳을 다녀온 것처럼 쓰지 않고, 평점·후기 수·조회수 같은 숫자를 만들어 내지 않아요.</p><p>페이지 맨 위 큰 이미지와 상황 타일 이미지는 AI로 만든 이미지이고 'AI 생성 이미지' 표시를 붙여요. 실제 장소 사진은 한국관광공사 사진이에요.</p><h2>정보 완성도란?</h2><p>목록과 상세에 보이는 "정보 완성도"는 운영시간·주차·사진·소개 같은 공공데이터 항목이 얼마나 채워졌는지 보여 주는 놀러가 자체 지수예요. 맛이나 만족도 평점이 아니에요.</p><h2>지역 확장</h2><p>강릉·속초·천안을 시작으로 제주·경주·여수, 이어서 가평·양양·공주·아산·전주로 넓혀 갈 예정이에요.</p><h2>함께 운영하는 사이트</h2><ul><li><a href="https://cheonan.noluga.com/">천안 놀러가</a>: 천안 동네별 맛집·숙소·가볼만한곳</li><li><a href="https://japan.noluga.com/">일본 여행 놀러가</a>: 일본 도시별 여행 준비</li></ul><p>자세한 기준은 <a href="/editorial-policy">편집 원칙</a>에 있어요. 문의는 <a href="/contact">contact@noluga.com</a>으로 보내 주세요.</p>`, '놀러가는 상황별 국내 여행지 가이드예요. 정보 수집 원칙, AI 활용 방식과 운영 사이트를 소개해요.');
simple('/affiliate-policy', '제휴·광고 정책', '제휴·광고 정책', `<p>이 페이지의 링크에는 제휴 링크가 포함되어 있어, 구매 시 크리에이터에게 수익이 발생할 수 있지만 구매가격에는 전혀 영향이 없으며, 할인 받을 수 있는 정보가 많습니다.</p><p>숙소 예약 링크는 세시간전, 여행 패키지 링크는 네이버 여행 커넥트, 여행 준비물 링크는 쿠팡 파트너스 등 제휴 프로그램을 통해 제공돼요.</p><p>제휴 영역에는 '제휴' 표시와 안내 문구를 함께 붙여요. 유료 입점 업체는 '추천' 또는 '광고' 표시를 붙이고, 목록 순서와 장점·주의점 정리는 광고 여부와 관계없이 같은 기준으로 써요.</p>`, '놀러가의 제휴 링크와 유료 입점 표시 원칙이에요.');
simple('/privacy', '개인정보처리방침', '개인정보처리방침', `<p>놀러가(noluga.com)는 문의 처리에 필요한 최소한의 정보만 받아요. 시행일: 2026년 12월 11일.</p><h2>수집 항목과 목적</h2><ul><li>입점·광고 문의서: 업체명, 지역·업종, 연락처, 참고 URL, 문의 내용. 상담 회신에만 써요. 접수 내용은 운영자 메일로도 전달돼요. 같은 곳에서 문의가 반복 접수되는 것을 막으려고 접속 IP를 함께 저장해요.</li><li>메일 문의: 보낸 메일 주소와 내용. 답장에만 써요.</li></ul><h2>보관 기간</h2><p>상담이 끝난 뒤 1년 동안 보관하고 지워요. 법령상 보관 의무가 있으면 그 기간을 따라요.</p><h2>쿠키와 분석 도구</h2><p>방문 통계를 위해 Google Analytics 4, 화면 이용 흐름 분석을 위해 Microsoft Clarity를 써요. 이 도구들은 쿠키 등으로 이름이나 연락처가 아닌 이용 정보(방문 페이지, 기기 종류 등)를 모아요. 브라우저 설정에서 쿠키를 거부할 수 있어요. 제휴 링크를 누르면 어느 페이지의 어느 버튼인지와 브라우저 종류만 기록하고, 이름이나 연락처는 저장하지 않아요.</p><p>저장(♡) 버튼으로 고른 장소는 이 기기 브라우저에만 저장되고 서버로 보내지 않아요.</p><h2>제3자 제공</h2><p>법령에 따른 요청이 있는 경우를 빼고, 받은 정보를 다른 곳에 넘기지 않아요.</p><h2>문의</h2><p><a href="/contact">contact@noluga.com</a></p>`, '놀러가 개인정보처리방침. 수집 항목, 보관 기간, 분석 도구를 안내해요.');
simple('/contact', '문의하기', '문의하기', `<p>놀러가에 궁금한 점이나 고칠 내용이 있으면 아래 메일로 보내 주세요. 영업일 기준 1~2일 안에 답장해요.</p><p class="contact-mail"><a href="mailto:contact@noluga.com">contact@noluga.com</a></p><h2>이런 내용을 받아요</h2><ul><li><strong>정보 수정</strong>: 장소 이름, 고칠 내용, 확인할 수 있는 근거(공식 홈페이지나 공지 링크)를 함께 적어 주세요.</li><li><strong>사진·저작권</strong>: 사진 출처 확인이나 삭제 요청은 해당 페이지 주소를 함께 보내 주세요.</li><li><strong>입점·광고</strong>: <a href="/partner">입점·광고 문의서</a>로 보내 주시면 더 빨리 처리돼요.</li><li><strong>그 밖의 의견</strong>: 사이트를 쓰면서 불편했던 점도 알려 주세요.</li></ul><h2>처리 방식</h2><p>정보 수정 요청은 공식 출처와 대조한 뒤 반영하고, 반영하면 답장으로 알려 드려요. 놀러가가 정리하는 기준은 <a href="/editorial-policy">편집 원칙</a>에 있어요.</p>`, '놀러가 문의하기. 정보 수정, 사진·저작권, 입점·광고 문의를 contact@noluga.com 으로 받아요.');
simple('/terms', '이용약관', '이용약관', `<p>이 약관은 놀러가(noluga.com, 이하 '사이트') 이용에 관한 기본 사항이에요. 시행일: 2026년 12월 11일.</p><h2>1. 사이트가 하는 일</h2><p>사이트는 국내 여행지 정보를 상황별로 정리해 무료로 보여 줘요. 숙소 예약과 결제는 사이트가 아니라 제휴 예약처에서 이뤄지고, 그 이용은 예약처의 약관을 따라요.</p><h2>2. 정보의 정확성</h2><p>장소 정보는 한국관광공사 공공데이터와 이를 바탕으로 정리한 내용이에요. 운영시간·요금·휴무는 예고 없이 바뀔 수 있으니 방문 전에 해당 장소에 확인하세요. 사이트는 정보를 최신으로 유지하려고 노력하지만, 정보가 바뀌어 생긴 손해는 책임지지 않아요. 사이트의 고의나 중대한 과실이 있는 경우는 예외예요.</p><h2>3. 제휴 링크와 광고</h2><p>일부 링크는 제휴 링크이고, 이 링크로 예약하면 사이트가 수수료를 받을 수 있어요. 광고·제휴 영역에는 표시를 붙여요. 자세한 내용은 <a href="/affiliate-policy">제휴·광고 정책</a>에 있어요.</p><h2>4. 저작권</h2><p>사이트의 글, 편집, 디자인의 저작권은 놀러가에 있어요. 한국관광공사 자료는 공공누리 유형별 조건을 따르고 출처를 밝혀요. 사이트 내용을 허락 없이 복제·배포하거나 자동화 도구로 대량 수집하지 마세요.</p><h2>5. 이용자가 지킬 일</h2><p>문의서에 다른 사람의 정보를 넣거나, 사이트 운영을 방해하는 행위(과도한 자동 요청, 보안 우회 등)는 하면 안 돼요.</p><h2>6. 개인정보</h2><p><a href="/privacy">개인정보처리방침</a>을 따라요.</p><h2>7. 약관 변경과 문의</h2><p>약관을 바꾸면 이 페이지에 시행일과 함께 알려요. 문의는 <a href="/contact">contact@noluga.com</a>으로 보내 주세요.</p>`, '놀러가 이용약관. 정보의 정확성, 제휴 링크, 저작권 기준을 안내해요.');
simple('/editorial-policy', '편집 원칙', '편집 원칙', `<p>놀러가가 장소를 고르고, 글을 쓰고, 순서를 정하는 기준이에요.</p><h2>1. 정보 출처</h2><ul><li>장소 이름·주소·전화·운영시간·휴무·주차·이용요금·소개·사진은 한국관광공사 TourAPI 공공데이터예요.</li><li>장소 페이지의 '정보 확인일'은 공공데이터가 마지막으로 수정된 날이에요. 사이트 데이터는 ${BUILD_DATE}에 다시 받아 반영했어요.</li><li>원본끼리 서로 맞지 않는 장소(예: 소개와 주소의 지역이 다른 곳)나 같은 시설이 두 번 등록된 경우는 확인될 때까지 하나만 싣거나 싣지 않아요.</li></ul><h2>2. 상황 분류</h2><p>'비 올 때', '무료주차', '아이와' 같은 상황은 공공데이터의 시설 정보(실내 여부, 주차, 유아 시설, 반려동물 동반 등)로 나눠요. 데이터와 실제가 다른 경우(예: 야외 산책로가 실내로 분류된 경우)는 사람이 확인해 바로잡아요.</p><h2>3. AI 활용과 검증</h2><ul><li>장소 한줄 요약·장점·주의점·방문 팁과 상황 가이드 글은 공공데이터를 근거로 AI가 초안을 써요.</li><li>초안 문장을 원본 항목과 하나씩 대조해, 근거가 없거나 앞서 나간 표현은 고치거나 지워요.</li><li>직접 방문한 것처럼 쓰지 않아요. 평점·후기 수·조회수·순위 점수를 지어내지 않아요.</li><li>'정보 완성도'는 공공데이터 항목이 얼마나 채워졌는지를 40~100으로 나타낸 자체 지수예요. 맛이나 만족도 평가가 아니에요.</li></ul><h2>4. 순서를 정하는 기준</h2><p>추천순은 지역 대표 명소를 먼저 두고, 나머지는 정보 완성도와 상황 적합도로 정해요. 광고·제휴 여부는 순서에 반영하지 않아요.</p><h2>5. 이미지</h2><ul><li>장소 사진은 한국관광공사가 제공한 사진이에요(공공누리 제1유형·제3유형). 출처를 표시하고, 제3유형(변경금지) 사진은 크기나 형식을 바꾸지 않고 원본 그대로 보여 드려요.</li><li>페이지 맨 위 큰 이미지와 상황 타일 이미지는 AI로 만든 이미지예요. 실제 장소 사진이 아니어서 'AI 생성 이미지' 표시를 붙여요.</li><li>숙소 카드 사진은 각 숙소 예약 페이지에 공개된 사진이에요.</li></ul><h2>6. 광고·제휴</h2><p>숙소 예약 버튼과 숙소 카드는 제휴 링크예요. 안내 문구를 붙이고, 페이지 맨 위에 수수료 안내를 따로 적어요. 자세한 내용은 <a href="/affiliate-policy">제휴·광고 정책</a>에 있어요.</p><h2>7. 정정 요청</h2><p>틀린 정보나 바뀐 운영 정보를 알려 주시면 확인한 뒤 고쳐요. <a href="/contact">문의하기</a>나 장소 페이지 아래 '공식 정보 등록·수정 요청'을 이용하세요.</p>`, '놀러가 편집 원칙. 정보 출처, AI 활용과 검증, 추천 순서, 이미지·제휴 표시 기준을 공개해요.');

// 404
fs.writeFileSync(path.join(OUT, '404.html'), layout({ title: '페이지를 찾을 수 없어요 | 놀러가', desc: '요청한 페이지가 없어요.', canonical: '/404', noindex: true, body: `<div class="wrap prose"><h1>페이지를 찾을 수 없어요</h1><p>주소가 바뀌었거나 지워진 페이지예요.</p><div class="chips">${active.map(r => `<a class="chip" href="/${r.slug}">${r.name} 가이드</a>`).join('')}</div></div>` }));

// ---------- 가이드 페이지(data/guides/*.json) ----------
// 공식 자료(정부·공공기관)와 놀러가 장소 데이터를 근거로 쓴 주제 가이드. 장소 카드·내부링크·출처·확인일을 함께 담는다.
const GUIDES = exists('data/guides') ? fs.readdirSync('data/guides').filter(f => f.endsWith('.json')).sort().map(f => read(path.join('data/guides', f))).filter(g => g && g.url && g.h1) : [];
// 가이드 글 제휴 상품 자동 매칭: g.region(또는 g.regions)에 적은 지역의 숙소만, 투어·입장권은 상품명이 글에 나올 때만 붙인다(관련 없는 상품 차단)
function guideProducts(g) {
  const slugs = [...new Set([...(g.regions || []), ...(g.region ? [g.region] : [])])].slice(0, 2);
  const text = JSON.stringify(g.blocks || []) + (g.lead || '') + (g.h1 || '');
  const out = [];
  const heroOr = slug => exists(path.join(OUT, 'img/hero', slug + '.jpg')) ? `/img/hero/${slug}.jpg` : '/img/situ/stay.jpg';
  for (const slug of slugs) {
    const r = REGIONS.find(x => x.slug === slug); if (!r) continue;
    let { picked, generic } = lodgingFor(slug, g.stays ?? 3);
    // stay_near: 글 주제 위치(예: 제주공항) 근처 숙소를 먼저
    if (g.stay_near) { const near = LODGING.filter(l => l.region === slug && !isGenericStay(l) && String(l.area || '').includes(g.stay_near)).map(l => ({ ...l, img: stayPhoto(l) })); picked = [...near, ...picked.filter(l => !near.some(n => n.id === l.id))].slice(0, g.stays ?? 3); }
    const tours = TOURS.filter(t => t.region === slug && text.includes(t.title.replace(r.name, '').trim()));
    if (!picked.length && !tours.length && !generic) continue;
    const pos = `guide_${g.url.split('/').pop()}`;
    if (!out.length) { out.push(coupangStrip('guide_prep')); out.push(naverStrip('guide_naver', slug)); }
    out.push(`<section class="sec guide-aff">${secHd(`${esc(r.name)} 숙소·입장권, 이 글과 함께 보기`)}<div class="hscroll">${[...tours.map(t => `<a class="stay-card" ${affLink(t.affiliate_url, pos + '_tour', { region: slug })}><div class="stay-img">${pic(heroOr(slug), { alt: '', w: 400, h: 250, want: 400, sizes: '(max-width:767px) 72vw, 260px' })}</div><div class="stay-body"><strong>${esc(t.title)}</strong><span class="stay-meta">투어·입장권</span><span class="stay-cta">할인 가격보기 ›</span></div></a>`), ...picked.map((l, k) => `<a class="stay-card" ${affLink(l.affiliate_url, pos + '_stay', { region: slug })}><div class="stay-img">${pic(l.img || heroOr(slug), { alt: l.img ? l.title : '', w: 400, h: 250, want: 400, sizes: '(max-width:767px) 72vw, 260px', defer: k >= 2 })}</div><div class="stay-body"><strong>${esc(l.title)}</strong>${l.area ? `<small class="stay-area">${esc(cut(l.area, 26))}</small>` : ''}<span class="stay-cta">할인 가격보기 ›</span></div></a>`)].join('')}</div>${generic ? `<p class="sec-sub"><a class="more" ${affLink(generic.affiliate_url, pos + '_all', { region: slug })}>${esc(r.name)} 숙소 전체 할인 가격보기 ›</a></p>` : ''}<p class="disc">${DISCLOSURE}</p></section>`);
  }
  if (!out.length) { out.push(coupangStrip('guide_prep')); out.push(naverStrip('guide_naver', g.region || '')); }
  return out.join('');
}
function colGrid(list) {
  return `<div class="city-grid col-grid">${list.map((c, k) => `<div class="city-card"><a class="city-main" href="${esc(c.url)}">${pic(c.thumb && exists(path.join('public', c.thumb)) ? '/' + c.thumb : '/img/hero/home.jpg', { alt: c.h1, w: 1200, h: 630, want: 800, sizes: '(max-width:767px) 100vw, (max-width:1135px) 50vw, 380px', defer: k >= 3 })}<span class="city-txt"><strong>${esc(c.h1)}</strong><small>${esc(c.kicker || '')}${c.updated ? ` · ${esc(c.updated)}` : ''}</small><em>칼럼 읽기</em></span></a><p class="city-links"><a href="${esc(c.url)}">${esc(cut(c.desc || '', 60))}</a></p></div>`).join('')}</div>`;
}
for (const g of [...GUIDES, ...COLUMNS]) {
  const parts = [];
  const SEC = g.isCol ? ['여행칼럼', '/columns'] : ['여행 가이드', '/guides'];
  const prod = guideProducts(g); let prodPlaced = false;
  if (g.thumb && exists(path.join('public', g.thumb))) parts.push(`<figure class="g-thumb">${pic('/' + g.thumb, { alt: g.h1, w: 1200, h: 630, eager: true, prio: true, sizes: '(max-width:767px) 100vw, 760px' })}<figcaption>${g.isCol && g.thumb_text?.place ? `배경 사진: 한국관광공사(공공누리 제1유형) — ${esc(g.thumb_text.place)}, 문구는 놀러가 편집` : `${AI_BADGE} 배경은 AI 생성 이미지, 문구는 놀러가 편집`}</figcaption></figure>`);
  if (g.lead) parts.push(`<p class="lead">${esc(g.lead)}</p>`);
  parts.push(coupangCta(g.isCol ? 'column_top' : 'guide_top'));
  for (const b of (g.blocks || [])) {
    if (b.h2) parts.push(`<h2>${esc(b.h2)}</h2>`);
    for (const t of (b.p || [])) parts.push(`<p>${esc(t)}</p>`);
    if (b.ul) parts.push(`<ul>${b.ul.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`);
    if (b.gallery) { const gp = ALL.find(p => p.name === b.gallery); const imgs = gp && gp.image_license === 'Type1' ? (gp.images || []).slice(0, 3) : []; if (imgs.length) parts.push(`<div class="g-gallery">${imgs.map((u, k) => `<figure>${pic(u, { alt: `${gp.name} 사진 ${k + 1}`, w: 400, h: 267, want: 480, sizes: '(max-width:767px) 50vw, 250px' })}</figure>`).join('')}<p class="note">사진: 한국관광공사(공공누리 제1유형) — ${esc(gp.name)}</p></div>`); }
    if (b.table) parts.push(`<div class="tbl-wrap"><table class="cmp"><thead><tr>${b.table[0].map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${b.table.slice(1).map(r => `<tr>${r.map((c, k) => k ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    if (b.places) {
      const ps = b.places.map(n => ALL.find(p => p.name === n)).filter(Boolean);
      if (ps.length) parts.push(`<div class="hscroll">${ps.map(p => pcCard(p)).join('')}</div>`);
      const miss = b.places.filter(n => !ALL.find(p => p.name === n));
      if (miss.length) console.log('guide place missing', g.url, miss.join(', '));
    }
    if (b.note) parts.push(`<p class="note">${esc(b.note)}</p>`);
    if (b.products && prod && !prodPlaced) { parts.push(prod); prodPlaced = true; }
  }
  if (prod && !prodPlaced) parts.push(prod);
  if ((g.links || []).length) parts.push(`<section class="sec"><div class="sec-hd"><h2>이어서 보기</h2></div><div class="chips">${g.links.map(l => `<a class="chip" href="${esc(l.href)}">${esc(l.title)}</a>`).join('')}</div></section>`);
  if ((g.sources || []).length) parts.push(`<section class="sec"><h2>출처와 확인일</h2><ul class="rel-list">${g.sources.map(s => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name)}${s.checked ? ` — 확인 ${esc(s.checked)}` : ''}</li>`).join('')}</ul></section>`);
  if ((g.faq || []).length) parts.push(faqBlock(g.faq));
  if (g.isCol) { const more = COLUMNS.filter(x => x.url !== g.url).slice(0, 3); if (more.length) parts.push(`<section class="sec">${secHd('다른 여행칼럼', '/columns', '칼럼 전체 보기')}${colGrid(more)}</section>`); }
  else { const key0 = g.url.split('/').pop().split('-')[0]; const more = [...GUIDES.filter(x => x.url !== g.url && ((g.region && x.region === g.region) || (g.city && x.city === g.city) || x.url.split('/').pop().split('-')[0] === key0)), ...GUIDES.filter(x => x.url !== g.url && g.cat && x.cat === g.cat)].filter((x, i, a) => a.indexOf(x) === i).slice(0, 6); if (more.length < 3) more.push(...GUIDES.filter(x => x.url !== g.url && !more.includes(x)).slice(0, 3 - more.length)); if (more.length) parts.push(`<section class="sec">${secHd('다른 여행 가이드', '/guides', '가이드 전체 보기')}<ul class="rel-list">${more.map(x => `<li><a href="${esc(x.url)}">${esc(x.h1)}</a></li>`).join('')}</ul></section>`); }
  const gBody = `<div class="wrap prose">${g.kicker ? `<p class="col-kicker"><a href="${SEC[1]}">${esc(SEC[0])}</a> · ${esc(g.kicker)}</p>` : g.cat ? `<p class="col-kicker"><a href="/guides">여행 가이드</a> · ${esc(g.cat)}</p>` : ''}<h1>${esc(g.h1)}</h1>${g.answer ? `<div class="answer-box" id="answer"><strong>핵심 답변</strong><p>${esc(g.answer)}</p><small>최종 확인 ${esc(g.updated || BUILD_DATE)}${(g.sources || []).length ? ` · 출처 ${g.sources.length}곳` : ''}</small></div>` : ''}${parts.join('')}<p class="muted">최종 확인 ${esc(g.updated || BUILD_DATE)}</p></div>`;
  const gCrumbs = [['홈', '/'], SEC, [g.h1, g.url]];
  write(g.url, layout({ title: `${g.title} | 놀러가`, ...(g.thumb ? { og: '/' + g.thumb } : {}), desc: g.desc || cut(g.lead || '', 150), canonical: g.url, body: gBody, crumbs: gCrumbs,
    ogType: 'article', jsonld: [{ ...articleLd(g.h1, g.desc || cut(g.lead || '', 150), g.url, g.thumb ? '/' + g.thumb : '', g.updated), ...(g.kw ? { keywords: [g.kw, ...(g.subkw || [])].join(', '), about: g.kw } : {}), ...((g.sources || []).some(x => x.url) ? { citation: g.sources.filter(x => x.url).map(x => ({ '@type': 'CreativeWork', name: x.name, url: x.url })) } : {}), ...(g.answer ? { abstract: g.answer, speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '.answer-box p'] } } : {}), inLanguage: 'ko-KR' }, ...((g.faq || []).length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: g.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : [])] }));
}
if (COLUMNS.length) {
  const cIndex = `<div class="wrap"><section class="sec"><h1>놀러가 여행칼럼</h1><p class="lead">요즘 여행 영상과 검색에서 많이 찾는 국내 핫플을 골라, 기간·요금·예약 방법을 공식 자료로 확인하고 근처 숙소까지 함께 정리해요.</p>${coupangCta('columns_top')}${colGrid(COLUMNS)}${coupangStrip('columns_prep')}</section><section class="sec"><p class="lead">시기·요금 중심 정리는 <a href="/guides">여행 가이드</a>, 지역별 장소는 <a href="/regions">전국 지역</a>에서 이어 볼 수 있어요.</p></section></div>`;
  write('/columns', layout({ title: '여행칼럼 - 요즘 뜨는 국내 핫플, 기간·예약·숙소 정리 | 놀러가', desc: '서울 크리스마스 마켓, 해운대 빛축제, 강릉 크리스마스 축제, 새해 해돋이, 겨울 한라산처럼 요즘 많이 찾는 여행 핫플을 공식 자료로 확인해 정리했어요.', canonical: '/columns', ...(COLUMNS[0].thumb ? { og: '/' + COLUMNS[0].thumb } : {}), body: cIndex, crumbs: [['홈', '/'], ['여행칼럼', '/columns']], jsonld: [crumbLd([['홈', '/'], ['여행칼럼', '/columns']]), { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: COLUMNS.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + c.url, name: c.h1 })) }] }));
}
if (GUIDES.length) {
  const gIndex = `<div class="wrap"><section class="sec"><h1>놀러가 여행 가이드</h1><p class="lead">주제별 가이드와 함께 <a href="/near-food">근처 맛집 지도</a> · <a href="/cctv">실시간 CCTV</a> · <a href="/transport">교통·패키지</a> · <a href="/coupon-guide">쿠폰 이용법</a> · <a href="/regions">전국 지역</a> · <a href="/overseas">해외·유럽 도시</a>도 바로 볼 수 있어요.</p>${coupangCta('guides_top')}<p class="lead">시기·요금·일정처럼 확인이 필요한 주제를 공식 자료로 대조해 정리했어요. 장소 정보는 한국관광공사 데이터를 씁니다.</p></section>${(() => { const ORDER = ['국내 숙소', '국내 코스', '국내 교통', '국내 기타', '해외 숙소', '해외 항공', '해외 투어', '통신', '여권·비자', '수하물', '환전']; const groups = {}; for (const g of GUIDES) (groups[g.cat || '시기·요금 가이드'] = groups[g.cat || '시기·요금 가이드'] || []).push(g); const keys = [...ORDER.filter(k => groups[k]), ...Object.keys(groups).filter(k => !ORDER.includes(k))]; return `<nav class="catnav-chips" aria-label="가이드 분류">${keys.map(k => `<a class="chip" href="#g-${encodeURIComponent(k)}">${esc(k)} <em>${groups[k].length}</em></a>`).join('')}</nav>` + keys.map(k => `<section class="sec" id="g-${encodeURIComponent(k)}">${secHd(`${esc(k)} ${groups[k].length}편`)}<div class="region-grid">${groups[k].map(g => `<a class="region-card" href="${esc(g.url)}"><div><strong>${esc(g.h1)}</strong><span>${esc(cut(g.answer || g.desc || g.lead || '', 80))}</span><em>${esc(g.updated || BUILD_DATE)} 확인</em></div></a>`).join('')}</div></section>`).join(''); })()}${coupangStrip('guides_prep')}${naverStrip('guides_naver')}</div>`;
  write('/guides', layout({ title: '여행 가이드 - 시기·요금·일정 공식 자료 정리 | 놀러가', desc: '제주 동백꽃 시기, 수도권 글램핑 요금, 2027 겨울 축제처럼 시기와 요금이 중요한 주제를 공식 자료로 확인해 정리했어요.', canonical: '/guides', body: gIndex, crumbs: [['홈', '/'], ['여행 가이드', '/guides']], jsonld: [crumbLd([['홈', '/'], ['여행 가이드', '/guides']])] }));
}

// ---------- 검색 인덱스 ----------
// 검색 결과(/search?q=)는 워커가 search-data.json 을 한 번만 읽어 메모리에 두고 서버에서 그린다.
// search-index.json 은 헤더 검색 드롭다운(site.js)용으로 사진 없이 가볍게 둔다.
const aliasR = slug => (ALIAS.regions || {})[slug] || '';
const aliasC = slug => (ALIAS.categories || {})[slug] || '';
// 카드 사진: 자체 WebP 변형이 있으면 480px, 없으면 공사 원본
const thumbOf = u => { const v = vOf(u); if (v && v.b) { const f = `${v.b}-480.webp`.replace(/^\//, ''); if (exists(path.join(OUT, f))) return '/' + f; } return httpsU(u); };
const SEARCH_ENTRIES = [
  ...active.map(r => (hasPlaces(r.slug)
    ? { t: `${r.name} 가볼만한곳`, u: `/${r.slug}`, k: '지역', r: r.name, n: (PLACES[r.slug] || []).length, a: aliasR(r.slug) }
    : { t: `${r.name} 숙소·호텔`, u: `/${r.slug}`, k: '지역', r: r.name, n: realStays(r.slug).length, a: aliasR(r.slug) })),
  ...PAGES.map(p => ({ t: fill(p.cat.kw, p.region), u: `/${p.region.slug}/${p.cat.slug}`, k: '가이드', r: p.region.name, n: p.places.length,
    a: [aliasC(p.cat.slug), ...(p.cat.subs || []).slice(0, 2).map(s => fill(s, p.region))].filter(Boolean).join(' ') })),
  ...OVERSEAS.map(c => ({ t: `${c.name} 가볼만한곳`, u: `/overseas/${c.slug}`, k: '해외', r: c.country, n: (c.places || []).length,
    a: [(ALIAS.overseas || {})[c.slug] || '', c.name_local || ''].filter(Boolean).join(' ') })),
  ...GUIDES.map(g => ({ t: g.h1, u: g.url, k: '가이드', r: '', n: 0, a: g.keywords || '' })),
  // 제휴 숙소(여기어때·야놀자): 예약 링크 대신 지역 허브의 숙소 섹션으로 보낸다
  ...(() => { const seen = new Set(); return LODGING.filter(l => !isGenericStay(l)).filter(l => { const k = l.region + '|' + l.title; if (seen.has(k)) return false; seen.add(k); return true; })
    .map(l => ({ t: l.title, u: `/${l.region}#stay`, k: '숙소', r: (REGIONS.find(x => x.slug === l.region) || {}).name || '', a: aliasR(l.region) })); })(),
  ...ALL.map(p => ({ t: p.name, u: placeUrl(p), k: typeKo(p), r: p.region_name, d: dong(p),
    a: [...new Set(p.tags.map(t => catBy[t] && catBy[t].name).filter(Boolean))].join(' '), i: thumbOf(p.images[0]) })),
];
fs.writeFileSync(path.join(OUT, 'search-index.json'), JSON.stringify(SEARCH_ENTRIES.map(({ i, a, ...e }) => e)));
fs.writeFileSync(path.join(OUT, 'search-data.json'), JSON.stringify(SEARCH_ENTRIES));
// 검색 결과 페이지의 틀(헤더·푸터)은 빌드 때 한 번 만들고 워커가 결과만 끼워 넣는다(레이아웃을 워커에 복사하지 않음)
{
  const popularSit = ['rainy-day', 'kids', 'free-parking', 'pet', 'indoor-date', 'half-day-course', 'easy-parking-cafe', 'breakfast', 'nature-walk', 'night-view', 'free-admission', 'food']
    .filter(s => PAGES.some(p => p.cat.slug === s))
    .map(s => { const c = catBy[s] || HALF; const r = active.find(x => pageOf(x.slug, s)) || active[0]; return { n: c.name, icon: c.icon, u: `/${r.slug}/${s}` }; }).slice(0, 12);
  const shellHtml = layout({ title: '__Q__검색 결과 | 놀러가', desc: '놀러가에서 지역·상황 가이드와 장소를 검색한 결과예요. 검색 결과 페이지는 검색엔진에 색인하지 않아요.', canonical: '/search', noindex: true, body: '<!--SEARCH-->', crumbs: [['홈', '/'], ['검색', '/search']], bodyClass: 'pg-search' });
  const [head, foot] = shellHtml.split('<!--SEARCH-->');
  fs.writeFileSync(path.join(OUT, 'search-shell.json'), JSON.stringify({ head, foot, regions: active.map(r => ({ n: r.name, u: `/${r.slug}` })), sits: popularSit }));
}

// ---------- 내 근처 숙소 데이터 ----------
{
  const stays = ALL.filter(p => p.type === 'stay' && p.lat && p.lng).map(p => {
    const r = REGIONS.find(x => x.slug === p.region_slug) || {};
    const m = matchStayFor(p, r);
    return { n: p.name, r: p.region_name, rs: p.region_slug, lat: p.lat, lng: p.lng, u: placeUrl(p), aff: m ? m.affiliate_url : '', img: (p.images || [])[0] || '' };
  });
  const cities = active.filter(r => (PLACES[r.slug] || []).length).map(r => {
    const ps = (PLACES[r.slug] || []).filter(p => p.lat && p.lng);
    const lat = ps.reduce((a, p) => a + p.lat, 0) / (ps.length || 1);
    const lng = ps.reduce((a, p) => a + p.lng, 0) / (ps.length || 1);
    const lod = lodgingFor(r.slug, 4).picked.map(l => ({ n: l.title, aff: l.affiliate_url }));
    return { n: r.name, rs: r.slug, lat, lng, lod };
  });
  const foodCat = p => { if (p.is_cafe) return '카페'; const t = `${p.name} ${p.menu || ''} ${p.menu_more || ''}`;
    if (/중식|짜장|짬뽕|탕수육|마라|훠궈|딤섬|중국집|반점/.test(t)) return '중식';
    if (/일식|초밥|스시|라멘|돈카츠|돈까스|우동|사시미|이자카야|텐동|규동/.test(t)) return '일식';
    if (/양식|파스타|피자|스테이크|버거|브런치|이탈리|프렌치|멕시칸|타코|리조또/.test(t)) return '양식';
    if (/한식|국밥|찌개|갈비|삼겹|불고기|냉면|막국수|칼국수|순두부|백반|한정식|산채|생선구이|곱창|족발|보쌈|닭갈비|해장국|설렁탕|곰탕|비빔밥|떡갈비|수제비|청국장|된장|김치/.test(t)) return '한식';
    return ''; };
  const foods = ALL.filter(p => p.type === 'restaurant' && p.lat && p.lng).map(p => ({ n: p.name, r: p.region_name, rs: p.region_slug, lat: p.lat, lng: p.lng, u: placeUrl(p), cafe: !!p.is_cafe, cat: foodCat(p) }));
  const geoCat = f => { const c = (f.cats || []).join(' '); if (/cafe/.test(c)) return '카페'; if (/chinese/.test(c)) return '중식'; if (/japanese|sushi|ramen/.test(c)) return '일식'; if (/italian|pizza|burger|french|mexican|steak/.test(c)) return '양식'; if (/korean/.test(c)) return '한식'; return foodCat({ name: f.n, menu: '', menu_more: '', is_cafe: /cafe/.test(c) }); };
  for (const r of GEO_REGIONS) {
    cities.push({ n: r.name, rs: r.slug, lat: r.lat, lng: r.lng, lod: [] });
    for (const f of r.foods || []) foods.push({ n: f.n, r: r.name, rs: r.slug, lat: f.lat, lng: f.lng, u: `/${r.slug}#foods`, cafe: /cafe/.test((f.cats || []).join(' ')), cat: geoCat(f) });
  }
  fs.writeFileSync(path.join(OUT, 'nearby.json'), JSON.stringify({ stays, cities, foods }));
}

// ---------- 동반자·상황 테마 ----------
{
  const themeCard = ([slug, name, icon, desc]) => `<a class="region-card" href="/theme/${slug}"><div><strong>${icon} ${name}</strong><span>${desc}</span><em>지역별 장소 보기 ›</em></div></a>`;
  write('/themes', layout({ title: '동반자별 여행 테마 - 가족·연인·부모님·애견동반 | 놀러가', desc: '가족여행, 연인 데이트, 부모님 효도여행, 애견동반, 혼자 여행까지 동반자별로 지역 장소를 골라 드려요.', canonical: '/themes', crumbs: [['홈', '/'], ['여행 테마', '/themes']], body: `<div class="wrap"><section class="sec"><h1>누구와 가세요?</h1><p class="lead">동반자와 상황에 맞는 장소를 지역별로 골라 드려요. 비 올 때, 무료주차, 실시간 CCTV까지 함께 확인하세요.</p></section>${coupangCta('themes_top')}<div class="region-grid">${THEMES.map(themeCard).join('')}</div>${prepSection()}</div>` }));
  for (const [slug, name, icon, desc, pred] of THEMES) {
    const places = ALL.filter(pred).sort((a, b) => score(b) - score(a));
    const byRegion = active.map(r => [r, places.filter(p => p.region_slug === r.slug)]).filter(([, l]) => l.length);
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">${icon} 여행 테마</p><h1>${name} 가볼만한곳, 어디가 좋을까?</h1><p class="lead">${desc}. 전국 ${places.length}곳을 지역별로 정리했어요. 숙소 할인 가격과 결제혜택도 함께 확인하세요.</p><div class="drawer-grid">${byRegion.map(([r, l]) => `<a href="#${r.slug}">${esc(r.name)} ${l.length}곳</a>`).join('')}</div></section>
${coupangStrip('theme_prep')}
${byRegion.map(([r, l]) => `<section class="sec" id="${r.slug}">${secHd(`${esc(r.name)} ${name}`, `/${r.slug}`, '지역 전체 보기')}<div class="grid4">${l.slice(0, 8).map(p => pcCard(p)).join('')}</div>${lodgingRow(r, 'theme_' + slug, 4)}</section>`).join('')}
<section class="sec">${secHd('다른 테마도 볼까요?')}<div class="region-grid">${THEMES.filter(t => t[0] !== slug).map(themeCard).join('')}</div></section></div>`;
    write(`/theme/${slug}`, layout({ title: `${name} 가볼만한곳 - 지역별 추천 장소·숙소 할인 | 놀러가`, desc: cut(`${name}에 맞는 장소를 지역별로 정리했어요. ${desc}. 숙소 할인 가격과 실시간 CCTV, 근처 맛집까지 한 번에 확인하세요.`, 155), canonical: `/theme/${slug}`, crumbs: [['홈', '/'], ['여행 테마', '/themes'], [name, `/theme/${slug}`]], body, bodyClass: 'pg-hub' }));
  }
}

// ---------- 블로그 롱테일 글 ----------
{
  const combos = [
    ['gangneung', 'rainy-day', 'family', '강릉 비 오는 날 아이와 가볼만한 실내 장소'],
    ['sokcho', 'pet', 'pet', '속초 애견동반 카페와 산책 코스'],
    ['busan', 'night-view', 'couple', '부산 연인 데이트 야경 명소'],
    ['jeju', 'kids', 'family', '제주 아이와 가볼만한곳 가족여행 코스'],
    ['gyeongju', 'nature-walk', 'parents', '경주 부모님 효도여행 산책 코스'],
    ['yeosu', null, 'anniversary', '여수 기념일 여행 숙소 어디에 묵을까'],
    ['seoul', 'indoor-date', 'couple', '서울 비 오는 날 실내 데이트 장소'],
    ['incheon', 'free-parking', 'family', '인천 무료주차 가볼만한곳'],
    ['suwon', null, 'parents', '수원 부모님 모시고 화성행궁 나들이'],
    ['jeonju', null, 'friends', '전주 친구끼리 한옥마을 맛집 코스'],
  ];
  const posts = [];
  for (const [rs, cs, ts, title] of combos) {
    const r = active.find(x => x.slug === rs); if (!r) continue;
    const theme = THEMES.find(t => t[0] === ts);
    let places = (PLACES[rs] || []).filter(p => (!cs || p.tags.includes(cs)) && (!theme || theme[4](p)));
    if (places.length < 3) places = (PLACES[rs] || []).filter(p => !cs || p.tags.includes(cs));
    if (places.length < 3) places = (PLACES[rs] || []).slice(0, 8);
    places = places.sort((a, b) => score(b) - score(a)).slice(0, 8);
    const slug = `${rs}-${cs || ts}-guide`;
    const body = `<div class="wrap"><article class="sec"><p class="eyebrow">${esc(r.name)} 여행 블로그</p><h1>${esc(title)}</h1><p class="lead">${esc(title)}를 찾고 있다면, 실제 장소 데이터로 고른 ${places.length}곳부터 확인해 보세요. 운영시간·주차·휴무는 각 장소 페이지에서 최신 정보로 이어집니다.</p>
${coupangCta('blog_top')}
<h2>추천 장소 ${places.length}곳</h2><div class="grid4">${places.map(p => pcCard(p)).join('')}</div>
<h2>숙소와 쿠폰까지 한 번에</h2><p>${esc(r.name)} 숙소는 권역과 할인 가격을 함께 비교하는 게 좋아요. <a href="/${r.slug}#stay">${esc(r.name)} 숙소 할인 가격보기</a>, <a href="/coupon-guide">쿠폰 이용법</a>, <a href="/theme/${ts}">${esc(theme ? theme[1] : '')} 테마 전체 보기</a>로 이어서 확인하세요.</p>
${coupangStrip('blog_prep')}
${lodgingRow(r, 'blog_' + slug, 4)}
<h2>출발 전에 체크</h2><ul><li><a href="/cctv">실시간 CCTV로 날씨 확인</a></li><li><a href="/near-food">근처 맛집 지도</a></li><li><a href="/${r.slug}">${esc(r.name)} 전체 가볼만한곳</a>${cs ? ` · <a href="/${r.slug}/${cs}">${esc(r.name)} 상황별 목록</a>` : ''}</li></ul>
<p class="note">장소 정보 출처: 한국관광공사 TourAPI 공공데이터. 방문 전 운영시간과 요금을 확인하세요.</p></article></div>`;
    write(`/blog/${slug}`, layout({ title: `${title} | 놀러가 블로그`, desc: cut(`${title} 추천 장소 ${places.length}곳과 숙소 할인, 쿠폰 이용법까지 정리했어요.`, 155), canonical: `/blog/${slug}`, crumbs: [['홈', '/'], ['블로그', '/blog'], [title, `/blog/${slug}`]], body, og: imgOr(`img/hero/${r.slug}.jpg`, '/img/og/default.jpg'), ogType: 'article', jsonld: [articleLd(title, cut(`${title} 추천 장소 ${places.length}곳과 숙소 할인, 쿠폰 이용법까지 정리했어요.`, 155), `/blog/${slug}`, imgOr(`img/hero/${r.slug}.jpg`, '/img/og/default.jpg'))], bodyClass: 'pg-hub' }));
    posts.push([slug, title, r.name]);
  }
  const hotelCombos = [
    ['gangneung', '강릉 가성비 호텔 추천'],
    ['yeosu', '여수 오션뷰 숙소 추천'],
    ['busan', '부산 아이와 가기 좋은 호텔'],
    ['jeju', '제주 가성비 호텔 추천'],
    ['sokcho', '속초 바다 근처 숙소 추천'],
    ['gyeongju', '경주 한옥·감성 숙소 추천'],
    ['seoul', '서울 가성비 호텔 추천'],
    ['jeonju', '전주 한옥마을 숙소 추천'],
    ['incheon', '인천 공항·바다 숙소 추천'],
    ['suwon', '수원 행궁동 숙소 추천'],
  ];
  for (const [rs, title] of hotelCombos) {
    const r = active.find(x => x.slug === rs); if (!r) continue;
    const stays = realStays(rs).slice(0, 10);
    const slug = `${rs}-hotel-guide`;
    const body = `<div class="wrap"><article class="sec"><p class="eyebrow">${esc(r.name)} 숙소 블로그</p><h1>${esc(title)}</h1><p class="lead">${esc(title)}를 검색했다면, 실제 숙소 ${stays.length}곳을 사진·등급·위치로 먼저 비교해 보세요. 가격은 날짜와 쿠폰에 따라 달라져서, 할인 가격보기에서 플랫폼 최종 가격과 생생리뷰를 확인하는 방식이 정확해요. (${BUILD_DATE} 확인)</p>
${coupangCta('blog_hotel_top')}
<div class="stay-grid">${stays.map(l => stayCard(l, r, 'blog_hotel')).join('')}</div>
${coupangStrip('blog_hotel_prep')}
<h2>숙소 비교표 — 이런 분께 추천 / 아쉬운 점</h2>${stayCompareTable(r, stays, 'blog_hotel_cmp')}${platformBar(r, null, 'blog_hotel')}${benefitBar(r)}<p class="disc">${DISCLOSURE}</p>
${tourSection(r, 'blog_tour')}
<h2>고르기 전에 체크</h2><ul><li>쿠폰 적용 후 최종 가격과 무료 취소 기한을 함께 비교하세요. <a href="/coupon-guide">쿠폰 이용법</a></li><li><a href="/${r.slug}#stay">${esc(r.name)} 숙소 전체 보기</a> · <a href="/near-food">근처 맛집 지도</a> · <a href="/cctv">실시간 CCTV</a></li></ul></article></div>`;
    write(`/blog/${slug}`, layout({ title: `${title} - 할인 가격·리뷰 확인 | 놀러가 블로그`, desc: cut(`${title} 실제 숙소 ${stays.length}곳 비교와 할인 가격보기, 결제혜택 모음을 정리했어요.`, 155), canonical: `/blog/${slug}`, crumbs: [['홈', '/'], ['블로그', '/blog'], [title, `/blog/${slug}`]], body, og: imgOr(`img/hero/${r.slug}.jpg`, '/img/og/default.jpg'), ogType: 'article', jsonld: [articleLd(title, cut(`${title} 실제 숙소 ${stays.length}곳 비교와 할인 가격보기, 결제혜택 모음을 정리했어요.`, 155), `/blog/${slug}`, imgOr(`img/hero/${r.slug}.jpg`, '/img/og/default.jpg'))], bodyClass: 'pg-hub' }));
    posts.push([slug, title, r.name]);
  }

  const prepPosts = [
    ['japan-travel-prep', '일본 여행 준비물 체크리스트', '일본', '일본은 전압과 교통, 현금 사용에서 한국과 다른 점이 많아 출발 전에 챙기면 현지에서 헤매지 않아요.', ['여권·항공권·숙소 예약 확인', '일본 전압(100V)에 맞는 멀티어댑터와 충전기', '교통카드·eSIM 또는 로밍 준비', '현금 소액과 해외 결제 카드(해외 사용 설정 확인)', '상비약과 개인 처방약(영문 처방전 사본 권장)', '보조배터리(기내 반입 규정 확인)'], [['돈과 결제', '카드 결제가 되는 곳이 늘었지만 작은 가게와 교통에서는 현금이 편할 때가 있어요. 카드 해외 사용 여부와 수수료는 카드사에 미리 확인하세요.'], ['교통', '도시마다 교통패스가 달라 일정에 맞는 패스인지 공식 안내로 비교하세요. 공항에서 숙소까지 이동 방법도 미리 정해 두면 좋아요.']]],
    ['southeast-asia-travel-prep', '동남아 여행 준비물 체크리스트', '동남아', '동남아는 덥고 습한 날씨와 소나기, 모기 대책이 핵심이에요.', ['통풍 잘되는 옷과 얇은 겉옷(실내 냉방 대비)', '자외선 차단제·모자·선글라스', '모기 기피제와 물린 뒤 바르는 약', '우산 또는 우비(소나기 대비)', '방수팩(물놀이·보트 투어)', '상비약(지사제·해열제 등)과 손 소독제'], [['날씨와 건강', '우기에는 일정이 바뀔 수 있어 실내 대안을 함께 준비하세요. 물과 음식은 위생 상태를 확인하고, 예방접종 필요 여부는 질병관리청 해외여행 건강정보로 확인하세요.'], ['입국 준비', '나라마다 무비자 기간과 입국 신고 방식이 달라 외교부 해외안전여행에서 최신 조건을 확인하세요.']]],
    ['europe-travel-prep', '유럽 여행 준비물 체크리스트', '유럽', '유럽은 긴 비행과 도보 이동, 소매치기 예방, 전압 확인이 중요해요.', ['여권 유효기간과 입국 조건 확인', '멀티어댑터(나라별 콘센트 모양 확인)', '몸에 붙이는 크로스백·도난 방지 파우치', '오래 걸어도 편한 신발', 'eSIM·로밍과 오프라인 지도 저장', '여행보험 가입 여부와 보장 확인'], [['안전', '관광지와 대중교통에서는 가방을 몸 앞쪽으로 메고, 여권 사본은 따로 보관하세요. 외교부 해외안전여행의 국가별 안전정보를 출발 전에 확인하세요.'], ['돈과 교통', '현금보다 카드가 편한 나라가 많지만 소액 현금을 준비하면 좋아요. 도시 교통권은 공식 안내로 종류와 유효기간을 비교하세요.']]],
    ['baby-travel-prep', '아기와 여행 준비물 체크리스트', '아기 동반', '아기와 여행은 짐이 많을수록 일정이 편해져요. 기내·차 안에서 바로 쓸 것과 숙소에서 쓸 것을 나눠 챙기세요.', ['기저귀·물티슈·여벌 옷(기내 가방에 따로)', '분유·이유식과 뜨거운 물 준비 방법 확인', '아기띠와 접이식 유모차(항공사 규정 확인)', '체온계와 상비약(소아과 상담 후)', '수면 용품(익숙한 담요·인형)', '숙소 아기 침대·욕조 제공 여부 사전 확인'], [['이동 팁', '비행 시간은 아기 수면 시간과 맞추면 편하고, 이착륙 때 수유나 쪽쪽이가 귀 압력 완화에 도움이 될 수 있어요.'], ['숙소 고르기', '엘리베이터, 욕조, 세탁 가능 여부를 예약 전에 확인하세요. 아기 동반 숙소는 리뷰에서 방음과 침대 상태를 함께 보세요.']]],
    ['winter-travel-prep', '겨울 여행 준비물 체크리스트', '겨울', '겨울 여행은 보온과 미끄럼 방지, 건조 대책이 핵심이에요.', ['방한 외투·장갑·목도리·모자', '핫팩과 보온 양말', '미끄럼 방지 신발(눈길·빙판)', '보습제·립밤(건조한 실내외)', '스키·온천 일정이면 수영복과 방수팩', '차량 이동 시 스노체인·월동 장비 확인'], [['날씨 확인', '출발 전 기상청 예보와 실시간 CCTV로 눈·바다 상태를 확인하면 일정 조정이 쉬워요.'], ['숙소', '난방 방식과 온천·사우나 유무, 주차장 제설 여부를 예약 전에 확인하세요.']]],
    ['overseas-travel-checklist', '해외여행 체크리스트 — 출발 전 한 번에 점검', '해외여행', '해외여행 준비는 서류, 돈, 통신, 건강 네 가지를 나눠 점검하면 빠뜨리지 않아요.', ['여권 유효기간(나라별 요구 기간 확인)', '비자·입국 신고·세관 규정 확인', '항공권·숙소·투어 예약 바우처 저장', '해외 결제 카드 설정과 소액 현금', 'eSIM·로밍과 충전기·어댑터', '여행보험과 비상 연락처 메모'], [['공식 정보 확인', '입국 조건과 안전정보는 외교부 해외안전여행(0404.go.kr)에서, 건강 정보는 질병관리청에서 최신 기준으로 확인하세요.'], ['짐 싸기', '귀중품과 상비약, 여벌 옷 한 벌은 기내 가방에 넣으면 수하물 지연에도 대응할 수 있어요.']]],
    ['travel-insurance-guide', '여행보험 가입 전 꼭 확인할 것 — 보장 비교 포인트', '여행보험', '여행보험은 특정 상품을 고르기 전에, 내 여행에 어떤 위험이 있는지부터 정리하는 게 순서예요. 이 글은 상품 추천이 아니라 비교 포인트 안내예요.', ['의료비 보장 한도와 자기부담금', '휴대품 도난·파손 보장 범위와 제외 품목', '항공 지연·결항, 여행 취소 보장 조건', '레저·스포츠 활동 보장 여부(스키·다이빙 등)', '가입 시점 제한(출발 전 가입 필요 여부)', '청구 방법과 필요 서류(진단서·영수증 등)'], [['왜 필요한가', '해외 의료비는 국내보다 비쌀 수 있고, 도난이나 항공 지연 같은 변수도 생겨요. 카드 부가 혜택만으로 충분한지 보장 한도를 직접 비교해 보세요.'], ['비교할 때 주의', '가격만 보지 말고 보장 한도와 제외 조건을 함께 보세요. 보험료와 보장 내용은 상품·조건마다 달라 각 보험사 공식 안내와 약관에서 최종 확인하세요. 금융감독원 금융소비자 정보포털에서도 보험 관련 안내를 확인할 수 있어요.']]],
    ['travel-insurance-by-country', '국가별 여행보험 유의사항 — 일본·동남아·유럽', '여행보험', '나라마다 의료 환경과 활동 종류가 달라 보험에서 확인할 포인트도 달라요.', ['일본: 지진 등 자연재해 관련 보장 범위 확인', '동남아: 수상 레저·오토바이 이용 시 보장 여부 확인', '유럽: 도난 보장 한도와 의료비 한도 확인', '미국 등 의료비 비싼 나라: 의료비 한도 넉넉히 비교', '장기 여행: 가입 가능 기간과 연장 조건 확인', '지병이 있으면 고지 의무와 보장 제외 확인'], [['공식 확인 안내', '국가별 안전정보와 의료 환경은 외교부 해외안전여행에서 확인하고, 보험 상품의 실제 보장은 약관 기준으로 판단하세요. 특정 상품 추천이나 가격은 이 글에서 다루지 않아요.']]],
  ];
  for (const [slug, title, rn, intro, checks, sections] of prepPosts) {
    const body = `<div class="wrap"><article class="sec"><p class="eyebrow">${esc(rn)} 여행 준비 블로그</p><h1>${esc(title)}</h1><p class="lead">${esc(intro)}</p>
${coupangCta('blog_prep_top')}
<h2>체크리스트</h2><ul>${checks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
${sections.map(([h, t]) => `<h2>${esc(h)}</h2><p>${esc(t)}</p>`).join('')}
<h2>준비물 상품도 함께 보기</h2><p>보조배터리·손선풍기 같은 여행 준비물은 아래 카드에서 특가와 리뷰를 확인하세요. 숙소 할인쿠폰은 <a href="/coupon-guide">쿠폰 이용법</a>, 나라별 도시는 <a href="/overseas">해외 나라별 여행</a>에서 이어서 볼 수 있어요.</p>
${prepSection()}
<p class="note">입국 조건·안전정보는 외교부 해외안전여행(0404.go.kr) 등 공식 안내에서 출발 전에 최신 기준으로 확인하세요.</p></article></div>`;
    write(`/blog/${slug}`, layout({ title: `${title} | 놀러가 블로그`, desc: cut(`${title} — ${intro}`, 155), canonical: `/blog/${slug}`, crumbs: [['홈', '/'], ['블로그', '/blog'], [title, `/blog/${slug}`]], body, og: '/img/og/default.jpg', ogType: 'article', jsonld: [articleLd(title, cut(`${title} — ${intro}`, 155), `/blog/${slug}`, '/img/og/default.jpg')], bodyClass: 'pg-hub' }));
    posts.push([slug, title, rn]);
  }
  write('/blog', layout({ title: '여행 블로그 - 지역·상황·동반자 세부 키워드 가이드 | 놀러가', desc: '지역과 상황, 동반자 조합으로 찾는 여행 질문에 실제 장소 데이터로 답하는 놀러가 블로그예요.', canonical: '/blog', crumbs: [['홈', '/'], ['블로그', '/blog']], body: `<div class="wrap"><section class="sec"><h1>놀러가 여행 블로그</h1><p class="lead">지역+상황+동반자 조합 질문에 실제 장소로 답해요. 요즘 핫플은 <a href="/columns">여행칼럼</a>, 시기·요금 정리는 <a href="/guides">여행 가이드</a>, 동반자별 장소는 <a href="/themes">여행 테마</a>에서 이어 볼 수 있어요.</p></section>${coupangStrip('blog_hub_prep')}<div class="region-grid">${posts.map(([slug, title, rn]) => `<a class="region-card" href="/blog/${slug}"><div><strong>${esc(title)}</strong><span>${esc(rn)} · 장소·숙소·쿠폰 연결</span><em>글 읽기 ›</em></div></a>`).join('')}</div></div>` }));
  globalThis.__BLOG_POSTS = posts;
}

// ---------- 상황별 조건 정보 허브 ----------
{
  const niches = [
    ['free-parking', '무료주차 되는 곳', '🅿️'], ['rainy-day', '비 올 때 실내', '☔'], ['pet', '반려견 동반 가능', '🐶'],
    ['kids-chair', '아기의자 있는 식당', '🍼'], ['free-admission', '무료 입장 명소', '🎟️'], ['easy-parking-cafe', '주차 편한 카페', '☕'],
    ['breakfast', '아침 일찍 여는 곳', '🌅'], ['night-view', '야경 명소', '🌙'],
  ];
  const body = `<div class="wrap"><section class="sec"><h1>여행에서 막히는 조건, 한눈에</h1><p class="lead">무료주차, 비 올 때 실내, 반려견 동반, 아기의자처럼 실제 여행에서 막히는 조건만 모아 지역별로 정리했어요.</p></section>
${coupangCta('niche_top')}
${niches.map(([cs, name, icon]) => `<section class="sec">${secHd(`${icon} ${name}`)}<div class="drawer-grid">${active.filter(r => pageOf(r.slug, cs)).map(r => `<a href="/${r.slug}/${cs}">${esc(r.name)} ${pageOf(r.slug, cs).places.length}곳</a>`).join('')}</div></section>`).join('')}
<section class="sec">${secHd('실시간·공식 정보 바로가기')}<div class="off-cards">
<article class="off-card"><h3>📹 실시간 CCTV</h3><p>해변·바다 날씨를 지금 바로 확인</p><p class="off-src"><a href="/cctv">CCTV 보기 ›</a></p></article>
<article class="off-card"><h3>🌊 물때·조석 정보</h3><p>국립해양조사원 공식 조석 예보</p><p class="off-src"><a href="https://www.khoa.go.kr/oceangrid/khoa/tide/predict.do" target="_blank" rel="noopener">공식 페이지 ↗</a></p></article>
<article class="off-card"><h3>🌅 일출·일몰</h3><p>한국천문연구원 생활천문관</p><p class="off-src"><a href="https://astro.kasi.re.kr/life/pageView/6" target="_blank" rel="noopener">공식 페이지 ↗</a></p></article>
<article class="off-card"><h3>🎪 축제 일정</h3><p>한국관광공사 대한민국 구석구석 축제</p><p class="off-src"><a href="https://korean.visitkorea.or.kr/kfes/list/festivalList.do" target="_blank" rel="noopener">공식 페이지 ↗</a></p></article>
<article class="off-card"><h3>🎟️ 지역 쿠폰·카드 혜택</h3><p>숙소 할인쿠폰과 결제혜택 모아보기</p><p class="off-src"><a href="/coupon-guide">쿠폰 이용법 ›</a></p></article>
<article class="off-card"><h3>🍽️ 근처 맛집 지도</h3><p>현재 위치·지역명 검색, 한식·중식·일식 필터</p><p class="off-src"><a href="/near-food">맛집 지도 ›</a></p></article>
</div><p class="note">조식 시간·새벽 체크인 같은 숙소별 조건은 예약 플랫폼 상세에서 최종 확인하세요. 놀러가는 확인되지 않은 조건을 단정하지 않아요.</p></section>${coupangStrip('niche_prep')}</div>`;
  write('/niche', layout({ title: '상황별 여행 정보 - 무료주차·실내·애견동반·물때·축제 | 놀러가', desc: '무료주차, 비 올 때 실내, 반려견 동반, 아기의자, 물때와 일출, 축제 일정까지 지역별로 모아 드려요.', canonical: '/niche', crumbs: [['홈', '/'], ['상황별 정보', '/niche']], body }));
}

// ---------- Geoapify 확장 지역·유럽 도시 (정적 데이터, 출처 표기) ----------
{
  const poiCard = (x, regionName, href = '') => `<article class="off-card"><h3>${href ? `<a href="${href}">${esc(x.n)}</a>` : esc(x.n)}</h3><p>${esc(x.addr || regionName)}</p><p class="off-src">${href ? `<a href="${href}">소개·근처 숙소 보기 ›</a>` : ''}<a href="https://map.kakao.com/link/search/${encodeURIComponent(regionName + ' ' + x.n)}" target="_blank" rel="noopener">카카오맵에서 보기 ↗</a><a href="https://map.naver.com/p/search/${encodeURIComponent(regionName + ' ' + x.n)}" target="_blank" rel="noopener">네이버지도 ↗</a></p></article>`;
  const kmTxt = d => d < 1 ? Math.round(d * 1000) + 'm' : d.toFixed(1) + 'km';
  // 확장 지역·유럽 명소/맛집 소개 페이지: 소개 + 거리순 근처 숙소
  const geoPlacePage = ({ base, region, x, kind, stays, siblings, sibBase, crumbs }) => {
    const stayList = (stays && stays.length ? stays : (STAY_POIS[region.slug] || {}).stays) || [];
    const nearStays = stayList.map(st => [st, dist(x, st)]).sort((a, b) => a[1] - b[1]).slice(0, 6);
    const nearSibs = (siblings || []).map((y, j) => [y, j, dist(x, y)]).filter(([y]) => y !== x).sort((a, b) => a[2] - b[2]).slice(0, 6);
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">${esc(region.province || region.country || '')} · ${esc(region.name)} · ${kind}</p><h1>${esc(x.n)}</h1><p class="lead">${x.o ? `현지 표기: ${esc(x.o)}${x.addr ? ` · 주소: ${esc(x.addr.startsWith(x.o + ', ') ? x.addr.slice(x.o.length + 2) : x.addr)}` : ''}` : esc(x.addr || region.name)}</p>
<p class="food-actions"><a class="food-ext" href="https://map.kakao.com/link/search/${encodeURIComponent(region.name + ' ' + (x.o || x.n))}" target="_blank" rel="noopener">카카오맵에서 보기 ↗</a><a class="food-ext" href="https://map.naver.com/p/search/${encodeURIComponent(region.name + ' ' + (x.o || x.n))}" target="_blank" rel="noopener">네이버지도 ↗</a><a class="food-ext" href="${base}">${esc(region.name)} 전체 보기 ›</a></p>
<p class="note">장소 데이터 출처: Geoapify Places (OpenStreetMap contributors), 2026-12-14 확인. 영업시간·요금은 방문 전에 확인하세요.</p></section>
${coupangCta('geo_place_top')}
<section class="sec" id="stay">${secHd(`${esc(x.n)} 근처 숙소, 어디에 묵을까?`)}${poiStayCards(region, nearStays.map(([st]) => st), [regionImg(region.slug), '/img/situ/stay.jpg'], st => dist(x, st))}${platformBar(region, null, 'geo_place_stay')}${benefitBar(region)}<p class="disc">${DISCLOSURE}</p></section>
${prepSection()}
${nearSibs.length ? `<section class="sec">${secHd(`${esc(region.name)} 다른 ${kind}`)}<div class="off-cards">${nearSibs.map(([y, j, d]) => poiCard(y, region.name, `${sibBase}-${j + 1}`)).join('')}</div></section>` : ''}</div>`;
    return body;
  };
  for (const r of GEO_REGIONS) {
    if (active.some(a => a.slug === r.slug)) continue;
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">${esc(r.province)}</p><h1>${esc(r.name)} 가볼만한곳</h1><p class="lead">${esc(r.name)} 명소 ${(r.sights || []).length}곳, 맛집·카페 ${(r.foods || []).length}곳, 숙소 ${(r.stays || []).length}곳을 지도 데이터로 정리했어요. 숙소 할인 가격과 리뷰는 예약 플랫폼에서 바로 확인할 수 있어요.</p><p class="food-actions"><a class="food-ext" href="/near-food">🍽 근처 맛집 지도 ›</a></p></section>
${coupangCta('geo_top')}
<section class="sec" id="sights">${secHd(`${esc(r.name)} 대표 명소`)}<div class="off-cards">${(r.sights || []).map((x, i) => poiCard(x, r.name, `/${r.slug}/sight-${i + 1}`)).join('') || '<p>명소 데이터를 준비 중이에요.</p>'}</div></section>
<section class="sec" id="foods">${secHd(`${esc(r.name)} 맛집·카페`)}<div class="off-cards">${(r.foods || []).slice(0, 12).map((x, i) => poiCard(x, r.name, `/${r.slug}/food-${i + 1}`)).join('')}</div></section>
<section class="sec" id="stay">${secHd(`${esc(r.name)} 숙소, 어디에 묵을까?`)}<div class="off-cards">${(r.stays || []).map(x => poiCard(x, r.name)).join('')}</div>${platformBar(r, null, 'geo_stay')}${benefitBar(r)}<p class="disc">${DISCLOSURE}</p></section>
${prepSection()}${cctvSection()}${transportSection()}
<p class="note">장소 데이터 출처: Geoapify Places (OpenStreetMap contributors), 2026-12-14 확인. 영업시간·요금은 방문 전에 확인하세요.</p></div>`;
    write(`/${r.slug}`, layout({ title: `${r.name} 가볼만한곳 - 명소·맛집·숙소 | 놀러가`, desc: cut(`${r.province} ${r.name} 명소 ${(r.sights || []).length}곳·맛집·카페 ${(r.foods || []).length}곳·숙소 ${(r.stays || []).length}곳을 정리했어요.${(r.sights || []).length ? ` 대표 명소는 ${(r.sights || []).slice(0, 3).map(x => x.n).join(', ')} 등이에요.` : ''} 숙소 할인 가격과 근처 맛집 지도까지 확인하세요.`, 155), canonical: `/${r.slug}`, noindex: ((r.sights||[]).length + (r.foods||[]).length) < 8, crumbs: [['홈', '/'], ['전체 지역', '/regions'], [r.name, `/${r.slug}`]], body, regionSlug: r.slug, bodyClass: 'pg-hub' }));
    (r.sights || []).forEach((x, i) => { const u = `/${r.slug}/sight-${i + 1}`; write(u, layout({ title: `${x.n} - ${r.name} 명소 소개·근처 숙소 | 놀러가`, desc: cut(`${r.province} ${r.name} ${x.n} 위치와 거리순 근처 숙소, 숙소 할인 가격까지 정리했어요.`, 155), canonical: u, noindex: true, crumbs: [['홈', '/'], ['전체 지역', '/regions'], [r.name, `/${r.slug}`], [x.n, u]], body: geoPlacePage({ base: `/${r.slug}`, region: r, x, kind: '명소', stays: r.stays, siblings: r.sights, sibBase: `/${r.slug}/sight` }), regionSlug: r.slug, bodyClass: 'pg-detail' })); });
    (r.foods || []).slice(0, 12).forEach((x, i) => { const u = `/${r.slug}/food-${i + 1}`; write(u, layout({ title: `${x.n} - ${r.name} 맛집·카페 소개·근처 숙소 | 놀러가`, desc: cut(`${r.province} ${r.name} ${x.n} 위치와 거리순 근처 숙소, 숙소 할인 가격까지 정리했어요.`, 155), canonical: u, noindex: true, crumbs: [['홈', '/'], ['전체 지역', '/regions'], [r.name, `/${r.slug}`], [x.n, u]], body: geoPlacePage({ base: `/${r.slug}`, region: r, x, kind: '맛집·카페', stays: r.stays, siblings: (r.foods || []).slice(0, 12), sibBase: `/${r.slug}/food` }), regionSlug: r.slug, bodyClass: 'pg-detail' })); });
  }
  for (const c of GEO_EUROPE) {
    if (OVERSEAS.some(o => o.slug === c.slug)) continue;
    const poiImgCard = (x, kind, href) => `<div class="city-card"><a class="city-main" href="${href}">${regionImg(c.slug) ? `<img src="${esc(regionImg(c.slug))}" alt="${esc(c.name)} ${esc(x.n)}" width="800" height="533" loading="lazy" decoding="async">` : `<span class="geo-thumb" aria-hidden="true">${esc(c.name.slice(0, 2))}</span>`}<span class="city-txt"><strong>${esc(x.n)}</strong><small>${esc(c.name)}, ${esc(c.country)}</small><em>${kind} · 소개·근처 숙소 보기</em></span></a><p class="city-links"><a href="${href}">소개 보기</a><a href="https://map.kakao.com/link/search/${encodeURIComponent(c.name + ' ' + (x.o || x.n))}" target="_blank" rel="noopener">카카오맵</a><a href="#stay">숙소 할인·리뷰</a></p></div>`;
    const body = `<div class="wrap"><section class="sec"><p class="eyebrow">${esc(c.country)}</p><h1>${esc(c.name)} 가볼만한곳</h1><p class="lead">${esc(c.country)} ${esc(c.name)} 명소 ${(c.sights || []).length}곳과 맛집·카페 ${(c.foods || []).length}곳을 사진 카드로 정리했어요. 숙소는 할인 가격과 생생리뷰를 비교해 보세요.</p></section>
${coupangCta('eu_top')}
<section class="sec" id="places">${secHd(`${esc(c.name)} 대표 명소`)}<div class="city-grid">${(c.sights || []).map((x, i) => poiImgCard(x, '명소', `/overseas/${c.slug}/sight-${i + 1}`)).join('')}</div></section>
<section class="sec" id="foods">${secHd(`${esc(c.name)} 맛집·카페`)}<div class="city-grid">${(c.foods || []).slice(0, 12).map((x, i) => poiImgCard(x, '맛집·카페', `/overseas/${c.slug}/food-${i + 1}`)).join('')}</div></section>
<section class="sec" id="stay">${secHd(`${esc(c.name)} 숙소, 어디에 묵을까?`)}${platformBar(c, null, 'eu_stay')}${benefitBar(c)}<p class="disc">${DISCLOSURE}</p></section>
${prepSection()}
<p class="note">장소 데이터 출처: Geoapify Places (OpenStreetMap contributors), 2026-12-14 확인. 입국 조건·운영시간은 출발 전에 공식 안내로 확인하세요.</p></div>`;
    write(`/overseas/${c.slug}`, layout({ title: `${c.name} 가볼만한곳 - ${c.country} 명소·맛집·숙소 | 놀러가`, desc: cut(`${c.country} ${c.name} 명소 ${(c.sights || []).length}곳과 맛집·카페 ${(c.foods || []).length}곳을 정리했어요.${(c.sights || []).length ? ` 대표 명소는 ${(c.sights || []).slice(0, 3).map(x => x.n).join(', ')} 등이에요.` : ''} 숙소 할인 가격과 생생리뷰를 비교해 보세요.`, 155), canonical: `/overseas/${c.slug}`, noindex: ((c.sights||[]).length + (c.foods||[]).length) < 8, crumbs: [['홈', '/'], ['해외', '/overseas'], [c.name, `/overseas/${c.slug}`]], body, bodyClass: 'pg-hub pg-ov' }));
    (c.sights || []).forEach((x, i) => { const u = `/overseas/${c.slug}/sight-${i + 1}`; write(u, layout({ title: `${x.n} - ${c.name} 명소 소개·근처 숙소 | 놀러가`, desc: cut(`${c.country} ${c.name} ${x.n} 위치와 근처 숙소 동네, 할인 가격까지 정리했어요.`, 155), canonical: u, noindex: true, crumbs: [['홈', '/'], ['해외', '/overseas'], [c.name, `/overseas/${c.slug}`], [x.n, u]], body: geoPlacePage({ base: `/overseas/${c.slug}`, region: c, x, kind: '명소', stays: c.stays, siblings: c.sights, sibBase: `/overseas/${c.slug}/sight` }), bodyClass: 'pg-detail pg-ov' })); });
    (c.foods || []).slice(0, 12).forEach((x, i) => { const u = `/overseas/${c.slug}/food-${i + 1}`; write(u, layout({ title: `${x.n} - ${c.name} 맛집·카페 소개·근처 숙소 | 놀러가`, desc: cut(`${c.country} ${c.name} ${x.n} 위치와 근처 숙소 동네, 할인 가격까지 정리했어요.`, 155), canonical: u, noindex: true, crumbs: [['홈', '/'], ['해외', '/overseas'], [c.name, `/overseas/${c.slug}`], [x.n, u]], body: geoPlacePage({ base: `/overseas/${c.slug}`, region: c, x, kind: '맛집·카페', stays: c.stays, siblings: (c.foods || []).slice(0, 12), sibBase: `/overseas/${c.slug}/food` }), bodyClass: 'pg-detail pg-ov' })); });
  }
}

// ---------- sitemap / robots ----------
const urls = [['/', BUILD_DATE], ['/regions', BUILD_DATE], ...(OVERSEAS.length ? [['/overseas', BUILD_DATE], ...OVERSEAS.map(c => [`/overseas/${c.slug}`, c.checked || BUILD_DATE]), ...OVERSEAS.flatMap(c => (c.places || []).map((_, k) => [`/overseas/${c.slug}/place-${k + 1}`, c.checked || BUILD_DATE]))] : []), ...active.map(r => [`/${r.slug}`, BUILD_DATE]), ...PAGES.filter(p => p.indexable).map(p => [`/${p.region.slug}/${p.cat.slug}`, BUILD_DATE]), ...GUIDES.map(g => [g.url, g.updated || BUILD_DATE]), ...(GUIDES.length ? [['/guides', BUILD_DATE]] : []), ...COLUMNS.map(g => [g.url, g.updated || BUILD_DATE]), ...(COLUMNS.length ? [['/columns', BUILD_DATE]] : []), ...ALL.map(p => [placeUrl(p), String(p.modified || '').slice(0, 8).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') || BUILD_DATE]), ...GEO_REGIONS.filter(r => !active.some(a => a.slug === r.slug) && ((r.sights||[]).length + (r.foods||[]).length) >= 8).map(r => [`/${r.slug}`, BUILD_DATE]), ...GEO_EUROPE.filter(c => !OVERSEAS.some(o => o.slug === c.slug) && ((c.sights||[]).length + (c.foods||[]).length) >= 8).map(c => [`/overseas/${c.slug}`, BUILD_DATE]), ...CAT_URLS.map(u => [u, BUILD_DATE]), ['/niche', BUILD_DATE], ['/blog', BUILD_DATE], ...(globalThis.__BLOG_POSTS || []).map(p => [`/blog/${p[0]}`, BUILD_DATE]), ['/themes', BUILD_DATE], ...THEMES.map(t => [`/theme/${t[0]}`, BUILD_DATE]), ['/coupon-guide', BUILD_DATE], ['/near-food', BUILD_DATE], ['/cctv', BUILD_DATE], ['/transport', BUILD_DATE], ['/partner', BUILD_DATE], ['/about', BUILD_DATE], ['/editorial-policy', BUILD_DATE], ['/contact', BUILD_DATE], ['/affiliate-policy', BUILD_DATE], ['/terms', BUILD_DATE], ['/privacy', BUILD_DATE]];
fs.writeFileSync(path.join(OUT, INDEXNOW_KEY + '.txt'), INDEXNOW_KEY + '\n');
const sitemapUrls = [...new Map(urls.map(u => [u[0], u])).values()];
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map(([u, d]) => `<url><loc>${SITE}${encodeURI(u)}</loc><lastmod>${d}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// 검색엔진·AI 검색(답변 인용)은 허용, AI 학습용 수집기는 차단(Cloudflare 관리형 robots.txt 와 같은 목록. 비표준 Content-Signal 줄은 주석으로만)
const AI_TRAIN_BOTS = ['Amazonbot', 'Applebot-Extended', 'Bytespider', 'CCBot', 'ClaudeBot', 'Diffbot', 'Google-Extended', 'GPTBot', 'omgili', 'anthropic-ai', 'Claude-Web', 'cohere-ai', 'MistralAI-Training', 'meta-externalagent', 'GoogleOther', 'Google-CloudVertexBot', 'Baiduspider', 'PetalBot', 'AwarioSmartBot', 'AwarioRssBot', 'QualifiedBot', 'Cotoyogi', 'ICC-Crawler', 'atlassian-bot', 'FishBot', 'BorderxBot', 'NavuBot', 'SemrushBot-SWA', 'WARDBot', 'magpie-crawler', 'KimiBot', 'CitibotSiteCrawler'];
fs.writeFileSync(path.join(OUT, 'robots.txt'), `# 놀러가 robots.txt\n# 검색과 AI 검색 답변의 인용은 허용하고, AI 학습용 수집은 허용하지 않아요.\n# Content signals: search=yes, ai-train=no, use=reference\n\nUser-agent: *\nAllow: /\nDisallow: /api/\n\n# AI 학습용 수집기\n${AI_TRAIN_BOTS.map(b => `User-agent: ${b}`).join('\n')}\nDisallow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
// RSS: 지역 허브 + 색인 대상 상황 가이드(설명은 편집 리드)
{
  const pub = new Date(BUILD_DATE + 'T09:00:00+09:00').toUTCString();
  const items = [
    ...COLUMNS.map(g => ({ t: g.h1, u: g.url, d: g.desc || cut(g.lead || '', 150), date: g.updated })),
    ...GUIDES.map(g => ({ t: g.h1, u: g.url, d: g.desc || cut(g.lead || '', 150), date: g.updated })),
    ...(globalThis.__BLOG_POSTS || []).map(([slug, title]) => ({ t: title, u: `/blog/${slug}`, d: `${title} — 장소·숙소 할인·쿠폰까지 정리한 놀러가 블로그 글이에요.` })),
    ...active.map(r => { const h = (EDITORIAL[r.slug] || {})._hub || {}; const st = realStays(r.slug).length; return { t: !hasPlaces(r.slug) && st ? `${r.name} 숙소·호텔 ${st}곳` : `${r.name} 가볼만한곳 상황별 정리`, u: `/${r.slug}`, d: h.intro || `${r.tagline}. ${r.intro}` }; }),
    ...PAGES.filter(p => p.indexable && p.meta).map(p => { const e = (EDITORIAL[p.region.slug] || {})[p.cat.slug]; return { t: p.meta.title.replace(/ \| 놀러가$/, ''), u: p.meta.url, d: e?.lead?.length ? e.lead.map(s => String(s).replace(/\{n\}/g, p.places.length)).join(' ') : p.meta.intro }; })
  ];
  const pubOf = x => x.date ? new Date(x.date + 'T09:00:00+09:00').toUTCString() : pub;
  fs.writeFileSync(path.join(OUT, 'feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>놀러가 - 상황별 국내 여행 가이드</title><link>${SITE}/</link><atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/><description>강릉·속초·천안 여행지를 비 올 때, 아이와, 무료주차 같은 상황별로 정리해요.</description><language>ko</language><lastBuildDate>${pub}</lastBuildDate>\n${items.map(x => `<item><title>${esc(x.t)}</title><link>${SITE}${x.u}</link><guid isPermaLink="true">${SITE}${x.u}</guid><pubDate>${pubOf(x)}</pubDate><description>${esc(x.d)}</description></item>`).join('\n')}\n</channel></rss>\n`);
}
// 오래된 페이지 정리: 지역 폴더와 place 폴더에서 이번에 만들지 않은 html 삭제
let removed = 0;
for (const dir of [...active.map(r => path.join(OUT, r.slug)), path.join(OUT, 'place')]) {
  if (!exists(dir)) continue;
  for (const f of fs.readdirSync(dir)) { const fp = path.resolve(dir, f); if (f.endsWith('.html') && !WRITTEN.has(fp)) { fs.unlinkSync(fp); removed++; } }
}
if (removed) console.log('stale pages removed', removed);
fs.writeFileSync('data/build-report.json', JSON.stringify({ date: BUILD_DATE, places: ALL.length, pages: PAGES.map(p => ({ url: `/${p.region.slug}/${p.cat.slug}`, n: p.places.length, indexable: p.indexable })) }, null, 1));
// 편집 데이터 작성용 덤프(선택): NOLUGA_DUMP=경로 node scripts/build.mjs
if (process.env.NOLUGA_DUMP) {
  const slim = p => ({ name: p.name, type: typeKo(p), dong: dong(p), parking: p.parking_info || '', rest_day: p.rest_day || '', hours: cut(p.opening_hours, 80), fee: cut(p.fee, 60), reservation: cut(p.reservation, 60), feats: feats(p).map(k => FEAT_LABEL[k]), tags: p.tags, one_liner: p.ai?.one_liner || '', pros: p.ai?.pros || [], con: p.ai?.con || '', overview: cut(p.overview, 220) });
  fs.writeFileSync(process.env.NOLUGA_DUMP, JSON.stringify({ date: BUILD_DATE, regions: active.map(r => ({ slug: r.slug, name: r.name, tagline: r.tagline, intro: r.intro, total: (PLACES[r.slug] || []).length, top: (PLACES[r.slug] || []).slice().sort((a, b) => score(b) - score(a)).slice(0, 25).map(slim), pages: pagesOf(r.slug).map(pg => ({ slug: pg.cat.slug, name: pg.cat.name, kw: fill(pg.cat.kw, r), lead_template: pg.cat.lead, indexable: pg.indexable, n: pg.places.length, places: pg.places.map(slim) })) })) }, null, 1));
}
console.log('places', ALL.length, 'pages', PAGES.length, 'indexable', PAGES.filter(p => p.indexable).length, 'sitemap', sitemapUrls.length);
for (const r of active) console.log(r.slug, pagesOf(r.slug).map(p => `${p.cat.slug}:${p.places.length}`).join(' '));


