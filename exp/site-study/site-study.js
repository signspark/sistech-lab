/* 7Eyes EARTH — 신축 규모검토 (건축 › 신축 규모검토, window.__SS)
 * 지도에서 땅을 누르면 ① 지적도·용도지역·규제를 읽고 ② 법규표(data/zoning_rules.json)로 지을 수 있는 최대 범위를 구해 ③ 세 가지 안을 실제 3D 위에 세워 비교한다.
 * 숫자는 모두 js/site-study-calc.js, 도면은 js/site-study-draw.js. AI(2단계)는 /api/design 이 '모양 값'만 돌려주고, 계산·합격 판정은 여기서 다시 한다.
 * 자료: 브이월드 연속지적도 LP_PA_CBND_BUBUN · 용도지역 LT_C_UQ111(인천은 저장본 js/vw-local.js) · 토지이용계획 getLandUseAttr · 건축물대장 data/bldg-hub
 * localhost 는 브라우저 키가 없어 scripts/dev-server.js 의 /api/vworld/data·/api/vworld/ned 중계를 쓴다.
 * 엔진은 고치지 않는다. 기존 건물 숨김은 검토하는 필지 안만 3D 타일 clippingPolygons 로 잠시 가리고, 끄면 되돌린다.
 * 계획 검토용 — 법적 효력 없음, 건축사 확인 필요.
 */
