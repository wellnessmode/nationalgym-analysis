// 촬영 경로: 가짜 카메라 + 기울기 센서 모의로 '앱이 실제로 찍는 과정'을 검증한다.
//  - 조건이 맞을 때만 자동 촬영(움직임·폰 기울기는 차단) · 3회 반복 촬영 · 폰 기울기 보정 · 촬영 신뢰 등급
//  - 촬영 때 값 = 다시 분석한 값 = 저장 후 복원한 값
'use strict';
const assert = require('node:assert/strict');
const { launch, makeCamVideo, startOrientation, CACHE } = require('./harness.js');
const IMG = CACHE + '/img/front.jpg';

async function withCam(video, fn) {
  const h = await launch({ camVideo: video });
  try { const r = await fn(h.page, h); assert.deepEqual(h.errors, [], '페이지 오류'); return r; } finally { await h.close(); }
}
// 카메라를 열고 촬영 결과가 저장될 때까지(또는 시간 초과까지) 기다린다
async function shoot(page, tid, slot, ms, opt) {
  opt = opt || {};
  await page.evaluate(o => { if (o.reps === false) toggleStaticReps(false); else if (o.reps === true) toggleStaticReps(true); }, opt);
  await page.evaluate(([tid, slot]) => openCam(tid, slot), [tid, slot]);
  try {
    await page.waitForFunction(([tid, slot]) => { const s = SHOTS[tid] && SHOTS[tid][slot]; return !!(s && s.pose && s.canvas && !document.getElementById('camOv').classList.contains('show')); }, [tid, slot], { timeout: ms, polling: 200 });
    return true;
  } catch (e) { return false; }
}
const snapshot = (page, tid, slot) => page.evaluate(([tid, slot]) => {
  const s = SHOTS[tid][slot], m = shotMetrics(tid, slot), g = shotGrade(tid, slot);
  return { meta: s.meta, grade: g, m: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, +v.toFixed(3)])), w: s.canvas.width, h: s.canvas.height,
    raw: calcM(s.pose, s.canvas.width, s.canvas.height, { tid, roll: 0 }).shoulderTilt, u: shotUncert(tid, slot, 'shoulderTilt') };
}, [tid, slot]);

