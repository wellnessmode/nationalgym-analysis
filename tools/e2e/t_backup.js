// 백업 파일·클라우드: 사용자가 누르는 실제 함수(내보내기·가져오기·클라우드 저장·불러오기)를 그대로 돌린다.
//  - 내보낸 파일을 다른 회원 데이터가 남아 있는 기기에서 가져오면: 그대로 복원되고 다른 회원 흔적은 사라진다
//  - 가져오기가 도중에 실패하면: 섞인 상태로 두지 않고 비운다
//  - 클라우드 사본은 축소본 → 좌표·지표는 그대로, 그 사진으로 다시 분석하면 '축소 저장본 기준'으로 표시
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
  window.__upload = async (tid, slot, canvas) => { loadImg(tid, slot, canvas.toDataURL('image/jpeg', .9)); await __wait(tid, slot); };
  // 한 회원의 세션을 만든다: 정면 3회 반복 촬영 기록 + 골반 두 점 직접 지정 + 왼팔 들기 영상 분석 + 회원 정보·체크리스트·AI 기록
  window.__seed = async () => {
    startAnalysis('full');
    const img = await __load('/_cache/img/front.jpg');
    // 사진 폭은 900px — 720px 이하면 '저장·전송할 때 줄였는지'를 구별할 수 없다
    await __upload('ant', 'B', __frame(img, { W: 900, H: 1600 })); await __upload('sh_flex_l', 'B', __frame(img, { W: 900, H: 1600 }));
    const s = SHOTS.ant.B; Object.assign(s.meta, { src: 'live', roll: 1.2, pitch: -2, mounted: true, gateOk: true, nRep: 3, auto: true, frame: { span: 0.6, cx: 0.5 },
      reps: [{ m: { shoulderTilt: 3.9, spineAngle: 0.1 } }, { m: { shoulderTilt: 4.4, spineAngle: 0.3 } }, { m: { shoulderTilt: 4.1, spineAngle: 0.2 } }] });
    s.pose[23].y += 0.004; s.pose[24].y -= 0.003; s.editedIdx = [23, 24]; savePose('ant', 'B', true);
    const v = SHOTS.sh_flex_l.B; Object.assign(v.meta, { src: 'video', roll: 0, mounted: true, gateOk: true }); savePose('sh_flex_l', 'B', false);
    v.motion = { v: NGM.MOTION_V, tid: 'sh_flex_l', dur: 9, n: 120, reps: 3, values: { shoulderAbductionL: 151 }, metrics: [{ key: 'shoulderAbductionL', label: '팔 옆으로 들기 최대각', val: '151', unit: '°', level: 'warn', tier: 'A' }], events: [], summary: '' };
    localStorage.setItem(LS + '_motion_sh_flex_l_B', JSON.stringify(v.motion));
    document.getElementById('cName').value = '홍길동'; document.getElementById('cAge').value = '52'; document.getElementById('cGender').value = 'F'; document.getElementById('cHeight').value = '164';
    CHK.ant_sh_B = { sels: { 1: 'warn' }, note: '오른쪽' }; AI_HISTORY.narrative.ant = { results: [{ text: '홍길동 소견' }], active: 0 }; TRAINER_ONLY.finalReport = '홍길동 메모';
    await new Promise(r => setTimeout(r, 500)); // 사진 저장(IndexedDB) 대기
  };
  window.__key = () => { const m = shotMetrics('ant', 'B'), s = SHOTS.ant.B; return JSON.parse(JSON.stringify({ name: document.getElementById('cName').value, age: document.getElementById('cAge').value, gender: document.getElementById('cGender').value,
    ant: { m, g: shotGrade('ant', 'B').g, nRep: s.meta && s.meta.nRep, ed: s.editedIdx, hip: hipMarked(s), w: s.canvas.width, h: s.canvas.height, roll: s.meta && s.meta.roll, img: s.meta && s.meta.img, reduced: !!(s.meta && s.meta.reduced) },
    sh: { v: shotMetrics('sh_flex_l', 'B').shoulderAbductionL, src: SHOTS.sh_flex_l.B.meta && SHOTS.sh_flex_l.B.meta.src, hasMotion: !!SHOTS.sh_flex_l.B.motion },
    chk: CHK.ant_sh_B || null, ai: (AI_HISTORY.narrative.ant || {}).results ? AI_HISTORY.narrative.ant.results[0].text : null, score: compositeScore(aggregateRelevant('B')) })); };
  // 다른 회원의 흔적(저장소 + 화면 입력란)
  window.__plantOther = async () => { const other = await idbGet(LS + '_img_ant_B'); await idbSet(LS + '_img_post_B', other); localStorage.setItem(LS + '_pose_post_B', JSON.stringify({ v: 3, lm: SHOTS.ant.B.pose, meta: { src: 'live' } }));
    localStorage.setItem(LS + '_motion_ohs_l_B', JSON.stringify({ v: NGM.MOTION_V, values: { squatDepth: 60 }, metrics: [] })); document.getElementById('cName').value = '다른회원'; document.getElementById('cAge').value = '70'; };
};
const restored = page => page.waitForFunction(() => typeof SHOTS === 'object' && typeof shotMetrics === 'function' && SHOTS.ant && SHOTS.ant.B && SHOTS.ant.B.pose && SHOTS.ant.B.canvas && SHOTS.sh_flex_l && SHOTS.sh_flex_l.B && SHOTS.sh_flex_l.B.pose && SHOTS.sh_flex_l.B.canvas && document.getElementById('cName').value === '홍길동', null, { timeout: 40000, polling: 200 });
// 사용자의 실제 클릭으로 파일 선택창을 띄운다(브라우저는 사용자 동작 없이 파일 선택창을 열어 주지 않는다)
async function importVia(page, json) {
  await page.evaluate(() => { let b = document.getElementById('__imp'); if (!b) { b = document.createElement('button'); b.id = '__imp'; b.textContent = 'imp'; b.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;width:40px;height:40px'; b.onclick = () => importSessionFile(); document.body.appendChild(b); } });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.click('#__imp')]);
  await chooser.setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(json, 'utf8') });
}

exports['백업 파일: 내보내기 → (다른 회원 데이터가 남은 기기에서) 가져오기 → 새로고침 뒤 그대로 복원, 다른 회원 흔적은 없음'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.evaluate(HELPERS);
  const exp = await page.evaluate(async () => { await __seed(); const before = __key();
    let blob = null; URL.createObjectURL = b => { blob = b; return 'blob:test'; }; HTMLAnchorElement.prototype.click = function () {};
    await exportSessionFile(); return { before, json: blob ? await blob.text() : null }; });
  assert.ok(exp.json && exp.json.length > 10000, '내보낸 파일이 비어 있음');
  const snap = JSON.parse(exp.json);
  assert.deepEqual(Object.keys(snap.images).sort(), ['ant_B', 'sh_flex_l_B']); assert.equal(snap.fmt, 3); assert.equal(snap.meta.age, '52');
  assert.ok(snap.images.ant_B.pose && snap.images.ant_B.pose.meta.reps.length === 3 && snap.images.sh_flex_l_B.motion.values.shoulderAbductionL === 151, '묶음에 좌표·반복 기록·동작 분석이 들어 있어야 한다');
  assert.equal(snap.images.ant_B.reduced, undefined, '백업 파일에는 측정한 사진이 그대로 들어간다'); assert.equal(snap.images.ant_B.pose.meta.img, 'full');
  assert.deepEqual([exp.before.ant.w, exp.before.ant.h, exp.before.ant.img, exp.before.ant.reduced], [900, 1600, 'full', false]);
  await page.evaluate(() => __plantOther());
  await importVia(page, exp.json);
  await restored(page);
  const after = await page.evaluate(async () => { const k = (() => { const m = shotMetrics('ant', 'B'), s = SHOTS.ant.B; return JSON.parse(JSON.stringify({ name: document.getElementById('cName').value, age: document.getElementById('cAge').value, gender: document.getElementById('cGender').value,
      ant: { m, g: shotGrade('ant', 'B').g, nRep: s.meta && s.meta.nRep, ed: s.editedIdx, hip: hipMarked(s), w: s.canvas.width, h: s.canvas.height, roll: s.meta && s.meta.roll, img: s.meta && s.meta.img, reduced: !!(s.meta && s.meta.reduced) },
      sh: { v: shotMetrics('sh_flex_l', 'B').shoulderAbductionL, src: SHOTS.sh_flex_l.B.meta && SHOTS.sh_flex_l.B.meta.src, hasMotion: !!SHOTS.sh_flex_l.B.motion },
      chk: CHK.ant_sh_B || null, ai: (AI_HISTORY.narrative.ant || {}).results ? AI_HISTORY.narrative.ant.results[0].text : null, score: compositeScore(aggregateRelevant('B')) })); })();
    return { k, otherImg: await idbGet(LS + '_img_post_B'), otherPose: localStorage.getItem(LS + '_pose_post_B'), otherMotion: localStorage.getItem(LS + '_motion_ohs_l_B'), postShot: !!(SHOTS.post && SHOTS.post.B && SHOTS.post.B.img) }; });
  const b = exp.before, a = after.k;
  assert.deepEqual({ name: a.name, age: a.age, gender: a.gender, chk: a.chk }, { name: b.name, age: b.age, gender: b.gender, chk: b.chk }, '회원 정보·체크리스트');
  for (const k of Object.keys(b.ant.m)) assert.ok(Math.abs(b.ant.m[k] - a.ant.m[k]) < 0.01, `정면 ${k}: ${b.ant.m[k]} → ${a.ant.m[k]}`);
  assert.deepEqual(Object.keys(a.ant.m).sort(), Object.keys(b.ant.m).sort());
  assert.deepEqual({ ...a.ant, m: 0 }, { ...b.ant, m: 0 }, '정면: 등급·반복 수·직접 지정한 점·사진 크기·기울기·그대로 저장 표시');
  assert.equal(a.ant.w, 900, '복원한 사진이 줄어 있음(백업에는 측정한 사진이 그대로 들어가야 한다)');
  assert.deepEqual(a.sh, b.sh, '영상 검사: 영상 분석값이 그대로 지표로'); assert.equal(a.sh.v, 151); assert.equal(a.score, b.score, '점수');
  assert.equal(after.otherImg, undefined, '다른 회원 사진이 남음'); assert.equal(after.otherPose, null); assert.equal(after.otherMotion, null); assert.equal(after.postShot, false);
  return `어깨 ${a.ant.m.shoulderTilt.toFixed(1)}°(3회) · 골반(지정점) ${a.ant.m.hipTilt.toFixed(1)}° · 팔 들기 ${a.sh.v}° · 점수 ${a.score} — 복원 일치`;
});

