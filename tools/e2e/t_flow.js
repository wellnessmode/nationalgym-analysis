// 앱 흐름: 갤러리 사진 → 등급·화면 / 백업 묶음 왕복 / 동작 검사 녹화 파이프라인
'use strict';
const assert = require('node:assert/strict');
const path = require('path');
const { launch, makeCamVideo, startOrientation, CACHE, ROOT } = require('./harness.js');
const { pose, standing, toPlane, project, supine } = require(path.join(ROOT, 'tools/tests/skel.js'));

async function withApp(fn, opt) { const h = await launch(opt); try { const r = await fn(h.page, h); assert.deepEqual(h.errors, [], '페이지 오류'); return r; } finally { await h.close(); } }
const HELPERS = () => {
  window.__load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  window.__frame = (img, p) => { p = p || {}; const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#d9d6d0'; x.fillRect(0, 0, W, H); const s = Math.min(W / img.width, H / img.height) * (p.scale || 0.8);
    x.translate(W / 2, H / 2); x.rotate((p.rot || 0) * Math.PI / 180); x.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s); return c; };
  window.__upload = async (tid, slot, canvas) => { loadImg(tid, slot, canvas.toDataURL('image/jpeg', .9));
    await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS[tid] && SHOTS[tid][slot]; if (s && s.pose) { clearInterval(iv); res(); } else if (Date.now() - t0 > 60000) { clearInterval(iv); rej(new Error('인식 시간 초과 ' + tid)); } }, 100); }); };
  window.__txt = id => { const el = document.getElementById(id); return el ? el.innerText.replace(/\s+/g, ' ') : null; };
};

exports['갤러리 사진: 참고용 등급으로 넓은 오차 폭 적용, 모든 화면이 같은 판정을 쓴다'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full');
    const img = await __load('/_cache/img/front.jpg');
    await __upload('ant', 'B', __frame(img)); await __upload('ant', 'A', __frame(img, { rot: 1.5 }));
    await __upload('lat', 'B', __frame(await __load('/_cache/img/lunge.jpg'), { scale: 1 }));
    await new Promise(r => setTimeout(r, 300));
    const m = shotMetrics('ant', 'B'), g = shotGrade('ant', 'B'), sh = shotShow('ant', 'B', 'shoulderTilt', m.shoulderTilt);
    showPhase('result'); renderResult(); const hero = __txt('rsHero'), regions = __txt('rsRegions');
    showPhase('report'); updateReport(); const gauges = __txt('romGaugeBody'), score = __txt('scoreHero');
    showPhase('compare'); rebuildCompare(); await new Promise(r => setTimeout(r, 300)); const table = __txt('clinBox_ant');
    const ps = pairedScores();
    return { meta: SHOTS.ant.B.meta, g, hasHip: 'hipTilt' in m, sh: { level: sh.level, cell: sh.cell, sub: sh.sub }, u: shotUncert('ant', 'B', 'shoulderTilt'),
      badge: document.getElementById('tcb_ant_B').textContent, local: __txt('la_ant'), hero, regions, gauges, score, table,
      ai: aiMetricLines('ant', 'B'), chg: aiChangeLines('ant'), chk: metricChecklist('ant', 'B'), ps: { n: ps.n, sig: ps.sig, delta: ps.delta },
      findings: buildFindings('B').map(f => [f.sym, f.level]), ex: getRecommendedExercises({}).length };
  });
  assert.equal(r.meta.src, 'upload'); assert.equal(r.meta.roll, null); assert.equal(r.meta.eng.m, '1');
  assert.equal(r.g.g, 'C'); assert.match(r.badge, /참고용/);
  assert.equal(r.hasHip, false, '골반 높이는 자동 판정하지 않는다');
  assert.ok(r.u > 3, '폰 기울기를 모르면 오차 폭을 넓게');
  assert.equal(r.sh.level, 'ok'); assert.match(r.sh.sub, /오차 ±5°/);
  assert.match(r.local, /어깨 높이 수평 범위/); assert.match(r.local, /골반 좌우 높이는 점 편집/); assert.match(r.local, /촬영 신뢰도 참고용/);
  assert.match(r.table, /어깨 좌우 높이/); assert.match(r.table, /변화 없음/); assert.doesNotMatch(r.table, /골반 좌우 높이 \?/);
  assert.match(r.gauges, /참고용 촬영/); assert.match(r.score, /측정 오차 범위 안/);
  assert.equal(r.ps.sig, false, '1.5° 돌린 갤러리 사진끼리는 "변화"가 아니다'); assert.match(r.hero, /측정 오차 범위 안/);
  assert.ok(r.ai.some(l => /어깨 좌우 높이: 수평 범위 .* 판정: 정상/.test(l)) && r.ai.some(l => /참고용/.test(l)), 'AI 입력은 화면과 같은 판정');
  assert.ok(r.chg.every(l => /변화 없음/.test(l)));
  assert.deepEqual(Object.keys(r.chk), ['ant_sh']); assert.equal(r.chk.ant_sh.sel, 2);
  assert.ok(r.findings.every(f => f[1] === 'ok'), '오차 범위 안의 값으로 소견을 만들지 않는다: ' + JSON.stringify(r.findings)); assert.equal(r.ex, 0);
  return `어깨: ${r.sh.cell} (${r.sh.sub})`;
});

