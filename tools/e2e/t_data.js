// 데이터 계층: 좌우 교정, 전후 점수 비교, 예전 저장 형식, 트레이너 지정점
'use strict';
const assert = require('node:assert/strict');
const { launch } = require('./harness.js');

async function withApp(fn, opt) { const h = await launch(opt); try { const r = await fn(h.page, h); assert.deepEqual(h.errors, [], '페이지 오류'); return r; } finally { await h.close(); } }
const HELPERS = () => {
  window.__load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  window.__frame = (img, p) => { p = p || {}; const W = p.W || 720, H = p.H || 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#d9d6d0'; x.fillRect(0, 0, W, H); const s = Math.min(W / img.width, H / img.height) * (p.scale || 0.8);
    x.translate(W / 2, H / 2); x.rotate((p.rot || 0) * Math.PI / 180); x.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s); return c; };
  window.__wait = (tid, slot, ms) => new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS[tid] && SHOTS[tid][slot]; if (s && s.pose && s.canvas) { clearInterval(iv); res(); } else if (Date.now() - t0 > (ms || 60000)) { clearInterval(iv); rej(new Error('시간 초과 ' + tid + slot)); } }, 80); });
  window.__upload = async (tid, slot, canvas) => { const c0 = SHOTS[tid] && SHOTS[tid][slot] && SHOTS[tid][slot].canvas; loadImg(tid, slot, canvas.toDataURL('image/jpeg', .9));
    // 같은 칸에 다시 올리는 경우에도 '새 사진'의 인식이 끝날 때까지 기다린다(이전 사진의 좌표가 남아 있는 것을 보고 끝났다고 착각하지 않게)
    await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS[tid] && SHOTS[tid][slot]; if (s && s.pose && s.canvas && s.canvas !== c0) { clearInterval(iv); res(); } else if (Date.now() - t0 > 60000) { clearInterval(iv); rej(new Error('시간 초과 ' + tid + slot)); } }, 80); }); };
  // 기다림에 시간 제한을 둔다(조건이 안 맞으면 멈춰 있지 않고 실패로 끝나게)
  window.__to = (pr, ms, msg) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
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
    const hero = document.getElementById('rsHero').innerText.replace(/\s+/g, ' ');
    // 지표 단위 짝 맞춤: 골반 높이는 '양쪽 점을 직접 지정한 사진'에서만 나온다. Before 는 정면·후면 둘 다, After 는 정면만 지정하면
    // 후면 Before 의 골반 값이 After 에 짝 없이 섞여 들어가면 안 된다(예전: Before = 정면·후면 평균, After = 정면만).
    await __upload('post', 'B', __frame(img)); await __upload('post', 'A', __frame(img));
    const mark = (tid, slot, dy) => { const s = SHOTS[tid][slot]; s.pose[23].y += dy; s.editedIdx = [23, 24]; savePose(tid, slot, true); };
    mark('ant', 'B', 0.012); mark('post', 'B', -0.02); mark('ant', 'A', 0.004);
    const ps = pairedScores(), info = (m, k) => m._info[k] ? m._info[k].tests.slice() : null;
    const pairing = { hipTestsB: info(ps.mapB, 'hipTilt'), hipTestsA: info(ps.mapA, 'hipTilt'), shTestsB: info(ps.mapB, 'shoulderTilt'), shTestsA: info(ps.mapA, 'shoulderTilt'),
      hipB: ps.mapB.hipTilt, antHipB: shotMetrics('ant', 'B').hipTilt, postHipB: shotMetrics('post', 'B').hipTilt, postHipA: shotMetrics('post', 'A').hipTilt, fullHipTestsB: info(ps.aggB, 'hipTilt') };
    // 세션 기록(실제 화면을 그려서 확인): 목록의 "앞 → 뒤"와 그래프의 '그날 전후' 선은 같은 점수(같은 항목끼리),
    // 그래프의 Before 선은 모든 세션에서 전체 항목 점수(서로 다른 뜻의 점수를 한 선으로 잇지 않는다)
    const sess = [{ id: 1, date: '2026-01-01', scoreVer: 3, scoreB: 72, scoreA: 90, pairB: 78, pairA: 85, pairN: 2 },   // After 는 일부 검사만
      { id: 2, date: '2026-01-08', scoreVer: 3, scoreB: 80, scoreA: null, pairB: null, pairA: null, pairN: 0 },          // After 없음
      { id: 3, date: '2026-01-15', scoreVer: 3, scoreB: 70, scoreA: 88 },                                                // 같은 항목 점수가 없는 예전 저장분(v3.0.0·3.0.1)
      { id: 4, date: '2026-01-22', scoreVer: 3, scoreB: 64, scoreA: 91, pairB: null, pairA: null, pairN: 0 },            // After 는 있지만 비교할 항목이 없음
      { id: 5, date: '2026-01-29', scoreVer: 3, scoreB: null, scoreA: null, pairN: 0 },                                  // 점수 없음 → 선을 끊는다
      { id: 6, date: '2026-02-05', scoreVer: 3, scoreB: 75, scoreA: 80, pairB: 75, pairA: 83, pairN: 4 }];
    if (!document.getElementById('sessionHistoryContent')) { const d = document.createElement('div'); d.id = 'sessionHistoryContent'; document.body.appendChild(d); }
    document.getElementById('cName').value = '홍길동'; const ls0 = listSessionsByName; listSessionsByName = async () => sess.map(s => ({ ...s }));
    const P = CanvasRenderingContext2D.prototype, o = { arc: P.arc, moveTo: P.moveTo, lineTo: P.lineTo }, arcs = [], path = [], on = c => c.canvas && c.canvas.id === 'trendChart';
    P.arc = function (x, y, r) { if (on(this)) arcs.push({ y, r }); return o.arc.apply(this, arguments); };
    P.moveTo = function (x, y) { if (on(this)) path.push({ t: 'M', x, y, col: String(this.strokeStyle) }); return o.moveTo.apply(this, arguments); };
    P.lineTo = function (x, y) { if (on(this)) path.push({ t: 'L', x, y, col: String(this.strokeStyle) }); return o.lineTo.apply(this, arguments); };
    try { await renderSessionHistory(); } finally { Object.assign(P, o); listSessionsByName = ls0; }
    const toScore = y => Math.round((20 + 134 - y) / 134 * 100); // 그래프 영역: 위 여백 20, 높이 180 − 20 − 26
    const blue = path.filter(q => q.col === '#1d6fd6'), orange = path.filter(q => q.col === '#ea580c');
    const chart = { list: [...document.querySelectorAll('#sessionHistoryContent .sess-row')].map(r => [...r.querySelectorAll('.sess-score')].map(e => e.textContent.trim())),
      rows: sess.map(s => { const x = sessScores(s); return [x.b, x.a]; }), before: arcs.filter(a => a.r === 4).map(a => toScore(a.y)), after: arcs.filter(a => a.r === 5).map(a => toScore(a.y)), pairStart: arcs.filter(a => a.r === 3).map(a => toScore(a.y)),
      beforeLine: orange.map(q => q.t).join(''), beforeLineScores: orange.map(q => toScore(q.y)), dayLines: blue.map(q => q.t).join(''), dayVertical: blue.every((q, i) => i % 2 === 0 || q.x === blue[i - 1].x), dayScores: blue.map(q => toScore(q.y)) };
    // 세션이 많을 때(45회): 그날 전후 선이 옆 세션의 점과 겹치거나, 자기 날짜보다 다음 날짜에 더 가깝게 놓이면 안 된다
    const many = Array.from({ length: 45 }, (_, i) => ({ id: 100 + i, date: new Date(2026, 0, 1 + i).toISOString(), scoreVer: 3, scoreB: 70, scoreA: 80, pairB: 70, pairA: 80, pairN: 3 }));
    const arcs2 = []; P.arc = function (x, y, r) { if (on(this)) arcs2.push({ x, r, col: String(this.fillStyle) }); return o.arc.apply(this, arguments); };
    try { drawTrendChart(many); } finally { Object.assign(P, o); }
    const bef = arcs2.filter(a => a.col === '#ea580c'), aft = arcs2.filter(a => a.col === '#1d6fd6'); let minGap = Infinity, nearerOwn = true;
    for (let i = 0; i + 1 < many.length; i++) { minGap = Math.min(minGap, (bef[i + 1].x - bef[i + 1].r) - (aft[i].x + aft[i].r)); if (aft[i].x - bef[i].x >= bef[i + 1].x - aft[i].x) nearerOwn = false; }
    chart.many = { nB: bef.length, nA: aft.length, minGap: +minGap.toFixed(2), nearerOwn };
    return { near, far, worse, hero, pairing, chart };
  });
  assert.equal(r.near.lvB, 'warn', 'Before는 "조금 높음"이어야 이 검사가 의미 있다');
  assert.equal(r.near.chg.verdict, 'same'); assert.equal(r.near.sig, false); assert.equal(r.near.d, 0, '오차 안의 차이가 점수 차이로 나오면 안 된다'); assert.equal(r.near.cls, 'same'); assert.match(r.near.txt, /변화 없음/);
  assert.equal(r.far.chg.verdict, 'better'); assert.equal(r.far.sig, true); assert.ok(r.far.d > 0 && r.far.cls === 'up', JSON.stringify(r.far)); assert.match(r.far.txt, /개선/);
  assert.equal(r.worse.chg.verdict, 'worse'); assert.ok(r.worse.d < 0 && r.worse.cls === 'down', JSON.stringify(r.worse)); assert.match(r.worse.txt, /하락/);
  assert.match(r.hero, /하락/, '결과 화면도 같은 문구');
  // 지표까지 짝을 맞춘다
  const pg = r.pairing;
  assert.equal(typeof pg.postHipB, 'number'); assert.equal(pg.postHipA, undefined, 'After 후면에는 골반 점을 지정하지 않았다');
  assert.deepEqual(pg.fullHipTestsB, ['ant', 'post'], 'Before 전체 집계에는 정면·후면 골반이 모두 들어가야 의미 있는 검사');
  assert.deepEqual(pg.hipTestsB, ['ant'], '전후 비교의 Before 골반 높이에 After 짝이 없는 후면 값이 섞임'); assert.deepEqual(pg.hipTestsA, ['ant']);
  assert.ok(Math.abs(pg.hipB - pg.antHipB) < 1e-9 && Math.abs(pg.antHipB - pg.postHipB) > 1, `전후 비교의 Before 골반 = 정면 값 그대로: ${pg.hipB} / 정면 ${pg.antHipB} / 후면 ${pg.postHipB}`);
  assert.deepEqual(pg.shTestsB, ['ant', 'post'], '양쪽에 다 있는 지표는 두 검사 모두 반영'); assert.deepEqual(pg.shTestsA, ['ant', 'post']);
  // 세션 목록(최신이 위)과 추이 그래프
  const ch = r.chart, txt = v => v === null ? '—' : String(v);
  assert.deepEqual(ch.rows, [[78, 85], [80, null], [70, 88], [64, null], [null, null], [75, 83]], '세션별 전후 점수');
  assert.deepEqual(ch.list, ch.rows.slice().reverse().map(x => x.map(txt)), '화면의 세션 목록 = 같은 항목끼리의 전후 점수(없으면 전체 항목 점수)');
  assert.deepEqual(ch.before, [72, 80, 70, 64, 75], '그래프의 Before 점은 모든 세션에서 전체 항목 점수(같은 항목 점수와 섞어 잇지 않는다)');
  assert.equal(ch.beforeLine, 'MLLLM', 'Before 선: 점수가 있는 세션끼리만 잇고, 없는 세션에서 끊는다'); assert.deepEqual(ch.beforeLineScores, [72, 80, 70, 64, 75], 'Before 선도 전체 항목 점수를 잇는다');
  assert.deepEqual(ch.after, [85, 88, 83], '그날 전후의 After 점(비교할 항목이 없는 세션은 그리지 않는다)'); assert.deepEqual(ch.pairStart, [78, 70, 75], '그날 전후의 시작점 = 같은 항목끼리의 Before');
  assert.equal(ch.dayLines, 'MLMLML', '그날 전후는 세션마다 따로 세운 선(세션끼리 잇지 않는다)'); assert.ok(ch.dayVertical, '세로선이어야 한다'); assert.deepEqual(ch.dayScores, [78, 85, 70, 88, 75, 83], '목록의 "앞 → 뒤"와 같은 숫자');
  assert.deepEqual([ch.many.nB, ch.many.nA], [45, 45]); assert.ok(ch.many.minGap > 0 && ch.many.nearerOwn, `세션 45회: 그날 전후 선이 옆 세션과 겹치거나 다음 날짜에 더 가까움 — ${JSON.stringify(ch.many)}`);
  return `오차 안: ${r.near.txt} / 개선: ${r.far.txt} / 골반 높이는 정면끼리만 비교 / 세션 목록 = 그래프의 그날 전후`;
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
    // v3.0.0·3.0.1 이 저장한 정면 3회 촬영 기록: 좌표는 원본에서 쟀지만 사진은 720px 축소본으로 저장돼 있다('그대로 저장' 표시가 없다)
    const liveMeta = { v: 3, src: 'live', roll: 0.4, pitch: 1, mounted: true, gateOk: true, nRep: 3, auto: true, reps: [{ m: { shoulderTilt: 0.4, spineAngle: 0.1 } }, { m: { shoulderTilt: 0.5, spineAngle: 0.2 } }, { m: { shoulderTilt: 0.6, spineAngle: 0.3 } }] };
    await idbSet(LS + '_img_ant_A', url); localStorage.setItem(LS + '_pose_ant_A', JSON.stringify({ v: 3, edited: false, lm, meta: liveMeta, ed: [] }));
    // v3.0.2 가 표시 없이 '그대로' 저장한 사진: 폭이 720px 보다 크면 축소본일 수 없다
    const big = __frame(await __load('/_cache/img/front.jpg'), { W: 900, H: 1600 }), bigUrl = big.toDataURL('image/jpeg', .9);
    const dBig = await detectStill(big, 'post'); const lmBig = dBig.landmarks.map(p => ({ x: +p.x.toFixed(5), y: +p.y.toFixed(5), z: 0, visibility: +p.visibility.toFixed(2) }));
    await idbSet(LS + '_img_post_A', bigUrl); localStorage.setItem(LS + '_pose_post_A', JSON.stringify({ v: 3, edited: false, lm: lmBig, meta: liveMeta, ed: [] }));
    for (const [tid, slot, u] of [['ant', 'B', url], ['post', 'B', url], ['sh_flex_l', 'B', url], ['sh_flex_r', 'B', url], ['ant', 'A', url], ['post', 'A', bigUrl]]) { loadImg(tid, slot, u, true); await __wait(tid, slot, 20000); }
    await new Promise(r => setTimeout(r, 500));
    const g = tid => shotGrade(tid, 'B'), m = shotMetrics('sh_flex_l', 'B');
    // 예전 저장본에서 '재분석' 버튼을 누른다(축소본 → 등급·안내에 반영 / 그대로 저장된 사진 → 정밀 유지)
    const reanalyze = async (tid, slot) => { const s = SHOTS[tid][slot], g0 = shotGrade(tid, slot), flag0 = { reduced: !!s.meta.reduced, img: s.meta.img || null };
      s.meta.eng = null; [...document.querySelectorAll(`#zone_${tid}_${slot} .photo-retake`)].find(b => /재분석/.test(b.textContent)).click();
      await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (s.meta && s.meta.eng) { clearInterval(iv); res(); } else if (Date.now() - t0 > 30000) { clearInterval(iv); rej(new Error('재분석 시간 초과 ' + tid + slot)); } }, 100); });
      return { g0, flag0, g1: shotGrade(tid, slot), re: s.meta.reanalyzed || null, w: s.canvas.width }; };
    // 복원 직후 화면(다시 그리라고 따로 부르지 않는다): 사진 칸의 등급 표시와 즉시 분석 안내도 '예전 방식 영상'을 반영해야 한다
    const oldVid = { g: g('sh_flex_r'), line: shotGradeLine('sh_flex_r', 'B'), att: _attemptText('sh_flex_r', 'B', 'shoulderAbductionR'), reduced: !!SHOTS.sh_flex_r.B.meta.reduced, hint: (document.getElementById('la_sh_flex_r') || {}).innerText || '',
      badge: (document.getElementById('tcb_sh_flex_r_B') || {}).textContent || '', laGrade: ((document.querySelector('#la_sh_flex_r .la-grade') || {}).innerText || '') };
    const small = await reanalyze('ant', 'A'), wide = await reanalyze('post', 'A');
    // 여기까지의 결과를 먼저 모은다(아래에서 초기화까지 돌린다)
    const out = { oldVid, small, wide, ant: { meta: SHOTS.ant.B.meta, g: g('ant'), edited: SHOTS.ant.B.poseEdited }, post: { meta: SHOTS.post.B.meta, g: g('post'), edited: SHOTS.post.B.poseEdited, hip: hipMarked(SHOTS.post.B), hasHip: 'hipTilt' in shotMetrics('post', 'B') },
      v3: { v: shotMetrics('sh_flex_r', 'B').shoulderAbductionR, panel: (document.getElementById('mp_sh_flex_r_B') || {}).innerText, u: shotUncert('sh_flex_r', 'B', 'shoulderAbductionR') },
      sh: { v: m.shoulderAbductionL, panel: (document.getElementById('mp_sh_flex_l_B') || {}).innerText, findings: buildFindings('B').filter(f => /가동범위/.test(f.sym)).map(f => f.level), hasMotion: !!SHOTS.sh_flex_l.B.motion } };
    // 사진 저장소(IndexedDB)를 못 쓰는 환경: 축소 사본(localStorage)으로라도 이전 검사를 다시 연다(예전: 읽다가 오류로 복원 전체가 멈춤)
    const tiny = document.createElement('canvas'); tiny.width = 360; tiny.height = 640; tiny.getContext('2d').drawImage(c, 0, 0, 360, 640);
    localStorage.setItem(LS + '_img_trunk_l_B', tiny.toDataURL('image/jpeg', .6));
    const idbGet0 = idbGet; idbGet = () => Promise.reject(new Error('IndexedDB 사용 불가')); let noIdb;
    try { await restoreAll(); await __wait('trunk_l', 'B', 30000);
      if (!localStorage.getItem(LS + '_meta')) localStorage.setItem(LS + '_meta', JSON.stringify({ name: '홍길동', savedAt: Date.now() }));
      const cp = await checkPreviousSession(); // 앱을 열 때 '이전 검사 복원' 안내를 띄울지 정하는 함수
      noIdb = { ok: true, w: SHOTS.trunk_l.B.canvas.width, prompt: !!(cp && cp.photoCount >= 1) };
      // 같은 환경에서 초기화: 사진 저장소 삭제가 실패해도 축소 사본·좌표는 지워져야 한다(남으면 다음에 열 때 되살아난다)
      const idbDel0 = idbDel; idbDel = () => Promise.reject(new Error('IndexedDB 사용 불가')); window.confirm = () => true;
      try { await clearAll(); } finally { idbDel = idbDel0; }
      noIdb.left = ['img', 'mk', 'pose', 'motion'].flatMap(k => TESTS.flatMap(t => ['B', 'A'].map(sl => localStorage.getItem(`${LS}_${k}_${t.id}_${sl}`)))).filter(Boolean).length;
    } catch (e) { noIdb = { ok: false, err: String(e) }; } finally { idbGet = idbGet0; }
    out.noIdb = noIdb; return out;
  });
  assert.equal(r.ant.meta.src, 'legacy'); assert.equal(r.ant.g.g, 'C'); assert.match(r.ant.g.why, /예전 기록/); assert.equal(r.ant.edited, false);
  assert.equal(r.post.edited, true, '레거시 배열 형식 = 수동 편집본'); assert.equal(r.post.hip, false, '어느 점을 고쳤는지 모르면 골반 지정으로 보지 않는다'); assert.equal(r.post.hasHip, false);
  assert.ok(r.sh.hasMotion); assert.match(r.sh.panel, /예전 방식 분석/);
  assert.ok(r.sh.v < 60, `예전 영상 분석의 171°를 지표로 가져오면 안 된다(대표 사진 값 사용): ${r.sh.v}`);
  assert.ok(r.v3.v < 60, `v3.0.0 영상 분석값(계산 방식이 다름)도 지표로 쓰면 안 된다: ${r.v3.v}`); assert.match(r.v3.panel, /예전 방식 분석/);
  // 예전 방식 영상: 값이 대표 장면 한 장에서 나오므로 '정밀'도 '영상 N회 반복'도 아니다
  assert.equal(r.oldVid.g.g, 'B', '예전 방식 영상이 정밀 등급으로 나옴'); assert.match(r.oldVid.g.why, /예전 방식 영상 분석/);
  assert.match(r.oldVid.att, /예전 방식 영상 — 대표 장면 1장/); assert.doesNotMatch(r.oldVid.line, /영상 3회/); assert.match(r.oldVid.hint, /예전 방식으로 분석한 영상/);
  assert.equal(r.oldVid.badge, '완료 · 보통', '복원 직후 사진 칸의 등급 표시(동작 분석이 붙은 뒤 다시 그려져야 한다)'); assert.match(r.oldVid.laGrade, /보통/, '복원 직후 즉시 분석의 등급 줄');
  // 예전 버전이 720px 로 줄여 저장한 사진: 다시 분석하면 '축소 저장본 기준'으로 표시(예전: 표시 없이 정밀 등급 유지)
  assert.equal(r.small.g0.g, 'A', '재분석 전에는 촬영 때 좌표 그대로이므로 정밀: ' + r.small.g0.why); assert.deepEqual(r.small.flag0, { reduced: true, img: null });
  assert.equal(r.small.re, 'reduced'); assert.equal(r.small.g1.g, 'B'); assert.match(r.small.g1.why, /축소 저장본/);
  // 폭이 720px 보다 큰 저장본은 줄인 사본이 아니다 → 재분석해도 정밀 그대로
  assert.equal(r.wide.w, 900); assert.deepEqual(r.wide.flag0, { reduced: false, img: 'full' }); assert.equal(r.wide.re, null); assert.equal(r.wide.g1.g, 'A', r.wide.g1.why);
  assert.equal(r.oldVid.reduced, true);
  assert.deepEqual(r.noIdb, { ok: true, w: 360, prompt: true, left: 0 }, '사진 저장소를 못 쓸 때: 축소 사본으로 복원 · 시작 때 복원 안내 · 초기화하면 사본까지 삭제 — ' + JSON.stringify(r.noIdb));
  return `예전 기록 등급 ${r.ant.g.label} · 외전(사진) ${r.sh.v.toFixed(0)}° · 예전 방식 영상 → ${r.oldVid.g.label} · 720px 저장본 재분석 → ${r.small.g1.label}`;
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
    // 4) 손 뗀 신호를 놓친 끌기(화면 밖에서 뗌 등): 다음에 다른 점을 누를 때, 그때까지 옮긴 것을 먼저 저장하고 새 끌기를 시작한다.
    //    (합성 이벤트의 포인터는 '붙잡힌' 상태가 아니라서 이 경로를 탄다. 손가락 두 개가 동시에 닿아 있는 경우는 아래 실제 터치 테스트가 확인)
    const ev2 = (type, x, y, id) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, bubbles: true, cancelable: true }));
    const rec = () => JSON.parse(localStorage.getItem(LS + '_pose_ant_B'));
    const y11 = s.pose[11].y, y12 = s.pose[12].y; { const a = at(11), b = at(12);
      ev2('pointerdown', a.x, a.y, 21); ev2('pointermove', a.x, a.y - 9, 21); ev2('pointerdown', b.x, b.y, 22); ev2('pointermove', a.x, a.y - 12, 21); ev2('pointerup', b.x, b.y, 22); ev2('pointerup', a.x, a.y - 12, 21); }
    const multi = { ...snap(), moved11px: (s.pose[11].y - y11) * rc.height, moved12: s.pose[12].y - y12, savedY11: rec().lm[11].y, memY11: +s.pose[11].y.toFixed(5), savedEd: rec().ed.slice().sort((a, b) => a - b), savedEdited: rec().edited, dragLeft: dragLm };
    togglePoseEdit('ant', 'B');
    // 5) 재분석을 누르고 인식이 끝나기 전에 점을 끌기 시작 → 인식이 끝난 뒤 손을 뗌: 방금 인식한 좌표가 '직접 고친 것'으로 저장되면 안 된다
    togglePoseEdit('ant', 'B');
    { const a = at(13); s.meta.eng = null; [...document.querySelectorAll('#zone_ant_B .photo-retake')].find(b => /재분석/.test(b.textContent)).click();
      ev2('pointerdown', a.x, a.y, 31); ev2('pointermove', a.x + 10, a.y - 10, 31);
      await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (s.meta && s.meta.eng) { clearInterval(iv); res(); } else if (Date.now() - t0 > 30000) { clearInterval(iv); rej(new Error('재분석 시간 초과')); } }, 50); });
      ev2('pointerup', a.x + 10, a.y - 10, 31); }
    const reDrag = { edited: !!s.poseEdited, ed: (s.editedIdx || []).slice(), savedEdited: rec().edited, dragLeft: dragLm, editOn: !!editPose };
    // 6) 점을 끄는 중에 그 칸에 새 사진이 들어옴(재촬영) → 예전 사진에서 손을 떼도 새 사진의 좌표가 '직접 고친 것'이 되면 안 된다
    togglePoseEdit('ant', 'B');
    { const a = at(13), old = s.canvas; ev2('pointerdown', a.x, a.y, 41); ev2('pointermove', a.x + 10, a.y - 10, 41);
      await __upload('ant', 'B', __frame(await __load('/_cache/img/front.jpg'), { rot: 1 }));
      old.dispatchEvent(new PointerEvent('pointerup', { clientX: a.x + 10, clientY: a.y - 10, pointerId: 41, bubbles: true, cancelable: true })); }
    const retake = { edited: !!s.poseEdited, savedEdited: rec().edited, dragLeft: dragLm, newCanvas: s.canvas !== cv, editOn: !!editPose };
    if (editPose) togglePoseEdit('ant', 'B');
    // 7) 점을 끄는 중에 좌표가 통째로 새 것으로 바뀜(재분석 결과가 들어온 것과 같은 상태인데, 끌기 기록은 남아 있는 경우):
    //    계속 끌어도 새 좌표는 움직이지 않고, 손을 떼도 '직접 고친 것'으로 저장되지 않아야 한다
    togglePoseEdit('ant', 'B');
    const swap = (() => { const cv2 = s.canvas, rc2 = cv2.getBoundingClientRect(), a = { x: rc2.left + s.pose[13].x * rc2.width, y: rc2.top + s.pose[13].y * rc2.height };
      const e3 = (type, x, y) => cv2.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 51, bubbles: true, cancelable: true }));
      e3('pointerdown', a.x, a.y); e3('pointermove', a.x + 10, a.y - 10); const live = !!(dragLm && dragLm.moved);
      const fresh = s.pose.map(q => q ? { ...q } : q), x13 = fresh[13].x, y13 = fresh[13].y; s.pose = fresh; s.poseEdited = false; s.editedIdx = []; savePose('ant', 'B', false);
      e3('pointermove', a.x + 20, a.y - 20); e3('pointerup', a.x + 20, a.y - 20);
      return { live, moved: s.pose[13].x !== x13 || s.pose[13].y !== y13, edited: !!s.poseEdited, savedEdited: rec().edited, ed: (s.editedIdx || []).slice(), dragLeft: dragLm }; })();
    if (editPose) togglePoseEdit('ant', 'B');
    // 표시: 참고 지표는 개선·악화를 붙이지 않는다 / 머리 위치 음수 / 변화 없음의 이유
    const disp = { c: mChange('trunkLeanLat', 2, 14, 3, 3), c2: mChange('squatDrop', 30, 46, 5, 5), head: mNum('headOffsetAngle', -14), headPos: mNum('headOffsetAngle', 12),
      inBand: mChange('headOffsetAngle', -14, -2, 3, 3), warnOk: mChange('trunkShin', 30, 10, 5, 5), flip: mChange('shoulderTilt', 6, -6, 0.72, 0.72), okok: mChange('shoulderTilt', 3.5, -3.5, 1.2, 1.2) };
    // 반복 촬영 사이 '자세 풀기' 추적: 인식이 두세 프레임 끊긴 것·한 프레임만 달라진 것은 인정하지 않는다
    const rel = (() => { camTid = 'ant'; _camAspect = 720 / 1280; const ref = s.pose.map(p => p ? { ...p } : p), moved = ref.map((p, i) => p && (i === 25 || i === 27) ? { ...p, y: p.y - 0.06 } : p);
      const run = seq => { _resetRepState(); _repRef = ref; let t = 1000; seq.forEach(([lm, dt]) => { t += dt; _repTrack(lm, t); }); const r = _repReleased(); _resetRepState(); return r; };
      return { still: run(Array(60).fill([ref, 33])), drop3: run([[ref, 33], [null, 33], [null, 33], [null, 33], [ref, 33], [ref, 33]]), oneFrameSlow: run([[ref, 200], [moved, 200], [ref, 200], [ref, 200]]),
        step: run([[ref, 33], [moved, 33], [moved, 33], [moved, 33], [moved, 33], [moved, 33], [ref, 33]]), stepSlow: run([[ref, 200], [moved, 200], [moved, 200], [ref, 200]]), gone: run([[ref, 33], ...Array(20).fill([null, 33]), [ref, 33]]) }; })();
    // 반복 촬영 도중 카메라 전환(이 페이지에는 카메라가 없어 전환 자체는 실패하지만, 반복 촬영 상태는 먼저 비워져야 한다)
    const flip = await (async () => { _resetRepState(); const c1 = document.createElement('canvas'); c1.width = 10; _repShots = [{ canvas: c1 }]; _repPhase = 'reset'; _repRef = s.pose.map(p => p ? { ...p } : p);
      const f0 = _camFacing, toast0 = toast, msgs = []; toast = m => { msgs.push(String(m)); return toast0(m); };
      try { flipCamera(); const out = { n: _repShots.length, phase: _repPhase, ref: _repRef, w: c1.width }; await new Promise(res => setTimeout(res, 600)); out.msgs = msgs.slice(); return out; }
      finally { toast = toast0; _camFacing = f0; try { localStorage.setItem('ng_cam_facing', f0); } catch (e) {} } })();
    // 초기화: 회원 정보·AI 기록·스냅숏까지
    document.getElementById('cName').value = '김회원'; document.getElementById('cAge').value = '63'; document.getElementById('cGender').value = 'F';
    AI_HISTORY.narrative.ant = { results: [{ text: '이전 회원 소견' }], active: 0 }; TRAINER_ONLY.finalReport = '이전 회원 메모';
    await idbSet(LS + '_snapshot', { meta: { name: '김회원' } });
    const adjBefore = _ageRomAdj();
    // 화면에 그려져 있는 회원 흔적: 즉시 분석 상자, AI 소견 상자, Before 미리보기(After 를 찍을 때 보이는 것), 체크리스트 선택·메모
    renderLocalAnalysis('ant'); renderNarrativeBox('ant', false);
    { const rf = document.getElementById('ref_ant'), ri = document.getElementById('refimg_ant'); if (rf && ri) { rf.style.display = 'flex'; ri.src = SHOTS.ant.B.canvas.toDataURL('image/jpeg', .5); }
      const it = TEST_CHECKLIST.ant[0]; selChk(it.id, 'B', 1, 'warn'); const ne = document.getElementById(`cn_${it.id}_B`); ne.value = '오른쪽이 높음'; saveChkNote(it.id, 'B', ne.value); }
    const dom = () => { const it = TEST_CHECKLIST.ant[0], rf = document.getElementById('ref_ant'), ri = document.getElementById('refimg_ant');
      return { la: !!document.getElementById('la_ant'), narr: !!document.getElementById('narr_ant'), ref: rf ? rf.style.display : null, refSrc: !!(ri && ri.getAttribute('src')), pills: document.querySelectorAll('.ci-pill[class*="on-"]').length, note: document.getElementById(`cn_${it.id}_B`).value }; };
    const domBefore = dom();
    // 초기화 버튼을 누르는 순간 자동 저장이 예약돼 있었고(0.3초 뒤 실행), 저장소를 지우는 데 시간이 걸리는 상황
    const cm0 = clearAllMotionData; clearAllMotionData = () => new Promise(r => setTimeout(r, 450)); autoSave();
    window.confirm = () => true; try { await clearAll(); } finally { clearAllMotionData = cm0; }
    await new Promise(r => setTimeout(r, 450)); const raceMeta = localStorage.getItem(LS + '_meta'), domAfter = dom();
    const cleared = { name: document.getElementById('cName').value, age: document.getElementById('cAge').value, gender: document.getElementById('cGender').value, adj: _ageRomAdj(),
      ai: Object.keys(AI_HISTORY.narrative).length, tr: TRAINER_ONLY.finalReport, snap: await idbGet(LS + '_snapshot'), img: await idbGet(LS + '_img_ant_B'), pose: localStorage.getItem(LS + '_pose_ant_B'), shot: !!(SHOTS.ant.B && SHOTS.ant.B.img) };
    return { before, tapped, jiggled, dragged, multi, reDrag, retake, swap, flip, raceMeta, disp, adjBefore, cleared, rel, domBefore, domAfter };
  });
  // 누르기만 한 점은 편집이 아니다: 반복 촬영 중앙값이 유지되고 골반 높이가 켜지지 않는다
  assert.deepEqual(r.tapped.ed, [], '누르기만 했는데 편집한 점으로 기록됨'); assert.equal(r.tapped.edited, false); assert.equal(r.tapped.hasHip, false);
  assert.ok(Math.abs(r.tapped.v - 0.5) < 1e-9 && Math.abs(r.before.v - 0.5) < 1e-9, `반복 촬영 중앙값(0.5°)이 유지돼야 한다: ${r.before.v} → ${r.tapped.v}`);
  assert.deepEqual(r.jiggled.ed, [], '1px 떨림은 편집이 아니다');
  // 실제로 옮긴 점은 기록되고, 골반 두 점을 옮기면 골반 높이가 표시된다
  assert.deepEqual(r.dragged.ed.slice().sort(), [23, 24]); assert.equal(r.dragged.edited, true); assert.equal(r.dragged.hip, true); assert.equal(r.dragged.hasHip, true);
  // 손 뗀 신호를 놓친 끌기: 다음 누름 때 그때까지 옮긴 것(−9px)이 저장되고, 그 뒤에 온 옛 포인터의 움직임(−12px)은 따르지 않는다
  assert.ok(Math.abs(r.multi.moved11px + 9) < 0.6, `옮긴 만큼(−9px) 저장돼야 한다: ${r.multi.moved11px.toFixed(2)}px`); assert.equal(r.multi.moved12, 0, '누르기만 한 점이 옮겨짐');
  assert.deepEqual(r.multi.savedEd, [11, 23, 24], '저장된 기록에 옮긴 점이 없음'); assert.equal(r.multi.savedEdited, true); assert.equal(r.multi.savedY11, r.multi.memY11, '옮긴 좌표가 저장되지 않음'); assert.equal(r.multi.dragLeft, null);
  // 재분석이 끝나는 사이에 끌던 것 / 재촬영으로 사진이 바뀐 뒤 뗀 것은 저장하지 않는다
  assert.deepEqual(r.reDrag, { edited: false, ed: [], savedEdited: false, dragLeft: null, editOn: false }, '재분석 중 끌기: 새로 인식한 좌표가 직접 고친 것으로 저장됨 — ' + JSON.stringify(r.reDrag));
  assert.deepEqual(r.retake, { edited: false, savedEdited: false, dragLeft: null, newCanvas: true, editOn: false }, '재촬영 중 끌기: 새 사진의 좌표가 직접 고친 것으로 저장됨 — ' + JSON.stringify(r.retake));
  assert.deepEqual(r.swap, { live: true, moved: false, edited: false, savedEdited: false, ed: [], dragLeft: null }, '끄는 중에 좌표가 바뀜: 새 좌표가 끌려 가거나 직접 고친 것으로 저장됨 — ' + JSON.stringify(r.swap));
  // 반복 촬영 도중 카메라를 바꾸면 처음부터 다시(찍어 둔 사진을 버리고, 자세 풀기 기준도 비운다). 전환에 실패해도 그 사실을 알린다
  assert.deepEqual({ n: r.flip.n, phase: r.flip.phase, ref: r.flip.ref, w: r.flip.w }, { n: 0, phase: 'hold', ref: null, w: 0 }, '카메라 전환 뒤 반복 촬영 상태: ' + JSON.stringify(r.flip));
  assert.ok(r.flip.msgs.some(m => /카메라/.test(m) && /처음부터 다시/.test(m)), '카메라 전환 안내에 "반복 촬영은 처음부터 다시"가 없음: ' + JSON.stringify(r.flip.msgs));
  // 초기화하면 화면에 그려져 있던 회원 흔적(즉시 분석·AI 소견·Before 미리보기·체크리스트 선택과 메모)도 사라진다
  assert.deepEqual(r.domBefore, { la: true, narr: true, ref: 'flex', refSrc: true, pills: 1, note: '오른쪽이 높음' }, '초기화 전 화면 상태(검사 조건): ' + JSON.stringify(r.domBefore));
  assert.deepEqual(r.domAfter, { la: false, narr: false, ref: 'none', refSrc: false, pills: 0, note: '' }, '초기화 뒤 화면에 이전 회원 흔적이 남음: ' + JSON.stringify(r.domAfter));
  // 초기화 도중에 예약돼 있던 자동 저장이 돌아도 이전 회원 정보가 다시 저장되지 않는다
  assert.ok(r.raceMeta === null || JSON.parse(r.raceMeta).name === '', '초기화 뒤 저장소에 이전 회원 정보가 남음: ' + r.raceMeta);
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

