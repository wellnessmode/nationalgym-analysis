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
  assert.equal(NGM.change('shoulderTilt', NaN, 3).verdict, 'na', '숫자가 아닌 입력을 "악화"로 내면 안 된다');
  // 정상 범위 안에서의 움직임은 변화가 아니다(판정이 둘 다 정상인데 "악화"가 뜨면 안 된다)
  assert.equal(NGM.change('headOffsetAngle', -14, -2).verdict, 'same', '귀가 어깨보다 뒤: 둘 다 정상');
  assert.equal(NGM.change('headOffsetAngle', -2, -14).verdict, 'same');
  assert.equal(NGM.change('headOffsetAngle', 10, -14, 3, 3).verdict, 'same', '오차를 감안하면 10°도 기준 범위 — 24° 개선이 아니다');
  assert.equal(NGM.change('headOffsetAngle', 10, -14, 3, 3).bothOk, true);
  assert.equal(NGM.change('kneeTrack', 15, 2).verdict, 'same', '무릎 간격 +15% → +2%: 둘 다 정상');
  assert.equal(NGM.change('kneeTrack', -30, 0).verdict, 'better');
  assert.equal(NGM.change('trunkShin', -8, 10).verdict, 'same');
  assert.equal(NGM.change('armDrop', 172, 155).verdict, 'same');
  assert.equal(NGM.change('shoulderTilt', 2.6, 0.2, 0.72, 0.72).verdict, 'same', '둘 다 수평 범위면 변화 없음');
  assert.equal(NGM.change('shoulderTilt', 6, 1, 0.72, 0.72).verdict, 'better'); near(NGM.change('shoulderTilt', 6, 1, 0.72, 0.72).delta, -5, 1e-9, '보여 주는 차이는 실제 차이');
  // 가동범위는 목표를 넘은 뒤의 변화도 변화다(숫자를 그대로 보여 주는 항목)
  assert.equal(NGM.change('shoulderAbductionL', 162, 176).verdict, 'better');
  assert.equal(NGM.change('shoulderAbductionL', 176, 162).verdict, 'worse');
  // 기운 쪽만 반대로 바뀐 경우: 좋아진 것도 나빠진 것도 아니지만 '변화 없음'도 아니다
  assert.equal(NGM.change('shoulderTilt', 6, -6, 0.72, 0.72).verdict, 'flip');
  assert.equal(NGM.change('shoulderTilt', 2, -2, 0.72, 0.72).verdict, 'same', '정상 범위 안에서 방향만 바뀐 것은 변화가 아니다');
  assert.equal(NGM.change('shoulderTilt', 6, -1, 0.72, 0.72).verdict, 'better');
  // 판정 단계가 바뀐 변화(주의 → 정상)는 실제 차이로 본다 — 표에는 단계가 바뀌었는데 "변화 없음"이면 안 된다
  assert.equal(NGM.change('trunkShin', 30, 10, 5, 5).verdict, 'better'); assert.equal(NGM.change('trunkShin', 10, 30, 5, 5).verdict, 'worse');
  assert.equal(NGM.change('kneeTrack', -16, 0, 4, 4).verdict, 'better');
  assert.equal(NGM.change('headOffsetAngle', 12, 2, 1.8, 1.8).verdict, 'better');
  assert.equal(NGM.change('trunkShin', 30, 10, 5, 5).bothOk, false);
  // '방향 바뀜'은 둘 다 정상이 아닐 때, 판정 단계가 같을 때만
  for (const [b, a, u] of [[3.5, -3.5, 1.2], [4, -4, 1.8], [3.4, -3.3, 0.72]]) { const c = NGM.change('shoulderTilt', b, a, u, u);
    assert.equal(c.verdict, 'same', `${b} → ${a} (오차 ${u}): 둘 다 수평 범위인데 '${c.verdict}'`); assert.equal(c.bothOk, true); }
  for (const [b, a] of [[3.5, -5.4], [-4, 5.9]]) { const c = NGM.change('shoulderTilt', b, a, 0.72, 0.72);
    assert.notEqual(c.verdict, 'flip', `${b} → ${a}: 단계가 바뀌는데(정상 → 주의) "크기는 비슷"이라고 하면 안 된다`); assert.notEqual(c.lvB, c.lvA); }
  // 가동범위는 연령 보정 목표가 달라도 실제 차이로 본다
  assert.equal(NGM.change('slrAngleL', 62, 75, 4, 4, { romAdj: -10 }).verdict, 'better');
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

