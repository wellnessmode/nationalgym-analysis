#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// 재촬영 재현성 테스트 (v3 — 앱의 실제 측정 경로)
//
// 목적: "같은 사람을 다시 찍으면 값이 달라진다"를 숫자로 본다.
//       같은 사람·같은 자세 사진(= 참값이 변하지 않음)을 서는 위치·거리·조명·폰 기울기만 바꿔
//       N번 넣고, 앱이 실제로 쓰는 함수(detectStill → calcM → NGM.judge)가 내는 값의 흩어짐과
//       판정이 뒤집히는 비율을 잰다. docs/vapor-benchmark-2026-11.md 3장과 같은 조건이다.
//
// 실행:  node tools/repeat-test/run.js            (N=30, 세션 60 — 약 20분)
//        N=10 SESS=6 node tools/repeat-test/run.js  (빠르게)
//        SEED=7 node tools/repeat-test/run.js       (다른 난수열로 한 번 더 — 세션 수를 늘릴 때는 씨앗이 다른 실행의 횟수를 합친다)
// 필요:  playwright(크로미움). 모델·샘플 사진은 tools/.cache 로 내려받는다.
//
// 조건: C = 재촬영(위치 ±5%, 인물 크기 62~86%, 조명 ±20%, 센서 노이즈)
//       D = C + 폰 기울기 ±2° (기울기는 센서가 ±0.2° 오차로 알려 준다고 가정 → 앱이 보정)
// 판정 안정성: 한 세션 = 자세를 풀었다 다시 선 3회 촬영(조건 D)의 중앙값 + 오차 감안 판정.
//       비교 대상(예전 방식) = 1회 촬영 값을 폰 기울기 보정 없이 3°/5° 기준으로 바로 판정.
//
// 판정 안정성 읽는 법:
//   · '다시 찍으면 판정이 달라질 확률' = 1 − Σp² (무작위로 고른 두 세션의 판정이 다를 확률). '가장 흔한 판정이 아닌 비율'보다 크다.
//   · 0번 관찰됐다고 0%가 아니다. n세션에서 다른 판정이 0번이면
//       '한 세션이 다른 판정을 낼 확률 p'의 95% 상한은 1 − 0.05^(1/n)        (20세션 14%, 60세션 4.9%, 120세션 2.5%)
//       '두 세션의 판정이 서로 다를 확률'의 상한은 1 − (1 − p)² (그 두 배쯤)   (20세션 26%, 60세션 9.5%, 120세션 4.9%)
//     이다(판정 단계가 몇 개든 성립하는 상한). 통과 기준 '다시 찍어 판정이 바뀌는 비율 5% 이하'는 뒤쪽 숫자로 본다
//     → 0번이어도 120세션쯤은 있어야 입증된다. 씨앗(SEED)이 다른 실행의 횟수는 그대로 더해서 본다.
//   · '값 그대로 판정'은 평균 측정값을 오차 감안 없이 판정한 단계다. 지금 방식이 이와 다르게 나오면(예: 3.1° → 수평 범위)
//     그것은 '기준을 확실히 넘을 때만 표시'하기로 한 설계의 결과이지 재현성이 좋아진 것만은 아니다 — 함께 본다.
//
// 한계: 사진 한 장을 다시 배치한 합성 실험이다. 실제 현장의 자세 흔들림·옷 주름·카메라 높이 차이는
//       들어 있지 않으므로 아래 수치는 '가장 좋은 경우'다. 현장 재현성은 실제 회원 반복 측정으로 따로 재야 한다.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';
const path = require('path');
const { launch } = require(path.join(__dirname, '../e2e/harness.js'));
const N = +(process.env.N || 30), SESS = +(process.env.SESS || 60), TIER = process.env.TIER || 'full';
// 씨앗은 0 이상 2^32 미만의 정수를 '숫자만으로' 적은 것만 받는다(예: 7). 글자·소수·빈칸·16진수·지수 표기·너무 큰 수는 거부한다 —
// 그런 값은 다른 씨앗과 같은 난수열로 접혀서, 서로 다른 실행인 줄 알고 횟수를 합치면 같은 세션을 두 번 세게 된다. 안 주면 기본 씨앗.
const _seedRaw = process.env.SEED, SEED = _seedRaw === undefined || _seedRaw === '' ? 20261205 : (/^(0|[1-9]\d*)$/.test(_seedRaw) ? +_seedRaw : NaN);
if (!Number.isInteger(SEED) || SEED < 0 || SEED >= 2 ** 32) { console.error(`SEED 는 0 이상 4294967296 미만의 정수를 숫자만으로 적어야 합니다(받은 값: ${JSON.stringify(_seedRaw)})`); process.exit(2); }
if (!Number.isInteger(N) || N < 2 || !Number.isInteger(SESS) || SESS < 1) { console.error('N 은 2 이상, SESS 는 1 이상의 정수여야 합니다'); process.exit(2); }

