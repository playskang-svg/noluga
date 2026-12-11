// TourAPI 반복정보(detailInfo2) 보강: TOURAPI_KEY=... node scripts/fill-info.mjs [--cache 파일] [--apply-only]
// - data/places/{region}.json 의 장소 집합·이름·슬러그·short_id·태그·이미지·지역은 건드리지 않고 아래 필드만 채운다.
//   extra_info  : [[항목명, 내용], ...] detailInfo2 원문 정리(HTML 제거, <br> → ' / ').
//                 숙소는 객실별 [객실: 이름, 크기·인원·시설] (요금 제외)
//   rooms_info  : 숙소 객실 요금 등 구조화 정보(TourAPI 작성 시점 기준 참고값. 실시간 가격 아님)
//   fee         : 비어 있을 때만 detailIntro2 usefee/usefeeleports → detailInfo2 입장료·이용요금·관람료 항목
//   parking_info: 비어 있을 때만 detailIntro2 주차 필드 → detailInfo2 주차 항목
//   parking_fee : parking_info 에 요금 정보가 없을 때 detailIntro2 parkingfee/parkingfeeleports → detailInfo2 주차요금 항목
//   reservation : 비어 있을 때만 detailIntro2 예약 필드 → detailInfo2 예약 항목
//   detailIntro2 가 비어 있던 장소는 detailIntro2 를 다시 받아 빈 필드(운영시간·휴무 등)를 normalize 와 같은 규칙으로 채운다.
// - 진행 상황은 캐시 파일(기본 data/raw/info-cache.json)에 저장되어 다시 실행하면 이어서 받는다. 하루 호출 한도에 걸리면 저장 후 멈춘다.
// - normalize.mjs 를 다시 돌리면 이 필드가 사라지므로, 그 뒤에는 `node scripts/fill-info.mjs --apply-only` 로 캐시에서 다시 채운다.
import fs from 'node:fs';
import path from 'node:path';

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const APPLY_ONLY = process.argv.includes('--apply-only');
const KEY = process.env.TOURAPI_KEY; if (!KEY && !APPLY_ONLY) throw new Error('TOURAPI_KEY 필요 (캐시만 반영하려면 --apply-only)');
const B = 'https://apis.data.go.kr/B551011/KorService2/';
// 대상 지역: NOLUGA_REGIONS=jeju,busan (없으면 config/regions.json 에서 파일이 있는 지역 전부)
const REGION_CFG = JSON.parse(fs.readFileSync('config/regions.json', 'utf8')).regions;
const PICK = (process.env.NOLUGA_REGIONS || '').split(',').map(s => s.trim()).filter(Boolean);
const REGIONS = REGION_CFG.map(r => r.slug).filter(s => (PICK.length ? PICK.includes(s) : true) && fs.existsSync(`data/places/${s}.json`));
const CACHE = arg('--cache') || process.env.NOLUGA_INFO_CACHE || 'data/raw/info-cache.json';
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const exists = f => fs.existsSync(f);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cache = exists(CACHE) ? read(CACHE) : { info: {}, intro: {} };
cache.info ||= {}; cache.intro ||= {};
const saveCache = () => { fs.mkdirSync(path.dirname(path.resolve(CACHE)), { recursive: true }); fs.writeFileSync(CACHE, JSON.stringify(cache)); };

class QuotaError extends Error {}
async function call(op, params) {
  const q = new URLSearchParams({ MobileOS: 'ETC', MobileApp: 'noluga', _type: 'json', ...params });
  let n429 = 0;
  for (let t = 0; t < 7; t++) {
    await sleep(160);
    let r, text;
    try { r = await fetch(`${B}${op}?serviceKey=${KEY}&${q}`); text = await r.text(); }
    catch { await sleep(1000 * (t + 1)); continue; }
    if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS|EXCEEDS_ERROR/i.test(text)) throw new QuotaError(`${op}: 일일 호출 한도 초과`);
    if (r.status === 429) { n429++; await sleep(2000 * (t + 1)); continue; }
    if (/SERVICE_KEY_IS_NOT_REGISTERED|INVALID_REQUEST_PARAMETER|SERVICE ACCESS DENIED/i.test(text)) throw new Error(`${op}: 키 또는 요청 오류`);
    let j; try { j = JSON.parse(text); } catch { await sleep(1000 * (t + 1)); continue; }
    const code = j?.response?.header?.resultCode;
    if (code === '22') throw new QuotaError(`${op}: 일일 호출 한도 초과`);
    if (code && code !== '0000') return { ok: false, items: [], code };
    const it = j?.response?.body?.items?.item;
    return { ok: true, items: Array.isArray(it) ? it : it ? [it] : [] };
  }
  if (n429 >= 5) throw new QuotaError(`${op}: 429가 계속됨(한도 또는 속도 제한)`);
  return { ok: false, items: [] };
}