// ───────── 검토에서 나온 약점들(동작 분석의 견고성 · 프레임률 독립성) ─────────
test('동작 분석: 스쿼트 — 서 있는 동안 발목이 한두 프레임 안 보여도 반복이 하나 더 세어지지 않는다', () => {
  const f = FRAMES[0], seq = squatSeq(104);
  const mk = (k, vis) => project(toPlane(pose.armsOverhead(pose.squat(standing(), { knee: k, shin: k * 0.3, trunk: k * 0.33 }), 172), 'sideR'), { ...f, vis });
  const clean = NGM.analyzeMotion('ohs_l', seq.map((k, i) => ({ t: i * 33, lm: mk(k) })), { aspect: f.W / f.H });
  // 반복 사이 서 있는 구간의 두 프레임에서 발목 가시성이 떨어짐
  const idx = seq.map((k, i) => (k === 0 && i > 20 ? i : -1)).filter(i => i >= 0).slice(2, 4);
  const drop = NGM.analyzeMotion('ohs_l', seq.map((k, i) => ({ t: i * 33, lm: mk(k, idx.includes(i) ? { 27: 0.3, 28: 0.3 } : undefined) })), { aspect: f.W / f.H });
  assert.equal(clean.reps, 3); assert.equal(drop.reps, 3, '가짜 반복'); assert.equal(drop.segReps, 3);
  near(drop.values.squatDepth, clean.values.squatDepth, 1e-6);
  // 발이 영상에서 잘려 발목이 끝까지 안 보이면 골반 높이만으로 센다(영상 전체에 같은 척도)
  // (합성 투영은 프레임마다 몸을 가운데로 다시 맞추므로, 발목 위치를 고정해 실제 영상처럼 골반만 내려가게 한다)
  const y0 = project(toPlane(standing(), 'back'), f)[27].y;
  const cutFrames = seq.map((k, i) => { const lm = project(toPlane(pose.squat(standing(), { knee: k }), 'back'), { ...f, vis: { 27: 0.1, 28: 0.1, 29: 0.1, 30: 0.1, 31: 0.1, 32: 0.1 } }); const dy = y0 - lm[27].y; return { t: i * 33, lm: lm.map(p => p ? { ...p, y: p.y + dy } : p) }; });
  const cut = NGM.analyzeMotion('ohs_b', cutFrames, { aspect: f.W / f.H });
  assert.equal(cut.reps, 3, '발목 없이도 3회');
});

test('동작 분석: 스쿼트 — 반복마다 깊이가 다르면 가운데 값(얕은 반복을 빼고 깊은 것만 남기지 않는다)', () => {
  const f = FRAMES[0], seq = []; for (let i = 0; i < 12; i++) seq.push(0);
  for (const mx of [112, 100, 88]) { for (let k = 0; k <= mx; k += 8) seq.push(k); for (let i = 0; i < 8; i++) seq.push(mx); for (let k = mx; k >= 0; k -= 8) seq.push(k); for (let i = 0; i < 5; i++) seq.push(0); }
  const R = NGM.analyzeMotion('ohs_l', seq.map((k, i) => ({ t: i * 33, lm: project(toPlane(pose.armsOverhead(pose.squat(standing(), { knee: k, shin: k * 0.3, trunk: k * 0.33 }), 172), 'sideR'), f) })), { aspect: f.W / f.H });
  assert.equal(R.reps, 3);
  near(R.values.squatDepth, 100, 0.5, `세 번(112·100·88)의 가운데 값이어야 한다 — 실제 ${R.values.squatDepth}`);
});

test('팔 옆으로 들기: 몸통 관절 하나의 가시성이 떨어져도 값이 튀지 않는다(축 정의 고정)', () => {
  for (const f of [FRAMES[0], FRAMES[1]]) for (const a of [60, 120, 165]) {
    const J = pose.abduct(standing(), 'R', a);
    const full = SM(project(toPlane(J, 'back'), f), f, 'sh_flex_r', 0).shoulderAbductionR;
    for (const j of [11, 23, 24]) { const dim = SM(project(toPlane(J, 'back'), { ...f, vis: { [j]: 0.3 } }), f, 'sh_flex_r', 0).shoulderAbductionR;
      near(dim, full, 1e-6, `외전 ${a}° — 관절 ${j} 가시성 0.3`); }
    near(full, a, 1e-6);
  }
});

