/* 외벽 물량 확인 (IDEA-002 시험판) — CityGML 벽·창 면적 후보 → 사람이 확정한 것만 합계.
   파일은 브라우저 안에서만 읽는다 (index.html 의 CSP 가 외부 전송을 막는다). */
(function(){
'use strict';
const $ = s => document.querySelector(s), f2 = v => v.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2});
const el = (t,c,x) => { const e=document.createElement(t); if(c) e.className=c; if(x!=null) e.textContent=x; return e; };
const SVG='http://www.w3.org/2000/svg', sv=(t,a)=>{ const e=document.createElementNS(SVG,t); for(const k in a) e.setAttribute(k,a[k]); return e; };
const all=(n,t)=>[...n.getElementsByTagNameNS('*',t)];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];

/* ---------- 기하 ---------- */
function newell(P){ // 넓이 벡터(길이 = 넓이×2). 첫 점을 빼서 큰 좌표의 오차를 없앤다
  const n=[0,0,0],o=P[0];
  for(let i=1;i<P.length-1;i++){ const a=sub(P[i],o),b=sub(P[i+1],o); n[0]+=a[1]*b[2]-a[2]*b[1]; n[1]+=a[2]*b[0]-a[0]*b[2]; n[2]+=a[0]*b[1]-a[1]*b[0]; }
  return n;
}
const len=n=>Math.hypot(n[0],n[1],n[2]), areaOf=P=>P.length<3?0:len(newell(P))/2;
function inside(p,R){ let c=false; for(let i=0,j=R.length-1;i<R.length;j=i++){ const a=R[i],b=R[j]; if((a[1]>p[1])!==(b[1]>p[1]) && p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) c=!c; } return c; }
const mean=P=>{ const m=P[0].map(()=>0); for(const p of P) p.forEach((v,i)=>m[i]+=v/P.length); return m; };
function basis(n){ // 면 위의 두 축
  const L=len(n), N=n.map(v=>v/L); let s=[-N[1],N[0],0]; const l=len(s); s = l<1e-6 ? [1,0,0] : s.map(v=>v/l);
  return {N,s,t:[N[1]*s[2]-N[2]*s[1],N[2]*s[0]-N[0]*s[2],N[0]*s[1]-N[1]*s[0]]};
}

