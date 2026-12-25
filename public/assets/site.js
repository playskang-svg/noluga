// 놀러가 클라이언트: 검색, 목록 필터·정렬, 저장·공유, 섹션 탭, 제휴 클릭 이벤트, 모바일 하단 CTA, 입점 문의 폼
(function () {
  var b = document.body;
  var ctx = { region_slug: b.dataset.region || '', category_slug: b.dataset.cat || '', place_id: b.dataset.place || '' };
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function track(name, params) {
    var p = Object.assign({}, ctx, params || {});
    try { if (window.gtag) window.gtag('event', name, p); } catch (e) {}
    try { navigator.sendBeacon('/api/event', JSON.stringify({ name: name, params: p, path: location.pathname })); } catch (e) {}
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-aff]');
    if (a) track('affiliate_click', { cta_position: a.dataset.pos || '', region_slug: a.dataset.region || ctx.region_slug, category_slug: a.dataset.category || ctx.category_slug, place_id: a.dataset.place || ctx.place_id });
  });

  // ---- 검색 (헤더·파트너 페이지 공용) ----
  var IDX = null;
  function loadIdx() { if (IDX) return Promise.resolve(IDX); return fetch('/search-index.json').then(function (r) { return r.json(); }).then(function (j) { IDX = j; return j; }); }
  function norm(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  function search(q, onlyPlaces) {
    // 띄어쓰기가 달라도 찾도록 낱말마다 모두 들어 있는 항목을 고른다(서버 검색과 같은 기준)
    var toks = String(q).trim().split(/\s+/).map(norm).filter(Boolean);
    if (!toks.length) return [];
    var t = toks.join('');
    var res = IDX.filter(function (x) {
      if (onlyPlaces && ['지역', '가이드', '해외', '숙소'].indexOf(x.k) >= 0) return false;
      var hay = norm(x.t + x.r + (x.d || '') + (x.a || '') + (x.k || ''));
      for (var i = 0; i < toks.length; i++) if (hay.indexOf(toks[i]) < 0) return false;
      return true;
    });
    var rank = { '지역': 0, '가이드': 1 };
    res.sort(function (a, c) { var ra = rank[a.k] == null ? 2 : rank[a.k], rc = rank[c.k] == null ? 2 : rank[c.k]; if (norm(a.t).indexOf(t) === 0) ra -= .5; if (norm(c.t).indexOf(t) === 0) rc -= .5; return ra - rc; });
    return res.slice(0, 8);
  }
  function bindSearch(input, onPick) {
    if (!input) return;
    var pop = input.parentNode.querySelector('.hs-pop'); var cur = -1;
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function render() {
      var q = input.value.trim(); if (!q) { pop.hidden = true; return; }
      loadIdx().then(function () {
        var r = search(q, !!onPick); cur = -1;
        var all = onPick ? '' : '<a class="hs-all" href="/search?q=' + encodeURIComponent(q) + '"><span>“' + esc(q) + '” 검색 결과 전체 보기</span><small>›</small></a>';
        if (!r.length) { pop.innerHTML = '<p class="empty">' + (onPick ? '목록에 없는 가게예요. 아래 문의서에 직접 적어 주세요.' : '검색 결과가 없어요. 지역명이나 상황(비올때, 아이와)으로 찾아보세요.') + '</p>' + all; pop.hidden = false; return; }
        pop.innerHTML = r.map(function (x) { var meta = esc(x.r + ' · ' + x.k + (x.n ? ' ' + x.n + '곳' : '')); return onPick ? '<button type="button" data-u="' + esc(x.u) + '" data-t="' + esc(x.t) + '" data-r="' + esc(x.r + ' ' + (x.d || '')) + '" data-k="' + esc(x.k) + '"><span>' + esc(x.t) + '</span><small>' + meta + '</small></button>' : '<a href="' + esc(x.u) + '"><span>' + esc(x.t) + '</span><small>' + meta + '</small></a>'; }).join('') + all;
        pop.hidden = false;
      });
    }
    input.addEventListener('input', render);
    input.addEventListener('focus', function () { loadIdx(); if (input.value) render(); });
    input.addEventListener('keydown', function (e) {
      var items = $$('a,button', pop); if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach(function (x, i) { x.classList.toggle('on', i === cur); }); }
      if (e.key === 'Enter') {
        // 고른 제안이 있으면 그리로, 없으면 검색 결과 페이지(/search?q=)로 보낸다
        if (onPick) { e.preventDefault(); (items[cur] || items[0]).click(); }
        else if (cur >= 0 && items[cur]) { e.preventDefault(); items[cur].click(); }
      }
      if (e.key === 'Escape') pop.hidden = true;
    });
    pop.addEventListener('click', function (e) { var bt = e.target.closest('button'); if (bt && onPick) { onPick(bt.dataset); pop.hidden = true; } });
    document.addEventListener('click', function (e) { if (!input.parentNode.contains(e.target)) pop.hidden = true; });
  }
  bindSearch($('#hq'));
  // 검색 결과 페이지: 주소의 q 를 검색창에 채워 두고 바로 고칠 수 있게
  if (location.pathname === '/search') {
    var hq0 = $('#hq');
    if (hq0) { hq0.value = new URLSearchParams(location.search).get('q') || ''; hq0.addEventListener('focus', function () { try { hq0.select(); } catch (e) {} }); }
  }

  // 홈 히어로 검색
  var go = $('#hsGo');
  if (go) go.addEventListener('click', function () { var c = $('#hsCat').value; location.href = '/' + $('#hsRegion').value + (c ? '/' + c : ''); });
  var hsr = $('#hsRegion');
  // 지역에 실제 페이지가 있는 상황만 보여 주기(없는 조합을 고르면 지역 첫 화면으로 넘어가 조건이 사라지던 문제)
  var hsc = $('#hsCat');
  if (hsr && hsc) {
    var allOpts = Array.prototype.slice.call(hsc.options).map(function (o) { return [o.value, o.text]; });
    var syncCats = function () {
      var opt = hsr.options[hsr.selectedIndex]; var ok = ((opt && opt.dataset.cats) || '').split(' ').filter(Boolean);
      var prev = hsc.value; hsc.innerHTML = '';
      allOpts.forEach(function (x) { if (ok.indexOf(x[0]) >= 0) hsc.add(new Option(x[1], x[0])); });
      if (!hsc.options.length) hsc.add(new Option(opt.text + ' 숙소·여행 정보 보기', ''));
      if (ok.indexOf(prev) >= 0) hsc.value = prev;
    };
    hsr.addEventListener('change', syncCats); syncCats();
  }
  if (hsr) { var syncChips = function () { $$('.situ-chips a[data-situ]').forEach(function (a) { a.href = '/' + hsr.value + '/' + a.dataset.situ; }); }; hsr.addEventListener('change', syncChips); }

  // ---- 저장 (이 기기 브라우저에만) ----
  var KEY = 'noluga_saved';
  function getSaved() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function paint() { var s = getSaved(); $$('[data-save]').forEach(function (x) { var on = s.indexOf(x.dataset.save) >= 0; x.setAttribute('aria-pressed', on); if (x.classList.contains('pill')) x.textContent = (on ? '♥' : '♡') + ' 저장'; else x.textContent = on ? '♥' : '♡'; }); }
  document.addEventListener('click', function (e) {
    var s = e.target.closest && e.target.closest('[data-save]'); if (!s) return;
    var list = getSaved(); var id = s.dataset.save; var i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else { list.push(id); track('save_place', { place_id: id }); }
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(-200))); } catch (er) {}
    paint();
  });
  paint();
  // 공유
  $$('.share').forEach(function (bt) { bt.addEventListener('click', function () { var d = { title: document.title, url: location.href }; if (navigator.share) navigator.share(d).catch(function () {}); else if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () { bt.textContent = '링크 복사됨'; }); }); });
  // 주소 복사
  $$('[data-copy]').forEach(function (bt) { bt.addEventListener('click', function () { if (navigator.clipboard) navigator.clipboard.writeText(bt.dataset.copy).then(function () { bt.textContent = '복사됨'; }); }); });

  // ---- 목록 필터·정렬 ----
  var list = $('#plist'), fbar = $('#fbar');
  if (list && fbar) {
    var cards = $$('.lcard', list); var cnt = $('#fcount');
    var feeds = $$('.infeed', list);
    var state = { f: '', sort: 'rec', pos: null };
    function apply() {
      var shown = 0;
      cards.forEach(function (c) { var ok = !state.f || (' ' + c.dataset.f + ' ').indexOf(' ' + state.f + ' ') >= 0; c.hidden = !ok; if (ok) shown++; });
      var arr = cards.slice();
      if (state.sort === 'name') arr.sort(function (a, c) { return a.dataset.name.localeCompare(c.dataset.name, 'ko'); });
      else if (state.sort === 'near' && state.pos) arr.sort(function (a, c) { return d(a) - d(c); });
      else arr.sort(function (a, c) { return a.dataset.i - c.dataset.i; });
      arr.forEach(function (c, k) { list.appendChild(c); if (k === 1 && feeds[0]) list.appendChild(feeds[0]); if (k === 7 && feeds[1]) list.appendChild(feeds[1]); });
      if (cnt) cnt.textContent = shown;
    }
    function d(c) { if (!c.dataset.lat) return 1e9; var la = +c.dataset.lat, ln = +c.dataset.lng; return Math.pow(la - state.pos[0], 2) + Math.pow((ln - state.pos[1]) * Math.cos(la * Math.PI / 180), 2); }
    $$('.chips-f button', fbar).forEach(function (bt) { bt.addEventListener('click', function () { $$('.chips-f button', fbar).forEach(function (x) { x.classList.remove('on'); }); bt.classList.add('on'); state.f = bt.dataset.f; apply(); track('list_filter', { filter: state.f }); }); });
    $$('.sorts button', fbar).forEach(function (bt) {
      bt.addEventListener('click', function () {
        var set = function () { $$('.sorts button', fbar).forEach(function (x) { x.classList.toggle('on', x === bt); }); state.sort = bt.dataset.sort; apply(); };
        if (bt.dataset.sort === 'near' && !state.pos) {
          if (!navigator.geolocation) return;
          bt.textContent = '위치 확인 중…';
          navigator.geolocation.getCurrentPosition(function (p) { state.pos = [p.coords.latitude, p.coords.longitude]; bt.textContent = '가까운순'; set(); }, function () { bt.textContent = '가까운순'; alert('위치 권한이 없어 가까운순으로 정렬할 수 없어요.'); }, { timeout: 8000 });
        } else set();
      });
    });
  }

  // ---- 섹션 탭 현재 위치 표시 ----
  var tabs = $$('.dtabs a, .htabs a');
  if (tabs.length && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (ents) { ents.forEach(function (en) { if (en.isIntersecting) tabs.forEach(function (t) { t.classList.toggle('on', t.getAttribute('href') === '#' + en.target.id); }); }); }, { rootMargin: '-130px 0px -60% 0px' });
    tabs.forEach(function (t) { var s = document.getElementById(t.getAttribute('href').slice(1)); if (s) io.observe(s); });
  }

  // ---- 모바일 하단 CTA (상세·파트너는 서버에서 만든 .mbar 사용) ----
  var bar = document.getElementById('stickyCta');
  var src = $('.aff-box a[data-aff], .infeed a[data-aff], .stay-card[data-aff]');
  if (bar && src && window.matchMedia('(max-width:767px)').matches) {
    var head = ($('.aff-box h2') || $('.infeed h3') || $('.stay-card strong') || {}).textContent || '근처 숙소 가격 확인';
    bar.innerHTML = '<p><b></b>가격·취소 조건 바로 보기<small>제휴 링크: 예약 시 수수료를 받을 수 있어요(이용자 부담 없음)</small></p><a class="btn btn-aff" target="_blank" rel="noopener noreferrer sponsored nofollow" data-aff data-pos="mobile_sticky_bottom">예약 확인</a>';
    bar.querySelector('b').textContent = head.trim().slice(0, 26);
    var a2 = bar.querySelector('a'); a2.href = src.href; a2.dataset.region = src.dataset.region || ctx.region_slug;
    bar.hidden = false; b.classList.add('has-sticky');
    var onScroll = function () { var h = document.documentElement; var r = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight); bar.classList.toggle('show', r > 0.25); };
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }

  // ---- 서버에서 만든 .mbar(상세·파트너): 스크롤 25% 이후 노출 (mbarScroll) ----
  var mbx = document.querySelector('.mbar');
  if (mbx) { var mbarScroll = function () { var h = document.documentElement; var r = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight); mbx.classList.toggle('show', r > 0.25); }; window.addEventListener('scroll', mbarScroll, { passive: true }); mbarScroll(); }

  // ---- 입점 문의 폼 ----
  var f = document.getElementById('partnerForm');
  if (f) {
    var qs = new URLSearchParams(location.search);
    if (qs.get('biz')) f.business_name.value = qs.get('biz');
    bindSearch($('#ptq'), function (d) {
      f.business_name.value = d.t; f.region_name.value = d.r.trim(); if (!f.category_name.value) f.category_name.value = d.k;
      $('#ptq').value = d.t; f.scrollIntoView({ behavior: 'smooth' });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = f.querySelector('.form-msg');
      if (!f.business_name.value.trim() || !f.contact.value.trim() || !f.region_name.value.trim() || !f.category_name.value.trim()) { msg.textContent = '필수 항목(*)을 채워 주세요.'; return; }
      if (!f.agree.checked) { msg.textContent = '개인정보 수집·이용에 동의해 주세요.'; return; }
      var data = Object.fromEntries(new FormData(f).entries());
      data.inquiry_types = $$('input[name=inquiry_types]:checked', f).map(function (x) { return x.value; });
      data.source_url = qs.get('from') || document.referrer || '';
      var btn = f.querySelector('button[type=submit]'); btn.disabled = true; msg.textContent = '보내는 중…';
      fetch('/api/partner', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (res.ok) { track('partner_inquiry_submit', { region_name: data.region_name, category_name: data.category_name, inquiry_types: data.inquiry_types.join(','), source_url: data.source_url }); f.reset(); msg.textContent = '접수됐어요. 영업일 기준 1~2일 안에 연락드릴게요.'; }
          else msg.textContent = res.j.error || '접수에 실패했어요. 잠시 후 다시 시도해 주세요.';
        }).catch(function () { msg.textContent = '네트워크 오류예요. 잠시 후 다시 시도해 주세요.'; })
        .finally(function () { btn.disabled = false; });
    });
  }
})();