exports['자동 촬영: 조건이 맞으면 3회 반복 촬영 → 정밀 등급, 다시 분석해도·복원해도 같은 값'] = () =>
  // 카메라 해상도는 폭 900px(실제 폰의 1080p 급). 폭이 720px 이하면 '저장할 때 720px로 줄이는' 예전 문제를 잡아낼 수 없다.
  withCam(makeCamVideo('cam_stillmove_w', IMG, { still: 60, move: 15, w: 900, h: 1600 }), async page => {
    await startOrientation(page, { tilt: 0 });
    const ok = await shoot(page, 'ant', 'B', 90000, { reps: true });
    assert.ok(ok, '90초 안에 자동 촬영이 끝나지 않음: ' + JSON.stringify(await page.evaluate(() => ({ gate: _lastGate, reps: _repShots.length, phase: _repPhase }))));
    const s = await snapshot(page, 'ant', 'B');
    assert.equal(s.meta.src, 'live'); assert.equal(s.meta.nRep, 3, '3회 반복'); assert.equal(s.meta.reps.length, 3);
    assert.equal(s.meta.auto, true, '자동 촬영'); assert.equal(s.meta.gateOk, true); assert.equal(s.meta.mounted, true, '거치 판정');
    assert.ok(Math.abs(s.meta.roll) < 0.5, '기울기 기록');
    assert.equal(s.grade.g, 'A', '정밀 등급: ' + s.grade.why);
    assert.ok(s.meta.reps.every(r => !r.noReset), '반복 사이에 자세를 풀었는지(움직임) 확인됨');
    assert.deepEqual([s.w, s.h], [900, 1600], '카메라 해상도 그대로 찍힌다(긴 변 1600px 이하)'); assert.equal(s.meta.img, 'full', "측정한 사진을 그대로 저장했다는 표시");
    // 반복 간 흩어짐(같은 사진이 다시 들어온 것이므로 작아야 한다)과 불확도
    const sp = s.meta.reps.map(r => r.m.shoulderTilt); const range = Math.max(...sp) - Math.min(...sp);
    assert.ok(range < 0.6, `반복 간 어깨 기울기 차 ${range.toFixed(2)}°`);
    assert.ok(s.u < 1.0, '반복 촬영이면 오차 폭이 줄어든다');
    // 다시 분석(재분석 버튼과 같은 경로): 저장된 사진에서 다시 검출 → 촬영 때 좌표와 같아야 한다
    const re = await page.evaluate(async () => { const s = SHOTS.ant.B; const d = await detectStill(s.img, 'ant');
      let mx = 0; d.landmarks.forEach((p, i) => { const q = s.pose[i]; if (p && q) mx = Math.max(mx, Math.abs(p.x - q.x), Math.abs(p.y - q.y)); });
      const a = calcM(d.landmarks, s.canvas.width, s.canvas.height, shotCtx('ant', 'B')), b = calcM(s.pose, s.canvas.width, s.canvas.height, shotCtx('ant', 'B'));
      return { mx, d: Math.abs(a.shoulderTilt - b.shoulderTilt) }; });
    assert.ok(re.mx < 1e-6 && re.d < 1e-6, `재분석 값이 촬영 값과 다름: 좌표 ${re.mx}, 어깨 ${re.d}°`);
    // 저장 → 복원(새로고침 모사): 화면에 쓰는 지표·등급·촬영 조건이 그대로
    const rs = await page.evaluate(() => { const s = SHOTS.ant.B, keys = metricsForTest('ant'), pick = () => { const m = shotMetrics('ant', 'B'); return keys.map(k => m[k]); };
      const before = pick(), g0 = shotGrade('ant', 'B').g, poseBefore = s.pose.map(p => p ? [p.x, p.y] : null);
      s.pose = null; s.meta = null; s.editedIdx = null; restorePose('ant', 'B');
      const after = pick(); let dPose = 0; s.pose.forEach((p, i) => { if (p && poseBefore[i]) dPose = Math.max(dPose, Math.abs(p.x - poseBefore[i][0]), Math.abs(p.y - poseBefore[i][1])); });
      const single = Math.abs(calcM(s.pose, s.canvas.width, s.canvas.height, shotCtx('ant', 'B')).shoulderTilt - before[0]);
      return { d: Math.max(...before.map((v, i) => typeof v === 'number' ? Math.abs(v - after[i]) : 0)), dPose, g0, g1: shotGrade('ant', 'B').g, nRep: s.meta && s.meta.nRep, single }; });
    assert.ok(rs.d < 1e-9, '복원 후 지표가 달라짐: ' + rs.d); assert.ok(rs.dPose <= 5.1e-6, '좌표 반올림 ' + rs.dPose); assert.equal(rs.g1, rs.g0); assert.equal(rs.nRep, 3);
    // 진짜 새로고침: 저장된 사진이 '측정한 그 사진'이어야 한다(예전에는 720px로 줄여 다시 압축해 저장 → 새로고침 뒤 재분석 값이 달라졌다)
    const b4 = await page.evaluate(() => { const s = SHOTS.ant.B; return { m: shotMetrics('ant', 'B'), w: s.canvas.width, h: s.canvas.height, g: shotGrade('ant', 'B').g,
      single: calcM(s.pose, s.canvas.width, s.canvas.height, shotCtx('ant', 'B')).shoulderTilt, pose: s.pose.map(p => p ? [p.x, p.y] : null) }; });
    await page.waitForTimeout(800); // 사진 저장(IndexedDB) 대기
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof SHOTS === 'object' && SHOTS.ant && SHOTS.ant.B && SHOTS.ant.B.pose && SHOTS.ant.B.canvas && typeof calcM === 'function', null, { timeout: 40000, polling: 200 });
    const rl = await page.evaluate(async b4 => { const s = SHOTS.ant.B, m = shotMetrics('ant', 'B');
      await ensurePoseEngine(); const d = await detectStill(s.img, 'ant'); let mx = 0; d.landmarks.forEach((p, i) => { const q = b4.pose[i]; if (p && q) mx = Math.max(mx, Math.abs(p.x - q[0]), Math.abs(p.y - q[1])); });
      return { w: s.canvas.width, h: s.canvas.height, dm: Math.max(...Object.keys(b4.m).map(k => Math.abs(b4.m[k] - m[k]))), mx, g: shotGrade('ant', 'B').g, nRep: s.meta && s.meta.nRep, reduced: !!(s.meta && s.meta.reduced), img: s.meta && s.meta.img,
        re: Math.abs(calcM(d.landmarks, s.canvas.width, s.canvas.height, shotCtx('ant', 'B')).shoulderTilt - b4.single) }; }, b4);
    assert.ok(b4.w > 720, '폭이 720px 보다 커야 의미 있는 검사');
    assert.deepEqual([rl.w, rl.h], [b4.w, b4.h], '새로고침 뒤 사진 크기가 달라짐(축소 저장)'); assert.equal(rl.reduced, false); assert.equal(rl.img, 'full');
    assert.ok(rl.dm < 1e-3, '새로고침 뒤 지표가 달라짐: ' + rl.dm); assert.equal(rl.g, b4.g); assert.equal(rl.nRep, 3);
    assert.ok(rl.mx < 2e-4 && rl.re < 0.02, `새로고침 뒤 재분석이 촬영 때와 다름: 좌표 ${rl.mx}, 어깨 ${rl.re}°`);
    return `어깨 ${s.m.shoulderTilt}° (3회 ${sp.join(' / ')}) · 오차 ±${s.u.toFixed(2)}° · 재분석 차 ${re.d.toExponential(1)}° · 새로고침 뒤 재분석 차 ${rl.re.toExponential(1)}°`;
  });