(function () {
  'use strict';
  // 다른 사이트(SISTECH LAB)에서도 이 파일을 그대로 쓴다: window.SITE_STUDY_HOST 로 자료 위치·타일셋·AI 유무만 바꾼다
  var H = window.SITE_STUDY_HOST || {}, E = window.Engine, C = window.Cesium, S = window.SiteStudy, D = window.SiteStudyDraw;
  var A = { on: false, pick: false, rules: null, lot: null, sp: null, o: null, ctx: null, plans: [], sel: 0, busy: '', err: '', gen: 0, run: 0, z0: 0, env: true, hide: true, shadow: false, sunH: 12, open: {}, okRoad: false, prims: [], ds: null, clipped: [], custom: [], ai: { on: null, left: null, busy: '', err: '', draft: '', log: [] } };
  var D2R = Math.PI / 180;
  function esc(t) { return D.esc(t); }
  function toast(m, ms) { if (window.toast) window.toast(m, ms); }
  function n1(v) { return (Math.round(v * 10) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 }); }
  function css(n) { return C.Color.fromCssColorString(E.tok(n) || '#8E95A3'); }

  // ---------- 자료 ----------
  function getRules() { return A.rules ? Promise.resolve(A.rules) : fetch(H.rules || '/data/zoning_rules.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (j) { return (A.rules = j); }); }
  function jsonp(url, ms) {
    return new Promise(function (res, rej) {
      var cb = '__ss' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), s = document.createElement('script'), done = false;
      var fin = function () { done = true; clearTimeout(t); try { delete window[cb]; } catch (e) { window[cb] = undefined; } s.remove(); };
      var t = setTimeout(function () { if (!done) { fin(); window[cb] = function () {}; rej(new Error('응답 시간 초과')); } }, ms || 12000);
      window[cb] = function (d) { if (done) return; fin(); res(d); };
      s.onerror = function () { if (done) return; fin(); rej(new Error('네트워크 오류')); };
      s.src = url + '&callback=' + cb; document.head.appendChild(s);
    });
  }
  function feats(d) { var r = d && d.response; if (!r) throw new Error((d && (d.detail || d.error)) || '응답 없음'); if (r.status === 'NOT_FOUND') return []; if (r.status !== 'OK') throw new Error((r.error && (r.error.text || r.error.code)) || r.status); return (r.result && r.result.featureCollection && r.result.featureCollection.features) || []; }
  function vw(layer, geom, size) {   // 용도지역은 저장본이 JSONP 를 가로채므로 늘 JSONP, 지적도는 키가 없으면 로컬 중계
    var key = E.vworldKey && E.vworldKey(), qs = 'service=data&request=GetFeature&data=' + layer + '&geomFilter=' + encodeURIComponent(geom) + '&geometry=true&attribute=true&crs=EPSG:4326&format=json&size=' + (size || 10);
    if (!key && layer !== 'LT_C_UQ111') return fetch('/api/vworld/data?' + qs).then(function (r) { return r.json(); }).then(feats);
    return jsonp('https://api.vworld.kr/req/data?' + qs + '&key=' + (key || '') + '&domain=' + encodeURIComponent(E.vworldDomain())).then(feats);
  }
  function landUse(pnu) {
    var key = E.vworldKey && E.vworldKey(), qs = 'format=json&numOfRows=100&pageNo=1&pnu=' + pnu;
    return (key ? jsonp('https://api.vworld.kr/ned/data/getLandUseAttr?' + qs + '&key=' + key + '&domain=' + encodeURIComponent(E.vworldDomain())) : fetch('/api/vworld/ned?' + qs).then(function (r) { return r.json(); }))
      .then(function (d) { var f = d && d.landUses && d.landUses.field; if (!f) throw new Error('자료 없음'); return (Array.isArray(f) ? f : [f]).map(function (x) { return { name: x.prposAreaDstrcCodeNm, how: x.cnflcAtNm, date: x.lastUpdtDt }; }); });
  }
  function hub(pnu) {   // 지금 서 있는 건물 (건축물대장 저장본이 있는 동만)
    if (H.hub === false) return Promise.resolve(null);
    return fetch('/data/bldg-hub/' + pnu.slice(0, 10) + '.json').then(function (r) { return r.json(); }).then(function (j) {
      var k = (pnu[10] === '2' ? '1' : '0') + '-' + (+pnu.slice(11, 15)) + '-' + (+pnu.slice(15, 19)), t = (j.t || {})[k] || [], f = j.f || [], g = function (r, n) { return r[f.indexOf(n)]; };
      return t.map(function (r) { return { use: g(r, 'mainPurpsCdNm'), fl: +g(r, 'grndFlrCnt') || 0, a: +g(r, 'totArea') || 0, y: String(g(r, 'useAprDay') || '').slice(0, 4) }; });
    }).catch(function () { return null; });
  }

  // ---------- 좌표: 필지 가운데 원점, 동(+x)·북(+y) m ----------
  function frame(lon, lat) { var a = 6378137, e2 = 0.00669438, s = Math.sin(lat * D2R), w = 1 - e2 * s * s, my = a * (1 - e2) / Math.pow(w, 1.5) * D2R, mx = a / Math.sqrt(w) * Math.cos(lat * D2R) * D2R; return { lon: lon, lat: lat, to: function (q) { return [(q[0] - lon) * mx, (q[1] - lat) * my]; }, ll: function (q) { return [lon + q[0] / mx, lat + q[1] / my]; } }; }
  function mpOf(g) { return !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []; }
  function toMP(g, fr) { return mpOf(g).map(function (p) { return p.map(function (r) { return r.slice(0, -1).map(fr.to); }); }); }
  function jimok(p) { var m = String(p.jibun || '').trim().match(/([가-힣])$/); return m ? m[1] : ''; }

  // ---------- 땅 고르기 ----------
  function pickLL(pos) {
    var sc = E.viewer.scene, c = null, pk = sc.pick(pos);
    if (C.defined(pk) && sc.pickPositionSupported) c = sc.pickPosition(pos);
    if (!c) { var ray = E.viewer.camera.getPickRay(pos); c = ray && sc.globe.pick(ray, sc); }
    if (!c) c = E.viewer.camera.pickEllipsoid(pos, sc.globe.ellipsoid);
    if (!c) return null; var g = C.Cartographic.fromCartesian(c); return [g.longitude / D2R, g.latitude / D2R];
  }
  function hook() {   // 켜져 있고 땅을 고르는 중일 때만 지도 클릭을 쓴다 (store-check.js 와 같은 방식)
    var h = window.handler, T = C.ScreenSpaceEventType.LEFT_CLICK;
    if (h && A.own) { A.own.destroy(); A.own = null; }
    if (!h) { A.own = A.own || new C.ScreenSpaceEventHandler(E.viewer.scene.canvas); h = A.own; }
    if (A.hooked === h) return; var prev = h.getInputAction(T);
    h.setInputAction(function (e) { if (A.on && A.pick) { var p = pickLL(e.position); if (p) lookup(p[0], p[1]); return; } if (prev && h === window.handler) prev(e); }, T);
    A.hooked = h;
  }
  function setPick(on) { A.pick = on; E.viewer.canvas.style.cursor = on ? 'crosshair' : ''; if (on) hook(); }

  function lookup(lon, lat) {
    var gen = ++A.gen; A.busy = '땅을 읽는 중…'; A.err = ''; paint();
    return getRules().then(function () { return vw('LP_PA_CBND_BUBUN', 'POINT(' + lon.toFixed(7) + ' ' + lat.toFixed(7) + ')', 5); }).then(function (fs) {
      if (gen !== A.gen) return; if (!fs.length) throw new Error('이 자리의 필지를 찾지 못했습니다');
      var f = fs[0], pr = f.properties || {}, jm = jimok(pr); if (jm === '도') throw new Error('길(도로)입니다. 건물을 지을 땅을 누르세요');
      var polys = mpOf(f.geometry).sort(function (a, b) { return Math.abs(S.ringArea(b[0])) - Math.abs(S.ringArea(a[0])); }), r0 = polys[0][0], la = 0, lo = 0; r0.forEach(function (q) { lo += q[0]; la += q[1]; });
      var fr = frame(lo / r0.length, la / r0.length), bx = [1e9, 1e9, -1e9, -1e9]; r0.forEach(function (q) { bx = [Math.min(bx[0], q[0]), Math.min(bx[1], q[1]), Math.max(bx[2], q[0]), Math.max(bx[3], q[1])]; });
      var m = 0.0006, box = 'BOX(' + [bx[0] - m, bx[1] - m, bx[2] + m, bx[3] + m].map(function (v) { return v.toFixed(7); }).join(',') + ')';
      return Promise.all([vw('LP_PA_CBND_BUBUN', box, 1000), vw('LT_C_UQ111', box, 100).catch(function () { return null; }), landUse(pr.pnu).catch(function () { return null; }), hub(pr.pnu)]).then(function (a) {
        if (gen !== A.gen) return;
        var nb = a[0].filter(function (x) { return x.properties.pnu !== pr.pnu; }).map(function (x) { return { mp: toMP(x.geometry, fr), jimok: jimok(x.properties) }; }), sp = S.splitSides(r0.slice(0, -1).map(fr.to), nb), region = S.regionOf(A.rules, pr.pnu);
        var known = Object.keys((region || A.rules.regions.incheon).zones), zs = (a[1] || []).filter(function (x) { return known.indexOf((x.properties || {}).uname) >= 0; }).map(function (x) { return { name: x.properties.uname, mp: toMP(x.geometry, fr) }; });
        var lotMp = [[S.cleanRing(sp.ring)]], share = {}; zs.forEach(function (z) { share[z.name] = (share[z.name] || 0) + S.area(S.inter(z.mp, lotMp)); });
        var LA = S.area(lotMp), names = Object.keys(share).filter(function (k) { return share[k] / LA > 0.02; }).sort(function (x, y) { return share[y] - share[x]; });
        if (!names.length && a[2]) names = a[2].map(function (x) { return x.name; }).filter(function (x) { return known.indexOf(x) >= 0; });
        // 정북 이웃이 전용·일반주거인가: 북쪽 변(길이면 건너편) 2 m 밖의 용도지역
        sp.sides.forEach(function (s) { if (!s.north) return; var i = s.edges[s.edges.length >> 1], p = sp.ring[i], q = sp.ring[(i + 1) % sp.ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), d = (s.kind === 'lot' ? 0 : s.w) + 2, x = (p[0] + q[0]) / 2 + (q[1] - p[1]) / L * d, y = (p[1] + q[1]) / 2 - (q[0] - p[0]) / L * d, z = zs.filter(function (k) { return S.inside(k.mp, x, y); })[0]; s.zone = z ? z.name : ''; s.res = !z || /전용주거|일반주거/.test(z.name); });
        A.lot = { pnu: pr.pnu, addr: String(pr.addr || '').replace(/^(인천광역시|서울특별시|경기도)\s*/, '') || pr.jibun, jimok: jm, fr: fr, ring: r0, area: LA, parts: polys.length, region: region, zones: names, share: share, uses: a[2], hub: a[3], holes: polys[0].length > 1 };
        A.sp = sp; A.okRoad = false; A.o = { zone: names[0] || '', use: 'retail', limits: {}, sunMode: region ? region.sun['default'] : null, sunOff: false, h1: 4, h: 3.3, unit: 50, extraPark: 0 };
        A.busy = ''; A.sel = 0; A.ai.log = []; A.ai.busy = A.ai.err = A.ai.draft = ''; A.custom = []; aiReady(); setPick(false); hideReset();
        // 표는 바로, 3D 는 땅 높이를 잰 다음 (타일을 더 받아야 해서 몇 초 걸릴 수 있음)
        A.zOk = false; ground().then(function (z) { if (gen !== A.gen) return; A.z0 = z; A.zOk = true; draw(); paint(); });
        return calc();
      });
    }).catch(function (e) { if (gen !== A.gen) return; A.busy = ''; A.err = e.message || String(e); paint(); });
  }
  // 땅 높이: 길에 닿은 쪽(면)마다 바깥 1.5·3·4.5 m 점의 3D 타일 높이를 재고, 면마다 가장 낮은 값을 노면으로 본다 (가로수·차가 섞여도 땅이 잡히게).
  // 기준 높이 = 노면들의 평균, 땅 높이 차 = 노면끼리의 차이. 길이 없으면 둘레 전체에서 아래쪽 30%
  function ground() {
    var sc = E.viewer.scene, R = A.sp.ring, road = A.sp.sides.filter(function (s) { return s.kind === 'road' && s.w >= 2; }), pts = [], g0 = sc.globe.getHeight(C.Cartographic.fromDegrees(A.lot.fr.lon, A.lot.fr.lat)) || 0;
    var put = function (i, side, off, n) { var a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (var k = 0; k < n; k++) { var t = (k + 0.5) / n, q = A.lot.fr.ll([a[0] + (b[0] - a[0]) * t + (b[1] - a[1]) / L * off, a[1] + (b[1] - a[1]) * t - (b[0] - a[0]) / L * off]), g = C.Cartographic.fromDegrees(q[0], q[1]); g.side = side; pts.push(g); } };
    if (road.length) road.forEach(function (s, j) { var per = Math.max(1, Math.round(12 / s.edges.length)); s.edges.forEach(function (i) { [1.5, 3, 4.5].forEach(function (off) { if (off <= s.w) put(i, j, off, Math.max(1, Math.round(per / 3))); }); }); });
    else R.forEach(function (a, i) { put(i, 0, 1.5, 2); });
    pts = pts.slice(0, 60);
    var level = function (h) {   // 높이들 → 땅 높이 (못 쟀으면 null)
      var v = []; h.forEach(function (z, i) { if (z != null && isFinite(z) && z > -50) v.push([pts[i].side, z]); });
      if (v.length < Math.min(3, pts.length)) return null;
      if (!road.length) { A.slope = null; v.sort(function (x, y) { return x[1] - y[1]; }); return v[Math.floor(v.length * 0.3)][1]; }
      var lo = {}; v.forEach(function (x) { lo[x[0]] = Math.min(lo[x[0]] == null ? 1e9 : lo[x[0]], x[1]); }); lo = Object.keys(lo).map(function (k) { return lo[k]; });
      A.slope = lo.length > 1 ? Math.max.apply(null, lo) - Math.min.apply(null, lo) : null;
      return lo.reduce(function (x, y) { return x + y; }, 0) / lo.length;
    };
    if (!sc.sampleHeightSupported) return Promise.resolve(g0);
    // 먼저 지금 화면에 올라온 타일로 바로 재고, 가장 자세한 타일을 받으면 다시 맞춘다 (점마다 픽 렌더)
    var z = level(pts.map(function (p) { return sc.sampleHeight(p, A.prims); })), gen = A.gen;
    sc.sampleHeightMostDetailed(pts.map(function (p) { return C.Cartographic.clone(p); }), A.prims).then(function (a) { if (gen !== A.gen) return; var b = level(a.map(function (p) { return p && p.height; })); if (b != null && Math.abs(b - A.z0) > 0.15) { A.z0 = b; draw(); } paint(); }, function () {});
    return Promise.resolve(z == null ? g0 : z);
  }

  // ---------- 계산 ----------
  function makeCtx() { return S.makeCtx({ ring: A.sp.ring, edges: S.edgesOf(A.sp), rules: A.rules, region: A.lot.region, zone: A.o.zone, use: A.o.use, sunMode: A.o.sunMode, sunOff: A.o.sunOff, limits: A.o.limits, h1: A.o.h1, h: A.o.h, unit: A.o.unit, extraPark: A.o.extraPark }); }
  function specs() { return S.defaultSpecs().map(function (s, i) { return (A.custom && A.custom[i]) || s; }); }
  function calc() {
    var run = ++A.run; A.err = '';
    try { A.ctx = makeCtx(); } catch (e) { A.err = '필지 모양을 계산하지 못했습니다: ' + e.message; paint(); return Promise.resolve(); }
    if (A.ctx.lim.bcr == null || A.ctx.lim.far == null) { A.plans = []; draw(); paint(); return Promise.resolve(); }
    A.busy = '세 가지 안을 계산하는 중…'; A.plans = []; paint();
    var ls = specs(), i = 0;
    return new Promise(function (done) {
      (function step() {   // 한 안씩 나눠 계산해 화면이 멈추지 않게
        if (run !== A.run) return done();
        if (i < ls.length) { var p = null; try { p = S.fitPlan(A.ctx, ls[i]); } catch (e) { console.warn('[규모검토]', e); } A.plans[i] = named(p, ls[i]); i++; return setTimeout(step, 0); }
        if (!(A.custom && A.custom[0])) S.settleMax(A.plans);
        A.busy = ''; if (!A.plans[A.sel]) A.sel = Math.max(0, A.plans.findIndex(Boolean)); draw(); paint(); done();
      })();
    });
  }
  function named(p, s) { if (p) { p.name = s.name; p.concept = s.concept || ''; p.ai = !!s.ai; } return p; }
  function plan() { return A.plans[A.sel] || null; }

  // ---------- AI 배치안: 서버(/api/design)는 모양 값만 돌려주고, 여기서 다시 계산해 합격한 안만 화면에 올린다 ----------
  var AI_ERR = { no_key: 'AI 배치안은 서버 설정 전이라 쓸 수 없습니다', no_limit: 'AI 배치안은 서버 설정 전이라 쓸 수 없습니다', daily_limit: '오늘 쓸 수 있는 횟수를 다 썼습니다', busy: 'AI 서버가 붐빕니다. 잠시 뒤 다시 해 보세요', refused: 'AI가 이 요청에는 답하지 않았습니다. 다르게 써 보세요', bad_answer: 'AI 답을 읽지 못했습니다. 다시 해 보세요', key_rejected: 'AI 서버가 등록된 키를 받아들이지 않습니다. 관리자에게 알려 주세요', too_large: '필지 모양이 너무 복잡해 보낼 수 없습니다' };
  function aiFetch(opt) { return fetch('/api/design', opt).then(function (r) { return r.json().catch(function () { return { ok: false }; }); }, function () { return { ok: false }; }); }
  function aiReady() { if (H.ai === false || A.ai.on != null) return; aiFetch().then(function (j) { A.ai.on = !!j.ok || j.error === 'daily_limit'; A.ai.left = j.left == null ? null : j.left; A.ai.why = AI_ERR[j.error] || 'AI 서버에 연결하지 못했습니다'; paint(); }); }
  function aiBody(text, fail) {   // 주소·필지번호는 넣지 않는다
    var c = A.ctx, L = c.lim, r1 = function (v) { return v == null ? null : Math.round(v * 100) / 100; };
    return { message: text, fail: fail || [], log: A.ai.log.slice(-6), site: { area: r1(c.siteArea), ring: A.sp.ring.map(function (q) { return [r1(q[0]), r1(q[1])]; }), sides: A.sp.sides.map(function (s) { return { dir: s.dir, L: r1(s.L), kind: s.kind, w: r1(s.w || 0) }; }), zone: A.o.zone, use: c.use.name, bcr: L.bcr, far: L.far, maxFloors: L.maxFloors, maxH: L.maxH, sun: !!c.sunSteps, h1: c.h1, h: c.h },
      plans: A.plans.filter(Boolean).map(function (p) { return { spec: Object.assign({}, p.spec, { name: p.name }), gfa: r1(p.gfa), far: r1(p.far), bcr: r1(p.bcr), floors: p.nFloors, park: p.parking.n + c.extraPark, need: p.need.n, pass: p.pass, tuned: p.tuned || [] }; }) };
  }
  function askAI(text) {
    text = String(text || '').trim(); var g = A.ai; if (g.busy || A.busy || !A.ctx || !A.plans.length) return; var gen = A.gen;
    var stop = function (m) { if (gen !== A.gen) return; g.busy = ''; g.err = m || ''; paint(); };
    var round = function (n, fail) {
      g.busy = n ? '계산에서 떨어진 안을 고치는 중…' : 'AI가 배치안을 만드는 중…'; g.err = ''; paint();
      return aiFetch({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(aiBody(text, fail)) }).then(function (j) {
        if (gen !== A.gen) return; if (j.left != null) g.left = j.left;
        if (!j.ok) return stop(AI_ERR[j.error] || 'AI 서버에 연결하지 못했습니다');
        g.busy = '제안을 계산하는 중…'; paint();
        return fitAll(j.options.map(function (s) { return Object.assign({ ai: true }, s); }), gen).then(function (r) {
          if (!r) return; var bad = r.list.filter(function (x) { return !x.p || !x.p.pass; });
          if (bad.length && !n) return round(1, bad.map(function (x) { return x.s.name + ': ' + (x.p ? x.p.checks.filter(function (k) { return k.ok === false; }).map(function (k) { return k.name + ' ' + k.val + ' (기준 ' + k.lim + ')'; }).join(', ') : '이 모양으로는 건물과 계단 자리를 놓지 못함'); }));
          var first = -1; r.list.forEach(function (x, i) { if (!x.p || !x.p.pass) return; var o = A.plans[i]; if (first < 0 && !(o && o.pass && Math.abs(o.gfa - x.p.gfa) < 0.5 && Math.abs(o.footArea - x.p.footArea) < 0.5)) first = i; A.custom[i] = x.s; A.plans[i] = x.p; });
          if (first >= 0) A.sel = first;
          g.log.push({ role: 'me', text: text || '서로 다른 세 안을 제안해 주세요' }, { role: 'ai', text: j.reply }); g.draft = '';
          stop(bad.length ? (bad.length === 3 ? '제안한 안이 모두 법규 계산을 통과하지 못해 앞의 안을 그대로 둡니다' : '법규 계산을 통과하지 못한 ' + bad.length + '개는 앞의 안을 그대로 둡니다') : '');
          if (r.run !== A.run) return calc(); draw();   // 계산하는 사이 조건이 바뀌었으면 새 조건으로 다시
        });
      });
    };
    return round(0).catch(function (e) { console.warn('[규모검토] AI', e); stop('AI 제안을 처리하지 못했습니다'); });
  }
  function fitAll(ls, gen) {
    var run = A.run, i = 0, list = [], c = A.ctx;
    return new Promise(function (done) { (function step() { if (gen !== A.gen) return done(null); if (i >= ls.length) return done({ list: list, run: run }); var p = null; try { p = S.fitPlan(c, ls[i]); } catch (e) { console.warn('[규모검토]', e); } list.push({ s: ls[i], p: named(p, ls[i]) }); i++; setTimeout(step, 0); })(); });
  }

  // ---------- 3D ----------
  function v3(q, z) { var l = A.lot.fr.ll(q); return C.Cartesian3.fromDegrees(l[0], l[1], A.z0 + z); }
  function hier(p) { return new C.PolygonHierarchy(p[0].map(function (q) { return v3(q, 0); }), p.slice(1).map(function (r) { return new C.PolygonHierarchy(r.map(function (q) { return v3(q, 0); })); })); }
  function inst(mp, z0, z1, col, out) { mp.forEach(function (p) { out.push(new C.GeometryInstance({ geometry: new C.PolygonGeometry({ polygonHierarchy: hier(p), height: A.z0 + z1, extrudedHeight: A.z0 + z0, vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT }), attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(col) } })); }); }
  function edge(mp, z0, z1, col, out) { mp.forEach(function (p) { out.push(new C.GeometryInstance({ geometry: new C.PolygonOutlineGeometry({ polygonHierarchy: hier(p), height: A.z0 + z1, extrudedHeight: A.z0 + z0 }), attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(col) } })); }); }
  function add(list, line, alpha) {
    if (!list.length) return;
    A.prims.push(E.viewer.scene.primitives.add(new C.Primitive({ geometryInstances: list, asynchronous: false, shadows: line || alpha ? C.ShadowMode.DISABLED : C.ShadowMode.ENABLED, appearance: new C.PerInstanceColorAppearance({ flat: !!line || !!alpha, translucent: !!alpha, closed: !alpha && !line, renderState: line ? { lineWidth: 1 } : undefined }) })));
  }
  function clear3d() { A.prims.forEach(function (p) { E.viewer.scene.primitives.remove(p); }); A.prims = []; if (A.ds) A.ds.entities.removeAll(); }
  function draw() {
    clear3d(); if (!A.on || !A.lot) { hideApply(false); E.viewer.scene.requestRender(); return; }
    if (!A.ds) { A.ds = new C.CustomDataSource('site-study'); E.viewer.dataSources.add(A.ds); }
    if (!A.zOk) return;
    var pl = plan(), c = A.ctx, ring = A.sp.ring, line = function (pts, z, col, w) { A.ds.entities.add({ polyline: { positions: pts.concat([pts[0]]).map(function (q) { return v3(q, z); }), width: w, arcType: C.ArcType.NONE, material: col, depthFailMaterial: col.withAlpha(0.35) } }); };
    line(ring, 0.25, css('--c-lime'), 3);
    if (pl) {
      var solid = [], lines = [], mass = css('--data-model-bldg'), ink = css('--c-navy'), top = pl.height;
      if (A.hide) inst(c.lot, -0.6, 0.02, css('--data-model-ground'), solid);
      pl.floors.forEach(function (f) {
        if (f.piloti) { inst(pl.core, 0, f.z1, mass, solid); inst(f.poly, f.z1 - 0.5, f.z1, mass, solid); columns(f.poly, pl).forEach(function (q) { inst([[[[q[0] - .25, q[1] - .25], [q[0] + .25, q[1] - .25], [q[0] + .25, q[1] + .25], [q[0] - .25, q[1] + .25]]]], 0, f.z1 - 0.5, mass, solid); }); }
        else inst(f.poly, f.z0 + 0.02, f.z1 - 0.02, mass, solid);
        edge(f.poly, f.piloti ? f.z1 - 0.5 : f.z0, f.z1, ink, lines);
      });
      add(solid); add(lines, true);
      pl.parking.stalls.forEach(function (s) { line(s[0][0], 0.12, css('--data-road-white'), 2); });
      if (A.env) { var ev = [], el = [], ec = css('--data-ss-env'); var ls = S.envelope(c, Math.max(top, 10)); ls.forEach(function (l, i) { inst(l.poly, l.z0 + 0.05, l.z1 + 0.05, ec.withAlpha(0.12), ev); if (i === 0 || i === ls.length - 1 || i % 4 === 0) edge(l.poly, l.z0 + 0.05, l.z1 + 0.05, ec.withAlpha(0.6), el); }); add(ev, false, true); add(el, true, true); }
      var b = S.bbox(pl.foot);
      A.ds.entities.add({ position: v3([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], top + 3), label: { text: '가상 계획안 · ' + pl.name + '\n' + pl.nFloors + '층 ' + n1(top) + ' m', font: '700 14px "Noto Sans KR", sans-serif', fillColor: css('--data-road-white'), showBackground: true, backgroundColor: css('--c-navy').withAlpha(0.85), backgroundPadding: new C.Cartesian2(8, 6), verticalOrigin: C.VerticalOrigin.BOTTOM, disableDepthTestDistance: Infinity } });
    }
    hideApply(A.hide && !!pl); sun(); E.viewer.scene.requestRender();
  }
  function columns(poly, pl) {   // 필로티 기둥: 외곽 꼭짓점 안쪽 0.4 m (보기용, 구조 계획 아님). 주차 칸 위는 뺀다
    var r = poly[0][0], o = [], cx = 0, cy = 0; r.forEach(function (q) { cx += q[0] / r.length; cy += q[1] / r.length; });
    r.forEach(function (q) { var d = Math.hypot(cx - q[0], cy - q[1]) || 1, p = [q[0] + (cx - q[0]) / d * 0.4, q[1] + (cy - q[1]) / d * 0.4]; if (!pl.parking.stalls.some(function (s) { return S.inside(s, p[0], p[1]); }) && !o.some(function (z) { return Math.hypot(z[0] - p[0], z[1] - p[1]) < 2; })) o.push(p); });
    return o;
  }
  // 검토하는 필지 안의 기존 건물(3D 타일)만 잠시 가린다. 다른 도구(수평 단면)가 이미 자르고 있으면 건드리지 않는다
  function tilesets() { if (H.tilesets) return H.tilesets(); var a = window.__R ? Object.keys(window.__R.loaded).map(function (k) { return window.__R.loaded[k].ts; }) : []; if (E.tileset && a.indexOf(E.tileset) < 0) a.push(E.tileset); return a.filter(function (t) { return t && !(t.isDestroyed && t.isDestroyed()); }); }
  // 끌 때 clippingPolygons 를 지우면 Cesium 1.126 은 타일 모델이 지워진 도형을 계속 참조해 높이 재기·그리기가 멈춘다. 지우지 않고 끄기만 하고, 다시 쓸 때 도형만 바꾼다
  function hideApply(on) {
    var key = on && A.lot ? A.lot.pnu : '', sc = E.viewer.scene; A.hideMsg = '';
    A.clipped = A.clipped.filter(function (x) { return !(x.ts.isDestroyed && x.ts.isDestroyed()) && !x.cp.isDestroyed() && x.ts.clippingPolygons === x.cp; });
    if (!key) { A.clipped.forEach(function (x) { x.cp.enabled = false; x.key = ''; }); return; }
    if (!C.ClippingPolygonCollection.isSupported(sc)) { A.hideMsg = '이 브라우저는 기존 건물 숨기기를 지원하지 않습니다'; return; }
    var pos = A.sp.ring.map(function (q) { return v3(q, 0); });
    tilesets().forEach(function (ts) {
      var x = A.clipped.filter(function (k) { return k.ts === ts; })[0];
      if (!x) { if (ts.clippingPolygons && ts.clippingPolygons.enabled && ts.clippingPolygons.length) { A.hideMsg = '수평 단면을 끄면 기존 건물을 숨길 수 있습니다'; return; } x = { ts: ts, cp: new C.ClippingPolygonCollection({ inverse: false }), key: '' }; ts.clippingPolygons = x.cp; A.clipped.push(x); }
      if (x.key !== key) { x.cp.removeAll(); x.cp.add(new C.ClippingPolygon({ positions: pos })); x.key = key; }
      x.cp.enabled = true;
    });
  }
  function hideReset() { hideApply(false); }
  function sun() { if (A.shadow) { E.setSun(11, 21, A.sunH); E.setShadows(true); } }
  function setShadow(on) { A.shadow = on; if (on) sun(); else { E.setShadows(false); E.setSun(); } E.viewer.scene.requestRender(); }
  function goTo() { if (!A.lot) return; var h = (plan() || { height: 12 }).height, d = Math.max(70, Math.sqrt(A.lot.area) * 2.6 + h * 2.2); E.viewer.camera.flyToBoundingSphere(new C.BoundingSphere(v3([0, 0], h / 2), 1), { duration: 1.6, offset: new C.HeadingPitchRange(A.ctx && A.ctx.front ? Math.atan2(-A.ctx.front.nx, -A.ctx.front.ny) + 0.45 : 0.4, -28 * D2R, d) }); }

  // ---------- 화면 ----------
  function num(id, label, val, unit, ph, step) { return '<label class="ss-f"><span>' + label + '</span><i><input type="number" inputmode="decimal" min="0" step="' + (step || 'any') + '" data-ssin="' + id + '" value="' + (val == null ? '' : val) + '" placeholder="' + (ph == null ? '없음' : ph) + '"><em>' + unit + '</em></i></label>'; }
  function sel(id, label, opts, val) { return '<label class="ss-f"><span>' + label + '</span><select data-ssin="' + id + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>'; }
  function swRow(id, label, on) { return '<div class="row"><span class="n">' + label + '</span><button class="sw" type="button" role="switch" data-ss="' + id + '" aria-checked="' + !!on + '" aria-label="' + label.replace(/<[^>]*>/g, '').trim() + '"></button></div>'; }
  var WARN = /지구단위계획|경관지구|고도지구|방화지구|방재지구|보호지구|문화|역사|보존|정비구역|재정비|재개발|개발제한|토지거래|군사|비행안전|대공방어|교육환경|상대보호|절대보호|접도|건축허가|개발행위|소로|중로|대로|광로/;
  function lotHtml() {
    var L = A.lot, o = A.o, c = A.ctx, tags = [];
    if (L.uses) L.uses.forEach(function (u) { if (WARN.test(u.name) && !tags.some(function (t) { return t === u.name; })) tags.push(u.name + (u.how && u.how !== '포함' ? ' (' + u.how + ')' : '')); });
    var warns = [];
    if (!L.region) warns.push('이 지역은 법규표가 없습니다. 건폐율·용적률을 직접 넣으세요 (지금은 인천만)');
    if (!L.zones.length) warns.push('용도지역을 찾지 못했습니다. 직접 고르세요'); else if (L.zones.length > 1) warns.push('용도지역이 둘 이상 걸칩니다: ' + L.zones.map(function (z) { return z + ' ' + Math.round(L.share[z] / L.area * 100) + '%'; }).join(', '));
    if (!L.uses) warns.push('토지이용계획을 읽지 못했습니다. 지구단위계획 여부를 토지이음에서 확인하세요');
    if (tags.some(function (t) { return /지구단위계획/.test(t); })) warns.push('지구단위계획구역입니다. 별도 지침이 이 값보다 먼저입니다');
    if (A.slope > 1.5) warns.push('땅 높이 차가 약 ' + n1(A.slope) + ' m입니다. 높이 기준면을 따로 정해야 합니다');
    if (L.parts > 1 || L.holes) warns.push('필지가 나뉘어 있거나 구멍이 있어 가장 큰 바깥 모양만 계산했습니다');
    if (c && c.use.warn) warns.push(c.use.warn); if (c && c.lim.note) warns.push(c.lim.note);
    var ex = L.hub && L.hub.length ? '<div class="ss-now">지금 건물 <b>' + L.hub.length + '동</b> · 연면적 <b class="num">' + n1(L.hub.reduce(function (s, h) { return s + h.a; }, 0)) + '㎡</b>' + (L.hub[0].y ? ' · ' + esc(L.hub[0].y) + '년' : '') + '</div>' : '';
    return '<div class="ss-lot"><b>' + esc(L.addr) + '</b><span class="num">' + n1(c ? c.siteArea : L.area) + '㎡</span></div>' + ex +
      sel('zone', '용도지역', [['', '고르세요']].concat(Object.keys((L.region || A.rules.regions.incheon).zones).map(function (z) { return [z, z]; })), o.zone) +
      sel('use', '지을 용도', Object.keys(A.rules.uses).map(function (k) { return [k, A.rules.uses[k].name]; }), o.use) +
      (tags.length ? '<div class="ss-tags">' + tags.slice(0, 8).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
      (warns.length ? '<ul class="ss-warn">' + warns.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '');
  }
  function det(id, title, right, body) { return '<details class="ss-d" data-ssd="' + id + '"' + (A.open[id] ? ' open' : '') + '><summary><b>' + title + '</b><span>' + (right || '') + '</span></summary>' + body + '</details>'; }
  function sidesHtml() {
    var KN = [['road', '길'], ['lot', '옆 땅'], ['open', '공지·하천']];
    return A.sp.sides.map(function (s, i) {
      return '<div class="ss-side"><b>' + s.dir + '</b><em class="num">' + n1(s.L) + ' m</em><select data-ssside="' + i + '" data-k="kind" aria-label="' + s.dir + ' 종류">' + KN.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === s.kind ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>' +
        (s.kind !== 'lot' ? '<i><input type="number" min="0" step="0.1" data-ssside="' + i + '" data-k="w" value="' + s.w + '" aria-label="' + s.dir + ' 폭"><em>m</em></i>' : '<i></i>') +
        (s.north && A.ctx && A.ctx.lim.sun ? '<label class="ss-ck"><input type="checkbox" data-ssside="' + i + '" data-k="res"' + (s.res ? ' checked' : '') + '>북쪽 이웃이 주거지역' + (s.zone ? ' (' + esc(s.zone) + ')' : '') + '</label>' : '') + '</div>';
    }).join('');
  }
  function condHtml() {
    var o = A.o, c = A.ctx, r = A.lot.region, L = c.lim, b = S.limitsOf(A.rules, r, o.zone, o.use, null);
    return det('road', '길과 옆 땅', A.okRoad ? '확인함' : '<i class="ss-o">확인 필요</i>', sidesHtml() + '<label class="ss-ck ss-okr"><input type="checkbox" data-ssin="okRoad"' + (A.okRoad ? ' checked' : '') + '>길 폭을 현황과 견줘 확인했습니다</label>') +
      det('lim', '법규 한도', '건폐 ' + (L.bcr == null ? '?' : L.bcr) + ' · 용적 ' + (L.far == null ? '?' : L.far) + '%',
        num('bcr', '건폐율', o.limits.bcr, '%', b.bcr) + num('far', '용적률', o.limits.far, '%', b.far) + num('maxFloors', '층수 한도', o.limits.maxFloors, '층', b.maxFloors, 1) + num('maxH', '높이 한도', o.limits.maxH, 'm', b.maxH) +
        (L.sun && r ? sel('sun', '정북 일조', [['ordinance', r.sun.ordinance.name], ['act', r.sun.act.name], ['off', '적용 제외']], o.sunOff ? 'off' : o.sunMode) : '') + (r ? '<p class="ss-law">' + esc(r.zoningLaw) + (L.sun ? '<br>' + esc((r.sun[o.sunMode] || r.sun.ordinance).law) : '') + '</p>' : '')) +
      det('bld', '층고·주차', '1층 ' + o.h1 + ' · 위층 ' + o.h + ' m', num('h1', '1층 층고', o.h1, 'm') + num('h', '위층 층고', o.h, 'm') + (c.use.parking.unit ? num('unit', '세대 전용면적', o.unit, '㎡') : '') + num('extraPark', '지하·기계식 주차', o.extraPark || '', '대', 0, 1));
  }
  function cmpHtml() {
    var P = A.plans, best = 0; if (!P.some(Boolean)) return '<p class="ss-msg">이 조건으로는 지을 수 있는 안을 찾지 못했습니다. 땅이 좁아 계단 자리(5 × 2.7 m)를 놓지 못하거나, 길 폭·한도 값이 맞지 않을 수 있습니다.</p>';
    var row = function (t, f) { return '<tr><th scope="row">' + t + '</th>' + P.map(function (p, i) { return '<td' + (i === A.sel ? ' class="on"' : '') + '>' + (p ? f(p) : '–') + '</td>'; }).join('') + '</tr>'; };
    return '<table class="ss-cmp"><thead><tr><td></td>' + P.map(function (p, i) { return '<th scope="col"' + (i === A.sel ? ' class="on"' : '') + '><button type="button" data-ssplan="' + i + '" aria-pressed="' + (i === A.sel) + '"' + (p ? '' : ' disabled') + '>' + esc((p && p.name) || specs()[i].name) + '</button></th>'; }).join('') + '</tr></thead><tbody>' +
      row('연면적', function (p) { return '<b class="num">' + n1(p.gfa) + '</b>㎡'; }) + row('용적률', function (p) { return '<span class="num">' + n1(p.far) + '%</span>'; }) + row('건폐율', function (p) { return '<span class="num">' + n1(p.bcr) + '%</span>'; }) +
      row('층·높이', function (p) { return '<span class="num">' + p.nFloors + '층 ' + n1(p.height) + ' m</span>'; }) + row('주차', function (p) { return '<span class="num">' + (p.parking.n + A.ctx.extraPark) + '/' + p.need.n + '대</span>'; }) +
      row('법규 검사', function (p) { return p.pass ? '<span class="ss-ok">통과</span>' : '<span class="ss-no">' + p.checks.filter(function (c) { return c.ok === false; }).length + '건 안 맞음</span>'; }) + '</tbody></table>';
  }
  function planHtml() {
    var p = plan(); if (!p) return '';
    return (p.concept ? '<p class="ss-con">' + (p.ai ? '<b>AI 제안</b> ' : '') + esc(p.concept) + '</p>' : '') + (p.tuned && p.tuned.length ? '<p class="ss-tune">법규에 맞추려고 바꾼 것: ' + esc(p.tuned.join(', ')) + '</p>' : '') +
      det('chk', '검사 결과', p.checks.filter(function (c) { return c.ok; }).length + '/' + p.checks.length + ' 통과', '<ul class="ss-chk">' + p.checks.map(function (c) { return '<li class="' + (c.ok === false ? 'no' : c.ok == null ? 'na' : 'ok') + '"><b>' + esc(c.name) + '</b><span class="num">' + esc(c.val) + '</span><em>' + esc(c.lim) + '</em><small>' + esc(c.law) + '</small></li>'; }).join('') + '</ul>') +
      det('dwg', '배치도 · 단면도', '', '<div class="ss-dwg">' + D.sitePlan(A.ctx, p, pal(), true) + D.section(A.ctx, p, pal(), true) + '</div>');
  }
  function pal() { var t = E.tok; return { paper: t('--surface-solid'), ink: t('--text'), sub: t('--text-sub'), road: t('--gray-1'), lot: t('--surface-solid'), mass: t('--data-model-bldg'), warn: t('--c-orange'), warnText: t('--text-orange') }; }
  function html() {
    if (!A.lot && !A.busy) return '<div class="ss-first"><b>검토할 땅을 지도에서 누르세요</b><span>인천의 땅이면 법규 값을 자동으로 채웁니다</span></div>' + (A.err ? '<p class="ss-msg ss-o">' + esc(A.err) + '</p>' : '');
    if (!A.lot) return '<p class="ss-msg" role="status">' + esc(A.busy) + '</p>';
    var ready = A.ctx && A.ctx.lim.bcr != null && A.ctx.lim.far != null;
    return lotHtml() + (A.ctx ? condHtml() : '') + (A.err ? '<p class="ss-msg ss-o">' + esc(A.err) + '</p>' : '') + (A.busy ? '<p class="ss-msg" role="status">' + esc(A.busy) + '</p>' : ready ? cmpHtml() + planHtml() + aiHtml() : '<p class="ss-msg">용도지역을 고르거나 건폐율·용적률을 넣으면 계산합니다.</p>') + (A.zOk || A.busy ? '' : '<p class="ss-msg" role="status">3D에 세우려고 땅 높이를 재는 중…</p>') +
      (A.busy || !plan() ? '' : '<div class="box ss-view">' + swRow('env', '지을 수 있는 최대 범위 <i class="ss-key"></i>', A.env) + swRow('hide', '지금 건물 숨기기', A.hide) + swRow('shadow', '동지 그림자', A.shadow) + (A.shadow ? '<label class="ss-sun"><input type="range" min="9" max="15" step="0.5" value="' + A.sunH + '" data-ssin="sunH" aria-label="시각"><b class="num" id="ssHr">' + hhmm(A.sunH) + '</b></label>' : '') + (A.hide && A.hideMsg ? '<p class="ss-msg ss-o">' + esc(A.hideMsg) + '</p>' : '') + '</div>' +
      '<div class="ss-btns"><button type="button" class="btn" data-ss="report">검토서 저장</button><button type="button" class="btn" data-ss="dxf">DXF 저장</button></div>') +
      '<div class="ss-btns"><button type="button" class="btn" data-ss="goto">가까이 보기</button><button type="button" class="btn" data-ss="pick" aria-pressed="' + A.pick + '">' + (A.pick ? '땅을 누르세요' : '다른 땅 고르기') + '</button><button type="button" class="btn" data-ss="off">끝내기</button></div>' +
      '<p class="ss-foot">계획 검토용 · 건축사 확인 필요 · 법규표 ' + esc(A.rules.checked) + '</p>';
  }
  var AI_ASK = ['마당을 넓게', '길에서 덜 높아 보이게', '1층은 주차장으로'];
  function aiHtml() {
    var g = A.ai; if (g.on == null) return ''; if (!g.on) return '<p class="ss-msg ss-aioff">' + esc(g.why) + '</p>';
    var last = g.log.slice(-2), dis = g.busy ? ' disabled' : '';
    return '<section class="ss-ai" aria-label="AI 배치안"><div class="ss-lot"><b>AI 배치안</b>' + (g.left == null ? '' : '<em>오늘 ' + g.left + '번 남음</em>') + '</div>' +
      (last.length ? '<div class="ss-log">' + last.map(function (m) { return '<p class="' + m.role + '">' + esc(m.text) + '</p>'; }).join('') + '</div>' : '') +
      (g.busy ? '<p class="ss-msg" role="status">' + esc(g.busy) + '</p>' : g.err ? '<p class="ss-msg ss-o" role="alert">' + esc(g.err) + '</p>' : '') +
      '<div class="ss-tags">' + AI_ASK.map(function (t) { return '<button type="button" data-ssask="' + t + '"' + dis + '>' + t + '</button>'; }).join('') + '</div>' +
      '<textarea rows="2" maxlength="600" data-ssin="aiText" aria-label="AI에게 바라는 점" placeholder="바라는 점을 쓰세요. 비우면 새 안 3개"' + dis + '>' + esc(g.draft) + '</textarea>' +
      '<div class="ss-btns">' + (A.custom.some(Boolean) ? '<button type="button" class="btn" data-ss="aiReset"' + dis + '>처음 안으로</button>' : '') + '<button type="button" class="btn" data-ss="ai"' + dis + '>배치안 받기</button></div>' +
      '<p class="ss-foot">땅 모양, 한도 값, 쓴 글을 AI(Claude)에 보냅니다. 주소는 보내지 않습니다.</p></section>';
  }
  function hhmm(h) { return Math.floor(h) + ':' + (h % 1 ? '30' : '00'); }
  function panelHtml() { return '<div id="ssHost">' + html() + '</div>'; }
  function paint() {
    var h = document.getElementById('ssHost'); if (!h) return; var sc = h.closest(H.scroll || '#panel'), y = sc ? sc.scrollTop : 0, f = document.activeElement, pos = f && f.tagName === 'TEXTAREA' ? f.selectionStart : 0, key = f && h.contains(f) ? (f.dataset.ssin ? '[data-ssin="' + f.dataset.ssin + '"]' : f.dataset.ssside ? '[data-ssside="' + f.dataset.ssside + '"][data-k="' + f.dataset.k + '"]' : f.dataset.ss ? '[data-ss="' + f.dataset.ss + '"]' : f.dataset.ssplan ? '[data-ssplan="' + f.dataset.ssplan + '"]' : null) : null;
    h.innerHTML = html(); if (sc) sc.scrollTop = y; if (key) { var n = h.querySelector(key); if (n) { n.focus({ preventScroll: true }); if (n.tagName === 'TEXTAREA') n.setSelectionRange(pos, pos); } }
  }

  // ---------- 저장 ----------
  function save(name, text, type) { var a = document.createElement('a'), u = URL.createObjectURL(new Blob([text], { type: type })); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000); }
  function fname(ext) { return '규모검토_' + A.lot.addr.replace(/[\\/:*?"<>|\s]+/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.' + ext; }
  function report() {
    var c = A.ctx, o = A.o, L = A.lot, P = A.plans.filter(Boolean), t = E.tok, p0 = { paper: 'white', ink: 'black', sub: 'dimgray', road: 'gainsboro', lot: 'white', mass: 'silver', warn: 'orangered' };
    var tb = function (rows) { return '<table>' + rows.map(function (r) { return '<tr><th>' + r[0] + '</th>' + r.slice(1).map(function (x) { return '<td>' + x + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>'; };
    var hd = '<!doctype html><html lang="ko"><meta charset="utf-8"><title>신축 규모검토 ' + esc(L.addr) + '</title><style>body{font:14px/1.6 "Noto Sans KR",sans-serif;max-width:900px;margin:32px auto;padding:0 20px;color:black}h1{font-size:24px}h2{font-size:18px;margin-top:28px;border-bottom:2px solid black}table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid silver;padding:5px 8px;text-align:left;vertical-align:top}th{background:whitesmoke;white-space:nowrap}.w{border:2px solid orangered;padding:10px 14px}svg{width:100%;height:auto;border:1px solid silver;margin:8px 0}.p{break-inside:avoid}</style>';
    var b = '<h1>신축 규모검토</h1><p class="w"><b>계획 검토용입니다. 법적 효력이 없고 건축사 확인이 필요합니다.</b>' + (A.okRoad ? '' : '<br>길 폭은 지적도에서 잰 값이며 아직 현황과 견주지 않았습니다.') + '</p><h2>땅과 조건</h2>' +
      tb([['주소', esc(L.addr)], ['대지면적', c.siteArea.toFixed(1) + '㎡ (지적도 모양에서 계산' + (c.lotArea - c.siteArea > 0.05 ? ', 도로 후퇴 ' + (c.lotArea - c.siteArea).toFixed(1) + '㎡ 뺌' : '') + ')'], ['용도지역', esc(o.zone || '모름')], ['지을 용도', esc(c.use.name)], ['건폐율·용적률 한도', c.lim.bcr + '% · ' + c.lim.far + '%' + (c.lim.src.bcr === 'user' || c.lim.src.far === 'user' ? ' (직접 넣은 값 포함)' : '')], ['정북 일조', c.sunSteps ? esc((L.region.sun[o.sunMode]).law) : o.sunOff ? '적용 제외로 표시함' : '해당 없음'], ['층고', '1층 ' + c.h1 + ' m · 위층 ' + c.h + ' m'], ['길', A.sp.sides.filter(function (s) { return s.kind !== 'lot'; }).map(function (s) { return s.dir + ' ' + (s.kind === 'road' ? '길 ' : '공지 ') + s.w + ' m'; }).join(', ') || '없음'], ['토지이용계획', L.uses ? esc(L.uses.map(function (u) { return u.name; }).join(', ')) : '읽지 못함']]) +
      '<h2>안 비교</h2>' + tb([['', P.map(function (p) { return '<b>' + esc(p.name) + '</b>'; })], ['연면적', P.map(function (p) { return p.gfa.toFixed(1) + '㎡'; })], ['용적률', P.map(function (p) { return p.far.toFixed(2) + '%'; })], ['건폐율', P.map(function (p) { return p.bcr.toFixed(2) + '%'; })], ['층·높이', P.map(function (p) { return p.nFloors + '층 · ' + p.height.toFixed(1) + ' m'; })], ['주차', P.map(function (p) { return (p.parking.n + c.extraPark) + ' / ' + p.need.n + '대'; })], ['법규 검사', P.map(function (p) { return p.pass ? '통과' : '맞지 않음'; })]].map(function (r) { return [r[0]].concat(r[1]); })) +
      P.map(function (p) { return '<div class="p"><h2>' + esc(p.name) + '</h2><p>' + (p.ai ? '<b>AI가 제안한 모양</b> (숫자와 합격 여부는 계산값) · ' : '') + esc(p.concept) + (p.tuned.length ? '<br>법규에 맞추려고 바꾼 것: ' + esc(p.tuned.join(', ')) : '') + '</p>' + D.sitePlan(c, p, p0) + D.section(c, p, p0) + tb([['층', '바닥면적', '높이']].concat(p.floors.map(function (f) { return [f.k + '층' + (f.piloti ? ' (필로티)' : ''), f.area.toFixed(1) + '㎡', f.z0.toFixed(1) + '~' + f.z1.toFixed(1) + ' m']; }))) + tb([['항목', '계산', '기준', '근거']].concat(p.checks.map(function (k) { return [esc(k.name) + (k.ok === false ? ' ✕' : k.ok == null ? ' (확인)' : ' ○'), esc(k.val), esc(k.lim), esc(k.law)]; }))) + '</div>'; }).join('') +
      '<h2>따로 확인할 것</h2><ul><li>용도지역에서 이 용도가 되는지(토지이음 행위제한)</li><li>지구단위계획·가로구역별 높이·경관 심의</li><li>현황 도로 폭, 모퉁이 건축선(건축법 시행령 제31조), 막다른 길</li><li>측량한 대지면적과 땅 높이 기준</li><li>군·구 주차장 조례의 강화 기준, 장애인 주차</li><li>피난·소방·구조·일조권 민원</li></ul><p>코어(계단·승강기) ' + (P[0] ? S.area(P[0].core).toFixed(1) : '') + '㎡, 전용률 75%는 계획 가정입니다. 법규표 확인일 ' + esc(A.rules.checked) + ' · 자료 브이월드·국토교통부 건축HUB</p></html>';
    save(fname('html'), hd + b, 'text/html;charset=utf-8');
  }

  // ---------- 조작 ----------
  var tmr = 0;
  function later(ms) { clearTimeout(tmr); tmr = setTimeout(calc, ms || 0); }
  document.addEventListener('click', function (e) {
    var h = document.getElementById('ssHost'), b = e.target.closest && e.target.closest('button'); if (!h || !b || !h.contains(b)) return;
    if (b.dataset.ssplan != null) { A.sel = +b.dataset.ssplan; draw(); paint(); return; }
    if (b.dataset.ssask) { askAI(b.dataset.ssask); return; }
    switch (b.dataset.ss) {
      case 'ai': askAI(A.ai.draft); break;
      case 'aiReset': A.custom = []; A.ai.log = []; A.ai.err = ''; A.sel = 0; calc(); break;
      case 'env': A.env = !A.env; draw(); paint(); break;
      case 'hide': A.hide = !A.hide; draw(); paint(); break;
      case 'shadow': setShadow(!A.shadow); paint(); break;
      case 'goto': goTo(); break;
      case 'pick': setPick(!A.pick); paint(); break;
      case 'report': report(); break;
      case 'dxf': if (plan()) save(fname('dxf'), D.dxf(A.ctx, plan()), 'application/dxf'); break;
      case 'off': set(false); if (window.__7UI) window.__7UI.openPanel('arch'); break;
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.dataset && e.target.dataset.ssin === 'aiText') { e.preventDefault(); A.ai.draft = e.target.value; askAI(A.ai.draft); } });
  document.addEventListener('input', function (e) { if (e.target.dataset && e.target.dataset.ssin === 'aiText') { A.ai.draft = e.target.value; return; } if (e.target.dataset && e.target.dataset.ssin === 'sunH') { A.sunH = +e.target.value; var t = document.getElementById('ssHr'); if (t) t.textContent = hhmm(A.sunH); sun(); E.viewer.scene.requestRender(); } });
  document.addEventListener('change', function (e) {
    var t = e.target, h = document.getElementById('ssHost'); if (!h || !h.contains(t) || !A.o) return; var o = A.o, k = t.dataset.ssin, v = t.value;
    if (t.dataset.ssside != null) { var s = A.sp.sides[+t.dataset.ssside]; if (t.dataset.k === 'kind') { s.kind = v; if (v !== 'lot' && !s.w) s.w = 4; } else if (t.dataset.k === 'w') s.w = Math.max(0, +v || 0); else s.res = t.checked; return later(); }
    if (!k || k === 'sunH' || k === 'aiText') return;
    if (k === 'okRoad') { A.okRoad = t.checked; return paint(); }
    if (k === 'zone' || k === 'use') { o[k] = v; o.limits = {}; } else if (k === 'sun') { o.sunOff = v === 'off'; if (v !== 'off') o.sunMode = v; }
    else if (k === 'h1' || k === 'h') o[k] = Math.max(2.4, Math.min(8, +v || (k === 'h1' ? 4 : 3.3))); else if (k === 'unit') o.unit = Math.max(14, Math.min(200, +v || 50)); else if (k === 'extraPark') o.extraPark = Math.max(0, Math.round(+v || 0));
    else if (/^(bcr|far|maxFloors|maxH)$/.test(k)) { if (v === '') delete o.limits[k]; else o.limits[k] = Math.max(0, +v); }
    later();
  });
  document.addEventListener('toggle', function (e) { var d = e.target; if (d.dataset && d.dataset.ssd) A.open[d.dataset.ssd] = d.open; }, true);

  function set(on) {
    on = !!on; if (on === A.on) return;
    if (on && window.__7UI) window.__7UI.closeTools();
    A.on = on; if (H.changed) H.changed(on);
    if (!on) { A.gen++; A.run++; setPick(false); if (A.shadow) setShadow(false); clear3d(); hideApply(false); A.lot = null; A.plans = []; A.custom = []; A.ctx = null; A.busy = ''; A.err = ''; A.ai.busy = ''; E.viewer.scene.requestRender(); return; }
    getRules().then(paint); setPick(true); paint();
  }
  window.__SS = { state: A, set: set, html: panelHtml, lookup: function (lon, lat) { set(true); return lookup(lon, lat); }, goTo: goTo, ask: askAI, calc: calc, plan: plan, draw: draw, paint: paint, version: '2026-12-25' };
})();
