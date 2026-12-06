// PDF 리포트: 회원에게 건네는 결과물 — 화면과 같은 점수·판정이 들어가야 한다
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { launch } = require('./harness.js');

async function withApp(fn, opt) { const h = await launch(opt); try { const r = await fn(h.page, h); assert.deepEqual(h.errors, [], '페이지 오류'); return r; } finally { await h.close(); } }
const HELPERS = () => {
  window.__load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  window.__frame = (img, p) => { p = p || {}; const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#d9d6d0'; x.fillRect(0, 0, W, H); const s = Math.min(W / img.width, H / img.height) * (p.scale || 0.8);
    x.translate(W / 2, H / 2); x.rotate((p.rot || 0) * Math.PI / 180); x.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s); return c; };
  window.__wait = (tid, slot, ms) => new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const s = SHOTS[tid] && SHOTS[tid][slot]; if (s && s.pose && s.canvas) { clearInterval(iv); res(); } else if (Date.now() - t0 > (ms || 60000)) { clearInterval(iv); rej(new Error('시간 초과 ' + tid + slot)); } }, 80); });
  window.__upload = async (tid, slot, canvas) => { loadImg(tid, slot, canvas.toDataURL('image/jpeg', .9)); await __wait(tid, slot); };
  window.__asLive = (tid, slot, reps) => { const s = SHOTS[tid][slot]; Object.assign(s.meta, { src: 'live', roll: 0.5, pitch: 1, mounted: true, gateOk: true, nRep: reps.length, auto: true, reps: reps.map(m => ({ m })) }); savePose(tid, slot, false); redrawSlot(tid, slot); };
};