// ---------- 정리 규칙 ----------
const clean = s => String(s ?? '')
  .replace(/<br\s*\/?>/gi, ' / ').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&')
  .replace(/[\r\n\t]+/g, ' / ').replace(/\s+/g, ' ').replace(/(\s*\/\s*){2,}/g, ' / ').replace(/^(\s*\/\s*)+|(\s*\/\s*)+$/g, '').trim();
const meaningful = v => (v && !/^(0|-|\.)$/.test(v) ? v : '');
// 줄바꿈 없이 붙어 온 요금표(모두 원문 그대로, 구분자만 추가): '[개인]- 어른 2,500원- 청소년' → '[개인] / - 어른 2,500원 / - 청소년'
const tidyText = s => {
  let t = clean(s);
  if (/^"[\s\S]*"$/.test(t)) t = t.slice(1, -1).trim(); // 전체를 감싼 따옴표
  if (/^"[^"]*$/.test(t)) t = t.slice(1); if (/^[^"]*"$/.test(t)) t = t.slice(0, -1); // 짝 없는 따옴표
  return t.replace(/(\d원)(?=[가-힣])(?!(씩|이|부터|까지|으로|입니다|정도|대|선|권|짜리|미만|이상|이하|당|에|을|은|의|과|와|만|도|이며|입|추가|할인))/g, '$1 / ')
    .replace(/(원|\]|무료)- (?=\S)/g, '$1 / - ').replace(/원(?=\[)/g, '원 / ').replace(/([^\s\/])※/g, '$1 / ※').replace(/\s+/g, ' ').trim();
};
// '입 장 료' 처럼 글자 사이가 띄어진 항목명은 붙이고, 읽기 어려운 항목명은 바꾼다
const RENAME = { 내국인예약안내: '예약 안내', 한국어안내서비스: '한국어 안내 서비스', 외국어안내서비스: '외국어 안내 서비스', 이용가능시설: '이용 가능 시설', 시설이용료: '시설 이용료', 대관안내: '대관 안내', 할인정보: '할인 정보', 부대시설: '부대시설', 주요시설: '주요 시설', 체험프로그램: '체험 프로그램', 주차요금: '주차요금' };
const cleanName = s => { const c = clean(s); const tight = c.replace(/\s+/g, ''); const n = /^(\S\s)+\S$/.test(c) || tight.length <= 8 ? tight : c; return RENAME[n.replace(/\s+/g, '')] || n; };
// 예약 값이 전화번호·주소·한 단어뿐이면 뜻이 보이게 앞에 말을 붙인다(내용은 그대로)
const tidyReservation = v => /^[\d\s()-]{7,}$/.test(v) || /^(https?:\/\/|www\.)\S+$/i.test(v) ? `예약 안내: ${v}` : /^(가능|불가|불가능|필요|필수|없음)$/.test(v) ? `예약 ${v}` : v;
const pick = (o, ...ks) => { for (const k of ks) { const v = clean(o?.[k]); if (v && v !== '0') return v; } return ''; };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trim() + '…' : s);

const AMENITY = { roombathfacility: '욕실', roombath: '욕조', roomhometheater: '홈시어터', roomaircondition: '에어컨', roomtv: 'TV', roompc: 'PC', roomcable: '케이블TV', roominternet: '인터넷', roomrefrigerator: '냉장고', roomtoiletries: '세면도구', roomsofa: '소파', roomcook: '취사도구', roomtable: '테이블', roomhairdryer: '드라이기' };
const num = v => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
function roomsFrom(items) {
  const rooms = [], pairs = [];
  for (const m of items) {
    const title = clean(m.roomtitle); if (!title) continue;
    const size = num(m.roomsize2) ? `${num(m.roomsize2)}㎡` : num(m.roomsize1) ? `${num(m.roomsize1)}평` : '';
    const base = num(m.roombasecount), max = num(m.roommaxcount), count = num(m.roomcount);
    const amen = Object.entries(AMENITY).filter(([k]) => String(m[k]).toUpperCase() === 'Y').map(([, v]) => v);
    const fees = Object.fromEntries([['offseason_weekday', m.roomoffseasonminfee1], ['offseason_weekend', m.roomoffseasonminfee2], ['peak_weekday', m.roompeakseasonminfee1], ['peak_weekend', m.roompeakseasonminfee2]].map(([k, v]) => [k, num(v)]).filter(([, v]) => v));
    const intro = clean(m.roomintro);
    const note = /^※/.test(intro) ? intro : '';
    const desc = note ? '' : intro;
    const text = [size, base || max ? `기준 ${base || '-'}인 / 최대 ${max || '-'}인` : '', count ? `${count}실` : '', amen.length ? `시설: ${amen.join(', ')}` : '', desc ? cut(desc, 160) : ''].filter(Boolean).join(' · ');
    rooms.push({ title, ...(size && { size }), ...(base && { base }), ...(max && { max }), ...(count && { count }), ...(amen.length && { amenities: amen }), ...(Object.keys(fees).length && { fees }), ...(desc && { intro: cut(desc, 300) }), ...(note && { note }) });
    if (text) pairs.push([`객실: ${title}`, text]);
  }
  return { rooms: rooms.slice(0, 12), pairs: pairs.slice(0, 8) };
}
function pairsFrom(items) {
  const seen = new Set(); const out = [];
  for (const m of items) {
    if (m.infoname === undefined) continue;
    const n = cleanName(m.infoname), t = meaningful(tidyText(m.infotext));
    if (!n || !t) continue;
    const k = n + '|' + t; if (seen.has(k)) continue; seen.add(k);
    out.push([n, cut(t, 500)]);
  }
  return out;
}