// 가로 스크롤 캐러셀 화살표(PC)
(function () {
  document.querySelectorAll('.hscroll').forEach(function (sc) {
    if (sc.scrollWidth <= sc.clientWidth + 4) return;
    var wrap = document.createElement('div'); wrap.className = 'hs-wrap';
    sc.parentNode.insertBefore(wrap, sc); wrap.appendChild(sc);
    function mk(dir) {
      var b = document.createElement('button'); b.type = 'button';
      b.className = 'hs-btn ' + (dir < 0 ? 'hs-prev' : 'hs-next');
      b.setAttribute('aria-label', dir < 0 ? '이전' : '다음');
      b.textContent = dir < 0 ? '‹' : '›';
      b.addEventListener('click', function () { sc.scrollBy({ left: dir * sc.clientWidth * 0.9, behavior: 'smooth' }); });
      wrap.appendChild(b); return b;
    }
    var p = mk(-1), n = mk(1);
    function upd() { p.hidden = sc.scrollLeft < 8; n.hidden = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 8; }
    sc.addEventListener('scroll', upd, { passive: true }); upd();
  });
})();

// 가로 스크롤 안쪽 지연 이미지: 스크롤 영역이 화면 근처에 오면, 그 안에서 보이는(또는 곧 보일) 사진만 불러옴
(function () {
  var list = document.querySelectorAll('img[data-src]');
  if (!list.length) return;
  function show(img) { if (!img.dataset.src) return; if (img.dataset.srcset) { img.srcset = img.dataset.srcset; img.removeAttribute('data-srcset'); } img.src = img.dataset.src; img.removeAttribute('data-src'); }
  if (!('IntersectionObserver' in window)) { list.forEach(show); return; }
  var outer = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      outer.unobserve(e.target);
      var sc = e.target;
      var inner = new IntersectionObserver(function (xs) { xs.forEach(function (x) { if (x.isIntersecting) { show(x.target); inner.unobserve(x.target); } }); }, { root: sc, rootMargin: '0px 60% 0px 60%' });
      sc.querySelectorAll('img[data-src]').forEach(function (i) { inner.observe(i); });
    });
  }, { rootMargin: '400px 0px' });
  var seen = [];
  list.forEach(function (img) { var sc = img.closest('.hscroll'); if (!sc) { show(img); return; } if (seen.indexOf(sc) < 0) { seen.push(sc); outer.observe(sc); } });
})();

