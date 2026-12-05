// 측정 코어 단위 테스트 — `node --test tools/tests/`
// 원칙: 같은 자세는 프레임 비율·크기·위치·폰 기울기·좌우 반전과 무관하게 같은 값이 나와야 한다.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const NGM = require('../../core/measure.js');
const { D, pose, standing, supine, toPlane, project, mirrorX, FRAMES } = require('./skel.js');

const near = (a, b, tol, msg) => assert.ok(typeof a === 'number' && Math.abs(a - b) <= (tol == null ? 1e-6 : tol), `${msg || ''} 기대 ${b} 실제 ${a}`);
const ROLLS = [0, -3, 2.5, 7];
const SM = (lm, f, tid, roll) => NGM.staticMetrics(lm, f.W, f.H, { tid, roll });

test('어깨·골반 기울기: 프레임 비율·크기·위치·폰 기울기와 무관', () => {
  for (const view of ['front', 'back']) for (const f of FRAMES) for (const roll of ROLLS) {
    const J = pose.hipTilt(pose.shoulderTilt(standing(), 4), -2.5);
    const m = SM(project(toPlane(J, view), { ...f, roll }), f, view === 'front' ? 'ant' : 'post', roll);
    near(m.shoulderTilt, 4, 1e-6, `어깨 ${view} ${f.W}x${f.H} roll${roll}`);
    near(m.hipTilt, -2.5, 1e-6, `골반 ${view}`);
  }
});

test('폰 기울기를 보정하지 않으면 그대로 더해진다(보정이 실제로 일을 하는지 확인)', () => {
  const f = FRAMES[0], lm = project(toPlane(standing(), 'front'), { ...f, roll: 2 });
  near(SM(lm, f, 'ant', 0).shoulderTilt, 2, 1e-6);
  near(SM(lm, f, 'ant', 2).shoulderTilt, 0, 1e-6);
  near(SM(lm, f, 'ant', 0).spineAngle, -2, 1e-6);      // 정면에서 화면 시계 방향 = 피검자 왼쪽으로 기움
  near(SM(lm, f, 'ant', 2).spineAngle, 0, 1e-6);
});

test('체간 기울기 부호는 해부학적 좌우(정면·후면 동일)', () => {
  for (const view of ['front', 'back']) for (const f of FRAMES) {
    const m = SM(project(toPlane(pose.leanRight(standing(), 5), view), f), f, view === 'front' ? 'ant' : 'post', 0);
    near(m.spineAngle, 5, 1e-6, `체간 ${view}`);
  }
});

test('좌우 반전: 부호 있는 지표는 부호만 반대, 가동범위는 동일', () => {
  const f = FRAMES[0];
  const J = pose.abduct(pose.leanRight(pose.shoulderTilt(standing(), 3), 4), 'L', 130);
  const lm = project(toPlane(J, 'front'), f);
  const a = SM(lm, f, 'ant', 0), b = SM(NGM.swapLR(mirrorX(lm)), f, 'ant', 0);
  near(b.shoulderTilt, -a.shoulderTilt, 1e-6); near(b.spineAngle, -a.spineAngle, 1e-6);
  near(b.shoulderAbductionR, a.shoulderAbductionL, 1e-6);
});

test('좌우 라벨이 검사 방향과 어긋나면 교환된다(모델이 등을 앞으로 본 경우)', () => {
  const f = FRAMES[0], J = pose.shoulderTilt(standing(), 4);
  const good = project(toPlane(J, 'back'), f), bad = NGM.swapLR(good);   // 후면인데 정면처럼 라벨링
  const m = SM(bad, f, 'post', 0);
  near(m.shoulderTilt, 4, 1e-6); assert.equal(m._q.lrSwapped, true);
  assert.equal(SM(good, f, 'post', 0)._q.lrSwapped, undefined);
  assert.deepEqual(Object.keys(m).includes('_q'), false, '_q는 열거되지 않아야 한다');
});

