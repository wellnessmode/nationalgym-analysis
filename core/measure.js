/* ═══════════════════════════════════════════════════════════════════════════
 * NationalGym 측정 코어 (NGM) — 측정 수학의 단일 출처
 *
 * 순수 함수만 둔다(DOM·전역 상태·시간 의존 없음). 브라우저에서는 window.NGM,
 * Node에서는 require('./core/measure.js') 로 같은 코드를 쓴다.
 * motion-beta.html 에는 tools/build.js 가 이 파일을 그대로 인라인한다(직접 수정 금지).
 *
 * 좌표 규약
 *  - 입력 랜드마크: MediaPipe 정규화 좌표(x는 프레임 폭, y는 높이로 나눈 값, 원점 좌상단, y 아래로 증가).
 *    저장 사진·랜드마크는 항상 '비미러 원본'.
 *  - 모든 각도는 픽셀 비례(등방) 공간에서 계산한다. 정규화 좌표 그대로 각도를 내면 프레임 비율만큼 찌그러진다.
 *  - roll(°): 영상 안에서 '중력 반대 방향(위)'이 화면 위쪽에서 시계 방향으로 기운 각.
 *    지표 계산 전에 랜드마크를 -roll 만큼 돌려 중력 기준으로 맞춘다.
 *  - 좌/우는 항상 피검자 기준(해부학적). 화면 좌우와 무관하다.
 * ═══════════════════════════════════════════════════════════════════════════ */