// 실제 터치 입력 경로(브라우저가 손가락마다 포인터를 붙잡는다): 끄는 손가락만 따르고, 다른 손가락은 무시한다
exports['점 편집 — 두 손가락: 한 점을 끄는 중에 다른 손가락이 닿아도 옮긴 점이 저장되고, 닿기만 한 점은 그대로'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const pts = await page.evaluate(async () => {
    startAnalysis('full');
    await __upload('ant', 'B', __frame(await __load('/_cache/img/front.jpg')));
    __asLive('ant', 'B', [{ shoulderTilt: 0.4, spineAngle: 0.1 }, { shoulderTilt: 0.5, spineAngle: 0.2 }, { shoulderTilt: 0.6, spineAngle: 0.3 }]);
    const s = SHOTS.ant.B, cv = s.canvas; cv.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 400));
    togglePoseEdit('ant', 'B');
    window.__pd = []; cv.addEventListener('pointerdown', e => window.__pd.push({ id: e.pointerId, type: e.pointerType }), true);
    window.__pu = []; ['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, e => window.__pu.push({ id: e.pointerId, t, y23: +(SHOTS.ant.B.pose[23].y * cv.getBoundingClientRect().height).toFixed(1) }), true));
    const rc = cv.getBoundingClientRect(), at = i => ({ x: rc.left + s.pose[i].x * rc.width, y: rc.top + s.pose[i].y * rc.height });
    return { a: at(23), b: at(24), y23: s.pose[23].y, x24: s.pose[24].x, y24: s.pose[24].y, rcH: rc.height, vw: innerWidth, vh: innerHeight };
  });
  for (const [x, y] of [[pts.a.x, pts.a.y], [pts.a.x, pts.a.y - 26], [pts.b.x, pts.b.y], [pts.b.x + 12, pts.b.y + 12]]) assert.ok(x >= 0 && x < pts.vw && y >= 0 && y < pts.vh, `터치할 점이 화면 밖: ${x.toFixed(0)},${y.toFixed(0)} / ${pts.vw}x${pts.vh}`);
  const cdp = await page.context().newCDPSession(page);
  const T = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const f1 = dy => ({ x: Math.round(pts.a.x), y: Math.round(pts.a.y + dy), id: 1 }), f2 = (dx, dy) => ({ x: Math.round(pts.b.x + dx), y: Math.round(pts.b.y + dy), id: 2 });
  await T('touchStart', [f1(0)]);
  await T('touchMove', [f1(-8)]); await T('touchMove', [f1(-20)]);
  await T('touchStart', [f1(-20), f2(0, 0)]);      // 두 번째 손가락이 다른 점(반대쪽 골반) 위에 닿는다
  await T('touchMove', [f1(-20), f2(12, 12)]);     // 두 번째 손가락을 움직여도 그 점은 옮겨지지 않는다
  await T('touchEnd', [f2(12, 12)]);               // 두 번째 손가락만 먼저 뗀다(touchEnd 에 적은 손가락이 떼어진다) — 끌기는 끝나지 않는다
  await T('touchMove', [f1(-26)]);                 // 첫 손가락은 계속 끈다
  await T('touchEnd', []);
  await page.waitForTimeout(200);
  const r = await page.evaluate(p => { const s = SHOTS.ant.B, rec = JSON.parse(localStorage.getItem(LS + '_pose_ant_B'));
    return { pd: window.__pd, pu: window.__pu, ed: (s.editedIdx || []).slice(), edited: !!s.poseEdited, dy23: (s.pose[23].y - p.y23) * p.rcH, d24: Math.abs(s.pose[24].x - p.x24) + Math.abs(s.pose[24].y - p.y24),
      savedEd: rec.ed, savedEdited: rec.edited, savedY23: rec.lm[23].y, memY23: +s.pose[23].y.toFixed(5), dragLeft: dragLm }; }, pts);
  assert.ok(r.pd.length >= 2 && r.pd.every(e => e.type === 'touch') && new Set(r.pd.map(e => e.id)).size >= 2, '터치 두 개가 사진에 닿았어야 의미 있는 검사: ' + JSON.stringify(r.pd));
  assert.ok(r.pu.length === 2 && r.pu.every(e => e.t === 'pointerup') && r.pu[0].id === r.pd[1].id && r.pu[1].id === r.pd[0].id, '두 번째 손가락을 먼저, 첫 손가락을 나중에 뗐어야 한다: ' + JSON.stringify(r.pu));
  assert.deepEqual(r.ed, [23], '끈 점만 직접 지정한 점으로 기록'); assert.equal(r.edited, true, '옮긴 점이 저장되지 않음(직접 지정으로 인정 안 됨)');
  assert.ok(Math.abs(r.dy23 + 26) < 3, `끈 만큼 옮겨져야 한다(두 번째 손가락을 뗀 뒤에도 계속): ${r.dy23.toFixed(1)}px`); assert.equal(r.d24, 0, '닿기만 한 점이 옮겨짐');
  assert.deepEqual(r.savedEd, [23]); assert.equal(r.savedEdited, true); assert.equal(r.savedY23, r.memY23, '옮긴 좌표가 저장되지 않음'); assert.equal(r.dragLeft, null);
  return `끈 점 ${r.dy23.toFixed(0)}px 이동·저장 · 닿기만 한 점 그대로`;
}, { hasTouch: true });