test('전굴: 0~170° 단조 증가(90°에서 접히지 않음), 프레임·방향 무관', () => {
  for (const view of ['sideR', 'sideL']) for (const f of FRAMES) for (const roll of [0, 3]) {
    let prev = -1;
    for (let a = 0; a <= 170; a += 10) {
      const m = SM(project(toPlane(pose.flex(standing(), a), view), { ...f, roll }), f, 'trunk_l', roll);
      near(m.trunkFlex, a, 1e-6, `전굴 ${a} ${view} ${f.W}x${f.H}`);
      assert.ok(m.trunkFlex > prev - 1e-9); prev = m.trunkFlex;
    }
  }
});

test('팔 옆으로 들기: 몸통 축 기준(몸통을 기울여도 같은 값), 프레임 무관', () => {
  for (const view of ['front', 'back']) for (const f of FRAMES) for (const lean of [0, 8, -6]) for (const a of [20, 90, 147, 160, 175]) {
    const J = pose.leanRight(pose.abduct(standing(), 'L', a), lean);
    const m = SM(project(toPlane(J, view), f), f, view === 'front' ? 'ant' : 'sh_flex_l', 0);
    near(m.shoulderAbductionL, a, 1e-6, `외전 ${a} lean${lean} ${view} ${f.W}x${f.H}`);
  }
});

test('누워 다리 올리기: 폰을 세워 잠근 채 눕힌 프레임에서도 실제 각도(예전 90° 고정 버그)', () => {
  for (const f of FRAMES) for (const quarter of [0, 90, -90]) for (const side of ['L', 'R']) for (const raise of [20, 40, 60, 80, 90]) {
    const lm = project(supine({ side, raise }), { ...f, scale: f.scale * 0.9, quarter });
    for (const tid of ['slr_l', 'slr_r']) {
      const m = SM(lm, f, tid, 0), key = tid === 'slr_l' ? 'slrAngleL' : 'slrAngleR';
      near(m[key], raise, 1e-6, `SLR ${raise} ${side} q${quarter} ${f.W}x${f.H}`);
      near(m.slrOpp, 0, 1e-6);
      assert.equal(m[tid === 'slr_l' ? 'slrAngleR' : 'slrAngleL'], undefined, '좌우는 따로 — 반대쪽 키를 만들지 않는다');
    }
  }
  const bent = SM(project(supine({ side: 'L', raise: 85, kneeBend: 40 }), FRAMES[1]), FRAMES[1], 'slr_l', 0);
  assert.ok(bent._q.slrKnee < 150, '무릎 굽힘이 품질 정보로 남아야 한다');
});

test('거북목 각도: 방향·프레임 무관, 가려진 쪽 어깨 가시성이 오르내려도 값이 뛰지 않음', () => {
  const truth = Math.atan2(3, 20) * D; // 귀가 어깨보다 3cm 앞, 20cm 위
  for (const view of ['sideR', 'sideL']) for (const f of FRAMES) {
    const P = toPlane(pose.headForward(standing(), 3), view);
    const vals = [0.9, 0.45, 0.35, 0.1].map(v => SM(project(P, { ...f, vis: { 12: v, 8: v, 24: v } }), f, 'lat', 0).headOffsetAngle);
    vals.forEach(v => near(v, truth, 1e-6, `거북목 ${view}`));
  }
});

test('동작 분석: 팔 들기 — 반복 최대의 중앙값, 준비·종료 구간과 프레임 비율에 무관', () => {
  const peaks = [150, 156, 152];
  const seq = [];
  const add = a => seq.push(a);
  for (let i = 0; i < 12; i++) add(8);
  peaks.forEach(pk => { for (let a = 8; a <= pk; a += 6) add(a); for (let i = 0; i < 6; i++) add(pk); for (let a = pk; a >= 8; a -= 6) add(a); for (let i = 0; i < 5; i++) add(8); });
  for (const f of FRAMES) {
    const frames = seq.map((a, i) => ({ t: i * 33, lm: project(toPlane(pose.abduct(standing(), 'R', a), 'back'), f) }));
    const R = NGM.analyzeMotion('sh_flex_r', frames, { aspect: f.W / f.H });
    near(R.values.shoulderAbductionR, 152, 0.01, `외전 ${f.W}x${f.H}`);
    assert.equal(R.reps, 3);
    assert.equal(R.metrics.find(m => m.key === 'shoulderAbductionR').level, 'warn');
  }
});