// 카카오맵: 지도 영역이 화면 근처에 오거나 '지도 펼치기'를 누를 때만 SDK 를 불러옴
// data-pts: [위도, 경도, 이름, 링크, 번호, 그룹] 목록. list=목록 번호 핀(#p-id 로 이동), course=코스별 선, detail=이 장소+근처 번호, hub=명소/맛집 점
(function () {
  var boxes = document.querySelectorAll('[data-kmap]');
  if (!boxes.length) return;
  var key = document.body.getAttribute('data-kakao') || '';
  var coarse = window.matchMedia && window.matchMedia('(pointer:coarse)').matches;
  var COLORS = ['#0E7C66', '#2563EB', '#7C3AED'];
  var sdk = null;
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function load() {
    if (sdk) return sdk;
    sdk = new Promise(function (ok, no) {
      if (!key) { no(new Error('no key')); return; }
      var s = document.createElement('script');
      s.src = 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=' + encodeURIComponent(key) + '&autoload=false';
      s.async = true;
      s.onload = function () { try { window.kakao.maps.load(ok); } catch (e) { no(e); } };
      s.onerror = function () { no(new Error('sdk')); };
      document.head.appendChild(s);
    });
    return sdk;
  }
  function fail(box) {
    var c = box.querySelector('.kmap-canvas');
    if (c && !c.getAttribute('data-done')) c.innerHTML = '<p class="kmap-fail">지도를 불러오지 못했어요. 아래 지도 앱 버튼으로 위치를 확인해 주세요.</p>';
    var on = box.querySelector('.kmap-on'); if (on) on.hidden = true;
  }
  function hidden(box) { var b = box.querySelector('.kmap-body') || box; return b.offsetParent === null && getComputedStyle(b).display === 'none'; }
  function draw(box) {
    if (box.getAttribute('data-ready')) { if (box._map) { box._map.relayout(); if (box._fit) box._fit(); } return; }
    if (hidden(box)) return;
    box.setAttribute('data-ready', '1');
    var el = box.querySelector('.kmap-canvas');
    var pts = []; try { pts = JSON.parse(box.getAttribute('data-pts') || '[]'); } catch (e) {}
    if (!el || !pts.length) return;
    var mode = box.getAttribute('data-kmap');
    load().then(function () {
      var K = window.kakao.maps; el.setAttribute('data-done', '1');
      var map = new K.Map(el, { center: new K.LatLng(pts[0][0], pts[0][1]), level: 5, draggable: !coarse, scrollwheel: false });
      map.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
      var bounds = new K.LatLngBounds(), lines = {};
      pts.forEach(function (p, i) {
        var pos = new K.LatLng(p[0], p[1]); bounds.extend(pos);
        var main = mode === 'detail' && i === 0;
        var a = document.createElement(p[3] ? 'a' : 'span');
        if (p[3]) a.href = p[3];
        a.title = p[2];
        a.className = 'kpin' + (main ? ' main' : '') + (mode === 'hub' ? ' dot g' + (p[5] || 0) : '') + (mode === 'course' ? ' c' + (p[5] || 0) : '');
        a.innerHTML = main ? esc(p[2]) : mode === 'hub' ? '<b>' + esc(p[2]) + '</b>' : esc(p[4] || '');
        a.setAttribute('aria-label', (p[4] ? p[4] + '. ' : '') + p[2]);
        if (p[3] && p[3].charAt(0) === '#') a.addEventListener('click', function (e) {
          var t = document.querySelector(p[3]); if (!t) return;
          e.preventDefault(); t.scrollIntoView({ behavior: 'smooth', block: 'start' });
          t.classList.add('flash'); setTimeout(function () { t.classList.remove('flash'); }, 1800);
        });
        new K.CustomOverlay({ position: pos, content: a, yAnchor: 0.5, xAnchor: 0.5, zIndex: main ? 4 : 3 }).setMap(map);
        if (mode === 'course') { var g = p[5] || 0; (lines[g] = lines[g] || []).push(pos); }
      });
      Object.keys(lines).forEach(function (g) { new K.Polyline({ map: map, path: lines[g], strokeWeight: 3, strokeColor: COLORS[g % COLORS.length], strokeOpacity: 0.85, strokeStyle: 'shortdash' }); });
      box._fit = function () { if (pts.length > 1) map.setBounds(bounds, 36, 36, 36, 36); else { map.setLevel(4); map.setCenter(new K.LatLng(pts[0][0], pts[0][1])); } };
      box._fit(); box._map = map;
      var on = box.querySelector('.kmap-on');
      if (on) {
        if (!coarse) on.hidden = true;
        on.addEventListener('click', function () { var v = on.getAttribute('aria-pressed') !== 'true'; on.setAttribute('aria-pressed', String(v)); on.textContent = v ? '지도 고정' : '지도 움직이기'; map.setDraggable(v); map.setZoomable(v); });
      }
    }).catch(function () { fail(box); });
  }
  boxes.forEach(function (box) {
    var bt = box.querySelector('.kmap-open');
    if (bt) bt.addEventListener('click', function () {
      var open = !box.classList.contains('open'); box.classList.toggle('open', open);
      bt.setAttribute('aria-expanded', String(open)); bt.textContent = open ? '지도 접기' : '지도 펼치기';
      if (open) draw(box);
    });
  });
  if (!('IntersectionObserver' in window)) { boxes.forEach(draw); return; }
  var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting && !hidden(e.target)) { io.unobserve(e.target); draw(e.target); } }); }, { rootMargin: '300px 0px' });
  boxes.forEach(function (b) { io.observe(b); });
})();