// 사진을 올리고 인식이 끝나기 전에 불러오기·초기화가 칸을 비운 경우: 뒤늦게 끝난 인식이 이전 회원의 좌표를 빈 칸에 다시 써 넣으면 안 된다
exports['비우는 중에 끝난 인식: 불러오기·초기화 직전에 올린 사진의 좌표·사진이 빈 칸에 되살아나지 않는다'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    startAnalysis('full'); await ensurePoseEngine();
    const url = __frame(await __load('/_cache/img/front.jpg')).toDataURL('image/jpeg', .9);
    // 인식을 '끝나기 직전'에 붙잡아 두었다가, 칸을 비운 뒤에 풀어 준다(실행 속도에 기대지 않는다)
    let release, reached; const gate = new Promise(res => { release = res; }), atGate = new Promise(res => { reached = res; }), rp0 = runPoseRobust;
    runPoseRobust = async function () { const x = await rp0.apply(this, arguments); reached(); await gate; return x; };
    try {
      loadImg('ant', 'B', url);                          // 갤러리 사진을 올린다
      await atGate;                                      // 사진은 올라왔고 인식 결과가 막 나오려는 순간
      const mid = { img: !!SHOTS.ant.B.img, loader: document.querySelectorAll('#zone_ant_B .pload').length };
      await _wipeLocalSession();                         // 불러오기가 이 기기를 비운다(초기화도 같은 방식으로 칸을 새 것으로 바꾼다)
      release(); await new Promise(res => setTimeout(res, 400));
      const out = { midImg: mid.img, midLoader: mid.loader, pose: localStorage.getItem(LS + '_pose_ant_B'), mem: !!(SHOTS.ant.B && (SHOTS.ant.B.pose || SHOTS.ant.B.img)), img: (await idbGet(LS + '_img_ant_B')) || null, loader: document.querySelectorAll('#zone_ant_B .pload').length };
      runPoseRobust = rp0;
      // 2) 앱을 열어 이전 검사를 복원하는 도중에 초기화: 복원이 '아직 안 지워진 사진'을 읽어 다시 올리면 안 된다.
      //    (저장소 읽기가 느린 기기를 모사: 읽기마다 40ms, 그리고 지워지기 전에 읽힌 것처럼 사진을 돌려준다)
      const idbGet0 = idbGet; let reads = 0; idbGet = async k => { reads++; await new Promise(res => setTimeout(res, 40)); return /_img_/.test(String(k)) ? url : idbGet0(k); };
      try { const pr = restoreAll(); await new Promise(res => setTimeout(res, 130)); const readsAtClear = reads; window.confirm = () => true; await clearAll(); await pr; await new Promise(res => setTimeout(res, 600));
        out.restore = { readsAtClear, readsTotal: reads, shots: TESTS.filter(t => SHOTS[t.id] && (SHOTS[t.id].B.img || SHOTS[t.id].A.img)).length, canvases: document.querySelectorAll('.photo-zone canvas, [id^="zone_"] canvas').length };
      } finally { idbGet = idbGet0; }
      // 3) 사진 저장소를 못 써서 축소 사본을 만드는 사이에 칸이 비워짐 → 사본을 저장하면 안 된다
      const idbSet0 = idbSet; idbSet = () => Promise.reject(new Error('IndexedDB 사용 불가'));
      try { await __upload('post', 'B', __frame(await __load('/_cache/img/front.jpg'))); await new Promise(res => setTimeout(res, 400)); const copyMade = !!localStorage.getItem(LS + '_img_post_B'); // 평소에는 축소 사본이 남는다
        localStorage.removeItem(LS + '_img_post_B'); saveImg('post', 'B', url); SHOTS.post = { B: { img: null, canvas: null, ctx: null, pose: null, markers: [], lines: [], guides: [] }, A: { img: null, canvas: null, ctx: null, pose: null, markers: [], lines: [], guides: [] } }; // 저장을 시작한 직후 칸이 비워짐
        await new Promise(res => setTimeout(res, 500)); out.fallback = { copyMade, after: localStorage.getItem(LS + '_img_post_B') };
      } finally { idbSet = idbSet0; }
      return out;
    } finally { runPoseRobust = rp0; }
  });
  assert.equal(r.midImg, true, '비우기 전에 사진이 올라와 있어야 의미 있는 검사'); assert.equal(r.midLoader, 1, '비우는 순간 인식이 진행 중이어야 의미 있는 검사');
  assert.equal(r.pose, null, '비운 칸에 이전 사진의 좌표가 다시 저장됨'); assert.equal(r.mem, false, '비운 칸(메모리)에 이전 사진·좌표가 다시 들어옴'); assert.equal(r.img, null); assert.equal(r.loader, 0, '"감지 중" 표시가 남음');
  assert.ok(r.restore.readsAtClear >= 1 && r.restore.readsAtClear < 10, '복원이 진행 중일 때 초기화했어야 의미 있는 검사: ' + JSON.stringify(r.restore));
  assert.deepEqual({ shots: r.restore.shots, canvases: r.restore.canvases }, { shots: 0, canvases: 0 }, '복원 도중 초기화했는데 사진이 다시 올라옴: ' + JSON.stringify(r.restore));
  assert.ok(r.restore.readsTotal <= r.restore.readsAtClear + 2, '초기화 뒤에도 복원이 저장소를 계속 읽음: ' + JSON.stringify(r.restore));
  assert.equal(r.fallback.copyMade, true, '사진 저장소를 못 쓰면 축소 사본이 남아야 의미 있는 검사'); assert.equal(r.fallback.after, null, '칸이 비워진 뒤에 축소 사본이 저장됨');
  return '비운 뒤에 끝난 인식·복원·사본 저장은 버림';
});