test('동작 분석: 누워 다리 올리기 — 눕힌 폰 프레임에서도 실제 최대각, 좌우 키 분리', () => {
  for (const f of [FRAMES[0], FRAMES[1]]) for (const quarter of [0, 90, -90]) {
    const seq = []; for (let i = 0; i < 10; i++) seq.push(3); for (let a = 3; a <= 66; a += 3) seq.push(a); for (let i = 0; i < 12; i++) seq.push(66); for (let a = 66; a >= 3; a -= 4) seq.push(a);
    const frames = seq.map((a, i) => ({ t: i * 33, lm: project(supine({ side: 'L', raise: a }), { ...f, scale: f.scale * 0.9, quarter }) }));
    const R = NGM.analyzeMotion('slr_l', frames, { aspect: f.W / f.H });
    near(R.values.slrAngleL, 66, 0.01, `SLR q${quarter}`);
    assert.equal(R.values.slrAngleR, undefined);
    assert.equal(R.metrics.find(m => m.key === 'slrAngleL').level, 'warn');
  }
});

function squatSeq(maxKnee) { const s = []; for (let i = 0; i < 12; i++) s.push(0);
  for (let r = 0; r < 3; r++) { for (let k = 0; k <= maxKnee; k += 8) s.push(k); for (let i = 0; i < 6; i++) s.push(maxKnee); for (let k = maxKnee; k >= 0; k -= 8) s.push(k); for (let i = 0; i < 5; i++) s.push(0); }
  return s; }

test('동작 분석: 후면 스쿼트 — 발 간격이 넓은 정상 스쿼트를 무릎 모임으로 오판하지 않는다', () => {
  for (const stance of [20, 28, 33, 36, 40, 45]) for (const f of [FRAMES[0], FRAMES[1]]) {
    const mk = (k, kneeOut) => { const J = standing(); [27, 29, 31].forEach(i => J[i].bx = stance / 2); [28, 30, 32].forEach(i => J[i].bx = -stance / 2);
      [25].forEach(i => J[i].bx = stance / 2); [26].forEach(i => J[i].bx = -stance / 2);
      return project(toPlane(pose.armsOverhead(pose.squat(J, { knee: k, kneeOut }), 175), 'back'), f); };
    const seq = squatSeq(104);
    const normal = NGM.analyzeMotion('ohs_b', seq.map((k, i) => ({ t: i * 33, lm: mk(k, k / 104 * 3) })), { aspect: f.W / f.H });
    assert.equal(normal.metrics.find(m => m.key === 'kneeTrack').level, 'ok', `정상 스쿼트 발간격 ${stance}cm ${f.W}x${f.H}: ${normal.values.kneeTrack}`);
    const valgus = NGM.analyzeMotion('ohs_b', seq.map((k, i) => ({ t: i * 33, lm: mk(k, -k / 104 * stance * 0.22) })), { aspect: f.W / f.H });
    assert.notEqual(valgus.metrics.find(m => m.key === 'kneeTrack').level, 'ok', `무릎 모임 발간격 ${stance}cm: ${valgus.values.kneeTrack}`);
    assert.equal(normal.reps, 3);
  }
});

