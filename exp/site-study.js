/* ---------- 실험: 신축 규모검토 (exp/site-study.js) ----------
   인천의 땅을 누르면 지적도·용도지역·토지이용계획을 읽고, 법규 한도 안에서 지을 수 있는 세 안을 3D 위에 세워 비교한다.
   이 파일은 LAB 과 잇는 부분만 맡는다. 계산·화면·도면은 exp/site-study/ 의 파일(7Eyes EARTH 와 같은 파일, 여기서 고치지 않음).
   계획 검토용 — 법적 효력 없음, 건축사 확인 필요.
*/
(function(){
  const C = Cesium, DIR = 'exp/site-study/', VER = '2026-12-25', ID = 'sitestudy';
  let ready = null, clock0 = null;

  /* 본 코드가 쓰는 이름을 LAB 것으로 잇기 */
  const sun = { m:11, d:21, hour:12 };
  window.handler = handler; window.toast = toast;
  window.Engine = window.Engine || {
    viewer, sun,
    get tileset(){ const p = PROJECTS.find(x => x.ts && x.ts.show); return p && p.ts; },
    tok: n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(),
    vworldKey: () => VW_KEY, vworldDomain: () => 'https://signspark.github.io',
    setSun(m, d, h){ if(m == null){ if(clock0) viewer.clock.currentTime = clock0; clock0 = null; return; } if(!clock0) clock0 = C.JulianDate.clone(viewer.clock.currentTime); Object.assign(sun, { m, d, hour:h }); viewer.clock.currentTime = C.JulianDate.fromDate(new Date(Date.UTC(2026, m, d, Math.floor(h) - 9, Math.round((h % 1) * 60)))); },
    setShadows(on){ scene.shadowMap.enabled = !!on; globe.enableLighting = !!on; },
  };
  window.SITE_STUDY_HOST = { rules: DIR+'zoning_rules.json?v='+VER, hub:false, ai:false, scroll:'#ssPanel .body', tilesets: () => PROJECTS.filter(p => p.ts && !p.ts.isDestroyed()).map(p => p.ts), changed: on => { if(on !== STATE.on.has(ID)) mark(on); } };

  /* 패널 */
  const pn = document.createElement('aside'); pn.id = 'ssPanel'; pn.className = 'panel'; pn.setAttribute('aria-label', '신축 규모검토');
  pn.innerHTML = '<div class="hd"><h2>신축 규모검토</h2><button type="button" aria-label="닫기">✕</button></div><div class="body"></div>';
  document.body.appendChild(pn); pn.querySelector('.hd button').onclick = () => toggleLayer(ID, false);

  const css = f => new Promise(r => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = DIR+f+'?v='+VER; l.onload = l.onerror = r; document.head.appendChild(l); });
  const js = f => new Promise((r, x) => { const s = document.createElement('script'); s.src = DIR+f+'?v='+VER; s.onload = r; s.onerror = () => x(new Error(f+' 을(를) 불러오지 못했습니다')); document.body.appendChild(s); });
  const load = () => ready || (ready = (async () => { await Promise.all([css('lab.css'), css('site-study.css')]); for(const f of ['polygon-clipping.min.js','site-study-calc.js','site-study-draw.js','site-study.js']) await js(f); })().catch(e => { ready = null; throw e; }));

  /* 메뉴 */
  const an = MENUS.site.find(c => c.id==='analysis');
  if(an && !an.items.some(i => i.id===ID)) an.items.unshift({ id:ID, q:'이 땅에 얼마나 지을 수 있나', name:'신축 규모검토 (인천)', src:'브이월드 지적도·용도지역·토지이용계획 · 인천 조례 · 계획 검토용', type:'layer' });
  function mark(on){ if(on) STATE.on.add(ID); else STATE.on.delete(ID); pn.classList.toggle('open', on); if(on) $('#card').classList.remove('open'); renderCats(); renderSub(); updateSrc(); }

  const _t = toggleLayer;
  toggleLayer = async function(id, force){
    if(id !== ID) return _t.apply(this, arguments);
    const want = force!==undefined ? force : !STATE.on.has(ID);
    if(!want){ if(window.__SS) window.__SS.set(false); mark(false); return; }
    try{ await load(); }catch(e){ toast(e.message, 5000); return; }
    pn.querySelector('.body').innerHTML = window.__SS.html(); window.__SS.set(true); mark(true);
  };
  toggleLayer(ID, true);   // ?exp=site-study 로 들어오면 바로 켠다
})();