// 폰이 기울어진 채 찍어도(센서가 기울기를 알려 주면) 같은 값이 나와야 한다
exports['폰 기울기 보정: 2° 기울여 찍어도 수평으로 찍은 값과 같다'] = async () => {
  const one = (name, rot) => withCam(makeCamVideo(name, IMG, { still: 30, rot }), async page => {
    await startOrientation(page, { tilt: -rot }); // 영상 내용이 시계 방향으로 rot° 기울어 보임 = 폰을 반시계로 rot° 기울임
    assert.ok(await shoot(page, 'ant', 'B', 40000, { reps: false }), '자동 촬영 안 됨: ' + JSON.stringify(await page.evaluate(() => _lastGate)));
    return snapshot(page, 'ant', 'B');
  });
  const a = await one('cam_rot0', 0), b = await one('cam_rot2', 2);
  assert.ok(Math.abs(b.meta.roll - 2) < 0.3, `기록된 기울기 ${b.meta.roll}`);
  const dRaw = Math.abs(b.raw - a.raw), dFix = Math.abs(b.m.shoulderTilt - a.m.shoulderTilt), dSp = Math.abs(b.m.spineAngle - a.m.spineAngle);
  assert.ok(dRaw > 1.4, `보정 전에는 기울기만큼 달라야 한다(실제 ${dRaw.toFixed(2)}°) — 영상이 기울어지지 않았다면 테스트가 무의미`);
  assert.ok(dFix < 0.6 && dSp < 0.6, `보정 후 차이: 어깨 ${dFix.toFixed(2)}°, 몸통 ${dSp.toFixed(2)}°`);
  assert.equal(a.grade.g, 'B'); assert.match(a.grade.why, /1회 촬영/);
  return `보정 전 차이 ${dRaw.toFixed(2)}° → 보정 후 어깨 ${dFix.toFixed(2)}° · 몸통 ${dSp.toFixed(2)}°`;
};