test('동작 분석: 측면 스쿼트 — 깊이는 무릎 굽힘 각, 팔 낙하는 앉은 구간에서만 평가', () => {
  for (const f of FRAMES) for (const view of ['sideR', 'sideL']) {
    const seq = squatSeq(104);
    // 시작·종료에는 팔을 내리고(20°), 스쿼트 중에는 머리 위(172°)
    const frames = seq.map((k, i) => { const armsUp = i > 8 && i < seq.length - 4;
      return { t: i * 33, lm: project(toPlane(pose.armsOverhead(pose.squat(standing(), { knee: k, shin: k * 0.3, trunk: k * 0.33 }), armsUp ? 172 : 20), view), f) }; });
    const R = NGM.analyzeMotion('ohs_l', frames, { aspect: f.W / f.H });
    near(R.values.squatDepth, 104, 0.01, `깊이 ${view} ${f.W}x${f.H}`);
    near(R.values.armDrop, 172, 0.01, '팔-몸통');
    near(R.values.trunkShin, 104 * 0.03, 0.01, '상체-정강이');
    assert.ok(R.metrics.every(m => m.level === 'ok'), JSON.stringify(R.metrics.map(m => [m.key, m.level])));
  }
});

test('동작 분석: 무릎 들기 — 서 있을 때 대비 골반 변화, 든 쪽 기준 부호', () => {
  const f = FRAMES[0];
  const seq = []; for (let i = 0; i < 12; i++) seq.push(0); for (let r = 0; r < 3; r++) { for (let a = 0; a <= 90; a += 10) seq.push(a); for (let i = 0; i < 8; i++) seq.push(90); for (let a = 90; a >= 0; a -= 10) seq.push(a); for (let i = 0; i < 5; i++) seq.push(0); }
  // 서 있을 때 이미 +2°(오른쪽이 높음). 왼 무릎을 들면 왼쪽 골반이 7° 더 내려감 → +9°
  const frames = seq.map((a, i) => ({ t: i * 33, lm: project(toPlane(pose.kneeUp(pose.hipTilt(standing(), 2 + 7 * a / 90), 'L', a), 'front'), f) }));
  const R = NGM.analyzeMotion('sku', frames, { aspect: f.W / f.H });
  near(R.values.skuPelvicDrop, 7, 0.05);
  assert.equal(R.metrics.find(m => m.key === 'skuPelvicDrop').level, 'warn');
  // 같은 영상을 오른 무릎 검사로 해석하면 '든 쪽 골반 들어올림'(음수)
  const Rr = NGM.analyzeMotion('sku_r', frames.map(x => ({ t: x.t, lm: NGM.swapLR(mirrorX(x.lm)) })), { aspect: f.W / f.H });
  near(Rr.values.skuPelvicDrop, 7, 0.05, '좌우 반전 영상은 같은 값');
});

test('판정·점수: 경계에서 연속, 단조, 3° 근처 1°에 점수가 100→0으로 무너지지 않음', () => {
  for (const k of Object.keys(NGM.DEF)) { const d = NGM.DEF[k]; let prev = null;
    for (let i = 0; i <= 400; i++) { const x = d.kind === 'min' ? d.ok + 20 - i * 0.2 : i * 0.1; const j = NGM.judge(k, x);
      assert.ok(j.pct >= 25 && j.pct <= 100);
      if (prev != null) { assert.ok(j.pct <= prev + 1e-9, `${k} 단조`); assert.ok(prev - j.pct <= 4, `${k} 급락 없음 (${prev}→${j.pct})`); }
      prev = j.pct; } }
  assert.equal(NGM.judge('shoulderTilt', 2.9).level, 'ok'); assert.equal(NGM.judge('shoulderTilt', -4).level, 'warn'); assert.equal(NGM.judge('shoulderTilt', 6).level, 'bad');
  assert.ok(NGM.judge('shoulderTilt', 3).pct - NGM.judge('shoulderTilt', 4).pct <= 15.001);
  assert.equal(NGM.judge('headOffsetAngle', -12).level, 'ok', '귀가 어깨보다 뒤는 문제 아님');
  assert.equal(NGM.judge('slrAngleL', 62, { romAdj: -10 }).level, 'ok');
  assert.equal(NGM.judge('unknown', 3).level, 'none');
  assert.equal(NGM.score({ shoulderAbductionL: 165, slrAngleL: 75 }), 100);
  assert.equal(NGM.score({}), null);
});