/* ---------- CityGML 읽기 (2.0 · 3.0) ---------- */
const OPEN={WindowSurface:'창',Window:'창',DoorSurface:'문',Door:'문'};
function ringOf(r){
  const l=all(r,'posList')[0]; const v=(l?l.textContent:all(r,'pos').map(p=>p.textContent).join(' ')).trim().split(/\s+/).map(Number);
  if(v.length<9||v.length%3||v.some(x=>!Number.isFinite(x))) return null;
  const P=[]; for(let i=0;i<v.length;i+=3) P.push([v[i],v[i+1],v[i+2]]);
  const a=P[0],b=P[P.length-1]; if(len(sub(a,b))<1e-6) P.pop();
  return P.length>2?P:null;
}
function parse(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw Error('XML 형식이 깨진 파일입니다.');
  const tex=new Map();
  for(const t of all(doc,'ParameterizedTexture')){
    const u=all(t,'imageURI')[0]; if(!u) continue; const img=u.textContent.trim();
    for(const g of all(t,'target')){
      const id=(g.getAttribute('uri')||g.textContent.trim().split(/\s/)[0]||'').replace(/^#/,''); if(!id) continue;
      const c=all(g.getAttribute('uri')?g:g.parentNode,'textureCoordinates')[0]; if(c) tex.set(id,{img,uv:c.textContent.trim().split(/\s+/).map(Number)});
    }
  }
  const out=[];
  for(const b of all(doc,'Building')){
    const nm=[...b.children].find(c=>c.localName==='name'), raw=[]; let lod=-1, bad=0;
    all(b,'WallSurface').forEach((w,wi)=>{
      for(const p of all(w,'Polygon')){
        let k=null,l=0; for(let e=p.parentNode;e&&e!==w;e=e.parentNode){ if(OPEN[e.localName]) k=OPEN[e.localName]; const m=/^lod(\d)/.exec(e.localName); if(m&&!l) l=+m[1]; }
        const ex=all(p,'exterior')[0], R=ex&&ringOf(ex); if(!R){ bad++; continue; }
        if(!k) lod=Math.max(lod,l); raw.push({w:wi,k,l,id:p.getAttributeNS('http://www.opengis.net/gml/3.2','id')||p.getAttributeNS('http://www.opengis.net/gml','id')||'',P:R,H:all(p,'interior').map(ringOf).filter(Boolean)});
      }
    });
    if(!raw.some(r=>!r.k)) continue;
    const kl=raw.filter(r=>r.k).map(r=>r.l), ol=kl.includes(lod)?lod:kl.reduce((a,b)=>Math.max(a,b),-1); // 창은 벽과 같은 LOD, 없으면 가진 것 중 가장 자세한 것
    const use=raw.filter(r=>r.l===(r.k?ol:lod)), drop=raw.filter(r=>!r.k&&r.l!==lod).length;
    const a0=use[0].P[0]; if(use.every(r=>r.P.every(p=>Math.abs(p[0])<=180&&Math.abs(p[1])<=180)) && a0[2]!==undefined && Math.max(...use.flatMap(r=>r.P.map(p=>p[0])))-Math.min(...use.flatMap(r=>r.P.map(p=>p[0])))<0.05) throw Error('경위도 좌표 파일입니다. 미터 좌표(예: EPSG:5186) 파일이 필요합니다.');
    const swap=a0[0]>400000&&a0[1]<400000, o=swap?[a0[1],a0[0],a0[2]]:a0;       // 북·동 순서로 적힌 한국 좌표
    const fix=P=>P.map(p=>sub(swap?[p[1],p[0],p[2]]:p,o));
    for(const r of use){ r.P=fix(r.P); r.H=r.H.map(fix); }
    out.push(build(nm?nm.textContent.trim():'이름 없는 건물',b,use,lod,bad,tex,drop));
  }
  if(!out.length) throw Error(all(doc,'Building').length?'벽 면(WallSurface)이 없는 파일입니다. LOD2 이상, 되도록 LOD3 파일을 여세요.':'건물(Building)이 없는 파일입니다.');
  return out;
}
function build(name,node,use,lod,bad,tex,drop){
  const walls=[],byW=new Map(); let lost=0,over=0;
  for(const r of use) if(!r.k){
    const n=newell(r.P),A=len(n)/2; if(A<1e-4) continue;
    const {N,s,t}=basis(n), to2=p=>[dot(p,s),dot(p,t)];
    const w={type:'벽',id:r.id||('wall'+walls.length),P:r.P,H:r.H,N,to2,A,ops:[]};
    w.ops=r.H.map((h,i)=>({type:'구멍',hole:true,id:w.id+'/h'+i,P:h,A:areaOf(h),wall:w,two:h.map(to2)}));
    walls.push(w); if(!byW.has(r.w)) byW.set(r.w,[]); byW.get(r.w).push(w);
  }
  for(const r of use) if(r.k){ // 창·문 면을 벽의 구멍과 짝짓는다. 구멍 없이 벽 위에 얹힌 창은 따로 뺀다
    const c=mean(r.P), ws=byW.get(r.w)||[]; let hit=false;
    for(const w of ws){ const o=w.ops.find(o=>o.hole&&inside(w.to2(c),o.two)); if(o&&Math.abs(dot(sub(c,w.P[0]),w.N))<1.5){ if(o.type==='구멍'){ o.type=r.k; if(r.id) o.tid=r.id; } hit=true; break; } }
    if(!hit){ const w=ws.find(w=>Math.abs(dot(sub(c,w.P[0]),w.N))<1.5&&inside(w.to2(c),w.P.map(w.to2))); const A=areaOf(r.P);
      if(w&&A>1e-4){ const two=r.P.map(w.to2), b=box(two), hit2=w.ops.some(o=>{ const c=box(o.two); return c[0]<b[1]-.02&&c[1]>b[0]+.02&&c[2]<b[3]-.02&&c[3]>b[2]+.02; }); if(hit2) over++; w.ops.push({type:r.k,id:r.id||w.id+'/f'+w.ops.length,tid:r.id,P:r.P,A,wall:w,two,over:hit2}); } else lost++; }
  }
  const zs=walls.flatMap(w=>w.P.map(p=>p[2])), z0=zs.reduce((a,b)=>Math.min(a,b)), z1=zs.reduce((a,b)=>Math.max(a,b));
  /* 방향 묶기: 넓은 방위부터 ±15° 안을 한 입면으로. 모든 벽이 꼭 한 입면에 들어간다 */
  let rest=walls.slice(); const faces=[];
  for(const w of walls) w.az=(Math.atan2(w.N[0],w.N[1])*180/Math.PI+360)%360;
  while(rest.length){
    const bin=new Float64Array(72); for(const w of rest) bin[Math.round(w.az/5)%72]+=w.A;
    const a=bin.indexOf(Math.max(...bin))*5, near=w=>Math.abs((w.az-a+540)%360-180)<=15.01, r=a*Math.PI/180, F={az:a,N:[Math.sin(r),Math.cos(r),0],s:[-Math.cos(r),Math.sin(r),0]};
    F.walls=rest.filter(near); rest=rest.filter(w=>!near(w)); faces.push(F);
  }
  const tot=walls.reduce((s,w)=>s+w.A,0), big=faces.filter(f=>f.walls.reduce((s,w)=>s+w.A,0)>=tot*.02);
  if(big.length) for(const f of faces.slice()) if(!big.includes(f)) for(const w of f.walls.slice()){ // 전체의 2%가 안 되는 방향은 45° 안의 큰 입면에 합친다 (넓이는 실제 면 넓이 그대로)
    const g=big.map(b=>[Math.abs((w.az-b.az+540)%360-180),b]).sort((a,b)=>a[0]-b[0])[0]; if(g[0]<=45){ g[1].walls.push(w); w.skew=g[0]>15.01; f.walls.splice(f.walls.indexOf(w),1); }
  }
  for(let i=faces.length-1;i>=0;i--) if(!faces[i].walls.length) faces.splice(i,1);
  faces.forEach((F,i)=>{
    F.no=i+1; F.name=['북','북동','동','남동','남','남서','서','북서'][Math.round(F.az/45)%8]+'쪽';
    const p2=p=>[dot(p,F.s),z1-p[2]]; let u0=1/0,u1=-1/0;
    for(const w of F.walls){ w.face=F; w.q=w.P.map(p2); w.qh=w.H.map(h=>h.map(p2)); w.d=dot(mean(w.P),F.N); w.ops.forEach(o=>{ o.q=o.P.map(p2); o.face=F; }); for(const q of w.q){ u0=Math.min(u0,q[0]); u1=Math.max(u1,q[0]); } }
    F.u0=u0; F.w=u1-u0; F.h=z1-z0; F.walls.sort((a,b)=>a.d-b.d);
    F.walls.forEach(w=>{ w.bb=box(w.q); });
    F.walls.forEach((w,i)=>{ const pts=samples(w); let c=0; for(const p of pts) for(let j=F.walls.length-1;j>i;j--){ const v=F.walls[j],B=v.bb; if(v.d-w.d>.3&&p[0]>B[0]&&p[0]<B[1]&&p[1]>B[2]&&p[1]<B[3]&&inside(p,v.q)){ c++; break; } } w.behind=pts.length>0&&c/pts.length>=.5; });
    let a=0,b=0; for(const w of F.walls.slice().sort((x,y)=>y.A-x.A)){ w.no=F.no+'-벽'+(++a); }
    for(const o of F.walls.flatMap(w=>w.ops).sort((x,y)=>Math.round((box(x.q)[2]-box(y.q)[2])/1.2)||box(x.q)[0]-box(y.q)[0])) o.no=F.no+'-'+(o.type==='구멍'?'구멍':o.type)+(++b);
    F.items=F.walls.flatMap(w=>[w,...w.ops]);
  });
  for(const F of faces) for(const x of F.items){ const B=box(x.q); x.bb=B; x.W=B[1]-B[0]; x.Hh=B[3]-B[2]; x.up=z1-z0-B[3]; x.tex=tex.get(x.type==='벽'?x.id:x.tid); }
  const ids=new Set(); for(const F of faces) for(const x of F.items){ let k=x.id,i=1; while(ids.has(k)) k=x.id+'~'+(++i); ids.add(k); x.key=k; }
  const A=walls.reduce((s,w)=>s+w.A,0);
  return {name,gid:node.getAttributeNS('http://www.opengis.net/gml/3.2','id')||node.getAttributeNS('http://www.opengis.net/gml','id')||'',lod,bad,lost,drop,over,walls,faces,z0,z1,A,hash:print1(walls)};
}
function print1(walls){ // 벽·창의 좌표까지 넣은 지문: 모델이 조금이라도 바뀌면 예전 확정을 쓰지 않는다
  let a=2166136261,b=5381; const put=v=>{ const t=String(v); for(let i=0;i<t.length;i++){ a=Math.imul(a^t.charCodeAt(i),16777619); b=(Math.imul(b,33)+t.charCodeAt(i))|0; } };
  for(const w of walls) for(const x of [w,...w.ops]){ put(x.key+x.type); for(const p of x.P) for(const v of p) put(Math.round(v*1000)+','); }
  return (a>>>0).toString(36)+(b>>>0).toString(36);
}
const box=q=>{ let a=1/0,b=-1/0,c=1/0,d=-1/0; for(const p of q){ a=Math.min(a,p[0]); b=Math.max(b,p[0]); c=Math.min(c,p[1]); d=Math.max(d,p[1]); } return [a,b,c,d]; };
function samples(w){ const [a,b,c,d]=w.bb,r=[]; for(let i=0;i<5;i++) for(let j=0;j<5;j++){ const p=[a+(b-a)*(i+.5)/5,c+(d-c)*(j+.5)/5]; if(inside(p,w.q)) r.push(p); } return r; }

/* ---------- 합계: 벽과 그 창이 모두 정해진 것만 ---------- */
function totals(walls,st,minA){
  const T={all:0,open:0,gross:0,ded:0,net:0,skip:0,ex:0,wait:0,field:0,nWall:0,nOpen:0,left:0,n:0,keep:0};
  for(const w of walls){
    const s=(st[w.key]||{}).s; T.all+=w.A; T.n+=1;
    if(s==='no'){ T.ex+=w.A; continue; }                 // 벽이 아님 → 그 창도 볼 필요 없음
    if(!s) T.left++; let ok=s==='ok', f=s==='field', d=0, k=0, m=0;
    for(const o of w.ops){ const q=(st[o.key]||{}).s; T.n++; T.open+=o.A; if(!q){ T.left++; ok=false; } else if(q==='field'){ ok=false; f=true; } else if(q==='ok'){ if(o.A<minA) k+=o.A; else { d+=o.A; m++; } } }
    if(ok){ T.gross+=w.A; T.ded+=d; T.keep+=k; T.nWall++; T.nOpen+=m; } else { T.wait+=w.A; if(f) T.field+=w.A; }
  }
  T.net=T.gross-T.ded; const base=T.all-T.ex; T.ratio=base>0?T.wait/base:0; return T;
}

/* ---------- 상태 ---------- */
let B=null, F=null, st={}, adds=[], drawing=false, sel=new Set(), files=[], imgs=new Map(), zoom=1, URLS=new Map(), drawNo=0;
const LS=()=> 'lab-takeoff:'+B.gid+':'+B.name+':'+B.hash;
function save(){ try{ localStorage.setItem(LS(),JSON.stringify({st,adds,seen:B.faces.filter(f=>f.seen).map(f=>f.no),who:$('#who').value,src:$('#src').value,minA:$('#minA').value})); }catch(e){ say('이 브라우저에 저장하지 못했습니다. 닫기 전에 물량표를 저장하세요.'); } }
const say=t=>{ $('#msg').textContent=t||''; }, SN={ok:'확정',field:'현장 확인',no:'아님'};
const minA=()=>{ const v=parseFloat($('#minA').value); return v>0?v:0; };
function note(x){ const n=[]; if(x.type==='벽'){ if(x.behind) n.push('앞에 다른 벽'); if(Math.abs(x.N[2])>.3) n.push('기울어진 면'); if(x.skew) n.push('비스듬한 면'); if(x.ops.length) n.push('창·구멍 '+x.ops.length); } else { if(x.mine) n.push('직접 그림'); if(x.over) n.push('다른 창과 겹침'); if(x.type==='구멍') n.push('창 정보 없음'); } return n.join(' · '); }

function openText(text,label){
  let L; try{ L=parse(text); }catch(e){ $('#work').hidden=true; say((label?label+': ':'')+e.message); return false; }
  say(''); if(L.length>1){ $('#pick').hidden=false; listItems(L.map(b=>({name:b.name,go:()=>show(b)})),'파일 안의 건물 '); }
  show(L[0]); return true;
}
function show(b){
  B=b; st={}; adds=[]; pen(false); sel.clear(); zoom=1; for(const u of URLS.values()) u.then(i=>i&&URL.revokeObjectURL(i.src)); URLS=new Map();
  let s={}; try{ s=JSON.parse(localStorage.getItem(LS())||'{}'); }catch(e){}
  for(const f of b.faces){ f.seen=(s.seen||[]).includes(f.no); for(const w of f.walls) w.ops=w.ops.filter(o=>!o.mine); f.items=f.walls.flatMap(w=>[w,...w.ops]); }
  for(const a of Array.isArray(s.adds)?s.adds:[]) put(a);
  const ok=new Set(b.faces.flatMap(f=>f.items.map(x=>x.key))); for(const k in s.st||{}) if(ok.has(k)&&SN[s.st[k].s]) st[k]=s.st[k];
  $('#who').value=s.who||''; $('#src').value=s.src||''; $('#minA').value=s.minA||0;
  $('#name').textContent=b.name; $('#work').hidden=false;
  const w=[]; const no=b.walls.reduce((n,x)=>n+x.ops.length,0);
  if(!no) w.push('이 모델에는 창 정보가 없습니다. 벽 넓이만 나오며 창을 뺀 면적은 계산할 수 없습니다.');
  if(b.drop) w.push('더 단순한 단계(LOD)로만 있는 벽 '+b.drop+'면을 뺐습니다. 벽이 빠졌을 수 있어 확정 등급을 주지 않습니다.'); if(b.over) w.push('서로 겹친 창 '+b.over+'개가 있습니다. 둘 다 확정하면 두 번 빠지니 표의 “다른 창과 겹침”을 보고 하나만 정하세요.');
  if(b.lost) w.push('벽과 이어지지 않은 창·문 '+b.lost+'개는 후보에 넣지 못했습니다.'); if(b.bad) w.push('좌표가 잘못된 면 '+b.bad+'개를 건너뛰었습니다.');
  $('#phL').hidden=!b.faces.some(f=>f.items.some(x=>x.tex&&findImg(x.tex.img)));
  w.push($('#phL').hidden?'외벽 사진이 없어 모델이 놓친 창을 찾을 수 없습니다. 사진 폴더까지 함께 열거나 현장 사진과 견주세요.':'모델이 놓친 창이 있을 수 있습니다. 사진과 견주어 빠진 창은 “빠진 창 그리기”로 넣으세요.');
  say(w.join('\n'));
  face(b.faces[0]); $('#sum').scrollIntoView({block:'start'});
}
/* 모델이 놓친 창: 사진을 보고 사각형으로 그려 넣는다. 벽 하나 안에 들어가고 다른 창과 겹치지 않아야 한다 */
function put(a){ // a = {f:입면번호, w:벽 key, k:key, r:[u0,u1,y0,y1]}
  const f=B.faces[a.f-1], w=f&&f.walls.find(w=>w.key===a.w), R=a.r; if(!w||!Array.isArray(R)||R.length!==4||!R.every(Number.isFinite)||!(R[1]>R[0]&&R[3]>R[2])) return null;
  const c=Math.abs(dot(w.N,f.N)); if(c<.2) return null;
  const n=f.items.filter(x=>x.mine).reduce((m,x)=>Math.max(m,+x.no.replace(/^.*추가/,'')),0)+1;
  const o={type:'창',mine:true,id:'직접 그림',key:a.k,no:f.no+'-추가'+n,A:(R[1]-R[0])*(R[3]-R[2])/c,wall:w,face:f,q:[[R[0],R[2]],[R[1],R[2]],[R[1],R[3]],[R[0],R[3]]],bb:R,W:R[1]-R[0],Hh:R[3]-R[2],up:B.z1-B.z0-R[3]};
  w.ops.push(o); f.items=f.walls.flatMap(w=>[w,...w.ops]); adds.push({f:a.f,w:a.w,k:a.k,r:R}); return o;
}
function addWin(R){
  const g=.02,E=[[R[0]+g,R[2]+g],[R[1]-g,R[2]+g],[R[1]-g,R[3]-g],[R[0]+g,R[3]-g],[(R[0]+R[1])/2,(R[2]+R[3])/2]];
  if((R[1]-R[0])*(R[3]-R[2])<.05) return say('너무 작습니다. 창 테두리를 따라 끌어 주세요.');
  const w=F.walls.slice().reverse().find(w=>E.every(p=>inside(p,w.q))); // 앞에 있는 벽부터
  if(!w) return say('벽 하나 안에 들어가게 그려 주세요.');
  if(w.ops.some(o=>o.bb[0]<R[1]-g&&o.bb[1]>R[0]+g&&o.bb[2]<R[3]-g&&o.bb[3]>R[2]+g)) return say('이미 있는 창과 겹칩니다. 있는 창이 틀렸으면 먼저 “아님”으로 정하고, 겹치지 않는 곳만 그려 주세요.');
  const o=put({f:F.no,w:w.key,k:'add-'+Date.now().toString(36)+'-'+adds.length,r:R.map(v=>+v.toFixed(3))}); if(!o) return say('이 벽은 입면과 거의 직각이라 그릴 수 없습니다.');
  st[o.key]={s:'ok',how:'직접 그림',t:new Date().toISOString()}; say(''); save(); redraw(); paint();
}
function erase(o){ o.wall.ops.splice(o.wall.ops.indexOf(o),1); o.face.items=o.face.items.filter(x=>x!==o); adds=adds.filter(a=>a.k!==o.key); delete st[o.key]; }
function pen(v){ drawing=v; $('#bPen').setAttribute('aria-pressed',v); $('#stage').classList.toggle('pen',v); }
function redraw(){ const n=svgOf(F); S.replaceWith(n); S=n; drag(S); }
function face(f){ F=f; sel.clear(); zoom=1; tabs(); draw(); paint(); }
function tabs(){
  const t=$('#tabs'); t.textContent='';
  for(const f of B.faces){ const b=el('button'); b.setAttribute('role','tab'); b.setAttribute('aria-selected',f===F); const T=totals(f.walls,st,minA());
    b.append(`${f.no}. ${f.name} `,el('small','',`${Math.round(T.all)}㎡ · ${T.left?'남음 '+T.left:'다 봄'}`)); b.onclick=()=>face(f); t.append(b); }
}
const dpath=(q,u0)=>'M'+q.map(p=>(p[0]-u0).toFixed(3)+' '+p[1].toFixed(3)).join('L')+'Z';
function svgOf(f,rep){
  const s=sv('svg',{viewBox:`-1 -1 ${f.w+2} ${f.h+2}`,role:'img','aria-label':f.name+' 입면'});
  for(const w of f.walls) for(const x of [w,...w.ops]){
    const p=sv('path',{d:dpath(x.q,f.u0)+(x===w?w.qh.map(h=>dpath(h,f.u0)).join(''):'')}); p._x=x; if(!rep) p.append(Object.assign(sv('title',{}),{textContent:`${x.no} ${f2(x.A)}㎡ ${note(x)}`})); cls(p,rep); s.append(p);
  }
  return s;
}
function cls(p,rep){ const x=p._x,s=(st[x.key]||{}).s; p.setAttribute('class','it'+(x.type==='벽'?'':' o')+(x.type==='구멍'?' h':'')+(s?' '+s:' cand')+(!rep&&sel.has(x)?' sel':'')); }
let S=null;
function draw(){
  const stg=$('#stage'); if(S) S.remove(); S=svgOf(F); stg.append(S); fit(); drag(S); photo();
}
function fit(){ const c=$('#scroll'), h=Math.min(innerHeight*.62,640), k0=Math.min((c.clientWidth-20)/(F.w+2),(h-20)/(F.h+2)), k=k0*zoom; c.style.height=Math.min(h,k0*(F.h+2)+22)+'px'; $('#stage').style.width=k*(F.w+2)+'px'; $('#stage').style.height=k*(F.h+2)+'px'; }
function drag(s){
  let a=null,r=null; const pt=e=>{ const m=s.getScreenCTM().inverse(); return [e.clientX*m.a+m.e,e.clientY*m.d+m.f]; };
  s.addEventListener('pointerdown',e=>{ if(e.button||e.pointerType==='touch'&&!drawing) return; a={p:pt(e),x:e.clientX,y:e.clientY}; });
  s.addEventListener('pointermove',e=>{ if(!a) return; if(!r){ if(Math.hypot(e.clientX-a.x,e.clientY-a.y)<5) return; r=sv('rect',{class:'rub'}); s.append(r); s.setPointerCapture(e.pointerId); }
    const q=pt(e); r.setAttribute('x',Math.min(q[0],a.p[0])); r.setAttribute('y',Math.min(q[1],a.p[1])); r.setAttribute('width',Math.abs(q[0]-a.p[0])); r.setAttribute('height',Math.abs(q[1]-a.p[1])); });
  let moved=false;
  s.addEventListener('pointerup',e=>{ if(r){ const q=pt(e); if(drawing){ const R=[Math.min(q[0],a.p[0])+F.u0,Math.max(q[0],a.p[0])+F.u0,Math.min(q[1],a.p[1]),Math.max(q[1],a.p[1])]; r.remove(); r=a=null; moved=true; setTimeout(()=>moved=false,0); addWin(R); return; } const x0=Math.min(q[0],a.p[0])+F.u0,x1=Math.max(q[0],a.p[0])+F.u0,y0=Math.min(q[1],a.p[1]),y1=Math.max(q[1],a.p[1]);
      for(const x of F.items){ const m=x.bb; if((x.type!=='벽'||e.shiftKey)&&m[0]>=x0&&m[1]<=x1&&m[2]>=y0&&m[3]<=y1) sel.add(x); } r.remove(); r=null; moved=true; setTimeout(()=>moved=false,0); paint(); } a=null; });
  s.addEventListener('pointercancel',()=>{ if(r) r.remove(); r=a=null; });
  s.addEventListener('click',e=>{ if(moved||drawing) return; const x=e.target._x||(e.target.parentNode||{})._x; if(!x){ sel.clear(); paint(); return; } sel.has(x)?sel.delete(x):sel.add(x); paint(); });
}
function paint(){ // 상태가 바뀐 뒤 화면 전부 맞추기
  const T=totals(B.walls,st,minA()), who=$('#who').value.trim();
  const nums=$('#nums'); nums.textContent=''; const add=(k,v,s,c)=>{ const d=el('div',c); d.append(el('dt','',k)); const x=el('dd','',v); x.append(el('small','',' '+s)); d.append(x); nums.append(d); };
  add('확정 순면적',f2(T.net),'㎡','key'); add('확정한 벽',f2(T.gross),`㎡ · ${T.nWall}면`); add('뺀 창·문',f2(T.ded),`㎡ · ${T.nOpen}개`); add('아직 못 넣은 벽',f2(T.wait),`㎡ · ${Math.round(T.ratio*100)}%`); add('모델의 벽 전체',f2(T.all),'㎡');
  const g=$('#grade'), G=grade(T,who); g.textContent=G.t; g.className=G.done?'done':'';
  $('#prog i').style.width=(T.n?100*(1-T.left/T.n):0)+'%'; $('#progT').textContent=`${T.n.toLocaleString()}개 중 ${(T.n-T.left).toLocaleString()}개 정함`+(T.keep?` · 작은 창 ${f2(T.keep)}㎡는 빼지 않음`:'');
  if(S) for(const p of S.querySelectorAll('.it')) cls(p);
  tabs();
  const a=[...sel]; $('#selT').textContent=!a.length?'고른 항목 없음':a.length===1?`${a[0].no} · ${f2(a[0].A)}㎡`:`${a.length}개 고름 · ${f2(a.reduce((s,x)=>s+x.A,0))}㎡`;
  $('#selD').textContent=a.length===1?[a[0].type+' '+f2(a[0].W)+' × '+f2(a[0].Hh)+' m',note(a[0])].filter(Boolean).join(' · '):a.length?`벽 ${a.filter(x=>x.type==='벽').length} · 창·문·구멍 ${a.filter(x=>x.type!=='벽').length}`:'입면이나 아래 표에서 고르세요.';
  document.querySelectorAll('.acts [data-s]').forEach(b=>b.disabled=!a.length);
  document.querySelectorAll('#quick button').forEach(b=>b.disabled=!quick(b.dataset.q).length);
  $('#tblT').textContent=`${F.no}. ${F.name} 항목 ${F.items.length}개`;
  const R=$('#rows'); R.textContent=''; const fr=document.createDocumentFragment();
  for(const x of F.items.slice(0,3000)){ const r=el('tr',sel.has(x)?'sel':''); const c=el('td'); c.append(el('button','',x.no)); r.append(c);
    for(const v of [x.type,f2(x.W),f2(x.Hh),f2(x.up),f2(x.A),note(x),SN[(st[x.key]||{}).s]||'후보']) r.append(el('td','',v));
    r.onclick=()=>{ sel.has(x)?sel.delete(x):sel.add(x); paint(); }; fr.append(r); }
  R.append(fr); if(F.items.length>3000) R.append(el('tr','',''),Object.assign(el('tr'),{innerHTML:'<td colspan="8">표는 3,000개까지만 보입니다. 나머지는 입면에서 고르세요.</td>'}));
}
function grade(T,who){
  if(B.drop) return {t:'C · 초안 (일부 벽이 빠진 모델)'};
  if(!T.left&&T.nWall&&T.ratio<=.2) return who?{t:'D · 사람이 확인한 범위 확정',done:true}:{t:'C · 초안 (확인한 사람을 적으면 확정)'};
  if(!T.left&&T.ratio>.2) return {t:'C · 초안 (현장 확인이 20%를 넘어 확정 불가)'};
  return {t:'C · 초안 (확인 중)'};
}
function quick(q){ const s=x=>(st[x.key]||{}).s, live=x=>x.type==='벽'||s(x.wall)!=='no';
  return F.items.filter(x=>live(x)&&(q==='field'?s(x)==='field':!s(x)&&(q==='win'?x.type==='창'||x.type==='문':q==='wall'?x.type==='벽'&&!x.behind:q==='behind'?x.behind:x.type==='구멍'))); }
function mark(s){ const t=new Date().toISOString(), how=sel.size>1?'묶음':'하나씩'; for(const x of sel) if(s) st[x.key]={s,how,t}; else if(x.mine) erase(x); else delete st[x.key]; const e=!s&&[...sel].some(x=>x.mine); sel.clear(); save(); if(e) redraw(); paint(); }

/* ---------- 외벽 사진: 텍스처 좌표 → 입면 위치 (아핀) ---------- */
function findImg(u){ const p=decodeURIComponent(u).replace(/\\/g,'/').split('/').slice(-2).join('/').toLowerCase(); return imgs.get(p); }
function load(f){ if(!URLS.has(f)) URLS.set(f,new Promise(r=>{ const i=new Image(); i.onload=()=>r(i); i.onerror=()=>r(null); i.src=URL.createObjectURL(f); })); return URLS.get(f); }
function affine(src,dst){ // 최소제곱: src(사진 px) → dst(캔버스 px)
  const mx=mean(src),my=mean(dst); let a=0,b=0,c=0,e=0,f=0,g=0,h=0; src.forEach((p,i)=>{ const x=p[0]-mx[0],y=p[1]-mx[1],u=dst[i][0]-my[0],v=dst[i][1]-my[1]; a+=x*x; b+=x*y; c+=y*y; e+=x*u; f+=y*u; g+=x*v; h+=y*v; });
  const D=a*c-b*b; if(Math.abs(D)<1e-6*(a+c)*(a+c)||!D) return null; const A=(e*c-f*b)/D,C=(f*a-e*b)/D,Bb=(g*c-h*b)/D,Dd=(h*a-g*b)/D; return [A,Bb,C,Dd,my[0]-A*mx[0]-C*mx[1],my[1]-Bb*mx[0]-Dd*mx[1]];
}
async function photo(){
  const no=++drawNo, c=$('#cv'), f=F, R=Math.min(30,6000/(f.w+2),6000/(f.h+2)); c.width=Math.ceil((f.w+2)*R); c.height=Math.ceil((f.h+2)*R);
  if($('#phL').hidden||!$('#ph').checked) return; const g=c.getContext('2d'); let miss=0, hit=0;
  for(const x of f.items){
    const fi=x.tex&&findImg(x.tex.img); if(!fi) continue; const im=await load(fi); if(no!==drawNo) return; if(!im){ miss++; continue; }
    const n=x.type==='벽'?x.P.length:x.tex.uv.length/2-1; const q=x.q.map(p=>[(p[0]-f.u0+1)*R,(p[1]+1)*R]); if(x.type!=='벽'&&x.q.length!==n||x.tex.uv.length/2<x.q.length) continue;
    const M=affine(q.map((_,i)=>[x.tex.uv[2*i]*im.width,(1-x.tex.uv[2*i+1])*im.height]),q); if(!M) continue;
    g.save(); g.beginPath(); for(const r of [q,...(x.qh||[]).map(h=>h.map(p=>[(p[0]-f.u0+1)*R,(p[1]+1)*R]))]){ r.forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1])); g.closePath(); } g.clip('evenodd'); g.setTransform(...M); g.drawImage(im,0,0); g.restore(); hit++;
  }
  if(hit&&!f.seen){ f.seen=true; save(); }
  if(miss) say('읽지 못한 외벽 사진이 있습니다 ('+miss+'면).');
}

