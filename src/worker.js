// 놀러가 Worker: 정적 자산 + 입점 문의(D1) + 이벤트 로그 + 예전 티스토리 주소/장소 슬러그 리다이렉트
import placeMap from './place-map.json';
import { EmailMessage } from 'cloudflare:email';

const TISTORY = 'https://noluga.tistory.com';
const LEGACY = [/^\/\d+\/?$/, /^\/entry\//, /^\/category(\/|$)/, /^\/tag(\/|$)/, /^\/pages?\//, /^\/notice(\/|$)/, /^\/guestbook\/?$/, /^\/m\//, /^\/archive(\/|$)/, /^\/rss\/?$/];
// 예전 티스토리 번호 중, 새 사이트에 검색 의도가 같은 대응 페이지가 확인된 것만 새 페이지로 보냅니다.
// 여기 없는 번호는 지금처럼 티스토리 원주소로 301(대응 페이지가 없거나 의도가 어긋나는 글).
const LEGACY_MAP = { '/6': '/jeju/kids', '/52': '/guide/jeju-camellia' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

// ---------- 검색(/search?q=) ----------
// 결과는 워커에서 서버 렌더. 검색 색인(search-data.json, 약 400KB)은 첫 요청에 한 번만 읽어 메모리에 두고,
// 요청마다 전체 JSON 을 다시 파싱하지 않는다. 페이지 틀(search-shell.json)은 빌드 때 layout() 으로 만든 것을 그대로 쓴다.
const CHOSUNG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const KINDS = ['지역', '가이드', '해외', '숙소'];
const KIND_RANK = { '지역': 18, '가이드': 16, '해외': 15, '숙소': 8 };
const KIND_ICON = { '지역': '📍', '가이드': '🗺️', '해외': '✈️', '숙소': '🛏️' };
const escH = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nrm = s => String(s ?? '').toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3\u3131-\u314e]/g, '');
const chosung = s => { let o = ''; for (const ch of String(s ?? '').replace(/\s+/g, '')) { const c = ch.charCodeAt(0); if (c >= 0xac00 && c <= 0xd7a3) o += CHOSUNG[Math.floor((c - 0xac00) / 588)]; } return o; };
const allCho = s => /^[\u3131-\u314e]+$/.test(s);
let SR = null;
async function searchIndex(env, origin) {
  if (SR && Date.now() - SR.at < 3600e3) return SR;
  const get = p => env.ASSETS.fetch(new Request(origin + p));
  const [ir, sr] = await Promise.all([get('/search-data.json'), get('/search-shell.json')]);
  if (!ir.ok || !sr.ok) throw new Error(`search assets ${ir.status}/${sr.status}`);
  const idx = await ir.json(), shell = await sr.json();
  const list = idx.map(e => { const s = `${e.t} ${e.a || ''} ${e.r || ''} ${e.d || ''} ${e.k || ''}`; return { e, n: nrm(s), c: [e.t, e.a || '', e.r || ''].map(chosung).join('|') }; });
  SR = { at: Date.now(), list, shell };
  return SR;
}
function searchFind(list, q) {
  const toks = String(q).split(/\s+/).map(nrm).filter(Boolean);
  if (!toks.length) return [];
  const whole = nrm(q);
  const hit = [];
  for (const x of list) {
    let ok = true;
    for (const t of toks) { if (allCho(t) ? x.c.includes(t) : x.n.includes(t)) continue; ok = false; break; }
    if (ok) hit.push(x.e);
  }
  const score = e => { const t = nrm(e.t); return (t === whole ? 120 : t.startsWith(whole) ? 80 : t.includes(whole) ? 50 : 20) + (KIND_RANK[e.k] || 10); };
  return hit.map(e => [e, score(e)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
const sresCard = e => `<a class="pc" href="${escH(e.u)}"><div class="pc-img">${e.i ? `<img src="${escH(e.i)}" alt="${escH(e.t)}" width="400" height="300" loading="lazy" decoding="async">` : ''}<span class="b-type">${escH(e.k)}</span></div><div class="pc-body"><p class="meta">${escH([e.k, e.d || e.r].filter(Boolean).join(' · '))}</p><strong>${escH(e.t)}</strong></div></a>`;
const sresChip = e => `<a class="chip" href="${escH(e.u)}">${KIND_ICON[e.k] || ''} ${escH(e.t)}${e.n ? `<em>${e.n}</em>` : ''}</a>`;
function sresHtml(shell, q, res) {
  const label = q ? `‘${escH(q)}’ ` : '';
  const guides = res.filter(e => KINDS.includes(e.k));
  const places = res.filter(e => !KINDS.includes(e.k));
  const LIMIT = 60;
  const picks = `<section class="sec"><div class="sec-hd"><h2>인기 지역</h2><a class="more" href="/regions">전체 지역 ›</a></div><div class="chips">${shell.regions.map(r => `<a class="chip" href="${escH(r.u)}">📍 ${escH(r.n)}</a>`).join('')}</div></section>
<section class="sec"><div class="sec-hd"><h2>상황으로 찾기</h2></div><div class="chips">${shell.sits.map(s => `<a class="chip" href="${escH(s.u)}">${escH(s.icon)} ${escH(s.n)}</a>`).join('')}</div></section>`;
  let body;
  if (!res.length) {
    body = q
      ? `<section class="sec sres-hd"><h1>${label}검색 결과가 없어요</h1><p class="note">지역 이름(강릉, 제주)이나 상황(비올때, 아이와, 무료주차)으로 다시 찾아보세요. 띄어쓰기가 달라도 찾아 드려요.</p></section>${picks}`
      : `<section class="sec sres-hd"><h1>놀러가 검색</h1><p class="note">지역, 상황, 장소 이름을 넣어 보세요. 예: 강릉 카페, 제주 비올때, 무료주차, 발리</p></section>${picks}`;
  } else {
    body = `<section class="sec sres-hd"><h1>${label}검색 결과 <b>${res.length}</b>곳</h1><p class="note">${guides.length ? `가이드·숙소 ${guides.length}개 · ` : ''}장소 ${places.length}곳${places.length > LIMIT ? ` (상위 ${LIMIT}곳 표시)` : ''}</p></section>
${guides.length ? `<section class="sec"><div class="sec-hd"><h2>가이드·숙소</h2></div><div class="chips">${guides.map(sresChip).join('')}</div></section>` : ''}
${places.length ? `<section class="sec"><div class="sec-hd"><h2>장소 ${places.length}곳</h2></div><div class="grid4">${places.slice(0, LIMIT).map(sresCard).join('')}</div>${places.length > LIMIT ? '<p class="note">지역 이름을 함께 넣으면 더 좁혀 볼 수 있어요. 예: 강릉 카페</p>' : ''}</section>` : ''}`;
  }
  return shell.head.replaceAll('__Q__', q ? `${escH(q)} ` : '') + '<div class="wrap">' + body + '</div>' + shell.foot;
}
async function searchPage(env, url) {
  const q = clean(url.searchParams.get('q'), 60).replace(/\s+/g, ' ').trim();
  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-robots-tag': 'noindex, follow' };
  let data;
  try { data = await searchIndex(env, url.origin); }
  catch (e) {
    console.error('search_index_fail', String((e && e.message) || e));
    return new Response('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>검색 준비 중 | 놀러가</title><meta name="robots" content="noindex"><body style="font-family:sans-serif;padding:24px"><p>검색을 잠시 불러오지 못했어요. <a href="/">놀러가 홈</a>에서 지역·상황별 가이드를 볼 수 있어요.</p></body></html>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  return new Response(sresHtml(data.shell, q, q ? searchFind(data.list, q) : []), { headers });
}

// 입점 문의 메일 알림 (Cloudflare Email Routing send_email 바인딩, 받는 주소는 인증된 주소만 가능)
const b64 = s => { const u = new TextEncoder().encode(String(s)); let bin = ''; for (const x of u) bin += String.fromCharCode(x); return btoa(bin); };
async function mailNotify(env, subject, text) {
  if (!env.NOTIFY_EMAIL || !env.NOTIFY_TO) return 'skip';
  const from = 'noreply@noluga.com';
  const raw = [
    `From: =?UTF-8?B?${b64('놀러가 알림')}?= <${from}>`,
    `To: <${env.NOTIFY_TO}>`,
    `Subject: =?UTF-8?B?${b64(subject)}?=`,
    `Message-ID: <${crypto.randomUUID()}@noluga.com>`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(text).replace(/.{1,76}/g, '$&\r\n').trim(),
  ].join('\r\n');
  await env.NOTIFY_EMAIL.send(new EmailMessage(from, env.NOTIFY_TO, raw));
  return 'sent';
}

async function partner(req, env) {
  let d; try { d = await req.json(); } catch { return json({ error: '잘못된 요청이에요.' }, 400); }
  if (d.website) return json({ ok: true }); // 허니팟
  const row = {
    business_name: clean(d.business_name, 150), region_name: clean(d.region_name, 80), category_name: clean(d.category_name, 80),
    contact: clean(d.contact, 120), inquiry_types: JSON.stringify((Array.isArray(d.inquiry_types) ? d.inquiry_types : []).map(x => clean(x, 40)).slice(0, 5)),
    reference_url: clean(d.reference_url, 300), message: clean(d.message, 2000), source_url: clean(d.source_url, 300),
  };
  if (!row.business_name || !row.contact || !row.region_name || !row.category_name) return json({ error: '필수 항목(*)을 채워 주세요.' }, 400);
  const ip = req.headers.get('cf-connecting-ip') || '';
  const recent = await env.DB.prepare("SELECT COUNT(*) n FROM partner_inquiries WHERE ip = ? AND created_at > datetime('now','-1 hour')").bind(ip).first();
  if (recent && recent.n >= 5) return json({ error: '잠시 후 다시 시도해 주세요.' }, 429);
  await env.DB.prepare('INSERT INTO partner_inquiries (business_name, region_name, category_name, contact, inquiry_types, reference_url, message, source_url, ip) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(row.business_name, row.region_name, row.category_name, row.contact, row.inquiry_types, row.reference_url, row.message, row.source_url, ip).run();
  const text = `[놀러가 입점 문의] ${row.business_name} (${row.region_name}/${row.category_name})\n연락처: ${row.contact}\n형태: ${JSON.parse(row.inquiry_types).join(', ')}\n참고: ${row.reference_url}\n내용: ${row.message}\n유입: ${row.source_url}`;
  try { console.log('notify_email', await mailNotify(env, `[놀러가 입점 문의] ${row.business_name} (${row.region_name})`, text)); } catch (e) { console.error('notify_email_fail', String(e && e.message || e)); }
  if (env.NOTIFY_WEBHOOK) {
    try { await fetch(env.NOTIFY_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, content: text }) }); } catch {}
  }
  return json({ ok: true });
}

async function event(req, env) {
  try {
    const d = JSON.parse(await req.text());
    if (!['affiliate_click', 'partner_inquiry_submit'].includes(d.name)) return new Response(null, { status: 204 });
    const p = d.params || {};
    await env.DB.prepare('INSERT INTO events (name, cta_position, region_slug, category_slug, place_id, path, ua) VALUES (?,?,?,?,?,?,?)')
      .bind(d.name, clean(p.cta_position, 40), clean(p.region_slug, 40), clean(p.category_slug, 60), clean(p.place_id, 20), clean(d.path, 200), clean(req.headers.get('user-agent'), 200)).run();
  } catch {}
  return new Response(null, { status: 204 });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname === 'www.noluga.com') { url.hostname = 'noluga.com'; return Response.redirect(url.toString(), 301); }
    const p = url.pathname;
    if (p === '/api/partner' && req.method === 'POST') return partner(req, env);
    if (p === '/api/event' && req.method === 'POST') return event(req, env);
    if (p.startsWith('/api/')) return json({ error: 'not found' }, 404);
    // 검색 결과 페이지: 서버 렌더, noindex(검색 결과는 색인하지 않음)
    if (p === '/search') return searchPage(env, url);
    // 예전 티스토리 번호 → 새 사이트 대응 페이지(확인된 번호만)
    const legacyBare = p.length > 1 ? p.replace(/\/+$/, '') : p;
    if (LEGACY_MAP[legacyBare]) return Response.redirect(url.origin + LEGACY_MAP[legacyBare] + url.search, 301);
    // 그 밖의 예전 티스토리 글 주소는 티스토리 원주소로 영구 이동
    if (LEGACY.some(re => re.test(p))) return Response.redirect(TISTORY + p + url.search, 301);
    // 끝 슬래시 정리(/cheonan/ → /cheonan)
    if (p.length > 1 && p.endsWith('/')) { url.pathname = p.replace(/\/+$/, ''); return Response.redirect(url.toString(), 301); }
    const res = await env.ASSETS.fetch(req);
    if (res.status !== 404) {
      // RSS·검색 색인: 형식 헤더와 1시간 캐시(/assets/*, /img/* 는 Worker 를 거치지 않고 public/_headers 를 따름)
      if (p === '/feed.xml' || p === '/search-index.json' || p === '/search-data.json') {
        const h = new Headers(res.headers);
        if (p === '/feed.xml') h.set('content-type', 'application/rss+xml; charset=utf-8');
        h.set('cache-control', 'public, max-age=3600');
        return new Response(res.body, { status: res.status, headers: h });
      }
      // 입점·광고 링크에 붙는 from·biz 파라미터 URL 은 중복 페이지로 보지 않게 noindex(기본 /partner 는 그대로 색인)
      if (p === '/partner' && url.search) {
        const h = new Headers(res.headers);
        h.set('x-robots-tag', 'noindex, follow');
        return new Response(res.body, { status: res.status, headers: h });
      }
      return res;
    }
    // 장소 상호·슬러그가 바뀌어도 short_id 로 찾아 이동
    const m = p.match(/^\/place\/.*-([0-9a-z]{6})$/);
    if (m && placeMap[m[1]] && placeMap[m[1]] !== p) return Response.redirect(url.origin + placeMap[m[1]], 301);
    // 없어진 상황 페이지(/지역/상황)는 지역 허브로 이동
    const rg = p.match(/^\/([a-z]+)\/[a-z0-9-]+$/);
    if (rg && rg[1] !== 'place') { const hub = await env.ASSETS.fetch(new Request(url.origin + '/' + rg[1])); if (hub.status === 200) return Response.redirect(url.origin + '/' + rg[1], 301); }
    const nf = await env.ASSETS.fetch(new Request(url.origin + '/404'));
    return new Response(nf.body, { status: 404, headers: nf.headers });
  },
};