// 결과가 나오기 전에 칸이 비워지거나 사진이 바뀐 '늦게 끝난 작업'들: 재분석, AI 관절 확인, 녹화 뒤에 붙을 동작 분석
exports['늦게 끝난 작업: 재분석·AI 관절 확인·동작 분석이 끝나기 전에 초기화하거나 사진을 바꾸면 그 결과를 쓰지 않는다'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  // AI 관절 확인 요청은 응답을 붙잡아 두었다가 나중에 보낸다
  const heldQ = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route(u => /\/v1\/messages$/.test(u.pathname), route => { if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors }); heldQ.push(route); });
  const takeReq = async (ms, msg) => { const t0 = Date.now(); while (!heldQ.length) { if (Date.now() - t0 > ms) throw new Error(msg); await page.waitForTimeout(50); } return heldQ.shift(); };
  const verdict = { status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ content: [{ text: '{"overall":"fail","joints":[],"note":"관절 위치 이상"}' }] }) };
  await page.evaluate(HELPERS);
  const a = await page.evaluate(async () => {
    startAnalysis('full'); await ensurePoseEngine(); window.confirm = () => true;
    const img = await __load('/_cache/img/front.jpg'), rp0 = runPoseRobust, out = {};
    const reBtn = () => [...document.querySelectorAll('#zone_ant_B .photo-retake')].find(b => /재분석/.test(b.textContent));
    // 첫 번째 인식 호출만 '끝나기 직전'에 붙잡는 장치
    const gateFirst = () => { let n = 0, release, reached; const gate = new Promise(res => { release = res; }), atGate = new Promise(res => { reached = res; });
      runPoseRobust = async function () { const x = await rp0.apply(this, arguments); if (n++ === 0) { reached(); await gate; } return x; }; return { release, atGate }; };
    try {
      // 1) 재분석을 누르고, 인식이 끝나기 전에 그 칸에 새 사진(3° 기울인 사진)을 올림 → 새 사진 위에 예전 사진의 좌표가 덮이면 안 된다
      await __upload('ant', 'B', __frame(img));
      { const g = gateFirst(); reBtn().click(); await __to(g.atGate, 30000, '재분석이 인식 단계에 도달하지 않음');
        await __upload('ant', 'B', __frame(img, { rot: 3 })); const tilt = shotMetrics('ant', 'B').shoulderTilt, saved = localStorage.getItem(LS + '_pose_ant_B');
        g.release(); await new Promise(res => setTimeout(res, 400));
        out.retake = { tiltNew: tilt, tiltAfter: shotMetrics('ant', 'B').shoulderTilt, sameRecord: localStorage.getItem(LS + '_pose_ant_B') === saved, src: SHOTS.ant.B.meta.src }; }
      runPoseRobust = rp0;
      // 2) 재분석을 누르고, 인식이 끝나기 전에 초기화 → 비운 칸이 '완료'로 표시되거나 저장소에 흔적이 다시 생기면 안 된다
      { const g = gateFirst(); reBtn().click(); await __to(g.atGate, 30000, '재분석이 인식 단계에 도달하지 않음'); await clearAll(); g.release(); await new Promise(res => setTimeout(res, 400));
        out.cleared = { badge: document.getElementById('tcb_ant_B').textContent, done: document.getElementById('tcn_ant_B').classList.contains('done'), mk: localStorage.getItem(LS + '_mk_ant_B'), pose: localStorage.getItem(LS + '_pose_ant_B'), mem: !!(SHOTS.ant.B.pose || SHOTS.ant.B.img) }; }
      runPoseRobust = rp0;
      // 3) 녹화가 끝나 동작 분석이 붙기 직전에, 같은 칸에 다른 사진(갤러리)이 들어옴 → 그 동작 분석이 갤러리 사진에 붙으면 안 된다
      { const c = __frame(img), url = c.toDataURL('image/jpeg', .9), d = await detectStill(c, 'sh_flex_l');
        _pendingMotion = { tid: 'sh_flex_l', slot: 'B', videoBlob: null, worstImg: null, motion: { v: NGM.MOTION_V, tid: 'sh_flex_l', dur: 9, n: 120, reps: 3, values: { shoulderAbductionL: 151 }, metrics: [{ key: 'shoulderAbductionL', label: '팔 옆으로 들기 최대각', val: '151', unit: '°', level: 'warn', tier: 'A' }], events: [], summary: '' } };
        loadImg('sh_flex_l', 'B', url, false, d.landmarks, { meta: { v: 3, src: 'video', roll: 0, mounted: true, gateOk: true, tracked: true } }); // 녹화 결과(좌표 주입)
        loadImg('sh_flex_l', 'B', __frame(img, { rot: 2 }).toDataURL('image/jpeg', .9));                                                          // 곧바로 갤러리 사진
        await __wait('sh_flex_l', 'B'); await new Promise(res => setTimeout(res, 500));
        out.motion = { src: SHOTS.sh_flex_l.B.meta.src, hasMotion: !!SHOTS.sh_flex_l.B.motion, pending: _pendingMotion, stored: localStorage.getItem(LS + '_motion_sh_flex_l_B'), v: shotMetrics('sh_flex_l', 'B').shoulderAbductionL }; }
      // 4) AI 관절 확인을 보낸 뒤(응답 대기 중) — 아래에서 재분석·초기화를 한 다음 응답을 보낸다
      await __upload('ant', 'A', __frame(img));
      AI_VERIFY_ON = true; localStorage.setItem('ng_app_pw', 'test-pw'); aiVerifyPose('ant', 'A');
      out.busy = (document.querySelector('#zone_ant_A .ai-verify-badge') || {}).textContent || '';
      return out;
    } finally { runPoseRobust = rp0; }
  });
  assert.match(a.busy, /AI 관절 검증 중/, 'AI 관절 확인 요청을 보낸 상태여야 의미 있는 검사: ' + a.busy);
  // 4-가) 응답을 기다리는 사이에 '재분석'으로 좌표가 바뀜 → 예전 좌표에 대한 결과를 표시하면 안 된다
  const r1 = await takeReq(20000, 'AI 관절 확인 요청이 나가지 않음');
  const re = await page.evaluate(async () => { const s = SHOTS.ant.A; s.meta.eng = null; [...document.querySelectorAll('#zone_ant_A .photo-retake')].find(x => /재분석/.test(x.textContent)).click();
    await __to(new Promise(res => { const iv = setInterval(() => { if (s.meta && s.meta.eng) { clearInterval(iv); res(); } }, 50); }), 30000, '재분석 시간 초과');
    return { badges: document.querySelectorAll('#zone_ant_A .ai-verify-badge').length }; });
  await r1.fulfill(verdict); await page.waitForTimeout(500);
  const b1 = await page.evaluate(() => ({ badges: document.querySelectorAll('.ai-verify-badge').length, toast: document.getElementById('toastEl').textContent, ai: !!SHOTS.ant.A.aiVerify }));
  // 4-나) 다시 확인을 보내고, 응답을 기다리는 사이에 초기화 → 늦게 온 결과가 빈 칸에 표시되면 안 된다
  const busy2 = await page.evaluate(() => { aiVerifyPose('ant', 'A'); return (document.querySelector('#zone_ant_A .ai-verify-badge') || {}).textContent || ''; });
  assert.match(busy2, /AI 관절 검증 중/, '두 번째 AI 관절 확인 요청을 보낸 상태여야 한다: ' + busy2);
  const r2 = await takeReq(20000, '두 번째 AI 관절 확인 요청이 나가지 않음');
  await page.evaluate(async () => { await clearAll(); });
  await r2.fulfill(verdict); await page.waitForTimeout(600);
  const b = await page.evaluate(() => ({ badges: document.querySelectorAll('.ai-verify-badge').length, toast: document.getElementById('toastEl').textContent, ai: !!(SHOTS.ant.A && SHOTS.ant.A.aiVerify) }));
  assert.equal(a.retake.src, 'upload'); assert.ok(Math.abs(a.retake.tiltNew) > 1.5, '새 사진은 기울어 있어야 의미 있는 검사: ' + a.retake.tiltNew);
  assert.ok(Math.abs(a.retake.tiltAfter - a.retake.tiltNew) < 1e-9 && a.retake.sameRecord, `재분석 결과(예전 사진의 좌표)가 새 사진에 덮임: ${a.retake.tiltNew} → ${a.retake.tiltAfter}`);
  assert.deepEqual(a.cleared, { badge: '미촬영', done: false, mk: null, pose: null, mem: false }, '초기화 뒤에 끝난 재분석이 빈 칸에 흔적을 남김: ' + JSON.stringify(a.cleared));
  assert.deepEqual({ src: a.motion.src, hasMotion: a.motion.hasMotion, pending: a.motion.pending, stored: a.motion.stored }, { src: 'upload', hasMotion: false, pending: null, stored: null }, '녹화의 동작 분석이 갤러리 사진에 붙음: ' + JSON.stringify(a.motion));
  assert.ok(a.motion.v < 100, '갤러리 사진의 값은 그 사진에서 잰 값이어야 한다(영상 분석값 151°가 아니라): ' + a.motion.v);
  assert.equal(re.badges, 0, '재분석하면 그 전 좌표에 대한 AI 확인 표시(확인 중 포함)는 지워져야 한다');
  assert.deepEqual({ badges: b1.badges, ai: b1.ai }, { badges: 0, ai: false }, '재분석 뒤에 도착한 AI 확인 결과(예전 좌표에 대한 것)가 표시됨'); assert.doesNotMatch(b1.toast, /AI 검증/, '재분석 뒤에 예전 좌표에 대한 AI 경고가 뜸: ' + b1.toast);
  assert.deepEqual({ badges: b.badges, ai: b.ai }, { badges: 0, ai: false }, '초기화 뒤에 도착한 AI 확인 결과가 빈 칸에 표시됨'); assert.doesNotMatch(b.toast, /AI 검증/, '초기화 뒤에 AI 확인 경고가 뜸: ' + b.toast);
  return `재분석 중 재촬영 → 새 사진 값 ${a.retake.tiltAfter.toFixed(1)}° 유지 · 재분석 중 초기화 → 빈 칸 · 동작 분석은 다른 사진에 붙지 않음 · 늦은 AI 확인 결과 버림(재분석 뒤·초기화 뒤)`;
});