// ---- 햄버거 메뉴 (지도 유무와 무관하게 항상 동작) ----
(function () {
  function $(s, r) { return (r || document).querySelector(s); }
  var burger = $('#burgerBtn'), drawer = $('#drawer');
  if (burger && drawer) {
    var setDrawer = function (open) {
      drawer.hidden = !open;
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      burger.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
    };
    burger.addEventListener('click', function () { setDrawer(drawer.hidden); });
    drawer.addEventListener('click', function (e) { if (e.target.closest('a')) setDrawer(false); });
    document.addEventListener('click', function (e) { if (!drawer.hidden && !e.target.closest('#drawer') && !e.target.closest('#burgerBtn')) setDrawer(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !drawer.hidden) { setDrawer(false); burger.focus(); } });
  }

  // ---- 내 근처 숙소 (위치는 클라이언트에서만 사용, 서버 저장 없음) ----
  var nearBtn = $('#nearBtn');
  if (nearBtn) {
    var nearSec = $('#nearSec'), nearMsg = $('#nearMsg'), nearGrid = $('#nearGrid'), nearFb = $('#nearFallback');
    var escH = function (x) { return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var distKm = function (a, b, c, d) { var R = 6371, t = Math.PI / 180, x = Math.sin((c - a) * t / 2), y = Math.sin((d - b) * t / 2); return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * t) * Math.cos(c * t) * y * y)); };
    var fmtD = function (km) { return km < 1 ? Math.round(km * 1000) + 'm' : km.toFixed(1) + 'km'; };
    var showFallback = function (msg) { nearSec.hidden = false; nearMsg.textContent = msg; nearGrid.innerHTML = ''; nearFb.hidden = false; nearSec.scrollIntoView({ behavior: 'smooth' }); };
    nearBtn.addEventListener('click', function () {
      if (!navigator.geolocation) { showFallback('이 브라우저에서는 위치를 사용할 수 없어요.'); return; }
      var fbP = nearFb.querySelector('p');
      // 위치 확인 중에도 도시 목록을 바로 보여줘서 '확인 중'에서 멈춘 것처럼 보이지 않게 한다.
      nearSec.hidden = false; nearFb.hidden = false; nearGrid.innerHTML = '';
      nearMsg.textContent = '현재 위치를 확인하는 중이에요… 위치 허용 창이 뜨면 [허용]을 눌러 주세요.';
      if (fbP) fbP.textContent = '기다리지 않고 아래에서 도시를 바로 골라도 돼요.';
      nearSec.scrollIntoView({ behavior: 'smooth' });
      var settled = false;
      var fail = function (m) { if (settled) return; settled = true; clearTimeout(slowT); clearTimeout(hardT); if (fbP) fbP.textContent = '도시를 골라 숙소를 보세요.'; showFallback(m); };
      // 권한 창을 무시하거나 PC에 위치 정보가 없으면 브라우저가 응답하지 않을 수 있어 직접 시간 제한을 둔다.
      var slowT = setTimeout(function () { if (!settled) nearMsg.textContent = '위치 확인이 늦어지고 있어요. 주소창 옆 위치 허용 창을 확인하거나 아래에서 도시를 골라 주세요.'; }, 6000);
      var hardT = setTimeout(function () { fail('위치를 확인하지 못했어요(시간 초과). 아래에서 도시를 골라 숙소를 보세요.'); }, 20000);
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' }).then(function (st) { if (st.state === 'denied') fail('위치 권한이 차단돼 있어요. 주소창 왼쪽 자물쇠 → 위치 허용 후 다시 눌러 주세요.'); }).catch(function () {});
      }
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (settled) return; settled = true; clearTimeout(slowT); clearTimeout(hardT); nearFb.hidden = true;
        var lat = pos.coords.latitude, lng = pos.coords.longitude;
        fetch('/nearby.json').then(function (r) { return r.json(); }).then(function (d) {
          var stays = d.stays.map(function (x) { return Object.assign({}, x, { km: distKm(lat, lng, x.lat, x.lng) }); }).sort(function (a, b) { return a.km - b.km; });
          var near = stays.filter(function (x) { return x.km <= 50; }).slice(0, 8);
          if (near.length) {
            nearMsg.textContent = '현재 위치에서 가까운 숙소예요.';
            nearGrid.innerHTML = near.map(function (x) {
              return '<div class="near-card">' + (x.img ? '<img class="near-img" src="' + escH(x.img) + '" alt="' + escH(x.n) + ' 사진" loading="lazy">' : '<img class="near-img" src="/img/hero/' + escH(x.rs) + '.jpg" alt="' + escH(x.r) + ' 지역 예시 사진" loading="lazy">') + '<strong>' + escH(x.n) + '</strong><span>' + escH(x.r) + '</span><em>약 ' + fmtD(x.km) + '</em><a href="' + escH(x.u) + '">숙소 정보 보기 ›</a>' + (x.aff ? '<a href="' + escH(x.aff) + '" target="_blank" rel="sponsored nofollow noopener">할인 가격보기 ›</a>' : '<a href="/' + escH(x.rs) + '#stay">이 지역 숙소 더 보기 ›</a>') + '</div>';
            }).join('');
          } else {
            var city = d.cities.map(function (c) { return Object.assign({}, c, { km: distKm(lat, lng, c.lat, c.lng) }); }).sort(function (a, b) { return a.km - b.km; })[0];
            nearMsg.textContent = '가까운 숙소 데이터가 없어, 가장 가까운 ' + city.n + '(약 ' + fmtD(city.km) + ') 숙소를 보여드려요.';
            nearGrid.innerHTML = city.lod.map(function (l) {
              return '<div class="near-card"><img class="near-img" src="/img/hero/' + escH(city.rs) + '.jpg" alt="' + escH(city.n) + ' 지역 예시 사진" loading="lazy"><strong>' + escH(l.n) + '</strong><span>' + escH(city.n) + '</span><a href="' + escH(l.aff) + '" target="_blank" rel="sponsored nofollow noopener">할인 가격보기 ›</a><a href="/' + escH(city.rs) + '#stay">지역 숙소 목록 ›</a></div>';
            }).join('') || '';
            if (!city.lod.length) showFallback('가장 가까운 지역은 ' + city.n + '이에요. 도시를 골라 숙소를 보세요.');
          }
          nearSec.scrollIntoView({ behavior: 'smooth' });
        }).catch(function () { showFallback('숙소 데이터를 불러오지 못했어요.'); });
      }, function (err) { fail(err && err.code === 1 ? '위치 권한이 꺼져 있어요. 주소창 왼쪽 자물쇠 → 위치 허용 후 다시 눌러 주세요.' : '현재 위치를 찾지 못했어요. 아래에서 도시를 골라 숙소를 보세요.'); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
    });
  }
})();