(function(root){
'use strict';
const D=180/Math.PI;
const NGM={VERSION:'1.0.0'};

// ───────────────────────── 0. 상수 ─────────────────────────
const VIS=0.4;            // 관절을 '보인다'고 인정하는 가시성 하한 (한 곳에서만 정의)
const LR_PAIRS=[[1,4],[2,5],[3,6],[7,8],[9,10],[11,12],[13,14],[15,16],[17,18],[19,20],[21,22],[23,24],[25,26],[27,28],[29,30],[31,32]];
// 검사별 촬영 방향 — 좌우 라벨 검증과 지표 선택의 기준
const VIEW={ant:'front',sku:'front',sku_r:'front',sls_l:'front',sls_r:'front',
  lat:'side',ohs_l:'side',trunk_l:'side',sq30:'side',
  post:'back',sh_flex_l:'back',sh_flex_r:'back',ohs_b:'back',trunk_b:'back',
  slr_l:'supine',slr_r:'supine'};
NGM.VIS=VIS; NGM.VIEW=VIEW; NGM.LR_PAIRS=LR_PAIRS;
NGM.viewOf=tid=>VIEW[tid]||'';

// ───────────────────────── 1. 수치 유틸 ─────────────────────────
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function med(a){ const s=a.filter(v=>v!=null&&isFinite(v)).sort((x,y)=>x-y); if(!s.length)return null; const m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; }
function quantile(a,q){ const s=a.filter(v=>v!=null&&isFinite(v)).sort((x,y)=>x-y); if(!s.length)return null; const i=(s.length-1)*q, lo=Math.floor(i), hi=Math.ceil(i); return s[lo]+(s[hi]-s[lo])*(i-lo); }
function mean(a){ const s=a.filter(v=>v!=null&&isFinite(v)); return s.length?s.reduce((x,y)=>x+y,0)/s.length:null; }
function sd(a){ const s=a.filter(v=>v!=null&&isFinite(v)); if(s.length<2)return null; const m=mean(s); return Math.sqrt(s.reduce((x,y)=>x+(y-m)*(y-m),0)/(s.length-1)); }
function movMed(a,k){ const h=k>>1; return a.map((v,i)=>{ if(v==null)return null; return med(a.slice(Math.max(0,i-h),Math.min(a.length,i+h+1))); }); }
NGM.util={clamp,med,quantile,mean,sd,movMed};

// ───────────────────────── 2. 기하 ─────────────────────────
// 정규화 랜드마크 → 중력 기준 픽셀 좌표. roll(°)만큼 반대로 돌린다(이미지 중심 기준).
function toPx(lm,W,H,roll){
  const th=(roll||0)/D, c=Math.cos(th), s=Math.sin(th), cx=W/2, cy=H/2;
  return lm.map(p=>{ if(!p)return null; const dx=p.x*W-cx, dy=p.y*H-cy;
    return {x:cx+dx*c+dy*s, y:cy-dx*s+dy*c, v:(typeof p.visibility==='number'?p.visibility:1)}; });
}
// 동작 타임라인용: 높이를 1로 둔 등방 좌표 (x에 프레임 가로/세로 비를 곱함)
function toIso(lm,aspect,roll){ return toPx(lm,aspect||1,1,roll); }
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function between(ax,ay,bx,by){ const m=Math.hypot(ax,ay)*Math.hypot(bx,by); if(!m)return null; return Math.acos(clamp((ax*bx+ay*by)/m,-1,1))*D; }
// 꼭짓점 B에서 BA와 BC 사이각 (0~180)
function angle3(A,B,C){ return between(A.x-B.x,A.y-B.y,C.x-B.x,C.y-B.y); }
// A→B 벡터가 '위쪽 수직'에서 벗어난 각 (0=똑바로 위, 90=수평, 180=똑바로 아래)
function fromUp(A,B){ const d=dist(A,B); if(!d)return null; return Math.acos(clamp(-(B.y-A.y)/d,-1,1))*D; }
// 좌/우 두 점의 수평 대비 기울기. 양수 = 오른쪽(R)이 더 높음
function tiltLR(L,Rr){ const dx=Math.abs(L.x-Rr.x), dy=L.y-Rr.y; return dx>1e-9?Math.atan2(dy,dx)*D:0; }
NGM.geom={toPx,toIso,between,angle3,fromUp,tiltLR,mid,dist};

function swapLR(lm){ const o=lm.slice(); for(const [a,b] of LR_PAIRS){ const t=o[a]; o[a]=o[b]; o[b]=t; } return o; }
NGM.swapLR=swapLR;
// 검사가 기대하는 방향(정면/후면)과 모델의 좌우 라벨이 어긋나면 좌우를 교환한다.
// 비미러 원본에서 정면은 피검자의 왼쪽이 화면 오른쪽, 후면은 화면 왼쪽에 온다.
// 모델이 등을 앞으로 보거나 그 반대로 볼 때 좌우가 통째로 뒤바뀌는 것을 바로잡는다.
NGM.normalizeView=function(lm,tid){
  const view=VIEW[tid]; if(!lm||(view!=='front'&&view!=='back'))return {lm,swapped:false};
  const g=i=>lm[i]&&(typeof lm[i].visibility!=='number'||lm[i].visibility>=VIS)?lm[i]:null;
  let d=0,n=0;
  [[11,12],[23,24]].forEach(([l,r])=>{ const L=g(l),Rr=g(r); if(L&&Rr){ d+=L.x-Rr.x; n++; } });
  if(!n)return {lm,swapped:false};
  d/=n; const want=view==='front'?1:-1;
  if(d*want<-0.02)return {lm:swapLR(lm),swapped:true};
  return {lm,swapped:false};
};

// 내부 접근자들 (P = toPx/toIso 결과)
const okP=(P,i,t)=>P[i]&&P[i].v>=(t===undefined?VIS:t);
const has=(P,...ids)=>ids.every(i=>okP(P,i));
// 좌우 한 쌍의 대표점: 측면 촬영에서 가려진 쪽은 모델 추정값이지만 항상 같이 써서
// '보였다 안 보였다'에 따라 기준점이 바뀌는 문제를 없앤다. 한쪽이라도 보여야 한다.
function pair(P,a,b){ const A=P[a],B=P[b]; const va=A&&A.v>=VIS, vb=B&&B.v>=VIS; if(!va&&!vb)return null;
  if(A&&B&&A.v>=0.05&&B.v>=0.05)return {x:(A.x+B.x)/2,y:(A.y+B.y)/2}; return va?A:B; }
function sideChain(P){ const s=ids=>ids.reduce((x,i)=>x+(P[i]?P[i].v:0),0); return s([11,23,25,27])>=s([12,24,26,28])?'L':'R'; }
const IDX={L:{sh:11,el:13,wr:15,hip:23,knee:25,ank:27,heel:29,toe:31,ear:7},R:{sh:12,el:14,wr:16,hip:24,knee:26,ank:28,heel:30,toe:32,ear:8}};

// 바라보는 방향: +1 = 화면 오른쪽(+x), -1 = 왼쪽, 0 = 판별 불가
function faceDir(P,scale){ const eps=(scale||1)*0.004;
  const ears=[P[7],P[8]].filter(p=>p&&p.v>=0.3), nose=okP(P,0,0.3)?P[0]:null;
  if(nose&&ears.length){ const d=nose.x-ears.reduce((s,p)=>s+p.x,0)/ears.length; if(Math.abs(d)>eps)return Math.sign(d); }
  for(const [t,h] of [[31,29],[32,30],[31,27],[32,28]]){ if(has(P,t,h)){ const d=P[t].x-P[h].x; if(Math.abs(d)>eps)return Math.sign(d); } }
  return 0;
}
// 어깨 외전(옆으로 들기): 몸통 축(어깨 중점→골반 중점) 대비 위팔(어깨→팔꿈치) 각. 0=내림, 180=머리 위.
// 화면 수직이 아니라 몸통 기준이라 몸통을 옆으로 기울여 보상해도 값이 부풀지 않는다.
// 몸통 축은 좌우 쌍의 중점끼리 잇는다. 한 관절의 가시성이 기준(0.4) 위아래로 오르내릴 때마다
// '중점 축 ↔ 같은 쪽 어깨-골반 축'으로 정의가 바뀌면 같은 자세에서 값이 6° 안팎 튄다(어깨가 골반보다 넓어서).
const both=(P,a,b)=>P[a]&&P[b]&&P[a].v>=0.05&&P[b].v>=0.05&&(P[a].v>=VIS||P[b].v>=VIS);
function abduction(P,side){ const I=IDX[side]; if(!okP(P,I.sh))return null;
  const end=okP(P,I.el)?P[I.el]:(okP(P,I.wr)?P[I.wr]:null); if(!end)return null;
  let tx=0,ty=1;
  if(both(P,11,12)&&both(P,23,24)){ const ms=mid(P[11],P[12]), mh=mid(P[23],P[24]); tx=mh.x-ms.x; ty=mh.y-ms.y; }
  else if(okP(P,I.hip)){ tx=P[I.hip].x-P[I.sh].x; ty=P[I.hip].y-P[I.sh].y; }
  return between(end.x-P[I.sh].x,end.y-P[I.sh].y,tx,ty);
}
// 누워 다리 올리기: 몸통 축(골반→어깨) 대비 다리(골반→발목) 각. 일직선=0, 수직=90.
// 화면 기준이 아니라 몸통 기준이라 폰을 어느 쪽으로 눕혀도 같은 값이 나온다.
function legRaise(P,side){ const I=IDX[side], J=IDX[side==='L'?'R':'L']; if(!okP(P,I.hip))return null;
  const S=okP(P,I.sh)?P[I.sh]:(okP(P,J.sh)?P[J.sh]:null);
  const F=okP(P,I.ank)?P[I.ank]:(okP(P,I.knee)?P[I.knee]:null);
  if(!S||!F)return null; const a=between(F.x-P[I.hip].x,F.y-P[I.hip].y,S.x-P[I.hip].x,S.y-P[I.hip].y);
  return a==null?null:180-a;
}
// 몸통 방향(골반→어깨) 단위 벡터 — 누워 다리 올리기에서 '아직 누워 있는가'를 가리는 데 쓴다.
function trunkVec(P){ const sh=pair(P,11,12), hp=pair(P,23,24); if(!sh||!hp)return null; const d=dist(sh,hp); return d>0?{x:(sh.x-hp.x)/d,y:(sh.y-hp.y)/d}:null; }
NGM.trunkDir=function(lm,aspect){ return lm?trunkVec(toIso(lm,aspect||1,0)):null; };
NGM.SLR_TRUNK_DEV=25; // 몸통이 누운 방향에서 이만큼(°) 넘게 벗어나면 일어나 앉는 중으로 본다
// 영상에서의 다리 올리기 각: '그 순간의 몸통'이 아니라 '누워 있을 때의 몸통 방향(고정 축)' 대비로 잰다.
// 순간 몸통 기준이면 어깨만 12° 들어도 각도가 12° 부풀어 58°(주의)가 70°(정상)로 나온다.
function legRaiseAxis(P,side,ax){ const I=IDX[side]; if(!ax||!okP(P,I.hip))return null;
  const F=okP(P,I.ank)?P[I.ank]:(okP(P,I.knee)?P[I.knee]:null); if(!F)return null;
  const a=between(F.x-P[I.hip].x,F.y-P[I.hip].y,ax.x,ax.y); return a==null?null:180-a; }
// 녹화 중 실시간 정점 선택용: base = 지금까지의 몸통 방향 중앙값(단위 벡터)
NGM.slrRaise=function(lm,aspect,base){ if(!lm||!base)return null; const P=toIso(lm,aspect||1,0);
  const l=legRaiseAxis(P,'L',base), r=legRaiseAxis(P,'R',base); if(l==null&&r==null)return null; return Math.max(l==null?-1:l,r==null?-1:r); };
function kneeAngle(P,side){ const I=IDX[side]; return has(P,I.hip,I.knee,I.ank)?angle3(P[I.hip],P[I.knee],P[I.ank]):null; } // 180=폄
function trunkFlexOf(P){ const sh=pair(P,11,12), hp=pair(P,23,24); return sh&&hp?fromUp(hp,sh):null; }

// ───────────────────────── 3. 정지 사진 지표 ─────────────────────────
// lm: 정규화 랜드마크, W·H: 사진 크기, ctx:{tid, roll}
// 반환: {지표키: 값}. 숫자 아닌 품질 정보는 열거되지 않는 _q 에 둔다.
NGM.staticMetrics=function(lm,W,H,ctx){
  const m={}, q={}; Object.defineProperty(m,'_q',{value:q,enumerable:false});
  if(!lm||!W||!H)return m; ctx=ctx||{};
  const tid=ctx.tid||'';
  const nv=NGM.normalizeView(lm,tid); if(nv.swapped)q.lrSwapped=true;
  const P=toPx(nv.lm,W,H,ctx.roll||0);
  // ── 정면·후면: 좌우 높이와 몸통 기울기 ──
  if(has(P,11,12))m.shoulderTilt=tiltLR(P[11],P[12]);
  if(has(P,23,24))m.hipTilt=tiltLR(P[23],P[24]);
  if(has(P,11,12,23,24)){
    const ms=mid(P[11],P[12]), mh=mid(P[23],P[24]);
    const dirR=Math.sign(P[24].x-P[23].x)||Math.sign(P[12].x-P[11].x)||1; // 피검자 오른쪽이 화면에서 어느 쪽인가
    if(mh.y-ms.y>1e-6)m.spineAngle=Math.atan2((ms.x-mh.x)*dirR,mh.y-ms.y)*D; // 양수 = 상체가 피검자 오른쪽으로
  }
  // ── 측면: 귀-어깨, 어깨-골반 전후 관계 ──
  {
    const ear=pair(P,7,8), sh=pair(P,11,12), hp=pair(P,23,24), dir=faceDir(P,W);
    if(sh&&hp){ const torso=dist(sh,hp);
      if(torso>0&&P[11]&&P[12])q.sideYaw=Math.abs(P[11].x-P[12].x)/torso; // 0=정측면. 커질수록 몸이 돌아섬
      if(dir&&hp.y-sh.y>1e-6)m.trunkLeanLat=Math.atan2((sh.x-hp.x)*dir,hp.y-sh.y)*D; }
    if(ear&&sh&&dir&&sh.y-ear.y>1e-6)m.headOffsetAngle=Math.atan2((ear.x-sh.x)*dir,sh.y-ear.y)*D; // 양수 = 귀가 어깨보다 앞
    q.faceDir=dir;
  }
  // ── 전굴: 골반→어깨 선이 위쪽 수직에서 벗어난 각 (0~180, 접히지 않음) ──
  { const f=trunkFlexOf(P); if(f!=null)m.trunkFlex=f; }
  // ── 팔 옆으로 들기 ──
  { const l=abduction(P,'L'), r=abduction(P,'R'); if(l!=null)m.shoulderAbductionL=l; if(r!=null)m.shoulderAbductionR=r; }
  // ── 누워 다리 올리기: 올린 다리 = 양쪽 중 큰 각(누운 자세의 좌우 라벨 혼동 방어), 반대 다리 = 작은 각 ──
  if(tid==='slr_l'||tid==='slr_r'){
    const l=legRaise(P,'L'), r=legRaise(P,'R');
    if(l!=null||r!=null){ const up=Math.max(l==null?-1:l,r==null?-1:r);
      m[tid==='slr_l'?'slrAngleL':'slrAngleR']=up;
      if(l!=null&&r!=null)m.slrOpp=Math.min(l,r);
      const ks=(l!=null&&(r==null||l>=r))?'L':'R'; const k=kneeAngle(P,ks); if(k!=null)q.slrKnee=k; }
  }
  // ── 스쿼트 한 장(영상 없이 사진만 있을 때의 참고값) ──
  if(tid==='ohs_l'||tid==='sq30'){
    const s=sideChain(P), I=IDX[s], k=kneeAngle(P,s);
    if(k!=null)m.squatDepth=180-k;
    if(has(P,I.sh,I.hip,I.knee,I.ank)){ const tl=fromUp(P[I.hip],P[I.sh]), sl=fromUp(P[I.ank],P[I.knee]); if(tl!=null&&sl!=null)m.trunkShin=tl-sl; }
    const end=okP(P,I.wr)?P[I.wr]:(okP(P,I.el)?P[I.el]:null);
    if(end&&has(P,I.sh,I.hip)){ const a=between(end.x-P[I.sh].x,end.y-P[I.sh].y,P[I.hip].x-P[I.sh].x,P[I.hip].y-P[I.sh].y); if(a!=null)m.armDrop=a; }
  }
  return m;
};

// ───────────────────────── 4. 동작(영상 타임라인) 분석 ─────────────────────────
// 검사별 '동작 진행 정도' 스칼라 — 클수록 정점. P는 등방 좌표.
function progress(tid,P){
  switch(tid){
    case 'slr_l': case 'slr_r': { const a=legRaise(P,'L'), b=legRaise(P,'R'); if(a==null&&b==null)return null; return Math.max(a==null?-1:a,b==null?-1:b); }
    case 'sh_flex_l': return abduction(P,'L');
    case 'sh_flex_r': return abduction(P,'R');
    // 골반이 발목 쪽으로 내려갈수록 커짐. 발목이 안 보이는 프레임은 건너뛴다 —
    // 예전처럼 그 프레임만 '골반 높이'로 바꿔 넣으면 값의 척도가 달라 가짜 반복이 하나 더 세어진다.
    case 'ohs_l': case 'ohs_b': case 'sq30': { const h=pair(P,23,24), a=pair(P,27,28); return h&&a?(h.y-a.y):null; }
    case 'sku': case 'sku_r': case 'sls_l': case 'sls_r': { const h=pair(P,23,24); const ks=[25,26].filter(i=>okP(P,i)).map(i=>P[i].y); if(!h||!ks.length)return null; return h.y-Math.min(...ks); } // 든 무릎이 골반보다 높을수록 커짐
    case 'trunk_l': return trunkFlexOf(P);
  }
  return null;
}
const MIN_AMP={slr_l:12,slr_r:12,sh_flex_l:12,sh_flex_r:12,trunk_l:12,ohs_l:0.05,ohs_b:0.05,sq30:0.05,sku:0.04,sku_r:0.04};
// 진행 스칼라 → 0~1 정규화 + 반복 구간. 히스테리시스(0.2/0.4)로 떨림에 의한 유령 반복을 막는다.
// 가장 깊은 반복의 40% 넘게 간 동작은 반복으로 센다 — 예전 기준(0.7)은 조금 얕은 반복을 통째로 버려,
// 반복 간 중앙값이 가장 깊은 반복 쪽으로 치우쳤다(88·92·112° → 112°, 실제 가운데 값은 92°).
NGM.REP_HI=0.4; NGM.REP_LO=0.2;
function segment(prog,minAmp){
  const vals=prog.filter(v=>v!=null);
  const out={lo:null,hi:null,amp:0,p:prog.map(()=>null),reps:[]};
  if(vals.length<8)return out;
  const lo=quantile(vals,0.05), hi=quantile(vals,0.97), amp=hi-lo;
  out.lo=lo; out.hi=hi; out.amp=amp;
  if(!(amp>0))return out;
  const p=out.p=prog.map(v=>v==null?null:clamp((v-lo)/amp,-0.2,1.2));
  if(amp<minAmp)return out;
  let state='low', start=0, peak=-1, lastLow=0;
  for(let i=0;i<p.length;i++){ const v=p[i]; if(v==null)continue;
    if(state==='low'){ if(v<=NGM.REP_LO)lastLow=i; if(v>=NGM.REP_HI){ state='high'; start=lastLow; peak=i; } }
    else { if(v>p[peak])peak=i; if(v<=NGM.REP_LO){ out.reps.push({i0:start,iPeak:peak,i1:i}); state='low'; lastLow=i; } }
  }
  if(state==='high')out.reps.push({i0:start,iPeak:peak,i1:p.length-1,open:true}); // 정점에서 녹화가 끝난 경우
  return out;
}
NGM.progress=function(tid,lm,aspect,roll){ return progress(tid,toIso(NGM.normalizeView(lm,tid).lm,aspect,roll)); };
NGM.segment=segment;

// 반복별 구간 통계 → 반복 간 중앙값. 구간: 그 반복 안에서 진행도 p가 '그 반복의 정점 × thr' 이상인 프레임.
// 전체 녹화의 최댓값 기준으로 자르면 얕게 앉은 반복은 구간이 비어 통째로 빠지고, 깊은 반복만 남아 값이 좋게 치우친다.
function repStat(series,seg,thr,how){
  const one=(i0,i1)=>{ let pk=-Infinity; for(let i=i0;i<=i1;i++){ if(seg.p[i]!=null&&seg.p[i]>pk)pk=seg.p[i]; }
    if(pk===-Infinity)return null; const cut=thr*Math.min(1,pk);
    const xs=[]; for(let i=i0;i<=i1;i++){ if(seg.p[i]!=null&&seg.p[i]>=cut&&series[i]!=null)xs.push(series[i]); }
    if(!xs.length)return null;
    return how==='min'?quantile(xs,0.1):how==='max'?quantile(xs,0.9):med(xs); };
  if(seg.reps.length){ const per=seg.reps.map(r=>one(r.i0,r.i1)).filter(v=>v!=null); return {val:per.length?med(per):null,per}; }
  const v=one(0,series.length-1); return {val:v,per:v==null?[]:[v]};
}
function levelMin(v,ok,warn){ return v>=ok?'ok':v>=warn?'warn':'bad'; }
function levelMax(v,ok,warn){ return v<=ok?'ok':v<=warn?'warn':'bad'; }

// 분석 방식 세대. 4 = 반복별 정점 기준 통계 + 누운 몸통 방향 기준 다리 각(v3.0.1).
// 저장된 결과의 v 가 이보다 낮으면 값(values)을 지금 지표로 쓰지 않는다(예: v3 의 다리 올리기는 일어나 앉으면 부풀었다).
NGM.MOTION_V=4;
// frames:[{t(ms),lm}] · opt:{aspect, roll, reps(라이브 카운트), romAdj(연령 보정°)}
NGM.analyzeMotion=function(tid,frames,opt){
  opt=opt||{}; const aspect=opt.aspect||1, adj=opt.romAdj||0;
  const R={v:NGM.MOTION_V,tid,dur:+(frames.length?frames[frames.length-1].t/1000:0).toFixed(1),n:frames.length,reps:opt.reps||0,aspect:+aspect.toFixed(4),metrics:[],values:{},events:[],summary:''};
  if(frames.length<10)return R;
  const F=frames.map(f=>toIso(NGM.normalizeView(f.lm,tid).lm,aspect,opt.roll||0));
  const sec=i=>+(frames[clamp(i,0,frames.length-1)].t/1000).toFixed(1);
  let prog=F.map(P=>progress(tid,P));
  // 스쿼트인데 발목이 영상 대부분에서 안 보이면(발이 잘림) 골반 높이만으로 진행도를 잡는다 — 영상 전체에 같은 척도를 쓴다.
  if((tid==='ohs_l'||tid==='ohs_b'||tid==='sq30')&&prog.filter(v=>v!=null).length<F.length*0.5)prog=F.map(P=>{ const h=pair(P,23,24); return h?h.y:null; });
  // 누워 다리 올리기: 몸통이 누운 방향에서 벗어난 프레임(검사 뒤 일어나 앉는 동작)은 뺀다.
  //  '몸통-다리 각'은 다리를 올려도, 윗몸을 일으켜도 똑같이 커지기 때문에 이걸 안 빼면 일어나 앉은 장면이 최대각이 된다.
  let lying=null, slrAx=null;
  if(tid==='slr_l'||tid==='slr_r'){ const tv=F.map(trunkVec), bx=med(tv.map(v=>v?v.x:null)), by=med(tv.map(v=>v?v.y:null));
    if(bx!=null&&by!=null&&Math.hypot(bx,by)>0.5){ slrAx={x:bx,y:by};
      lying=tv.map(v=>{ if(!v)return true; const dv=between(v.x,v.y,bx,by); return dv==null||dv<=NGM.SLR_TRUNK_DEV; });
      prog=F.map((P,i)=>{ if(!lying[i])return null; const a=legRaiseAxis(P,'L',slrAx), b=legRaiseAxis(P,'R',slrAx); return a==null&&b==null?null:Math.max(a==null?-1:a,b==null?-1:b); });
      R.upright=lying.filter(x=>!x).length; } }
  const seg=segment(prog,MIN_AMP[tid]||12);
  // 반복 횟수는 통계를 낸 그 구간 수를 쓴다(녹화 중 실시간 카운트는 구간을 못 찾았을 때만).
  R.reps=seg.reps.filter(r=>!r.open).length||R.reps;
  R.segReps=seg.reps.length;
  const push=(key,label,val,unit,level,desc,tier)=>R.metrics.push({key,label,val,unit:unit||'',level,desc:desc||'',tier:tier||'C'});
  const ev=(i,label,level)=>R.events.push({t:sec(i),label,level});
  const S=fn=>F.map(P=>{ try{ const v=fn(P); return v==null||!isFinite(v)?null:v; }catch(e){ return null; } });
  const baseIdx=(()=>{ const ix=[]; seg.p.forEach((v,i)=>{ if(v!=null&&v<=0.15)ix.push(i); }); return ix.length>=3?ix:F.map((_,i)=>i).slice(0,Math.min(8,F.length)); })();
  const baseOf=series=>med(baseIdx.map(i=>series[i]));
  const peakIdx=()=>{ let bi=-1,bv=-Infinity; seg.p.forEach((v,i)=>{ if(v!=null&&v>bv){bv=v;bi=i;} }); return bi; };

  if(tid==='ohs_b'){
    // 무릎 간격/발목 간격. 서 있을 때의 본인 값이 기준 — 발 간격이 넓으면 정상 자세도 100% 미만이기 때문.
    const ratio=S(P=>{ if(!has(P,25,26,27,28))return null; const aw=Math.abs(P[27].x-P[28].x); if(aw<0.02)return null; return Math.abs(P[25].x-P[26].x)/aw; });
    const hipH=S(P=>{ const h=pair(P,23,24), a=pair(P,27,28); return h&&a?(a.y-h.y):null; });
    const span=S(P=>{ const s=pair(P,11,12), a=pair(P,27,28); return s&&a?(a.y-s.y):null; });
    const shift=S(P=>{ if(!has(P,23,24,27,28))return null; const hw=Math.abs(P[23].x-P[24].x)||0.01; const dirR=Math.sign(P[24].x-P[23].x)||1;
      return ((P[23].x+P[24].x)/2-(P[27].x+P[28].x)/2)*dirR/hw; });
    const r0=baseOf(ratio), h0=baseOf(hipH), sp=baseOf(span)||0.5, s0=baseOf(shift)||0;
    // 원근 보정: 후면 촬영에서 무릎은 앉을수록 카메라에서 멀어져 실제보다 좁게 찍힌다(추정 보정).
    const kc=aspect<1?0.204:0.117;
    const depthF=hipH.map(h=>h==null||!h0?0:clamp((1-h/h0)/0.55,0,1));
    const corr=ratio.map((r,i)=>r==null?null:r*(1+kc*sp*depthF[i]));
    if(r0){ const st=repStat(corr,seg,0.3,'min');
      if(st.val!=null){ const chg=(st.val/r0-1)*100, lv=levelMin(chg,-10,-20);
        R.values.kneeTrack=chg;
        push('kneeTrack','무릎 간격 변화',(chg>0?'+':'')+chg.toFixed(0),'%',lv,'서 있을 때 대비 스쿼트 중 무릎 간격(원근 보정). −10% 아래로 줄면 무릎이 안으로 모이는 경향','B');
        if(lv!=='ok')ev(peakIdx(),`무릎 간격 ${chg.toFixed(0)}% (안으로 모임 경향)`,lv); } }
    if(h0){ const st=repStat(hipH,seg,0.85,'med');
      if(st.val!=null){ const drop=(1-st.val/h0)*100; R.values.squatDrop=drop;
        push('squatDrop','스쿼트 깊이(골반 하강)',drop.toFixed(0),'%',drop>=50?'ok':'warn','서 있을 때 골반 높이 대비 내려간 비율. 허벅지가 수평이면 약 55% (후면 촬영 참고값)','C'); } }
    { const d=shift.map(v=>v==null?null:v-s0); const st=repStat(d.map(v=>v==null?null:Math.abs(v)),seg,0.5,'max');
      if(st.val!=null&&st.val>0.25){ const sg=med(d.filter((v,i)=>v!=null&&seg.p[i]!=null&&seg.p[i]>=0.5))||0; const lv=st.val>0.45?'bad':'warn';
        R.values.pelvicShift=st.val*100*(sg>=0?1:-1);
        push('pelvicShift','골반 좌우 이동',(sg>=0?'우 ':'좌 ')+(st.val*100).toFixed(0),'%',lv,'스쿼트 중 골반 중심이 발 중심에서 옆으로 벗어난 정도(골반 폭 대비, 서 있을 때 기준)','C');
        ev(peakIdx(),`골반 ${sg>=0?'오른쪽':'왼쪽'}으로 이동`,lv); } }
  }
  else if(tid==='ohs_l'||tid==='sq30'){
    const cs=(()=>{ let l=0,r=0; F.forEach(P=>{ [11,23,25,27].forEach(i=>l+=P[i]?P[i].v:0); [12,24,26,28].forEach(i=>r+=P[i]?P[i].v:0); }); return l>=r?'L':'R'; })();
    const I=IDX[cs];
    const knee=S(P=>{ const k=kneeAngle(P,cs); return k==null?null:180-k; });
    const diff=S(P=>{ if(!has(P,I.sh,I.hip,I.knee,I.ank))return null; const tl=fromUp(P[I.hip],P[I.sh]), sl=fromUp(P[I.ank],P[I.knee]); return tl==null||sl==null?null:tl-sl; });
    const arm=S(P=>{ const end=okP(P,I.wr)?P[I.wr]:(okP(P,I.el)?P[I.el]:null); if(!end||!has(P,I.sh,I.hip))return null;
      return between(end.x-P[I.sh].x,end.y-P[I.sh].y,P[I.hip].x-P[I.sh].x,P[I.hip].y-P[I.sh].y); });
    const k=repStat(knee,seg,0.85,'med');
    if(k.val!=null){ const lv=levelMin(k.val,95+adj,75+adj); R.values.squatDepth=k.val;
      push('squatDepth','스쿼트 깊이(무릎 굽힘)',k.val.toFixed(0),'°',lv,'최저점의 무릎 굽힘 각. 허벅지가 수평이면 약 100~110°','A');
      if(lv!=='ok')ev(peakIdx(),`스쿼트 깊이 ${k.val.toFixed(0)}°`,lv); }
    if(tid==='ohs_l'){
      const d=repStat(diff,seg,0.85,'med');
      if(d.val!=null){ const lv=levelMax(d.val,20,35); R.values.trunkShin=d.val;
        push('trunkShin','상체-정강이 기울기 차',(d.val>0?'+':'')+d.val.toFixed(0),'°',lv,'최저점에서 상체가 정강이보다 더 숙여진 정도. 0에 가까우면 평행(자체 참고 기준 20°/35°)','B');
        if(lv!=='ok')ev(peakIdx(),`상체가 정강이보다 ${d.val.toFixed(0)}° 더 숙여짐`,lv); }
      const a=repStat(arm,seg,0.85,'min');
      if(a.val!=null){ const lv=levelMin(a.val,150,135); R.values.armDrop=a.val;
        push('armDrop','팔-몸통 각(최저점)',a.val.toFixed(0),'°',lv,'180°=팔이 몸통과 일직선. 작을수록 팔이 앞으로 떨어짐. 앉아 있는 구간에서만 평가','B');
        if(lv!=='ok')ev(peakIdx(),`팔이 앞으로 떨어짐 (팔-몸통 ${a.val.toFixed(0)}°)`,lv); }
    }
  }
  else if(tid==='sku'||tid==='sku_r'){
    const left=tid==='sku';
    const tilt=S(P=>has(P,23,24)?tiltLR(P[23],P[24]):null);                 // + = 오른쪽 골반이 높음
    const lean=S(P=>{ if(!has(P,11,12,23,24))return null; const ms=mid(P[11],P[12]), mh=mid(P[23],P[24]); return Math.atan2(ms.x-mh.x,mh.y-ms.y)*D; });
    const kI=left?25:26, hI=left?23:24;
    const thigh0=med(baseIdx.map(i=>has(F[i],hI,kI)?dist(F[i][hI],F[i][kI]):null));
    const rise=S(P=>{ const h=pair(P,23,24); const ks=[25,26].filter(i=>okP(P,i)).map(i=>P[i].y); if(!h||!ks.length||!thigh0)return null; return (h.y-Math.min(...ks))/thigh0; });
    const t0=baseOf(tilt), l0=baseOf(lean);
    if(t0!=null){ const st=repStat(tilt.map(v=>v==null?null:v-t0),seg,0.7,'med');
      if(st.val!=null){ const drop=left?st.val:-st.val; // + = 든 다리 쪽 골반이 서 있을 때보다 내려감
        const lv=drop>=10?'bad':drop>=6?'warn':(drop<=-8?'warn':'ok'); R.values.skuPelvicDrop=drop;
        push('skuPelvicDrop',drop>=0?'든 쪽 골반 내려감':'든 쪽 골반 들어올림',Math.abs(drop).toFixed(0),'°',lv,'무릎을 든 구간에서 골반 기울기가 서 있을 때보다 변한 정도(참고 — 옷 위 추정점 기준)','C');
        if(lv!=='ok')ev(peakIdx(),drop>=0?`든 쪽 골반 ${drop.toFixed(0)}° 내려감`:`골반을 ${Math.abs(drop).toFixed(0)}° 들어올려 보상`,lv); } }
    { const st=repStat(rise,seg,0.7,'med');
      if(st.val!=null){ const okk=st.val>=-0.08; R.values.skuKneeRise=st.val*100;
        push('skuKneeRise','무릎 높이',okk?'골반 높이 도달':'골반 아래','',okk?'ok':'warn','든 무릎이 골반 높이까지 올라왔는지','C'); } }
    if(l0!=null){ const st=repStat(lean.map(v=>v==null?null:Math.abs(v-l0)),seg,0.7,'med');
      if(st.val!=null&&st.val>10){ R.values.skuTrunkLean=st.val;
        push('skuTrunkLean','상체 기울기 보상',st.val.toFixed(0),'°','warn','무릎을 든 구간에서 상체가 서 있을 때보다 옆으로 기운 정도','C');
        ev(peakIdx(),`상체가 ${st.val.toFixed(0)}° 기움`,'warn'); } }
  }
  else if(tid==='sh_flex_l'||tid==='sh_flex_r'){
    const s=tid==='sh_flex_l'?'L':'R', I=IDX[s];
    const abd=movMed(S(P=>abduction(P,s)),5);
    const shy=S(P=>okP(P,I.sh)?P[I.sh].y:null);
    const elbow=S(P=>has(P,I.sh,I.el,I.wr)?angle3(P[I.sh],P[I.el],P[I.wr]):null);
    const torso=med(S(P=>has(P,11,12,23,24)?dist(mid(P[11],P[12]),mid(P[23],P[24])):null));
    const peaks=seg.reps.map(r=>{ let b=null; for(let i=r.i0;i<=r.i1;i++){ if(abd[i]!=null&&(b==null||abd[i]>b))b=abd[i]; } return b; }).filter(v=>v!=null);
    const A=peaks.length?med(peaks):quantile(abd,0.97);
    if(A!=null){ const lv=levelMin(A,160+adj,140+adj); R.values[s==='L'?'shoulderAbductionL':'shoulderAbductionR']=A; R.best=peaks.length?Math.max(...peaks):A;
      push(s==='L'?'shoulderAbductionL':'shoulderAbductionR','팔 옆으로 들기 최대각',A.toFixed(0),'°',lv,'몸통 축 대비 위팔 각(반복별 최대의 중앙값). 머리 위까지 = 180°, 목표 160° 이상','A');
      if(lv!=='ok')ev(peakIdx(),`팔 들기 최대 ${A.toFixed(0)}°`,lv); }
    const base=med(shy.filter((v,i)=>v!=null&&abd[i]!=null&&abd[i]<60));
    const b0=base!=null?base:baseOf(shy);
    if(b0!=null&&torso){ const rise=shy.map((v,i)=>v!=null&&abd[i]!=null&&abd[i]>120?(b0-v)/torso*100:null); const w=quantile(rise,0.9);
      if(w!=null){ const lv=w>8?'warn':'ok'; R.values.shrug=w;
        push('shrug','어깨 으쓱임',w.toFixed(0),'%',lv,'팔을 120° 넘게 든 구간에서 어깨가 올라간 정도(몸통 길이 대비). 정상적인 어깨 움직임도 포함되므로 참고용','C');
        if(lv!=='ok')ev(peakIdx(),`어깨 으쓱임 ${w.toFixed(0)}%`,lv); } }
    { const e=quantile(elbow.filter((v,i)=>v!=null&&abd[i]!=null&&abd[i]>120),0.1);
      if(e!=null&&e<155){ R.values.elbowBend=e; push('elbowBend','팔꿈치 굽힘',e.toFixed(0),'°','warn','팔을 든 구간에서 팔꿈치가 굽음(180°=폄)','C'); ev(peakIdx(),`팔꿈치 굽힘 ${e.toFixed(0)}°`,'warn'); } }
  }
  else if(tid==='slr_l'||tid==='slr_r'){
    const up=i=>!lying||lying[i];
    const L=S(P=>slrAx?legRaiseAxis(P,'L',slrAx):legRaise(P,'L')).map((v,i)=>up(i)?v:null), Rr=S(P=>slrAx?legRaiseAxis(P,'R',slrAx):legRaise(P,'R')).map((v,i)=>up(i)?v:null);
    const raise=movMed(L.map((a,i)=>{ const b=Rr[i]; if(a==null&&b==null)return null; return Math.max(a==null?-1:a,b==null?-1:b); }),7);
    const opp=L.map((a,i)=>a==null||Rr[i]==null?null:Math.min(a,Rr[i]));
    let pi=-1,pv=-Infinity; raise.forEach((v,i)=>{ if(v!=null&&v>pv){pv=v;pi=i;} });
    if(pi>=0){ const lv=levelMin(pv,70+adj,55+adj); const key=tid==='slr_l'?'slrAngleL':'slrAngleR'; R.values[key]=pv;
      push(key,'다리 올리기 최대각',pv.toFixed(0),'°',lv,'누워 있을 때의 몸통 방향 대비 다리 각(0.2초 중앙값의 최댓값). 일어나 앉는 구간은 제외. 목표 70° 이상','A');
      ev(pi,`최대 ${pv.toFixed(0)}°`,lv);
      const w=[]; for(let i=Math.max(0,pi-5);i<=Math.min(F.length-1,pi+5);i++)w.push(i);
      const upSide=(L[pi]!=null&&(Rr[pi]==null||L[pi]>=Rr[pi]))?'L':'R';
      const kn=med(w.map(i=>kneeAngle(F[i],upSide)));
      if(kn!=null&&kn<150){ R.values.slrKnee=kn; push('slrKnee','올린 다리 무릎 굽힘',kn.toFixed(0),'°','warn','무릎이 굽은 채 올리면 각도가 실제 유연성보다 크게 나옵니다(180°=폄)','C'); ev(pi,`무릎이 굽음 (${kn.toFixed(0)}°)`,'warn'); }
      const o=med(w.map(i=>opp[i]));
      if(o!=null&&o>15){ R.values.slrOpp=o; push('slrOpp','반대 다리 들림',o.toFixed(0),'°','warn','반대 다리가 뜨면 골반이 따라 움직여 각도가 크게 나옵니다','C'); ev(pi,`반대 다리 들림 ${o.toFixed(0)}°`,'warn'); } }
  }
  const worst=R.metrics.find(m=>m.level==='bad')||R.metrics.find(m=>m.level==='warn');
  R.summary=worst?`${worst.label} ${worst.val}${worst.unit||''}`:(R.metrics.length?'주요 보상 없음':'');
  return R;
};

// 녹화 중 실시간 표시용: 현재 프레임의 대표 값과 안내
NGM.live=function(tid,lm,aspect){
  const P=toIso(NGM.normalizeView(lm,tid).lm,aspect||1,0);
  const out={val:null,unit:'',cue:'',cls:'go'};
  if(tid==='slr_l'||tid==='slr_r'){ const v=progress(tid,P); if(v!=null&&v>=0){ out.val=v; out.unit='°'; if(v>=70){out.cue='좋습니다 · 목표 범위';out.cls='ok';}else out.cue='다리를 더 올리세요'; } }
  else if(tid==='sh_flex_l'||tid==='sh_flex_r'){ const v=progress(tid,P); if(v!=null){ out.val=v; out.unit='°'; if(v>=160){out.cue='좋습니다 · 목표 범위';out.cls='ok';}else out.cue='팔을 더 올리세요'; } }
  else if(tid==='trunk_l'){ const v=progress(tid,P); if(v!=null){ out.val=v; out.unit='°'; if(v>=90){out.cue='좋습니다 · 충분히 숙임';out.cls='ok';}else out.cue='상체를 더 숙이세요'; } }
  else if(tid==='ohs_l'||tid==='sq30'){ const s=sideChain(P), k=kneeAngle(P,s); if(k!=null){ out.val=180-k; out.unit='°'; } out.cue='최저점까지 천천히'; }
  else if(tid==='ohs_b'){ out.cue='최저점까지 천천히'; }
  else if(tid==='sku'||tid==='sku_r'){ out.cue='골반 수평을 유지하며 무릎을 골반 높이까지'; }
  return out;
};

// 영상 없이 사진 한 장만 있는 동작 검사의 참고 소견 (기준선이 필요한 무릎 간격·골반 변화는 판정하지 않는다)
NGM.frameFindings=function(tid,lm,W,H,ctx){
  const out=[]; if(!lm)return out;
  const m=NGM.staticMetrics(lm,W,H,Object.assign({},ctx,{tid}));
  const add=(key,label,val,unit)=>{ const j=NGM.judge(key,val,ctx); out.push({key,label:`${label} ${val.toFixed(0)}${unit}`,level:j.level,val}); };
  if(tid==='ohs_l'){ if(m.squatDepth!=null)add('squatDepth','스쿼트 깊이(무릎 굽힘)',m.squatDepth,'°'); if(m.trunkShin!=null)add('trunkShin','상체-정강이 기울기 차',m.trunkShin,'°'); if(m.armDrop!=null)add('armDrop','팔-몸통 각',m.armDrop,'°'); }
  else if(tid==='slr_l'&&m.slrAngleL!=null)add('slrAngleL','다리 올리기',m.slrAngleL,'°');
  else if(tid==='slr_r'&&m.slrAngleR!=null)add('slrAngleR','다리 올리기',m.slrAngleR,'°');
  else if(tid==='trunk_l'&&m.trunkFlex!=null)add('trunkFlex','앞으로 숙이기',m.trunkFlex,'°');
  else if(tid==='sh_flex_l'&&m.shoulderAbductionL!=null)add('shoulderAbductionL','팔 옆으로 들기',m.shoulderAbductionL,'°');
  else if(tid==='sh_flex_r'&&m.shoulderAbductionR!=null)add('shoulderAbductionR','팔 옆으로 들기',m.shoulderAbductionR,'°');
  return out;
};

// ───────────────────────── 5. 지표 정의 · 판정 · 점수 ─────────────────────────
// tier A = 큰 값(숫자로 표시) · B = 작은 각도/관찰(구간으로 표시) · M = 트레이너가 점을 직접 지정했을 때만 · C = 참고(점수 제외)
// kind: min = 클수록 좋음 · absmax = 0에 가까울수록 좋음 · max = 작을수록 좋음(음수는 정상)
// sem = 측정 표준오차의 잠정값(°). 현장 재현성 측정 전까지의 보수적 추정이며 변화 판정의 최소 폭을 정한다.
NGM.DEF={
  shoulderAbductionL:{tier:'A',kind:'min',ok:160,warn:140,unit:'°',sem:3,w:10,group:'flex'},
  shoulderAbductionR:{tier:'A',kind:'min',ok:160,warn:140,unit:'°',sem:3,w:10,group:'flex'},
  slrAngleL:{tier:'A',kind:'min',ok:70,warn:55,unit:'°',sem:4,w:10,group:'flex'},
  slrAngleR:{tier:'A',kind:'min',ok:70,warn:55,unit:'°',sem:4,w:10,group:'flex'},
  trunkFlex:{tier:'A',kind:'min',ok:90,warn:70,unit:'°',sem:4,w:8,group:'flex'},
  squatDepth:{tier:'A',kind:'min',ok:95,warn:75,unit:'°',sem:5,w:8,group:'motion'},
  shoulderTilt:{tier:'B',kind:'absmax',ok:3,warn:5,unit:'°',sem:1.2,w:4,group:'align',signed:true},
  spineAngle:{tier:'B',kind:'absmax',ok:3,warn:6,unit:'°',sem:1.0,w:4,group:'align',signed:true},
  headOffsetAngle:{tier:'B',kind:'max',ok:9,warn:17,unit:'°',sem:3,w:5,group:'align',signed:true},
  hipTilt:{tier:'M',kind:'absmax',ok:3,warn:5,unit:'°',sem:1.5,w:3,group:'align',signed:true},
  kneeTrack:{tier:'B',kind:'min',ok:-10,warn:-20,unit:'%',sem:4,w:5,group:'motion'},
  trunkShin:{tier:'B',kind:'max',ok:20,warn:35,unit:'°',sem:5,w:3,group:'motion'},
  armDrop:{tier:'B',kind:'min',ok:150,warn:135,unit:'°',sem:5,w:3,group:'motion'},
  trunkLeanLat:{tier:'C',kind:'absmax',ok:10,warn:20,unit:'°',sem:3,w:0,group:'align',signed:true},
  squatDrop:{tier:'C',kind:'min',ok:50,warn:35,unit:'%',sem:5,w:0,group:'motion'},
};
const ROM_KEYS={shoulderAbductionL:1,shoulderAbductionR:1,slrAngleL:1,slrAngleR:1,trunkFlex:1,squatDepth:1};
// 작은 각도(정렬 지표)는 측정값에서 오차 폭을 뺀 '확실한 최소값'으로 판정한다(한쪽 95% ≈ 1.64·표준오차).
// 기준을 '확실히' 넘을 때만 단계가 올라가므로, 실제로는 수평인 사람이 촬영마다 기울었다/아니다를 오가지 않는다.
NGM.CONF_K=1.64;
const confTier=d=>(d.tier==='B'||d.tier==='M')&&d.group==='align';
// opt:{romAdj: 연령에 따른 가동범위 목표 보정(°, 음수), u: 이 측정의 표준오차(주면 정렬 지표에 오차 감안 판정 적용)}
// 반환: pct(25~100, 연속) · level(ok|warn|bad) · raw(오차를 감안하지 않은 단계) · eff(판정에 쓴 값) · margin(뺀 오차 폭)
NGM.judge=function(key,value,opt){
  const d=NGM.DEF[key];
  if(!d||typeof value!=='number'||!isFinite(value))return {pct:null,level:'none',tier:d?d.tier:null};
  const adj=(opt&&opt.romAdj&&ROM_KEYS[key])?opt.romAdj:0;
  const u=(opt&&typeof opt.u==='number'&&isFinite(opt.u)&&opt.u>0&&confTier(d))?opt.u:0;
  const margin=NGM.CONF_K*u;
  const ok=d.ok+adj, warn=d.warn+adj;
  const lvMin=x=>x>=ok?'ok':x>=warn?'warn':'bad', lvMax=x=>x<=ok?'ok':x<=warn?'warn':'bad';
  let x=value, eff, pct, level, raw;
  if(d.kind==='min'){
    const span=Math.max(1e-9,ok-warn);
    eff=x+margin; raw=lvMin(x); level=lvMin(eff);
    pct=eff>=ok?100:eff>=warn?70+30*(eff-warn)/span:Math.max(25,70-30*(warn-eff)/span);
  }else{
    if(d.kind==='absmax'){ x=Math.abs(x); eff=Math.max(0,x-margin); } else eff=x-margin;
    const span=Math.max(1e-9,warn-ok);
    raw=lvMax(x); level=lvMax(eff);
    pct=eff<=ok?100:eff<=warn?100-30*(eff-ok)/span:Math.max(25,70-30*(eff-warn)/span);
  }
  return {pct,level,raw,eff,margin,tier:d.tier,ok,warn};
};
// 가중 평균 점수(0~100). map:{키:값}. opt:{group, skip:{키:1}, u:{키:표준오차}, romAdj}. C·M(미지정)은 w=0 또는 호출부에서 제외.
NGM.score=function(map,opt){
  let sw=0,sp=0; opt=opt||{};
  Object.keys(map).forEach(k=>{ const d=NGM.DEF[k]; if(!d||!d.w)return; if(opt.group&&d.group!==opt.group)return; if(opt.skip&&opt.skip[k])return;
    const j=NGM.judge(k,map[k],{romAdj:opt.romAdj,u:opt.u?opt.u[k]:undefined}); if(j.pct==null)return; sw+=d.w; sp+=j.pct*d.w; });
  return sw?Math.round(sp/sw):null;
};
// Before→After 변화 판정. 측정 오차(최소검출변화 = 1.96·√(uB²+uA²)) 안이면 '변화 없음'.
// 가동범위(큰 값)가 아닌 지표는 '정상 범위 안에서의 움직임'을 변화로 치지 않는다 — 판정이 그 범위를 똑같이 정상으로 보기 때문.
//  · 화면에 보이는 판정(오차 감안)이 Before·After 둘 다 정상이면 → 변화 없음(bothOk).
//    귀가 어깨보다 뒤에 있는 −14° → −2°, 무릎 간격 +15% → +2% 는 둘 다 정상이지 '악화'가 아니다.
//  · 한쪽이라도 정상 밖이면 → 실제 차이(delta)가 최소검출변화를 넘을 때 개선·악화.
//    (경계까지의 거리만 재면, 표에서는 '주의 → 정상'으로 바뀐 머리 위치 16° → 5° 가 경계까지 7°뿐이라 "변화 없음"이 되어 표의 판정과 어긋난다.)
//  · 좌우 기울기에서 크기는 비슷한데 기운 쪽만 반대로 바뀌었고 판정 단계도 같으면 → flip(방향 바뀜). 점수에는 변화 없음과 같게 쓴다.
// verdict: better | worse | same | flip | na.  bothOk: 둘 다 정상이라서 same 인지(안내 문구용).
NGM.change=function(key,before,after,uB,uA,opt){
  const d=NGM.DEF[key]; if(!d||typeof before!=='number'||typeof after!=='number'||!isFinite(before)||!isFinite(after))return {verdict:'na',delta:null,mdc:null};
  // 오차가 숫자가 아니면(NaN 등) '모르는 것'으로 보고 기본값을 쓴다. 그대로 두면 최소검출변화가 NaN 이 되어,
  // 값이 똑같고 둘 다 정상이어도 '악화'가 나왔다.
  const fin=x=>typeof x==='number'&&isFinite(x)&&x>=0;
  const ub=fin(uB)?Math.max(uB,d.sem*0.6):d.sem, ua=fin(uA)?Math.max(uA,d.sem*0.6):d.sem;
  const mdc=1.96*Math.sqrt(ub*ub+ua*ua);
  const rom=!!ROM_KEYS[key], adj=(opt&&opt.romAdj)||0;
  const lvB=NGM.judge(key,before,{u:fin(uB)?uB:undefined,romAdj:adj}).level, lvA=NGM.judge(key,after,{u:fin(uA)?uA:undefined,romAdj:adj}).level;
  const bothOk=!rom&&lvB==='ok'&&lvA==='ok';
  let delta, good;
  if(d.kind==='min'){ delta=after-before; good=delta; }
  else if(d.kind==='absmax'){ delta=Math.abs(after)-Math.abs(before); good=-delta; }
  else { delta=after-before; good=-delta; }
  const eff=bothOk?0:delta;
  let verdict=(bothOk||Math.abs(eff)<mdc)?'same':(good>0?'better':'worse');
  if(verdict==='same'&&!bothOk&&lvB===lvA&&d.kind==='absmax'&&d.signed&&before*after<0&&Math.abs(after-before)>=mdc)verdict='flip';
  return {delta,eff,mdc,verdict,bothOk,lvB,lvA};
};

// ───────────────────────── 6. 기기 기울기 (중력) ─────────────────────────
// deviceorientation 의 beta·gamma(°)에서 '위' 방향을 기기 좌표로 구한 뒤(회전행렬 3행),
// 화면 회전(screenAngle)과 카메라 방향을 반영해 영상 기준 좌우 기울기(roll)와 앞뒤 숙임(pitch)을 낸다.
//  roll  : 영상 안에서 위쪽이 시계 방향으로 기운 각. 지표 보정에 그대로 쓴다.
//  tilt  : 화면을 보는 사람 기준 폰의 시계 방향 회전(안내 문구용, 카메라 방향과 무관).
//  pitch : 카메라가 수평에서 위(+)/아래(−)를 보는 각.
NGM.gravity=function(beta,gamma,screenAngle,front){
  if(typeof beta!=='number'||typeof gamma!=='number'||!isFinite(beta)||!isFinite(gamma))return null;
  const b=beta/D, g=gamma/D, A=(screenAngle||0)/D;
  const ux=-Math.cos(b)*Math.sin(g), uy=Math.sin(b), uz=Math.cos(b)*Math.cos(g);
  const xs=ux*Math.cos(A)-uy*Math.sin(A), ys=ux*Math.sin(A)+uy*Math.cos(A);
  const planar=Math.hypot(xs,ys);
  const tilt=Math.atan2(-xs,ys)*D;
  return {roll:(front?-1:1)*Math.atan2(xs,ys)*D, tilt, pitch:(front?1:-1)*Math.asin(clamp(uz,-1,1))*D, flat:planar<0.5};
};

// ───────────────────────── 7. 정지 사진 다중 인식(변형본) ─────────────────────────
// [확대, x이동, y이동, 좌우반전] — 이동은 프레임 대비 비율. 같은 (확대·이동)에 반전 유무를 짝으로 둬서
// 사진을 좌우로 뒤집어 넣어도 모델에 들어가는 영상 집합이 같아지게 한다(좌우 반전 불변).
NGM.TTA=[[1,0,0,0],[1,0,0,1],[0.94,0.012,-0.008,0],[0.94,0.012,-0.008,1],[1.06,-0.014,0.006,0],[1.06,-0.014,0.006,1],[1,0.02,0.015,0],[1,0.02,0.015,1]];
// 변형본에서 검출한 정규화 랜드마크를 원본 좌표로 되돌린다
NGM.ttaInvert=function(lm,v){ const s=v[0],dx=v[1],dy=v[2],fl=v[3];
  let o=lm.map(p=>p?{x:0.5+(p.x-0.5-dx)/(fl?-s:s),y:0.5+(p.y-0.5-dy)/s,z:p.z||0,visibility:(typeof p.visibility==='number'?p.visibility:1)}:null);
  return fl?swapLR(o):o; };
// 원본 좌표 → 변형본 좌표 (테스트·검증용)
NGM.ttaForward=function(lm,v){ const s=v[0],dx=v[1],dy=v[2],fl=v[3];
  let o=lm.map(p=>p?{x:0.5+dx+(fl?-s:s)*(p.x-0.5),y:0.5+dy+s*(p.y-0.5),z:p.z||0,visibility:(typeof p.visibility==='number'?p.visibility:1)}:null);
  return fl?swapLR(o):o; };
// 변형본마다 모델이 좌우 라벨을 다르게 붙일 수 있다(앞·뒤를 헷갈릴 때). 그대로 관절별 중앙값을 내면
// 왼쪽·오른쪽 위치가 섞여 어깨·골반 폭이 가운데로 무너진다 → 중앙값을 내기 전에 다수 쪽 라벨로 맞춘다.
// 반반으로 갈리면 검사가 기대하는 방향(정면/후면)을 따른다. 최종 좌우 교정은 측정할 때 normalizeView 가 한다.
NGM.alignSets=function(sets,tid){
  sets=(sets||[]).filter(Boolean); if(sets.length<2)return sets;
  const sgn=st=>{ let d=0,n=0; [[11,12],[23,24]].forEach(([l,r])=>{ const L=st[l],Rr=st[r]; if(L&&Rr){ d+=L.x-Rr.x; n++; } }); return n&&Math.abs(d/n)>0.02?Math.sign(d):0; };
  const sg=sets.map(sgn), pos=sg.filter(v=>v>0).length, neg=sg.filter(v=>v<0).length; if(!pos||!neg)return sets;
  let maj=pos>neg?1:(neg>pos?-1:0);
  if(!maj){ const view=VIEW[tid]; maj=view==='back'?-1:1; }
  return sets.map((st,i)=>sg[i]===-maj?swapLR(st):st);
};
// 여러 번 인식한 결과의 관절별 중앙값 + 흩어짐(정규화 좌표의 표준편차)
NGM.medianPose=function(sets){
  sets=sets.filter(Boolean); if(!sets.length)return null;
  const out=[], spread=[];
  for(let i=0;i<33;i++){ const ps=sets.map(s=>s[i]).filter(Boolean);
    if(!ps.length){ out.push(null); spread.push(null); continue; }
    out.push({x:med(ps.map(p=>p.x)),y:med(ps.map(p=>p.y)),z:med(ps.map(p=>p.z||0)),visibility:med(ps.map(p=>typeof p.visibility==='number'?p.visibility:1))});
    spread.push(ps.length>1?Math.hypot(sd(ps.map(p=>p.x))||0,sd(ps.map(p=>p.y))||0):0); }
  return {lm:out,spread,n:sets.length};
};

// ───────────────────────── 8. 촬영 조건 게이트 ─────────────────────────
// 점수 합산이 아니라 '필수 조건 전부 통과'. 실패 사유는 우선순위대로 하나만 안내한다.
// 거리: 몸 크기(뼈 길이로 추정한 키)가 영상 높이의 46~74%. 폰을 세로로 든 일반 카메라 기준 약 2~3m.
//  더 가까우면 원근 왜곡이 커지고 가장자리 렌즈 왜곡에 걸린다. 모델은 사람 영역을 잘라 256×256으로 줄여서 보므로,
//  화면을 더 크게 채운다고 인식이 정밀해지지 않는다. 누운 검사는 몸이 영상의 긴 변을 따라 눕는다(긴 변의 60~98%).
// 정지: 최근 0.4초 동안 핵심 관절의 이동 속도가 초당 키의 4% 미만(약 초속 7cm), 위치 흩어짐이 키의 0.9% 미만.
//  예전 기준(프레임 사이 이동량)은 프레임률에 따라 달라졌다 — 초당 30장 기기에서는 초속 30cm로 움직여도 통과.
//  속도는 창의 앞·뒤 절반 평균 위치 차이로 재므로 프레임마다 튀는 인식 떨림에는 둔하고 실제 이동에는 민감하다(잠정값).
NGM.GATE={visMin:0.6,sizeMin:0.46,sizeMax:0.74,supMin:0.60,supMax:0.98,centerTol:0.16,rollMax:3,pitchMax:12,stillSpeed:0.04,stillSpreadMax:0.009,stillHeadK:1.5,stillWin:400,boneCv:0.10,sideYawMax:0.22,resetShift:0.02};
// 몸 크기 추정: 몸통(어깨 중점→골반 중점)·허벅지·정강이 길이를 키 대비 표준 비율로 나눈 값들 가운데 둘째로 큰 값.
//  카메라 쪽으로 향한 뼈는 짧게 찍히므로 큰 쪽을 믿되, 하나가 튀는 것은 걸러낸다. 반환: 키 / 영상 높이 (자세·방향과 무관).
//  '필요 관절의 세로 범위'로 재면 숙인 자세(전굴)나 코·발목을 안 쓰는 검사에서 같은 거리라도 값이 달라진다.
const PROP={trunk:0.288,thigh:0.245,shank:0.246}; // 인체 분절 길이 비율(Drillis & Contini)
NGM.bodySize=function(lm,aspect){
  if(!lm)return null;
  const asp=aspect||1, g=i=>lm[i]&&(lm[i].visibility||0)>=0.5?lm[i]:null;
  const len=(a,b)=>a&&b?Math.hypot((a.x-b.x)*asp,a.y-b.y):null;
  const mid2=(a,b)=>a&&b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2}:(a||b);
  const est=[], push=(l,p)=>{ if(l!=null&&l>0)est.push(l/p); };
  push(len(mid2(g(11),g(12)),mid2(g(23),g(24))),PROP.trunk);
  push(len(g(23),g(25)),PROP.thigh); push(len(g(24),g(26)),PROP.thigh);
  push(len(g(25),g(27)),PROP.shank); push(len(g(26),g(28)),PROP.shank);
  if(!est.length)return null;
  est.sort((x,y)=>y-x);
  return est.length>=3?est[1]:est[0];
};
// 촬영 가이드 박스(영상 정규화 좌표). 박스 높이(0.74) = 몸이 들어갈 수 있는 최대 크기(GATE.sizeMax 와 같음),
// body = 키 170cm 기준 실루엣이 박스 높이에서 차지하는 비율(목표 크기). halfW 는 영상 높이 대비 반폭.
NGM.GUIDE={top:0.16,bottom:0.90,halfW:0.23,body:0.81};
const REQ={
  slr_l:[23,24,25,26,27,28], slr_r:[23,24,25,26,27,28],
  trunk_l:[11,23,25], trunk_b:[11,12,23,24],
  post:[11,12,23,24,25,26,27,28], ohs_b:[11,12,23,24,25,26,27,28],
  sh_flex_l:[11,12,13,14,23,24], sh_flex_r:[11,12,13,14,23,24],
  sku:[11,12,23,24,25,26,27,28], sku_r:[11,12,23,24,25,26,27,28],
  _default:[0,11,12,23,24,25,26,27,28]
};
NGM.requiredJoints=function(tid,lm){
  const view=VIEW[tid];
  if(view==='side'&&tid!=='trunk_l'){ const s=ids=>ids.reduce((x,i)=>x+(lm[i]?(lm[i].visibility||0):0),0); const L=[11,23,25,27],Rr=[12,24,26,28]; return (tid==='lat'?[0]:[]).concat(s(L)>=s(Rr)?L:Rr); }
  if(tid==='trunk_l'){ const s=ids=>ids.reduce((x,i)=>x+(lm[i]?(lm[i].visibility||0):0),0); return s([11,23,25])>=s([12,24,26])?[11,23,25]:[12,24,26]; }
  return REQ[tid]||REQ._default;
};
// 자세를 풀었는가: 기준 자세(직전 촬영)에서 핵심 관절이 벗어난 거리 ÷ 키. 둘째로 많이 움직인 관절을 본다
// (한 관절만 튀는 오인식은 무시, 제자리걸음·무릎 굽히기는 다리의 두 관절이 함께 움직이므로 잡힌다).
NGM.poseShift=function(ref,lm,aspect,tid){
  if(!ref||!lm)return null; const asp=aspect||1, req=NGM.requiredJoints(tid,lm);
  const c0=[11,12,23,24,25,26,27,28].filter(i=>req.indexOf(i)>=0), ids=c0.length>=3?c0:[11,12,23,24,25,26,27,28];
  const size=NGM.bodySize(ref,asp)||NGM.bodySize(lm,asp); if(!size)return null;
  const ds=[]; ids.forEach(i=>{ const p=ref[i],q2=lm[i]; if(p&&q2&&(p.visibility||0)>=.5&&(q2.visibility||0)>=.5)ds.push(Math.hypot((p.x-q2.x)*asp,p.y-q2.y)); });
  if(ds.length<3)return null; ds.sort((x,y)=>y-x); return ds[1]/size;
};
// a:{lm, tid, hist(최근 프레임들 — 오래된 것부터), histT(각 프레임의 시각 ms — 있으면 시간 창으로 본다), aspect, level:{roll,pitch}|null,
//    mirrored(화면이 좌우 반전으로 표시되는가 — 전면 카메라)}
NGM.gate=function(a){
  const G=NGM.GATE, lm=a.lm, tid=a.tid, view=VIEW[tid]||'', asp=a.aspect||1, fails=[];
  const add=(code,msg)=>fails.push({code,msg});
  const req=NGM.requiredJoints(tid,lm);
  const vis=i=>lm[i]&&(lm[i].visibility||0)>=G.visMin;
  const inF=i=>lm[i]&&lm[i].x>0.03&&lm[i].x<0.97&&lm[i].y>0.02&&lm[i].y<0.98;
  const out=req.filter(i=>!inF(i));
  if(out.length)add('frame','전신이 화면 안에 들어오게 서 주세요');
  const low=req.filter(i=>!vis(i));
  if(low.length)add('vis',low.length>=3?'몸 전체가 잘 보이게 서 주세요':'가려진 관절이 있어요 — 팔·다리가 보이게');
  const pts=req.map(i=>lm[i]).filter(p=>p&&(p.visibility||0)>=0.5);
  let cx=null; if(pts.length>=3){ const xs=pts.map(p=>p.x); cx=(Math.max(...xs)+Math.min(...xs))/2; }
  // 누운 검사는 몸이 영상의 '긴 변'을 따라 눕는다 → 긴 변 대비 크기로 본다.
  // (화면이 가로로 돌아간 기기든, 세로로 잠근 채 폰만 눕힌 기기든 같은 거리면 같은 값이 되게)
  const size0=NGM.bodySize(lm,asp);
  const size=size0==null?null:(view==='supine'?size0/Math.max(1,asp):size0);
  if(size!=null){ const sup=view==='supine';
    if(size<(sup?G.supMin:G.sizeMin))add('near','조금 더 가까이 와 주세요');
    else if(size>(sup?G.supMax:G.sizeMax))add('far','조금 더 뒤로 가 주세요'); }
  // 안내 방향은 '화면에 보이는 대로'. 전면 카메라는 미리보기가 좌우 반전이라 원본 좌표와 반대다
  // (예전: 화면 오른쪽에 치우친 사람에게 "오른쪽으로"라고 안내 → 따라가면 더 벗어남).
  if(cx!=null&&view!=='supine'&&Math.abs(cx-0.5)>G.centerTol){ const toRight=(cx<0.5)!==!!a.mirrored;
    add('center',toRight?'가운데로 — 화면 오른쪽으로 조금':'가운데로 — 화면 왼쪽으로 조금'); }
  if(a.level&&view!=='supine'){
    if(Math.abs(a.level.roll)>G.rollMax)add('roll',a.level.tilt>0?'폰이 오른쪽으로 기울었어요 — 수평으로':'폰이 왼쪽으로 기울었어요 — 수평으로');
    else if(Math.abs(a.level.pitch)>G.pitchMax)add('pitch',a.level.pitch>0?'폰이 뒤로 젖혀졌어요 — 똑바로 세워 주세요':'폰이 앞으로 숙여졌어요 — 똑바로 세워 주세요');
  }
  if(view==='side'&&lm[11]&&lm[12]&&lm[23]&&lm[24]){
    const sh={x:(lm[11].x+lm[12].x)/2*asp,y:(lm[11].y+lm[12].y)/2}, hp={x:(lm[23].x+lm[24].x)/2*asp,y:(lm[23].y+lm[24].y)/2};
    const torso=Math.hypot(sh.x-hp.x,sh.y-hp.y);
    if(torso>0&&tid==='lat'&&Math.abs(lm[11].x-lm[12].x)*asp/torso>G.sideYawMax)add('yaw','몸을 완전히 옆으로 돌려 서 주세요');
  }
  // 정지·인식 안정: 이 검사가 실제로 쓰는(보이는) 관절만 본다. 측면에서 가려진 쪽 관절은 모델의 추정값이라
  // 가만히 서 있어도 흔들리고, 겹쳐 보이는 좌우 어깨·골반 사이 거리는 0에 가까워 변동률이 터진다.
  const hist=a.hist||[], ht=(a.histT&&a.histT.length===hist.length)?a.histT:null;
  const CORE0=[11,12,23,24,25,26,27,28].filter(i=>req.indexOf(i)>=0), CORE=CORE0.length>=3?CORE0:[11,12,23,24,25,26,27,28];
  // 정지 창: 시각이 있으면 최근 0.4초(프레임이 드문 기기는 최근 4장), 없으면 최근 10장(초당 30장으로 가정).
  let win=hist.slice(-10), wt=null, ready=hist.length>=6;
  if(ht){ const tN=ht[ht.length-1]; let k=ht.length-1; while(k>0&&tN-ht[k-1]<=G.stillWin)k--;
    if(ht.length-k<4)k=Math.max(0,ht.length-4);
    win=hist.slice(k); wt=ht.slice(k); const span=tN-ht[k]; ready=win.length>=4&&span>=G.stillWin*0.6&&span<=1600; }
  else wt=win.map((_,i)=>i*1000/30);
  // 정지 = (1) 창의 앞 절반과 뒤 절반의 평균 위치 차이로 본 이동 속도가 초당 키의 4% 미만(약 초속 7cm)
  //        (2) 창 안에서의 위치 흩어짐이 키의 0.9% 미만(빠르게 왔다 갔다 하는 움직임은 (1)에서 상쇄되므로 따로 막는다)
  //  절반끼리 평균을 내면 프레임마다 튀는 인식 떨림은 상쇄되고 실제 이동만 남는다. 흩어짐 하나로만 재면 떨림과 느린 이동의
  //  크기가 비슷해서, 가만히 서 있어도 떨림이 조금 큰 기기에서는 '정지'가 안 나와 촬영이 되지 않는다.
  let still=false, spread=null, speed=null;
  if(ready){ const ref=size0||0.6, h=win.length>>1, A=win.slice(0,h), B=win.slice(win.length-h);
    const dtH=Math.max(1,mean(wt.slice(wt.length-h))-mean(wt.slice(0,h)))/1000; // 두 절반의 중심 시각 차(초)
    const vis5=p=>p&&(p.visibility||0)>.5;
    const grp=ids=>{ let sd0=0,dr=0,c=0; ids.forEach(i=>{ const ps=win.map(f=>f[i]).filter(vis5), pa=A.map(f=>f[i]).filter(vis5), pb=B.map(f=>f[i]).filter(vis5);
        if(ps.length>=3&&pa.length&&pb.length){ sd0+=Math.hypot(sd(ps.map(p=>p.x*asp))||0,sd(ps.map(p=>p.y))||0);
          dr+=Math.hypot((mean(pb.map(p=>p.x))-mean(pa.map(p=>p.x)))*asp,mean(pb.map(p=>p.y))-mean(pa.map(p=>p.y))); c++; } });
      return c?{spread:sd0/c/ref,speed:dr/c/ref/dtH}:null; };
    const body=grp(CORE);
    if(body){ spread=body.spread; speed=body.speed; still=speed<G.stillSpeed&&spread<G.stillSpreadMax; }
    // 측면 자세 검사는 귀-어깨 관계를 재므로 머리도 멈춰 있어야 한다(몸만 보면 고개를 움직이는 중에도 '정지'로 통과한다).
    // 머리는 두 점(코·보이는 쪽 귀)뿐이라 같은 떨림에도 값이 더 출렁인다 → 1.5배 기준으로 따로 본다.
    if(still&&tid==='lat'){ const ear=(lm[7]&&lm[8]&&(lm[8].visibility||0)>(lm[7].visibility||0))?8:7; const hd=grp([0,ear]);
      if(hd&&(hd.speed>=G.stillSpeed*G.stillHeadK||hd.spread>=G.stillSpreadMax*G.stillHeadK)){ still=false; spread=hd.spread; speed=hd.speed; } } }
  // wait = 아직 판단할 만큼 프레임이 쌓이지 않음(움직였다는 뜻이 아니다), still = 움직이는 중
  if(!ready)add('wait','그대로 잠시 멈춰 주세요'); else if(!still)add('still','그대로 잠시 멈춰 주세요');
  if(hist.length>=6){ const B=[[11,12],[23,24],[11,23],[12,24],[23,25],[24,26],[25,27],[26,28]].filter(([p,q2])=>CORE.indexOf(p)>=0&&CORE.indexOf(q2)>=0); let cs=0,cn=0;
    B.forEach(([p,q2])=>{ const ls=hist.slice(-6).map(f=>{ const A=f[p],Bq=f[q2]; return A&&Bq&&(A.visibility||0)>=.5&&(Bq.visibility||0)>=.5?Math.hypot((A.x-Bq.x)*asp,A.y-Bq.y):null; }).filter(x=>x!=null);
      if(ls.length>=4){ const m=mean(ls), sdv=sd(ls)||0; if(m>=0.04){ cs+=sdv/m; cn++; } } }); // 화면에서 너무 짧은 뼈는 제외(변동률이 의미 없다)
    if(cn&&cs/cn>G.boneCv)add('unstable','인식이 불안정해요 — 배경과 조명을 확인해 주세요'); }
  // size = 몸 크기(키/영상 높이, 누운 검사는 키/영상 긴 변). span 은 예전 이름(같은 값) — 저장된 촬영 조건·After 거리 비교가 쓴다.
  return {ok:!fails.length,fails,issue:fails.length?fails[0].msg:'',code:fails.length?fails[0].code:'',pct:Math.max(0,100-fails.length*20),size,span:size,cx,spread,speed};
};

root.NGM=NGM;
if(typeof module!=='undefined'&&module.exports)module.exports=NGM;
})(typeof window!=='undefined'?window:globalThis);