exports['가져오기 도중 실패: 이전 회원 사진이 새 회원 정보 아래 남지 않게 비우고 새로 고친다'] = () => withApp(async page => {
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  await page.evaluate(HELPERS);
  const json = await page.evaluate(async () => { await __seed(); let blob = null; URL.createObjectURL = b => { blob = b; return 'blob:test'; }; HTMLAnchorElement.prototype.click = function () {}; await exportSessionFile(); return blob.text(); });
  // 이 기기에는 '다른 회원'의 세션이 화면에 떠 있다. 가져오기 중 두 번째 사진 저장에서 저장 공간 오류가 난다
  await page.evaluate(async () => { await __plantOther(); window.__mark = 1; const o = idbSet; let n = 0; idbSet = async (k, v) => { if (String(k).includes('_img_') && ++n === 2) throw new Error('QuotaExceededError'); return o(k, v); }; });
  await importVia(page, json);
  await page.waitForFunction(() => window.__mark === undefined && typeof idbGet === 'function' && typeof SHOTS === 'object' && document.readyState === 'complete', null, { timeout: 40000, polling: 200 });
  await page.waitForTimeout(800);
  const st = await page.evaluate(async () => ({ name: document.getElementById('cName').value, age: document.getElementById('cAge').value,
    imgs: (await Promise.all(TESTS.flatMap(t => ['B', 'A'].map(sl => idbGet(`${LS}_img_${t.id}_${sl}`))))).filter(Boolean).length,
    poses: TESTS.flatMap(t => ['B', 'A'].map(sl => localStorage.getItem(`${LS}_pose_${t.id}_${sl}`))).filter(Boolean).length,
    shots: TESTS.filter(t => SHOTS[t.id] && (SHOTS[t.id].B && SHOTS[t.id].B.img || SHOTS[t.id].A && SHOTS[t.id].A.img)).length, chk: Object.keys(CHK).length, ai: Object.keys(AI_HISTORY.narrative).length }));
  assert.ok(dialogs.some(m => /불러오기에 실패/.test(m)), '실패 안내가 떠야 한다: ' + JSON.stringify(dialogs));
  assert.deepEqual(st, { name: '', age: '', imgs: 0, poses: 0, shots: 0, chk: 0, ai: 0 }, '실패 뒤에는 빈 상태여야 한다(이전 회원·불러오던 회원 어느 쪽도 남지 않음)');
  return '실패 안내 → 비움 → 새로고침 뒤 빈 세션';
});

