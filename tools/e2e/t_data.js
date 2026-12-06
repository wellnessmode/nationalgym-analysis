// 데이터 계층: 좌우 교정, 전후 점수 비교, 예전 저장 형식, 트레이너 지정점
'use strict';
const assert = require('node:assert/strict');
const { launch } = require('./harness.js');

async function withApp(fn, opt) { const h = await launch(opt); try { const r = await fn(h.page, h); assert.deepEqual(h.errors, [], '페이지 오류'); return r; } finally { await h.close(); } }
const HELPERS = () => {
  window.__load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  window.__frame = (img, p) => { p = p || {}; const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#d9d6d0'; x.fillRect(0, 0, W, H); const s = Math.min(W / img.width, H / img.height) * (p.scale || 0.8);
    x.translate(W / 2, H / 2); x.rotate((p.rot || 0) * Math.PI / 180); x.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s); return c; };
  window.__wait = (tid, slot, ms) => new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS[tid] && SHOTS[tid][slot]; if (s && s.pose && s.canvas) { clearInterval(iv); res(); } else if (Date.now() - t0 > (ms || 60000)) { clearInterval(iv); rej(new Error('시간 초과 ' + tid + slot)); } }, 80); });
  window.__upload = async (tid, slot, canvas) => { loadImg(tid, slot, canvas.toDataURL('image/jpeg', .9)); await __wait(tid, slot); };
  // 촬영 기록처럼 보이게: 거치·수평 확인·3회 반복(반복별 값 지정)
  window.__asLive = (tid, slot, reps) => { const s = SHOTS[tid][slot]; Object.assign(s.meta, { src: 'live', roll: 0.5, pitch: 1, mounted: true, gateOk: true, nRep: reps.length, auto: true, reps: reps.map(m => ({ m })) }); savePose(tid, slot, false); redrawSlot(tid, slot); };
};

exports['정면 사진을 후면 검사에 넣으면 좌우를 뒤집어 읽는다(검사 방향 기준 좌우 교정)'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full');
    const c = __frame(await __load('/_cache/img/front.jpg'), { rot: 3 });
    await __upload('ant', 'B', c); await __upload('post', 'B', c);
    const a = shotMetrics('ant', 'B'), p = shotMetrics('post', 'B');
    return { a: [a.shoulderTilt, a.spineAngle], p: [p.shoulderTilt, p.spineAngle], sw: [calcM(SHOTS.ant.B.pose, 720, 1280, { tid: 'ant' })._q.lrSwapped, calcM(SHOTS.post.B.pose, 720, 1280, { tid: 'post' })._q.lrSwapped] };
  });
  assert.equal(!!r.sw[0], false); assert.equal(r.sw[1], true, '후면 검사에서는 좌우 라벨을 교환해야 한다');
  assert.ok(Math.abs(r.a[0] + r.p[0]) < 1e-6 && Math.abs(r.a[1] + r.p[1]) < 1e-6, `부호만 반대여야 한다: ${JSON.stringify(r)}`);
  assert.ok(Math.abs(r.a[0]) > 1, '기울인 사진이므로 0이 아니어야 의미 있는 검사');
  return `정면 ${r.a[0].toFixed(2)}° ↔ 후면 ${r.p[0].toFixed(2)}°`;
});