exports['PDF 리포트: 표지 점수·변화 문구·검사별 판정이 화면과 같고, 입력한 글자가 그대로(태그로 해석되지 않고) 들어간다'] = () => withApp(async page => {
  await page.waitForFunction(() => typeof window.jspdf === 'object' && typeof html2canvas === 'function', null, { timeout: 20000 });
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async dump => {
    startAnalysis('full');
    const img = await __load('/_cache/img/front.jpg');
    await __upload('ant', 'B', __frame(img)); await __upload('ant', 'A', __frame(img));
    __asLive('ant', 'B', [{ shoulderTilt: -5.6, spineAngle: -0.4 }, { shoulderTilt: -5.2, spineAngle: -0.6 }, { shoulderTilt: -5.9, spineAngle: -0.2 }]);
    __asLive('ant', 'A', [{ shoulderTilt: -1.2, spineAngle: -0.3 }, { shoulderTilt: -0.8, spineAngle: -0.5 }, { shoulderTilt: -1.5, spineAngle: -0.1 }]);
    const p0 = pairedScores();
    // 후면은 Before만 찍는다(조금 기울인 사진 — 같은 이름의 지표 '어깨 높이'를 갖는다) → 전후 점수 비교에는 섞이면 안 된다
    await __upload('post', 'B', __frame(img, { rot: 2 }));
    const p1 = pairedScores(), pairStable = { b0: p0.pairB, a0: p0.pairA, d0: p0.delta, b1: p1.pairB, a1: p1.pairA, d1: p1.delta, n0: p0.n, n1: p1.n, full0: p0.scoreB, full1: p1.scoreB, aggDiffers: Math.abs(p0.aggB.shoulderTilt - p1.aggB.shoulderTilt) > 1e-6 };
    document.getElementById('cName').value = '홍<i>길동</i>'; document.getElementById('cTrainer').value = '정인재';
    showPhase('result'); renderResult();
    const tc = document.getElementById('trainerComment'); if (tc) tc.value = '첫 줄 <b>굵게</b>\n둘째 줄';
    const texts = [], els = []; const orig = window.html2canvas;
    window.html2canvas = (el, o) => { texts.push(el.textContent.replace(/\s+/g, ' ')); els.push({ i: el.querySelectorAll('i,b[data-x]').length, br: el.querySelectorAll('br').length }); return orig(el, o); };
    const secs = dump ? await buildPDFCanvas() : null; const shots = secs ? secs.map(c => c.toDataURL('image/jpeg', .8)) : null; if (secs) { texts.length = 0; els.length = 0; }
    const { doc, filename } = await buildFinalPDF(); window.html2canvas = orig;
    const blob = doc.output('blob'), head = new TextDecoder().decode(new Uint8Array(await blob.slice(0, 5).arrayBuffer()));
    const ps = pairedScores(), dt = scoreDeltaText(ps), bm = shotMetrics('ant', 'B'), am = shotMetrics('ant', 'A');
    // 공유 카드(회원에게 보내는 한 장): 그려지는 글자를 모은다
    const cardTexts = [], ft = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t) { cardTexts.push(String(t)); return ft.apply(this, arguments); };
    let cardCv = null; try { cardCv = await buildShareCard('홍길동', '정인재'); } finally { CanvasRenderingContext2D.prototype.fillText = ft; }
    return { texts, els, pages: doc.getNumberOfPages(), size: blob.size, head, filename, shots, card: { texts: cardTexts, w: cardCv && cardCv.width, ring: subScores('B').total },
      ps: { b: ps.pairB, a: ps.pairA, all: ps.scoreB, n: ps.n }, dt: dt && dt.txt, pairStable,
      cellB: shotShow('ant', 'B', 'shoulderTilt', bm.shoulderTilt).cell, cellA: shotShow('ant', 'A', 'shoulderTilt', am.shoulderTilt).cell,
      chg: mChange('shoulderTilt', bm.shoulderTilt, am.shoulderTilt, shotUncert('ant', 'B', 'shoulderTilt'), shotUncert('ant', 'A', 'shoulderTilt')).txt,
      name: mName('shoulderTilt'), hero: document.getElementById('rsHero').innerText.replace(/\s+/g, ' '), injected: document.querySelectorAll('#cName ~ i').length };
  }, !!process.env.PDF_DUMP);
  if (r.shots && process.env.PDF_DUMP) r.shots.forEach((u, i) => fs.writeFileSync(path.join(process.env.PDF_DUMP, `sec${i}.jpg`), Buffer.from(u.split(',')[1], 'base64')));
  assert.equal(r.head, '%PDF-'); assert.ok(r.pages >= 2, `표지 + 본문: ${r.pages}쪽`); assert.ok(r.size > 30000, `PDF 크기 ${r.size}`); assert.match(r.filename, /_BodyScan_\d{4}-\d\d-\d\d\.pdf$/);
  const cover = r.texts[0], body = r.texts.slice(1).join(' ');
  // 표지 = 화면의 점수 영역과 같은 숫자·같은 문구
  assert.ok(r.ps.n > 0 && r.ps.a !== null, '짝 비교 점수가 있어야 의미 있는 검사');
  // Before에만 있는 검사(후면)를 더 찍어도 전후 비교 점수는 그대로여야 한다(전체 항목 집계는 달라진다)
  const st = r.pairStable; assert.ok(st.aggDiffers, '후면 사진이 전체 집계에는 들어가야 의미 있는 검사');
  assert.deepEqual([st.b1, st.a1, st.d1, st.n1], [st.b0, st.a0, st.d0, st.n0], `Before에만 있는 검사가 전후 점수를 바꿈: ${JSON.stringify(st)}`);
  // 표지의 숫자는 이름표 바로 옆에서 확인한다(날짜 같은 다른 숫자와 우연히 맞는 것을 피함)
  assert.match(cover, new RegExp(`BEFORE\\s*${r.ps.b}\\s*[가-힣]`), cover); assert.match(cover, new RegExp(`AFTER\\s*${r.ps.a}\\s*[가-힣]`), cover);
  assert.notEqual(r.ps.all, r.ps.b, '전체 항목 점수와 같은 항목끼리의 점수가 달라야 의미 있는 검사(후면 Before 사진 때문에 달라진다)');
  assert.match(cover, new RegExp(`Before 전체 항목 기준 점수는 ${r.ps.all}점`), '전체 항목 점수가 다르면 표지에 따로 적는다');
  // 공유 카드: 큰 점수(Before 전체 항목)와 전후 비교의 Before 숫자(같은 항목끼리)가 다르면 한 장에 서로 다른 Before 점수가 보인다 → 무엇인지 적혀 있어야 한다
  assert.equal(r.card.w, 1080); assert.equal(r.card.ring, r.ps.all); assert.ok(r.card.texts.includes(String(r.ps.all)), '카드의 큰 점수 = Before 전체 항목 점수');
  assert.ok(r.card.texts.some(t => t.includes(`${r.ps.b} → ${r.ps.a}점`)), '카드의 전후 비교는 같은 항목끼리: ' + JSON.stringify(r.card.texts.filter(t => /→/.test(t))));
  assert.ok(r.card.texts.some(t => t.includes(`왼쪽 ${r.ps.all}점은 Before 전체 항목 기준`)), '카드에 두 Before 점수의 차이를 설명하는 줄이 없음: ' + JSON.stringify(r.card.texts.slice(0, 14)));
  assert.ok(cover.includes(r.dt), `표지 변화 문구 = 화면 문구(${r.dt}): ${cover}`); assert.ok(r.hero.includes(r.dt), '화면도 같은 문구');
  // 본문 = 화면과 같은 판정 칸
  assert.ok(body.includes(r.name) && body.includes(r.cellB) && body.includes(r.cellA) && body.includes(r.chg), `본문에 ${r.name} / ${r.cellB} / ${r.cellA} / ${r.chg}: ${body.slice(0, 600)}`);
  // 입력한 글자는 글자 그대로
  assert.ok(cover.includes('홍<i>길동</i> 회원') && cover.includes('정인재'), cover); assert.equal(r.els[0].i, 0, '이름의 태그가 요소로 해석되면 안 된다');
  assert.ok(body.includes('첫 줄 <b>굵게</b>') && body.includes('둘째 줄'), '트레이너 코멘트');
  return `${r.pages}쪽 · ${(r.size / 1024).toFixed(0)}KB · 표지 ${r.ps.b} → ${r.ps.a}점 · "${r.dt}"`;
});
