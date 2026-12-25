/* 7Eyes EARTH — 신축 규모검토 도면 (배치도·단면도 SVG, DXF). 계산 결과(js/site-study-calc.js)를 그대로 그리기만 한다. 브라우저·Node 공용
 * 색은 부르는 쪽이 palette 로 준다(design/tokens.css 값). 치수 단위 m. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./site-study-calc.js')); else root.SiteStudyDraw = factory(root.SiteStudy);
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function niceBar(m) { return [1, 2, 5, 10, 20, 50].filter(function (v) { return v <= m; }).pop() || 1; }
  function wrap(w, h, p, body, label) { return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(label) + '" font-family="Noto Sans KR, sans-serif"><rect width="' + w + '" height="' + h + '" fill="' + p.paper + '"/>' + body + '</svg>'; }

  // 배치도: 북쪽이 위
  function sitePlan(c, pl, p, small) {   // small: 패널용 작은 그림 (글씨가 읽히게 화판을 줄임)
    var W = small ? 330 : 640, H = small ? 370 : 600, M = small ? 44 : 62, top = 56, b = S.bbox(c.lot), k = Math.min((W - 2 * M) / (b[2] - b[0]), (H - top - 30 - 2 * M) / (b[3] - b[1]));   // 위 56·아래 30 은 제목과 축척 자리
    var ox = (W - (b[2] - b[0]) * k) / 2 - b[0] * k, oy = (H + top - 30 + (b[3] - b[1]) * k) / 2 + b[1] * k, X = function (q) { return (ox + q[0] * k).toFixed(1); }, Y = function (q) { return (oy - q[1] * k).toFixed(1); };
    var path = function (mp) { return mp.map(function (pp) { return pp.map(function (r) { return 'M' + r.map(function (q) { return X(q) + ' ' + Y(q); }).join('L') + 'Z'; }).join(''); }).join(''); };
    var o = '', T = function (x, y, t, s, a, f) { return '<text x="' + (+x).toFixed(1) + '" y="' + (+y).toFixed(1) + '" font-size="' + (s || 12) + '" text-anchor="' + (a || 'middle') + '" fill="' + (f || p.ink) + '">' + esc(t) + '</text>'; };
    // 길 표시
    c.edges.forEach(function (e) {
      if (e.kind === 'lot') return; var w = Math.min(e.w || 2, 40 / k), q = [e.a, e.b, [e.b[0] + e.nx * w, e.b[1] + e.ny * w], [e.a[0] + e.nx * w, e.a[1] + e.ny * w]];
      o += '<path d="M' + q.map(function (v) { return X(v) + ' ' + Y(v); }).join('L') + 'Z" fill="' + p.sub + '" fill-opacity=".22"/>';
    });
    o += '<path d="' + path(c.lot) + '" fill="' + p.lot + '" stroke="' + p.ink + '" stroke-width="2"/>';
    if (c.edges.some(function (e) { return e.cut > 0; })) o += '<path d="' + path(c.site) + '" fill="none" stroke="' + p.warn + '" stroke-width="1.2" stroke-dasharray="6 3"/>';
    o += '<path d="' + path(S.regionAt(c, S.zTop(c, 1))) + '" fill="none" stroke="' + p.sub + '" stroke-width="1" stroke-dasharray="4 3"/>';
    pl.parking.aisle.forEach(function (a) { o += '<path d="' + path(a) + '" fill="' + p.sub + '" fill-opacity=".35"/>'; });
    o += '<path d="' + path(pl.foot) + '" fill="' + p.mass + '" fill-opacity=".55" stroke="' + p.ink + '" stroke-width="1.8"/>';
    pl.floors.slice(1).forEach(function (f, i) { if (S.area(pl.floors[i].poly) - S.area(f.poly) > 1) o += '<path d="' + path(f.poly) + '" fill="none" stroke="' + p.ink + '" stroke-width=".8"/>'; });
    pl.parking.stalls.forEach(function (s, i) { var r = s[0][0], cx = (r[0][0] + r[2][0]) / 2, cy = (r[0][1] + r[2][1]) / 2; o += '<path d="' + path(s) + '" fill="' + p.paper + '" fill-opacity=".8" stroke="' + p.ink + '" stroke-width=".9"/>' + T(X([cx, cy]), +Y([cx, cy]) + 4, i + 1, 10); });
    o += '<path d="' + path(pl.core) + '" fill="' + p.sub + '" fill-opacity=".6" stroke="' + p.ink + '" stroke-width="1"/>';
    // 변 길이·길 폭 (3 m 넘는 변만)
    c.edges.forEach(function (e) {
      if (e.L < 3) return; var mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2, d = 13 / k;
      if (e.L * k > 34) o += T(X([mx + e.nx * d, 0]), +Y([0, my + e.ny * d]) + 4, e.L.toFixed(1), 11);
      if (e.kind !== 'lot' && e.L * k > 24) o += T(X([mx + e.nx * d * 2.4, 0]), +Y([0, my + e.ny * d * 2.4]) + 4, (e.kind === 'road' ? '길 ' : '공지 ') + e.w.toFixed(1) + ' m', 11, 'middle', p.sub);
    });
    var bar = niceBar(90 / k);
    o += '<g stroke="' + p.ink + '" stroke-width="2"><path d="M24 ' + (H - 24) + 'h' + (bar * k).toFixed(1) + '" fill="none"/></g>' + T(24, H - 32, bar + ' m', 11, 'start') +
      '<g transform="translate(' + (W - 36) + ' 40)"><path d="M0 -22L8 12L0 6L-8 12Z" fill="' + p.ink + '"/>' + T(0, -26, 'N', 12) + '</g>' + T(20, 24, '배치도', 15, 'start') + T(20, 42, pl.spec.name + ' · 대지 ' + c.siteArea.toFixed(1) + '㎡ · 건축면적 ' + pl.footArea.toFixed(1) + '㎡', 11, 'start', p.sub);
    return wrap(W, H, p, o, '배치도');
  }
  // 정북 방향(남북) 단면: 건물에서 가장 깊은 곳을 남북으로 자른다. 오른쪽이 북쪽
  function cutAt(mp, x) { var o = []; mp.forEach(function (pp) { pp.forEach(function (r) { r.forEach(function (a, i) { var b = r[(i + 1) % r.length]; if ((a[0] > x) !== (b[0] > x)) o.push(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])); }); }); }); o.sort(function (a, b) { return a - b; }); var s = []; for (var i = 0; i + 1 < o.length; i += 2) s.push([o[i], o[i + 1]]); return s; }
  function section(c, pl, p, small) {
    var top = pl.floors[pl.floors.length - 1], bb = S.bbox(top.poly), best = null, i, x;
    for (i = 1; i < 40; i++) { x = bb[0] + (bb[2] - bb[0]) * i / 40; var sg = cutAt(top.poly, x), l = sg.reduce(function (s, q) { return s + q[1] - q[0]; }, 0); if (!best || l > best.l + 0.05) best = { x: x, l: l }; }
    x = best.x; var lot = cutAt(c.lot, x), y0 = lot[0][0], y1 = lot[lot.length - 1][1], W = small ? 330 : 640, H = small ? 270 : 420, M = small ? 34 : 58, hm = pl.height * 1.12 + 1, k = Math.min((W - 2 * M - 60) / (y1 - y0), (H - 110) / hm), gx = (W - (y1 - y0) * k) / 2 - y0 * k, gy = H - 46;
    var X = function (v) { return (gx + v * k).toFixed(1); }, Y = function (z) { return (gy - z * k).toFixed(1); }, T = function (a, b2, t, s, an, f) { return '<text x="' + (+a).toFixed(1) + '" y="' + (+b2).toFixed(1) + '" font-size="' + (s || 11) + '" text-anchor="' + (an || 'middle') + '" fill="' + (f || p.ink) + '">' + esc(t) + '</text>'; }, o = '';
    o += '<path d="M20 ' + gy + 'H' + (W - 20) + '" stroke="' + p.ink + '" stroke-width="2"/>';
    [y0, y1].forEach(function (v) { o += '<path d="M' + X(v) + ' ' + gy + 'V' + Y(hm) + '" stroke="' + p.sub + '" stroke-dasharray="8 3 2 3"/>'; });
    // 정북 사선: 이 단면에서 북쪽 이웃 경계선까지 거리로
    if (c.sunSteps) { var nd = S.northDist(c, x, y1 - 0.02); if (isFinite(nd)) { var yb = y1 - 0.02 + nd, pts = [], z; for (z = 0.1; z <= hm; z += 0.1) { var yy = yb - S.sunDist(c.sunSteps, z); if (yy < y0) break; pts.push(X(Math.min(yy, y1)) + ' ' + Y(z)); } o += '<path d="M' + pts.join('L') + '" fill="none" stroke="' + p.warn + '" stroke-width="1.6"/>' + T(X(y1), +Y(hm) - 6, '정북 일조선', 11, 'middle', p.warnText || p.warn); } }
    pl.floors.forEach(function (f) {
      cutAt(f.poly, x).forEach(function (s) { o += '<rect x="' + X(s[0]) + '" y="' + Y(f.z1) + '" width="' + ((s[1] - s[0]) * k).toFixed(1) + '" height="' + ((f.z1 - f.z0) * k).toFixed(1) + '" fill="' + (f.piloti ? 'none' : p.mass) + '" fill-opacity=".55" stroke="' + p.ink + '" stroke-width="1.4"' + (f.piloti ? ' stroke-dasharray="5 3"' : '') + '/>'; });
      var s0 = cutAt(f.poly, x)[0]; if (s0 && (f.z1 - f.z0) * k > 11) o += T((+X(s0[0]) + +X(s0[1])) / 2, (+Y(f.z0) + +Y(f.z1)) / 2 + 4, f.k + '층' + (f.piloti ? ' 필로티 주차' : ''), 11);
    });
    o += '<path d="M34 ' + Y(0) + 'V' + Y(pl.height) + 'M29 ' + Y(0) + 'h10M29 ' + Y(pl.height) + 'h10" stroke="' + p.ink + '" fill="none"/>' + T(44, (+Y(0) + +Y(pl.height)) / 2 + 4, pl.height.toFixed(1) + ' m', 12, 'start');
    o += T(X(y0), gy + 18, '남', 12) + T(X(y1), gy + 18, '북', 12) + T((+X(y0) + +X(y1)) / 2, gy + 18, '대지 ' + (y1 - y0).toFixed(1) + ' m', 11, 'middle', p.sub) + T(20, 24, '남북 단면도', 15, 'start') + T(20, 42, pl.spec.name + ' · ' + pl.nFloors + '층', 11, 'start', p.sub);
    return wrap(W, H, p, o, '남북 단면도');
  }
  // DXF(R12): 층마다 레이어, 높이는 Z. 좌표는 필지 가운데 원점, 북쪽이 +Y (m)
  function dxf(c, pl) {
    var o = ['0', 'SECTION', '2', 'ENTITIES'], poly = function (mp, layer, z) { mp.forEach(function (pp) { pp.forEach(function (r) { o.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '9', '10', '0', '20', '0', '30', '0'); r.forEach(function (q) { o.push('0', 'VERTEX', '8', layer, '10', q[0].toFixed(4), '20', q[1].toFixed(4), '30', z.toFixed(3), '70', '32'); }); o.push('0', 'SEQEND', '8', layer); }); }); };
    poly(c.lot, 'LOT', 0); poly(c.site, 'SITE', 0); pl.floors.forEach(function (f) { poly(f.poly, 'FLOOR_' + f.k, f.z0); }); poly(pl.floors[pl.floors.length - 1].poly, 'ROOF', pl.height); poly(pl.core, 'CORE', 0);
    pl.parking.stalls.forEach(function (s) { poly(s, 'PARKING', 0); }); pl.parking.aisle.forEach(function (s) { poly(s, 'AISLE', 0); });
    o.push('0', 'ENDSEC', '0', 'EOF'); return o.join('\r\n') + '\r\n';
  }
  return { sitePlan: sitePlan, section: section, dxf: dxf, esc: esc };
});