(async () => {
  const h = await launch({ tier: TIER });
  try {
    const out = await h.page.evaluate(async ({ N, SESS, SEED }) => {
      await ensurePoseEngine();
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = '/_cache/img/front.jpg'; });
      let seed = SEED >>> 0; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const uni = (a, b) => a + (b - a) * rnd(), gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += rnd(); return s - 6; };
      // 재촬영 한 장: 세로 프레임에 인물을 다시 배치. p:{roll(폰 기울기 → 영상 내용이 그만큼 돌아감), lean(사람이 실제로 기운 각)}
      const shot = p => { const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
        const g = Math.round(205 + uni(-12, 12)); x.fillStyle = `rgb(${g},${g - 3},${g - 9})`; x.fillRect(0, 0, W, H);
        const s = Math.min(W / img.width, H / img.height) * uni(0.62, 0.86);
        x.filter = `brightness(${uni(0.8, 1.2).toFixed(3)}) contrast(${uni(0.92, 1.08).toFixed(3)})`;
        x.translate(W / 2, H / 2); x.rotate((p.roll || 0) * Math.PI / 180); x.translate(uni(-0.05, 0.05) * W, uni(-0.03, 0.03) * H); x.rotate((p.lean || 0) * Math.PI / 180);
        x.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
        x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
        const d = x.getImageData(0, 0, W, H), a = d.data; for (let i = 0; i < a.length; i += 4) { const n = (rnd() - 0.5) * 8; a[i] += n; a[i + 1] += n; a[i + 2] += n; } x.putImageData(d, 0, 0);
        return c; };
      const KEYS = ['shoulderTilt', 'spineAngle', 'hipTilt'];
      const measure = async p => { const roll = p.roll || 0, sensed = p.roll == null ? 0 : roll + gauss() * 0.2; // 센서가 알려 주는 기울기(오차 ±0.2°)
        const c = shot(p), d = await detectStill(c, 'ant'); if (!d || !d.landmarks) return null;
        const fix = calcM(d.landmarks, c.width, c.height, { tid: 'ant', roll: sensed }), raw = calcM(d.landmarks, c.width, c.height, { tid: 'ant', roll: 0 });
        const o = {}; KEYS.forEach(k => { o[k] = fix[k]; o[k + 'Raw'] = raw[k]; }); return o; };
      const stat = (rows, k) => { const v = rows.map(r => r[k]).filter(x => typeof x === 'number'); return { sd: NGM.util.sd(v), range: Math.max(...v) - Math.min(...v), mean: NGM.util.mean(v), n: v.length }; };
      const res = { N, SESS, eng: engInfo() };
      // ── 흩어짐: C(수평) · D(폰 ±2°, 보정) · D(보정 안 함) ──
      const C = [], D = [];
      for (let i = 0; i < N; i++) { const r = await measure({}); if (r) C.push(r); }
      for (let i = 0; i < N; i++) { const r = await measure({ roll: uni(-2, 2) }); if (r) D.push(r); }
      res.spread = {}; KEYS.forEach(k => { res.spread[k] = { C: stat(C, k), D: stat(D, k), Draw: stat(D, k + 'Raw') }; });
      // ── 판정 안정성: 세션(3회 촬영 중앙값 + 오차 감안) vs 예전 방식(1회, 보정 없음, 값 그대로) ──
      const judgeSession = async lean => { const reps = []; for (let j = 0; j < 3; j++) { const r = await measure({ roll: uni(-2, 2), lean }); if (r) reps.push(r); }
        const o = {}; ['shoulderTilt', 'spineAngle'].forEach(k => { const vs = reps.map(r => r[k]), d = NGM.DEF[k];
          const u = Math.max(d.sem * 0.6, 1.25 * (NGM.util.sd(vs) || 0) / Math.sqrt(vs.length)), med = NGM.util.med(vs);
          let lv = NGM.judge(k, med, { u }).level; if (lv === 'bad' && !(vs.every(v => v > 0) || vs.every(v => v < 0))) lv = 'warn';
          o[k] = { now: lv, old: NGM.judge(k, reps[0][k + 'Raw']).level, med, first: reps[0][k] }; }); return o; };
      const flips = arr => { const cnt = {}; arr.forEach(v => cnt[v] = (cnt[v] || 0) + 1); const n = arr.length, top = Math.max(...Object.values(cnt));
        const pair = 1 - Object.values(cnt).reduce((s, c) => s + (c / n) * (c / n), 0); // 두 세션의 판정이 다를 확률
        const u0 = 1 - Math.pow(0.05, 1 / n); // 0번 관찰일 때 '한 세션이 다른 판정일 확률'의 95% 상한
        return { rate: 1 - top / n, pair, n, cnt, upper0: u0, upperPair0: 1 - (1 - u0) * (1 - u0) }; }; // 둘째 상한: 소수 판정이 여러 단계로 나뉘어도 성립
      res.verdict = {};
      for (const lean of [0, 4]) { const S = []; for (let i = 0; i < SESS; i++) S.push(await judgeSession(lean));
        res.verdict[lean] = {}; ['shoulderTilt', 'spineAngle'].forEach(k => { const mv = NGM.util.mean(S.map(s => s[k].med)); const meds = S.map(s => s[k].med), firsts = S.map(s => s[k].first), rg = v => Math.max(...v) - Math.min(...v);
          res.verdict[lean][k] = { mean: mv, plain: NGM.judge(k, mv).level, now: flips(S.map(s => s[k].now)), old: flips(S.map(s => s[k].old)),
            med: { sd: NGM.util.sd(meds), range: rg(meds) }, first: { sd: NGM.util.sd(firsts), range: rg(firsts) } }; }); }
      return res;
    }, { N, SESS, SEED });
    if (process.env.OUT) require('fs').writeFileSync(process.env.OUT, JSON.stringify(Object.assign({ seed: SEED >>> 0 }, out)));

    const f = (x, n) => (x == null ? '—' : x.toFixed(n == null ? 2 : n)), KO = { shoulderTilt: '어깨 기울기', spineAngle: '몸통 기울기', hipTilt: '골반 기울기(모델 추정점 — 앱에서는 판정 안 함)' };
    console.log(`\n재촬영 재현성 — 앱 실제 경로 (모델 ${out.eng.t}@${out.eng.m}/${out.eng.d}, N=${out.N}, 난수 씨앗 ${SEED >>> 0})`);
    console.log('표준편차 / 범위(최대−최소), 단위 °\n');
    console.log('| 지표 | C 재촬영 | D 재촬영+폰 ±2° (보정) | D 보정 안 했을 때 |');
    console.log('|---|---|---|---|');
    for (const k of Object.keys(out.spread)) { const s = out.spread[k]; console.log(`| ${KO[k]} | ${f(s.C.sd)} / ${f(s.C.range, 1)} | ${f(s.D.sd)} / ${f(s.D.range, 1)} | ${f(s.Draw.sd)} / ${f(s.Draw.range, 1)} |`); }
    const LV = { ok: '정상', warn: '주의', bad: '관리' }, cnt = c => Object.keys(c).map(k2 => `${LV[k2] || k2} ${c[k2]}`).join(' · ');
    const pr = x => x.pair === 0 ? `0% (${x.n}세션 중 0번 — 95% 상한: 한 세션 ${f(x.upper0 * 100, 1)}%, 두 세션이 서로 다를 확률 ${f(x.upperPair0 * 100, 1)}%)` : `${f(x.pair * 100, 0)}%`;
    console.log(`\n다시 찍으면 판정이 달라질 확률 — ${out.SESS}세션 (조건 D)\n`);
    console.log('| 사람의 실제 기울기 | 지표 | 평균 측정값 (값 그대로 판정) | 지금: 3회 중앙값 + 오차 감안 | 예전: 1회 · 보정 없음 · 값 그대로 |');
    console.log('|---|---|---|---|---|');
    for (const lean of Object.keys(out.verdict)) for (const k of Object.keys(out.verdict[lean])) { const v = out.verdict[lean][k];
      console.log(`| 사진 그대로${+lean ? ` + ${lean}°` : ''} | ${KO[k]} | ${f(v.mean, 1)}° (${LV[v.plain] || v.plain}) | ${pr(v.now)} — ${cnt(v.now.cnt)} | ${pr(v.old)} — ${cnt(v.old.cnt)} |`); }
    console.log(`\n다시 잴 때마다 값이 얼마나 다른가 — ${out.SESS}세션 (조건 D, 폰 기울기 보정 후). 표준편차 / 범위, 단위 °\n`);
    console.log('| 사람의 실제 기울기 | 지표 | 1번 찍은 값 | 앱이 쓰는 값(3번 찍은 가운데 값) |');
    console.log('|---|---|---|---|');
    for (const lean of Object.keys(out.verdict)) for (const k of Object.keys(out.verdict[lean])) { const v = out.verdict[lean][k];
      console.log(`| 사진 그대로${+lean ? ` + ${lean}°` : ''} | ${KO[k]} | ${f(v.first.sd)} / ${f(v.first.range, 1)} | ${f(v.med.sd)} / ${f(v.med.range, 1)} |`); }
    console.log('\n※ 사진 한 장을 다시 배치한 합성 실험(가장 좋은 경우). 현장 재현성은 실제 회원 반복 측정으로 따로 재야 한다.');
    if (h.errors.length) console.log('페이지 오류:', h.errors);
  } finally { await h.close(); }
})().catch(e => { console.error(e); process.exit(1); });
