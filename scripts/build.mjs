import crypto from 'crypto';
// 놀러가(noluga.com) 정적 사이트 빌더: node scripts/build.mjs
// 입력: config/*.json, data/places/*.json, data/ai/*.json, data/affiliate/*.json
// 출력: public/ (Cloudflare Worker Assets), src/place-map.json (예전 슬러그 리다이렉트용)
import fs from 'node:fs';
import path from 'node:path';

const SITE = 'https://noluga.com';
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
const IMG_MANIFEST = exists('public/img/manifest.json') ? read('public/img/manifest.json') : [];
const MIN_INDEX = 5;
// 분석 도구: 티스토리 시절 noluga.com 에 쓰던 GA4·Clarity 속성을 그대로 이어 씁니다(dashboard/data/*-ids-tistory.json)
const GA4_ID = 'G-7D52B9T8N0';
const CLARITY_ID = 'zcb57vwxol';
// 검색엔진 소유확인 태그(티스토리 스킨에 있던 값 그대로): 구글 서치콘솔·네이버 서치어드바이저·빙, 애드센스 계정
const VERIFY = '<meta name="google-site-verification" content="anmxm8zNdfuFuegpE1ROSffkKu05F-dv56Xlw6hpqQ8"><meta name="naver-site-verification" content="a5288b0ca88589f16be54d8f46568b171b6d7a38"><meta name="msvalidate.01" content="86415BFFA0E8468FBD1D2BF2EEAB94C2"><meta name="google-adsense-account" content="ca-pub-4030620718116834">';
const ANALYTICS = VERIFY + `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA4_ID}');</script><script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${CLARITY_ID}");</script>`;
// 원본 데이터끼리 모순이 있어 공개하지 않는 장소(external_id). 사유는 config/exclude.json 참고
const EXCLUDE = new Set((exists('config/exclude.json') ? read('config/exclude.json').ids : []).map(x => String(x.id || x)));

const esc = s => String(s ?? '').replace(/\u00a0/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; };
const imgOr = (p, fb) => (exists(path.join(OUT, p)) ? '/' + p.replace(/\\/g, '/') : fb);
const WRITTEN = new Set();
const write = (url, html) => {
  const p = url === '/' ? path.join(OUT, 'index.html') : path.join(OUT, url.replace(/^\//, '') + '.html');
  WRITTEN.add(path.resolve(p));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html);
};
function dist(a, b) { if (!a.lat || !b.lat) return 1e9; const R = 6371, t = Math.PI / 180; const dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }

// ---------- 데이터 적재 ----------
const active = REGIONS.filter(r => r.active);
const PLACES = {}; const ALL = [];
for (const r of active) {
  const f = `data/places/${r.slug}.json`; if (!exists(f)) { PLACES[r.slug] = []; continue; }
  const ai = exists(`data/ai/${r.slug}.json`) ? read(`data/ai/${r.slug}.json`) : {};
  const list = read(f).map(p => ({ ...p, ai: ai[p.external_id] || null, region_name: r.name, region_slug: r.slug }))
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
    else places = placesFor(r.slug, c.slug).slice(0, 15);
    if (places.length < 3) continue; // 3곳 미만은 페이지 자체를 만들지 않음
    PAGES.push({ region: r, cat: c, places, courses, indexable: places.length >= MIN_INDEX });
  }
}
const pagesOf = slug => PAGES.filter(p => p.region.slug === slug);
const fill = (s, r, top3 = '') => String(s).replace(/\{city\}/g, r.name).replace(/\{top3\}/g, top3);

// ---------- 제휴 ----------
// 제휴 숙소 사진 매칭(config/stay-images.json 키워드)
const STAY_IMG = exists('config/stay-images.json') ? Object.entries(read('config/stay-images.json')).filter(([k]) => !k.startsWith('_')) : [];
function stayImg(l) { const hit = STAY_IMG.find(([f, kws]) => exists(path.join(OUT, 'img', f)) && kws.some(k => l.title.includes(k))); return hit ? '/img/' + hit[0] : null; }
function lodgingFor(region, n = 2, near = '') {
  const list = LODGING.filter(l => l.region === region);
  const specific = list.filter(l => !/^(천안|강릉|속초|양양) 숙소$/.test(l.title));
  // 사진 있는 숙소 먼저, 같은 숙소(같은 사진 또는 같은 이름 앞부분)는 한 번만
  const ranked = specific.map(l => ({ l, img: stayImg(l) })).sort((a, b) => (b.img ? 1 : 0) - (a.img ? 1 : 0));
  const seen = new Set(); const uniq = ranked.filter(({ l, img }) => { const k = img || l.title.replace(/\s|호텔|천안|아산|_/g, '').slice(0, 4); if (seen.has(k)) return false; seen.add(k); return true; }).map(x => x.l);
  const generic = list.find(l => /숙소$/.test(l.title));
  const img = stayImg;
  const picked = uniq.slice(0, n).map(l => ({ ...l, img: img(l) }));
  return { picked, generic };
}
// 세시간전 규정: 제휴 링크가 있는 페이지는 본문 최상단에 정해진 문구를 본문과 다른 글씨로 고지(하단·중간 고지만으로는 위반)
const AFF_TOP = '<div class="aff-top" role="note"><div class="wrap">세시간전 크리에이터 활동을 통해 수익이 발생하는 링크가 포함되어 있습니다. 해당 링크를 통해 상품을 구매할 경우 수수료가 지급됩니다.</div></div>';
const DISCLOSURE = '이 영역의 예약 링크는 제휴 링크로, 예약 시 놀러가가 수수료를 받을 수 있어요. 이용자가 내는 금액은 같아요.';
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

function matchStayFor(p, r) { return p.type === 'stay' ? LODGING.find(l => l.region === r.slug && (l.title.includes(p.name) || p.name.includes(l.title.replace(/^(천안|강릉|속초)\s*/, '')))) : null; }
const pageOf = (rs, cs) => PAGES.find(p => p.region.slug === rs && p.cat.slug === cs);