test('동작 분석: 누워 다리 올리기 — 끝나고 일어나 앉는 동작을 최대각으로 잡지 않는다', () => {
  const sitUp = (P, deg) => { const o = {}; for (const k in P) o[k] = { ...P[k] }; const hx = 80, hy = 12;
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].forEach(i => { const p = o[i]; if (!p) return; const dx = p.X - hx, dy = p.Y - hy, t = -deg / D;
      p.X = hx + dx * Math.cos(t) - dy * Math.sin(t); p.Y = hy + dx * Math.sin(t) + dy * Math.cos(t); }); return o; };
  for (const f of [FRAMES[0], FRAMES[1]]) for (const quarter of [0, 90]) {
    const seq = []; for (let i = 0; i < 10; i++) seq.push([3, 0]); for (let a = 3; a <= 66; a += 3) seq.push([a, 0]); for (let i = 0; i < 12; i++) seq.push([66, 0]); for (let a = 66; a >= 3; a -= 4) seq.push([a, 0]);
    for (let i = 0; i < 6; i++) seq.push([3, 0]); for (let s = 0; s <= 80; s += 8) seq.push([3, s]); for (let i = 0; i < 10; i++) seq.push([3, 80]); // 일어나 앉음(다리는 바닥)
    const frames = seq.map(([a, s], i) => ({ t: i * 33, lm: project(sitUp(supine({ side: 'L', raise: a, opp: a === 3 ? 3 : 0 }), s), { ...f, scale: f.scale * 0.8, quarter }) }));
    const R = NGM.analyzeMotion('slr_l', frames, { aspect: f.W / f.H });
    near(R.values.slrAngleL, 66, 0.01, `SLR q${quarter} ${f.W}x${f.H} — 일어나 앉은 80°가 섞이면 안 된다`);
    assert.ok(R.upright >= 10, '일어나 앉은 프레임 수가 기록된다');
    assert.equal(R.values.slrOpp, undefined, '반대 다리 들림으로도 오인하지 않는다');
    // 실시간 대표 장면 선택용: 누운 방향에서 벗어난 프레임을 가려낼 수 있어야 한다
    const tv = frames.map(x => NGM.trunkDir(x.lm, f.W / f.H)), bx = NGM.util.med(tv.map(v => v.x)), by = NGM.util.med(tv.map(v => v.y));
    const dev = tv.map(v => NGM.geom.between(v.x, v.y, bx, by));
    assert.ok(dev.slice(0, 50).every(d => d < 3) && dev[dev.length - 1] > 70, '몸통 방향 이탈각');
  }
});

test('촬영 게이트 — 정지: 같은 속도면 프레임률이 달라도 같은 판정(예전: 초당 30장에서는 움직여도 통과)', () => {
  const f = FRAMES[0], asp = f.W / f.H, sc = 4.6, stature = 170 * sc; // px
  // speed: 초당 키의 몇 배로 옆으로 움직이는가. jitter: 인식 떨림(키 대비 표준편차)
  const run = (fps, speed, jitter, secs) => { let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
    const n = Math.round(fps * (secs || 1)), hist = [], histT = [];
    for (let i = 0; i < n; i++) { const t = i * 1000 / fps; const lm = project(toPlane(standing(), 'front'), { ...f, scale: sc, tx: speed * stature * t / 1000 - 20 })
        .map(p => p ? { ...p, x: p.x + rnd() * 3.46 * (jitter || 0) * stature / f.W, y: p.y + rnd() * 3.46 * (jitter || 0) * stature / f.H } : p);
      hist.push(lm); histT.push(t); }
    const k = Math.max(0, n - 30); const g = NGM.gate({ lm: hist[n - 1], tid: 'ant', hist: hist.slice(k), histT: histT.slice(k), aspect: asp });
    return (g.fails.find(x => x.code === 'still' || x.code === 'wait') || {}).code || 'ok'; };
  for (const fps of [5, 8, 10, 15, 30, 60]) {
    assert.equal(run(fps, 0, 0.001), 'ok', `가만히 서 있음(떨림 0.1%) ${fps}fps`);
    assert.equal(run(fps, 0, 0.003), 'ok', `가만히 서 있음(떨림 0.3%) ${fps}fps`);
    assert.equal(run(fps, 0.012, 0.001), 'ok', `자연스러운 흔들림 수준(초속 2cm) ${fps}fps`);
    assert.equal(run(fps, 0.10, 0.001), 'still', `초속 17cm로 이동 중 ${fps}fps`);
    assert.equal(run(fps, 0.06, 0.001), 'still', `초속 10cm로 이동 중 ${fps}fps`);
  }
  // 아직 프레임이 덜 쌓였으면 '움직임'이 아니라 '대기'
  assert.equal(run(30, 0, 0.001, 0.1), 'wait'); assert.equal(run(10, 0, 0.001, 0.15), 'wait');
  // 시각 정보 없이 호출하면(예전 방식) 최근 10장으로 판단
  const lm = project(toPlane(standing(), 'front'), { ...f, scale: sc });
  assert.equal(NGM.gate({ lm, tid: 'ant', hist: Array(4).fill(lm), aspect: asp }).fails.some(x => x.code === 'wait'), true);
  assert.equal(NGM.gate({ lm, tid: 'ant', hist: Array(8).fill(lm), aspect: asp }).ok, true);
});