exports['촬영 차단: 폰이 5° 기울었거나 사람이 움직이면 자동 촬영되지 않는다'] = async () => {
  const tilted = await withCam(makeCamVideo('cam_rot0', IMG, { still: 30 }), async page => {
    await startOrientation(page, { tilt: 5 });
    const done = await shoot(page, 'ant', 'B', 9000, { reps: false });
    return { done, gate: await page.evaluate(() => ({ code: _lastGate.code, issue: _lastGate.issue })) };
  });
  assert.equal(tilted.done, false, '기울어진 채 촬영됨'); assert.equal(tilted.gate.code, 'roll', JSON.stringify(tilted.gate)); assert.match(tilted.gate.issue, /오른쪽으로 기울/);
  const moving = await withCam(makeCamVideo('cam_sway', IMG, { sway: 26 }), async page => {
    await startOrientation(page, { tilt: 0 });
    await page.evaluate(() => { window.__codes = {}; window.__n = 0; setInterval(() => { if (typeof _lastGate === 'object' && _lastGate.fails && document.getElementById('camOv').classList.contains('show')) { window.__n++; _lastGate.fails.forEach(f => { window.__codes[f.code] = (window.__codes[f.code] || 0) + 1; }); if (_lastGate.ok) window.__codes.ok = (window.__codes.ok || 0) + 1; } }, 100); });
    const done = await shoot(page, 'ant', 'B', 12000, { reps: false });
    return { done, ...(await page.evaluate(() => ({ codes: window.__codes, n: window.__n }))) };
  });
  assert.equal(moving.done, false, '움직이는 중에 촬영됨');
  assert.ok((moving.codes.still || 0) > moving.n * 0.5, `움직이는 동안 대부분 '정지 아님'이어야 한다: ${JSON.stringify(moving.codes)} / ${moving.n}`);
  return `기울기 사유 "${tilted.gate.issue}" · 움직임: 관찰 ${moving.n}회 중 정지 아님 ${moving.codes.still || 0}회`;
};

exports['촬영 신뢰 등급: 손에 들고 찍거나 센서가 없으면 참고용, 오차 폭이 넓어진다'] = async () => {
  const hand = await withCam(makeCamVideo('cam_rot0', IMG, { still: 30 }), async page => {
    await startOrientation(page, { tilt: 0.5, shake: 0.7 });
    assert.ok(await shoot(page, 'ant', 'B', 40000, { reps: false }), '손 촬영도 찍히기는 해야 한다: ' + JSON.stringify(await page.evaluate(() => _lastGate)));
    return snapshot(page, 'ant', 'B');
  });
  assert.equal(hand.meta.mounted, false); assert.equal(hand.grade.g, 'C'); assert.match(hand.grade.why, /손에 들고/);
  const nosensor = await withCam(makeCamVideo('cam_rot0', IMG, { still: 30 }), async page => {
    assert.ok(await shoot(page, 'ant', 'B', 40000, { reps: false }), '센서 없이도 찍히기는 해야 한다');
    return snapshot(page, 'ant', 'B');
  });
  assert.equal(nosensor.meta.roll, null); assert.equal(nosensor.grade.g, 'C'); assert.match(nosensor.grade.why, /기울기 센서/);
  assert.ok(nosensor.u > hand.u && hand.u > 1.8, `오차 폭: 센서 없음 ${nosensor.u.toFixed(2)} > 손 촬영 ${hand.u.toFixed(2)} > 거치 1회 1.8`);
  return `손 촬영 ±${hand.u.toFixed(2)}° · 센서 없음 ±${nosensor.u.toFixed(2)}°`;
};