// 여행 준비물 +더보기
(function () {
  var btn = document.querySelector('[data-prep-toggle]');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var hidden = document.querySelectorAll('.prep-more[hidden]');
    var open = hidden.length > 0;
    document.querySelectorAll('.prep-more').forEach(function (el) { el.hidden = !open; });
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '접기' : '+ 더보기';
  });
})();

// ---- 근처 맛집 지도 (OpenStreetMap + Leaflet, 데이터는 정적 nearby.json) ----
(function () {
  var mapEl = document.getElementById('foodMap');
  if (!mapEl) return;
  var msg = document.getElementById('foodMsg'), grid = document.getElementById('foodGrid');
  var escH = function (x) { return String(x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var distKm = function (a, b, c, d) { var R = 6371, t = Math.PI / 180, x = Math.sin((c - a) * t / 2), y = Math.sin((d - b) * t / 2); return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * t) * Math.cos(c * t) * y * y)); };
  var fmtD = function (km) { return km < 1 ? Math.round(km * 1000) + 'm' : km.toFixed(1) + 'km'; };
  var DATA = null, map = null, layer = null, curCat = '전체', lastCenter = null;
  function initMap(lat, lng) {
    if (!window.L) return false;
    if (!map) {
      map = L.map(mapEl).setView([lat, lng], 13);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      layer = L.layerGroup().addTo(map);
    } else map.setView([lat, lng], 13);
    return true;
  }
  function render(lat, lng, label) {
    if (!DATA) return;
    lastCenter = [lat, lng, label];
    var pool = (DATA.foods || []).filter(function (f) { return curCat === '전체' || f.cat === curCat; });
    var foods = pool.map(function (f) { return Object.assign({}, f, { km: distKm(lat, lng, f.lat, f.lng) }); }).sort(function (a, b) { return a.km - b.km; }).slice(0, 30);
    msg.textContent = label + ' 가까운 ' + (curCat === '전체' ? '맛집·카페' : curCat) + ' ' + foods.length + '곳이에요. (직선거리순)';
    grid.innerHTML = foods.map(function (f) {
      return '<div class="near-card"><strong>' + escH(f.n) + '</strong><span>' + escH(f.r) + ' · ' + escH(f.cat || '맛집') + '</span><em>약 ' + fmtD(f.km) + '</em><a href="' + escH(f.u) + '">장소 정보 보기 ›</a></div>';
    }).join('') || '<p>가까운 맛집 데이터가 없어요. 도시를 골라 보세요.</p>';
    if (initMap(lat, lng) && layer) {
      layer.clearLayers();
      L.circleMarker([lat, lng], { radius: 8, color: '#ff5a3c', weight: 3, fillColor: '#ff5a3c', fillOpacity: .5 }).addTo(layer).bindPopup(label);
      foods.forEach(function (f) {
        L.marker([f.lat, f.lng]).addTo(layer).bindPopup('<strong>' + escH(f.n) + '</strong><br>' + escH(f.r) + ' · 약 ' + fmtD(f.km) + '<br><a href="' + escH(f.u) + '">장소 정보 보기</a>');
      });
    }
    var q = encodeURIComponent(label.replace(/ 중심$/, '') + ' 맛집');
    var k = document.getElementById('foodKakao'), n = document.getElementById('foodNaver');
    if (k) k.href = 'https://map.kakao.com/link/search/' + q;
    if (n) n.href = 'https://map.naver.com/p/search/' + q;
  }
  function load() {
    if (DATA) return Promise.resolve(DATA);
    return fetch('/nearby.json').then(function (r) { return r.json(); }).then(function (d) { DATA = d; return d; });
  }
  var tries = 0;
  (function waitLeaflet() {
    if (window.L || ++tries > 40) { load().then(function (d) { var c = (d.cities || [])[0]; if (c) render(c.lat, c.lng, c.n + ' 중심'); }).catch(function () { msg.textContent = '맛집 데이터를 불러오지 못했어요.'; }); return; }
    setTimeout(waitLeaflet, 150);
  })();
  document.getElementById('foodLocate').addEventListener('click', function () {
    if (!navigator.geolocation) { msg.textContent = '이 브라우저에서는 위치를 사용할 수 없어요. 도시를 골라 보세요.'; return; }
    msg.textContent = '현재 위치를 확인하는 중이에요… 위치 허용 창이 뜨면 [허용]을 눌러 주세요.';
    var fDone = false;
    var fFail = function (m) { if (fDone) return; fDone = true; clearTimeout(fSlow); clearTimeout(fHard); msg.textContent = m; };
    var fSlow = setTimeout(function () { if (!fDone) msg.textContent = '위치 확인이 늦어지고 있어요. 위치 허용 창을 확인하거나 아래에서 도시를 골라 주세요.'; }, 6000);
    var fHard = setTimeout(function () { fFail('위치를 확인하지 못했어요(시간 초과). 아래에서 도시를 골라 맛집을 보세요.'); }, 20000);
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (fDone) return; fDone = true; clearTimeout(fSlow); clearTimeout(fHard);
      load().then(function () { render(pos.coords.latitude, pos.coords.longitude, '현재 위치에서'); });
    }, function (err) { fFail(err && err.code === 1 ? '위치 권한이 꺼져 있어요. 주소창 왼쪽 자물쇠 → 위치 허용 후 다시 누르거나, 아래에서 도시를 골라 맛집을 보세요.' : '현재 위치를 찾지 못했어요. 아래에서 도시를 골라 맛집을 보세요.'); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });
  var regionInput = document.getElementById('foodRegionInput'), suggest = document.getElementById('foodSuggest');
  if (regionInput && suggest) {
    var pickCity = function (c) { suggest.hidden = true; regionInput.value = c.n; render(c.lat, c.lng, c.n + ' 중심'); };
    regionInput.addEventListener('input', function () {
      var q = regionInput.value.trim();
      if (!q) { suggest.hidden = true; return; }
      load().then(function (d) {
        var hits = (d.cities || []).filter(function (c) { return c.n.indexOf(q) >= 0; }).slice(0, 8);
        suggest.innerHTML = hits.length ? hits.map(function (c) { return '<button type="button" class="food-suggest-item" data-rs="' + escH(c.rs) + '">' + escH(c.n) + ' 맛집 지도 보기</button>'; }).join('') : '<p class="food-suggest-empty">찾는 지역이 없어요. 다른 지역 이름을 입력해 보세요.</p>';
        suggest.hidden = false;
        suggest.querySelectorAll('.food-suggest-item').forEach(function (b) {
          b.addEventListener('click', function () {
            var c = (d.cities || []).filter(function (x) { return x.rs === b.dataset.rs; })[0];
            if (c) pickCity(c);
          });
        });
      });
    });
    regionInput.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      load().then(function (d) {
        var q = regionInput.value.trim();
        var c = (d.cities || []).filter(function (x) { return x.n === q; })[0] || (d.cities || []).filter(function (x) { return x.n.indexOf(q) >= 0; })[0];
        if (c) pickCity(c); else msg.textContent = '찾는 지역이 없어요. 지역 이름을 다시 입력해 보세요.';
      });
    });
  }
  document.querySelectorAll('.food-filter').forEach(function (b) {
    b.addEventListener('click', function () {
      curCat = b.dataset.cat;
      document.querySelectorAll('.food-filter').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      if (lastCenter) render(lastCenter[0], lastCenter[1], lastCenter[2]);
    });
  });
})();