// ── AI 요청(자세 분석·개선 분석·종합 리포트·체크리스트 초안·겹쳐 보기 보정)의 응답을 붙잡아 두는 장치 ──
const AI_KIND = [[/===TRAINER_ONLY===/, 'report'], [/개선된 항목:/, 'clin'], [/2~3문장으로 간결하게 서술/, 'narr'], [/유효한 JSON 배열만 응답/, 'chk'], [/오버랩 정렬/, 'sync']];
const AI_ALL = ['narr', 'clin', 'report', 'chk', 'sync'];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
async function holdAI(page) {
  const held = [];
  await page.route(u => /\/v1\/messages$/.test(u.pathname), route => { if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = route.request().postData() || ''; held.push({ route, kind: (AI_KIND.find(([re]) => re.test(body)) || [0, '?'])[1] }); });
  // kinds 의 요청이 모두 나올 때까지 기다렸다가 {종류: route} 로 돌려준다
  const take = async (kinds, ms) => { const t0 = Date.now(), out = {};
    for (;;) { for (const k of kinds) { if (!out[k]) { const i = held.findIndex(h => h.kind === k); if (i >= 0) out[k] = held.splice(i, 1)[0].route; } }
      if (kinds.every(k => out[k])) return out;
      if (Date.now() - t0 > (ms || 20000)) throw new Error('AI 요청이 나가지 않음: ' + kinds.filter(k => !out[k]).join(',') + ' (붙잡은 요청: ' + held.map(h => h.kind).join(',') + ')');
      await page.waitForTimeout(50); } };
  return { held, take };
}
const aiOk = text => ({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ content: [{ text }], model: 'test-model' }) });
const aiErr = () => ({ status: 500, contentType: 'application/json', headers: CORS, body: JSON.stringify({ error: { message: '서버 오류(시험)' } }) });
const aiReply = who => ({
  narr: aiOk(`${who} 자세 분석 문장.`),
  clin: aiOk(`개선된 항목:\n${who} 개선 내용\n\n유지/관리 필요:\n${who} 관리 내용\n\n다음 운동 추천:\n${who} 운동\n\n고객에게 한마디:\n${who} 한마디`),
  report: aiOk(`## 오늘의 검사 결과 요약\n${who} 요약\n\n===TRAINER_ONLY===\n\n## 핵심 근기능 불균형 패턴\n${who} 트레이너 전용`),
  chk: aiOk(JSON.stringify([{ id: 'ant_knee', sel: 1, reason: `${who} 사진에서 본 것` }])),
  sync: aiOk(JSON.stringify({ scale: 1.25, tx: 31, ty: -17, confidence: 'high', note: who })),
});
// 응답을 보내고, 페이지가 그 응답을 다 받아 이어지는 처리까지 마칠 틈을 기다린다(정해진 시간만 믿지 않는다 — 응답 수신을 확인한 뒤 잠깐 기다림).
// reply: {종류: 응답} 또는 종류를 받아 응답을 돌려주는 함수
const fulfillAll = async (page, routes, reply) => {
  const reqs = Object.keys(routes).map(k => routes[k].request());
  const got = Promise.all(reqs.map(rq => new Promise(res => { const h = r => { if (r === rq) { page.off('requestfinished', h); res(); } }; page.on('requestfinished', h); })));
  for (const k of Object.keys(routes)) await routes[k].fulfill(typeof reply === 'function' ? reply(k) : reply[k]);
  await Promise.race([got, new Promise(res => setTimeout(res, 5000))]);
  await page.evaluate(() => new Promise(res => setTimeout(res, 250)));
};
// AI 결과가 닿는 곳을 한 번에 읽는다: 기록·트레이너 전용 기록·체크리스트 초안 표시·겹쳐 보기 보정값·로딩 표시·기다리는 요청
const aiState = page => page.evaluate(() => ({
  narr: ((AI_HISTORY.narrative.ant || {}).results || []).map(r => r.text), clin: ((AI_HISTORY.clinical.ant || {}).results || []).map(r => r.text), report: AI_HISTORY.report.results.map(r => r.text),
  tClin: JSON.stringify(TRAINER_ONLY.clinical), tRep: TRAINER_ONLY.finalReport,
  sug: [...document.querySelectorAll('.ci-ai-sug')].map(e => e.id).sort(), chkKeys: Object.keys(CHK).sort(), ol: __ol(), busy: Object.keys(_aiBusy),
  loading: [document.querySelectorAll('.chk-loading').length, !!document.querySelector('#narr_ant .spin'), !!document.querySelector('#aiClin_ant .ai-loading'), !!document.querySelector('#aiReportContent .ai-loading')].join(),
  toast: document.getElementById('toastEl').textContent,
}));
const AI_SETUP = async () => {
  startAnalysis('full'); await ensurePoseEngine(); window.confirm = () => true; AI_VERIFY_ON = false;
  window.__img = await __load('/_cache/img/front.jpg');
  // 겹쳐 보기 수동 보정값 중 '기본값이 아닌 것'만(화면을 그릴 때 기본값 항목은 저절로 생긴다)
  window.__ol = () => JSON.stringify(Object.fromEntries(Object.entries(OL_MANUAL).filter(([, m]) => m.tx || m.ty || m.scale !== 1 || m.rotate || m.perspH || m.perspV || m.absMode)));
  await __upload('ant', 'B', __frame(__img)); await __upload('ant', 'A', __frame(__img, { rot: 1 }));
  localStorage.setItem('ng_app_pw', 'test-pw'); document.getElementById('cName').value = '이전회원'; showPhase('compare');
};
const AI_FIRE = () => { generateBeforeNarrative('ant'); buildClinical('ant', true); genAIReport(); runChecklistAI('ant', 'B'); aiSyncImages('ant'); };