exports['수동 셔터 + "여기까지만": 찍어 둔 1장으로 마무리하면 1회 촬영(보통 등급)·수동 촬영으로 기록된다'] = () =>
  withCam(makeCamVideo('cam_rot0', IMG, { still: 30 }), async page => {
    await startOrientation(page, { tilt: 0 });
    await page.evaluate(() => { toggleStaticReps(true); if (AUTO_CAP) toggleAutoCap(); openCam('ant', 'B'); });
    await page.waitForFunction(() => typeof poseLMVideo !== 'undefined' && poseLMVideo && _lastGate && _lastGate.ok && levelSteady(), null, { timeout: 40000, polling: 200 });
    // 수동 셔터 — 3초 카운트다운 뒤 1장. 카운트다운 중 사람이 두 프레임 안 잡혀도(인식 누락) 끊기지 않아야 한다
    await page.evaluate(() => { const o = poseLMVideo.detectForVideo.bind(poseLMVideo); window.__dropN = 0; window.__dropped = 0;
      poseLMVideo.detectForVideo = (v, ts) => { if (window.__dropN > 0) { window.__dropN--; window.__dropped++; return { landmarks: [] }; } return o(v, ts); };
      armCapture(); setTimeout(() => { window.__dropN = 2; }, 1200); });
    await page.waitForFunction(() => _repShots.length === 1, null, { timeout: 15000, polling: 100 });
    assert.equal(await page.evaluate(() => window.__dropped), 2, '인식 누락 2프레임이 실제로 들어갔는지');
    const ui = await page.evaluate(() => ({ btn: document.getElementById('camRepDone').textContent, shown: document.getElementById('camRepDone').style.display, phase: _repPhase, open: document.getElementById('camOv').classList.contains('show') }));
    await page.evaluate(() => finishRepsEarly());
    await page.waitForFunction(() => { const s = SHOTS.ant && SHOTS.ant.B; return !!(s && s.pose && s.canvas) && !document.getElementById('camOv').classList.contains('show'); }, null, { timeout: 30000, polling: 200 });
    const s = await snapshot(page, 'ant', 'B');
    assert.equal(ui.shown, 'block'); assert.match(ui.btn, /1\/3 촬영됨/); assert.equal(ui.phase, 'reset'); assert.equal(ui.open, true, '3회 중 1회만 찍은 상태에서는 카메라가 열려 있어야 한다');
    assert.equal(s.meta.nRep, 1); assert.equal(s.meta.auto, false, '수동 셔터'); assert.equal(s.meta.reps, undefined);
    assert.equal(s.grade.g, 'B'); assert.match(s.grade.why, /1회 촬영/);
    assert.ok(Math.abs(s.u - 1.8) < 1e-6, `1회 촬영의 어깨 기울기 오차 폭은 기본값의 1.5배(1.8°): ${s.u}`);
    const after = await page.evaluate(() => ({ reps: _repShots.length, phase: _repPhase, timer: !!_cdTimer }));
    assert.deepEqual(after, { reps: 0, phase: 'hold', timer: false }, '촬영 상태가 남아 있으면 다음 촬영에 섞인다');
    return `${ui.btn} → 등급 ${s.grade.label}`;
  });

// 반복 촬영의 전제는 '자세를 풀었다 다시 서는 것'. 가만히 서 있기만 하면 같은 자세를 세 번 찍은 것이므로 정밀 등급을 주지 않는다.
// (예전: 촬영 직후 이력이 비어 '정지 아님'으로 나온 몇 프레임을 움직임으로 세어, 느린 기기에서는 가만히 있어도 통과했다)
exports['반복 촬영: 자세를 풀지 않고 가만히 서 있으면 9초 뒤 그냥 진행하되 "보통" 등급·오차 폭은 줄이지 않는다'] = () =>
  withCam(makeCamVideo('cam_rot0', IMG, { still: 30 }), async page => {
    await startOrientation(page, { tilt: 0 });
    const t0 = Date.now();
    assert.ok(await shoot(page, 'ant', 'B', 120000, { reps: true }), '촬영이 끝나지 않음: ' + JSON.stringify(await page.evaluate(() => ({ gate: _lastGate, reps: _repShots.length, phase: _repPhase, move: _repMoveMs }))));
    const s = await snapshot(page, 'ant', 'B'), sem = await page.evaluate(() => NGM.DEF.shoulderTilt.sem);
    assert.equal(s.meta.nRep, 3); assert.ok(s.meta.reps.slice(1).every(r => r.noReset === true), '2·3번째 촬영은 자세를 풀지 않은 것으로 기록: ' + JSON.stringify(s.meta.reps.map(r => r.noReset)));
    assert.equal(s.grade.g, 'B'); assert.match(s.grade.why, /자세를 풀지 않았/);
    assert.ok(Math.abs(s.u - sem * 1.5) < 1e-6 || s.u > sem * 1.5, `오차 폭은 1회 촬영(기본의 1.5배 = ${sem * 1.5})보다 좁으면 안 된다: ${s.u}`);
    assert.ok(Date.now() - t0 > 18000, '자세 풀기를 9초씩 두 번 기다렸어야 한다');
    return `3회 촬영 · 등급 ${s.grade.label} — ${s.grade.why} · 오차 ±${s.u.toFixed(2)}°`;
  });

