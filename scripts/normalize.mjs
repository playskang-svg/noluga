// raw TourAPI → data/places/{region}.json (PRD places 스키마 + 상황 태그)
import fs from 'node:fs';
import { romanize } from './romanize.mjs';
// 대상 지역: NOLUGA_REGIONS=jeju,busan (없으면 config/regions.json 에서 파일이 있는 지역 전부)
const REGION_CFG = JSON.parse(fs.readFileSync('config/regions.json', 'utf8')).regions;
const PICK = (process.env.NOLUGA_REGIONS || '').split(',').map(s => s.trim()).filter(Boolean);
const REG = REGION_CFG.map(r => r.slug).filter(s => (PICK.length ? PICK.includes(s) : true) && fs.existsSync(`data/raw/${s}.json`));
const strip = s => (s || '').replace(/<br\s*\/?>/gi, ' / ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const pick = (o, ...ks) => { for (const k of ks) { const v = strip(o?.[k]); if (v && v !== '0') return v; } return ''; };
function shortId(cid) { let h = 2166136261; for (const c of 'nlg' + cid) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).slice(0, 6).padStart(6, '0'); }
const TYPE = { '12': 'attraction', '14': 'culture', '28': 'leisure', '32': 'stay', '38': 'shopping', '39': 'restaurant' };
const INDOOR = /박물관|미술관|기념관|전시|체험관|아쿠아|과학관|도서관|갤러리|실내|키즈카페|플라자|아트|공연|센터|문화관|홍보관|기록관|영화|볼링|VR|방탈출|쇼핑|백화점|아울렛/;
const NATURE = /해변|해수욕장|공원|숲|산|호수|계곡|둘레길|산책|폭포|습지|정원|수목원|등대|해안|바다|저수지|오름|길$/;
function minutesOpen(s) { const m = s.match(/(\d{1,2})\s*[:시]\s*(\d{2})?/); if (!m) return null; return +m[1] * 60 + (+m[2] || 0); }
for (const region of REG) {
  const raw = JSON.parse(fs.readFileSync(`data/raw/${region}.json`, 'utf8'));
  const out = [];
  for (const x of raw.detail) {
    if (!x._done) continue;
    const c = x.common || {}, i = x.intro || {};
    const t = x.contenttypeid, type = TYPE[t];
    const name = strip(x.title).replace(/\s*\(.*?\)\s*$/, '').trim() || strip(x.title);
    const l3 = x.lclsSystm3 || c.lclsSystm3 || '';
    const isCafe = /^FD05/.test(l3) || x.cat3 === 'A05020900' || /카페|커피|베이커리|빵/.test(name);
    const parking = pick(i, 'parking', 'parkingfood', 'parkingculture', 'parkingleports', 'parkinglodging', 'parkingshopping');
    const parkingFee = pick(i, 'parkingfee', 'parkingfeeleports');
    const hours = pick(i, 'usetime', 'opentimefood', 'usetimeculture', 'usetimeleports', 'opentime');
    const rest = pick(i, 'restdate', 'restdatefood', 'restdateculture', 'restdateleports', 'restdateshopping');
    const fee = pick(i, 'usefee', 'usefeeleports');
    const stroller = pick(i, 'chkbabycarriage', 'chkbabycarriageculture', 'chkbabycarriageleports', 'chkbabycarriageshopping');
    const kidsFac = i.kidsfacility === '1' || /있음|가능/.test(strip(i.kidsfacility));
    const reservation = pick(i, 'reservationfood', 'reservation', 'reservationlodging');
    const overview = strip(c.overview);
    const text = name + ' ' + overview;
    const tags = new Set();
    const indoor = t === '14' || (INDOOR.test(name) && t !== '39' && t !== '32');
    if (indoor) tags.add('rainy-day');
    if ((indoor && /미술|갤러리|아트|전시|공연|영화|아쿠아|박물관|기념관|문화|플라자|VR|방탈출|볼링/.test(name) && !/안전체험|소방|교육원/.test(name)) || (isCafe && t === '39')) tags.add('indoor-date');
    if (t !== '39' && t !== '32' && (/가능|있음|대여/.test(stroller) || /어린이|아이|키즈|가족|체험/.test(text) && (t === '14' || t === '12' || t === '28'))) tags.add('kids');
    if (t === '39' && kidsFac) tags.add('kids-chair');
    if (x.pet || /가능/.test(pick(i, 'chkpet', 'chkpetculture', 'chkpetleports'))) tags.add('pet');
    const freePark = /무료/.test(parking + ' ' + parkingFee) || (/가능|있음/.test(parking) && /무료/.test(parkingFee));
    if (freePark && t !== '32') tags.add('free-parking');
    if (isCafe && /가능|있음|무료/.test(parking)) tags.add('easy-parking-cafe');
    if (t === '39') { const m = minutesOpen(hours); if (m !== null && m <= 9 * 60) tags.add('breakfast'); }
    if (/^무료|무료입장|입장료 없음|관람료 무료/.test(fee) || (fee === '무료')) tags.add('free-admission');
    if (t === '12' && (NATURE.test(name) || /^NA|^A01/.test(l3 || x.cat1))) tags.add('nature-walk');
    if (t === '28' || /^EX/.test(l3)) tags.add('activity');
    if (t === '32') tags.add('stay');
    if (t === '39' && !isCafe) tags.add('food');
    if (isCafe) tags.add('cafe');
    if (t === '38') tags.add('shopping');
    // 야경: 밤 풍경 근거가 있는 문장만(전망대·타워라는 이름만으로는 붙이지 않음, 2026-12-12)
    if (t !== '39' && t !== '32' && /야경|불빛|빛축제|야간\s*(개장|조명|관람|운영)|조명이 (켜|들어|밝)|밤바다|밤이 되면|밤에는/.test(text)) tags.add('night-view');
    const images = [x.firstimage, ...(x.images || []).map(m => m.url)].filter(Boolean).filter((u, k, a) => a.indexOf(u) === k).slice(0, 7).map(u => u.replace(/^http:/, 'https:'));
    out.push({
      external_source: 'tourapi', external_id: x.contentid, short_id: shortId(x.contentid),
      slug: romanize(name).slice(0, 60) || 'place', name, region, type, content_type_id: t, lcls: l3,
      is_cafe: isCafe, address: strip([c.addr1 || x.addr1, c.addr2].filter(Boolean).join(' ')),
      lat: +(c.mapy || x.mapy) || null, lng: +(c.mapx || x.mapx) || null,
      phone: strip(c.tel || x.tel) || pick(i, 'infocenter', 'infocenterfood', 'infocenterculture', 'infocenterleports', 'infocenterlodging', 'infocentershopping'),
      homepage: (strip(c.homepage).match(/https?:\/\/[^\s"']+/) || [''])[0],
      opening_hours: hours, rest_day: rest, fee, parking_info: [parking, parkingFee && parkingFee !== parking ? `요금: ${parkingFee}` : ''].filter(Boolean).join(' · '),
      stroller, kids_facility: kidsFac, reservation, pet: x.pet ? strip(x.pet.acmpyTypeCd || '') + (x.pet.acmpyPsblCpam ? ' · ' + strip(x.pet.acmpyPsblCpam) : '') + (x.pet.etcAcmpyInfo ? ' · ' + strip(x.pet.etcAcmpyInfo) : '') : '',
      menu: pick(i, 'firstmenu'), menu_more: pick(i, 'treatmenu'), packing: pick(i, 'packing'),
      checkin: pick(i, 'checkintime'), checkout: pick(i, 'checkouttime'), rooms: pick(i, 'roomtype'), subfacility: pick(i, 'subfacility'),
      exp_guide: pick(i, 'expguide'), exp_age: pick(i, 'expagerange', 'expagerangeleports'), spendtime: pick(i, 'spendtime'), fairday: pick(i, 'fairday'), saleitem: pick(i, 'saleitem'),
      overview, images, image_license: (x.images || []).map(m => m.cpyrht).find(Boolean) || x.cpyrhtDivCd || '',
      tags: [...tags], modified: c.modifiedtime || x.modifiedtime,
    });
  }
  // 슬러그 충돌 방지: short_id 가 붙으므로 그대로 둔다
  fs.mkdirSync('data/places', { recursive: true });
  fs.writeFileSync(`data/places/${region}.json`, JSON.stringify(out, null, 1));
  const cnt = {}; out.forEach(p => p.tags.forEach(t => cnt[t] = (cnt[t] || 0) + 1));
  console.log(region, out.length, JSON.stringify(cnt));
}

