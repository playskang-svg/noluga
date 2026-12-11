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
    var t = norm(q); if (!t) return [];
    var res = IDX.filter(function (x) { if (onlyPlaces && (x.k === '지역' || x.k === '가이드')) return false; return norm(x.t + x.r + (x.d || '')).indexOf(t) >= 0; });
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
        if (!r.length) { pop.innerHTML = '<p class="empty">' + (onPick ? '목록에 없는 가게예요. 아래 문의서에 직접 적어 주세요.' : '검색 결과가 없어요. 지역명이나 상황(비올때, 아이와)으로 찾아보세요.') + '</p>'; pop.hidden = false; return; }
        pop.innerHTML = r.map(function (x) { var meta = esc(x.r + ' · ' + x.k + (x.n ? ' ' + x.n + '곳' : '')); return onPick ? '<button type="button" data-u="' + esc(x.u) + '" data-t="' + esc(x.t) + '" data-r="' + esc(x.r + ' ' + (x.d || '')) + '" data-k="' + esc(x.k) + '"><span>' + esc(x.t) + '</span><small>' + meta + '</small></button>' : '<a href="' + esc(x.u) + '"><span>' + esc(x.t) + '</span><small>' + meta + '</small></a>'; }).join('');
        pop.hidden = false;
      });
    }
    input.addEventListener('input', render);
    input.addEventListener('focus', function () { loadIdx(); if (input.value) render(); });
    input.addEventListener('keydown', function (e) {
      var items = $$('a,button', pop); if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach(function (x, i) { x.classList.toggle('on', i === cur); }); }
      if (e.key === 'Enter') { e.preventDefault(); (items[cur] || items[0]).click(); }
      if (e.key === 'Escape') pop.hidden = true;
    });
    pop.addEventListener('click', function (e) { var bt = e.target.closest('button'); if (bt && onPick) { onPick(bt.dataset); pop.hidden = true; } });
    document.addEventListener('click', function (e) { if (!input.parentNode.contains(e.target)) pop.hidden = true; });
  }
  bindSearch($('#hq'));

  // 홈 히어로 검색
  var go = $('#hsGo');
  if (go) go.addEventListener('click', function () { location.href = '/' + $('#hsRegion').value + '/' + $('#hsCat').value; });
  var hsr = $('#hsRegion');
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
