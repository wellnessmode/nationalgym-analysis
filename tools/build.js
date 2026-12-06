#!/usr/bin/env node
// 측정 코어(core/measure.js)를 motion-beta.html 안에 그대로 넣는다(단일 파일 배포 유지).
//   node tools/build.js          → 인라인 갱신
//   node tools/build.js --check  → 앱 안의 사본이 원본과 다르면 실패(배포 전 검사)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'motion-beta.html'), CORE = path.join(ROOT, 'core/measure.js');
const OPEN = '/*<ngm-core>*/', CLOSE = '/*</ngm-core>*/';
const html = fs.readFileSync(APP, 'utf8'), core = fs.readFileSync(CORE, 'utf8').trimEnd();
const a = html.indexOf(OPEN), b = html.indexOf(CLOSE);
if (a < 0 || b < 0 || b < a) { console.error('motion-beta.html 에 ngm-core 표식이 없습니다'); process.exit(2); }
if (core.includes('</script')) { console.error('코어에 </script 문자열이 있으면 인라인할 수 없습니다'); process.exit(2); }
// 표식 문자열이 코어 안이나 HTML 안에 한 번 더 있으면, 다음 빌드가 엉뚱한 곳을 블록의 끝으로 보고 내용을 복제한다
if (core.includes(OPEN) || core.includes(CLOSE)) { console.error('코어에 ngm-core 표식 문자열이 있으면 안 됩니다'); process.exit(2); }
if (html.indexOf(OPEN, a + 1) >= 0 || html.indexOf(CLOSE, b + 1) >= 0) { console.error('motion-beta.html 에 ngm-core 표식이 두 번 이상 있습니다'); process.exit(2); }
const next = html.slice(0, a + OPEN.length) + '\n' + core + '\n' + html.slice(b);
if (process.argv.includes('--check')) {
  if (next !== html) { console.error('✗ motion-beta.html 의 측정 코어가 core/measure.js 와 다릅니다 → node tools/build.js'); process.exit(1); }
  console.log('✓ 측정 코어 동기화 확인'); process.exit(0);
}
if (next !== html) { fs.writeFileSync(APP, next); console.log('측정 코어 인라인 갱신'); } else console.log('변경 없음');