exports['백업 묶음 왕복: 내보내기 → 기기 비우기 → 가져오기 후에도 좌표·촬영 조건·수정한 점·지표가 그대로'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full');
    await __upload('ant', 'B', __frame(await __load('/_cache/img/front.jpg')));
    await new Promise(r => setTimeout(r, 400)); // 사진 저장(IDB) 대기
    // 촬영 기록처럼 보이게 조건을 넣고, 트레이너가 골반 두 점을 직접 맞춘 상태로 만든다
    const s = SHOTS.ant.B; Object.assign(s.meta, { src: 'live', roll: 1.2, pitch: -2, mounted: true, gateOk: true, nRep: 1, frame: { span: 0.5, cx: 0.5 } });
    s.pose[23].y += 0.004; s.editedIdx = [23, 24]; savePose('ant', 'B', true);
    const key = () => JSON.parse(JSON.stringify({ m: shotMetrics('ant', 'B'), g: shotGrade('ant', 'B'), meta: SHOTS.ant.B.meta, ed: SHOTS.ant.B.editedIdx, hip: hipMarked(SHOTS.ant.B) }));
    const before = key();
    const item = Object.assign({ img: await idbGet(LS + '_img_ant_B') }, _sessionShotExtras('ant', 'B'));
    const bundle = JSON.parse(JSON.stringify({ images: { ant_B: item } })); // 파일로 나갔다 들어오는 것과 같게 직렬화
    // 다른 회원의 흔적을 심어 둔다 — 가져오기 뒤에 남아 있으면 안 된다
    localStorage.setItem(LS + '_pose_post_B', JSON.stringify({ v: 3, lm: s.pose, meta: { src: 'live' } })); await idbSet(LS + '_img_post_B', item.img);
    AI_HISTORY.narrative.post = { results: [{ text: '다른 회원 소견' }], active: 0 };
    await _wipeLocalSession();
    const wiped = { img: await idbGet(LS + '_img_ant_B'), pose: localStorage.getItem(LS + '_pose_ant_B'), other: localStorage.getItem(LS + '_pose_post_B'), otherImg: await idbGet(LS + '_img_post_B'), ai: Object.keys(AI_HISTORY.narrative).length };
    await _applySessionShot('ant', 'B', bundle.images.ant_B);
    SHOTS.ant.B = { img: null, canvas: null, ctx: null, pose: null, markers: [], lines: [], guides: [] };
    loadImg('ant', 'B', await idbGet(LS + '_img_ant_B'), true); // 새로고침 뒤 복원과 같은 경로
    await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (SHOTS.ant.B.pose && SHOTS.ant.B.canvas) { clearInterval(iv); res(); } else if (Date.now() - t0 > 20000) { clearInterval(iv); rej(new Error('복원 시간 초과')); } }, 50); });
    // 예전 형식(사진 문자열만)도 받아야 한다
    await _applySessionShot('lat', 'B', item.img);
    return { before, after: key(), wiped, hasPose: !!item.pose, legacyImg: !!(await idbGet(LS + '_img_lat_B')), legacyPose: localStorage.getItem(LS + '_pose_lat_B') };
  });
  assert.ok(r.hasPose, '묶음에 좌표가 들어 있어야 한다');
  assert.equal(r.wiped.img, undefined); assert.equal(r.wiped.pose, null); assert.equal(r.wiped.other, null, '다른 회원 좌표가 남음'); assert.equal(r.wiped.otherImg, undefined, '다른 회원 사진이 남음'); assert.equal(r.wiped.ai, 0);
  // 지표는 좌표 저장 정밀도(소수 5자리) 안에서 같아야 하고, 등급·촬영 조건·수정한 점은 완전히 같아야 한다
  for (const k of Object.keys(r.before.m)) assert.ok(Math.abs(r.before.m[k] - r.after.m[k]) < 0.01, `${k}: ${r.before.m[k]} → ${r.after.m[k]}`);
  assert.deepEqual(Object.keys(r.after.m).sort(), Object.keys(r.before.m).sort());
  assert.deepEqual({ g: r.after.g, meta: r.after.meta, ed: r.after.ed, hip: r.after.hip }, { g: r.before.g, meta: r.before.meta, ed: r.before.ed, hip: r.before.hip }, '왕복 뒤 등급·촬영 조건이 달라짐');
  assert.ok(r.legacyImg && r.legacyPose === null);
  const k = r.after; assert.equal(k.hip, true); assert.equal(typeof k.m.hipTilt, 'number', '트레이너 지정점이 유지되면 골반 높이가 다시 표시된다');
  return `골반(지정점) ${k.m.hipTilt.toFixed(2)}° · 등급 ${k.g.g}`;
});