/* ---------- 내보내기 ---------- */
const seenT=()=>`${B.faces.length}개 중 ${B.faces.filter(f=>f.seen).length}개`;
const today=()=>{ const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
function csv(){
  const T=totals(B.walls,st,minA()), q=v=>{ v=typeof v==='number'?String(+v.toFixed(3)):String(v??''); v=v.replace(/[\u0000-\u001f]+/g,' '); if(/^\s*[=+\-@]/.test(v)&&isNaN(v)) v="'"+v; return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
  const L=[['건물',B.name],['등급',grade(T,$('#who').value.trim()).t],['확인한 사람',$('#who').value.trim()||'(미기재)'],['저장한 날',today()],['모델 자료 날짜',$('#src').value||'(미기재)'],['빼지 않은 창 기준(㎡ 미만)',minA()],['외벽 사진을 띄워 본 입면',seenT()],['직접 그린 창(개)',adds.length],[],
    ['확정 순면적(㎡)',T.net],['확정한 벽(㎡)',T.gross],['뺀 창·문(㎡)',T.ded],['아직 못 넣은 벽(㎡)',T.wait],['아님으로 정한 벽(㎡)',T.ex],['모델의 벽 전체(㎡)',T.all],['안내','드론 모델 기반 참고 물량 · 실측/준공도면 아님'],[],
    ['입면','방위(°)','항목','종류','속한 벽','폭(m)','높이(m)','바닥에서(m)','넓이(㎡)','참고','상태','정한 방법','정한 때','합계 반영(㎡)','모델 ID']];
  for(const f of B.faces) for(const w of f.walls){ const T1=totals([w],st,minA()), inc=T1.nWall===1; for(const x of [w,...w.ops]){ const s=st[x.key]||{};
    L.push([f.no+'. '+f.name,f.az,x.no,x.type,x===w?'':w.no,x.W,x.Hh,x.up,x.A,note(x),SN[s.s]||'후보',s.how||'',s.t||'',!inc?0:x===w?w.A:s.s==='ok'&&x.A>=minA()?-x.A:0,x.id]); } }
  return '\ufeff'+L.map(r=>r.map(q).join(',')).join('\r\n');
}
function down(t,n){ const a=el('a'); a.href=URL.createObjectURL(new Blob([t],{type:'text/csv;charset=utf-8'})); a.download=n; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2000); }
function report(){
  const r=$('#report'); r.textContent=''; const T=totals(B.walls,st,minA()), tab=(h,rows)=>{ const t=el('table'),a=el('tr'); h.forEach(x=>a.append(el('th','',x))); t.append(a); rows.forEach(w=>{ const b=el('tr'); w.forEach(x=>b.append(el('td','',x))); t.append(b); }); return t; };
  r.append(el('h1','','외벽 물량 확인서'),tab(['건물','등급','확인한 사람','작성일','모델 자료 날짜'],[[B.name,grade(T,$('#who').value.trim()).t,$('#who').value.trim()||'미기재',today(),$('#src').value||'미기재']]),
    el('h2','','합계'),tab(['확정 순면적','확정한 벽','뺀 창·문','아직 못 넣은 벽','아님으로 정한 벽'],[[T.net,T.gross,T.ded,T.wait,T.ex].map(v=>f2(v)+' ㎡')]),
    el('h2','','방향별'),tab(['입면','확정 벽','뺀 창·문','순면적','못 넣은 벽'],B.faces.map(f=>{ const t=totals(f.walls,st,minA()); return [f.no+'. '+f.name,...[t.gross,t.ded,t.net,t.wait].map(f2)]; })),
    el('p','',`외벽 사진을 띄워 본 입면: ${seenT()}. 띄우지 않은 입면에는 모델이 놓친 창이 있을 수 있습니다. ${adds.length?'직접 그려 넣은 창 '+adds.length+'개가 있습니다. ':''}${minA()?minA()+'㎡보다 작은 창은 빼지 않았습니다. ':''}드론 모델로 만든 참고 물량입니다. 실측이나 준공도면이 아니며 균열·재료 성능·안전을 판단하지 않습니다. 창틀, 난간, 발코니 안쪽, 할증은 넣지 않았습니다. 주황색은 아직 정하지 않았거나 현장 확인이 필요한 곳입니다.`));
  for(const f of B.faces){ if(totals(f.walls,st,0).all<1) continue; const s=el('section'); s.append(el('h2','',`${f.no}. ${f.name} · 폭 ${f2(f.w)} m`),svgOf(f,true)); r.append(s); }
}

/* ---------- 열기 ---------- */
function listItems(L,head){ files=L; const show=()=>{ const q=$('#q').value.trim().toLowerCase(), m=files.filter(x=>x.name.toLowerCase().includes(q)), u=$('#files'); u.textContent=''; $('#pickN').textContent=(head||'')+m.length.toLocaleString()+'개'+(m.length>200?' 중 200개 표시':''); m.slice(0,200).forEach(x=>{ const b=el('button','',x.name); b.onclick=x.go; const l=el('li'); l.append(b); u.append(l); }); }; $('#q').value=''; $('#q').oninput=show; show(); }
async function take(list){
  const G=[]; imgs=new Map(); for(const f of list){ const p=(f._p||f.webkitRelativePath||f.name).replace(/\\/g,'/'); if(/\.(gml|xml)$/i.test(p)) G.push(f); else if(/\.(jpe?g|png|webp)$/i.test(p)) imgs.set(p.split('/').slice(-2).join('/').toLowerCase(),f); }
  if(!G.length){ say('GML 파일을 찾지 못했습니다.'); return; }
  const go=async f=>{ if(f.size>150e6){ say('150 MB가 넘는 파일은 열 수 없습니다.'); return; } say(f.name+' 읽는 중…'); await new Promise(r=>setTimeout(r,30)); openText(await f.text(),f.name); };
  G.sort((a,b)=>a.name.localeCompare(b.name,'ko')); $('#pick').hidden=G.length<2; if(G.length>1){ listItems(G.map(f=>({name:f.name.replace(/\.(gml|xml)$/i,''),go:()=>go(f)}))); say('건물을 고르세요.'); } else await go(G[0]);
}
$('#bDir').onclick=()=>$('#fDir').click(); $('#bFile').onclick=()=>$('#fFile').click();
for(const i of ['#fDir','#fFile']) $(i).onchange=e=>{ take([...e.target.files]); e.target.value=''; };
$('#bSample').onclick=async()=>{ try{ const r=await fetch('sample.gml'); if(!r.ok) throw 0; imgs=new Map(); $('#pick').hidden=true; openText(await r.text(),'예시'); }catch(e){ say('예시 파일을 불러오지 못했습니다.'); } };
document.querySelectorAll('.acts [data-s]').forEach(b=>b.onclick=()=>mark(b.dataset.s));
document.querySelectorAll('#quick button').forEach(b=>b.onclick=()=>{ sel=new Set(quick(b.dataset.q)); paint(); });
$('#zIn').onclick=()=>{ zoom=Math.min(12,zoom*1.5); fit(); }; $('#zOut').onclick=()=>{ zoom=Math.max(1,zoom/1.5); fit(); }; $('#zFit').onclick=()=>{ zoom=1; fit(); };
$('#ph').onchange=photo; $('#bPen').onclick=()=>pen(!drawing); addEventListener('keydown',e=>{ if(e.key==='Escape') pen(false); }); addEventListener('resize',()=>B&&fit());
for(const i of ['#who','#src','#minA']) $(i).oninput=()=>{ save(); paint(); };
$('#bCsv').onclick=()=>down(csv(),B.name.replace(/[\\/:*?"<>|]/g,'_')+'_외벽물량_'+today()+'.csv');
addEventListener('beforeprint',()=>B&&report()); $('#bPrint').onclick=()=>print();
window.__TKO={parse,totals,csv,report,mark,show,get adds(){return adds},get B(){return B},get st(){return st},get sel(){return sel}};
})();
