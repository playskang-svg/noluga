// 놀러가 Worker: 정적 자산 + 입점 문의(D1) + 이벤트 로그 + 예전 티스토리 주소/장소 슬러그 리다이렉트
import placeMap from './place-map.json';
import { EmailMessage } from 'cloudflare:email';

const TISTORY = 'https://noluga.tistory.com';
const LEGACY = [/^\/\d+\/?$/, /^\/entry\//, /^\/category(\/|$)/, /^\/tag(\/|$)/, /^\/pages?\//, /^\/notice(\/|$)/, /^\/guestbook\/?$/, /^\/m\//, /^\/archive(\/|$)/, /^\/rss\/?$/];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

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
    // 예전 티스토리 글 주소는 티스토리 원주소로 영구 이동
    if (LEGACY.some(re => re.test(p))) return Response.redirect(TISTORY + p + url.search, 301);
    // 끝 슬래시 정리(/cheonan/ → /cheonan)
    if (p.length > 1 && p.endsWith('/')) { url.pathname = p.replace(/\/+$/, ''); return Response.redirect(url.toString(), 301); }
    const res = await env.ASSETS.fetch(req);
    if (res.status !== 404) {
      // RSS·검색 색인: 형식 헤더와 1시간 캐시(/assets/*, /img/* 는 Worker 를 거치지 않고 public/_headers 를 따름)
      if (p === '/feed.xml' || p === '/search-index.json') {
        const h = new Headers(res.headers);
        if (p === '/feed.xml') h.set('content-type', 'application/rss+xml; charset=utf-8');
        h.set('cache-control', 'public, max-age=3600');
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