// ---------- 공통 레이아웃 ----------
const CSS_VER = crypto.createHash('md5').update(fs.readFileSync('public/assets/site.css')).update(fs.readFileSync('public/assets/site.js')).digest('hex').slice(0, 8);
function layout({ title, desc, canonical, body, jsonld = [], noindex = false, og = '/img/og/default.jpg', crumbs = null, back = null, regionSlug = '', catSlug = '', placeId = '', mbar = '', bodyClass = '' }) {
  const ogImg = og.startsWith('http') ? og : SITE + og;
  const reg = active.find(r => r.slug === regionSlug);
  const tabbar = reg ? `<nav class="rtabs" aria-label="${esc(reg.name)} 상황"><div class="wrap rtabs-in"><a href="/${reg.slug}"${!catSlug ? ' aria-current="page"' : ''}>📍${esc(reg.name)}</a>${pagesOf(reg.slug).map(pg => `<a href="/${reg.slug}/${pg.cat.slug}"${pg.cat.slug === catSlug ? ' aria-current="page"' : ''}>${esc(pg.cat.name)}</a>`).join('')}</div></nav>` : '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${SITE}${canonical}">
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta property="og:type" content="website"><meta property="og:site_name" content="놀러가"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${SITE}${canonical}"><meta property="og:image" content="${esc(ogImg)}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="preconnect" href="https://cdn.jsdelivr.net"><link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"><link rel="stylesheet" href="/assets/site.css?v=${CSS_VER}">
${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('')}
${ANALYTICS}
</head><body class="${bodyClass}${mbar ? ' has-mbar' : ''}" data-region="${esc(regionSlug)}" data-cat="${esc(catSlug)}" data-place="${esc(placeId)}">
<header class="hd"><div class="wrap hd-in"><a class="logo" href="/" aria-label="놀러가 홈"><span class="logo-mark">놀</span><span class="logo-t">놀러가</span></a>
<form class="hsearch" role="search" onsubmit="return false"><label class="sr" for="hq">검색</label><input id="hq" type="search" placeholder="지역, 상황, 장소명으로 찾기" autocomplete="off"><div class="hs-pop" hidden></div></form>
<nav class="gnb" aria-label="지역">${active.map(r => `<a href="/${r.slug}"${r.slug === regionSlug ? ' aria-current="page"' : ''}>${r.name}</a>`).join('')}<a href="https://japan.noluga.com/">일본</a></nav>
<a class="hd-cta" href="/partner">입점·광고 문의</a></div>${tabbar}</header>${body.includes('3ha.in') ? AFF_TOP : ''}
${crumbs ? `<nav class="crumbs wrap" aria-label="경로">${crumbs.map((c, i) => i < crumbs.length - 1 ? `<a href="${c[1]}">${esc(c[0])}</a><span>›</span>` : `<span aria-current="page">${esc(c[0])}</span>`).join('')}${back ? `<a class="back" href="${back[1]}">‹ ${esc(back[0])}</a>` : ''}</nav>` : ''}
<main>${body}</main>
<footer class="ft"><div class="wrap ft-in">
<div><a class="logo" href="/"><span class="logo-mark">놀</span><span class="logo-t">놀러가</span></a><p class="ft-tag">상황에 맞는 국내 여행지를 고르는 가이드. 비 올 때, 아이와, 주차 편한 곳처럼 조건으로 찾아요.</p></div>
<div><strong>지역</strong>${active.map(r => `<a href="/${r.slug}">${r.name} 가볼만한곳</a>`).join('')}</div>
<div><strong>놀러가 네트워크</strong><a href="https://cheonan.noluga.com/">천안 놀러가</a><a href="https://japan.noluga.com/">일본 여행 놀러가</a></div>
<div><strong>안내</strong><a href="/about">소개</a><a href="/partner">입점·광고 문의</a><a href="/affiliate-policy">제휴·광고 정책</a><a href="/privacy">개인정보처리방침</a></div>
</div><p class="wrap ft-small">장소 기본 정보와 사진 일부는 한국관광공사 TourAPI(공공누리)를 활용했어요. 운영 정보는 바뀔 수 있으니 방문 전 확인하세요. © ${new Date().getFullYear()} 놀러가</p></footer>
${mbar || '<div class="sticky-cta" id="stickyCta" hidden></div>'}
<script src="/assets/site.js?v=${CSS_VER}" defer></script></body></html>`;
}
const crumbLd = crumbs => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c[0], item: SITE + c[1] })) });

// ---------- 컴포넌트 ----------
const tagChip = (r, slug) => { const pg = pageOf(r.slug, slug); if (!pg) return ''; return `<a class="chip" href="/${r.slug}/${slug}">${pg.cat.icon} ${esc(pg.cat.name)}<em>${pg.places.length}</em></a>`; };
const secHd = (h, moreHref = '', moreTxt = '', tag = 'h2') => `<div class="sec-hd"><${tag}>${h}</${tag}>${moreHref ? `<a class="more" href="${moreHref}">${moreTxt} ›</a>` : ''}</div>`;
// 캐러셀·그리드 공용 카드
function pcCard(p, opts = {}) {
  const f = feats(p).filter(x => !['food', 'cafe'].includes(x)).slice(0, 2);
  return `<a class="pc" href="${placeUrl(p)}"><div class="pc-img"><img src="${esc(p.images[0])}" alt="${esc(p.name)}" loading="lazy" width="400" height="${opts.square ? 400 : 300}">${opts.rank ? `<span class="rank r${opts.rank}">${opts.rank}</span>` : `<span class="b-type">${typeKo(p)}</span>`}<span class="fav" aria-hidden="true">♡</span></div>
<div class="pc-body"><p class="meta">${typeKo(p)} · ${esc(dong(p))}</p><strong>${esc(p.name)}</strong>${p.ai?.one_liner ? `<p class="pc-one">${esc(cut(p.ai.one_liner, 34))}</p>` : ''}${f.length ? `<p class="chips-s">${f.map(x => `<span>${FEAT_LABEL[x]}</span>`).join('')}</p>` : ''}</div></a>`;
}
// 목록 카드 (PC 가로형 / 모바일 세로형)
function listCard(p, i, r, opts = {}) {
  const ai = p.ai || {};
  const f = feats(p);
  const thumbs = p.images.slice(1, 4);
  const st = matchStayFor(p, r);
  const specs = [['🅿', p.parking_info ? cut(p.parking_info, 18) : '주차 정보 없음'], ['🗓', p.rest_day ? cut(p.rest_day, 14) : '휴무 정보 없음'], ['₩', p.fee ? cut(p.fee, 14) : (p.menu ? cut(p.menu, 14) : '요금 정보 없음')], ['🕐', p.opening_hours ? cut(p.opening_hours, 18) : '운영시간 확인 필요']];
  return `<article class="lcard" data-f="${f.join(' ')}" data-i="${i}" data-name="${esc(p.name)}" data-idx="${infoIdx(p)}"${p.lat ? ` data-lat="${p.lat}" data-lng="${p.lng}"` : ''}>
<div class="lcard-media"><a class="lcard-img" href="${placeUrl(p)}"><img src="${esc(p.images[0])}" alt="${esc(p.name)}" loading="${i < 2 ? 'eager' : 'lazy'}" width="480" height="360"></a>${thumbs.length ? `<div class="lcard-thumbs">${thumbs.map((u, k) => `<img src="${esc(u)}" alt="${esc(p.name)} 사진 ${k + 2}" loading="lazy" width="76" height="76">`).join('')}</div>` : ''}</div>
<div class="lcard-body">
<h3>${opts.num === false ? '' : `<span class="num">${i + 1}.</span>`}<a href="${placeUrl(p)}">${esc(p.name)}</a><button class="save" type="button" data-save="${p.short_id}" aria-label="저장">♡</button></h3>
<p class="lcard-meta"><b class="idx" title="공공데이터 항목이 얼마나 채워졌는지 보여 주는 놀러가 자체 지수예요">정보 충실도 ${infoIdx(p)}</b> · ${esc(dong(p))} · ${typeKo(p)}</p>
${f.length ? `<p class="chips-s">${f.slice(0, 4).map((x, k) => `<span${k === 0 ? ' class="on"' : ''}>${FEAT_LABEL[x]}</span>`).join('')}</p>` : ''}
<ul class="specrow">${specs.map(([ic, t]) => `<li><i>${ic}</i>${esc(t)}</li>`).join('')}</ul>
${ai.one_liner || ai.pros ? `<p class="reason">${esc([ai.one_liner, ai.pros?.[0]].filter(Boolean).join('. '))}</p>` : ''}
<div class="lcard-cta"><a class="link" href="${placeUrl(p)}">자세히 보기 ›</a>${st ? `<a class="btn btn-aff btn-s" ${affLink(st.affiliate_url, 'list_card', { region: r.slug, place: p.short_id })}>예약하기</a>` : ''}</div>
</div></article>`;
}
function infeedCard(region, pos, k = 0) {
  const { picked, generic } = lodgingFor(region.slug, 3);
  const l = picked[k] || picked[0] || generic; if (!l) return '';
  return `<aside class="infeed"><div class="infeed-img">${l.img ? `<img src="${l.img}" alt="${esc(l.title)}" loading="lazy">` : `<img src="${imgOr('img/situ/stay.jpg', '/img/hero/' + region.slug + '.jpg')}" alt="" loading="lazy">`}<span class="badge-ad">제휴</span></div>
<div class="infeed-body"><p class="eyebrow">${esc(region.name)} 여행 숙소</p><h3>${esc(l.title)}</h3><p>예약처에서 날짜를 넣으면 객실과 가격을 바로 비교할 수 있어요.</p>
<a class="btn btn-aff" ${affLink(l.affiliate_url, pos, { region: region.slug })}>남은 객실·할인가 보기</a><p class="disc">${DISCLOSURE}</p></div></aside>`;
}
function lodgingRow(region, pos, n = 4, id = '') {
  const { picked, generic } = lodgingFor(region.slug, n);
  if (!picked.length && !generic) return '';
  return `<section class="sec"${id ? ` id="${id}"` : ''}>${secHd(`${esc(region.name)} 숙소, 예약 전에 가격부터`)}${generic ? `<p class="sec-sub"><a class="more" ${affLink(generic.affiliate_url, pos, { region: region.slug })}>${esc(region.name)} 숙소 전체 가격 보기 ›</a></p>` : ''}
<div class="hscroll">${picked.map(l => `<a class="stay-card" ${affLink(l.affiliate_url, pos, { region: region.slug })}><div class="stay-img">${l.img ? `<img src="${l.img}" alt="${esc(l.title)}" loading="lazy">` : `<img src="/img/hero/${region.slug}.jpg" alt="" loading="lazy">`}<span class="badge-ad">제휴</span></div><div class="stay-body"><strong>${esc(l.title)}</strong><span class="chips-s"><span class="on">무료취소 여부 확인</span></span><span class="stay-cta">객실·가격 보기 ›</span></div></a>`).join('')}</div><p class="disc">${DISCLOSURE}</p></section>`;
}
const partnerBanner = (where = '') => `<section class="partner-banner"><div><p class="eyebrow">사장님 공간을 소개하세요</p><h2>이 지역 여행객이 놀러가에서 갈 곳을 고르고 있어요</h2><p>상황별 목록 추천 노출, 사진·소개 공식 등록, 예약·할인 링크 연동을 신청할 수 있어요.</p></div><a class="btn btn-white" href="/partner${where ? '?from=' + encodeURIComponent(where) : ''}">입점·광고 문의하기</a></section>`;
const faqBlock = (items, id = '') => items.length ? `<section class="sec faq"${id ? ` id="${id}"` : ''}><h2>자주 묻는 질문</h2>${items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>` : '';
function relatedPosts(region, slug) {
  const arr = (REL[region] || {})[slug] || [];
  const seen = new Set(); const list = arr.filter(x => !seen.has(x.title) && seen.add(x.title));
  if (!list.length) return '';
  return `<section class="sec rel">${secHd('천안 놀러가에서 더 읽기', 'https://cheonan.noluga.com/', '천안 놀러가')}<ul class="rel-list">${list.map(x => `<li><a href="${esc(x.url)}">${esc(x.title)}</a></li>`).join('')}</ul></section>`;
}
function bundleCard(r, co, k) {
  return `<article class="bundle"><a class="bundle-img" href="/${r.slug}/half-day-course"><img src="${esc(co.stops[0].images[0])}" alt="${esc(co.stops[0].name)}" loading="lazy"><span class="tab-badge">반나절 코스</span></a>
<div class="bundle-body"><h3>${esc(r.name)} 코스 ${k + 1}. ${esc(co.stops[0].name)} 출발</h3><p class="meta">명소 2곳 + 식사 1곳 · 직선거리 약 ${co.km}km · 3~4시간</p>
<ol class="bundle-stops">${co.stops.map((s, j) => `<li><span class="n">${j + 1}</span><img src="${esc(s.images[0])}" alt="" loading="lazy"><a href="${placeUrl(s)}"><strong>${esc(s.name)}</strong><small>${typeKo(s)}${j < 2 ? ` · 다음 장소까지 ${dist(s, co.stops[j + 1]).toFixed(1)}km` : ''}</small></a></li>`).join('')}</ol>
<a class="btn btn-line" href="/${r.slug}/half-day-course">코스 전체 보기</a></div></article>`;
}

// ---------- 페이지: 지역×키워드 랜딩 ----------
for (const pg of PAGES) {
  const { region: r, cat: c, places, courses, indexable } = pg;
  const url = `/${r.slug}/${c.slug}`;
  const kw = fill(c.kw, r);
  const n = places.length;
  const top3 = places.slice(0, 3).map(p => p.name).join(', ');
  const title = `${kw} 추천 ${n}곳 - 주차·예약 팁 정리 | 놀러가`;
  const h1 = `${kw}`;
  const intro = cut(`${r.name}에서 ${c.name} 조건에 맞는 곳 ${n}곳을 골랐어요. ${c.lead}`, 120);
  const ro = w => { const ch = w.charCodeAt(w.length - 1); if (ch < 0xAC00 || ch > 0xD7A3) return '로'; const j = (ch - 0xAC00) % 28; return (j === 0 || j === 8) ? '로' : '으로'; };
  const introL1 = [3, 2, 1].map(k => `${kw}${ro(kw)} ${places.slice(0, k).map(p => p.name).join(', ')} 등 ${n}곳을 골랐어요.`).find(s => s.length <= 85) || `${kw}${ro(kw)} ${n}곳을 골랐어요.`;
  const introHtml = `${esc(introL1)}<br>${esc('주소·운영시간·주차는 한국관광공사 공공데이터로 확인했어요.')}`;
  const desc = cut(`${kw} ${n}곳 비교. ${top3} 등 주차·휴무·예약 정보를 한눈에 정리했어요.`, 155);
  const faqs = c.faq.map(([q, a]) => [fill(q, r), fill(a, r, top3)]);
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
  const body = `<section class="lp-hero" style="--hero:url('${esc(heroImg)}')"><div class="wrap"><p class="tags"><span>#${esc(r.name)}</span><span>#${esc(c.name.replace(/\s/g, ''))}</span></p><p class="lp-hero-copy">${esc(c.icon)} ${esc(r.name)}, ${esc(c.name)}<br>고민될 때 펼쳐 보세요</p></div></section>
<div class="wrap">
<section class="lp-intro"><span class="q" aria-hidden="true">“</span><h1>${esc(h1)},<br><span class="h1-sub">실패 없는 선택 가이드</span></h1>
<p>${introHtml}</p>
<p class="upd">${ymDot} 기준 · ${n}곳 · ${esc(c.lead)}</p></section>
<div class="h1bar"><strong>${esc(kw)} <b>${n}</b>곳</strong><button class="pill share" type="button">공유</button></div>
<div class="sumbox">${esc(summary)}. 휴무와 운영시간은 바뀔 수 있으니 출발 전에 한 번 더 확인하세요.</div>
<div class="lp-grid"><div class="lp-main">
${courses ? '' : `<div class="fbar" id="fbar"><div class="chips-f"><button type="button" class="on" data-f="">전체</button>${featsHere.map(k => `<button type="button" data-f="${k}">${FEAT_LABEL[k]} <em>${cnt(k)}</em></button>`).join('')}</div>
<div class="sortbar"><span class="cnt"><b id="fcount">${n}</b>곳</span><div class="sorts"><button type="button" class="on" data-sort="rec">추천순</button><button type="button" data-sort="near">가까운순</button><button type="button" data-sort="name">이름순</button></div><details class="sortinfo"><summary>정렬 기준 ⓘ</summary><p>추천순은 지역 대표 명소를 먼저 두고, 나머지는 공공데이터 항목(운영시간·주차·사진·소개)이 얼마나 채워졌는지와 상황 적합도로 정해요. 광고·제휴 여부는 순서에 반영하지 않아요. 가까운순은 브라우저 위치 권한이 필요해요.</p></details></div></div>`}
${table}
<section class="sec"><h2 class="sr">${esc(kw)} ${n}곳 목록</h2><div class="plist" id="plist">${listHtml}</div></section>
${relatedPosts(r.slug, c.slug)}
<section class="sec">${secHd(`${esc(r.name)} 다른 상황도 볼까요?`)}<div class="chips">${others.map(x => tagChip(r, x.cat.slug)).join('')}</div>${nearSame.length ? `<h3 class="sub-h">다른 지역 ${esc(c.name)}</h3><div class="chips">${nearSame.map(x => `<a class="chip" href="/${x.region.slug}/${c.slug}">${esc(fill(c.kw, x.region))}<em>${x.places.length}</em></a>`).join('')}</div>` : ''}</section>
${faqBlock(faqs)}
</div><aside class="lp-side">
<div class="side-box"><h2>상황 바꾸기</h2><ul class="side-links">${pagesOf(r.slug).map(x => `<li><a href="/${r.slug}/${x.cat.slug}"${x.cat.slug === c.slug ? ' aria-current="page"' : ''}>${x.cat.icon} ${esc(x.cat.name)}<em>${x.places.length}</em></a></li>`).join('')}</ul></div>
${generic ? `<div class="side-box aff-box"><p class="eyebrow">숙소 예약</p><h2>${esc(r.name)} 숙소 찾기</h2><p>여행 날짜만 넣으면 할인가와 무료취소 여부를 바로 볼 수 있어요.</p><a class="btn btn-aff" ${affLink(generic.affiliate_url, 'list_side', { region: r.slug, category: c.slug })}>${esc(r.name)} 숙소 가격 보기</a><p class="disc">${DISCLOSURE}</p></div>` : ''}
<div class="side-box"><h2>사장님이신가요?</h2><p>이 목록에 공식 추천으로 등록할 수 있어요.</p><a class="btn btn-line" href="/partner?from=${encodeURIComponent(url)}">입점·광고 문의</a></div>
</aside></div>
${partnerBanner(url)}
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
  const { picked, generic } = lodgingFor(r.slug, 2);
  const matchStay = matchStayFor(p, r);
  const affMain = matchStay || generic;
  const kakaoTo = p.lat ? `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}` : `https://map.kakao.com/link/search/${encodeURIComponent(p.name + ' ' + r.name)}`;
  const rows = [['주소', p.address], ['전화', p.phone], ['운영시간', p.opening_hours], ['휴무', p.rest_day], ['이용요금', p.fee], ['주차', p.parking_info], ['대표메뉴', [p.menu, p.menu_more].filter(Boolean).join(' / ')], ['포장', p.packing], ['예약', p.reservation], ['체험 안내', p.exp_guide], ['체험 연령', p.exp_age], ['소요시간', p.spendtime], ['장날', p.fairday], ['판매품목', p.saleitem], ['체크인/아웃', p.checkin ? `${p.checkin} / ${p.checkout}` : ''], ['객실', p.rooms], ['부대시설', p.subfacility], ['유모차', p.stroller], ['반려동물', p.pet], ['홈페이지', p.homepage ? `<a href="${esc(p.homepage)}" target="_blank" rel="noopener nofollow">${esc(cut(p.homepage.replace(/^https?:\/\//, ''), 40))}</a>` : ''], ['정보 확인일', fmtDate(p.modified)]].filter(([, v]) => v);
  const imgs = p.images.slice(0, 5);
  const gallery = `<div class="gallery g${imgs.length}">${imgs.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener" class="g-${i}"><img src="${esc(u)}" alt="${esc(p.name)} 사진 ${i + 1}" loading="${i ? 'lazy' : 'eager'}"></a>`).join('')}<span class="g-count">🖼 사진 ${p.images.length}</span><span class="g-credit">사진: 한국관광공사${p.image_license ? ' (공공누리 ' + esc(p.image_license.replace('Type', '')) + '유형)' : ''}</span></div>`;
  const infoRows = [['📍', p.address ? `${esc(p.address)} <button class="copy" type="button" data-copy="${esc(p.address)}">복사</button>` : ''], ['🕐', p.opening_hours ? esc(cut(p.opening_hours, 80)) : ''], ['🗓', p.rest_day ? `휴무 ${esc(cut(p.rest_day, 60))}` : ''], ['🅿', p.parking_info ? esc(cut(p.parking_info, 60)) : ''], ['📞', p.phone ? `<a href="tel:${esc(p.phone.replace(/[^\d-]/g, ''))}">${esc(p.phone)}</a>` : '']].filter(([, v]) => v);
  const tips = `<div class="tips">${[['🅿', '주차', ai.parking_tip || p.parking_info || '주차 정보 없음, 인근 공영주차장 확인 권장'], ['⏱', '대기·예약', ai.waiting_tip || '방문 전 운영 여부를 확인하세요.'], ['👥', '이런 분께', ai.best_for?.length ? ai.best_for.join(' · ') : (tagPages.slice(0, 2).map(x => x.cat.name).join(' · ') || '누구나')], ['⚠', '알고 가세요', ai.con || (p.rest_day ? `휴무: ${cut(p.rest_day, 40)}` : '운영 정보는 바뀔 수 있어요.')]].map(([ic, h, t]) => `<div><i>${ic}</i><b>${h}</b><p>${esc(t)}</p></div>`).join('')}</div>`;
  const pros = ai.pros?.length ? `<ul class="pros">${ai.pros.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const faqs = [];
  if (p.parking_info) faqs.push([`${p.name} 주차 되나요?`, cut(p.parking_info, 140)]);
  if (p.opening_hours) faqs.push([`${p.name} 운영시간은 어떻게 되나요?`, cut(p.opening_hours, 140)]);
  if (p.rest_day) faqs.push([`${p.name} 쉬는 날은 언제인가요?`, cut(p.rest_day, 140)]);
  if (p.fee && faqs.length < 3) faqs.push([`${p.name} 이용요금은 얼마인가요?`, cut(p.fee, 140)]);
  const sameCat = mainCat ? mainCat.places.filter(x => x !== p).slice(0, 8) : [];
  const box = `<div class="book-box"><p class="eyebrow">${esc(p.name)} 방문 준비</p>${affMain ? `<h2>${matchStay ? '날짜별 가격·객실 확인' : `${esc(r.name)} 근처 숙소 찾기`}</h2><p class="bb-sub">${matchStay ? '예약처에서 날짜별 가격과 취소 조건을 확인할 수 있어요.' : '예약처에서 여행 날짜를 넣으면 가격과 취소 조건을 볼 수 있어요.'}</p><p class="proof">장소 정보 기준일 ${fmtDate(p.modified) || BUILD_DATE} (공공데이터)</p><a class="btn btn-aff btn-l" ${affLink(affMain.affiliate_url, 'detail_top_box', { region: r.slug, place: p.short_id })}>${matchStay ? '예약 가능 날짜 보기' : '근처 숙소 가격 보기'}</a>` : `<h2>가기 전에 확인하세요</h2><p class="proof">공공데이터 기준 정보 · ${fmtDate(p.modified) || BUILD_DATE} 갱신</p>`}
<a class="btn btn-line" href="${kakaoTo}" target="_blank" rel="noopener">길찾기</a>${p.phone ? `<a class="btn btn-line" href="tel:${esc(p.phone.replace(/[^\d-]/g, ''))}">전화 문의</a>` : ''}${affMain ? `<p class="disc">예약은 제휴 예약처에서 진행돼요. ${DISCLOSURE}</p>` : ''}</div>
<div class="side-box"><h2>한눈에</h2><dl class="kv"><dt>운영</dt><dd>${esc(cut(p.opening_hours || '정보 없음', 60))}</dd><dt>휴무</dt><dd>${esc(cut(p.rest_day || '정보 없음', 40))}</dd><dt>주차</dt><dd>${esc(cut(p.parking_info || '정보 없음', 40))}</dd></dl></div>
<div class="side-box"><h2>${esc(r.name)} 다른 상황</h2><div class="chips">${pagesOf(r.slug).filter(x => x.indexable).slice(0, 6).map(x => tagChip(r, x.cat.slug)).join('')}</div></div>`;
  const inlineBox = affMain ? `<div class="book-inline"><p class="eyebrow">${esc(p.name)} 방문 준비</p><p class="bi-t">${matchStay ? '날짜별 가격·객실 확인' : `${esc(r.name)} 근처 숙소 찾기`}</p><a class="btn btn-aff btn-l" ${affLink(affMain.affiliate_url, 'detail_top_box', { region: r.slug, place: p.short_id })}>${matchStay ? '예약 가능 날짜 보기' : '근처 숙소 가격 보기'}</a><p class="disc">${DISCLOSURE}</p></div>` : '';
  const third = matchStay ? `<a class="mb-main" ${affLink(matchStay.affiliate_url, 'mobile_sticky_bottom', { region: r.slug, place: p.short_id })}>예약하기</a>` : p.phone ? `<a class="mb-main" href="tel:${esc(p.phone.replace(/[^\d-]/g, ''))}">전화하기</a>` : generic ? `<a class="mb-main" ${affLink(generic.affiliate_url, 'mobile_sticky_bottom', { region: r.slug, place: p.short_id })}>근처 숙소</a>` : '';
  const mbar = `<div class="mbar"><p class="mb-proof">공공데이터 기준 정보 · ${fmtDate(p.modified) || BUILD_DATE} 갱신${third.includes('data-aff') ? ' · 숙소 버튼은 제휴 링크' : ''}</p><div class="mb-row"><button class="mb-save save" type="button" data-save="${p.short_id}" aria-label="저장">♡</button><a class="mb-line" href="${kakaoTo}" target="_blank" rel="noopener">길찾기</a>${third}</div></div>`;
  const desc = cut(`${p.name}(${r.name} ${typeKo(p)}) ${ai.one_liner || ''} 운영시간·휴무·주차 정보와 장단점, 근처 가볼만한곳까지 정리했어요.`, 155);
  const body = `<div class="wrap detail">
<div class="d-title"><div><p class="d-tags"><span class="chip-s">${typeKo(p)}</span>${p.tags.slice(0, 4).map(t => catBy[t] ? `<a class="chip-s" href="/${r.slug}/${t}">#${esc(catBy[t].name)}</a>` : '').join('')}</p><h1>${esc(p.name)}</h1>
<p class="d-meta"><b class="idx">정보 충실도 ${infoIdx(p)}</b> · ${esc(dong(p))} · ${typeKo(p)}${mainCat && rankIn >= 0 ? ` · <a href="/${r.slug}/${mainCat.cat.slug}">${esc(fill(mainCat.cat.kw, r))} ${mainCat.places.length}곳 중 ${rankIn + 1}번째</a>` : ''}</p></div>
<div class="d-act"><button class="pill save" type="button" data-save="${p.short_id}">♡ 저장</button><button class="pill share" type="button">공유</button></div></div>
${gallery}
<nav class="dtabs" aria-label="섹션"><a href="#ov">개요</a><a href="#info">이용 정보</a><a href="#tips">방문 팁</a><a href="#loc">위치</a>${near.length ? '<a href="#near">근처</a>' : ''}</nav>
<div class="detail-grid"><div class="detail-main">
<section class="card" id="ov">${ai.one_liner ? `<p class="d-one">${esc(ai.one_liner)}</p>` : ''}<ul class="info-rows">${infoRows.map(([ic, v]) => `<li><i>${ic}</i><span>${v}</span></li>`).join('')}</ul>${pros ? `<h2 class="h-s">이래서 좋아요</h2>${pros}` : ''}</section>${inlineBox}
<section class="card" id="info"><h2>이용 정보</h2><table class="spec">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${k === '홈페이지' ? v : esc(tidyVal(v))}</td></tr>`).join('')}</table><p class="note">정보 기준: 한국관광공사 TourAPI. 현장 사정으로 바뀔 수 있어요.</p></section>
<section class="card" id="tips"><h2>방문 팁</h2>${tips}</section>
${p.overview ? `<section class="card"><h2>${esc(p.name)} 소개</h2><p class="ov">${esc(p.overview)}</p></section>` : ''}
${tagPages.length ? `<section class="card"><h2>이 장소가 어울리는 상황</h2><div class="chips">${tagPages.map(x => tagChip(r, x.cat.slug)).join('')}</div></section>` : ''}
<section class="card" id="loc"><h2>위치</h2><p class="addr">${esc(p.address || '주소 정보 없음')}</p><div class="map-links"><a class="btn btn-line" href="https://map.naver.com/p/search/${encodeURIComponent(p.name + ' ' + r.name)}" target="_blank" rel="noopener">네이버 지도</a>${p.lat ? `<a class="btn btn-line" href="https://map.kakao.com/link/map/${encodeURIComponent(p.name)},${p.lat},${p.lng}" target="_blank" rel="noopener">카카오맵</a>` : ''}<a class="btn btn-line" href="${kakaoTo}" target="_blank" rel="noopener">길찾기</a></div></section>
${picked.length ? `<section class="card">${secHd('함께 보면 좋은 근처 숙소')}<div class="grid2">${picked.map(l => `<a class="stay-card" ${affLink(l.affiliate_url, 'detail_nearby_card', { region: r.slug, place: p.short_id })}><div class="stay-img">${l.img ? `<img src="${l.img}" alt="${esc(l.title)}" loading="lazy">` : `<img src="/img/hero/${r.slug}.jpg" alt="" loading="lazy">`}<span class="badge-ad">제휴</span></div><div class="stay-body"><strong>${esc(l.title)}</strong><span class="stay-cta">객실·가격 보기 ›</span></div></a>`).join('')}</div><p class="disc">${DISCLOSURE}</p></section>` : ''}
${near.length ? `<section class="card" id="near"><h2>근처 가볼만한곳</h2><ul class="near">${near.map(([x, d]) => `<li><a href="${placeUrl(x)}"><img src="${esc(x.images[0])}" alt="" loading="lazy" width="72" height="72"><span><strong>${esc(x.name)}</strong><small>${typeKo(x)} · ${d < 1 ? Math.round(d * 1000) + 'm' : d.toFixed(1) + 'km'}${d < 1.2 ? ` · 걸어서 약 ${Math.max(1, Math.round(d * 1000 / 67))}분` : ''}</small></span></a></li>`).join('')}</ul></section>` : ''}
${sameCat.length ? `<section class="sec">${secHd(`${esc(fill(mainCat.cat.kw, r))} 다른 곳`, `/${r.slug}/${mainCat.cat.slug}`, `${mainCat.places.length}곳 전체 보기`)}<div class="hscroll">${sameCat.map(x => pcCard(x)).join('')}</div></section>` : ''}
${faqBlock(faqs)}
<p class="owner">이 매장의 사장님이신가요? <a href="/partner?from=${encodeURIComponent(url)}&biz=${encodeURIComponent(p.name)}">공식 정보 등록·수정 요청하기 ›</a></p>
</div><aside class="detail-side">${box}</aside></div></div>`;
  const ld = { '@context': 'https://schema.org', '@type': SCHEMA_TYPE(p), name: p.name, image: p.images.slice(0, 3), address: { '@type': 'PostalAddress', streetAddress: p.address, addressCountry: 'KR' }, url: SITE + url };
  if (p.lat) ld.geo = { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lng };
  if (p.phone) ld.telephone = p.phone;
  if (p.menu && p.type === 'restaurant') ld.servesCuisine = p.menu;
  const jl = [crumbLd(crumbs), ld];
  if (faqs.length) jl.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  write(url, layout({ title: `${p.name} - 운영시간·주차·장단점 정리 | ${r.name} ${typeKo(p)} | 놀러가`, desc, canonical: url, body, jsonld: jl, crumbs, back: mainCat ? [`${r.name} ${mainCat.cat.name} 목록으로`, `/${r.slug}/${mainCat.cat.slug}`] : null, regionSlug: r.slug, placeId: p.short_id, og: p.images[0], mbar, bodyClass: 'pg-detail' }));
}
fs.mkdirSync('src', { recursive: true });
fs.writeFileSync('src/place-map.json', JSON.stringify(placeMap));