test('자세 풀기 감지: 제자리걸음·무릎 굽히기는 잡고, 서서 흔들리는 정도나 한 관절 오인식은 잡지 않는다', () => {
  const f = FRAMES[0], asp = f.W / f.H, P = (J, extra) => project(toPlane(J, 'front'), { ...f, scale: 4.6, ...(extra || {}) });
  const ref = P(standing()), G = NGM.GATE.resetShift;
  near(NGM.poseShift(ref, ref, asp, 'ant'), 0, 1e-12);
  assert.ok(NGM.poseShift(ref, P(pose.kneeUp(standing(), 'L', 30)), asp, 'ant') >= G, '한 발 들기(제자리걸음)');
  assert.ok(NGM.poseShift(ref, P(pose.squat(standing(), { knee: 45 })), asp, 'ant') >= G, '무릎 굽혔다 펴기');
  assert.ok(NGM.poseShift(project(toPlane(standing(), 'sideR'), { ...f, scale: 4.6 }), project(toPlane(pose.kneeUp(standing(), 'L', 20), 'sideR'), { ...f, scale: 4.6 }), asp, 'lat') >= G, '측면에서 한 발 들기');
  assert.ok(NGM.poseShift(ref, P(standing(), { tx: 0.05 * 170 * 4.6 }), asp, 'ant') >= G, '옆으로 한 뼘(키의 5%) 이동');
  assert.ok(NGM.poseShift(ref, P(standing(), { tx: 0.012 * 170 * 4.6 }), asp, 'ant') < G, '서서 흔들림(2cm)');
  assert.ok(NGM.poseShift(ref, P(pose.shoulderTilt(standing(), 3)), asp, 'ant') < G, '어깨만 조금 움직임');
  const glitch = ref.map((p, i) => i === 27 ? { ...p, x: p.x + 0.08 } : p);
  assert.ok(NGM.poseShift(ref, glitch, asp, 'ant') < G, '한 관절만 튄 오인식');
  // 크기와 무관(가까이 서도 멀리 서도 같은 값)
  const a = NGM.poseShift(P(standing()), P(pose.kneeUp(standing(), 'L', 30)), asp, 'ant');
  const b = NGM.poseShift(project(toPlane(standing(), 'front'), { ...f, scale: 3.6 }), project(toPlane(pose.kneeUp(standing(), 'L', 30), 'front'), { ...f, scale: 3.6 }), asp, 'ant');
  near(a, b, 0.004);
});

