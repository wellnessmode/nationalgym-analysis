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
    for (const tid of ['ant', 'post', 'sh_flex_l']) { loadImg(tid, 'B', url, true); await __wait(tid, 'B', 20000); }
    await new Promise(r => setTimeout(r, 500));
    const g = tid => shotGrade(tid, 'B'), m = shotMetrics('sh_flex_l', 'B');
    return { ant: { meta: SHOTS.ant.B.meta, g: g('ant'), edited: SHOTS.ant.B.poseEdited }, post: { meta: SHOTS.post.B.meta, g: g('post'), edited: SHOTS.post.B.poseEdited, hip: hipMarked(SHOTS.post.B), hasHip: 'hipTilt' in shotMetrics('post', 'B') },
      sh: { v: m.shoulderAbductionL, panel: (document.getElementById('mp_sh_flex_l_B') || {}).innerText, findings: buildFindings('B').filter(f => /가동범위/.test(f.sym)).map(f => f.level), hasMotion: !!SHOTS.sh_flex_l.B.motion } };
  });
  assert.equal(r.ant.meta.src, 'legacy'); assert.equal(r.ant.g.g, 'C'); assert.match(r.ant.g.why, /예전 기록/); assert.equal(r.ant.edited, false);
  assert.equal(r.post.edited, true, '레거시 배열 형식 = 수동 편집본'); assert.equal(r.post.hip, false, '어느 점을 고쳤는지 모르면 골반 지정으로 보지 않는다'); assert.equal(r.post.hasHip, false);
  assert.ok(r.sh.hasMotion); assert.match(r.sh.panel, /예전 방식 분석/);
  assert.ok(r.sh.v < 60, `예전 영상 분석의 171°를 지표로 가져오면 안 된다(대표 사진 값 사용): ${r.sh.v}`);
  return `예전 기록 등급 ${r.ant.g.label} · 외전(사진) ${r.sh.v.toFixed(0)}°`;
});
