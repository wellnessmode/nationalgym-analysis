// 정지 사진 인식 경로: 같은 픽셀 = 같은 값, 처리 순서 무관, 좌우 반전 불변
'use strict';
const assert = require('node:assert/strict');
const { launch } = require('./harness.js');

async function withApp(fn, opt) { const h = await launch(opt); try { const r = await fn(h.page, h); assert.deepEqual(h.errors, [], '페이지 오류'); return r; } finally { await h.close(); } }

// 브라우저 안 공용 도우미 주입
const HELPERS = () => {
  window.__load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  // 사진을 세로 프레임에 배치(카메라 프레임 모사). p:{scale,tx,ty,rot,flip}
  window.__frame = (img, p) => { p = p || {}; const W = p.W || 720, H = p.H || 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#d9d6d0'; x.fillRect(0, 0, W, H); const s = Math.min(W / img.width, H / img.height) * (p.scale || 0.8);
    x.translate(W / 2 + (p.tx || 0) * W, H / 2 + (p.ty || 0) * H); x.rotate((p.rot || 0) * Math.PI / 180); if (p.flip) x.scale(-1, 1);
    x.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s); return c; };
  window.__flat = lm => lm.map(p => p ? [p.x, p.y] : [null, null]).flat();
};

exports['같은 사진은 몇 번을, 어떤 순서로 분석해도 같은 값'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    await ensurePoseEngine();
    const a = __frame(await __load('/_cache/img/front.jpg')), b = __frame(await __load('/_cache/img/lunge.jpg'), { scale: 1 }), tilted = __frame(await __load('/_cache/img/front.jpg'), { rot: 3, tx: 0.05 });
    const runs = [];
    const go = async () => { const d = await detectStill(a, 'ant'); runs.push(__flat(d.landmarks)); return d; };
    const first = await go(); await go();
    await detectStill(b, 'lat'); await go();
    await detectStill(tilted, 'ant'); await go();
    // 라이브 추적처럼 다른 프레임을 여러 장 흘려보낸 직후에도
    for (let i = 0; i < 6; i++) poseLMVideo.detectForVideo(tilted, _poseTs());
    await go();
    const maxDiff = Math.max(...runs.slice(1).map(r => Math.max(...r.map((v, i) => Math.abs(v - runs[0][i])))));
    const m = NGM.staticMetrics(first.landmarks, a.width, a.height, { tid: 'ant' });
    return { maxDiff, n: first.n, eng: engInfo(), shoulder: m.shoulderTilt, hip: m.hipTilt };
  });
  assert.equal(r.n, 8, '변형본 8개 모두 검출');
  assert.ok(r.maxDiff < 1e-9, `처리 순서에 따라 좌표가 달라짐: ${r.maxDiff}`);
  assert.equal(r.eng.m, '1', '모델 버전 고정');
  return `어깨 ${r.shoulder.toFixed(2)}° 골반 ${r.hip.toFixed(2)}° · ${r.eng.t}/${r.eng.d}`;
});

exports['사진을 좌우로 뒤집으면 부호만 반대'] = () => withApp(async page => {
  await page.evaluate(HELPERS);
  const r = await page.evaluate(async () => {
    await ensurePoseEngine();
    const img = await __load('/_cache/img/front.jpg'); const out = [];
    for (const p of [{}, { scale: 0.7, tx: 0.04 }, { scale: 0.9, ty: -0.02 }]) {
      // 뒤집은 사진 = 같은 프레임의 픽셀 단위 좌우 반전(재보간 없음)
      const fa = __frame(img, p), fb = document.createElement('canvas'); fb.width = fa.width; fb.height = fa.height;
      { const x = fb.getContext('2d'); x.translate(fa.width, 0); x.scale(-1, 1); x.drawImage(fa, 0, 0); }
      const a = await detectStill(fa, 'ant'), b = await detectStill(fb, 'ant');
      const ma = NGM.staticMetrics(a.landmarks, 720, 1280, { tid: 'ant' }), mb = NGM.staticMetrics(b.landmarks, 720, 1280, { tid: 'ant' });
      out.push({ sh: [ma.shoulderTilt, mb.shoulderTilt], hip: [ma.hipTilt, mb.hipTilt], spine: [ma.spineAngle, mb.spineAngle] });
    }
    return out;
  });
  let worst = 0;
  for (const o of r) for (const k of ['sh', 'hip', 'spine']) worst = Math.max(worst, Math.abs(o[k][0] + o[k][1]));
  assert.ok(worst < 0.5, `좌우 반전 불일치 ${worst.toFixed(3)}° ${JSON.stringify(r)}`);
  return `최대 불일치 ${worst.toFixed(3)}° (예전: 골반 3.5°)`;
});