// ---- CCTV 미리보기 자동 갱신 (연안포털 스냅샷, 화면에 보일 때만) ----
(function () {
  var imgs = document.querySelectorAll('img[data-cctv-img]');
  if (!imgs.length) return;
  function refresh(img) {
    var base = img.getAttribute('data-cctv-img');
    var url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
    var pre = new Image();
    pre.onload = function () { img.src = url; };
    pre.src = url;
  }
  setInterval(function () {
    if (document.hidden) return;
    imgs.forEach(function (img) {
      var r = img.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight) refresh(img);
    });
  }, 10000);
})();


// ---- 지역 이름 검색 필터 (홈·전체 지역) ----
(function () {
  document.querySelectorAll('[data-region-filter]').forEach(function (input) {
    input.addEventListener('input', function () {
      var q = input.value.trim();
      if (q) document.querySelectorAll('.region-more').forEach(function (d) { d.open = true; });
      document.querySelectorAll('[data-region-name]').forEach(function (el) {
        el.style.display = !q || el.getAttribute('data-region-name').indexOf(q) >= 0 ? '' : 'none';
      });
    });
  });
})();

// ---- 공유 (카카오톡/네이티브 공유 + 링크 복사) ----
(function () {
  document.querySelectorAll('[data-share]').forEach(function (bt) {
    bt.addEventListener('click', function () {
      var url = bt.dataset.shareUrl || location.href, title = bt.dataset.shareTitle || document.title;
      if (bt.dataset.share === 'copy') {
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { bt.textContent = '링크 복사됨 ✓'; setTimeout(function () { bt.textContent = '링크 복사'; }, 2000); });
        return;
      }
      if (navigator.share) { navigator.share({ title: title, url: url }).catch(function () {}); }
      else if (navigator.clipboard) { navigator.clipboard.writeText(url).then(function () { bt.textContent = '링크 복사됨 ✓'; }); }
    });
  });
})();
// ---- 계절/월 선택 (홈) ----
(function () {
  var btns = document.querySelectorAll('[data-season-btn]');
  if (!btns.length) return;
  var monthSeason = {1:'winter',2:'winter',3:'spring',4:'spring',5:'spring',6:'summer',7:'summer',8:'summer',9:'autumn',10:'autumn',11:'autumn',12:'winter'};
  function show(k) {
    btns.forEach(function (b) { var on = b.getAttribute('data-season-btn') === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    document.querySelectorAll('[data-season-panel]').forEach(function (pn) { pn.hidden = pn.getAttribute('data-season-panel') !== k; });
  }
  btns.forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-season-btn')); }); });
  document.querySelectorAll('[data-month-btn]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-month-btn]').forEach(function (x) { x.classList.toggle('on', x === b); });
      show(monthSeason[b.getAttribute('data-month-btn')]);
    });
  });
})();

