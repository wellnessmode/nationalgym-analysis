// 테스트용 합성 골격 — 몸 좌표(cm)로 자세를 만든 뒤 임의의 프레임(크기·비율·위치·폰 기울기)에 투영한다.
// 목적은 '같은 자세면 어떤 프레임에 담아도 같은 값이 나오는가'(불변성) 검증이다. 인식 정확도 검증이 아니다.
// 몸 좌표: bx = 피검자 왼쪽(+), by = 위(+), bz = 앞(+). 원점 = 두 발 사이 바닥.
'use strict';
const D = 180 / Math.PI;
function rot2(x, y, deg) { const t = deg / D, c = Math.cos(t), s = Math.sin(t); return [x * c - y * s, x * s + y * c]; }

function standing() {
  const J = {};
  const set = (i, bx, by, bz) => { J[i] = { bx, by, bz: bz || 0 }; };
  set(0, 0, 158, 10);                       // 코
  set(1, 2, 162, 8); set(2, 3.2, 162, 8); set(3, 4.5, 162, 7);     // 왼눈
  set(4, -2, 162, 8); set(5, -3.2, 162, 8); set(6, -4.5, 162, 7);  // 오른눈
  set(7, 7, 160, 0); set(8, -7, 160, 0);    // 귀
  set(9, 2, 153, 9); set(10, -2, 153, 9);   // 입
  set(11, 18, 140, 0); set(12, -18, 140, 0); // 어깨
  set(13, 21, 112, 0); set(14, -21, 112, 0); // 팔꿈치
  set(15, 22, 87, 0); set(16, -22, 87, 0);   // 손목
  set(17, 22, 80, 0); set(18, -22, 80, 0); set(19, 22, 79, 2); set(20, -22, 79, 2); set(21, 21, 82, 3); set(22, -21, 82, 3);
  set(23, 9, 90, 0); set(24, -9, 90, 0);     // 골반(고관절)
  set(25, 10, 48, 0); set(26, -10, 48, 0);   // 무릎
  set(27, 10, 8, 0); set(28, -10, 8, 0);     // 발목
  set(29, 10, 3, -5); set(30, -10, 3, -5);   // 뒤꿈치
  set(31, 10, 2, 15); set(32, -10, 2, 15);   // 발끝
  return J;
}
const clone = J => { const o = {}; for (const k in J) o[k] = { ...J[k] }; return o; };
// 축(ax)을 중심으로 관절 집합을 회전: plane 'frontal'(bx-by) 또는 'sagittal'(bz-by)
function rotate(J, ids, pivot, deg, plane) {
  const P = J[pivot] || pivot;
  ids.forEach(i => {
    const p = J[i];
    if (plane === 'frontal') { const [x, y] = rot2(p.bx - P.bx, p.by - P.by, deg); p.bx = P.bx + x; p.by = P.by + y; }
    else { const [z, y] = rot2(p.bz - P.bz, p.by - P.by, deg); p.bz = P.bz + z; p.by = P.by + y; }
  });
  return J;
}
const UPPER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
const ARM = { L: [13, 15, 17, 19, 21], R: [14, 16, 18, 20, 22] };
const LEG = { L: [25, 27, 29, 31], R: [26, 28, 30, 32] };
const HEAD = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// 자세 만들기 도구
const pose = {
  standing,
  // 오른쪽 어깨를 올려 어깨선 기울기를 deg로 (양수 = 오른쪽이 높음)
  shoulderTilt(J, deg) { const h = Math.tan(deg / D) * 36 / 2; [12, 14, 16, 18, 20, 22].forEach(i => J[i].by += h); [11, 13, 15, 17, 19, 21].forEach(i => J[i].by -= h); return J; },
  hipTilt(J, deg) { const h = Math.tan(deg / D) * 18 / 2; J[24].by += h; J[23].by -= h; return J; },
  // 상체를 골반 중심에서 피검자 오른쪽으로 deg 기울임
  leanRight(J, deg) { return rotate(J, UPPER, { bx: 0, by: 90, bz: 0 }, deg, 'frontal'); },   // bx(+)=왼쪽이므로 +deg 회전 = 오른쪽(−bx)으로
  // 팔 옆으로 들기: 몸통 축 대비 deg (어깨 기준 회전)
  abduct(J, side, deg) { const sh = side === 'L' ? 11 : 12; const ids = ARM[side];
    // 팔을 먼저 어깨에서 수직 아래로 정렬한 뒤 회전
    const lens = ids.map(i => Math.hypot(J[i].bx - J[sh].bx, J[i].by - J[sh].by));
    ids.forEach((i, n) => { J[i].bx = J[sh].bx; J[i].by = J[sh].by - lens[n]; J[i].bz = 0; });
    return rotate(J, ids, sh, side === 'L' ? deg : -deg, 'frontal'); },
  // 전굴: 상체를 골반 축에서 앞으로 deg
  flex(J, deg) { return rotate(J, UPPER, { bx: 0, by: 90, bz: 0 }, -deg, 'sagittal'); },
  // 머리(귀)를 앞으로 cm 이동
  headForward(J, cm) { HEAD.forEach(i => J[i].bz += cm); return J; },
  // 스쿼트: 무릎 굽힘 kneeFlex°, 정강이 전방 기울기 shin°, 상체 전방 기울기 trunk°, 무릎 벌림(좌우 각 cm)
  squat(J, o) { o = o || {}; const kf = o.knee || 0, shin = o.shin == null ? kf * 0.3 : o.shin, trunk = o.trunk == null ? shin : o.trunk, out = o.kneeOut || 0;
    const shank = 40, thigh = 42;
    ['L', 'R'].forEach(s => { const sg = s === 'L' ? 1 : -1, hip = s === 'L' ? 23 : 24, knee = s === 'L' ? 25 : 26, ank = s === 'L' ? 27 : 28;
      const kz = J[ank].bz + shank * Math.sin(shin / D), ky = J[ank].by + shank * Math.cos(shin / D);
      J[knee].bz = kz; J[knee].by = ky; J[knee].bx = J[ank].bx + sg * out;
      // 허벅지: 정강이에서 kneeFlex만큼 접힘 (정강이 위쪽 연장선 대비 뒤로)
      const th = (shin - kf) / D; J[hip].bz = kz + thigh * Math.sin(th); J[hip].by = ky + thigh * Math.cos(th); });
    const hy = (J[23].by + J[24].by) / 2, hz = (J[23].bz + J[24].bz) / 2;
    const base = standing();
    UPPER.forEach(i => { const dy = base[i].by - 90, dz = base[i].bz; const [z, y] = rot2(dz, dy, -trunk); J[i].bz = hz + z; J[i].by = hy + y; });
    return J; },
  // 한쪽 무릎 들기: 허벅지를 앞으로 deg 굴곡(무릎 아래는 수직으로 늘어뜨림)
  kneeUp(J, side, deg) { const hip = side === 'L' ? 23 : 24, knee = side === 'L' ? 25 : 26; const ids = LEG[side];
    const thigh = 42; J[knee].bz = J[hip].bz + thigh * Math.sin(deg / D); J[knee].by = J[hip].by - thigh * Math.cos(deg / D);
    ids.slice(1).forEach(i => { const b = standing()[i]; J[i].bz = J[knee].bz + b.bz; J[i].by = J[knee].by - (48 - b.by); }); return J; },
  // 팔을 머리 위로(시상면): 몸통 선 대비 deg (180 = 일직선)
  armsOverhead(J, deg) { ['L', 'R'].forEach(s => { const sh = s === 'L' ? 11 : 12, hp = s === 'L' ? 23 : 24;
      const tx = J[hp].bz - J[sh].bz, ty = J[hp].by - J[sh].by, tl = Math.hypot(tx, ty); // 어깨→골반
      ARM[s].forEach((i, n) => { const len = [28, 53, 60, 61, 58][n]; const [z, y] = rot2(tx / tl, ty / tl, deg); J[i].bz = J[sh].bz + z * len; J[i].by = J[sh].by + y * len; J[i].bx = J[sh].bx; }); });
    return J; },
};