test('오차 감안 판정: 작은 각도는 기준을 "확실히" 넘을 때만 단계가 오른다', () => {
  const K = NGM.CONF_K;
  // 1회 촬영(오차 1.8°): 3.5°는 수평 범위, 6.5°부터 경계
  assert.equal(NGM.judge('shoulderTilt', 3.5, { u: 1.8 }).level, 'ok');
  assert.equal(NGM.judge('shoulderTilt', 3.5, { u: 1.8 }).raw, 'warn', '오차를 감안하지 않은 단계는 따로 돌려준다');
  assert.equal(NGM.judge('shoulderTilt', 3 + K * 1.8 + 0.1, { u: 1.8 }).level, 'warn');
  assert.equal(NGM.judge('shoulderTilt', -(5 + K * 1.8 + 0.1), { u: 1.8 }).level, 'bad');
  // 반복 촬영으로 오차가 줄면 같은 값도 더 일찍 드러난다
  assert.equal(NGM.judge('shoulderTilt', 4.5, { u: 0.72 }).level, 'warn');
  assert.equal(NGM.judge('shoulderTilt', 4.5, { u: 1.8 }).level, 'ok');
  // 큰 값(가동범위)·동작 지표에는 적용하지 않는다 — 화면에 숫자를 그대로 보여주는 항목과 판정이 어긋나면 안 된다
  assert.equal(NGM.judge('shoulderAbductionL', 158, { u: 3 }).level, 'warn');
  assert.equal(NGM.judge('kneeTrack', -12, { u: 4 }).level, 'warn');
  // 오차를 감안해도 점수는 연속·단조
  for (const k of ['shoulderTilt', 'spineAngle', 'headOffsetAngle', 'hipTilt']) { let prev = null;
    for (let i = 0; i <= 400; i++) { const j = NGM.judge(k, i * 0.1, { u: 1.5 });
      if (prev != null) { assert.ok(j.pct <= prev + 1e-9); assert.ok(prev - j.pct <= 4); } prev = j.pct; } }
  // 점수: 오차 안의 작은 기울기는 감점하지 않는다
  assert.equal(NGM.score({ shoulderTilt: 3.6, spineAngle: 0.5 }, { u: { shoulderTilt: 1.8, spineAngle: 1.5 } }), 100);
  assert.ok(NGM.score({ shoulderTilt: 3.6, spineAngle: 0.5 }) < 100);
  // 같은 사람(참값 3°)을 오차 1.2°로 3회 반복 촬영할 때 판정이 뒤집히는 비율: 예전 방식(값 그대로) 대비 크게 줄어야 한다
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += rnd(); return s - 6; };
  let flipOld = 0, flipNew = 0; const N = 4000, u3 = 1.2 / Math.sqrt(3);
  for (let i = 0; i < N; i++) { const m = 3 + gauss() * u3; if (NGM.judge('shoulderTilt', m).level !== 'ok') flipOld++; if (NGM.judge('shoulderTilt', m, { u: u3 }).level !== 'ok') flipNew++; }
  assert.ok(flipOld / N > 0.4, '값 그대로 판정하면 절반 가까이 "기울어짐"');
  assert.ok(flipNew / N < 0.08, `오차 감안 판정은 드물게만 "기울어짐" (${(flipNew / N * 100).toFixed(1)}%)`);
});

test('변화 판정: 측정 오차 안이면 "변화 없음"', () => {
  assert.equal(NGM.change('shoulderTilt', 4, 3).verdict, 'same');
  assert.equal(NGM.change('shoulderTilt', -6, 1).verdict, 'better');
  assert.equal(NGM.change('shoulderTilt', 1, -6).verdict, 'worse');
  assert.equal(NGM.change('slrAngleL', 60, 64).verdict, 'same');
  assert.equal(NGM.change('slrAngleL', 55, 72).verdict, 'better');
  assert.equal(NGM.change('headOffsetAngle', 20, 8).verdict, 'better');
  assert.equal(NGM.change('shoulderTilt', 4, undefined).verdict, 'na');
});