test('다중 인식: 변형본 절반의 좌우 라벨이 뒤바뀌어도 중앙값이 무너지지 않는다', () => {
  const f = FRAMES[0];
  for (const [tid, view] of [['ant', 'front'], ['post', 'back']]) {
    const truth = project(toPlane(pose.shoulderTilt(standing(), 2), view), f);
    for (const nSwap of [1, 3, 4, 5, 8]) {
      const sets = Array.from({ length: 8 }, (_, i) => { const s = truth.map(p => ({ ...p, x: p.x + (i - 3.5) * 1e-4 })); return i < nSwap ? NGM.swapLR(s) : s; });
      const naive = NGM.medianPose(sets).lm, fixed = NGM.medianPose(NGM.alignSets(sets, tid)).lm;
      const w = lm => Math.abs(lm[11].x - lm[12].x), w0 = w(truth);
      near(w(fixed), w0, 2e-3, `${tid} ${nSwap}/8 뒤바뀜: 어깨 폭`);
      const a = SM(fixed, f, tid, 0), b = SM(truth, f, tid, 0);
      near(a.shoulderTilt, b.shoulderTilt, 0.05, `${tid} ${nSwap}/8 어깨 기울기`);
      if (nSwap === 4) assert.ok(w(naive) < w0 * 0.2, '정렬하지 않으면 폭이 무너진다는 것을 이 테스트가 실제로 잡는지');
    }
  }
});

test('동작 분석: 누워 다리 올리기 — 어깨를 들거나 앉은 채로 시작해도 각도가 부풀지 않는다(누운 몸통 방향이 기준축)', () => {
  const lift = (P, deg) => { const o = {}; for (const k in P) o[k] = { ...P[k] }; const hx = 80, hy = 12, t = -deg / D;
    for (let i = 0; i <= 22; i++) { const p = o[i]; if (!p) continue; const dx = p.X - hx, dy = p.Y - hy; p.X = hx + dx * Math.cos(t) - dy * Math.sin(t); p.Y = hy + dx * Math.sin(t) + dy * Math.cos(t); } return o; };
  for (const f of [FRAMES[0], FRAMES[1]]) for (const quarter of [0, 90]) {
    const run = seq => NGM.analyzeMotion('slr_l', seq.map(([a, s], i) => ({ t: i * 33, lm: project(lift(supine({ side: 'L', raise: a }), s), { ...f, scale: f.scale * 0.8, quarter }) })), { aspect: f.W / f.H });
    // 다리 58°, 정점에서 어깨를 12° 듦 → 예전에는 70°(정상)로 나왔다
    const a = []; for (let i = 0; i < 12; i++) a.push([2, 0]); for (let x = 2; x <= 58; x += 4) a.push([x, 0]); for (let i = 0; i < 12; i++) a.push([58, 12]); for (let x = 58; x >= 2; x -= 4) a.push([x, 0]); for (let i = 0; i < 8; i++) a.push([2, 0]);
    const A = run(a); near(A.values.slrAngleL, 58, 0.6, `어깨 12° 들기 q${quarter}`); assert.equal(A.metrics.find(m => m.key === 'slrAngleL').level, 'warn');
    // 앉은 채(80°)로 녹화를 시작한 뒤 누워서 48°까지 올림 → 예전에는 83°(정상)
    const b = []; for (let i = 0; i < 8; i++) b.push([2, 80]); for (let s = 80; s >= 0; s -= 10) b.push([2, s]); for (let i = 0; i < 10; i++) b.push([2, 0]); for (let x = 2; x <= 48; x += 3) b.push([x, 0]); for (let i = 0; i < 12; i++) b.push([48, 0]); for (let x = 48; x >= 2; x -= 3) b.push([x, 0]); for (let i = 0; i < 10; i++) b.push([2, 0]);
    const B = run(b); near(B.values.slrAngleL, 48, 0.6, `앉은 채 시작 q${quarter}`); assert.equal(B.metrics.find(m => m.key === 'slrAngleL').level, 'bad');
    // 실시간 정점 선택용 값도 같은 기준
    const tv = a.map(([x, s]) => NGM.trunkDir(project(lift(supine({ side: 'L', raise: x }), s), { ...f, scale: f.scale * 0.8, quarter }), f.W / f.H));
    const base = { x: NGM.util.med(tv.map(v => v.x)), y: NGM.util.med(tv.map(v => v.y)) };
    near(NGM.slrRaise(project(lift(supine({ side: 'L', raise: 58 }), 12), { ...f, scale: f.scale * 0.8, quarter }), f.W / f.H, base), 58, 0.6);
  }
});