exports['클라우드 저장 → 불러오기: 축소 사본이어도 좌표·지표는 그대로, 그 사진으로 다시 분석하면 "축소 저장본 기준"으로 표시'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  let saved = null;
  await page.route(u => /\/v1\/sessions\//.test(u.href), async route => { const req = route.request(), url = req.url();
    const json = (o, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(o) });
    if (req.method() === 'OPTIONS') return json({});
    if (url.includes('/save')) { saved = JSON.parse(req.postData()); return json({ ok: true, key: saved.key }); }
    if (url.includes('/load')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: saved ? saved.data : '{}' });
    return json({ error: 'not found' }, 404); });
  await page.evaluate(HELPERS);
  const before = await page.evaluate(async () => { localStorage.setItem('ng_app_pw', 'test-pw'); localStorage.setItem('ng_cloud_ok', '1'); try { CLOUD_OK = true; } catch (e) {}
    await __seed(); const k = __key(); await cloudSave(); return k; });
  assert.ok(saved && saved.key && saved.client === '홍길동', '저장 요청이 나가지 않음');
  const data = JSON.parse(saved.data);
  assert.deepEqual(Object.keys(data.images).sort(), ['ant_B', 'sh_flex_l_B']); assert.equal(data.images.ant_B.reduced, true, '클라우드 사본은 축소본으로 표시');
  assert.ok(data.images.ant_B.pose.meta.reps.length === 3 && data.images.sh_flex_l_B.motion.values.shoulderAbductionL === 151);
  const cloudW = await page.evaluate(src => new Promise(res => { const i = new Image(); i.onload = () => res(i.width); i.src = src; }), data.images.ant_B.img);
  assert.equal(before.ant.w, 900); assert.equal(cloudW, 720, '클라우드로 보내는 사진은 폭 720px 축소본'); assert.ok(cloudW < before.ant.w, '원본보다 작아야 "축소본" 검사가 의미 있다');
  await page.evaluate(async key => { await __plantOther(); cloudLoadSession(key); }, saved.key);
  await restored(page);
  const after = await page.evaluate(async () => { const s = SHOTS.ant.B, m = shotMetrics('ant', 'B'); const out = { m: JSON.parse(JSON.stringify(m)), g: shotGrade('ant', 'B').g, reduced: !!(s.meta && s.meta.reduced), img: (s.meta && s.meta.img) || null, w: s.canvas.width, sh: shotMetrics('sh_flex_l', 'B').shoulderAbductionL,
      name: document.getElementById('cName').value, age: document.getElementById('cAge').value, otherPose: localStorage.getItem(LS + '_pose_post_B') };
    // 축소 사본에서 '재분석'을 누른 것과 같은 경로
    await ensurePoseEngine(); const btn = [...document.querySelectorAll('#zone_ant_B .photo-retake')].find(b => /재분석/.test(b.textContent)); btn.click();
    await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (s.meta && s.meta.reanalyzed) { clearInterval(iv); res(); } else if (Date.now() - t0 > 30000) { clearInterval(iv); rej(new Error('재분석 시간 초과')); } }, 100); });
    out.re = { g: shotGrade('ant', 'B'), v: shotMetrics('ant', 'B').shoulderTilt, edited: !!s.poseEdited }; return out; });
  for (const k of Object.keys(before.ant.m)) assert.ok(Math.abs(before.ant.m[k] - after.m[k]) < 0.01, `정면 ${k}: ${before.ant.m[k]} → ${after.m[k]}`);
  assert.equal(after.g, before.ant.g); assert.equal(after.reduced, true); assert.equal(after.img, null, '축소 사본에는 "그대로 저장" 표시가 남으면 안 된다');
  assert.equal(after.w, 720, '불러온 사진은 축소본'); assert.ok(after.w < before.ant.w); assert.equal(after.sh, 151);
  assert.equal(after.name, '홍길동'); assert.equal(after.age, '52'); assert.equal(after.otherPose, null, '다른 회원 좌표가 남음');
  assert.equal(after.re.g.g, 'B'); assert.match(after.re.g.why, /축소 저장본/); assert.ok(Math.abs(after.re.v - before.ant.m.shoulderTilt) < 1e-9, '반복 촬영 중앙값은 재분석해도 그대로');
  return `불러온 뒤 지표 일치 · 재분석하면 등급 ${after.re.g.label} — ${after.re.g.why}`;
});