test('기울기: beta·gamma → 영상 좌우 기울기·앞뒤 숙임 (화면 방향·카메라 방향 포함)', () => {
  // 위 방향 벡터(기기 좌표)를 직접 만들고 표준 회전행렬의 역으로 beta·gamma를 구해 넣는다
  const bg = (ux, uy, uz) => ({ beta: Math.asin(uy) * D, gamma: Math.atan2(-ux, uz) * D });
  for (const phi of [-6, -2, 0, 1.5, 4]) for (const psi of [-8, 0.5, 10]) {     // phi: 화면을 보는 사람 기준 시계 방향 회전, psi: 뒤로 젖힘
    const c = Math.cos(psi / D), ux = -Math.sin(phi / D) * c, uy = Math.cos(phi / D) * c, uz = Math.sin(psi / D);
    const { beta, gamma } = bg(ux, uy, uz);
    const back = NGM.gravity(beta, gamma, 0, false), front = NGM.gravity(beta, gamma, 0, true);
    near(back.tilt, phi, 1e-6); near(back.roll, -phi, 1e-6); near(front.roll, phi, 1e-6);
    near(back.pitch, -psi, 1e-6); near(front.pitch, psi, 1e-6);
    // 가로 화면(기기를 반시계로 90° 돌림, screenAngle 90): 기기 x축이 위
    const L = bg(uy, -ux, uz), land = NGM.gravity(L.beta, L.gamma, 90, false);
    near(land.tilt, phi, 1e-6, `가로 phi${phi}`); near(land.roll, -phi, 1e-6);
  }
  const laid = NGM.gravity(0.5, -89.5, 0, false);      // 세로 잠금 상태로 왼쪽으로 눕힘
  assert.ok(Math.abs(Math.abs(laid.roll) - 90) < 2);
  assert.equal(NGM.gravity(null, 3, 0, false), null);
  assert.equal(NGM.gravity(0, 0, 0, false).flat, true, '바닥에 눕힌 폰');
});

test('다중 인식 변형본: 역변환은 항등, 반전 짝이 닫혀 있음(좌우 반전 불변)', () => {
  const lm = project(toPlane(pose.shoulderTilt(standing(), 3), 'front'), FRAMES[0]);
  for (const v of NGM.TTA) { const back = NGM.ttaInvert(NGM.ttaForward(lm, v), v);
    back.forEach((p, i) => { near(p.x, lm[i].x, 1e-9); near(p.y, lm[i].y, 1e-9); });
    assert.ok(NGM.TTA.some(w => w[0] === v[0] && w[1] === v[1] && w[2] === v[2] && w[3] === 1 - v[3]), '반전 짝 없음'); }
  const m = NGM.medianPose(NGM.TTA.map(v => NGM.ttaInvert(NGM.ttaForward(lm, v), v)));
  near(m.lm[11].x, lm[11].x, 1e-9); near(m.spread[11], 0, 1e-9); assert.equal(m.n, NGM.TTA.length);
});