// ---- 메인 버튼/카드 새 탭 ----
(function () {
  if (location.pathname !== '/' && location.pathname !== '/index.html') return;
  document.querySelectorAll('main a[href]').forEach(function (a) {
    var href = a.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0) return;
    a.target = '_blank';
    var rel = (a.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
    if (rel.indexOf('noopener') < 0) rel.push('noopener');
    a.rel = rel.join(' ');
  });
})();

// 쿠팡 파트너스 배너 상단·중단·하단 전역 (2026-12-25)
(function () {
  if (document.querySelector('.cp-banner-wrap')) return;
  var main = document.querySelector('main');
  if (!main) return;
  var style = document.createElement('style');
  style.textContent = '.cp-banner-wrap{max-width:100%;margin:16px auto;text-align:center;overflow:hidden;box-sizing:border-box;padding:0 8px}'
    + '.cp-banner-note{font-size:12px;color:#888;margin:0 0 6px}'
    + '.cp-banner-wrap iframe{border:0;max-width:100%;display:block;margin:0 auto}'
    + '.cp-banner-mobile{display:none}'
    + '@media (max-width:767px){.cp-banner-pc{display:none}.cp-banner-mobile{display:block}}';
  document.head.appendChild(style);
  function banner(pos, pcId, pcW, pcH) {
    var wrap = document.createElement('div');
    wrap.className = 'cp-banner-wrap cp-banner-' + pos;
    var sub = 'noluga-' + pos;
    wrap.innerHTML = '<p class="cp-banner-note">이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.</p>'
      + '<iframe class="cp-banner-pc" src="https://ads-partners.coupang.com/widgets.html?id=' + pcId + '&template=carousel&trackingCode=AF8819972&subId=' + sub + '&width=' + pcW + '&height=' + pcH + '&tsource=" width="' + pcW + '" height="' + pcH + '" scrolling="no" loading="lazy" title="쿠팡 파트너스 배너"></iframe>'
      + '<iframe class="cp-banner-mobile" src="https://ads-partners.coupang.com/widgets.html?id=1047146&template=carousel&trackingCode=AF8819972&subId=' + sub + '&width=320&height=250&tsource=" width="320" height="250" scrolling="no" loading="lazy" title="쿠팡 파트너스 배너"></iframe>';
    return wrap;
  }
  main.insertBefore(banner('top', 1072185, 728, 90), main.firstChild);
  main.appendChild(banner('bottom', 1047143, 680, 140));
  var kids = Array.prototype.slice.call(main.children).filter(function (el) {
    return !el.classList.contains('cp-banner-wrap');
  });
  if (kids.length >= 2) {
    var mid = kids[Math.floor(kids.length / 2)];
    main.insertBefore(banner('mid', 1047143, 680, 140), mid);
  }
})();