exports['전후 점수 비교: 측정 오차 안의 차이는 점수를 바꾸지 않고, 오차를 넘은 변화만 반영한다'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full');
    const img = await __load('/_cache/img/front.jpg');
    await __upload('ant', 'B', __frame(img)); await __upload('ant', 'A', __frame(img));
    __asLive('ant', 'B', [{ shoulderTilt: -5.6, spineAngle: -0.4 }, { shoulderTilt: -5.2, spineAngle: -0.6 }, { shoulderTilt: -5.9, spineAngle: -0.2 }]);
    const run = reps => { __asLive('ant', 'A', reps); const p = pairedScores(), t = scoreDeltaText(p);
      return { b: p.pairB, a: p.pairA, d: p.delta, sig: p.sig, n: p.n, txt: t.txt, cls: t.cls, lvB: shotShow('ant', 'B', 'shoulderTilt', shotMetrics('ant', 'B').shoulderTilt).level,
        chg: mChange('shoulderTilt', shotMetrics('ant', 'B').shoulderTilt, shotMetrics('ant', 'A').shoulderTilt, shotUncert('ant', 'B', 'shoulderTilt'), shotUncert('ant', 'A', 'shoulderTilt')) }; };
    const near = run([{ shoulderTilt: -4.6, spineAngle: -0.3 }, { shoulderTilt: -4.2, spineAngle: -0.5 }, { shoulderTilt: -4.9, spineAngle: -0.1 }]); // 1° 차이 — 오차 안
    const far = run([{ shoulderTilt: -1.2, spineAngle: -0.3 }, { shoulderTilt: -0.8, spineAngle: -0.5 }, { shoulderTilt: -1.5, spineAngle: -0.1 }]);  // 4.4° 차이 — 오차 밖
    const worse = run([{ shoulderTilt: -9.2, spineAngle: -0.3 }, { shoulderTilt: -8.8, spineAngle: -0.5 }, { shoulderTilt: -9.5, spineAngle: -0.1 }]);
    showPhase('result'); renderResult();
    return { near, far, worse, hero: document.getElementById('rsHero').innerText.replace(/\s+/g, ' ') };
  });
  assert.equal(r.near.lvB, 'warn', 'Before는 "조금 높음"이어야 이 검사가 의미 있다');
  assert.equal(r.near.chg.verdict, 'same'); assert.equal(r.near.sig, false); assert.equal(r.near.d, 0, '오차 안의 차이가 점수 차이로 나오면 안 된다'); assert.equal(r.near.cls, 'same'); assert.match(r.near.txt, /변화 없음/);
  assert.equal(r.far.chg.verdict, 'better'); assert.equal(r.far.sig, true); assert.ok(r.far.d > 0 && r.far.cls === 'up', JSON.stringify(r.far)); assert.match(r.far.txt, /개선/);
  assert.equal(r.worse.chg.verdict, 'worse'); assert.ok(r.worse.d < 0 && r.worse.cls === 'down', JSON.stringify(r.worse)); assert.match(r.worse.txt, /하락/);
  assert.match(r.hero, /하락/, '결과 화면도 같은 문구');
  return `오차 안: ${r.near.txt} / 개선: ${r.far.txt}`;
});