test('동작 분석: 스쿼트 — 깊이가 크게 다른 반복도 반복으로 세고 가운데 값을 낸다', () => {
  const f = FRAMES[0];
  const run = depths => { const seq = []; for (let i = 0; i < 12; i++) seq.push(0);
    for (const mx of depths) { for (let k = 0; k <= mx; k += 6) seq.push(k); for (let i = 0; i < 8; i++) seq.push(mx); for (let k = mx; k >= 0; k -= 6) seq.push(k); for (let i = 0; i < 5; i++) seq.push(0); }
    return NGM.analyzeMotion('ohs_l', seq.map((k, i) => ({ t: i * 33, lm: project(toPlane(pose.armsOverhead(pose.squat(standing(), { knee: k, shin: k * 0.3, trunk: k * 0.33 }), 172), 'sideR'), f) })), { aspect: f.W / f.H }); };
  for (const [depths, want] of [[[104, 104, 104], 104], [[100, 100, 112], 100], [[88, 92, 112], 92], [[70, 74, 112], 74], [[90, 94, 100], 94], [[112, 88, 92], 92]]) {
    const R = run(depths); assert.equal(R.reps, 3, `${depths}: 반복 수 ${R.reps}`); near(R.values.squatDepth, want, 0.6, `${depths} → 가운데 값 ${want}`); }
  assert.equal(run([70, 74, 112]).metrics.find(m => m.key === 'squatDepth').level, 'bad', '가장 깊은 한 번(112°)으로 "정상"이 나오면 안 된다');
});

test('촬영 게이트 — 가운데 안내는 화면에 보이는 방향(전면 카메라는 좌우 반전), 측면 검사는 머리도 멈춰 있어야', () => {
  const f = FRAMES[0], asp = f.W / f.H;
  const off = project(toPlane(standing(), 'front'), { ...f, scale: 4.6, tx: -190 }); // 원본 좌표에서 왼쪽으로 치우침
  const msg = m => NGM.gate({ lm: off, tid: 'ant', hist: Array(8).fill(off), aspect: asp, mirrored: m }).fails.find(x => x.code === 'center').msg;
  assert.match(msg(false), /화면 오른쪽/, '후면 카메라: 화면 왼쪽에 보이므로 오른쪽으로');
  assert.match(msg(true), /화면 왼쪽/, '전면 카메라(반전 표시): 화면 오른쪽에 보이므로 왼쪽으로');
  // 측면: 몸은 가만히, 고개만 앞뒤로 움직이는 중(귀 8cm 왕복)
  const mk = cm => project(toPlane(pose.headForward(standing(), cm), 'sideR'), { ...f, scale: 4.6, vis: { 12: 0.3, 24: 0.3, 26: 0.3, 28: 0.3, 8: 0.3 } });
  const y0 = mk(0)[27].y, fix = lm => { const dy = y0 - lm[27].y; const dx = mk(0)[27].x - lm[27].x; return lm.map(p => p ? { ...p, x: p.x + dx, y: p.y + dy } : p); };
  const nod = [0, 2, 4, 6, 8, 8, 6, 4, 2, 0].map(c => fix(mk(c))), histT = nod.map((_, i) => i * 40);
  const g = NGM.gate({ lm: nod[9], tid: 'lat', hist: nod, histT, aspect: asp });
  assert.ok(g.fails.some(x => x.code === 'still'), '고개를 움직이는 중에는 통과하면 안 된다: ' + JSON.stringify(g.fails));
  const calm = Array(10).fill(fix(mk(3)));
  assert.equal(NGM.gate({ lm: calm[9], tid: 'lat', hist: calm, histT, aspect: asp }).ok, true);
  // 인식 떨림(키의 0.3%)만 있는 가만히 선 사람: 머리 두 점 때문에 측면 검사만 유독 안 찍히면 안 된다(여러 난수·프레임률)
  for (const fps of [8, 30]) for (const tid of ['lat', 'ant']) { let okN = 0, n = 0;
    for (let seed = 1; seed <= 6; seed++) { let sd = seed * 7919; const rnd = () => { sd = (sd * 1103515245 + 12345) % 2147483648; return sd / 2147483648; };
      const gs = () => { let v = 0; for (let i = 0; i < 12; i++) v += rnd(); return v - 6; };
      const base = tid === 'lat' ? fix(mk(3)) : project(toPlane(standing(), 'front'), { ...f, scale: 4.6 }), st = 170 * 4.6;
      const frames = Array.from({ length: Math.round(fps * 3) }, () => base.map(p => p ? { ...p, x: p.x + gs() * 0.003 * st / f.W, y: p.y + gs() * 0.003 * st / f.H } : p));
      for (let i = Math.round(fps); i < frames.length; i++) { const k = Math.max(0, i - 29); const r = NGM.gate({ lm: frames[i], tid, hist: frames.slice(k, i + 1), histT: frames.slice(k, i + 1).map((_, j) => (k + j) * 1000 / fps), aspect: asp });
        n++; if (!r.fails.some(x => x.code === 'still' || x.code === 'wait')) okN++; } }
    assert.ok(okN / n > 0.8, `${tid} ${fps}fps: 떨림 0.3%에서 '정지' 비율 ${(okN / n * 100).toFixed(0)}%`); }
  // 정면 검사는 고개 움직임을 보지 않는다(재는 대상이 아니다)
  const front = [0, 2, 4, 6, 8, 8, 6, 4, 2, 0].map(c => project(toPlane(pose.headForward(standing(), c), 'front'), { ...f, scale: 4.6 }));
  assert.equal(NGM.gate({ lm: front[9], tid: 'ant', hist: front, histT, aspect: asp }).ok, true);
});