// 누운 자세(측면에서 촬영). raise° = 올린 다리의 몸통 축 대비 각. 반환은 몸 좌표가 아닌 2D(가로=머리→발).
function supine(o) {
  o = o || {}; const up = o.side || 'L', raise = o.raise || 0, opp = o.opp || 0, kneeBend = o.kneeBend || 0;
  const P = {}; const put = (i, x, y) => { P[i] = { X: x, Y: y }; };
  // X: 머리(0) → 발(+), Y: 바닥(0) → 위(+)
  put(0, 8, 22); put(7, 10, 14); put(8, 10, 14); put(11, 30, 12); put(12, 30, 12); put(13, 55, 8); put(14, 55, 8); put(15, 78, 6); put(16, 78, 6);
  put(23, 80, 12); put(24, 80, 12);
  const leg = (hip, knee, ank, ang, bend) => { const [kx, ky] = rot2(42, 0, ang); const [ax, ay] = rot2(40, 0, ang - bend);
    put(knee, P[hip].X + kx, P[hip].Y + ky); put(ank, P[knee].X + ax, P[knee].Y + ay); };
  leg(23, 25, 27, up === 'L' ? raise : opp, up === 'L' ? kneeBend : 0);
  leg(24, 26, 28, up === 'R' ? raise : opp, up === 'R' ? kneeBend : 0);
  [1, 2, 3, 4, 5, 6, 9, 10].forEach(i => put(i, 8, 20)); [17, 19, 21].forEach(i => put(i, 84, 6)); [18, 20, 22].forEach(i => put(i, 84, 6));
  put(29, P[27].X - 2, P[27].Y - 4); put(31, P[27].X + 2, P[27].Y + 14); put(30, P[28].X - 2, P[28].Y - 4); put(32, P[28].X + 2, P[28].Y + 14);
  return P;
}