test('촬영 게이트: 필수 조건 전부 통과해야 한다(한 항목만 실패해도 막힘)', () => {
  const f = FRAMES[0], lm = project(toPlane(standing(), 'front'), { ...f, scale: 4.6 });
  const still = Array.from({ length: 8 }, () => lm);
  const g = NGM.gate({ lm, tid: 'ant', hist: still, aspect: f.W / f.H, level: { roll: 0.5, tilt: -0.5, pitch: 2 } });
  assert.equal(g.ok, true, JSON.stringify(g.fails));
  const moving = Array.from({ length: 8 }, (_, i) => project(toPlane(standing(), 'front'), { ...f, scale: 4.6, tx: i * 12 }));
  const gm = NGM.gate({ lm: moving[7], tid: 'ant', hist: moving, aspect: f.W / f.H });
  assert.equal(gm.ok, false); assert.equal(gm.code, 'still', '움직이는 중에는 통과하면 안 된다(예전 80점 통과 버그)');
  assert.equal(NGM.gate({ lm, tid: 'ant', hist: still, aspect: f.W / f.H, level: { roll: 5, tilt: -5, pitch: 0 } }).code, 'roll');
  assert.equal(NGM.gate({ lm, tid: 'ant', hist: still, aspect: f.W / f.H, level: { roll: 0, tilt: 0, pitch: -20 } }).code, 'pitch');
  const far = project(toPlane(standing(), 'front'), { ...f, scale: 2.5 });
  assert.equal(NGM.gate({ lm: far, tid: 'ant', hist: Array(8).fill(far), aspect: f.W / f.H }).code, 'near');
  const close = project(toPlane(standing(), 'front'), { ...f, scale: 6.6 });
  assert.equal(NGM.gate({ lm: close, tid: 'ant', hist: Array(8).fill(close), aspect: f.W / f.H }).code, 'far');
  const off = project(toPlane(standing(), 'front'), { ...f, scale: 4.6, tx: 190 });
  assert.equal(NGM.gate({ lm: off, tid: 'ant', hist: Array(8).fill(off), aspect: f.W / f.H }).code, 'center');
  const hidden = project(toPlane(standing(), 'front'), { ...f, scale: 4.6, vis: { 27: 0.2, 28: 0.2, 25: 0.3 } });
  assert.equal(NGM.gate({ lm: hidden, tid: 'ant', hist: Array(8).fill(hidden), aspect: f.W / f.H }).code, 'vis');
  // 측면: 가려진 쪽 관절은 요구하지 않는다
  const side = project(toPlane(standing(), 'sideR'), { ...f, scale: 4.6, vis: { 12: 0.2, 24: 0.2, 26: 0.2, 28: 0.2 } });
  assert.equal(NGM.gate({ lm: side, tid: 'lat', hist: Array(8).fill(side), aspect: f.W / f.H }).ok, true);
});

