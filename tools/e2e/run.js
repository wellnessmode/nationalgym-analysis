#!/usr/bin/env node
// e2e 실행기 — 실제 앱 + 실제 포즈 모델로 측정 경로를 검증한다.
//   node tools/e2e/run.js            전체
//   node tools/e2e/run.js still      이름에 'still' 이 들어간 테스트만
// 필요: playwright(크로미움), ffmpeg. 모델·샘플 사진은 첫 실행 때 tools/.cache 로 내려받는다.
'use strict';
const fs = require('fs'), path = require('path');
const only = process.argv.slice(2);
const files = fs.readdirSync(__dirname).filter(f => /^t_.*\.js$/.test(f)).sort().filter(f => !only.length || only.some(o => f.includes(o)));
(async () => {
  let fail = 0, pass = 0; const t0 = Date.now();
  for (const f of files) {
    const mod = require(path.join(__dirname, f));
    for (const [name, fn] of Object.entries(mod)) {
      const t = Date.now();
      try { const note = await fn(); pass++; console.log(`ok   ${f} › ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)${note ? ' — ' + note : ''}`); }
      catch (e) { fail++; console.log(`FAIL ${f} › ${name}\n     ${String(e && e.stack || e).split('\n').slice(0, 6).join('\n     ')}`); }
    }
  }
  console.log(`\n# e2e ${pass} 통과 · ${fail} 실패 · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  process.exit(fail ? 1 : 0);
})();