// 녹화 파이프라인: 카메라·녹화 시작은 실제로 하고, 관절 타임라인만 합성 골격(왼팔을 170°까지 3번 들기)으로 바꿔 넣는다
exports['동작 검사 녹화: 영상 전체 분석값이 지표·등급·화면·복원에 반영된다'] = () => {
  const f = { W: 360, H: 640, scale: 2.0 }, seq = [];
  for (let rep = 0; rep < 3; rep++) { for (let a = 5; a <= 170; a += 5) seq.push(a); for (let k = 0; k < 6; k++) seq.push(170); for (let a = 170; a >= 5; a -= 5) seq.push(a); for (let k = 0; k < 5; k++) seq.push(5); }
  const frames = seq.map((a, i) => ({ t: i * 40, lm: project(toPlane(pose.abduct(standing(), 'L', a), 'back'), f) }));
  const peak = project(toPlane(pose.abduct(standing(), 'L', 170), 'back'), f);
  return withApp(async page => {
    await page.evaluate(HELPERS); await startOrientation(page, { tilt: 0 });
    const r = await page.evaluate(async ({ frames, peak }) => {
      startAnalysis('full'); openCam('sh_flex_l', 'B');
      await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (poseLMVideo && document.getElementById('camVid').videoWidth && levelSteady() && _lastGate && _lastGate.ok) { clearInterval(iv); res(); } else if (Date.now() - t0 > 40000) { clearInterval(iv); rej(new Error('카메라 준비·촬영 조건 충족 시간 초과: ' + JSON.stringify(_lastGate))); } }, 100); });
      startRecord();
      await new Promise(r => setTimeout(r, 700));
      _recFrames = frames; _recReps = 3; _recBest = { score: 170, lm: peak, img: _grabFrame() }; // 타임라인을 합성 골격으로 교체
      await stopRecord();
      await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS.sh_flex_l && SHOTS.sh_flex_l.B; if (s && s.motion && s.canvas) { clearInterval(iv); res(); } else if (Date.now() - t0 > 20000) { clearInterval(iv); rej(new Error('동작 분석 저장 시간 초과')); } }, 50); });
      await new Promise(r => setTimeout(r, 400));
      const s = SHOTS.sh_flex_l.B, m = shotMetrics('sh_flex_l', 'B');
      const out = { meta: s.meta, g: shotGrade('sh_flex_l', 'B'), v: m.shoulderAbductionL, motion: { v: s.motion.v, reps: s.motion.reps, keys: s.motion.metrics.map(x => x.key) }, local: __txt('la_sh_flex_l'),
        panel: __txt('mp_sh_flex_l_B'), stored: !!localStorage.getItem(LS + '_motion_sh_flex_l_B'), findings: buildFindings('B').map(f => [f.sym, f.level]), sub: subScores('B') };
      // 트레이너가 대표 사진에서 팔 점을 고치면(예: 팔꿈치를 120° 위치로) 그 지표는 고친 사진의 값을 따른다
      const ed = JSON.parse(JSON.stringify(peak)); const sh = ed[11], hp = { x: (ed[23].x + ed[24].x) / 2, y: (ed[23].y + ed[24].y) / 2 }, ms = { x: (ed[11].x + ed[12].x) / 2, y: (ed[11].y + ed[12].y) / 2 };
      s.pose = ed; const L = 0.12, tx = (hp.x - ms.x) * 360, ty = (hp.y - ms.y) * 640, tl = Math.hypot(tx, ty), th = 120 * Math.PI / 180;
      const dx = (tx / tl * Math.cos(th) - ty / tl * Math.sin(th)), dy = (tx / tl * Math.sin(th) + ty / tl * Math.cos(th));
      ed[13] = { x: sh.x + dx * L * 640 / 360, y: sh.y + dy * L, z: 0, visibility: 0.95 }; s.editedIdx = [13]; savePose('sh_flex_l', 'B', true);
      out.edited = shotMetrics('sh_flex_l', 'B').shoulderAbductionL;
      return out;
    }, { frames, peak });
    assert.equal(r.meta.src, 'video'); assert.equal(r.meta.gateOk, true, '거치·수평·화면 안 — 녹화 시작 조건이 충족으로 기록돼야 한다: ' + r.meta.issue); assert.equal(r.meta.mounted, true); assert.equal(r.g.g, 'A');
    assert.ok(Math.abs(r.v - 170) < 1.5, `영상 분석값(반복 최대의 중앙값) ${r.v}`);
    assert.equal(r.motion.v, 4, '분석 방식 세대'); assert.equal(r.motion.reps, 3); assert.ok(r.motion.keys.includes('shoulderAbductionL'));
    assert.match(r.local, /왼팔 들기 170°/); assert.match(r.panel, /동작 분석 — 3회/); assert.ok(r.stored);
    assert.deepEqual(r.findings, [['왼팔 가동범위 제한', 'ok']]); assert.equal(r.sub.flex, 100);
    assert.ok(Math.abs(r.edited - 120) < 3, `점을 고친 뒤 값 ${r.edited}`);
    return `영상 분석 ${r.v.toFixed(0)}° · 점 수정 후 ${r.edited.toFixed(0)}° · 등급 ${r.g.g}`;
  }, { camVideo: makeCamVideo('cam_rot0', CACHE + '/img/front.jpg', { still: 30 }) });
};