exports['새로 시작: 이전 검사 안내에서 "새로 시작"을 누르면 사진·좌표·회원 정보가 모두 지워지고, 그 순간 예약돼 있던 자동 저장이 되살리지 않는다'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.evaluate(HELPERS);
  await page.evaluate(async () => { await __seed(); autoSave(); await new Promise(res => setTimeout(res, 700)); }); // 회원 정보·체크리스트·AI 기록까지 저장
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#restoreModal #restoreNew', { timeout: 40000 });
  await restored(page); // 시작할 때 이전 검사가 화면에 복원돼 있다(이름·사진)
  const shown = await page.evaluate(() => ({ name: document.getElementById('cName').value, photos: TESTS.filter(t => SHOTS[t.id] && SHOTS[t.id].B && SHOTS[t.id].B.img).length }));
  await page.evaluate(() => { window.__mark = 1; autoSave(); });   // 누르는 순간 자동 저장이 예약돼 있는 상황(0.3초 뒤 실행)
  await page.click('#restoreNew');
  await page.waitForFunction(() => window.__mark === undefined && typeof idbGet === 'function' && typeof SHOTS === 'object' && document.readyState === 'complete', null, { timeout: 40000, polling: 200 });
  await page.waitForTimeout(900);
  const st = await page.evaluate(async () => ({ name: document.getElementById('cName').value, meta: localStorage.getItem(LS + '_meta'), snap: (await idbGet(LS + '_snapshot')) || null,
    imgs: (await Promise.all(TESTS.flatMap(t => ['B', 'A'].map(sl => idbGet(`${LS}_img_${t.id}_${sl}`))))).filter(Boolean).length,
    keys: ['img', 'mk', 'pose', 'motion'].flatMap(k => TESTS.flatMap(t => ['B', 'A'].map(sl => localStorage.getItem(`${LS}_${k}_${t.id}_${sl}`)))).filter(Boolean).length,
    shots: TESTS.filter(t => SHOTS[t.id] && (SHOTS[t.id].B && SHOTS[t.id].B.img || SHOTS[t.id].A && SHOTS[t.id].A.img)).length, modal: !!document.getElementById('restoreModal'), chk: Object.keys(CHK).length }));
  assert.deepEqual(shown, { name: '홍길동', photos: 2 }, '시작할 때 이전 검사가 복원돼 있어야 의미 있는 검사');
  assert.deepEqual(st, { name: '', meta: null, snap: null, imgs: 0, keys: 0, shots: 0, modal: false, chk: 0 }, '"새로 시작" 뒤에 이전 회원 흔적이 남음: ' + JSON.stringify(st).slice(0, 300));
  return '새로 시작 → 새로고침 뒤 빈 세션(예약돼 있던 자동 저장도 되살리지 못함)';
});

