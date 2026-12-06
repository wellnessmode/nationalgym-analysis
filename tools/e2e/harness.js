// e2e 공용 하네스 — 실제 앱(motion-beta.html)을 헤드리스 크로미움에 띄우고, 실제 MediaPipe 포즈 모델로 돌린다.
// 외부 CDN은 tools/.cache 의 사본으로 대체한다(네트워크 없이 재현 가능). 가짜 카메라는 영상 파일을 카메라로 쓴다.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '../..'), CACHE = path.join(ROOT, 'tools/.cache');
const TASKS_VER = '0.10.18';
const MODEL = t => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${t}/float16/1/pose_landmarker_${t}.task`;
const LIBS = { jspdf: '2.5.1', html2canvas: '1.4.1' };
const SAMPLES = { 'front.jpg': 'https://storage.googleapis.com/mediapipe-assets/male_full_height_hands.jpg', 'lunge.jpg': 'https://storage.googleapis.com/mediapipe-assets/pose.jpg' };

function ensureAssets(tiers) {
  fs.mkdirSync(path.join(CACHE, 'img'), { recursive: true });
  const get = (url, file) => { if (!fs.existsSync(file) || fs.statSync(file).size < 1000) { console.error('↓', url); execSync(`curl -sSL --fail --max-time 600 -o "${file}" "${url}"`, { stdio: 'inherit' }); } };
  if (!fs.existsSync(path.join(CACHE, 'package/vision_bundle.mjs'))) {
    console.error('↓ @mediapipe/tasks-vision@' + TASKS_VER);
    execSync(`npm pack @mediapipe/tasks-vision@${TASKS_VER} --silent && tar xzf mediapipe-tasks-vision-${TASKS_VER}.tgz && rm -f mediapipe-tasks-vision-${TASKS_VER}.tgz`, { cwd: CACHE, stdio: 'inherit' });
  }
  // PDF 리포트 경로 검증용(jsPDF · html2canvas) — 앱이 쓰는 것과 같은 버전
  for (const [n, v] of Object.entries(LIBS)) { const dir = path.join(CACHE, 'lib', n);
    if (!fs.existsSync(path.join(dir, 'package.json'))) { console.error(`↓ ${n}@${v}`); fs.mkdirSync(dir, { recursive: true });
      execSync(`npm pack ${n}@${v} --silent && tar xzf ${n}-${v}.tgz -C "${dir}" --strip-components=1 && rm -f ${n}-${v}.tgz`, { cwd: path.join(CACHE, 'lib'), stdio: 'inherit' }); } }
  for (const t of (tiers || ['lite', 'full'])) get(MODEL(t), path.join(CACHE, `pose_${t}.task`));
  for (const [n, u] of Object.entries(SAMPLES)) get(u, path.join(CACHE, 'img', n));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.json': 'application/json' };
function serve() {
  const srv = http.createServer((q, s) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    const f = u.startsWith('/_cache/') ? path.join(CACHE, u.slice(8)) : path.join(ROOT, u);
    if (!f.startsWith(ROOT)) { s.writeHead(403); return s.end(); }
    fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' }); s.end(b); });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// 정지 사진 1장으로 카메라용 영상(Y4M — 이 크로미움 빌드는 MJPEG 가짜 카메라가 검은 화면으로 나온다) 만들기.
// opt:{w,h,fps, scale(프레임 높이 대비 사진 높이), rot(°: 영상 내용을 시계 방향으로 기울임 = 폰을 반시계로 기울인 것),
//      still·move(프레임 수: still 장 동안 가만히 있다가 move 장 동안 옆으로 나갔다 돌아오기를 반복 — 반복 촬영의 '자세 풀기'),
//      sway(px: 계속 좌우로 움직이는 사람)}
function makeCamVideo(name, img, opt) {
  opt = opt || {}; const w = opt.w || 360, h = opt.h || 640, fps = opt.fps || 10, out = path.join(CACHE, name + '.y4m');
  // 캐시는 '이름 + 만든 조건'으로 확인한다 — 옵션이나 생성 방식이 바뀌었는데 이름이 같다고 옛 영상을 쓰면 테스트가 엉뚱한 영상으로 돈다
  const sig = JSON.stringify({ v: 2, img: path.basename(img), opt: Object.assign({}, opt, { force: undefined }) }), sigFile = out + '.json';
  if (fs.existsSync(out) && !opt.force && fs.existsSync(sigFile) && fs.readFileSync(sigFile, 'utf8') === sig) return out;
  const sc = opt.scale || 0.8, rot = (opt.rot || 0) * Math.PI / 180;
  const still = opt.still || 20, move = opt.move || 0, P = still + move, n = opt.sway ? 40 : P;
  let x = '(W-w)/2';
  if (move) x += `+if(gte(mod(n\\,${P})\\,${still})\\,${Math.round(w * 0.22)}*sin((mod(n\\,${P})-${still})/${move}*PI)\\,0)`;
  if (opt.sway) x += `+${opt.sway}*sin(n/40*2*PI)`;
  const post = [rot ? `rotate=${rot}:fillcolor=0xd9d6d0` : null, 'noise=alls=3:allf=t', 'format=yuv420p'].filter(Boolean).join(',');
  const fc = `[0:v]scale=-2:${Math.round(h * sc)}[fg];[1:v][fg]overlay=x='${x}':y='(H-h)/2':eval=frame,${post}`;
  execSync(`ffmpeg -y -loglevel error -loop 1 -i "${img}" -f lavfi -i "color=c=0xd9d6d0:s=${w}x${h}:r=${fps}" -filter_complex "${fc}" -frames:v ${n} -r ${fps} -f yuv4mpegpipe "${out}"`, { stdio: 'inherit' });
  fs.writeFileSync(sigFile, sig);
  return out;
}

// 기울기 센서 모의: deviceorientation 이벤트를 약 30Hz로 흘려 넣는다(인식이 메인 스레드를 잡는 동안에는 더 드물게 도착한다).
// tilt(°): 화면을 보는 사람 기준 폰의 시계 방향 기울기, pitch(°): 뒤로 젖힘, shake(°): 손떨림 폭(0이면 거치 상태)
async function startOrientation(page, o) {
  await page.evaluate(o => {
    clearInterval(window.__oriTimer); const D = 180 / Math.PI; let k = 0;
    window.__oriTimer = setInterval(() => { k++;
      const j = o.shake ? o.shake * Math.sin(k * 1.7) : 0.03 * Math.sin(k * 0.9);
      const phi = ((o.tilt || 0) + j) / D, psi = ((o.pitch || 0) + j * 0.5) / D, c = Math.cos(psi);
      const ux = -Math.sin(phi) * c, uy = Math.cos(phi) * c, uz = Math.sin(psi);
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: Math.asin(uy) * D, gamma: Math.atan2(-ux, uz) * D }));
    }, 30);
  }, o || {});
}

// opt:{camVideo: 가짜 카메라 영상 경로, tier:'full'|'lite', viewport, hasTouch: 터치 화면 모사}
async function launch(opt) {
  opt = opt || {};
  ensureAssets(opt.tiers);
  const { chromium } = require('playwright');
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const args = ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'];
  if (opt.camVideo) args.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + opt.camVideo);
  const browser = await chromium.launch({ args });
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 412, height: 915 }, permissions: opt.camVideo ? ['camera'] : [], baseURL: base, hasTouch: !!opt.hasTouch });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  await page.route(u => !u.href.startsWith(base), route => {
    const u = route.request().url();
    const file = f => route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) });
    let m;
    if ((m = u.match(/@mediapipe\/tasks-vision@[\d.]+\/wasm\/(.+)$/))) return file(path.join(CACHE, 'package/wasm', m[1]));
    if (/@mediapipe\/tasks-vision@[\d.]+\/?$/.test(u)) return file(path.join(CACHE, 'package/vision_bundle.mjs'));
    if ((m = u.match(/pose_landmarker_(lite|full|heavy)\/float16\/[^/]+\/pose_landmarker_\w+\.task$/))) return file(path.join(CACHE, `pose_${m[1]}.task`));
    if (/\/jspdf(@|\/)[\d.]+\/(dist\/)?jspdf\.umd\.min\.js$/.test(u)) return file(path.join(CACHE, 'lib/jspdf/dist/jspdf.umd.min.js'));
    if (/\/html2canvas(@|\/)[\d.]+\/(dist\/)?html2canvas\.min\.js$/.test(u)) return file(path.join(CACHE, 'lib/html2canvas/dist/html2canvas.min.js'));
    return route.abort();
  });
  await page.addInitScript(o => { try { localStorage.setItem('ng_onb_v21', '1'); localStorage.setItem('ng_v3_notice', '1'); if (o.tier) localStorage.setItem('ng_pose_model', o.tier); localStorage.setItem('ng_voice', '0'); } catch (e) {}
    // 기울기 센서 권한: 사용자가 '허용'을 누른 기기를 모사(o.motion==='denied' 면 거부)
    try { if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = () => Promise.resolve(o.motion || 'granted'); } catch (e) {} }, { tier: opt.tier || 'full', motion: opt.motion });
  await page.goto(base + '/motion-beta.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof NGM === 'object' && typeof calcM === 'function');
  return { browser, page, base, errors, close: async () => { await browser.close(); srv.close(); } };
}
module.exports = { launch, makeCamVideo, startOrientation, ensureAssets, ROOT, CACHE };