test('변화 판정: 오차가 숫자가 아니어도(NaN) 같은 값·둘 다 정상을 악화로 내지 않는다', () => {
  const c = NGM.change('shoulderTilt', 2, 2, NaN, NaN);
  assert.equal(c.verdict, 'same'); assert.equal(c.bothOk, true); assert.ok(isFinite(c.mdc) && c.mdc > 0, '최소검출변화가 숫자여야 한다');
  assert.equal(NGM.change('shoulderTilt', 2, 2.5, NaN, 1).verdict, 'same');
  assert.equal(NGM.change('shoulderTilt', 2, 9, NaN, Infinity).verdict, 'worse', '오차를 몰라도 뚜렷한 변화는 변화');
  assert.equal(NGM.change('shoulderAbductionL', 150, 150, NaN, NaN).verdict, 'same');
  assert.equal(NGM.change('shoulderAbductionL', 150, 150, -1, undefined).verdict, 'same');
  // 음수 오차는 '아주 작은 오차'가 아니라 '모르는 것'이다 → 기본 오차를 쓴다(작은 오차로 치면 오차 안의 차이를 변화로 판정한다)
  { const d = NGM.DEF.shoulderAbductionL, lo = 1.96 * Math.SQRT2 * 0.6 * d.sem, hi = 1.96 * Math.SQRT2 * d.sem, mid = (lo + hi) / 2;
    assert.equal(NGM.change('shoulderAbductionL', 150, 150 + mid, -1, -1).verdict, 'same', '음수 오차 = 모름 → 기본 오차 기준으로는 오차 안');
    near(NGM.change('shoulderAbductionL', 150, 150 + mid, -1, -1).mdc, hi, 1e-9, '기본 오차의 최소검출변화');
    assert.equal(NGM.change('shoulderAbductionL', 150, 150 + mid, d.sem * 0.5, d.sem * 0.5).verdict, 'better', '실제로 잰 작은 오차라면 변화로 본다'); }
  // 표에서는 주의 → 정상으로 바뀌는 16° → 5°: '변화 없음'이 되면 표의 판정과 어긋난다
  const h = NGM.change('headOffsetAngle', 16, 5); assert.equal(h.lvB, 'warn'); assert.equal(h.lvA, 'ok'); assert.equal(h.verdict, 'better');
});

test('재현성 실험 도구: 씨앗이 정수가 아니면 돌지 않는다(다른 씨앗인 줄 알고 같은 난수열을 두 번 세지 않게)', () => {
  const { spawnSync } = require('node:child_process'), path = require('node:path');
  const run = seed => spawnSync(process.execPath, [path.join(__dirname, '../repeat-test/run.js')], { env: Object.assign({}, process.env, { SEED: seed }), encoding: 'utf8', timeout: 20000 });
  for (const bad of ['abc', '7.9', '4294967296', '-1', ' ', '0x10', '1e3', '7.0', '-0', ' 7']) { const r = run(bad); assert.equal(r.status, 2, `SEED=${bad} 는 거부돼야 한다(종료 코드 ${r.status})`); assert.match(r.stderr, /SEED/); }
});
