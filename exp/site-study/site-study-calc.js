/* 7Eyes EARTH — 신축 규모검토 계산 (화면 없음, 브라우저·Node 공용)
 * 건폐율·용적률·정북 일조·띄움 거리·층수·주차·조경·합격 판정은 모두 여기서만 계산한다. AI(functions/api/design.js)는 배치안의 '모양 값'(spec)만 내고 숫자는 내지 않는다.
 * 좌표: 필지 가운데를 원점으로 한 동(+x)·북(+y) 미터. 면적 ㎡, 높이 m(지면 기준). 다각형은 polygon-clipping 의 MultiPolygon [[[외곽],[구멍]…]…].
 * 매스를 만드는 길(buildPlan: 다각형 빼기)과 검사하는 길(check: 점에서 정북으로 거리를 잼)을 일부러 다르게 두어 서로 검산한다.
 * 법규 값: data/zoning_rules.json · 검사: node scripts/test_site_study.mjs
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lib/polygon-clipping.min.js'));
  else root.SiteStudy = factory(root.polygonClipping);
})(typeof self !== 'undefined' ? self : this, function (PC) {
  'use strict';
  var EPS = 1e-9;

  // ---------- 다각형 ----------
  function r4(v) { return Math.round(v * 1e4) / 1e4; }
  function ringArea(r) { var s = 0; for (var i = 0, n = r.length; i < n; i++) { var a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
  function area(mp) { return (mp || []).reduce(function (s, p) { return s + p.reduce(function (t, r, i) { return t + (i ? -1 : 1) * Math.abs(ringArea(r)); }, 0); }, 0); }
  // 좌표를 0.1 mm 로 맞추고, 1 mm 안에 겹친 점과 한 줄 위의 점을 뺀다 (라이브러리가 거의 겹친 변에서 실패하는 것을 줄임)
  function tidy(r) {
    var o = [], i, n; r.forEach(function (q) { q = [r4(q[0]), r4(q[1])]; var z = o[o.length - 1]; if (!z || Math.abs(z[0] - q[0]) + Math.abs(z[1] - q[1]) > 0.001) o.push(q); });
    while (o.length > 1 && Math.abs(o[0][0] - o[o.length - 1][0]) + Math.abs(o[0][1] - o[o.length - 1][1]) <= 0.001) o.pop();
    for (i = 0; i < o.length && o.length > 3; i++) { n = o.length; var a = o[(i + n - 1) % n], b = o[i], c = o[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L > 0.01 && Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / L < 0.0003) { o.splice(i, 1); i--; } }
    return o;
  }
  function norm(mp) { return mp.map(function (p) { return p.map(tidy).filter(function (r, i) { return r.length >= 3 && (i === 0 || Math.abs(ringArea(r)) > 1e-4); }); }).filter(function (p) { return p.length && Math.abs(ringArea(p[0])) > 1e-4; }); }
  function jit(m, e, k) { return m.map(function (p) { return p.map(function (r) { return r.map(function (q, i) { return [q[0] + e * Math.sin(12.9898 * (i + 1) + k), q[1] + e * Math.sin(78.233 * (i + 1) + 2 * k)]; }); }); }); }
  function op(name, a, rest) {
    if (!a.length) return [];
    rest = rest.filter(function (m) { return m && m.length; });
    if (!rest.length) return a;
    a = norm(a); rest = rest.map(norm);
    try { return norm(PC[name].apply(null, [a].concat(rest))); } catch (e) { /* 아래에서 하나씩 */ }
    return rest.reduce(function (acc, m, i) {   // 한 개씩, 그래도 안 되면 1 mm 안에서 조금씩 어긋나게
      if (!acc.length && name !== 'union') return acc;
      for (var t = 0; ; t++) { try { return norm(PC[name](acc, t ? jit(m, 0.0002 * t, i + t) : m)); } catch (e2) { if (t >= 5) throw e2; } }
    }, a);
  }
  function diff(a, list) { return op('difference', a, list); }
  function inter(a, b) { return b.length ? op('intersection', a, [b]) : []; }
  function union(list) { list = list.filter(function (m) { return m.length; }); return list.length ? op('union', list[0], list.slice(1)) : []; }
  function drop(mp, min) { return mp.filter(function (p) { return area([p]) >= min; }); }
  function pipRing(x, y, r) { var c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function inside(mp, x, y) { return mp.some(function (p) { if (!pipRing(x, y, p[0])) return false; for (var h = 1; h < p.length; h++) if (pipRing(x, y, p[h])) return false; return true; }); }
  function bbox(mp) { var b = [1e9, 1e9, -1e9, -1e9]; mp.forEach(function (p) { p[0].forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); }); }); return b; }
  function rot(mp, a) { var c = Math.cos(a), s = Math.sin(a); return mp.map(function (p) { return p.map(function (r) { return r.map(function (q) { return [q[0] * c - q[1] * s, q[0] * s + q[1] * c]; }); }); }); }
  function rect(x0, y0, x1, y1) { return [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]]; }
  function segDist(px, py, a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L)) : 0; return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); }
  // 선분에서 거리 r 안쪽 모두 (양 끝 둥근 띠). 곧은 쪽은 정확히 r, 둥근 쪽은 바깥으로 접한 24각형이라 r 보다 모자라지 않는다
  function capsule(a, b, r) {
    var n = 24, dt = 2 * Math.PI / n, R = r / Math.cos(dt / 2), th = Math.atan2(b[1] - a[1], b[0] - a[0]), out = [];
    [[b, th - Math.PI / 2], [a, th + Math.PI / 2]].forEach(function (e) {
      var p = e[0], t = e[1]; out.push([p[0] + r * Math.cos(t), p[1] + r * Math.sin(t)]);
      for (var i = 0; i < n / 2; i++) out.push([p[0] + R * Math.cos(t + (i + 0.5) * dt), p[1] + R * Math.sin(t + (i + 0.5) * dt)]);
      out.push([p[0] - r * Math.cos(t), p[1] - r * Math.sin(t)]);
    });
    return [[out]];
  }
  function cleanRing(ring) {   // 닫는 점·겹친 점 제거, 반시계
    var r = ring.map(function (q) { return [r4(q[0]), r4(q[1])]; }), o = [];
    r.forEach(function (q) { var z = o[o.length - 1]; if (!z || Math.hypot(z[0] - q[0], z[1] - q[1]) > 0.02) o.push(q); });
    while (o.length > 1 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.02) o.pop();
    if (ringArea(o) < 0) o.reverse();
    return o;
  }

  // ---------- 필지 변 나누기 (지적도 이웃 필지로 길·옆 땅·공지를 가리고 길 폭을 잰다) ----------
  // nb: [{ mp: MultiPolygon, jimok: '도' }…] 이웃 필지(자기 제외). 길 폭은 지적도 값이라 현황과 다를 수 있어 화면에서 사람이 확인한다
  var OPEN_JM = '천구제공유수광철';   // 하천·구거·제방·공원·유지(유원지)·수도용지·광천지·철도용지: 건축이 막힌 땅으로 보고 확인 대상
  function kindOf(jm) { return jm === '도' ? 'road' : (jm && OPEN_JM.indexOf(jm) >= 0) ? 'open' : 'lot'; }
  function splitSides(ring0, nb) {
    var ring = cleanRing(ring0), pts = [], edges = [];
    var at = function (x, y) { for (var i = 0; i < nb.length; i++) if (inside(nb[i].mp, x, y)) return nb[i]; return null; };
    var width = function (x, y, nx, ny, kind) { var d = 0.3, gap = 0; for (; d < 60; d += 0.25) { var p = at(x + nx * d, y + ny * d); if (p && kindOf(p.jimok) === kind) gap = 0; else if ((gap += 0.25) > 0.6) break; } return Math.max(0, d - gap); };
    ring.forEach(function (a, i) {
      var b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, n = Math.max(1, Math.round(L)), runs = [];
      for (var k = 0; k < n; k++) {
        var t = (k + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, p = at(x + nx * 0.4, y + ny * 0.4), kd = p ? kindOf(p.jimok) : 'lot', z = runs[runs.length - 1];
        if (z && z.kind === kd) z.n++; else runs.push(z = { kind: kd, n: 1, w: [] });
        if (kd !== 'lot') z.w.push(width(x, y, nx, ny, kd));
      }
      for (k = 0; k < runs.length && runs.length > 1; k++) if (runs[k].n * L / n < 1.6) { var to = runs[k - 1] || runs[k + 1]; to.n += runs[k].n; runs.splice(k, 1); k = -1; for (var m = 0; m + 1 < runs.length; m++) if (runs[m].kind === runs[m + 1].kind) { runs[m].n += runs[m + 1].n; runs[m].w = runs[m].w.concat(runs[m + 1].w); runs.splice(m + 1, 1); m--; } }
      var c = 0; runs.forEach(function (r) { var w = r.w.slice().sort(function (p, q) { return p - q; }); pts.push([r4(a[0] + (b[0] - a[0]) * c / n), r4(a[1] + (b[1] - a[1]) * c / n)]); edges.push({ kind: r.kind, w: w.length ? Math.round(w[w.length >> 1] * 10) / 10 : 0, nx: nx, ny: ny, L: L * r.n / n }); c += r.n; });
    });
    // 화면용 묶음: 이어진 변 가운데 종류가 같고 방향이 20° 안
    var sides = [], N = edges.length, turn = function (p, q) { return Math.acos(Math.max(-1, Math.min(1, p.nx * q.nx + p.ny * q.ny))) * 180 / Math.PI; };
    edges.forEach(function (e, i) { var z = sides[sides.length - 1]; if (z && z.kind === e.kind && turn(edges[z.edges[0]], e) < 20) z.edges.push(i); else sides.push({ kind: e.kind, edges: [i] }); });
    if (sides.length > 1 && sides[0].kind === sides[sides.length - 1].kind && turn(edges[sides[sides.length - 1].edges[0]], edges[0]) < 20) { sides[0].edges = sides.pop().edges.concat(sides[0].edges); }
    var NAME = ['동쪽', '북동쪽', '북쪽', '북서쪽', '서쪽', '남서쪽', '남쪽', '남동쪽'];
    sides.forEach(function (s) { var x = 0, y = 0, L = 0, w = 0; s.edges.forEach(function (i) { var e = edges[i]; x += e.nx * e.L; y += e.ny * e.L; L += e.L; w += e.w * e.L; }); s.L = L; s.w = Math.round(w / L * 10) / 10; s.w0 = s.w; s.dir = NAME[(Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8]; s.north = s.edges.some(function (i) { return edges[i].ny > 1e-3; }); s.res = true; });
    return { ring: pts, sides: sides, n: N };
  }
  function edgesOf(sp) { var o = []; sp.sides.forEach(function (s) { s.edges.forEach(function (i) { o[i] = { kind: s.kind, w: s.w, res: s.res }; }); }); return o; }

  // ---------- 법규 값 ----------
  function regionOf(rules, pnu) { var k = Object.keys(rules.regions).filter(function (r) { return rules.regions[r].pnu.some(function (p) { return String(pnu || '').indexOf(p) === 0; }); })[0]; return k ? rules.regions[k] : null; }
  // 용도지역·용도에 맞는 한도. 사람이 고친 값(ov)이 있으면 그 값이 이긴다
  function limitsOf(rules, region, zoneName, useKey, ov) {
    var z = (region && region.zones[zoneName]) || {}, u = rules.uses[useKey], o = ov || {}, src = {};
    var bcr = z.bcr, far = z.far;
    if (u.group === 'house' && z.bcrHouse) bcr = z.bcrHouse;
    if (u.group === 'apt' && z.bcrApt) bcr = z.bcrApt;
    if (z.farHousing && (z.farHousingFor || []).indexOf(u.group) >= 0) far = z.farHousing;
    var pick = function (k, v) { var has = o[k] != null && o[k] !== '' && isFinite(o[k]); src[k] = has ? 'user' : (v != null ? 'rule' : 'none'); return has ? +o[k] : (v != null ? v : null); };
    return { bcr: pick('bcr', bcr), far: pick('far', far), maxFloors: pick('maxFloors', z.maxFloors), maxH: pick('maxH', z.maxH), sun: !!z.sun, src: src, hLaw: z.hLaw || '', note: z.note || '' };
  }
  function sunDist(steps, z) { for (var i = 0; i < steps.length; i++) { var s = steps[i]; if (s.to == null || z <= s.to + 1e-6) return s.d != null ? s.d : s.ratio * z; } return 0; }

  /* 검토 조건 묶음
   * o: { ring:[[x,y]…], edges:[{kind:'road'|'open'|'lot', w:도로 폭 m, res:정북 이웃이 전용·일반주거인가}…](ring 변마다), rules, region, zone, use, sunMode, sunOff, limits(고친 값), unit(세대 전용면적), h1, h } */
  function makeCtx(o) {
    var rules = o.rules, cm = rules.common, use = rules.uses[o.use], ring = cleanRing(o.ring);
    if (ring.length !== o.edges.length) throw new Error('변 개수가 맞지 않습니다');
    var lim = limitsOf(rules, o.region, o.zone, o.use, o.limits), lot = [[ring]];
    var excl = /전용주거/.test(o.zone || '');
    var edges = ring.map(function (a, i) {
      var b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), e = o.edges[i], w = +e.w || 0;
      var cut = e.kind === 'road' && w > 0 && w < cm.roadMin.w ? (cm.roadMin.w - w) / 2 : 0;
      var set = e.kind === 'road' ? cut + (use.road || 0) : e.kind === 'open' ? cm.neighborMin.d : Math.max(cm.neighborMin.d, use.side || 0, excl ? (use.sideExclusive || 0) : 0);
      return { a: a, b: b, L: L, nx: (b[1] - a[1]) / L, ny: -(b[0] - a[0]) / L, kind: e.kind, w: w, cut: cut, set: set, res: e.res !== false };
    });
    var site = diff(lot, edges.filter(function (e) { return e.cut > 0; }).map(function (e) { return capsule(e.a, e.b, e.cut); }));
    var c = { o: o, rules: rules, region: o.region, use: use, useKey: o.use, zone: o.zone, lim: lim, ring: ring, lot: lot, edges: edges, site: site,
      lotArea: area(lot), siteArea: area(site), h1: o.h1 || 4, h: o.h || 3.3, extraPark: Math.max(0, Math.round(+o.extraPark || 0)), shapes: {}, unit: o.unit || 50, metro: !(o.region && o.region.metro === false), memo: {} };
    c.sunSteps = lim.sun && !o.sunOff && o.region && o.region.sun ? o.region.sun[o.sunMode || o.region.sun['default']].steps : null;
    c.base = diff(lot, edges.filter(function (e) { return e.set > 0; }).map(function (e) { return capsule(e.a, e.b, e.set); }));
    c.bcrMax = lim.bcr != null ? c.siteArea * lim.bcr / 100 : Infinity;
    c.farMax = lim.far != null ? c.siteArea * lim.far / 100 : Infinity;
    c.gfaMax = Math.min(c.farMax, use.maxGfa || Infinity);
    // 앞길: 가장 넓은 길(같으면 긴 변)
    c.front = edges.filter(function (e) { return e.kind === 'road'; }).sort(function (p, q) { return (q.w - p.w) || (q.L - p.L); })[0] || null;
    var lg = c.front || edges.slice().sort(function (p, q) { return q.L - p.L; })[0];
    c.axis = Math.atan2(lg.b[1] - lg.a[1], lg.b[0] - lg.a[0]);
    return c;
  }
  // 변에서 정북으로 이웃 경계선까지: 옆 땅이면 0, 길·공지면 반대편 경계(공동주택은 가운데)까지. 비스듬한 길은 폭 ÷ sin 만큼 길어지되 폭의 2.5배까지만 인정(안전한 쪽)
  // 경계선을 정북으로 곧게 옮겨야 한다. 길에 직각으로 옮기면 비스듬한 필지에서 변 사이에 제한이 안 걸리는 틈이 생긴다
  function northGap(c, e) { return e.kind === 'lot' ? 0 : (c.use.shared ? e.w / 2 : e.w) * Math.min(2.5, 1 / e.ny); }
  function northEdges(c) { return c.edges.filter(function (e) { return e.ny > 1e-3 && e.res; }); }
  // 높이 z 에서 지을 수 있는 자리
  function regionAt(c, z) {
    if (!c.sunSteps) return c.base;
    var d = sunDist(c.sunSteps, z), k = d.toFixed(3);
    if (c.memo[k]) return c.memo[k];
    var cuts = northEdges(c).map(function (e) {
      var g = northGap(c, e), a = [e.a[0], e.a[1] + g], b = [e.b[0], e.b[1] + g];
      return [[[a, b, [b[0], b[1] - d], [a[0], a[1] - d]]]];
    });
    return (c.memo[k] = drop(diff(c.base, cuts), 1));
  }
  function zTop(c, k) { return c.h1 + (k - 1) * c.h; }
  function floorCap(c) {   // 층수·높이 한도 (없으면 60층)
    var n = 60; if (c.lim.maxFloors) n = Math.min(n, c.lim.maxFloors);
    if (c.lim.maxH) n = Math.min(n, Math.floor((c.lim.maxH - c.h1) / c.h + 1 + 1e-6));
    return Math.max(0, n);
  }

  // ---------- 모양 ----------
  var DIR = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };
  function dirOf(c, s) { if (DIR[s]) return DIR[s]; if (c.front) return [c.front.nx, c.front.ny]; return [0, -1]; }
  function half(mp, dir, off) {   // dir·p <= off 쪽만
    var b = bbox(mp), R = Math.hypot(b[2] - b[0], b[3] - b[1]) + 5, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, k = off - (cx * dir[0] + cy * dir[1]);
    var px = cx + dir[0] * k, py = cy + dir[1] * k, tx = -dir[1], ty = dir[0];
    return inter(mp, [[[[px + tx * R, py + ty * R], [px - tx * R, py - ty * R], [px - tx * R - dir[0] * 2 * R, py - ty * R - dir[1] * 2 * R], [px + tx * R - dir[0] * 2 * R, py + ty * R - dir[1] * 2 * R]]]]);
  }
  function span(mp, dir) { var lo = 1e9, hi = -1e9; mp.forEach(function (p) { p[0].forEach(function (q) { var v = q[0] * dir[0] + q[1] * dir[1]; lo = Math.min(lo, v); hi = Math.max(hi, v); }); }); return [lo, hi]; }
  function cutTo(mp, dir, A) {   // dir 쪽을 잘라 넓이를 A 이하로
    if (area(mp) <= A + 1e-6) return mp;
    var s = span(mp, dir), lo = s[0], hi = s[1];
    for (var i = 0; i < 26; i++) { var m = (lo + hi) / 2; if (area(half(mp, dir, m)) > A) hi = m; else lo = m; }
    return half(mp, dir, lo);
  }
  // 자리 안에서 넓이 cap 이하의 가장 좋은 직사각형 (길 방향에 맞춤). toward = 건물을 붙일 쪽
  function bestRect(mp, axis, cap, toward, minSide) {
    if (!mp.length) return null;
    var R = rot(mp, -axis), b = bbox(R), W = b[2] - b[0], H = b[3] - b[1], cs = Math.max(0.25, Math.max(W, H) / 90), nx = Math.floor(W / cs), ny = Math.floor(H / cs);
    if (nx < 2 || ny < 2) return null;
    var pt = [], i, j; for (i = 0; i <= nx; i++) { pt[i] = []; for (j = 0; j <= ny; j++) pt[i][j] = inside(R, b[0] + Math.min(i * cs, W - 1e-4) + (i ? 0 : 1e-4), b[1] + Math.min(j * cs, H - 1e-4) + (j ? 0 : 1e-4)); }
    var occ = []; for (i = 0; i < nx; i++) { occ[i] = []; for (j = 0; j < ny; j++) occ[i][j] = pt[i][j] && pt[i + 1][j] && pt[i][j + 1] && pt[i + 1][j + 1] && inside(R, b[0] + (i + 0.5) * cs, b[1] + (j + 0.5) * cs); }
    var ca = Math.cos(-axis), sa = Math.sin(-axis), tv = toward ? [toward[0] * ca - toward[1] * sa, toward[0] * sa + toward[1] * ca] : [0, 0], best = null;
    for (var i0 = 0; i0 < nx; i0++) {
      var ok = occ[i0].slice();
      for (var i1 = i0; i1 < nx; i1++) {
        if (i1 > i0) for (j = 0; j < ny; j++) ok[j] = ok[j] && occ[i1][j];
        var w = (i1 - i0 + 1) * cs; if (w < minSide) continue;
        for (j = 0; j < ny; j++) {
          if (!ok[j]) continue; var j0 = j; while (j < ny && ok[j]) j++;
          var hAll = (j - j0) * cs, h = Math.min(hAll, cap / w); if (h < minSide) continue;
          var y0 = b[1] + j0 * cs + (tv[1] > 0 ? hAll - h : tv[1] < 0 ? 0 : (hAll - h) / 2), x0 = b[0] + i0 * cs, ar = Math.max(w / h, h / w);
          var s = w * h * (ar > 2.5 ? Math.max(0.4, 1 - (ar - 2.5) * 0.15) : 1) * (1 + 0.02 * ((x0 + w / 2 - b[0] - W / 2) / W * tv[0] + (y0 + h / 2 - b[1] - H / 2) / H * tv[1]));
          if (!best || s > best.s) best = { s: s, r: [x0, y0, x0 + w, y0 + h] };
        }
      }
    }
    return best ? { frame: best.r, axis: axis, poly: rot(rect.apply(null, best.r), axis) } : null;
  }
  function notch(br, dir, form) {   // 직사각형에서 dir 쪽을 파냄: L = 모서리, U = 가운데
    var r = br.frame, c = Math.cos(-br.axis), s = Math.sin(-br.axis), u = dir[0] * c - dir[1] * s, v = dir[0] * s + dir[1] * c, w = r[2] - r[0], h = r[3] - r[1], q;
    var vert = Math.abs(v) >= Math.abs(u);
    if (vert) { var dp = h * 0.45, y0 = v > 0 ? r[3] - dp : r[1], y1 = v > 0 ? r[3] : r[1] + dp; q = form === 'L' ? [u >= 0 ? r[2] - w * 0.42 : r[0], y0, u >= 0 ? r[2] : r[0] + w * 0.42, y1] : [r[0] + w * 0.31, y0, r[2] - w * 0.31, y1]; }
    else { var dq = w * 0.45, x0 = u > 0 ? r[2] - dq : r[0], x1 = u > 0 ? r[2] : r[0] + dq; q = form === 'L' ? [x0, v >= 0 ? r[3] - h * 0.42 : r[1], x1, v >= 0 ? r[3] : r[1] + h * 0.42] : [x0, r[1] + h * 0.31, x1, r[3] - h * 0.31]; }
    return diff(br.poly, [rot(rect.apply(null, q), br.axis)]);
  }
  var NOTCH = { L: 0.42 * 0.45, U: 0.38 * 0.45 };

  // ---------- 배치안 값(spec) 다듬기 ----------
  function clamp(v, a, b, d) { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; }
  function cleanSpec(s) {
    s = s || {}; var st = s.step && s.step.from ? { from: Math.round(clamp(s.step.from, 2, 60, 3)), ratio: clamp(s.step.ratio, 0.4, 0.95, 0.75), side: /^(N|S|E|W|road)$/.test(s.step.side) ? s.step.side : 'road' } : null;
    return { name: String(s.name || '안').slice(0, 24), concept: String(s.concept || '').slice(0, 200), form: /^(max|bar|L|U)$/.test(s.form) ? s.form : 'bar',
      cover: clamp(s.cover, 0.3, 1, 1), floors: Math.round(clamp(s.floors, 1, 60, 60)), piloti: !!s.piloti, open: /^(N|S|E|W|road)$/.test(s.open) ? s.open : 'road', step: st };
  }

  // ---------- 매스 만들기 ----------
  function coreSize(n) { return n >= 4 ? [6.5, 3] : [5, 2.7]; }   // 계단·승강기 자리 (계획 가정)
  function placeCore(c, poly, n) {   // 길에서 가장 먼 자리
    var sz = coreSize(n), back = c.front ? [-c.front.nx, -c.front.ny] : [0, 1], best = null;
    [0, Math.PI / 2].forEach(function (t) {
      var ax = c.axis + t, R = rot(poly, -ax), b = bbox(R), ca = Math.cos(-ax), sa = Math.sin(-ax), bk = [back[0] * ca - back[1] * sa, back[0] * sa + back[1] * ca];
      for (var x = b[0]; x <= b[2] - sz[0] + 1e-6; x += 0.25) for (var y = b[1]; y <= b[3] - sz[1] + 1e-6; y += 0.25) {
        var s = (x + sz[0] / 2) * bk[0] + (y + sz[1] / 2) * bk[1] + 0.05 * Math.abs(x + sz[0] / 2 - (b[0] + b[2]) / 2);
        if (best && s <= best.s) continue;
        if (rectIn(R, x, y, x + sz[0], y + sz[1], 0.02)) best = { s: s, poly: rot(rect(x, y, x + sz[0], y + sz[1]), ax) };
      }
    });
    return best ? best.poly : null;
  }
  function rectIn(mp, x0, y0, x1, y1, m) {   // 직사각형이 통째로 안에 드나 (0.5 m 간격 점)
    m = m || 0; x0 += m; y0 += m; x1 -= m; y1 -= m;
    var nx = Math.max(1, Math.ceil((x1 - x0) / 0.5)), ny = Math.max(1, Math.ceil((y1 - y0) / 0.5));
    if (!inside(mp, x0, y0) || !inside(mp, x1, y1) || !inside(mp, x0, y1) || !inside(mp, x1, y0)) return false;
    for (var i = 0; i <= nx; i++) for (var j = 0; j <= ny; j++) if (!inside(mp, x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny)) return false;
    return true;
  }
  function thin(c, mp) { var b = bbox(rot(mp, -c.axis)); return Math.min(b[2] - b[0], b[3] - b[1]); }   // 짧은 폭 (길 방향 기준)
  function stack(c, spec, F, roughOnly) {   // roughOnly: 코어 자리를 보기 전 대강의 연면적 (후보 순서 매기기)
    var cap = Math.min(spec.floors, floorCap(c)), useCap = c.use.maxUseFloors ? c.use.maxUseFloors + (spec.piloti ? 1 : 0) : 60;
    cap = Math.min(cap, useCap);
    var open = dirOf(c, spec.open), fl = [], FS = F, tall = c.rules.common.slender.ratio * thin(c, F);
    if (spec.step) { var sd = dirOf(c, spec.step.side), s = span(F, sd); FS = half(F, sd, s[0] + (s[1] - s[0]) * spec.step.ratio); }
    var sum = 0, prev = F;
    for (var k = 1; k <= cap; k++) {
      if (k > 1 && zTop(c, k) > tall) break;
      var p = drop(inter(spec.step && k >= spec.step.from ? inter(prev, FS) : prev, regionAt(c, zTop(c, k))), 8);
      if (p.length > 1) p = [p.sort(function (a, b) { return area([b]) - area([a]); })[0]];
      if (!p.length) break;
      var park = spec.piloti && k === 1, left = c.gfaMax - sum;
      if (!park && area(p) > left) p = cutTo(p, open, left - 0.005);
      var cs = coreSize(k), ca = cs[0] * cs[1];
      if (!p.length || (!park && area(p) < ca * 1.6)) break;
      var A = park ? ca : area(p);
      fl.push({ k: k, z0: k === 1 ? 0 : zTop(c, k - 1), z1: zTop(c, k), poly: p, area: A, piloti: park }); sum += A; prev = p;
      if (c.gfaMax - sum < 15) break;
    }
    if (spec.piloti && fl.length < 2) return null;
    if (!fl.length) return null;
    if (roughOnly) return { floors: fl, gfa: sum };
    var core2 = placeCore(c, fl[fl.length - 1].poly, fl.length); while (!core2 && fl.length > 1) { fl.pop(); core2 = placeCore(c, fl[fl.length - 1].poly, fl.length); }
    if (!core2) return null;
    if (fl[0].piloti) { sum += area(core2) - fl[0].area; fl[0].area = area(core2); }
    sum = fl.reduce(function (t, f) { return t + f.area; }, 0);
    return { floors: fl, core: core2, gfa: sum };
  }
  function shapesFor(c, spec) {   // 1층 모양 후보 (같은 조건은 다시 계산하지 않음)
    var k = [spec.form, spec.cover.toFixed(3), spec.open, spec.form === 'max' ? 0 : Math.min(spec.floors, floorCap(c))].join('|');
    return c.shapes[k] || (c.shapes[k] = shapesRaw(c, spec));
  }
  function shapesRaw(c, spec) {
    var R = regionAt(c, zTop(c, 1)), cap = c.bcrMax === Infinity ? area(R) : c.bcrMax * spec.cover - 0.005, open = dirOf(c, spec.open), out = [];
    if (!R.length) return out;
    if (spec.form === 'max') {
      R = [R.slice().sort(function (a, b) { return area([b]) - area([a]); })[0]];
      if (area(R) <= cap) return [R];
      for (var i = 0; i < 16; i++) { var t = c.axis + i * Math.PI / 8; out.push(cutTo(R, [Math.cos(t), Math.sin(t)], cap)); }
      return out;
    }
    var seen = {}, n = Math.min(spec.floors, floorCap(c), 60), toward = [-open[0], -open[1]], nk = NOTCH[spec.form] || 0;
    for (var k = 1; k <= n; k++) {
      var Rk = regionAt(c, zTop(c, k)), key = area(Rk).toFixed(1); if (seen[key]) continue; seen[key] = 1;
      if (Object.keys(seen).length > 7) break;
      var br = bestRect(Rk, c.axis, cap / (1 - nk), toward, 4); if (!br) break;
      out.push(nk ? notch(br, open, spec.form) : br.poly);
    }
    return out;
  }
  function buildPlan(c, spec0) {
    var spec = cleanSpec(spec0), best = null;
    // 대강의 연면적이 큰 후보부터 코어까지 놓아 보고, 남은 후보가 더 클 수 없으면 그만
    shapesFor(c, spec).map(function (F) { return { F: F, r: stack(c, spec, F, true) }; }).filter(function (x) { return x.r; })
      .sort(function (a, b) { return (b.r.gfa - a.r.gfa > 0.5 ? 1 : a.r.gfa - b.r.gfa > 0.5 ? -1 : a.r.floors.length - b.r.floors.length); })
      .some(function (x) {
        if (best && x.r.gfa <= best.gfa + 25) return true;
        var s = stack(c, spec, x.F); if (s && (!best || s.gfa > best.gfa + 0.5)) best = s; return false;
      });
    if (!best) return null;
    var foot = union(best.floors.map(function (f) { return f.poly; }));
    var pl = { spec: spec, floors: best.floors, core: best.core, foot: foot, footArea: area(foot), gfa: best.gfa, height: best.floors[best.floors.length - 1].z1, nFloors: best.floors.length };
    pl.bcr = pl.footArea / c.siteArea * 100; pl.far = pl.gfa / c.siteArea * 100;
    pl.parkArea = pl.floors[0].piloti ? area(pl.floors[0].poly) - pl.floors[0].area : 0;
    pl.need = parkingNeed(c, pl); pl.parking = placeParking(c, pl, Math.max(0, pl.need.n - c.extraPark));
    pl.checks = check(c, pl); pl.pass = pl.checks.every(function (x) { return x.ok !== false; });
    return pl;
  }

  // ---------- 주차 ----------
  function parkingNeed(c, pl) {
    var p = c.use.parking, A = pl.gfa, n = 0, how = '', units = 0;
    if (p.per) { var raw = Math.floor(A / p.per * 10) / 10; n = A / p.per < 1 ? 0 : Math.round(A / p.per); how = A.toFixed(1) + '㎡ ÷ ' + p.per + '㎡ = ' + raw.toFixed(1); }
    else if (p.house) { n = A <= 50 ? 0 : A <= 150 ? 1 : Math.round(1 + (A - 150) / 100); how = A <= 150 ? '150㎡ 이하 1대' : '1 + (' + A.toFixed(1) + ' − 150) ÷ 100'; }
    else {
      pl.floors.forEach(function (f) { if (!f.piloti) units += Math.floor(f.area * 0.75 / c.unit); });   // 전용률 75% (계획 가정)
      var ex = units * c.unit, a = ex / (c.unit <= 85 ? (c.metro ? 85 : 95) : (c.metro ? 70 : 75)), b = units * (c.unit <= 60 ? 0.7 : 1);
      n = Math.ceil(Math.max(a, b) - 1e-9); how = units + '세대 × ' + (c.unit <= 60 ? '0.7' : '1') + '대, 전용 ' + ex.toFixed(0) + '㎡ 기준 ' + a.toFixed(1) + '대 중 큰 값';
    }
    return { n: n, how: how, units: units };
  }
  // 앞길 기준으로 세 가지 배치를 대 보고 가장 많이 놓이는 것 (주차장법 시행규칙 제3조·제11조⑤)
  function placeParking(c, pl, need) {
    if (!need) return { n: 0, stalls: [], aisle: [], how: c.extraPark ? '지하·기계식으로 충당 (직접 넣은 값)' : '필요 없음' };
    var free = diff(c.site, [pl.floors[0].piloti ? pl.core : pl.floors[0].poly]), best = { n: 0, stalls: [], aisle: [], how: '지상에 놓을 자리를 찾지 못함' }, S = c.rules.common.stall;
    var keep = function (r) { if (r.n > best.n) best = r; };
    c.edges.forEach(function (e) {
      if (e.kind !== 'road' || e.L < 3 || e.w <= 0 || best.n >= need) return;
      var th = Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]), ca = Math.cos(-th), sa = Math.sin(-th), ox = e.a[0] * ca - e.a[1] * sa, oy = e.a[0] * sa + e.a[1] * ca;
      var L = rot(free, -th).map(function (p) { return p.map(function (r) { return r.map(function (q) { return [q[0] - ox, q[1] - oy]; }); }); });
      var back = function (x0, y0, x1, y1) { return rot(rect(x0 + ox, y0 + oy, x1 + ox, y1 + oy), th); };
      var b = bbox(L), v0 = e.cut + 0.02, D = b[3], can = function (x0, y0, x1, y1) { return rectIn(L, x0, y0, x1, y1, 0.02); };
      // ① 길을 차로로 (총 8대 이하, 폭 12 m 미만 길 / 12 m 이상은 5대 이하)
      var lim = e.w < 12 ? 8 : 5;
      if (need <= lim) {
        var y0 = Math.max(v0, S.aisle - e.w + 0.02), rows = need <= 5 ? 2 : 1;
        for (var sh = 0; sh < S.w; sh += 0.5) {
          var st = [], x = b[0] + sh, len = 0;
          while (x + S.w <= b[2] && st.length < need) {
            if (len + S.w <= e.L - 1.2 && can(x, y0, x + S.w, y0 + S.l)) { st.push(back(x, y0, x + S.w, y0 + S.l)); len += S.w; if (rows === 2 && st.length < need && can(x, y0 + S.l, x + S.w, y0 + 2 * S.l)) st.push(back(x, y0 + S.l, x + S.w, y0 + 2 * S.l)); x += S.w; } else x += 0.25;
          }
          keep({ n: st.length, stalls: st, aisle: [], how: '앞길(폭 ' + e.w.toFixed(1) + ' m)을 차로로 쓰는 직각주차' });
        }
      }
      // ② 안쪽 차로가 길과 나란히: 차로 6 m, 앞·뒤로 직각주차, 들어오는 길 3 m
      [v0, v0 + S.l].forEach(function (a) {
        if (a + S.aisle > D || best.n >= need) return;
        var run = null, runs = [], q; for (q = b[0]; q + 0.5 <= b[2]; q += 0.5) { if (can(q, a, q + 0.5, a + S.aisle)) { if (!run) run = [q, q]; run[1] = q + 0.5; } else if (run) { runs.push(run); run = null; } } if (run) runs.push(run);
        runs.forEach(function (r) {
          if (r[1] - r[0] < S.gate) return; var s2 = [], x2, front = a > v0 + 1;
          [r[0], r[1] - S.gate].forEach(function (gx) {
            if (front && !can(gx, v0, gx + S.gate, a)) return; s2 = [];
            if (gx === r[0]) for (x2 = r[1] - S.w; x2 >= r[0]; x2 -= S.w) add(x2); else for (x2 = r[0]; x2 + S.w <= r[1]; x2 += S.w) add(x2);
            function add(px) { if (s2.length < need && can(px, a + S.aisle, px + S.w, a + S.aisle + S.l)) s2.push(back(px, a + S.aisle, px + S.w, a + S.aisle + S.l)); if (front && s2.length < need && (px + S.w <= gx || px >= gx + S.gate) && can(px, v0, px + S.w, a)) s2.push(back(px, v0, px + S.w, a)); }
            keep({ n: s2.length, stalls: s2, aisle: [back(r[0], a, r[1], a + S.aisle)].concat(front ? [back(gx, v0, gx + S.gate, a)] : []), how: '대지 안 차로 6 m, 직각주차' });
          });
        });
      });
      // ③ 안쪽 차로가 길에서 곧게 들어감: 양옆 직각주차
      for (var u0 = b[0]; u0 + S.aisle <= b[2] && best.n < need; u0 += 0.5) {
        var y = v0; while (y + 0.5 <= D && can(u0, y, u0 + S.aisle, y + 0.5)) y += 0.5;
        if (y - v0 < S.w) continue; var s3 = [];
        for (var yy = v0; yy + S.w <= y + 1e-6; yy += S.w) { if (s3.length < need && can(u0 - S.l, yy, u0, yy + S.w)) s3.push(back(u0 - S.l, yy, u0, yy + S.w)); if (s3.length < need && can(u0 + S.aisle, yy, u0 + S.aisle + S.l, yy + S.w)) s3.push(back(u0 + S.aisle, yy, u0 + S.aisle + S.l, yy + S.w)); }
        keep({ n: s3.length, stalls: s3, aisle: [back(u0, v0, u0 + S.aisle, y)], how: '대지 안 차로 6 m, 양옆 직각주차' });
      }
    });
    return best;
  }

  // ---------- 검사 (만드는 길과 다른 방법) ----------
  function sample(poly, step) { var o = []; poly.forEach(function (p) { p.forEach(function (r) { r.forEach(function (a, i) { var b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step)); for (var k = 0; k < n; k++) o.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }); }); }); return o; }
  // 점에서 정북으로 곧게 가서 이웃 경계에 닿을 때까지의 거리 (닿는 정북 이웃이 없으면 Infinity)
  function northDist(c, x, y) {
    var m = Infinity;
    northEdges(c).forEach(function (e) {
      var g = northGap(c, e), ax = e.a[0], ay = e.a[1] + g, bx = e.b[0], by = e.b[1] + g, lo = Math.min(ax, bx), hi = Math.max(ax, bx);
      if (x < lo - EPS || x > hi + EPS || hi - lo < EPS) return;
      var yy = ay + (by - ay) * (x - ax) / (bx - ax); if (yy >= y - 0.01) m = Math.min(m, yy - y);
    });
    return m;
  }
  function f1(v) { return (Math.round(v * 10) / 10).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function f2(v) { return v.toFixed(2); }
  function check(c, pl) {
    var o = [], add = function (id, name, ok, val, lim, law) { o.push({ id: id, name: name, ok: ok, val: val, lim: lim, law: law || '' }); }, rg = c.region || {}, cm = c.rules.common, foot = 0, gfa = 0;
    // 건폐율·용적률: 층 외곽에서 다시 잼
    foot = area(union(pl.floors.map(function (f) { return f.poly; })));
    pl.floors.forEach(function (f) { gfa += f.piloti ? area(pl.core) : f.poly.reduce(function (s, p) { return s + Math.abs(ringArea(p[0])) - p.slice(1).reduce(function (t, r) { return t + Math.abs(ringArea(r)); }, 0); }, 0); });
    var b = foot / c.siteArea * 100, fa = gfa / c.siteArea * 100;
    add('bcr', '건폐율', c.lim.bcr == null ? null : b <= c.lim.bcr + 0.005, f2(b) + '%', c.lim.bcr == null ? '값 없음' : c.lim.bcr + '% 이하', c.lim.src.bcr === 'user' ? '직접 넣은 값' : rg.zoningLaw);
    add('far', '용적률', c.lim.far == null ? null : fa <= c.lim.far + 0.005, f2(fa) + '%', c.lim.far == null ? '값 없음' : c.lim.far + '% 이하', c.lim.src.far === 'user' ? '직접 넣은 값' : rg.zoningLaw);
    // 정북 일조: 층마다 외곽 0.25 m 간격 점에서 정북 거리
    if (c.sunSteps) {
      var bad = null, tight = Infinity;
      pl.floors.forEach(function (f) { var need = sunDist(c.sunSteps, f.z1); sample(f.poly, 0.25).forEach(function (q) { var d = northDist(c, q[0], q[1]); if (d - need < tight) tight = d - need; if (d < need - 0.02 && (!bad || d - need < bad.d - bad.need)) bad = { k: f.k, d: d, need: need }; }); });
      add('sun', '정북 일조', !bad, bad ? bad.k + '층 ' + f2(bad.d) + ' m' : '가장 빠듯한 곳 여유 ' + (tight === Infinity ? '제한 없음' : f2(Math.max(0, tight)) + ' m'), bad ? f2(bad.need) + ' m 이상' : '층마다 만족', rg.sun[c.o.sunMode || rg.sun['default']].law);
    } else add('sun', '정북 일조', c.o.sunOff || !c.region ? null : true, c.o.sunOff ? '적용 제외로 표시함' : '해당 없는 용도지역', c.o.sunOff ? '제외 사유 확인' : '전용·일반주거지역만', '건축법 제61조①');
    // 띄움 거리: 점에서 변까지 직접
    var worst = null;
    pl.floors.forEach(function (f) { sample(f.poly, 0.25).forEach(function (q) { c.edges.forEach(function (e) { var d = segDist(q[0], q[1], e.a, e.b) - e.set; if (!worst || d < worst.d) worst = { d: d, e: e }; }); }); });
    add('setback', '경계에서 띄움', worst.d >= -0.02, '가장 가까운 곳 ' + f2(worst.d + worst.e.set) + ' m', f2(worst.e.set) + ' m 이상', (c.use.sideLaw || rg.openLaw || '') + ' · ' + cm.neighborMin.law);
    var nUse = pl.floors.filter(function (f) { return !f.piloti; }).length;
    if (c.lim.maxFloors || c.use.maxUseFloors) { var okF = (!c.lim.maxFloors || pl.nFloors <= c.lim.maxFloors) && (!c.use.maxUseFloors || nUse <= c.use.maxUseFloors); add('floors', '층수', okF, pl.nFloors + '층' + (pl.floors[0].piloti ? ' (1층 필로티)' : ''), [c.lim.maxFloors ? c.lim.maxFloors + '층 이하' : '', c.use.maxUseFloors ? '주택 ' + c.use.maxUseFloors + '개 층 이하' : ''].filter(Boolean).join(' · '), [c.lim.src.maxFloors === 'user' ? '직접 넣은 값' : c.lim.maxFloors ? c.lim.hLaw : '', c.use.law || ''].filter(Boolean).join(' · ')); }
    if (c.lim.maxH) add('height', '높이', pl.height <= c.lim.maxH + 0.005, f1(pl.height) + ' m', c.lim.maxH + ' m 이하', c.lim.src.maxH === 'user' ? '직접 넣은 값' : c.lim.hLaw);
    var sl = pl.height / thin(c, pl.foot), sr = cm.slender; add('slender', '높이와 폭 비율', pl.nFloors === 1 || sl <= sr.ratio + 0.01, '1 : ' + f1(sl), '1 : ' + sr.ratio + ' 이하', sr.law);
    if (c.use.maxGfa) add('useGfa', '용도별 바닥면적', gfa <= c.use.maxGfa + 0.05, f1(gfa) + '㎡', '1,000㎡ 미만', c.use.law);
    if (c.use.maxUnits) add('units', '세대수', pl.need.units <= c.use.maxUnits, pl.need.units + '세대', c.use.maxUnits + '세대 이하', c.use.law);
    add('parking', '주차', pl.parking.n + c.extraPark >= pl.need.n, '지상 ' + pl.parking.n + '대' + (c.extraPark ? ' + 지하·기계식 ' + c.extraPark + '대' : ''), pl.need.n + '대 필요 (' + pl.need.how + ')', (rg.parkingLaw || '주차장법 시행령 별표 1') + (c.use.parking.unit ? ' · 주택건설기준 규정 제27조' : ''));
    // 조경: 빈 땅(건물·주차·차로 뺀 곳)이 필요한 만큼 되는지
    if (rg.landscape) {
      var ls = rg.landscape, greens = c.zone && /녹지/.test(c.zone), pct = c.siteArea < ls.minSite || greens ? 0 : ls.steps.filter(function (s) { return gfa >= s.gfa; })[0].pct, need2 = c.siteArea * pct / 100;
      var rest = diff(c.site, [pl.foot].concat(pl.parking.stalls, pl.parking.aisle)), oa = area(rest);
      pl.openArea = oa; pl.green = need2;
      add('green', '조경', need2 === 0 ? true : oa >= need2, need2 === 0 ? '의무 없음' : '빈 땅 ' + f1(oa) + '㎡', need2 === 0 ? (greens ? '녹지지역' : '대지 200㎡ 미만') : f1(need2) + '㎡ 이상 (' + pct + '%)', ls.law);
    }
    var ra = cm.roadAccess, big = gfa >= ra.bigGfa, hit = c.edges.filter(function (e) { return e.kind === 'road' && (!big || e.w >= ra.bigW - 0.01); }).reduce(function (s, e) { return s + e.L; }, 0), rl = big ? ra.bigLen : ra.len;
    add('road', '도로 접함', hit >= rl, f1(hit) + ' m', (big ? '폭 6 m 이상 도로에 ' : '') + rl + ' m 이상', ra.law);
    if (pl.nFloors >= cm.elevator.floors && gfa >= cm.elevator.gfa) add('elv', '승강기', true, '코어에 자리 있음', '6층·2,000㎡ 이상 의무', cm.elevator.law);
    return o;
  }

  // ---------- 통과하는 안 찾기: 필로티 → 층수 → 넓이 순으로 줄여 보고, 통과한 것 중 가장 큰 안 ----------
  function fitPlan(c, spec0) {
    var p = fitOne(c, spec0), s = cleanSpec(spec0);
    // 최대 면적 안: 주차 때문에 줄었으면 반듯한 모양으로도 찾아 더 큰 쪽을 쓴다
    if (s.form === 'max' && (!p || !p.pass || p.gfa < c.gfaMax - 15)) { var q = fitOne(c, Object.assign({}, s, { form: 'bar', fine: true })); if (q && (!p || (q.pass && !p.pass) || (q.pass === p.pass && q.gfa > p.gfa + 0.5))) p = q; }
    return p;
  }
  function fitOne(c, spec0) {
    var s0 = cleanSpec(spec0), first = buildPlan(c, s0); s0.fine = s0.form === 'max' || !!spec0.fine;
    if (!first) return null;
    first.tuned = []; if (first.pass) return first;
    var best = null, tries = 0;
    [s0.piloti, true].filter(function (v, i, a) { return a.indexOf(v) === i; }).forEach(function (pi) {
      (s0.fine ? [1, 0.93, 0.86, 0.79, 0.72, 0.65, 0.58, 0.51] : [1, 0.85, 0.7, 0.55]).forEach(function (cv) {
        for (var n = Math.min(first.nFloors + (pi && !s0.piloti ? 1 : 0), s0.floors); n >= 1; n--) {
          if (tries++ > 120) return;
          var s = Object.assign({}, s0, { piloti: pi, cover: Math.max(0.3, s0.cover * cv), floors: n }), p = buildPlan(c, s);
          if (!p) continue; if (best && p.gfa <= best.gfa) break;
          if (p.pass) { best = p; break; }
          n = Math.min(n, p.nFloors);
        }
      });
    });
    if (!best) return first;
    best.tuned = [];
    if (best.spec.piloti !== s0.piloti) best.tuned.push('1층을 필로티 주차장으로');
    if (best.nFloors !== first.nFloors) best.tuned.push(first.nFloors + '층 → ' + best.nFloors + '층');
    if (best.spec.cover < s0.cover - 0.01) best.tuned.push('바닥 넓이 ' + Math.round((1 - best.spec.cover / s0.cover) * 100) + '% 줄임');
    return best;
  }
  // 이름이 '최대 면적'인 첫 안보다 큰 합격 안이 있으면 첫 안을 그 모양으로 바꾼다 (비교표가 거짓말하지 않게)
  function settleMax(plans) {
    var a = plans[0], b = plans.slice(1).filter(function (p) { return p && p.pass; }).sort(function (x, y) { return y.gfa - x.gfa; })[0];
    if (b && (!a || !a.pass || b.gfa > a.gfa + 0.5)) plans[0] = Object.assign({}, b, { spec: Object.assign({}, b.spec, { name: a ? a.spec.name : '최대 면적' }), name: a ? a.name : '최대 면적', concept: a ? a.concept : '', tuned: b.tuned.slice() });
    return plans;
  }
  // AI 없이 쓰는 기본 세 안
  function defaultSpecs() {
    return [
      { key: 'max', name: '최대 면적', form: 'max', cover: 1, open: 'road', concept: '법이 허용하는 자리를 가장 많이 쓰는 안' },
      { key: 'bal', name: '균형', form: 'bar', cover: 0.9, open: 'road', concept: '반듯한 평면으로 짓기 쉽고 쓰기 좋은 안' },
      { key: 'des', name: '디자인', form: 'L', cover: 0.85, open: 'road', step: { from: 3, ratio: 0.75, side: 'road' }, concept: '길 쪽을 비우고 위층을 물려 마당과 테라스를 두는 안' }
    ];
  }
  // 지을 수 있는 최대 범위(3D): 높이마다 자리 (10 m 까지 한 덩어리, 위는 1 m 씩)
  function envelope(c, top) {
    var cuts = [0], o = [], z; if (!c.sunSteps) cuts.push(top);
    else { [10].concat(c.sunSteps.map(function (s) { return s.to; })).forEach(function (v) { if (v && v < top && cuts.indexOf(v) < 0) cuts.push(v); }); for (z = 11; z < top; z++) if (cuts.indexOf(z) < 0) cuts.push(z); cuts.push(top); cuts.sort(function (a, b) { return a - b; }); }
    for (var i = 0; i + 1 < cuts.length; i++) { var p = regionAt(c, cuts[i + 1]); if (!p.length) break; var l = o[o.length - 1]; if (l && Math.abs(area(l.poly) - area(p)) < 0.01) l.z1 = cuts[i + 1]; else o.push({ z0: cuts[i], z1: cuts[i + 1], poly: p }); }
    return o;
  }

  return { splitSides: splitSides, edgesOf: edgesOf, kindOf: kindOf, area: area, ringArea: ringArea, cleanRing: cleanRing, inside: inside, diff: diff, inter: inter, union: union, rot: rot, bbox: bbox, regionOf: regionOf, limitsOf: limitsOf, sunDist: sunDist, makeCtx: makeCtx, regionAt: regionAt,
    zTop: zTop, buildPlan: buildPlan, fitPlan: fitPlan, settleMax: settleMax, cleanSpec: cleanSpec, defaultSpecs: defaultSpecs, envelope: envelope, check: check, northDist: northDist, parkingNeed: parkingNeed, version: '2026-12-25' };
});