// 전면 카메라(셀프 촬영): 미리보기는 거울처럼 좌우 반전으로 보이고, 같은 폰 기울기가 영상에는 반대 방향으로 찍힌다.
// 기울기 보정의 부호와 '가운데로' 안내 방향이 이 경로에서도 맞는지 — 실제 앱의 카메라 열기부터 저장까지.
exports['전면 카메라(거울 표시): 기울기 보정 부호가 맞고, "가운데로" 안내는 화면에 보이는 방향'] = async () => {
  const back = await withCam(makeCamVideo('cam_rot0', IMG, { still: 30 }), async page => {
    await startOrientation(page, { tilt: 0 });
    assert.ok(await shoot(page, 'ant', 'B', 40000, { reps: false }), '기준 촬영 실패');
    return snapshot(page, 'ant', 'B');
  });
  const front = await withCam(makeCamVideo('cam_rot2', IMG, { still: 30, rot: 2 }), async page => {
    await page.evaluate(() => { _camFacing = 'user'; });
    // 영상 내용이 시계 방향으로 2° 기운 것 = 후면 카메라라면 폰을 반시계로 2°, 전면 카메라라면 시계로 2° 기울인 것
    await startOrientation(page, { tilt: 2 });
    assert.ok(await shoot(page, 'ant', 'B', 40000, { reps: false }), '전면 카메라 자동 촬영 안 됨: ' + JSON.stringify(await page.evaluate(() => ({ g: _lastGate, mir: _camMirrored, lv: levelNow() }))));
    const snap = await snapshot(page, 'ant', 'B');
    const hint = await page.evaluate(() => { const lm = SHOTS.ant.B.pose.map(p => p ? { ...p, x: p.x - 0.22 } : p); camTid = 'ant'; _camAspect = SHOTS.ant.B.canvas.width / SHOTS.ant.B.canvas.height;
      const msg = mir => { _camMirrored = mir; _liveHist = []; _liveHistT = []; const f = _poseQuality(lm).fails.find(x => x.code === 'center'); return f ? f.msg : null; };
      return { front: msg(true), back: msg(false) }; });
    return { snap, hint };
  });
  assert.equal(front.snap.meta.facing, 'user', '전면 카메라로 기록돼야 한다'); assert.equal(back.meta.facing, 'environment');
  assert.ok(Math.abs(front.snap.meta.roll - 2) < 0.3, `전면 카메라의 기울기 부호: 기록된 값 ${front.snap.meta.roll} (기대 +2)`);
  const dRaw = Math.abs(front.snap.raw - back.raw), dFix = Math.abs(front.snap.m.shoulderTilt - back.m.shoulderTilt), dSp = Math.abs(front.snap.m.spineAngle - back.m.spineAngle);
  assert.ok(dRaw > 1.4, `보정 전에는 기울기만큼 달라야 한다(실제 ${dRaw.toFixed(2)}°)`);
  assert.ok(dFix < 0.6 && dSp < 0.6, `전면 카메라 보정 후 차이: 어깨 ${dFix.toFixed(2)}°, 몸통 ${dSp.toFixed(2)}° — 부호가 거꾸로면 4° 가까이 벌어진다`);
  assert.match(front.hint.back, /화면 오른쪽/, '후면: 원본에서 왼쪽에 치우침 = 화면 왼쪽 → 오른쪽으로'); assert.match(front.hint.front, /화면 왼쪽/, '전면(거울 표시): 화면에서는 오른쪽에 보임 → 왼쪽으로');
  return `전면 기울기 ${front.snap.meta.roll.toFixed(2)}° 기록 · 보정 후 차이 어깨 ${dFix.toFixed(2)}° · 안내 "${front.hint.front}"`;
};