exports['예전 버전이 저장한 기록: 좌표·동작 분석을 읽되 참고용으로 표시하고, 지표 정의가 다른 값은 섞지 않는다'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full');
    const c = __frame(await __load('/_cache/img/front.jpg')); const url = c.toDataURL('image/jpeg', .85);
    await ensurePoseEngine(); const d = await detectStill(c, 'ant'); const lm = d.landmarks.map(p => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4), z: 0, visibility: +p.visibility.toFixed(2) }));
    // v2 형식(자동 인식) · 레거시 배열 형식(수동 편집) · 예전 동작 분석(values 없음)
    await idbSet(LS + '_img_ant_B', url); localStorage.setItem(LS + '_pose_ant_B', JSON.stringify({ v: 2, edited: false, lm }));
    await idbSet(LS + '_img_post_B', url); localStorage.setItem(LS + '_pose_post_B', JSON.stringify(lm));
    await idbSet(LS + '_img_sh_flex_l_B', url); localStorage.setItem(LS + '_pose_sh_flex_l_B', JSON.stringify({ v: 2, edited: false, lm }));
    localStorage.setItem(LS + '_motion_sh_flex_l_B', JSON.stringify({ dur: 9.1, n: 200, reps: 3, metrics: [{ label: '외전 최대각', val: '171', unit: '°', level: 'ok' }, { label: '어깨 으쓱임', val: '12', unit: '%', level: 'warn' }], events: [], summary: '' }));
    // v3.0.0 이 저장한 동작 분석(값은 있지만 계산 방식이 예전 세대) — 이것도 지금 지표로 쓰면 안 된다
    await idbSet(LS + '_img_sh_flex_r_B', url); localStorage.setItem(LS + '_pose_sh_flex_r_B', JSON.stringify({ v: 3, edited: false, lm, meta: { v: 3, src: 'video', roll: 0, mounted: true, gateOk: true } }));
    localStorage.setItem(LS + '_motion_sh_flex_r_B', JSON.stringify({ v: 3, dur: 9, n: 200, reps: 3, values: { shoulderAbductionR: 171 }, metrics: [{ key: 'shoulderAbductionR', label: '팔 옆으로 들기 최대각', val: '171', unit: '°', level: 'ok', tier: 'A' }], events: [], summary: '' }));
    for (const tid of ['ant', 'post', 'sh_flex_l', 'sh_flex_r']) { loadImg(tid, 'B', url, true); await __wait(tid, 'B', 20000); }
    await new Promise(r => setTimeout(r, 500));
    const g = tid => shotGrade(tid, 'B'), m = shotMetrics('sh_flex_l', 'B');
    return { ant: { meta: SHOTS.ant.B.meta, g: g('ant'), edited: SHOTS.ant.B.poseEdited }, post: { meta: SHOTS.post.B.meta, g: g('post'), edited: SHOTS.post.B.poseEdited, hip: hipMarked(SHOTS.post.B), hasHip: 'hipTilt' in shotMetrics('post', 'B') },
      v3: { v: shotMetrics('sh_flex_r', 'B').shoulderAbductionR, panel: (document.getElementById('mp_sh_flex_r_B') || {}).innerText, u: shotUncert('sh_flex_r', 'B', 'shoulderAbductionR') },
      sh: { v: m.shoulderAbductionL, panel: (document.getElementById('mp_sh_flex_l_B') || {}).innerText, findings: buildFindings('B').filter(f => /가동범위/.test(f.sym)).map(f => f.level), hasMotion: !!SHOTS.sh_flex_l.B.motion } };
  });
  assert.equal(r.ant.meta.src, 'legacy'); assert.equal(r.ant.g.g, 'C'); assert.match(r.ant.g.why, /예전 기록/); assert.equal(r.ant.edited, false);
  assert.equal(r.post.edited, true, '레거시 배열 형식 = 수동 편집본'); assert.equal(r.post.hip, false, '어느 점을 고쳤는지 모르면 골반 지정으로 보지 않는다'); assert.equal(r.post.hasHip, false);
  assert.ok(r.sh.hasMotion); assert.match(r.sh.panel, /예전 방식 분석/);
  assert.ok(r.sh.v < 60, `예전 영상 분석의 171°를 지표로 가져오면 안 된다(대표 사진 값 사용): ${r.sh.v}`);
  assert.ok(r.v3.v < 60, `v3.0.0 영상 분석값(계산 방식이 다름)도 지표로 쓰면 안 된다: ${r.v3.v}`); assert.match(r.v3.panel, /예전 방식 분석/);
  return `예전 기록 등급 ${r.ant.g.label} · 외전(사진) ${r.sh.v.toFixed(0)}°`;
});