exports['이전 세션 복원 도중 초기화: "이전 세션 복원"이 진행되는 사이에 초기화하면 이전 회원의 사진·AI 소견·메모가 되돌아오지 않는다'] = () => withApp(async page => {
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.evaluate(HELPERS);
  await page.evaluate(async () => { await __seed(); autoSave(); await new Promise(res => setTimeout(res, 700)); }); // AI 소견·트레이너 메모가 든 자동 백업까지 저장
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#restoreModal #restoreYes', { timeout: 40000 });
  await restored(page);
  // 저장소 읽기가 느린 기기를 모사한다(읽기마다 40ms). 자동 백업은 '지워지기 전에 읽힌 것'처럼 돌려준다 —
  // 실제로도 복원이 멈춘 직후의 읽기는 초기화가 맨 마지막에 하는 자동 백업 삭제보다 먼저 처리된다.
  const pre = await page.evaluate(async () => { const snap0 = await idbGet(LS + '_snapshot'), real = idbGet; window.__reads = 0;
    idbGet = async k => { window.__reads++; await new Promise(res => setTimeout(res, 40)); return String(k).endsWith('_snapshot') ? snap0 : real(k); };
    window.__toasts = []; const t0 = toast; toast = m => { window.__toasts.push(String(m)); return t0(m); };
    return { ai: !!(snap0 && snap0.aiHistory && snap0.aiHistory.narrative && snap0.aiHistory.narrative.ant), memo: snap0 && snap0.trainerOnly && snap0.trainerOnly.finalReport }; });
  await page.click('#restoreYes');
  await page.waitForTimeout(130);                                   // 복원이 저장소를 읽는 중
  const mid = await page.evaluate(async () => { const readsAtClear = window.__reads; window.confirm = () => true; await clearAll(); return { readsAtClear }; });
  await page.waitForTimeout(2500);                                  // 복원 쪽의 나머지 처리(자동 백업 읽기, 0.8초 뒤 다시 그리기)가 끝날 시간
  const st = await page.evaluate(() => ({ reads: window.__reads, toasts: window.__toasts, ai: Object.keys(AI_HISTORY.narrative).length + Object.keys(AI_HISTORY.clinical).length, report: (AI_HISTORY.report.results || []).length,
    memo: TRAINER_ONLY.finalReport, narr: document.querySelectorAll('[id^="narr_"]').length, shots: TESTS.filter(t => SHOTS[t.id] && (SHOTS[t.id].B.img || SHOTS[t.id].A.img)).length, name: document.getElementById('cName').value }));
  assert.deepEqual(pre, { ai: true, memo: '홍길동 메모' }, '자동 백업에 AI 소견·메모가 들어 있어야 의미 있는 검사');
  assert.ok(mid.readsAtClear >= 1 && mid.readsAtClear < 12, '복원이 진행 중일 때 초기화했어야 의미 있는 검사: ' + JSON.stringify(mid));
  assert.deepEqual({ ai: st.ai, report: st.report, memo: st.memo, narr: st.narr, shots: st.shots, name: st.name }, { ai: 0, report: 0, memo: '', narr: 0, shots: 0, name: '' }, '복원 도중 초기화했는데 이전 회원의 기록이 되돌아옴: ' + JSON.stringify(st).slice(0, 300));
  assert.ok(!st.toasts.some(m => /복원 완료/.test(m)), '초기화한 뒤에 "복원 완료"가 뜸: ' + JSON.stringify(st.toasts));
  return `복원 중(읽기 ${mid.readsAtClear}회째) 초기화 → 빈 세션 유지`;
});
