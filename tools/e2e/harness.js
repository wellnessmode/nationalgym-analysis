// e2e 공용 하네스 — 실제 앱(motion-beta.html)을 헤드리스 크로미움에 띄우고, 실제 MediaPipe 포즈 모델로 돌린다.
// 외부 CDN은 tools/.cache 의 사본으로 대체한다(네트워크 없이 재현 가능). 가짜 카메라는 영상 파일을 카메라로 쓴다.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '../..'), CACHE = path.join(ROOT, 'tools/.cache');
const TASKS_VER = '0.10.18';
const MODEL = t => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${t}/float16/1/pose_landmarker_${t}.task`;
const SAMPLES = { 'front.jpg': 'https://storage.googleapis.com/mediapipe-assets/male_full_height_hands.jpg', 'lunge.jpg': 'https://storage.googleapis.com/mediapipe-assets/pose.jpg' };

function ensureAssets(tiers) {
  fs.mkdirSync(path.join(CACHE, 'img'), { recursive: true });
  const get = (url, file) => { if (!fs.existsSync(file) || fs.statSync(file).size < 1000) { console.error('↓', url); execSync(`curl -sSL --fail --max-time 600 -o "${file}" "${url}"`, { stdio: 'inherit' }); } };
  if (!fs.existsSync(path.join(CACHE, 'package/vision_bundle.mjs'))) {
    console.error('↓ @mediapipe/tasks-vision@' + TASKS_VER);
    execSync(`npm pack @mediapipe/tasks-vision@${TASKS_VER} --silent && tar xzf mediapipe-tasks-vision-${TASKS_VER}.tgz && rm -f mediapipe-tasks-vision-${TASKS_VER}.tgz`, { cwd: CACHE, stdio: 'inherit' });
  }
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
// opt:{w,h, rot(°: 영상 내용을 시계 방향으로 기울임), scale(프레임 대비 인물 크기), frames, shift(프레임마다 가로 이동 px — 움직이는 사람)}
function makeCamVideo(name, img, opt) {
  opt = opt || {}; const w = opt.w || 540, h = opt.h || 960, out = path.join(CACHE, name + '.y4m');
  if (fs.existsSync(out) && !opt.force) return out;
  const sc = opt.scale || 0.8, rot = (opt.rot || 0) * Math.PI / 180, n = opt.frames || 20;
  const padX = opt.shift ? `(ow-iw)/2+${opt.shift}*n` : '(ow-iw)/2';
  const vf = [`scale=${Math.round(w * sc)}:${Math.round(h * sc)}:force_original_aspect_ratio=decrease`, `pad=${w}:${h}:${padX}:(oh-ih)/2:color=0xd9d6d0:eval=frame`,
    rot ? `rotate=${rot}:fillcolor=0xd9d6d0` : null, 'noise=alls=3:allf=t'].filter(Boolean).join(',');
  execSync(`ffmpeg -y -loglevel error -loop 1 -i "${img}" -frames:v ${n} -r 25 -vf "${vf}" -pix_fmt yuv420p -f yuv4mpegpipe "${out}"`, { stdio: 'inherit' });
  return out;
}

// opt:{camVideo: 가짜 카메라 영상 경로, tier:'full'|'lite', viewport}
async function launch(opt) {
  opt = opt || {};
  ensureAssets(opt.tiers);
  const { chromium } = require('playwright');
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port;
  const args = ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'];
  if (opt.camVideo) args.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + opt.camVideo);
  const browser = await chromium.launch({ args });
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 412, height: 915 }, permissions: opt.camVideo ? ['camera'] : [], baseURL: base });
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
    return route.abort();
  });
  await page.addInitScript(o => { try { localStorage.setItem('ng_onb_v21', '1'); if (o.tier) localStorage.setItem('ng_pose_model', o.tier); localStorage.setItem('ng_voice', '0'); } catch (e) {} }, { tier: opt.tier || 'full' });
  await page.goto(base + '/motion-beta.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof NGM === 'object' && typeof calcM === 'function');
  return { browser, page, base, errors, close: async () => { await browser.close(); srv.close(); } };
}
module.exports = { launch, makeCamVideo, ensureAssets, ROOT, CACHE };