exports['점 편집·초기화·표시: 살짝 누른 점은 편집이 아니다 / 초기화는 회원 정보·AI 기록까지 지운다 / 참고 지표는 판정하지 않는다'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full');
    await __upload('ant', 'B', __frame(await __load('/_cache/img/front.jpg')));
    __asLive('ant', 'B', [{ shoulderTilt: 0.4, spineAngle: 0.1 }, { shoulderTilt: 0.5, spineAngle: 0.2 }, { shoulderTilt: 0.6, spineAngle: 0.3 }]);
    const s = SHOTS.ant.B, cv = s.canvas, rc = cv.getBoundingClientRect();
    const at = i => ({ x: rc.left + s.pose[i].x * rc.width, y: rc.top + s.pose[i].y * rc.height });
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true, cancelable: true }));
    const snap = () => ({ ed: (s.editedIdx || []).slice(), edited: !!s.poseEdited, v: shotMetrics('ant', 'B').shoulderTilt, hip: hipMarked(s), hasHip: 'hipTilt' in shotMetrics('ant', 'B') });
    togglePoseEdit('ant', 'B');
    const before = snap();
    // 1) 어깨·골반 두 점을 누르기만 함(옮기지 않음)
    for (const i of [11, 23, 24]) { const p = at(i); ev('pointerdown', p.x, p.y); ev('pointerup', p.x, p.y); }
    const tapped = snap();
    // 2) 손가락이 1px 떨린 정도
    { const p = at(11); ev('pointerdown', p.x, p.y); ev('pointermove', p.x + 0.6, p.y + 0.4); ev('pointerup', p.x + 0.6, p.y + 0.4); }
    const jiggled = snap();
    // 3) 실제로 끌어 옮김(골반 두 점)
    for (const i of [23, 24]) { const p = at(i); ev('pointerdown', p.x, p.y); ev('pointermove', p.x + 6, p.y - 5); ev('pointerup', p.x + 6, p.y - 5); }
    const dragged = snap();
    togglePoseEdit('ant', 'B');
    // 표시: 참고 지표는 개선·악화를 붙이지 않는다 / 머리 위치 음수 / 변화 없음의 이유
    const disp = { c: mChange('trunkLeanLat', 2, 14, 3, 3), c2: mChange('squatDrop', 30, 46, 5, 5), head: mNum('headOffsetAngle', -14), headPos: mNum('headOffsetAngle', 12),
      inBand: mChange('headOffsetAngle', -14, -2, 3, 3), warnOk: mChange('trunkShin', 30, 10, 5, 5), flip: mChange('shoulderTilt', 6, -6, 0.72, 0.72), okok: mChange('shoulderTilt', 3.5, -3.5, 1.2, 1.2) };
    // 반복 촬영 사이 '자세 풀기' 추적: 인식이 두세 프레임 끊긴 것·한 프레임만 달라진 것은 인정하지 않는다
    const rel = (() => { camTid = 'ant'; _camAspect = 720 / 1280; const ref = s.pose.map(p => p ? { ...p } : p), moved = ref.map((p, i) => p && (i === 25 || i === 27) ? { ...p, y: p.y - 0.06 } : p);
      const run = seq => { _resetRepState(); _repRef = ref; let t = 1000; seq.forEach(([lm, dt]) => { t += dt; _repTrack(lm, t); }); const r = _repReleased(); _resetRepState(); return r; };
      return { still: run(Array(60).fill([ref, 33])), drop3: run([[ref, 33], [null, 33], [null, 33], [null, 33], [ref, 33], [ref, 33]]), oneFrameSlow: run([[ref, 200], [moved, 200], [ref, 200], [ref, 200]]),
        step: run([[ref, 33], [moved, 33], [moved, 33], [moved, 33], [moved, 33], [moved, 33], [ref, 33]]), stepSlow: run([[ref, 200], [moved, 200], [moved, 200], [ref, 200]]), gone: run([[ref, 33], ...Array(20).fill([null, 33]), [ref, 33]]) }; })();
    // 초기화: 회원 정보·AI 기록·스냅숏까지
    document.getElementById('cName').value = '김회원'; document.getElementById('cAge').value = '63'; document.getElementById('cGender').value = 'F';
    AI_HISTORY.narrative.ant = { results: [{ text: '이전 회원 소견' }], active: 0 }; TRAINER_ONLY.finalReport = '이전 회원 메모';
    await idbSet(LS + '_snapshot', { meta: { name: '김회원' } });
    const adjBefore = _ageRomAdj();
    window.confirm = () => true; await clearAll();
    const cleared = { name: document.getElementById('cName').value, age: document.getElementById('cAge').value, gender: document.getElementById('cGender').value, adj: _ageRomAdj(),
      ai: Object.keys(AI_HISTORY.narrative).length, tr: TRAINER_ONLY.finalReport, snap: await idbGet(LS + '_snapshot'), img: await idbGet(LS + '_img_ant_B'), pose: localStorage.getItem(LS + '_pose_ant_B'), shot: !!(SHOTS.ant.B && SHOTS.ant.B.img) };
    return { before, tapped, jiggled, dragged, disp, adjBefore, cleared, rel };
  });
  // 누르기만 한 점은 편집이 아니다: 반복 촬영 중앙값이 유지되고 골반 높이가 켜지지 않는다
  assert.deepEqual(r.tapped.ed, [], '누르기만 했는데 편집한 점으로 기록됨'); assert.equal(r.tapped.edited, false); assert.equal(r.tapped.hasHip, false);
  assert.ok(Math.abs(r.tapped.v - 0.5) < 1e-9 && Math.abs(r.before.v - 0.5) < 1e-9, `반복 촬영 중앙값(0.5°)이 유지돼야 한다: ${r.before.v} → ${r.tapped.v}`);
  assert.deepEqual(r.jiggled.ed, [], '1px 떨림은 편집이 아니다');
  // 실제로 옮긴 점은 기록되고, 골반 두 점을 옮기면 골반 높이가 표시된다
  assert.deepEqual(r.dragged.ed.slice().sort(), [23, 24]); assert.equal(r.dragged.edited, true); assert.equal(r.dragged.hip, true); assert.equal(r.dragged.hasHip, true);
  // 표시
  assert.equal(r.disp.c.verdict, 'na'); assert.match(r.disp.c.txt, /^참고 \+12°$/); assert.equal(r.disp.c.cls, 'same'); assert.match(r.disp.c2.txt, /^참고 \+16%$/);
  assert.match(r.disp.head, /14°\(귀가 어깨보다 뒤\)/); assert.equal(r.disp.headPos, '12°');
  assert.equal(r.disp.inBand.txt, '변화 없음'); assert.match(r.disp.inBand.tip, /정상 범위 안/);
  assert.match(r.disp.warnOk.txt, /^개선/, '주의 → 정상으로 바뀐 변화는 개선'); assert.equal(r.disp.flip.txt, '방향 바뀜'); assert.equal(r.disp.okok.txt, '변화 없음');
  // 자세 풀기 인정 조건
  assert.deepEqual(r.rel, { still: false, drop3: false, oneFrameSlow: false, step: true, stepSlow: true, gone: true }, '자세 풀기 판정: ' + JSON.stringify(r.rel));
  // 초기화
  assert.equal(r.adjBefore, -10, '63세 → 가동범위 목표 완화가 걸려 있었어야 의미 있는 검사');
  assert.deepEqual({ name: r.cleared.name, age: r.cleared.age, gender: r.cleared.gender, adj: r.cleared.adj, ai: r.cleared.ai, tr: r.cleared.tr }, { name: '', age: '', gender: 'M', adj: 0, ai: 0, tr: '' }, '초기화 뒤 이전 회원 정보가 남음');
  assert.equal(r.cleared.snap, undefined); assert.equal(r.cleared.img, undefined); assert.equal(r.cleared.pose, null); assert.equal(r.cleared.shot, false);
  return `누르기만 함 → 편집 아님(중앙값 ${r.tapped.v.toFixed(1)}° 유지) · 끌어 옮김 → 골반 표시 · 초기화 뒤 회원 정보 비움`;
});