exports['늦게 온 AI 응답: 초기화하거나 사진을 바꾼 뒤에 도착한 분석·리포트·체크리스트 초안·겹쳐 보기 보정은 쓰지 않는다'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  const ai = await holdAI(page);
  await page.evaluate(HELPERS); await page.evaluate(AI_SETUP);
  // 0) 대조: 아무것도 바뀌지 않았으면 다섯 가지 결과가 모두 제자리에 들어간다(아래 검사가 '원래 안 들어가서' 통과하는 일이 없게)
  await page.evaluate(AI_FIRE); await fulfillAll(page, await ai.take(AI_ALL), aiReply('정상'));
  const ok = await aiState(page);
  assert.deepEqual([ok.narr, ok.clin.length, ok.report.length], [['정상 자세 분석 문장.'], 1, 1], '대조: 분석 결과가 기록되지 않음 ' + JSON.stringify(ok));
  assert.ok(/정상 관리 내용/.test(ok.tClin) && /정상 트레이너 전용/.test(ok.tRep), '대조: 트레이너 전용 기록이 채워지지 않음 ' + JSON.stringify(ok));
  assert.ok(ok.sug.includes('cp_ant_knee_B_1') && /"ant"/.test(ok.ol), '대조: 체크리스트 초안·겹쳐 보기 보정이 적용되지 않음 ' + JSON.stringify(ok));
  assert.deepEqual([ok.busy, ok.loading], [[], '0,false,false,false'], '대조: 끝난 요청의 로딩 표시·기다림 표시가 남음 ' + JSON.stringify(ok));
  // 1) 같은 회원 — 응답을 기다리는 사이에 Before 사진을 다시 찍음. AI가 본 것·인용한 수치는 이전 사진의 것이다.
  await page.evaluate(() => { selChk('ant_knee', 'B', 2, 'ok'); }); // 트레이너가 직접 확정한 체크(재촬영해도 남아야 한다)
  await page.evaluate(AI_FIRE); const r1 = await ai.take(AI_ALL);
  const mid = await page.evaluate(async () => { await __upload('ant', 'B', __frame(__img, { rot: 3 }));
    return { sugB: [...document.querySelectorAll('#cib_ant_B .ci-ai-sug')].length, ol: __ol(), confirmed: !!(CHK.ant_knee_B && CHK.ant_knee_B.sels && CHK.ant_knee_B.sels[2]), pill: document.getElementById('cp_ant_knee_B_2').className }; });
  await fulfillAll(page, r1, aiReply('바뀌기전'));
  const re = await aiState(page);
  assert.deepEqual(mid, { sugB: 0, ol: '{}', confirmed: true, pill: 'ci-pill on-ok' }, '재촬영: 이전 사진의 AI 초안 표시·겹쳐 보기 보정은 지우고, 확정한 체크는 남겨야 한다 ' + JSON.stringify(mid));
  assert.deepEqual([re.narr, re.clin.length, re.report.length], [['정상 자세 분석 문장.'], 1, 1], '재촬영 뒤에 도착한 분석(이전 사진 기준)이 기록됨 ' + JSON.stringify(re));
  assert.ok(!/바뀌기전/.test(re.tClin + re.tRep), '재촬영 뒤에 도착한 분석이 트레이너 전용 기록에 들어감 ' + re.tClin + re.tRep);
  assert.deepEqual([re.sug.filter(id => /_B_/.test(id)), re.ol], [[], '{}'], '재촬영 뒤에 도착한 체크리스트 초안·보정값(이전 사진 기준)이 적용됨 ' + JSON.stringify(re));
  assert.deepEqual([re.busy, re.loading], [[], '0,false,false,false'], '버린 요청의 로딩 표시·기다림 표시가 남음 ' + JSON.stringify(re));
  assert.match(re.toast, /쓰지 않았습니다/, '결과를 버렸다는 안내가 없음: ' + re.toast);
  // 1-나) 사진은 그대로인데 좌표가 바뀜 — 재분석, 그리고 점을 직접 옮김. 분석에 인용된 수치는 바뀌기 전 좌표의 것이다.
  await page.evaluate(() => { showPhase('before'); generateBeforeNarrative('ant'); }); const rA = await ai.take(['narr']);
  await page.evaluate(async () => { const s = SHOTS.ant.B, p0 = s.pose; [...document.querySelectorAll('#zone_ant_B .photo-retake')].find(b => /재분석/.test(b.textContent)).click();
    await __to(new Promise(res => { const iv = setInterval(() => { if (s.pose !== p0) { clearInterval(iv); res(); } }, 50); }), 30000, '재분석 시간 초과'); document.getElementById('toastEl').textContent = ''; });
  await fulfillAll(page, rA, aiReply('재분석전'));
  const reA = await aiState(page);
  await page.evaluate(() => { generateBeforeNarrative('ant'); }); const rE = await ai.take(['narr']);
  const moved = await page.evaluate(() => { const s = SHOTS.ant.B, cv = s.canvas, rc = cv.getBoundingClientRect(), p = { x: rc.left + s.pose[11].x * rc.width, y: rc.top + s.pose[11].y * rc.height }, pe0 = s._pe || 0;
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true, cancelable: true }));
    togglePoseEdit('ant', 'B'); ev('pointerdown', p.x, p.y); ev('pointermove', p.x + 6, p.y - 5); ev('pointerup', p.x + 6, p.y - 5); togglePoseEdit('ant', 'B'); document.getElementById('toastEl').textContent = ''; return (s._pe || 0) - pe0; });
  await fulfillAll(page, rE, aiReply('점편집전'));
  const reE = await aiState(page); await page.evaluate(() => { showPhase('compare'); });
  assert.equal(moved, 1, '점을 실제로 옮긴 상태여야 의미 있는 검사');
  assert.deepEqual([reA.narr, reA.busy, reA.loading.split(',')[1]], [['정상 자세 분석 문장.'], [], 'false'], '재분석 뒤에 도착한 분석(바뀌기 전 좌표 기준)이 기록됨 ' + JSON.stringify(reA)); assert.match(reA.toast, /쓰지 않았습니다/);
  assert.deepEqual([reE.narr, reE.busy, reE.loading.split(',')[1]], [['정상 자세 분석 문장.'], [], 'false'], '점을 옮긴 뒤에 도착한 분석(옮기기 전 좌표 기준)이 기록됨 ' + JSON.stringify(reE)); assert.match(reE.toast, /쓰지 않았습니다/);
  // 2) 다른 회원 — 응답을 기다리는 사이에 초기화하고 다음 회원 사진을 올림. 이전 회원의 분석이 다음 회원 기록·저장본에 들어가면 안 된다.
  await page.evaluate(AI_FIRE); const r2 = await ai.take(AI_ALL);
  const cleared = await page.evaluate(async () => { getOLM('ant').tx = 40; // 이전 회원 사진에 맞춰 둔 겹쳐 보기 수동 보정
    await clearAll(); const out = { chkLoad: document.querySelectorAll('.chk-loading').length, ol: __ol(), busy: Object.keys(_aiBusy) };
    document.getElementById('cName').value = '새회원'; await __upload('ant', 'B', __frame(__img, { rot: -2 })); document.getElementById('toastEl').textContent = '';
    generateBeforeNarrative('ant'); runChecklistAI('ant', 'B'); return out; }); // 다음 회원의 새 요청 — 이전 회원의 요청이 아직 응답을 기다리고 있어도 나가야 한다
  assert.deepEqual(cleared, { chkLoad: 0, ol: '{}', busy: [] }, '초기화가 체크리스트 로딩 표시·겹쳐 보기 보정값·기다림 표시를 지우지 않음 ' + JSON.stringify(cleared));
  const rN = await ai.take(['narr', 'chk'], 8000);
  await fulfillAll(page, r2, aiReply('이전회원'));
  const nx = await aiState(page);
  assert.deepEqual([nx.narr, nx.clin, nx.report, nx.tClin, nx.tRep], [[], [], [], '{}', ''], '초기화 뒤에 도착한 이전 회원의 분석이 다음 회원 기록에 들어감 ' + JSON.stringify(nx));
  assert.deepEqual([nx.sug, nx.chkKeys, nx.ol], [[], [], '{}'], '초기화 뒤에 도착한 체크리스트 초안·보정값이 다음 회원 화면에 적용됨 ' + JSON.stringify(nx));
  assert.deepEqual([nx.busy.slice().sort(), nx.loading], [['chk_ant_B', 'narr_ant'], '1,true,false,false'], '이전 회원의 늦은 응답이 다음 회원이 보낸 요청의 로딩 표시·기다림 표시를 건드림(또는 리포트 로딩 표시가 남음) ' + JSON.stringify(nx));
  assert.doesNotMatch(nx.toast, /AI|리포트|초안|싱크/, '초기화 뒤에 이전 요청의 안내가 뜸: ' + nx.toast);
  await fulfillAll(page, rN, aiReply('새회원'));
  const nw = await aiState(page);
  const saved = await page.evaluate(async () => { autoSave(); await new Promise(r => setTimeout(r, 700)); return JSON.stringify(await idbGet(LS + '_snapshot')) + (localStorage.getItem(LS + '_meta') || ''); });
  assert.deepEqual([nw.narr, nw.busy, nw.loading], [['새회원 자세 분석 문장.'], [], '0,false,false,false'], '다음 회원의 분석 결과가 제대로 들어가지 않음 ' + JSON.stringify(nw));
  assert.ok(nw.sug.includes('cp_ant_knee_B_1'), '다음 회원의 체크리스트 초안이 표시되지 않음 ' + JSON.stringify(nw.sug));
  assert.ok(/새회원 자세 분석/.test(saved) && !/이전회원/.test(saved), '저장본에 이전 회원의 내용이 들어감: ' + saved.slice(0, 300));
  // 3) '완료 → 트레이너 전송': 리포트를 기다리는 사이에 초기화하면 보내지 않는다 / 이미 생성 중이면 그 응답을 기다렸다가 보낸다 / 실패한 시도만 있으면 새로 생성한다
  await page.evaluate(() => { window.__sent = []; sendFinalReportToTrainer = async () => { __sent.push(TRAINER_ONLY.finalReport); }; showClientCompleteScreen = () => {}; document.getElementById('cTrEmail').value = 'trainer@example.com'; completeAndSendToTrainer(); });
  const r3 = await ai.take(['report']);
  await page.evaluate(async () => { await clearAll(); }); await fulfillAll(page, r3, aiReply('보내면안됨')); await page.waitForTimeout(400);
  const s1 = await page.evaluate(() => ({ sent: __sent.length, loader: !!document.getElementById('buildLoader'), rep: TRAINER_ONLY.finalReport }));
  assert.deepEqual(s1, { sent: 0, loader: false, rep: '' }, '초기화 뒤에 이전 회원의 리포트가 전송됨(또는 진행 표시가 남음) ' + JSON.stringify(s1));
  await page.evaluate(async () => { await __upload('ant', 'B', __frame(__img)); document.getElementById('cTrEmail').value = 'trainer@example.com'; genAIReport(); completeAndSendToTrainer(); });
  const r4 = await ai.take(['report']); await page.waitForTimeout(700);
  const waiting = await page.evaluate(() => ({ sent: __sent.length, loader: !!document.getElementById('buildLoader') }));
  assert.deepEqual([waiting, ai.held.length], [{ sent: 0, loader: true }, 0], '생성 중인 리포트의 응답이 오기 전에 전송함(빈 리포트가 나간다) ' + JSON.stringify(waiting));
  await fulfillAll(page, r4, aiReply('한번만'));
  await page.waitForFunction(() => window.__sent.length > 0, null, { timeout: 5000 });
  const s2 = await page.evaluate(() => ({ sent: __sent.slice(), n: AI_HISTORY.report.results.length, loader: !!document.getElementById('buildLoader') }));
  assert.deepEqual([s2.sent.length, s2.n, s2.loader], [1, 1, false], '생성 중이던 리포트를 기다렸다가 한 번만 보내야 한다 ' + JSON.stringify(s2)); assert.match(s2.sent[0], /한번만 트레이너 전용/);
  await page.evaluate(async () => { await clearAll(); await __upload('ant', 'B', __frame(__img)); document.getElementById('cTrEmail').value = 'trainer@example.com'; __sent.length = 0; genAIReport(); });
  await fulfillAll(page, await ai.take(['report']), () => aiErr());
  const errOnly = await page.evaluate(() => { const m = AI_HISTORY.report.results.map(r => r.model); completeAndSendToTrainer(); return m; });
  await fulfillAll(page, await ai.take(['report'], 8000), aiReply('다시생성'));
  await page.waitForFunction(() => window.__sent.length > 0, null, { timeout: 5000 });
  const s3 = await page.evaluate(() => ({ sent: __sent.slice(), models: AI_HISTORY.report.results.map(r => r.model) }));
  assert.deepEqual([errOnly, s3.models, s3.sent.length], [['error'], ['test-model'], 1], '실패한 시도만 있을 때는 리포트를 새로 생성해 보내야 한다 ' + JSON.stringify(s3)); assert.match(s3.sent[0], /다시생성 트레이너 전용/);
  // 4) 불러오기 경로(기기 비우기 → 불러온 데이터 적용 → 새로고침): 비운 뒤에 도착한 응답도 쓰지 않는다
  await page.evaluate(async () => { await clearAll(); await __upload('ant', 'B', __frame(__img)); await __upload('ant', 'A', __frame(__img, { rot: 1 })); showPhase('compare'); });
  await page.evaluate(AI_FIRE); const r6 = await ai.take(AI_ALL);
  const wiped = await page.evaluate(async () => { getOLM('ant').tx = 40; await _wipeLocalSession(); return { ol: __ol(), busy: Object.keys(_aiBusy) }; });
  await fulfillAll(page, r6, aiReply('불러오기전'));
  const wp = await aiState(page);
  assert.deepEqual(wiped, { ol: '{}', busy: [] }, '기기 비우기가 겹쳐 보기 보정값·기다림 표시를 지우지 않음 ' + JSON.stringify(wiped));
  assert.deepEqual([wp.narr, wp.clin, wp.report, wp.tClin, wp.tRep, wp.sug, wp.ol, wp.busy], [[], [], [], '{}', '', [], '{}', []], '기기를 비운 뒤에 도착한 이전 검사의 응답이 기록·화면에 들어감 ' + JSON.stringify(wp));
  return '재촬영·재분석·점 편집 뒤, 초기화 뒤, 기기 비우기 뒤에 도착한 AI 결과를 모두 버림 · 저장본에 이전 회원 내용 없음 · 다음 회원의 새 요청은 그대로 · 트레이너 전송은 초기화 뒤 중단';
});