// 몸 좌표 → 화면 평면(cm). view: front/back/sideR(화면 오른쪽을 봄)/sideL
function toPlane(J, view) {
  const P = {};
  for (const k in J) { const p = J[k]; let X;
    if (view === 'front') X = p.bx; else if (view === 'back') X = -p.bx; else if (view === 'sideR') X = p.bz; else X = -p.bz;
    P[k] = { X, Y: p.by }; }
  return P;
}
// 화면 평면(cm) → 정규화 랜드마크. f:{W,H, scale(px/cm), tx,ty(프레임 중심 대비 이동 px), roll(°: 영상 내용이 시계 방향으로 기운 각), quarter(0|90|-90: 폰을 눕혀 내용이 90° 돈 경우), vis:{idx:가시성}}
function project(P, f) {
  f = f || {}; const W = f.W || 720, H = f.H || 1280, sc = f.scale || 5, vis = f.vis || {};
  const xs = Object.values(P).map(p => p.X), ys = Object.values(P).map(p => p.Y);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const lm = [];
  for (let i = 0; i < 33; i++) { const p = P[i]; if (!p) { lm.push(null); continue; }
    let x = (p.X - cx) * sc, y = -(p.Y - cy) * sc;             // 화면 좌표(y 아래로)
    if (f.quarter) [x, y] = rot2(x, y, f.quarter);
    if (f.roll) [x, y] = rot2(x, y, f.roll);                    // 양수 = 시계 방향(y-아래 좌표계)
    lm.push({ x: (W / 2 + (f.tx || 0) + x) / W, y: (H / 2 + (f.ty || 0) + y) / H, z: 0, visibility: vis[i] == null ? 0.95 : vis[i] }); }
  return lm;
}
const mirrorX = lm => lm.map(p => p ? { ...p, x: 1 - p.x } : null);
const FRAMES = [
  { W: 720, H: 1280, scale: 5.2 }, { W: 1280, H: 720, scale: 3.4 }, { W: 960, H: 1280, scale: 5.0, tx: 40, ty: -30 },
  { W: 1000, H: 1000, scale: 4.0, tx: -60, ty: 20 }, { W: 1080, H: 1920, scale: 6.5, tx: 25, ty: 60 },
];
module.exports = { D, pose, clone, standing, supine, toPlane, project, mirrorX, FRAMES, rot2 };
