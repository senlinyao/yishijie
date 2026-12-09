// 泰坦的几何工具：算法沿用《真实CS》自研引擎的那一套
//  - beveledBox  8 角各切一刀的倒角盒（24 顶点 / 44 三角形），旧引擎 beveledBox 的构造
//  - roundedBox  BoxGeometry 3×3×3 分段后把角点沿法线内缩成圆角（96 顶点 / 108 三角形）
//  - softBox     圆角盒 + 收腰 + 布褶正弦扰动 + 法线焊接，用来做软甲/布面
//  - loft        闭合椭圆放样（9 环 × 12 边），半径带收分与褶皱，四肢与躯干用
//  - plate       带厚度的曲面甲片（贴在柱面上），叠甲用
//  - domeShell   带厚度的球面壳，肩甲/盔顶用
//  - spike       带弯折的棱锥，倒刺用
//  - ribbon      竖向布条（前摆/披风），带褶皱
//  - weldNormals 跨 UV 缝的法线焊接（按 0.5mm 量化位置），消除分段感
//  - TitanRig    按「关节 × 材质槽」合并几何，一个 Boss 只剩二十来个 draw call
import * as THREE from '../vendor/three.module.js';

const T = THREE;

/* ---------------- 法线焊接 ---------------- */
export function weldNormals(geo, quantum = 2000) {
  const p = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const sums = new Map();
  const key = (i) => `${Math.round(p.getX(i) * quantum)},${Math.round(p.getY(i) * quantum)},${Math.round(p.getZ(i) * quantum)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const s = sums.get(k) || new T.Vector3();
    s.x += n.getX(i); s.y += n.getY(i); s.z += n.getZ(i);
    sums.set(k, s);
  }
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.copy(sums.get(key(i)));
    if (v.lengthSq() < 1e-12) continue;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

/* ---------------- 朝向修正：凸体按形心判内外 ---------------- */
function orientFrom(pos, idx, ox = 0, oy = 0, oz = 0) {
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
    const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (ax + bx + cx) / 3 - ox, my = (ay + by + cy) / 3 - oy, mz = (az + bz + cz) / 3 - oz;
    if (nx * mx + ny * my + nz * mz < 0) { idx[i] = c; idx[i + 2] = b; }
  }
}

/* ---------------- 倒角盒 ---------------- */
export function beveledBox(w, h, d, bevel = 0.02) {
  const b = Math.max(1e-4, Math.min(bevel, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const pos = new Float32Array(24 * 3), nor = new Float32Array(24 * 3), uv = new Float32Array(24 * 2);
  const vid = (sx, sy, sz, axis) => ((sx > 0 ? 1 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 4 : 0)) * 3 + axis;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const corner = [
      [sx * hx, sy * (hy - b), sz * (hz - b)],
      [sx * (hx - b), sy * hy, sz * (hz - b)],
      [sx * (hx - b), sy * (hy - b), sz * hz],
    ];
    const axis = [[sx, 0, 0], [0, sy, 0], [0, 0, sz]];
    for (let a = 0; a < 3; a++) {
      const id = vid(sx, sy, sz, a);
      pos[id * 3] = corner[a][0]; pos[id * 3 + 1] = corner[a][1]; pos[id * 3 + 2] = corner[a][2];
      nor[id * 3] = axis[a][0]; nor[id * 3 + 1] = axis[a][1]; nor[id * 3 + 2] = axis[a][2];
      uv[id * 2] = a === 0 ? corner[a][2] : corner[a][0];
      uv[id * 2 + 1] = a === 1 ? corner[a][2] : corner[a][1];
    }
  }
  const idx = [];
  const quad = (a, b2, c, d2) => { idx.push(a, b2, c, a, c, d2); };
  const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  // 6 个主面
  for (const s of [-1, 1]) {
    quad(...v.map(([y, z]) => vid(s, y, z, 0)));       // ±X
    quad(...v.map(([x, z]) => vid(x, s, z, 1)));       // ±Y
    quad(...v.map(([x, y]) => vid(x, y, s, 2)));       // ±Z
  }
  // 12 条棱
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    quad(vid(-1, x, y, 1), vid(1, x, y, 1), vid(1, x, y, 2), vid(-1, x, y, 2));
    quad(vid(x, -1, y, 0), vid(x, 1, y, 0), vid(x, 1, y, 2), vid(x, -1, y, 2));
    quad(vid(x, y, -1, 0), vid(x, y, 1, 0), vid(x, y, 1, 1), vid(x, y, -1, 1));
  }
  // 8 个角
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    idx.push(vid(x, y, z, 0), vid(x, y, z, 1), vid(x, y, z, 2));
  }
  orientFrom(pos, idx);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/* ---------------- 圆角盒 ---------------- */
export function roundedBox(w, h, d, round = 0.03) {
  const r = Math.min(round, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const g = new T.BoxGeometry(w, h, d, 3, 3, 3);
  const p = g.attributes.position, n = g.attributes.normal;
  const cx = w / 2, cy = h / 2, cz = d / 2;
  const dir = new T.Vector3();
  const clampAxis = (val, half) => {
    const mag = Math.abs(val), sg = Math.sign(val) || 1;
    return mag > half - 1e-5 ? sg * half : sg * (half - r);
  };
  for (let i = 0; i < p.count; i++) {
    const px = clampAxis(p.getX(i), cx), py = clampAxis(p.getY(i), cy), pz = clampAxis(p.getZ(i), cz);
    const ix = clamp(px, -(cx - r), cx - r), iy = clamp(py, -(cy - r), cy - r), iz = clamp(pz, -(cz - r), cz - r);
    dir.set(px - ix, py - iy, pz - iz);
    if (dir.lengthSq() > 1e-10) {
      dir.normalize();
      const face = (Math.abs(px) > cx - 1e-5 ? 1 : 0) + (Math.abs(py) > cy - 1e-5 ? 1 : 0) + (Math.abs(pz) > cz - 1e-5 ? 1 : 0);
      if (face >= 2) {
        p.setXYZ(i, ix + dir.x * r, iy + dir.y * r, iz + dir.z * r);
        n.setXYZ(i, dir.x, dir.y, dir.z);
      }
    }
  }
  return g;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ---------------- 软盒（收腰 + 布褶 + 焊接） ---------------- */
export function softBox(w, h, d, round = 0.03, fold = 0.004) {
  const g = roundedBox(w, h, d, round);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = y / h + 0.5;
    const waist = 0.88 + 0.12 * Math.sin(t * Math.PI * 0.65);
    const ripple = fold * Math.sin(t * 17 + x * 28) * Math.sin(t * Math.PI);
    p.setXYZ(i, x * waist, y, z * (0.96 + 0.04 * Math.sin(t * Math.PI)) + Math.sign(z) * ripple);
  }
  return weldNormals(g);
}

/* ---------------- 闭合椭圆放样 ---------------- */
export function loft(o = {}) {
  const {
    len = 1, w0 = 1, w1 = 0.8, d0 = 1, d1 = 0.8,
    rings = 10, sides = 14, fold = 0.02, bulge = 0.08,
    dir = -1, cap = true,
  } = o;
  const pos = [], idx = [], uv = [];
  for (let ring = 0; ring < rings; ring++) {
    const t = ring / (rings - 1);
    const w = (w0 + (w1 - w0) * t) * 0.5 + bulge * Math.sin(t * Math.PI) * (w0 * 0.5);
    const d = (d0 + (d1 - d0) * t) * 0.5 + bulge * Math.sin(t * Math.PI) * (d0 * 0.5);
    const ripple = fold * Math.sin(t * Math.PI * 5) * Math.sin(t * Math.PI);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const fw = ripple * (0.6 + 0.4 * Math.cos(a * 3));
      pos.push(Math.cos(a) * (w + fw), dir * t * len, Math.sin(a) * (d + fw));
      uv.push(s / sides, t);
      if (ring < rings - 1 && s < sides) {
        const a0 = ring * (sides + 1) + s, b0 = a0 + 1, c0 = a0 + sides + 1, d1i = c0 + 1;
        idx.push(a0, b0, c0, b0, d1i, c0);
      }
    }
  }
  if (cap) {
    for (const ring of [0, rings - 1]) {
      const base = pos.length / 3;
      const t = ring / (rings - 1);
      pos.push(0, dir * t * len, 0); uv.push(0.5, t);
      for (let s = 0; s < sides; s++) {
        const off = (ring * (sides + 1) + s) * 3;
        pos.push(pos[off], pos[off + 1], pos[off + 2]); uv.push(0, 0);
      }
      for (let s = 0; s < sides; s++) {
        const a0 = base + 1 + s, b0 = base + 1 + ((s + 1) % sides);
        if (ring === 0) idx.push(base, b0, a0); else idx.push(base, a0, b0);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------------- 曲面甲片（带厚度，贴柱面） ---------------- */
export function plate(o = {}) {
  const { w = 1, h = 1, t = 0.06, arc = 0.8, segX = 12, segY = 8, lift = 0, taper = 0.1 } = o;
  const R = arc > 1e-4 ? w / arc : 1e6;
  const pos = [], idx = [];
  const grid = (side) => {
    const base = pos.length / 3;
    for (let j = 0; j <= segY; j++) {
      const v = j / segY, y = (v - 0.5) * h;
      for (let i = 0; i <= segX; i++) {
        const u = i / segX, a = (u - 0.5) * arc;
        const rad = R + side * t * 0.5;
        const shrink = 1 - taper * Math.pow(Math.abs(2 * v - 1), 3);
        pos.push(Math.sin(a) * shrink * rad, y, Math.cos(a) * shrink * rad - R + lift);
      }
    }
    for (let j = 0; j < segY; j++) for (let i = 0; i < segX; i++) {
      const a = base + j * (segX + 1) + i, b = a + 1, c = a + segX + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    return base;
  };
  const outer = grid(1);
  const outerTris = idx.length / 3;
  const inner = grid(-1);
  const innerTris = idx.length / 3;
  const oi = (i, j) => outer + j * (segX + 1) + i;
  const ii = (i, j) => inner + j * (segX + 1) + i;
  for (let i = 0; i < segX; i++) {   // 下缘 / 上缘
    idx.push(oi(i, 0), ii(i, 0), oi(i, 0) + 1, oi(i, 0) + 1, ii(i, 0), ii(i, 0) + 1);
    idx.push(oi(i, segY), oi(i, segY) + 1, ii(i, segY), oi(i, segY) + 1, ii(i, segY) + 1, ii(i, segY));
  }
  for (let j = 0; j < segY; j++) {   // 左缘 / 右缘
    idx.push(oi(0, j), oi(0, j + 1), ii(0, j), oi(0, j + 1), ii(0, j + 1), ii(0, j));
    idx.push(oi(segX, j), ii(segX, j), oi(segX, j + 1), oi(segX, j + 1), ii(segX, j), ii(segX, j + 1));
  }
  // 外侧朝外、内侧朝内（柱心在 z = -R）
  flipByRef(pos, idx, 0, outerTris, [0, 0, -R], 1);
  flipByRef(pos, idx, outerTris, innerTris, [0, 0, -R], -1);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

function flipByRef(p, id, from, to, ref, sign) {
  for (let i = from; i < to; i++) {
    const a = id[i * 3], b = id[i * 3 + 1], c = id[i * 3 + 2];
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (ax + p[b * 3] + p[c * 3]) / 3 - ref[0];
    const my = (ay + p[b * 3 + 1] + p[c * 3 + 1]) / 3 - ref[1];
    const mz = (az + p[b * 3 + 2] + p[c * 3 + 2]) / 3 - ref[2];
    if ((nx * mx + ny * my + nz * mz) * sign < 0) { id[i * 3] = c; id[i * 3 + 2] = b; }
  }
}

/* ---------------- 球面壳（带厚度） ---------------- */
export function domeShell(o = {}) {
  const { r = 1, w = 1.2, h = 1.2, t = 0.08, segX = 14, segY = 10, cap = true } = o;
  const pos = [], idx = [];
  // 极角范围：以 +Z 为中心，横向 ±(w/2r)，纵向 ±(h/2r)
  const spanX = Math.min(w / 2 / r, 1.35), spanY = Math.min(h / 2 / r, 1.35);
  const dirOf = (u, v) => {
    const az = (u - 0.5) * 2 * spanX, el = (v - 0.5) * 2 * spanY;
    const ce = Math.cos(el);
    return [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce];
  };
  const make = (side) => {
    const base = pos.length / 3;
    const rad = r + side * t * 0.5;
    for (let j = 0; j <= segY; j++) for (let i = 0; i <= segX; i++) {
      const d = dirOf(i / segX, j / segY);
      // 边缘略微向内收，壳看起来是"扣"上去的
      const edge = cap ? 1 - 0.06 * Math.pow(Math.max(Math.abs(2 * i / segX - 1), Math.abs(2 * j / segY - 1)), 4) : 1;
      pos.push(d[0] * rad * edge, d[1] * rad * edge, d[2] * rad * edge);
    }
    for (let j = 0; j < segY; j++) for (let i = 0; i < segX; i++) {
      const a = base + j * (segX + 1) + i, b = a + 1, c = a + segX + 1, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    return base;
  };
  const ob = make(1), ib = make(-1);
  const oi = (i, j) => ob + j * (segX + 1) + i;
  const ii2 = (i, j) => ib + j * (segX + 1) + i;
  for (let i = 0; i < segX; i++) {
    idx.push(oi(i, 0), oi(i, 0) + 1, ii2(i, 0), oi(i, 0) + 1, ii2(i, 0) + 1, ii2(i, 0));
    idx.push(oi(i, segY), ii2(i, segY), oi(i, segY) + 1, oi(i, segY) + 1, ii2(i, segY), ii2(i, segY) + 1);
  }
  for (let j = 0; j < segY; j++) {
    idx.push(oi(0, j), ii2(0, j), oi(0, j + 1), oi(0, j + 1), ii2(0, j), ii2(0, j + 1));
    idx.push(oi(segX, j), oi(segX, j + 1), ii2(segX, j), oi(segX, j + 1), ii2(segX, j + 1), ii2(segX, j));
  }
  // 朝外修正（相对球心）
  const tri = idx.length / 3, half = segX * segY * 2;
  for (let i = 0; i < tri; i++) {
    const a = idx[i * 3], b = idx[i * 3 + 1], c = idx[i * 3 + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
    const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (ax + pos[b * 3] + pos[c * 3]) / 3, my = (ay + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3, mz = (az + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
    const dot = nx * mx + ny * my + nz * mz;
    const want = i < half ? 1 : -1;
    if (dot * want < 0) { idx[i * 3] = c; idx[i * 3 + 2] = b; }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/* ---------------- 棱锥（倒刺/冠刺） ---------------- */
export function spike(o = {}) {
  const { len = 1, r0 = 0.2, r1 = 0.02, sides = 5, bend = 0, twist = 0.3, seg = 3, up = false } = o;
  const pos = [], idx = [];
  const rings = seg + 1;
  const sy = up ? 1 : -1;
  for (let j = 0; j < rings; j++) {
    const t = j / (seg ? seg : 1);
    const rad = r0 + (r1 - r0) * t;
    const cx = bend * t * t;
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2 + twist * t;
      pos.push(cx + Math.cos(a) * rad, sy * t * len, Math.sin(a) * rad);
      if (j < rings - 1 && s < sides) {
        const a0 = j * (sides + 1) + s, b0 = a0 + 1, c0 = a0 + sides + 1, d0 = c0 + 1;
        if (up) idx.push(a0, c0, b0, b0, c0, d0); else idx.push(a0, b0, c0, b0, d0, c0);
      }
    }
  }
  // 底封口
  const base = pos.length / 3;
  pos.push(0, 0, 0);
  for (let s = 0; s < sides; s++) {
    if (up) idx.push(base, s + 1, s); else idx.push(base, s, s + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/* ---------------- 竖向布条（双面，带褶皱） ---------------- */
export function ribbon(o = {}) {
  const { len = 1, w = 0.4, segY = 8, segX = 3, fold = 0.05, sway = 0, taper = 0.75, thick = 0.02 } = o;
  const pos = [], idx = [];
  const sheet = (off) => {
    const base = pos.length / 3;
    for (let j = 0; j <= segY; j++) {
      const v = j / segY, y = -v * len;
      const halfW = w * 0.5 * (1 - (1 - taper) * v);
      for (let i = 0; i <= segX; i++) {
        const u = i / segX;
        const z = off + Math.sin(v * Math.PI * 3 + u * 1.2) * fold * (0.3 + v) + sway * v * v;
        pos.push((u - 0.5) * 2 * halfW, y, z);
      }
      for (let i = 0; i < segX; i++) {
        if (j === 0) continue;
        const a = base + j * (segX + 1) + i, b = a + 1, c = a - (segX + 1), d = c + 1;
        if (off > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
    }
    return base;
  };
  const front = sheet(thick * 0.5);
  const back = sheet(-thick * 0.5);
  // 左右与底缘封口
  for (const edge of [0, segX]) {
    for (let j = 0; j < segY; j++) {
      const a = front + j * (segX + 1) + edge, b = a + (segX + 1);
      const c = back + j * (segX + 1) + edge, d = c + (segX + 1);
      if (edge === 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/* ---------------- 合并几何 ---------------- */
export function mergeParts(parts) {
  let vc = 0, ic = 0;
  for (const p of parts) {
    const pa = p.geo.attributes.position;
    vc += pa.count;
    ic += p.geo.index ? p.geo.index.count : pa.count;
  }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), col = new Float32Array(vc * 3);
  const idx = new Uint32Array(ic);
  let vo = 0, io = 0;
  const v = new T.Vector3(), nm = new T.Matrix3(), q = new T.Quaternion(), sc = new T.Vector3();
  for (const p of parts) {
    const g = p.geo, pa = g.attributes.position, na = g.attributes.normal;
    const e = new T.Euler();
    if (p.rot) e.set(p.rot[0], p.rot[1], p.rot[2]);
    q.setFromEuler(e);
    const s = p.scale === undefined ? 1 : p.scale;
    sc.set(Array.isArray(s) ? s[0] : s, Array.isArray(s) ? s[1] : s, Array.isArray(s) ? s[2] : s);
    const m = new T.Matrix4().compose(new T.Vector3(p.pos ? p.pos[0] : 0, p.pos ? p.pos[1] : 0, p.pos ? p.pos[2] : 0), q, sc);
    nm.getNormalMatrix(m);
    const c = p.color || [1, 1, 1];
    for (let i = 0; i < pa.count; i++) {
      v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(m);
      pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
      if (na) {
        v.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(nm);
        if (v.lengthSq() > 1e-12) v.normalize();
        nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      }
      col[(vo + i) * 3] = c[0]; col[(vo + i) * 3 + 1] = c[1]; col[(vo + i) * 3 + 2] = c[2];
    }
    if (g.index) { for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo; }
    else { for (let i = 0; i < pa.count; i++) idx[io++] = vo + i; }
    vo += pa.count;
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  out.setAttribute('color', new T.BufferAttribute(col, 3));
  out.setIndex(new T.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/* ---------------- 骨架：按关节装配并按材质合批 ---------------- */
export class TitanRig {
  constructor() {
    this.root = new T.Group();
    this.joints = {};
    this.parts = [];
    this.tris = 0;
  }
  joint(name, parent, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    g.position.set(x, y, z);
    (parent ? this.joints[parent] : this.root).add(g);
    this.joints[name] = g;
    return g;
  }
  add(slot, joint, geo, o = {}) {
    this.parts.push({ slot, joint, geo, pos: o.pos, rot: o.rot, scale: o.scale, color: o.color });
    const pa = geo.attributes.position;
    this.tris += (geo.index ? geo.index.count : pa.count) / 3;
    return this;
  }
  build(materials, palette) {
    const groups = new Map();
    for (const p of this.parts) {
      const key = p.joint + '|' + p.slot;
      let grp = groups.get(key);
      if (!grp) { grp = { joint: p.joint, slot: p.slot, list: [] }; groups.set(key, grp); }
      grp.list.push({ geo: p.geo, pos: p.pos, rot: p.rot, scale: p.scale, color: p.color || palette[p.slot] || [1, 1, 1] });
    }
    for (const grp of groups.values()) {
      const mesh = new T.Mesh(mergeParts(grp.list), materials[grp.slot]);
      mesh.castShadow = grp.slot !== 'glow';
      mesh.receiveShadow = grp.slot === 'armor' || grp.slot === 'cloth';
      mesh.name = `titan-${grp.joint}-${grp.slot}`;
      this.joints[grp.joint].add(mesh);
    }
    return this;
  }
}