// ---------- 페이지: 지역 허브 ----------
for (const r of active) {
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
  const seen = new Set();
  const rainy = pageOf(r.slug, 'rainy-day'), kids = pageOf(r.slug, 'kids'), fp = pageOf(r.slug, 'free-parking');
  const faqs = [
    rainy && [`${r.name}에서 비 올 때 갈 만한 곳은?`, `${rainy.places.slice(0, 3).map(p => p.name).join(', ')}처럼 실내에서 오래 머물 수 있는 곳이 좋아요. 전체 ${rainy.places.length}곳은 비올때 가이드에 있어요.`],
    kids && [`${r.name}에서 아이와 가기 좋은 곳은?`, `${kids.places.slice(0, 3).map(p => p.name).join(', ')} 등 ${kids.places.length}곳을 아이와 가볼만한곳 가이드에 모았어요.`],
    fp && [`${r.name} 무료주차 되는 관광지가 있나요?`, `공공데이터에 무료주차로 적힌 곳 ${fp.places.length}곳을 따로 정리했어요. ${fp.places.slice(0, 2).map(p => p.name).join(', ')} 등이 있어요.`],
    [`${r.name} 장소 정보는 언제 기준인가요?`, `한국관광공사 TourAPI 공공데이터를 ${BUILD_DATE} 기준으로 반영했어요. 운영시간과 휴무는 바뀔 수 있으니 방문 전 확인하세요.`]
  ].filter(Boolean);
  const body = `<section class="hub-hero" style="--hero:url('${imgOr(`img/hero/${r.slug}.jpg`, (ps[0] || {}).images?.[0] || '')}')"><div class="wrap"><h1>${esc(r.name)} 가볼만한곳</h1><p>${esc(r.tagline)}. ${esc(r.intro)}</p></div></section>
<nav class="htabs"><div class="wrap"><a href="#situ">상황별</a><a href="#top">대표 명소</a><a href="#sights">볼거리</a>${eats.length ? '<a href="#eats">맛집·카페</a>' : ''}<a href="#stay">숙소</a><a href="#guide">가이드</a></div></nav>
<div class="wrap">
<p class="stat">장소 ${total}곳 · 상황 가이드 ${pgs.length}개 · 최근 업데이트 ${BUILD_DATE}</p>
<section class="sec" id="situ">${secHd(`${esc(r.name)} 상황별 바로가기`)}<div class="situ-tiles">${pgs.map(x => `<a href="/${r.slug}/${x.cat.slug}"><i>${x.cat.icon}</i><span><strong>${esc(x.cat.name)}</strong><small>${x.places.length}곳</small></span></a>`).join('')}</div></section>
${top3.length ? `<section class="sec" id="top">${secHd(`${esc(r.name)} 대표 명소 TOP 3`)}<div class="grid3">${top3.map((p, i) => pcCard(p, { rank: i + 1, square: true })).join('')}</div><p class="note">지역 대표 명소 중 공공데이터 정보가 충실한 곳 순이에요. 광고와 무관해요.</p></section>` : ''}
${featured.map((pg, k) => `<section class="sec">${secHd(`${pg.cat.icon} ${esc(fill(pg.cat.kw, r))}`, `/${r.slug}/${pg.cat.slug}`, `전체 ${pg.places.length}곳 보기`)}<div class="hscroll">${pg.places.slice(0, 8).map(p => pcCard(p, { square: true })).join('')}</div></section>${k === 1 ? lodgingRow(r, 'hub_lodging', 4, 'stay') : ''}`).join('')}
${featured.length < 2 ? lodgingRow(r, 'hub_lodging', 4, 'stay') : ''}
${sights.length ? `<section class="sec" id="sights">${secHd(`${esc(r.name)} 볼거리`)}<div class="grid4">${sights.map(p => pcCard(p)).join('')}</div></section>` : ''}
${eats.length ? `<section class="sec" id="eats">${secHd(`${esc(r.name)} 맛집·카페`, pageOf(r.slug, 'food') ? `/${r.slug}/food` : '', '맛집 가이드')}<div class="grid4">${eats.map(p => pcCard(p)).join('')}</div></section>` : ''}
${courses.length ? `<section class="sec">${secHd(`${esc(r.name)} 반나절 코스`, `/${r.slug}/half-day-course`, '코스 전체 보기')}<div class="bundles">${courses.map((co, k) => bundleCard(r, co, k)).join('')}</div></section>` : ''}
${hubRel.length ? `<section class="sec rel">${secHd(`${esc(r.local_site?.name || '')}에서 많이 본 글`, esc(r.local_site?.url || ''), esc(r.local_site?.name || ''))}<ul class="rel-list">${hubRel.filter(x => !seen.has(x.title) && seen.add(x.title)).map(x => `<li><a href="${esc(x.url)}">${esc(x.title)}</a></li>`).join('')}</ul></section>` : ''}
${faqBlock(faqs)}
<section class="sec cluster" id="guide"><h2>${esc(r.name)} 조건별 가이드 전체</h2><ol>${pgs.map(x => `<li><a href="/${r.slug}/${x.cat.slug}">${esc(fill(x.cat.kw, r))}</a> <small>${x.places.length}곳</small></li>`).join('')}</ol>
<h3 class="sub-h">다른 지역</h3><ol>${active.filter(x => x !== r).map(x => `<li><a href="/${x.slug}">${esc(x.name)} 가볼만한곳</a></li>`).join('')}</ol></section>
${partnerBanner(url)}</div>`;
  const jl = [crumbLd([['홈', '/'], [r.name, url]]), { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  write(url, layout({ title: `${r.name} 가볼만한곳 상황별 정리 - 비올때·아이와·무료주차 | 놀러가`, desc: cut(`${r.name} 여행지 ${total}곳을 비 올 때, 아이와, 무료주차, 애견동반 같은 상황별로 나눴어요. 주차·휴무·예약 팁까지 한 번에 확인하세요.`, 155), canonical: url, body, jsonld: jl, crumbs: [['홈', '/'], [r.name, url]], regionSlug: r.slug, og: imgOr(`img/hero/${r.slug}.jpg`, '/img/og/default.jpg'), bodyClass: 'pg-hub' }));
}

// ---------- 홈 ----------
{
  const popular = ['rainy-day', 'kids', 'free-parking', 'pet', 'indoor-date', 'half-day-course', 'easy-parking-cafe', 'breakfast', 'nature-walk', 'night-view', 'free-admission', 'food'].filter(s => PAGES.some(p => p.cat.slug === s)).slice(0, 12);
  const J = REL.japan || {};
  const curation = [['gangneung', 'rainy-day'], ['cheonan', 'kids'], ['sokcho', 'free-parking'], ['gangneung', 'pet']].map(([a, b]) => pageOf(a, b)).filter(Boolean);
  const popularPlaces = active.flatMap(r => (PLACES[r.slug] || []).filter(p => ['attraction', 'culture'].includes(p.type)).sort((a, b) => score(b) - score(a)).slice(0, 4));
  const firstCourses = active.map(r => [r, buildCourses(r.slug)[0]]).filter(([, c]) => c);
  const situImg = s => imgOr(`img/situ/${s}.jpg`, (PAGES.find(p => p.cat.slug === s)?.places[0]?.images[0]) || '');
  const body = `<section class="home-hero" style="--hero:url('${imgOr('img/hero/home.jpg', '')}')"><div class="wrap"><h1>오늘 어디 놀러가?<br><span>상황만 고르면 갈 곳이 나와요</span></h1>
<form class="hero-search" onsubmit="return false"><label class="sr" for="hsRegion">지역</label><select id="hsRegion">${active.map(r => `<option value="${r.slug}">${r.name}</option>`).join('')}</select><label class="sr" for="hsCat">상황</label><select id="hsCat">${popular.map(s => `<option value="${s}">${(catBy[s] || HALF).name}</option>`).join('')}</select><button type="button" class="btn btn-aff" id="hsGo">찾기</button></form></div></section>
<div class="wrap">
<section class="sec"><div class="situ-chips">${popular.map(s => { const c = catBy[s] || HALF; return `<a class="chip" href="/${active[0].slug}/${s}" data-situ="${s}">${c.icon} ${esc(c.name)}</a>`; }).join('')}</div></section>
<section class="sec">${secHd('지역으로 찾기')}<div class="region-grid">${active.map(r => `<a class="region-card" href="/${r.slug}"><img src="${imgOr(`img/hero/${r.slug}.jpg`, (PLACES[r.slug][0] || {}).images?.[0] || '')}" alt="${esc(r.name)} 여행" loading="lazy" width="72" height="72"><div><strong>${esc(r.name)}</strong><span>${esc(r.tagline)}</span><em>장소 ${(PLACES[r.slug] || []).length}곳 · 가이드 ${pagesOf(r.slug).length}개</em></div></a>`).join('')}</div>
<p class="region-line">곧 열려요: ${REGIONS.filter(r => !r.active).map(r => esc(r.name)).join(' · ')}</p></section>
<section class="sec">${secHd('상황으로 찾기')}<div class="situ-grid">${popular.map(s => { const c = catBy[s] || HALF; const n = PAGES.filter(p => p.cat.slug === s).reduce((a, p) => a + p.places.length, 0); return `<div class="situ-tile"><img src="${esc(situImg(s))}" alt="" loading="lazy"><div class="st-txt"><strong>${c.icon} ${esc(c.name)}</strong><small>${n}곳</small><p>${active.map(r => pageOf(r.slug, s) ? `<a href="/${r.slug}/${s}">${r.name}</a>` : '').join('')}</p></div></div>`; }).join('')}</div></section>
${curation.map((pg, k) => `<section class="sec cur"><a class="cur-hd" href="/${pg.region.slug}/${pg.cat.slug}"><b>${k + 1}.</b> ${esc(fill(pg.cat.kw, pg.region))} <span>›</span></a><div class="hscroll">${pg.places.slice(0, 8).map(p => pcCard(p, { square: true })).join('')}</div></section>`).join('')}
${firstCourses.length ? `<section class="sec">${secHd('반나절이면 충분한 코스')}<div class="bundles">${firstCourses.map(([r, co]) => bundleCard(r, co, 0)).join('')}</div></section>` : ''}
<section class="sec">${secHd('많이 찾는 명소')}<div class="grid4">${popularPlaces.slice(0, 12).map(p => pcCard(p)).join('')}</div></section>
${lodgingRow(active.find(r => r.slug === 'cheonan') || active[0], 'home_lodging')}
${J.cities?.length ? `<section class="sec">${secHd('해외는 일본부터: 일본 여행 놀러가', 'https://japan.noluga.com/', '전체 보기')}<div class="hscroll">${J.cities.map(c => `<a class="jp-card" href="${esc(c.url)}">${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : ''}<strong>${esc(c.title)}</strong></a>`).join('')}</div><ul class="rel-list">${(J.guides || []).slice(0, 6).map(g => `<li><a href="${esc(g.url)}">${esc(g.title)}</a></li>`).join('')}</ul></section>` : ''}
${partnerBanner('/')}
<section class="sec cluster"><h2>지역별 가볼만한곳</h2><ol>${PAGES.filter(p => p.indexable).sort((a, b) => b.places.length - a.places.length).slice(0, 24).map(p => `<li><a href="/${p.region.slug}/${p.cat.slug}">${esc(fill(p.cat.kw, p.region))}</a></li>`).join('')}</ol></section>
<section class="sec"><div class="net"><a href="https://cheonan.noluga.com/"><strong>천안 놀러가</strong><span>천안 동네별 맛집·숙소·가볼만한곳</span></a><a href="https://japan.noluga.com/"><strong>일본 여행 놀러가</strong><span>일본 도시별 여행 준비 가이드</span></a></div></section></div>`;
  write('/', layout({ title: '놀러가 - 비올때·아이와·무료주차, 상황별 국내 여행지 가이드', desc: '강릉·속초·천안 여행지를 비 올 때, 아이와, 무료주차, 애견동반 같은 상황별로 골라 드려요. 장점·단점·주차 팁과 예약 정보까지 한 번에.', canonical: '/', body, jsonld: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: '놀러가', url: SITE + '/', publisher: { '@type': 'Organization', name: '놀러가', url: SITE } }], bodyClass: 'pg-home' }));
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
simple('/about', '놀러가 소개', '놀러가 소개', `<p>놀러가는 "비 올 때 어디 가지?", "아기의자 있는 식당 있나?"처럼 여행 중 실제로 막히는 조건을 기준으로 장소를 골라 주는 국내 여행 가이드예요.</p><h2>정보는 이렇게 모아요</h2><p>장소 기본 정보(주소·운영시간·휴무·주차)와 사진은 한국관광공사 TourAPI 공개 데이터를 쓰고, 장점·주의점·주차 팁은 이 공개 정보를 바탕으로 정리해요. 직접 다녀오지 않은 곳을 다녀온 것처럼 쓰지 않아요.</p><h2>정보 충실도란?</h2><p>목록과 상세에 보이는 "정보 충실도"는 운영시간·주차·사진·소개 같은 공공데이터 항목이 얼마나 채워졌는지 보여 주는 놀러가 자체 지수예요. 맛이나 만족도 평점이 아니에요.</p><h2>지역 확장</h2><p>강릉·속초·천안을 시작으로 제주·경주·여수, 이어서 가평·양양·공주·아산·전주로 넓혀 갈 예정이에요.</p><h2>함께 운영하는 사이트</h2><ul><li><a href="https://cheonan.noluga.com/">천안 놀러가</a>: 천안 동네별 맛집·숙소·가볼만한곳</li><li><a href="https://japan.noluga.com/">일본 여행 놀러가</a>: 일본 도시별 여행 준비</li></ul><p>문의: contact@noluga.com</p>`, '놀러가는 상황별 국내 여행지 가이드예요. 정보 수집 원칙과 운영 사이트를 소개해요.');
simple('/affiliate-policy', '제휴·광고 정책', '제휴·광고 정책', `<p>숙소 예약 버튼과 숙소 카드의 링크는 세시간전 크리에이터 활동을 통해 제공돼요. 이 링크로 예약하면 세시간전에서 놀러가에 수수료가 지급돼요.</p><p>놀러가의 일부 예약 버튼과 숙소 카드는 제휴 링크예요. 이용자가 이 링크로 예약하면 놀러가가 판매처로부터 수수료를 받을 수 있지만, 이용자가 내는 금액은 같아요.</p><p>제휴 영역에는 '제휴' 표시와 안내 문구를 함께 붙여요. 유료 입점 업체는 '추천' 또는 '광고' 표시를 붙이고, 목록 순서와 장점·주의점 정리는 광고 여부와 관계없이 같은 기준으로 써요.</p>`, '놀러가의 제휴 링크와 유료 입점 표시 원칙이에요.');
simple('/privacy', '개인정보처리방침', '개인정보처리방침', `<p>놀러가(noluga.com)는 입점·광고 문의 처리에 필요한 최소한의 정보만 받아요.</p><h2>수집 항목과 목적</h2><p>업체명, 지역·업종, 연락처, 참고 URL, 문의 내용. 입점·광고 상담 회신에만 써요.</p><h2>보관 기간</h2><p>상담 종료 후 1년 보관 뒤 지워요. 법령상 보관 의무가 있으면 그 기간을 따라요.</p><h2>쿠키와 분석 도구</h2><p>방문 통계와 제휴 링크 클릭 집계를 위해 쿠키 또는 비슷한 기술을 쓸 수 있어요. 저장 버튼으로 고른 장소는 이 기기 브라우저에만 저장돼요.</p><h2>문의</h2><p>contact@noluga.com</p>`, '놀러가 개인정보처리방침.');

// 404
fs.writeFileSync(path.join(OUT, '404.html'), layout({ title: '페이지를 찾을 수 없어요 | 놀러가', desc: '요청한 페이지가 없어요.', canonical: '/404', noindex: true, body: `<div class="wrap prose"><h1>페이지를 찾을 수 없어요</h1><p>주소가 바뀌었거나 지워진 페이지예요.</p><div class="chips">${active.map(r => `<a class="chip" href="/${r.slug}">${r.name} 가이드</a>`).join('')}</div></div>` }));

// ---------- 검색 인덱스 ----------
fs.writeFileSync(path.join(OUT, 'search-index.json'), JSON.stringify([
  ...active.map(r => ({ t: `${r.name} 가볼만한곳`, u: `/${r.slug}`, k: '지역', r: r.name })),
  ...PAGES.map(p => ({ t: fill(p.cat.kw, p.region), u: `/${p.region.slug}/${p.cat.slug}`, k: '가이드', r: p.region.name, n: p.places.length })),
  ...ALL.map(p => ({ t: p.name, u: placeUrl(p), k: typeKo(p), r: p.region_name, d: dong(p) }))
]));

// ---------- sitemap / robots ----------
const urls = [['/', BUILD_DATE], ...active.map(r => [`/${r.slug}`, BUILD_DATE]), ...PAGES.filter(p => p.indexable).map(p => [`/${p.region.slug}/${p.cat.slug}`, BUILD_DATE]), ...ALL.map(p => [placeUrl(p), String(p.modified || '').slice(0, 8).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') || BUILD_DATE]), ['/partner', BUILD_DATE], ['/about', BUILD_DATE]];
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `<url><loc>${SITE}${encodeURI(u)}</loc><lastmod>${d}</lastmod></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
// 오래된 페이지 정리: 지역 폴더와 place 폴더에서 이번에 만들지 않은 html 삭제
let removed = 0;
for (const dir of [...active.map(r => path.join(OUT, r.slug)), path.join(OUT, 'place')]) {
  if (!exists(dir)) continue;
  for (const f of fs.readdirSync(dir)) { const fp = path.resolve(dir, f); if (f.endsWith('.html') && !WRITTEN.has(fp)) { fs.unlinkSync(fp); removed++; } }
}
if (removed) console.log('stale pages removed', removed);
fs.writeFileSync('data/build-report.json', JSON.stringify({ date: BUILD_DATE, places: ALL.length, pages: PAGES.map(p => ({ url: `/${p.region.slug}/${p.cat.slug}`, n: p.places.length, indexable: p.indexable })) }, null, 1));
console.log('places', ALL.length, 'pages', PAGES.length, 'indexable', PAGES.filter(p => p.indexable).length, 'sitemap', urls.length);
for (const r of active) console.log(r.slug, pagesOf(r.slug).map(p => `${p.cat.slug}:${p.places.length}`).join(' '));