const hasFee = s => /요금|유료|무료|\d\s*원|원\s*\/|시간당|최초\s*\d/.test(s || '');
const FEE_NAME = /입장료|이용요금|이용료|관람료|체험료|요금/;
function enrich(p, infoItems, intro, introRefetched, stat) {
  const before = JSON.stringify(p);
  const isRoom = String(p.content_type_id) === '32' || infoItems.some(m => m.roomtitle !== undefined);
  let pairs = pairsFrom(infoItems);
  if (isRoom) {
    const { rooms, pairs: rp } = roomsFrom(infoItems);
    pairs = [...pairs, ...rp];
    if (rooms.length) p.rooms_info = rooms; else delete p.rooms_info;
  }
  if (pairs.length) p.extra_info = pairs; else delete p.extra_info;

  // detailIntro2 를 새로 받은 장소: normalize 와 같은 필드 규칙으로 빈 값만 채움
  if (introRefetched && intro) {
    const fillIf = (k, v) => { if (!p[k] && v) { p[k] = v; stat.intro_fields++; } };
    fillIf('opening_hours', pick(intro, 'usetime', 'opentimefood', 'usetimeculture', 'usetimeleports', 'opentime'));
    fillIf('rest_day', pick(intro, 'restdate', 'restdatefood', 'restdateculture', 'restdateleports', 'restdateshopping'));
    fillIf('stroller', pick(intro, 'chkbabycarriage', 'chkbabycarriageculture', 'chkbabycarriageleports', 'chkbabycarriageshopping'));
    fillIf('menu', pick(intro, 'firstmenu')); fillIf('menu_more', pick(intro, 'treatmenu')); fillIf('packing', pick(intro, 'packing'));
    fillIf('checkin', pick(intro, 'checkintime')); fillIf('checkout', pick(intro, 'checkouttime')); fillIf('rooms', pick(intro, 'roomtype')); fillIf('subfacility', pick(intro, 'subfacility'));
    fillIf('exp_guide', pick(intro, 'expguide')); fillIf('exp_age', pick(intro, 'expagerange', 'expagerangeleports')); fillIf('spendtime', pick(intro, 'spendtime'));
    fillIf('fairday', pick(intro, 'fairday')); fillIf('saleitem', pick(intro, 'saleitem'));
    if (!p.phone) fillIf('phone', pick(intro, 'infocenter', 'infocenterfood', 'infocenterculture', 'infocenterleports', 'infocenterlodging', 'infocentershopping'));
  }

  // 이용요금
  if (!p.fee) {
    const fp = pairs.find(([n]) => FEE_NAME.test(n) && !/주차/.test(n) && !/^객실:/.test(n));
    const v = pick(intro, 'usefee', 'usefeeleports') || (fp ? fp[1] : '');
    if (v) p.fee = cut(v.length < 20 ? v.replace(/^※\s*/, '') : v, 300);
  }
  // 주차
  const parkPair = pairs.find(([n]) => /주차/.test(n) && !/요금|주차료/.test(n));
  const parkFeePair = pairs.find(([n]) => /주차\s*요금|주차료/.test(n)) || (parkPair && hasFee(parkPair[1]) ? parkPair : null);
  const parkFeeIntro = pick(intro, 'parkingfee', 'parkingfeeleports');
  if (!p.parking_info) {
    const base = pick(intro, 'parking', 'parkingfood', 'parkingculture', 'parkingleports', 'parkinglodging', 'parkingshopping') || (parkPair ? parkPair[1] : '');
    const fee = parkFeeIntro || (parkFeePair && parkFeePair !== parkPair ? parkFeePair[1] : '');
    const v = [base, fee && fee !== base ? `요금: ${fee}` : ''].filter(Boolean).join(' · ');
    if (v) p.parking_info = cut(v, 300);
  }
  if (!hasFee(p.parking_info)) {
    const v = parkFeeIntro || (parkFeePair ? parkFeePair[1] : '');
    if (v && !(p.parking_info || '').includes(v)) p.parking_fee = cut(v, 200); else delete p.parking_fee;
  } else delete p.parking_fee;
  // 예약
  if (!p.reservation) {
    const rp = pairs.find(([n]) => /예약/.test(n));
    const v = pick(intro, 'reservationfood', 'reservation', 'reservationlodging') || (rp ? rp[1] : '');
    if (v) p.reservation = cut(tidyReservation(v), 300);
  }
  if (JSON.stringify(p) !== before) stat.changed++;
}