// 누워 다리 올리기: 검사가 끝나고 일어나 앉는 동작은 '몸통-다리 각'이 커져 다리 올리기처럼 보인다.
// 녹화 중 대표 장면 선택(_recTrack)과 영상 분석(코어) 모두 그 구간을 빼야 한다. 관절 타임라인은 합성 골격.
exports['누워 다리 올리기 녹화: 끝나고 일어나 앉는 장면이 최대각·대표 사진으로 잡히지 않는다'] = () => {
  const f = { W: 360, H: 640, scale: 2.6, quarter: 90 };
  const sitUp = (P, deg) => { const o = {}; for (const k in P) o[k] = { ...P[k] }; const hx = 80, hy = 12, t = -deg * Math.PI / 180;
    for (let i = 0; i <= 22; i++) { const p = o[i]; if (!p) continue; const dx = p.X - hx, dy = p.Y - hy; p.X = hx + dx * Math.cos(t) - dy * Math.sin(t); p.Y = hy + dx * Math.sin(t) + dy * Math.cos(t); } return o; };
  const seq = []; for (let i = 0; i < 10; i++) seq.push([3, 0]); for (let a = 3; a <= 66; a += 3) seq.push([a, 0]); for (let i = 0; i < 12; i++) seq.push([66, 0]); for (let a = 66; a >= 3; a -= 4) seq.push([a, 0]);
  for (let i = 0; i < 6; i++) seq.push([3, 0]); const nLying = seq.length; for (let d = 0; d <= 80; d += 8) seq.push([3, d]); for (let i = 0; i < 10; i++) seq.push([3, 80]);
  const lms = seq.map(([a, d]) => project(sitUp(supine({ side: 'L', raise: a, opp: 0 }), d), f));
  return withApp(async page => {
    await page.evaluate(HELPERS);
    const r = await page.evaluate(async ({ lms, nLying }) => {
      startAnalysis('full'); openCam('slr_l', 'B');
      await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (poseLMVideo && document.getElementById('camVid').videoWidth) { clearInterval(iv); res(); } else if (Date.now() - t0 > 40000) { clearInterval(iv); rej(new Error('카메라 준비 시간 초과')); } }, 100); });
      startRecord(); stopLiveTracking(); _recFrames = []; _recTv = []; _recBest = null; _recReps = 0; _recPhase = 'low'; _recMin = Infinity; _recMax = -Infinity; _recSmoothBuf = [];
      document.getElementById('camOv').classList.add('show');
      const inFrame = lms.map(lm => _inFrame(lm)).filter(Boolean).length;
      let bestAtLying = null; lms.forEach((lm, i) => { _recTrack(lm); if (i === nLying - 1) bestAtLying = _recBest && _recBest.score; });
      const out = { inFrame, n: lms.length, frames: _recFrames.length, bestAtLying, bestFinal: _recBest && _recBest.score, hud: document.getElementById('camRecHud').innerText };
      await stopRecord();
      await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS.slr_l && SHOTS.slr_l.B; if (s && s.motion && s.canvas) { clearInterval(iv); res(); } else if (Date.now() - t0 > 20000) { clearInterval(iv); rej(new Error('동작 분석 저장 시간 초과')); } }, 50); });
      const s = SHOTS.slr_l.B; out.v = shotMetrics('slr_l', 'B').slrAngleL; out.upright = s.motion.upright; out.keys = s.motion.metrics.map(x => x.key); out.photo = calcM(s.pose, s.canvas.width, s.canvas.height, { tid: 'slr_l' }).slrAngleL; out.g0 = shotGrade('slr_l', 'B'); s.meta.gateOk = true; s.meta.issue = ''; out.g = shotGrade('slr_l', 'B'); out.mounted = s.meta.mounted;
      return out;
    }, { lms, nLying });
    assert.equal(r.inFrame, r.n, '합성 골격이 화면 안에 있어야 의미 있는 검사'); assert.equal(r.frames, r.n, '타임라인에는 전 구간이 기록된다');
    assert.ok(Math.abs(r.bestAtLying - 66) < 1.5, `누운 구간의 정점 ${r.bestAtLying}`);
    assert.ok(Math.abs(r.bestFinal - 66) < 1.5, `일어나 앉은 뒤에도 대표 장면은 그대로여야 한다: ${r.bestFinal}`);
    assert.match(r.hud, /누운 자세에서만/);
    assert.ok(Math.abs(r.v - 66) < 1.5, `영상 분석 최대각 ${r.v} (일어나 앉은 80°가 섞이면 안 된다)`); assert.ok(r.upright >= 10);
    assert.ok(Math.abs(r.photo - 66) < 1.5, `대표 사진의 각도 ${r.photo}`); assert.ok(!r.keys.includes('slrOpp'));
    // 기울기 센서가 없어 거치 여부를 확인하지 못한 녹화는 '정밀'이 아니다(예전: 정밀로 저장)
    // (가짜 카메라에는 서 있는 사람이 보이므로 녹화 시작 조건은 미충족으로 기록된다 → 그 사유를 걷어낸 뒤의 등급을 본다)
    assert.equal(r.g0.g, 'B'); assert.match(r.g0.why, /촬영 조건 미충족/);
    assert.equal(r.mounted, null); assert.equal(r.g.g, 'B'); assert.match(r.g.why, /거치 여부/);
    return `최대 ${r.v.toFixed(0)}° · 일어나 앉은 프레임 ${r.upright}장 제외`;
  }, { camVideo: makeCamVideo('cam_rot0', CACHE + '/img/front.jpg', { still: 30 }) });
};