exports['AI 분석 횟수: 실패한 시도는 세지 않고, 응답을 기다리는 동안에는 같은 요청을 또 보내지 않는다'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  const ai = await holdAI(page);
  await page.evaluate(HELPERS); await page.evaluate(AI_SETUP);
  const btn = sel => page.evaluate(sel => { const b = document.querySelector(sel); return b ? [b.textContent.trim(), b.disabled] : null; }, sel);
  const sendBtns = () => page.evaluate(() => ({ clin: !!document.querySelector('#aiClin_ant [onclick^="sendClinicalToTrainer"]'), rep: !!document.querySelector('#aiReportContent [onclick^="sendFinalReportToTrainer"]'),
    notes: document.querySelectorAll('#aiClin_ant .ai-fail-note, #aiReportContent .ai-fail-note').length }));
  // 1) 로딩 중에 버튼을 한 번 더 눌러도 요청은 하나씩만 나간다
  await page.evaluate(AI_FIRE); await page.evaluate(AI_FIRE); await page.waitForTimeout(800);
  const dbl = { kinds: ai.held.map(h => h.kind).sort(), toast: await page.evaluate(() => document.getElementById('toastEl').textContent) };
  assert.deepEqual(dbl.kinds, AI_ALL.slice().sort(), '같은 요청이 두 번 나감: ' + dbl.kinds); assert.match(dbl.toast, /기다리는 중/);
  await fulfillAll(page, await ai.take(AI_ALL), aiReply('첫번째'));
  const one = await aiState(page);
  assert.deepEqual([one.narr.length, one.clin.length, one.report.length, one.busy], [1, 1, 1, []], '두 번 눌렀을 때 결과는 한 번만 기록돼야 한다 ' + JSON.stringify(one));
  assert.deepEqual(await sendBtns(), { clin: true, rep: true, notes: 0 }, '성공한 분석에는 트레이너 전송 단추가 있어야 한다');
  // 2) 서버 오류가 세 번 나도 그 검사가 잠기지 않는다(예전: 오류도 1회로 세어 '분석 한도 도달')
  for (let i = 0; i < 3; i++) { await page.evaluate(() => { generateBeforeNarrative('ant'); buildClinical('ant', true); genAIReport(); });
    await fulfillAll(page, await ai.take(['narr', 'clin', 'report']), () => aiErr()); }
  const afterErr = await page.evaluate(() => ({ narr: AI_HISTORY.narrative.ant.results.map(r => r.model), clin: AI_HISTORY.clinical.ant.results.map(r => r.model), report: AI_HISTORY.report.results.map(r => r.model),
    tClin: (TRAINER_ONLY.clinical.ant || {}).raw || '', tRep: TRAINER_ONLY.finalReport }));
  assert.deepEqual(afterErr.narr, ['test-model', 'error'], '실패한 시도는 다음 시도 때 지워져 하나만 남아야 한다 ' + JSON.stringify(afterErr));
  assert.deepEqual([afterErr.clin, afterErr.report], [['test-model', 'error'], ['test-model', 'error']], JSON.stringify(afterErr));
  assert.match(afterErr.tClin, /첫번째 관리 내용/, '오류 문구가 트레이너 전송용 기록을 덮어씀: ' + afterErr.tClin); assert.match(afterErr.tRep, /첫번째 트레이너 전용/);
  assert.deepEqual([await btn('#narr_ant .narr-btn'), await btn('#aiClin_ant .narr-btn'), await btn('#aiReportContent .narr-btn')],
    [['다시 분석하기 (2회 남음)', false], ['다시 분석하기 (2회 남음)', false], ['다시 생성하기 (2회 남음)', false]], '실패한 시도가 남은 횟수를 깎음');
  // 실패한 시도가 보이는 동안에는 전송 단추가 없다(누르면 화면의 오류가 아니라 그 전에 받아 둔 분석이 나갔다). ◀ 로 성공한 결과로 돌아가면 다시 보인다.
  const errUi = await sendBtns();
  const backUi = await page.evaluate(() => { navClinical('ant', -1); navReport(-1); const q = s => !!document.querySelector(s), out = { clin: q('#aiClin_ant [onclick^="sendClinicalToTrainer"]'), rep: q('#aiReportContent [onclick^="sendFinalReportToTrainer"]') }; navClinical('ant', 1); navReport(1); return out; });
  assert.deepEqual([errUi, backUi], [{ clin: false, rep: false, notes: 2 }, { clin: true, rep: true }], '실패한 시도 화면의 전송 단추 ' + JSON.stringify([errUi, backUi]));
  // 3) 예전 버전이 저장해 둔 '오류 3건으로 잠긴 검사'도 다시 분석할 수 있다
  const legacy = await page.evaluate(() => { const e = { text: '네트워크 오류: x', ts: 1, model: 'error' }; AI_HISTORY.narrative.post = { results: [e, Object.assign({}, e), Object.assign({}, e)], active: 2 }; renderNarrativeBox('post', false);
    const b = document.querySelector('#narr_post .narr-btn'); return [b.textContent.trim(), b.disabled]; });
  assert.deepEqual(legacy, ['다시 분석하기 (3회 남음)', false], '오류만 3건인 검사가 잠겨 있음');
  // 4) 일일 한도에 걸렸을 때 겹쳐 보기 AI 버튼이 '분석 중'인 채로 잠기지 않는다
  const atLimit = fn => page.evaluate(fn => { const keep = localStorage.getItem(RATE_LIMIT.KEY); localStorage.setItem(RATE_LIMIT.KEY, JSON.stringify({ date: new Date().toISOString().slice(0, 10), daily: RATE_LIMIT.DAILY_MAX }));
    try { return (0, eval)('(' + fn + ')')(); } finally { if (keep === null) localStorage.removeItem(RATE_LIMIT.KEY); else localStorage.setItem(RATE_LIMIT.KEY, keep); } }, fn.toString());
  const lock = await atLimit(() => { aiSyncImages('ant'); const b = document.getElementById('aiSyncBtn_ant'); return { disabled: b.disabled, text: b.textContent.trim(), busy: Object.keys(_aiBusy) }; });
  assert.deepEqual([lock.disabled, lock.busy], [false, []], '한도 초과 뒤 AI 싱크 버튼이 잠김 ' + JSON.stringify(lock)); assert.doesNotMatch(lock.text, /분석 중/);
  // 5) 응답이 끊겨 끝나지 않는 요청이 그 상자를 계속 잠그지 않는다 — 기다림 한도(약 3분)를 넘기면 다시 누를 수 있다.
  //    그렇게 다시 보낸 뒤에 예전 응답이 뒤늦게 오면 그것은 쓰지 않는다(먼저 오든 나중에 오든): 횟수 한도를 넘기거나, 오래된 답이 새 답과 트레이너 전송용 기록을 덮으면 안 된다.
  await page.evaluate(AI_FIRE); const stuck = await ai.take(AI_ALL);
  await page.evaluate(AI_FIRE); await page.waitForTimeout(500);
  assert.equal(ai.held.length, 0, '응답을 기다리는 중인데 같은 요청이 또 나감');
  const ol0 = await page.evaluate(fire => { Object.keys(_aiBusy).forEach(b => { _aiBusy[b].t -= AI_BUSY_MAX_MS + 1000; }); (0, eval)('(' + fire + ')')(); return __ol(); }, AI_FIRE.toString()); // 한도만큼 시간이 지난 것으로 만든 뒤 다시 누름
  const again = await ai.take(AI_ALL, 8000);
  const OLD = Object.assign(aiReply('늦게옴'), { chk: aiOk(JSON.stringify([{ id: 'ant_knee', sel: 0, reason: '늦게옴 사진에서 본 것' }])), sync: aiOk(JSON.stringify({ scale: 1.6, tx: 99, ty: 99, confidence: 'high', note: '늦게옴' })) });
  const NEW = Object.assign(aiReply('다시'), { sync: aiOk(JSON.stringify({ scale: 1.1, tx: 5, ty: 7, confidence: 'high', note: '다시' })) });
  const boxes = () => page.evaluate(() => ({ busy: Object.keys(_aiBusy).sort(), narr: AI_HISTORY.narrative.ant.results.filter(r => r.model !== 'error').map(r => r.text), clin: AI_HISTORY.clinical.ant.results.filter(r => r.model !== 'error').map(r => r.text.split('\n')[1]),
    rep: AI_HISTORY.report.results.filter(r => r.model !== 'error').map(r => r.text.split('\n')[1]), raw: TRAINER_ONLY.clinical.ant.raw, tRep: TRAINER_ONLY.finalReport, ol: __ol(),
    knee0: document.getElementById('cp_ant_knee_B_0').classList.contains('ci-ai-sug'), knee1: document.getElementById('cp_ant_knee_B_1').title,
    loading: [document.querySelectorAll('.chk-loading').length, !!document.querySelector('#narr_ant .spin'), !!document.querySelector('#aiClin_ant .ai-loading'), !!document.querySelector('#aiReportContent .ai-loading')].join() }));
  // 종합 리포트만 새 응답이 먼저 도착하고, 나머지 넷은 예전 응답이 먼저 도착한다
  await fulfillAll(page, { narr: stuck.narr, clin: stuck.clin, chk: stuck.chk, sync: stuck.sync }, OLD); await fulfillAll(page, { report: again.report }, NEW);
  const mid = await boxes();
  await fulfillAll(page, { narr: again.narr, clin: again.clin, chk: again.chk, sync: again.sync }, NEW); await fulfillAll(page, { report: stuck.report }, OLD);
  const fin = await boxes();
  assert.deepEqual([mid.busy, mid.narr.length, mid.clin.length, mid.knee0, mid.ol === ol0, mid.loading], [['chk_ant_B', 'clin_ant', 'narr_ant', 'sync_ant'], 1, 1, false, true, '1,true,true,false'],
    '새 요청에 밀려난 예전 응답이 기록·적용되거나, 새 요청의 로딩 표시·기다림 표시를 건드림 ' + JSON.stringify(mid)); assert.match(mid.tRep, /다시 트레이너 전용/);
  assert.deepEqual([fin.busy, fin.narr, fin.clin, fin.rep, fin.knee0, fin.loading], [[], ['첫번째 자세 분석 문장.', '다시 자세 분석 문장.'], ['첫번째 개선 내용', '다시 개선 내용'], ['첫번째 요약', '다시 요약'], false, '0,false,false,false'], '밀려난 예전 응답이 기록됨 ' + JSON.stringify(fin));
  assert.match(fin.raw, /다시 관리 내용/); assert.match(fin.tRep, /다시 트레이너 전용/, '더 오래된 응답이 나중에 도착해 새 리포트를 덮음: ' + fin.tRep);
  assert.match(fin.knee1, /다시 사진/, '새 체크리스트 초안이 적용되지 않음: ' + fin.knee1); assert.notEqual(fin.ol, ol0, '새 겹쳐 보기 맞춤이 적용되지 않음');
  // 6) 다시 눌렀지만 한도에 걸려 새 요청이 나가지 못했다면, 뒤늦게 온 처음 요청의 답은 버리지 않는다(그것이 유일한 답이다)
  await page.evaluate(() => { buildClinical('ant', true); }); const slow = await ai.take(['clin']);
  const blocked = await atLimit(() => { _aiBusy.clin_ant.t -= AI_BUSY_MAX_MS + 1000; buildClinical('ant', true); return { busy: Object.keys(_aiBusy), last: AI_HISTORY.clinical.ant.results.slice(-1)[0].model }; });
  await page.waitForTimeout(400);
  assert.deepEqual([blocked, ai.held.length], [{ busy: [], last: 'error' }, 0], '한도 초과인데 요청이 나갔거나, 기다림 표시가 남음 ' + JSON.stringify(blocked));
  await fulfillAll(page, slow, aiReply('끊겼다온'));
  const kept = await page.evaluate(() => ({ real: AI_HISTORY.clinical.ant.results.filter(r => r.model !== 'error').map(r => r.text.split('\n')[1]), raw: TRAINER_ONLY.clinical.ant.raw, send: !!document.querySelector('#aiClin_ant [onclick^="sendClinicalToTrainer"]') }));
  assert.deepEqual([kept.real, kept.send], [['첫번째 개선 내용', '다시 개선 내용', '끊겼다온 개선 내용'], true], '새 요청이 나가지도 못했는데 처음 요청의 답을 버림 ' + JSON.stringify(kept)); assert.match(kept.raw, /끊겼다온 관리 내용/);
  // 7) 성공한 분석만 세어 3회에서 멈춘다
  await page.evaluate(() => { generateBeforeNarrative('ant'); }); await fulfillAll(page, await ai.take(['narr']), aiReply('세번째'));
  const lim = await page.evaluate(() => { generateBeforeNarrative('ant'); buildClinical('ant', true); return { narr: AI_HISTORY.narrative.ant.results.map(r => r.model), clin: AI_HISTORY.clinical.ant.results.filter(r => r.model !== 'error').length, toast: document.getElementById('toastEl').textContent }; });
  await page.waitForTimeout(500);
  assert.deepEqual([lim.narr, lim.clin, ai.held.length, await btn('#narr_ant .narr-btn')], [['test-model', 'test-model', 'test-model'], 3, 0, ['분석 한도 도달', true]], '성공 3회 뒤에는 더 보내지 않아야 한다 ' + JSON.stringify(lim)); assert.match(lim.toast, /분석 한도 도달/);
  return '중복 요청 없음 · 오류 3회 뒤에도 2회 남음 · 실패 화면에는 전송 단추 없음 · 예전 잠금 해제 · 한도 초과 시 버튼 유지 · 끊긴 요청은 3분 뒤 다시 가능(밀려난 예전 응답은 버리고, 새 요청이 못 나갔으면 예전 응답을 씀) · 성공 3회에서 멈춤';
});