// ---------- 실행 ----------
const STAT = {};
const count = (P, k) => P.filter(p => (Array.isArray(p[k]) ? p[k].length : p[k] && String(p[k]).trim())).length;
const FIELDS = ['fee', 'parking_info', 'parking_fee', 'extra_info', 'reservation', 'opening_hours', 'rest_day'];
let quota = null;
for (const region of REGIONS) {
  const file = `data/places/${region}.json`;
  const P = read(file);
  const rawFile = `data/raw/${region}.json`;
  const raw = exists(rawFile) ? read(rawFile) : { detail: [] };
  const rawById = new Map(raw.detail.map(x => [String(x.contentid), x]));
  const guard = JSON.stringify(P.map(p => [p.external_id, p.slug, p.short_id, p.name, p.region, p.tags, p.images]));
  const stat = STAT[region] = { places: P.length, before: Object.fromEntries(FIELDS.map(k => [k, count(P, k)])), fetched_info: 0, fetched_intro: 0, missing_info: 0, intro_fields: 0, changed: 0 };

  if (!APPLY_ONLY && !quota) {
    const todo = P.filter(p => !cache.info[String(p.external_id)]);
    let idx = 0, n = 0;
    async function worker() {
      while (idx < todo.length && !quota) {
        const p = todo[idx++]; const id = String(p.external_id);
        try {
          const res = await call('detailInfo2', { contentId: id, contentTypeId: String(p.content_type_id) });
          if (res.ok) { cache.info[id] = { at: new Date().toISOString(), items: res.items }; stat.fetched_info++; }
          const rx = rawById.get(id);
          const hasIntro = rx && rx.intro && Object.keys(rx.intro).length > 2;
          if (!hasIntro && !cache.intro[id]) {
            const ir = await call('detailIntro2', { contentId: id, contentTypeId: String(p.content_type_id) });
            if (ir.ok) { cache.intro[id] = { at: new Date().toISOString(), item: ir.items[0] || {} }; stat.fetched_intro++; }
          }
        } catch (e) { if (e instanceof QuotaError) { quota = e.message; break; } throw e; }
        if (++n % 25 === 0) { saveCache(); console.log(region, 'fetched', n, '/', todo.length); }
      }
    }
    await Promise.all([worker(), worker()]);
    saveCache();
  }

  for (const p of P) {
    const id = String(p.external_id);
    const c = cache.info[id];
    if (!c) { stat.missing_info++; continue; }
    const rx = rawById.get(id);
    const refetched = cache.intro[id]?.item;
    const intro = refetched && Object.keys(refetched).length ? refetched : (rx?.intro || {});
    enrich(p, c.items || [], intro, !!(refetched && Object.keys(refetched).length), stat);
  }
  // 안전장치: 장소 집합과 식별 필드가 그대로인지 확인한 뒤 저장
  const after = JSON.stringify(P.map(p => [p.external_id, p.slug, p.short_id, p.name, p.region, p.tags, p.images]));
  if (after !== guard) throw new Error(`${region}: 식별 필드가 바뀌어 저장하지 않음`);
  fs.writeFileSync(file, JSON.stringify(P, null, 1));
  stat.after = Object.fromEntries(FIELDS.map(k => [k, count(P, k)]));
}
console.log(JSON.stringify(STAT, null, 1));
if (quota) { console.log('중단:', quota, '— 내일 같은 명령으로 다시 실행하면 이어서 받습니다.'); process.exitCode = 2; }