test('촬영 게이트 — 몸 크기: 자세·방향·검사가 달라도 같은 거리면 같은 판정', () => {
  const f = FRAMES[0], asp = f.W / f.H, gate = (lm, tid) => NGM.gate({ lm, tid, hist: Array(8).fill(lm), aspect: asp });
  const P = (J, view, sc, extra) => project(toPlane(J, view), { ...f, scale: sc, ...(extra || {}) });
  // 같은 사람·같은 거리(4.6px/cm ≈ 키가 화면의 61%): 서기·옆·뒤·팔 들기·숙이기 모두 같은 크기로 추정
  const cases = { ant: P(standing(), 'front', 4.6), post: P(standing(), 'back', 4.6), lat: P(standing(), 'sideR', 4.6),
    sh_flex_l: P(pose.abduct(standing(), 'L', 20), 'back', 4.6), trunk_l: P(pose.flex(standing(), 90), 'sideR', 4.6), trunk_b: P(pose.flex(standing(), 80), 'back', 4.6),
    ohs_l: P(pose.armsOverhead(standing(), 175), 'sideR', 4.6), sku: P(standing(), 'front', 4.6) };
  for (const [tid, lm] of Object.entries(cases)) { const g = gate(lm, tid);
    near(g.size, 170 * 4.6 / f.H, 0.03, `${tid} 크기 추정 ${g.size}`);
    assert.ok(!g.fails.some(x => x.code === 'near' || x.code === 'far'), `${tid}: 적정 거리인데 ${JSON.stringify(g.fails)}`); }
  // 너무 가깝거나 멀면 검사 종류와 무관하게 같은 경계에서 걸린다(예전: 후면은 정면보다 12% 더 가까워도 통과, 전굴은 적정 거리에서 "더 가까이")
  for (const [tid, view, J] of [['ant', 'front', standing()], ['post', 'back', standing()], ['sh_flex_l', 'back', standing()], ['trunk_l', 'sideR', pose.flex(standing(), 90)]]) {
    assert.ok(gate(P(J, view, 6.0), tid).fails.some(x => x.code === 'far'), `${tid} 가까움(키 80%)`);
    assert.ok(gate(P(J, view, 3.0), tid).fails.some(x => x.code === 'near'), `${tid} 멂(키 40%)`);
    assert.ok(!gate(P(J, view, 5.4), tid).fails.some(x => x.code === 'far' || x.code === 'near'), `${tid} 상한 안(키 72%)`); }
  // 한쪽 뼈가 카메라 쪽으로 향해 짧게 찍혀도(무릎 들기) 크기 추정은 유지
  near(NGM.bodySize(P(pose.kneeUp(standing(), 'L', 80), 'front', 4.6), asp), 170 * 4.6 / f.H, 0.03);
  // 가이드 박스 높이 = 허용 최대 크기
  near(NGM.GUIDE.bottom - NGM.GUIDE.top, NGM.GATE.sizeMax, 1e-9);
  // 누운 검사: 폰을 눕혀 몸이 영상의 긴 변을 따라 누움
  const sup = sc => project(supine({ side: 'L', raise: 0 }), { W: 720, H: 1280, scale: sc, quarter: 90 });
  assert.ok(!gate(sup(6), 'slr_l').fails.some(x => x.code === 'near' || x.code === 'far'), JSON.stringify(gate(sup(6), 'slr_l')));
  assert.ok(gate(sup(4), 'slr_l').fails.some(x => x.code === 'near'));
  // 화면이 가로로 돌아간 기기(태블릿·회전 잠금 해제 폰): 같은 거리면 같은 값·같은 판정 — 다리를 올려도 그대로
  const gl = (lm) => NGM.gate({ lm, tid: 'slr_l', hist: Array(8).fill(lm), aspect: 1280 / 720 });
  for (const raise of [0, 45, 85]) for (const sc of [4, 6, 7.2]) {
    const a = gate(project(supine({ side: 'L', raise }), { W: 720, H: 1280, scale: sc, quarter: 90 }), 'slr_l');
    const b = gl(project(supine({ side: 'L', raise }), { W: 1280, H: 720, scale: sc }));
    near(b.size, a.size, 0.01, `누운 검사 크기: 세로 잠금 ${a.size} vs 가로 화면 ${b.size} (올림 ${raise}°, ${sc}px/cm)`);
    near(a.size, 170 * sc / 1280, 0.03, '긴 변 대비 키');
    const dist = g => (g.fails.find(x => x.code === 'near' || x.code === 'far') || {}).code || 'ok';
    assert.equal(dist(b), dist(a), `거리 판정이 화면 방향에 따라 달라지면 안 된다(올림 ${raise}°, ${sc}px/cm)`);
    assert.equal(dist(a), sc === 4 ? 'near' : 'ok');
  }
});

test('촬영 게이트 — 측면: 가려진 쪽 관절이 흔들려도 보이는 쪽이 가만히 있으면 통과', () => {
  const f = FRAMES[0], asp = f.W / f.H;
  // 정측면: 좌우 어깨·골반이 거의 겹침(폭 ≈ 0). 가려진 오른쪽 관절은 가시성은 낮지 않게 나오지만 프레임마다 1~2% 튄다.
  const base = project(toPlane(standing(), 'sideR'), { ...f, scale: 4.6 });
  let seed = 3; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  const hist = Array.from({ length: 8 }, () => base.map((p, i) => [12, 14, 16, 24, 26, 28, 30, 32].includes(i) ? { ...p, x: p.x + rnd() * 0.03, y: p.y + rnd() * 0.02, visibility: 0.55 } : { ...p }));
  const g = NGM.gate({ lm: hist[7], tid: 'lat', hist, aspect: asp });
  assert.equal(g.ok, true, JSON.stringify(g.fails));
  // 보이는 쪽이 움직이면 막는다
  const mov = hist.map((h, k) => h.map((p, i) => [11, 23, 25, 27].includes(i) ? { ...p, x: p.x + k * 0.01 } : p));
  assert.ok(NGM.gate({ lm: mov[7], tid: 'lat', hist: mov, aspect: asp }).fails.some(x => x.code === 'still'));
});
