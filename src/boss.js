// Boss 战：两位泰坦（行走的太阳 Hyperion / 吞光之月 Nyx）共用一套技能
// 技能组与数值参照 Small Magic 的 Hyperion（The Sun That Walks）Boss 战：
//   shot 追光弹 · great 巨光弹 · pillar 光柱 · vermilion 朱红连弹 · cleave 斩击
//   shrine 圣龛 · blast 爆发 · sun 太阳光束 · gaze 凝视 · nova 新星 · spear 长枪
// 模型与特效全部用代码生成，不加载任何外部资源。
import * as THREE from '../vendor/three.module.js';
import { heightAt, WATER_LEVEL } from './terrain.js';
import { sfx } from './audio.js';
import { TitanRig, beveledBox, softBox, loft, plate, domeShell, spike, ribbon } from './bossmesh.js';

const V3 = THREE.Vector3;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;

/* ---------------- 数值表（伤害按难度系数 his 缩放） ---------------- */
const NUM = {
  health: 900,
  shot: 2, great: 45, pillar: 12, vermilion: 4, cleave: 20, shrine: 20,
  blast: [90, 30, 16],        // [贴身, 边缘, 半径]
  sun: [70, 1.4, 3.6],        // [伤害, 光束半宽, 持续秒]
  gaze: [10, 20], gazeSlows: 0.45,
  inNova: 0.5,                // 新星期间 Boss 伤害减半
  spear: [10, 40],            // [溅射, 直击]
  spearIn: [5, 25],
};
const LEVELS = {
  easy: { his: 0.25, yours: 2.0 },
  normal: { his: 0.45, yours: 1.5 },
  hard: { his: 0.8, yours: 1.0 },
};
const DASH = { most: 6, fill: 2.2 };

const DEFS = [
  {
    key: 'hyperion', name: 'Hyperion', kicker: '行走的太阳 · The Sun That Walks',
    core: 0xffb347, hot: 0xffc46b, armor: 0x9c5c22, trim: 0xe8b45a, steel: 0xa89272, cloth: 0x7a2a1a,
    beam: 0xffd27a, ground: 0xff8a2a,
  },
  {
    key: 'nyx', name: 'Nyx', kicker: '吞光之月 · The Moon That Devours',
    core: 0x8f7dff, hot: 0xb9a8ff, armor: 0x39406e, trim: 0x9fb0e8, steel: 0x7c8398, cloth: 0x2e2154,
    beam: 0xb9c4ff, ground: 0x6a5cff,
  },
];

/* =========================================================
   粒子
   ========================================================= */
function createSparks(scene, max = 1400) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3);
  const alpha = new Float32Array(max), size = new Float32Array(max);
  const vel = new Float32Array(max * 3), life = new Float32Array(max), lifeMax = new Float32Array(max), grav = new Float32Array(max);
  let cursor = 0;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aAlpha; attribute float aSize; attribute vec3 aColor;
      varying float vA; varying vec3 vC;
      void main(){ vA = aAlpha; vC = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize / max(-mv.z, 0.6) * 30.0;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; varying vec3 vC;
      void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vC, smoothstep(0.5, 0.0, d) * vA); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = 'boss-sparks';
  scene.add(points);
  const tmpC = new THREE.Color();
  function emit(x, y, z, vx, vy, vz, s, lifeS, color, g = 1.2) {
    const i = cursor % max; cursor++;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    life[i] = lifeS; lifeMax[i] = lifeS; size[i] = s; grav[i] = g;
    tmpC.set(color);
    col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b;
    alpha[i] = 1;
  }
  function burst(p, count, color, power = 1, spread = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, b = (Math.random() - 0.2) * Math.PI;
      const sp = (1.6 + Math.random() * 4.2) * power;
      emit(p.x + (Math.random() - 0.5) * spread, p.y + (Math.random() - 0.5) * spread * 0.6, p.z + (Math.random() - 0.5) * spread,
        Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp + 1.4, Math.sin(a) * Math.cos(b) * sp,
        (0.28 + Math.random() * 0.5) * power, 0.35 + Math.random() * 0.5, color, 1.4);
    }
  }
  function update(dt) {
    for (let i = 0; i < max; i++) {
      if (life[i] > 0) {
        life[i] -= dt;
        vel[i * 3 + 1] -= grav[i] * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        alpha[i] = Math.max(0, life[i] / lifeMax[i]);
        alpha[i] *= alpha[i];
      } else alpha[i] = 0;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
    geo.attributes.aColor.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
  }
  return { emit, burst, update };
}

/* =========================================================
   Boss 模型：纯代码拼出来的泰坦（约 11m 高，scl 1.8 → 19m）
   几何算法移植自《真实CS》的自研引擎：
     beveledBox 倒角盒 / roundedBox 圆角盒 / softBox 软盒 /
     loft 闭合椭圆放样 / plate 曲面甲片 / domeShell 球壳 /
     spike 棱锥 / ribbon 布条 + 按关节×材质合批
   ========================================================= */
function whiteColor(geo) {
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3).fill(1);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

function buildTitan(def) {
  const g = new THREE.Group();
  const mats = {
    armor: new THREE.MeshStandardMaterial({ color: def.armor, roughness: 0.47, metalness: 0.09, vertexColors: true, emissive: def.core, emissiveIntensity: 0.10 }),
    trim: new THREE.MeshStandardMaterial({ color: def.trim, roughness: 0.38, metalness: 0.18, vertexColors: true, emissive: def.trim, emissiveIntensity: 0.10 }),
    steel: new THREE.MeshStandardMaterial({ color: def.steel || 0x77675a, roughness: 0.54, metalness: 0.12, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.02 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x0d0703, emissive: def.core, emissiveIntensity: 1.2, roughness: 0.36, vertexColors: true }),
    cloth: new THREE.MeshStandardMaterial({ color: def.cloth || 0x4a2320, roughness: 0.96, metalness: 0.0, vertexColors: true, side: THREE.DoubleSide }),
  };
  const hot = new THREE.MeshBasicMaterial({ color: def.hot, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });

  const TAU = Math.PI * 2;
  const C = (t) => [t, t, t];
  const W = (t) => [t * 1.06, t, t * 0.9];   // 暖色偏
  const R = new TitanRig();
  const body = R.joint('body');

  /* ================= 腿 ================= */
  const legs = [], knees = [], ankles = [];
  for (const sx of [-1, 1]) {
    const tag = sx < 0 ? 'L' : 'R';
    const hip = R.joint('hip' + tag, 'body', sx * 1.14, 4.1, 0);
    hip.rotation.z = sx * 0.05;          // 腿略外撇，站姿更稳（动画只动 rotation.x，不会覆盖）
    const knee = R.joint('knee' + tag, 'hip' + tag, 0, -1.85, 0);
    const ankle = R.joint('ankle' + tag, 'knee' + tag, 0, -1.63, 0);
    legs.push(hip); knees.push(knee); ankles.push(ankle);

    // 大腿：放样本体 + 三条甲缝
    R.add('armor', 'hip' + tag, loft({ len: 1.92, w0: 1.2, w1: 0.88, d0: 1.08, d1: 0.8, rings: 10, sides: 14, bulge: 0.07, fold: 0.022 }), { color: C(0.9) });
    for (let i = 0; i < 3; i++) {
      R.add('steel', 'hip' + tag, new THREE.TorusGeometry(0.44 - i * 0.03, 0.07, 5, 16), { pos: [0, -0.42 - i * 0.42, 0], rot: [Math.PI / 2, 0, 0], color: C(0.5) });
    }
    R.add('armor', 'hip' + tag, plate({ w: 1.66, h: 1.5, t: 0.12, arc: 1.4, segX: 12, segY: 9, taper: 0.18 }), { pos: [0, -0.74, 0.04], rot: [0.05, 0, 0], color: W(1.04) });
    R.add('armor', 'hip' + tag, plate({ w: 1.4, h: 1.2, t: 0.11, arc: 1.25, segX: 10, segY: 8 }), { pos: [sx * 0.56, -0.95, 0], rot: [0.1, sx * 1.3, 0], color: C(0.94) });
    R.add('steel', 'hip' + tag, plate({ w: 1.34, h: 1.1, t: 0.09, arc: 1.15, segX: 9, segY: 7 }), { pos: [0, -1.0, -0.12], rot: [0, Math.PI, 0], color: C(0.6) });
    // 大腿外侧三条横向甲带（读细节）
    for (let i = 0; i < 3; i++) {
      R.add('trim', 'hip' + tag, beveledBox(0.28, 0.11, 0.62, 0.04),
        { pos: [sx * 0.62, -0.5 - i * 0.42, 0.02], rot: [0, 0, sx * -0.16], color: C(0.92 + i * 0.05) });
    }
    // 髋部三层叠甲
    for (let i = 0; i < 3; i++) {
      R.add('armor', 'hip' + tag, plate({ w: 1.6 - i * 0.2, h: 0.52, t: 0.12, arc: 1.6, segX: 12, segY: 5, taper: 0.2 }),
        { pos: [sx * 0.12, 0.32 - i * 0.34, 0.06 + i * 0.012], rot: [0.14 + i * 0.04, sx * 0.24, 0], color: C(1.0 - i * 0.05) });
    }

    // 膝：硬边护盖（三层内收）+ 前刺 + 后盖
    R.add('armor', 'knee' + tag, plate({ w: 1.0, h: 0.86, t: 0.15, arc: 1.44, segX: 12, segY: 5, taper: 0.32 }), { pos: [0, 0.02, 0.2], rot: [0.1, 0, 0], color: C(1.0) });
    R.add('trim', 'knee' + tag, plate({ w: 0.82, h: 0.4, t: 0.12, arc: 1.3, segX: 11, segY: 3, taper: 0.3 }), { pos: [0, 0.3, 0.2], rot: [0.22, 0, 0], color: C(1.1) });
    R.add('steel', 'knee' + tag, beveledBox(0.44, 0.44, 0.36, 0.06), { pos: [0, -0.02, 0.3], color: C(0.62) });
    R.add('steel', 'knee' + tag, spike({ len: 0.6, r0: 0.16, r1: 0.03, sides: 5 }), { pos: [0, -0.04, 0.44], rot: [-Math.PI / 2, 0, 0], color: C(0.86) });
    R.add('armor', 'knee' + tag, domeShell({ r: 0.58, w: 1.02, h: 0.96, t: 0.08, segX: 12, segY: 8 }), { pos: [0, 0.1, -0.04], rot: [0, Math.PI, 0], color: C(0.76) });

    // 小腿：放样 + 护胫 + 三段甲 + 侧板 + 后板
    R.add('armor', 'knee' + tag, loft({ len: 1.66, w0: 0.92, w1: 0.58, d0: 0.86, d1: 0.56, rings: 9, sides: 12, bulge: 0.05, fold: 0.02 }), { color: C(0.82) });
    R.add('armor', 'knee' + tag, plate({ w: 1.5, h: 1.34, t: 0.13, arc: 1.45, segX: 12, segY: 9, taper: 0.24 }), { pos: [0, -0.66, 0.04], color: W(1.05) });
    for (let i = 0; i < 3; i++) {
      R.add('trim', 'knee' + tag, plate({ w: 1.32 - i * 0.18, h: 0.32, t: 0.1, arc: 1.4, segX: 10, segY: 3, taper: 0.2 }),
        { pos: [0, -0.24 - i * 0.24, 0.08], color: C(1.0 + i * 0.03) });
    }
    R.add('armor', 'knee' + tag, plate({ w: 1.2, h: 1.05, t: 0.1, arc: 1.2, segX: 9, segY: 7 }), { pos: [sx * 0.44, -0.62, 0], rot: [0, sx * 1.3, 0], color: C(0.92) });
    R.add('steel', 'knee' + tag, plate({ w: 1.1, h: 0.95, t: 0.09, arc: 1.1, segX: 9, segY: 6 }), { pos: [0, -0.68, -0.12], rot: [0, Math.PI, 0], color: C(0.6) });

    // 脚：脚掌 + 鞋底 + 三趾爪 + 后跟距 + 脚背板
    R.add('steel', 'ankle' + tag, beveledBox(1.06, 0.44, 1.5, 0.08), { pos: [0, -0.3, 0.24], color: C(0.84) });
    R.add('armor', 'ankle' + tag, beveledBox(1.18, 0.2, 1.64, 0.05), { pos: [0, -0.57, 0.26], color: C(0.7) });
    R.add('trim', 'ankle' + tag, domeShell({ r: 0.42, w: 0.82, h: 0.82, t: 0.08, segX: 10, segY: 7 }), { pos: [0, -0.02, 0.16], color: C(1.02) });
    for (const tx of [-0.34, 0, 0.34]) {
      R.add('armor', 'ankle' + tag, beveledBox(0.28, 0.26, 0.34, 0.05), { pos: [tx, -0.36, 0.88], color: C(0.92) });
      R.add('trim', 'ankle' + tag, spike({ len: 0.26, r0: 0.09, r1: 0.01, sides: 4 }), { pos: [tx, -0.32, 1.0], rot: [-Math.PI / 2, 0, 0], color: C(1.08) });
    }
    R.add('steel', 'ankle' + tag, spike({ len: 0.46, r0: 0.12, r1: 0.02, sides: 4 }), { pos: [0, -0.2, -0.5], rot: [Math.PI / 2, 0, 0], color: C(0.82) });
    R.add('armor', 'ankle' + tag, plate({ w: 0.82, h: 0.52, t: 0.07, arc: 1.1, segX: 8, segY: 4 }), { pos: [0, -0.08, 0.18], rot: [1.35, 0, 0], color: C(0.94) });
  }

  /* ================= 骨盆 / 腰 / 胸 ================= */
  R.add('steel', 'body', softBox(2.2, 1.0, 1.36, 0.24, 0.006), { pos: [0, 4.42, 0], color: C(0.84) });
  // 垂裙甲：围一圈，盖住骨盆与大腿之间的缝
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.52;
    R.add('armor', 'body', plate({ w: 0.82, h: 1.02, t: 0.1, arc: 0.95, segX: 9, segY: 6, taper: 0.34 }),
      { pos: [Math.sin(a) * 1.02, 4.3, Math.cos(a) * 0.78], rot: [0.03, a, -0.02], color: C(0.96 + (i % 2) * 0.05) });
    R.add('trim', 'body', beveledBox(0.7, 0.1, 0.1, 0.03), { pos: [Math.sin(a) * 1.02, 4.74, Math.cos(a) * 0.78], rot: [0, a, 0], color: C(1.05) });
  }
  for (let i = 0; i < 12; i++) {          // 腰带
    const a = (i / 12) * TAU;
    R.add('trim', 'body', beveledBox(0.34, 0.24, 0.16, 0.04),
      { pos: [Math.sin(a) * 1.16, 4.86, Math.cos(a) * 0.78], rot: [0, a, 0], color: C(0.9 + (i % 3) * 0.05) });
  }
  R.add('trim', 'body', domeShell({ r: 0.36, w: 0.82, h: 0.82, t: 0.1, segX: 12, segY: 8 }), { pos: [0, 4.84, 0.88], color: C(1.14) });
  R.add('glow', 'body', beveledBox(0.17, 0.17, 0.1, 0.03), { pos: [0, 4.84, 0.96], color: C(1) });
  for (let i = 0; i < 5; i++) {          // 腹甲
    R.add('armor', 'body', plate({ w: 1.28 - i * 0.06, h: 0.3, t: 0.08, arc: 1.5, segX: 10, segY: 3, taper: 0.15 }),
      { pos: [0, 5.1 + i * 0.25, 0.48 + i * 0.015], color: C(1.02 - i * 0.04) });
  }
  // 腰腹本体与胸腔
  R.add('steel', 'body', loft({ len: 1.15, w0: 1.12, w1: 1.34, d0: 0.84, d1: 0.94, rings: 8, sides: 16, dir: 1, bulge: 0.03, fold: 0.016 }), { pos: [0, 4.95, 0], color: C(0.94) });
  R.add('steel', 'body', loft({ len: 1.6, w0: 1.34, w1: 1.7, d0: 0.94, d1: 0.86, rings: 10, sides: 18, dir: 1, bulge: 0.04, fold: 0.012 }), { pos: [0, 6.05, 0], color: C(1.0) });
  for (const sx of [-1, 1]) {
    R.add('armor', 'body', plate({ w: 1.3, h: 1.35, t: 0.13, arc: 1.15, segX: 12, segY: 10, taper: 0.18 }), { pos: [sx * 0.62, 6.62, 0.4], rot: [0, sx * 0.42, sx * 0.07], color: W(1.02) });
    R.add('armor', 'body', plate({ w: 1.05, h: 0.5, t: 0.11, arc: 1.0, segX: 10, segY: 4 }), { pos: [sx * 0.6, 7.32, 0.34], rot: [0.35, sx * 0.45, sx * 0.05], color: C(1.06) });
    R.add('steel', 'body', plate({ w: 1.12, h: 1.1, t: 0.09, arc: 1.2, segX: 10, segY: 8 }), { pos: [sx * 0.55, 6.5, -0.3], rot: [0, Math.PI + sx * 0.3, 0], color: C(0.76) });
    R.add('trim', 'body', domeShell({ r: 0.5, w: 0.9, h: 0.9, t: 0.1, segX: 12, segY: 8 }), { pos: [sx * 0.8, 7.66, 0.0], color: C(1.0) });
    for (let i = 0; i < 3; i++) {        // 侧肋甲
      R.add('steel', 'body', plate({ w: 0.5, h: 0.34, t: 0.07, arc: 0.85, segX: 7, segY: 3 }),
        { pos: [sx * 1.28, 6.15 + i * 0.42, 0.1], rot: [0, sx * 1.45, 0], color: C(0.78) });
    }
  }
  // 胸骨：一条横向护胸板压在炉口上方
  R.add('trim', 'body', beveledBox(1.5, 0.2, 0.26, 0.05), { pos: [0, 7.5, 0.5], rot: [0.16, 0, 0], color: C(1.06) });
  // 甲缘铆钉
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      R.add('trim', 'body', new THREE.SphereGeometry(0.085, 8, 6), { pos: [sx * (0.5 + i * 0.16), 7.66 - i * 0.02, 0.4 - i * 0.03], color: C(1.04) });
    }
  }
  R.add('glow', 'body', spike({ len: 0.5, r0: 0.09, r1: 0.01, sides: 4, up: true }), { pos: [0, 7.5, 0.84], color: C(1) });
  for (let i = 0; i < 8; i++) {          // 脊刺
    const y = 7.36 - i * 0.3;
    R.add('trim', 'body', spike({ len: 0.58 + Math.sin(i * 0.6) * 0.2, r0: 0.13, r1: 0.02, sides: 5 }),
      { pos: [0, y, -0.6], rot: [2.05, 0, 0], color: C(0.94 + (i % 2) * 0.1) });
  }
  // 颈
  R.add('steel', 'body', loft({ len: 0.55, w0: 0.54, w1: 0.46, d0: 0.52, d1: 0.44, rings: 5, sides: 12, dir: 1, bulge: 0 }), { pos: [0, 7.62, 0], color: C(0.66) });
  R.add('trim', 'body', new THREE.TorusGeometry(0.52, 0.1, 6, 20), { pos: [0, 7.78, 0], rot: [Math.PI / 2 - 0.25, 0, 0], color: C(1.0) });
  for (let i = 0; i < 4; i++) {          // 护颈竖刺
    const a = (i / 4) * TAU + 0.4;
    R.add('trim', 'body', spike({ len: 0.34, r0: 0.07, r1: 0.01, sides: 4, up: true }),
      { pos: [Math.sin(a) * 0.5, 7.82, Math.cos(a) * 0.5], rot: [Math.cos(a) * 0.4, 0, -Math.sin(a) * 0.4], color: C(1.02) });
  }

  /* ================= 胸腔炉膛：竖长发光缝 + 横向格栅（替掉原来那块"金币盘"） ================= */
  const core = new THREE.Mesh(whiteColor(new THREE.SphereGeometry(0.42, 18, 14)), mats.glow);
  core.position.set(0, 6.35, 0.3);
  body.add(core);
  R.add('steel', 'body', beveledBox(0.96, 1.86, 0.32, 0.07), { pos: [0, 6.35, 0.3], color: C(0.34) });   // 炉膛凹底
  R.add('trim', 'body', beveledBox(1.14, 0.14, 0.24, 0.04), { pos: [0, 7.32, 0.46], color: C(1.08) });     // 炉口上沿
  R.add('trim', 'body', beveledBox(1.14, 0.14, 0.24, 0.04), { pos: [0, 5.4, 0.46], color: C(1.0) });       // 炉口下沿
  for (let i = 0; i < 5; i++) {         // 横向格栅，光从缝里透出来
    R.add('armor', 'body', beveledBox(0.9, 0.16, 0.28, 0.05), { pos: [0, 7.02 - i * 0.34, 0.5], rot: [0.08, 0, 0], color: C(0.92 + (i % 2) * 0.08) });
  }
  for (const sx of [-1, 1]) {           // 炉口两侧立板
    R.add('armor', 'body', beveledBox(0.16, 1.94, 0.34, 0.05), { pos: [sx * 0.56, 6.35, 0.42], color: C(0.84) });
  }

  /* ================= 肩与臂 ================= */
  const arms = [];
  for (const sx of [-1, 1]) {
    const tag = sx < 0 ? 'L' : 'R';
    const sh = R.joint('sh' + tag, 'body', sx * 2.12, 7.3, 0);
    const el = R.joint('el' + tag, 'sh' + tag, 0, -2.2, 0);
    const hand = R.joint('hand' + tag, 'el' + tag, 0, -1.74, 0);
    arms.push({ sh, el, hand, sx });

    // 肩窝：填掉大臂与肩甲的缝
    R.add('steel', 'sh' + tag, new THREE.SphereGeometry(0.44, 12, 9), { pos: [0, -0.04, 0], color: C(0.62) });
    // 肩甲：三层硬边楔块，逐层外张、逐层收窄——靠剪影和甲缘亮条读层次
    const shoulders = [
      { w: 1.52, h: 0.48, d: 1.58, y: 0.30, ox: 0.22, mat: 'armor', tone: 0.96 },
      { w: 1.26, h: 0.42, d: 1.34, y: 0.58, ox: 0.28, mat: 'trim', tone: 0.88 },
      { w: 1.02, h: 0.36, d: 1.12, y: 0.84, ox: 0.34, mat: 'armor', tone: 1.1 },
    ];
    for (const s of shoulders) {
      R.add(s.mat, 'sh' + tag, beveledBox(s.w, s.h, s.d, 0.09),
        { pos: [sx * s.ox, s.y, 0], rot: [0.26, sx * 0.08, sx * 0.2], color: C(s.tone) });
      // 甲缘：亮条压边，把三层分开
      R.add('trim', 'sh' + tag, beveledBox(s.w * 0.92, 0.1, s.d * 0.92, 0.04),
        { pos: [sx * s.ox, s.y - s.h * 0.55, 0], rot: [0.26, sx * 0.08, sx * 0.2], color: C(1.06) });
    }
    // 肩甲外侧一列短刺（撑出肩膀的宽度，但不做平板）
    for (let i = 0; i < 2; i++) {
      R.add('trim', 'sh' + tag, spike({ len: 0.62, r0: 0.13, r1: 0.02, sides: 5 }),
        { pos: [sx * 0.86, 0.42 + i * 0.34, 0], rot: [0, 0, sx * -1.15], color: C(1.0 + i * 0.06) });
    }
    R.add('trim', 'sh' + tag, new THREE.TorusGeometry(0.56, 0.08, 7, 22), { pos: [sx * 0.28, 0.14, 0], rot: [0.2, sx * 0.2, 0], color: C(1.02) });
    for (let i = 0; i < 3; i++) {
      const ang = -0.7 + i * 0.62;
      R.add('trim', 'sh' + tag, spike({ len: 1.0 - i * 0.16, r0: 0.15, r1: 0.02, sides: 5, up: true }),
        { pos: [sx * 1.02, 0.5, Math.sin(ang) * 0.62], rot: [ang * 0.55, 0, sx * -0.78], color: C(0.98 + (i % 2) * 0.1) });
    }

    // 上臂
    R.add('steel', 'sh' + tag, loft({ len: 2.05, w0: 1.0, w1: 0.84, d0: 0.94, d1: 0.8, rings: 9, sides: 14, bulge: 0.05, fold: 0.02 }), { color: C(0.66) });
    R.add('armor', 'sh' + tag, plate({ w: 1.36, h: 1.32, t: 0.12, arc: 1.4, segX: 11, segY: 8 }), { pos: [0, -0.92, 0.04], color: W(1.02) });
    R.add('armor', 'sh' + tag, plate({ w: 1.18, h: 1.02, t: 0.11, arc: 1.25, segX: 9, segY: 7 }), { pos: [sx * 0.44, -1.0, 0], rot: [0, sx * 1.3, 0], color: C(0.92) });
    R.add('steel', 'sh' + tag, plate({ w: 1.12, h: 0.95, t: 0.09, arc: 1.15, segX: 9, segY: 6 }), { pos: [0, -1.04, -0.14], rot: [0, Math.PI, 0], color: C(0.58) });
    R.add('trim', 'sh' + tag, new THREE.TorusGeometry(0.4, 0.07, 6, 18), { pos: [0, -1.74, 0], rot: [Math.PI / 2, 0, 0], color: C(0.95) });

    // 肘
    R.add('trim', 'el' + tag, domeShell({ r: 0.46, w: 0.82, h: 0.82, t: 0.09, segX: 11, segY: 8 }), { pos: [0, 0, 0.04], color: C(1.02) });
    R.add('steel', 'el' + tag, spike({ len: 0.62, r0: 0.15, r1: 0.02, sides: 5 }), { pos: [0, 0.02, -0.4], rot: [Math.PI / 2 - 0.35, 0, 0], color: C(0.88) });

    // 前臂 + 护手三层
    R.add('steel', 'el' + tag, loft({ len: 1.72, w0: 0.86, w1: 0.66, d0: 0.82, d1: 0.64, rings: 9, sides: 12, bulge: 0.05, fold: 0.02 }), { color: C(0.62) });
    for (let i = 0; i < 3; i++) {
      R.add('armor', 'el' + tag, plate({ w: 1.28 - i * 0.1, h: 0.46, t: 0.12, arc: 1.5, segX: 10, segY: 4, taper: 0.2 }),
        { pos: [0, -0.34 - i * 0.42, 0.06], color: C(1.04 - i * 0.04) });
    }
    R.add('armor', 'el' + tag, plate({ w: 1.1, h: 1.22, t: 0.1, arc: 1.15, segX: 9, segY: 7 }), { pos: [sx * 0.4, -0.82, 0], rot: [0, sx * 1.3, 0], color: C(0.92) });
    R.add('trim', 'el' + tag, new THREE.TorusGeometry(0.42, 0.07, 6, 18), { pos: [0, -1.74, 0], rot: [Math.PI / 2, 0, 0], color: C(1.04) });

    // 手：掌 + 护指 + 四指两节 + 拇指 + 指节刺
    R.add('steel', 'hand' + tag, beveledBox(0.62, 0.8, 0.5, 0.08), { pos: [0, -0.3, 0], color: C(0.7) });
    R.add('armor', 'hand' + tag, plate({ w: 0.72, h: 0.56, t: 0.08, arc: 1.1, segX: 8, segY: 4 }), { pos: [0, -0.2, -0.02], rot: [0, Math.PI, 0], color: C(1.0) });
    for (let i = 0; i < 4; i++) {
      const fx = (i - 1.5) * 0.15;
      R.add('steel', 'hand' + tag, beveledBox(0.13, 0.34, 0.15, 0.03), { pos: [fx, -0.8, 0.02], rot: [0.3, 0, 0], color: C(0.8) });
      R.add('steel', 'hand' + tag, beveledBox(0.11, 0.26, 0.13, 0.03), { pos: [fx, -1.02, 0.12], rot: [0.75, 0, 0], color: C(0.74) });
      R.add('trim', 'hand' + tag, spike({ len: 0.17, r0: 0.055, r1: 0.005, sides: 4 }), { pos: [fx, -1.14, 0.2], rot: [0.75, 0, 0], color: C(1.08) });
    }
    R.add('steel', 'hand' + tag, beveledBox(0.17, 0.32, 0.19, 0.03), { pos: [-sx * 0.27, -0.58, 0.17], rot: [0.32, 0, sx * 0.72], color: C(0.82) });
  }

  /* ================= 头 ================= */
  const head = R.joint('head', 'body', 0, 8.72, 0.1);
  R.add('steel', 'head', softBox(1.18, 1.02, 1.02, 0.28, 0.004), { pos: [0, 0, 0], color: C(0.7) });
  // 头盔只盖头顶与后脑，正面留给脸
  R.add('armor', 'head', domeShell({ r: 0.78, w: 1.44, h: 1.0, t: 0.12, segX: 16, segY: 10 }), { pos: [0, 0.24, -0.06], rot: [1.32, 0, 0], color: W(1.0) });
  R.add('armor', 'head', domeShell({ r: 0.76, w: 1.24, h: 1.02, t: 0.1, segX: 14, segY: 10 }), { pos: [0, 0.02, -0.14], rot: [0.24, Math.PI, 0], color: C(0.84) });
  // 眉脊 / 暗面 / 眼缝 / 下颚
  R.add('trim', 'head', beveledBox(1.2, 0.15, 0.36, 0.05), { pos: [0, 0.32, 0.4], rot: [-0.22, 0, 0], color: C(1.06) });
  R.add('steel', 'head', beveledBox(0.98, 0.44, 0.12, 0.04), { pos: [0, 0.02, 0.44], color: C(0.42) });
  const visor = new THREE.Mesh(whiteColor(new THREE.BoxGeometry(0.82, 0.11, 0.09)), mats.glow);
  visor.position.set(0, 0.1, 0.52);
  head.add(visor);
  R.add('trim', 'head', beveledBox(0.12, 0.5, 0.14, 0.03), { pos: [0, 0.02, 0.47], color: C(0.9) });
  R.add('armor', 'head', beveledBox(0.9, 0.4, 0.54, 0.07), { pos: [0, -0.38, 0.26], color: C(0.88) });
  for (const sx of [-1, 1]) {
    R.add('armor', 'head', plate({ w: 0.5, h: 0.8, t: 0.08, arc: 1.35, segX: 8, segY: 6 }), { pos: [sx * 0.5, -0.04, 0.24], rot: [0, sx * 0.95, 0], color: C(0.96) });  // 颊甲
    R.add('trim', 'head', spike({ len: 0.32, r0: 0.07, r1: 0.01, sides: 4 }), { pos: [sx * 0.3, -0.54, 0.34], rot: [0.6, 0, sx * 0.3], color: C(1.05) });   // 獠牙
    R.add('trim', 'head', spike({ len: 0.4, r0: 0.08, r1: 0.01, sides: 4, up: true }), { pos: [sx * 0.5, 0.44, 0.1], rot: [0.34, 0, sx * -0.5], color: C(1.0) });
  }
  R.add('trim', 'head', new THREE.TorusGeometry(0.6, 0.08, 6, 26), { pos: [0, 0.5, 0.02], rot: [Math.PI / 2 + 0.12, 0, 0], color: C(1.02) });  // 冠座
  for (let i = 0; i < 16; i++) {         // 冠刺一圈
    const a = (i / 16) * TAU;
    const len = 0.5 + 0.42 * Math.abs(Math.sin(a * 1.5)) + (Math.cos(a) > 0.4 ? 0.24 : 0);
    R.add('trim', 'head', spike({ len, r0: 0.11, r1: 0.01, sides: 5, up: true }),
      { pos: [Math.sin(a) * 0.58, 0.5, Math.cos(a) * 0.58], rot: [Math.cos(a) * 0.42, 0, -Math.sin(a) * 0.42], color: C(0.92 + (i % 3) * 0.06) });
  }
  for (let i = 0; i < 3; i++) {          // 额前高冠
    R.add('trim', 'head', spike({ len: 1.0 - i * 0.16, r0: 0.1, r1: 0.01, sides: 4, up: true }),
      { pos: [(i - 1) * 0.2, 0.66, 0.4], rot: [-0.5, 0, 0], color: C(1.12) });
  }
  // 侧角：从两侧向前上扫出，把头部剪影撑开（不然头就是一个小方块）
  for (const sx of [-1, 1]) {
    R.add('armor', 'head', beveledBox(0.3, 0.36, 0.52, 0.06), { pos: [sx * 0.54, 0.16, 0.08], rot: [0.12, 0, sx * 0.34], color: C(0.92) });
    R.add('trim', 'head', spike({ len: 1.2, r0: 0.16, r1: 0.02, sides: 6, bend: -sx * 0.32, up: true }),
      { pos: [sx * 0.62, 0.14, 0.08], rot: [0.34, 0, sx * -0.8], color: C(1.06) });
    R.add('trim', 'head', spike({ len: 0.5, r0: 0.07, r1: 0.01, sides: 4 }), { pos: [sx * 0.44, -0.46, 0.36], rot: [0.9, 0, sx * 0.4], color: C(1.0) });  // 下颚角
  }
  head.scale.setScalar(1.3);

  /* ================= 背光轮 ================= */
  const halo = R.joint('halo', 'body', 0, 7.6, -1.5);
  const ring1 = new THREE.Mesh(whiteColor(new THREE.TorusGeometry(2.2, 0.1, 8, 56)), mats.glow);
  halo.add(ring1);
  const ring2 = new THREE.Mesh(whiteColor(new THREE.TorusGeometry(2.8, 0.06, 6, 56)), mats.trim);
  ring2.rotation.x = 0.35;
  halo.add(ring2);
  R.add('trim', 'halo', new THREE.TorusGeometry(1.35, 0.08, 6, 36), { pos: [0, 0, 0.06], color: C(0.9) });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    R.add('glow', 'halo', spike({ len: 1.0, r0: 0.1, r1: 0.01, sides: 4, up: true }),
      { pos: [Math.cos(a) * 2.55, Math.sin(a) * 2.55, 0], rot: [0, 0, a - Math.PI / 2], color: C(1) });
  }

  /* ================= 布料 ================= */
  R.add('cloth', 'body', ribbon({ len: 2.1, w: 0.86, segY: 9, segX: 3, fold: 0.07, taper: 0.8 }), { pos: [0, 4.9, 0.72], rot: [0.04, 0, 0], color: C(1.2) });
  for (const sx of [-1, 1]) {
    R.add('cloth', 'body', ribbon({ len: 1.6, w: 0.4, segY: 8, segX: 2, fold: 0.06, taper: 0.7 }), { pos: [sx * 0.88, 4.78, 0.42], rot: [0.02, 0, sx * 0.1], color: C(0.86) });
    R.add('cloth', 'body', ribbon({ len: 1.45, w: 0.36, segY: 7, segX: 2, fold: 0.05, taper: 0.7 }), { pos: [sx * 0.66, 4.8, -0.5], rot: [0, 0, sx * 0.08], color: C(0.8) });
  }
  const cloak = R.joint('cloak', 'body', 0, 7.05, -0.75);
  R.add('cloth', 'cloak', ribbon({ len: 2.75, w: 1.3, segY: 11, segX: 5, fold: 0.12, taper: 0.9, sway: -0.2 }), { rot: [0.12, 0, 0], color: C(1.15) });
  R.add('cloth', 'cloak', ribbon({ len: 2.3, w: 0.42, segY: 9, segX: 2, fold: 0.09, taper: 0.7, sway: -0.14 }), { pos: [0.42, 0.06, 0.02], color: C(0.95) });
  R.add('cloth', 'cloak', ribbon({ len: 2.3, w: 0.42, segY: 9, segX: 2, fold: 0.09, taper: 0.7, sway: -0.14 }), { pos: [-0.42, 0.06, 0.02], color: C(0.95) });

  /* ================= 合批 ================= */
  R.build(mats, { armor: [1, 1, 1], trim: [1, 1, 1], steel: [1, 1, 1], glow: [1, 1, 1], cloth: [1, 1, 1] });
  g.add(R.root);

  // 日核光晕（加色球，会呼吸）
  const coreHalo = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), hot);
  coreHalo.position.set(0, 6.35, 0.34);
  coreHalo.scale.set(1, 1, 0.55);
  body.add(coreHalo);

  // 环绕碎片：只围着冠冕光环飞的一圈小碎屑（原来撒得太开，远看像金色纸屑满天飘）
  const shards = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Mesh(whiteColor(new THREE.OctahedronGeometry(0.20, 0)), mats.trim);
    g.add(s);
    shards.push({ m: s, a: (i / 6) * TAU, r: 2.55 + (i % 2) * 0.22, y: 6.9 + (i % 3) * 0.34, sp: 0.5 + (i % 3) * 0.18 });
  }
  // 脚下日冕圈
  const aura = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.0, 48), new THREE.MeshBasicMaterial({ color: def.ground, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, depthTest: false }));
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.12;
  aura.renderOrder = 985;
  g.add(aura);

  return {
    group: g, body, legs, arms, head, visor, core, coreHalo, halo, ring1, ring2, shards, aura,
    mats: { armor: mats.armor, trim: mats.trim, glow: mats.glow, hot },
    torso: body, knees, ankles, cloak, rig: R,
  };
}
/* =========================================================
   主模块
   ========================================================= */
export function createBosses({ scene, player, camera, camCtrl, combat }) {
  const root = new THREE.Group();
  root.name = 'bosses';
  scene.add(root);
  const sparks = createSparks(scene, 1400);

  let level = 'normal';
  try { level = new URLSearchParams(location.search).get('level') || localStorage.getItem('yishijie.boss.level') || 'normal'; } catch { /* ignore */ }
  if (!LEVELS[level]) level = 'normal';
  const HIS = () => LEVELS[level].his;

  /* ---------- 地面预警贴花 ---------- */
  const telePool = [];
  const ringGeo = new THREE.RingGeometry(0.93, 1.0, 56);
  const discGeo = new THREE.CircleGeometry(1, 48);
  for (let i = 0; i < 28; i++) {
    const mk = (geo) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 991;
      m.visible = false;
      root.add(m);
      return m;
    };
    telePool.push({ ring: mk(ringGeo), disc: mk(discGeo), t: 0, dur: 1, on: false, x: 0, y: 0, z: 0, r: 1, color: 0xffffff, kind: 'circle', yaw: 0, len: 0, wid: 0 });
  }
  function telegraph(o) {
    const slot = telePool.find((s) => !s.on) || telePool[0];
    Object.assign(slot, { on: true, t: 0 }, o);
    slot.y = Math.max(heightAt(slot.x, slot.z), WATER_LEVEL) + 0.08;
    slot.ring.material.color.set(slot.color);
    slot.disc.material.color.set(slot.color);
    slot.ring.visible = slot.disc.visible = true;
    return slot;
  }
  function updateTele(dt) {
    for (const s of telePool) {
      if (!s.on) continue;
      s.t += dt;
      const k = clamp(s.t / s.dur, 0, 1);
      if (s.kind === 'circle') {
        s.ring.position.set(s.x, s.y, s.z);
        s.ring.scale.setScalar(s.r);
        s.disc.position.set(s.x, s.y - 0.01, s.z);
        s.disc.scale.setScalar(Math.max(0.01, s.r * k));
        s.ring.material.opacity = 0.55 + 0.35 * Math.sin(s.t * 22);
        s.disc.material.opacity = 0.16 + 0.22 * k;
      } else if (s.kind === 'line') {
        // 长条预警：沿 yaw 方向铺开
        const cx = s.x + Math.sin(s.yaw) * s.len * 0.5, cz = s.z + Math.cos(s.yaw) * s.len * 0.5;
        for (const m of [s.ring, s.disc]) {
          m.position.set(cx, s.y, cz);
          m.rotation.set(-Math.PI / 2, 0, -s.yaw);
        }
        s.ring.scale.set(s.wid, s.len, 1);
        s.disc.scale.set(s.wid * k, s.len, 1);
        s.ring.material.opacity = 0.5 + 0.3 * Math.sin(s.t * 22);
        s.disc.material.opacity = 0.14 + 0.2 * k;
      } else if (s.kind === 'cone') {
        // 扇形用圆盘近似：只画半径，角度由攻击判定负责
        s.ring.position.set(s.x, s.y, s.z);
        s.ring.scale.setScalar(s.r);
        s.disc.position.set(s.x, s.y - 0.01, s.z);
        s.disc.scale.setScalar(Math.max(0.01, s.r * k));
        s.ring.material.opacity = 0.5 + 0.3 * Math.sin(s.t * 22);
        s.disc.material.opacity = 0.12 + 0.2 * k;
      }
      if (k >= 1) { s.on = false; s.ring.visible = s.disc.visible = false; }
    }
  }

  /* ---------- 弹体 ---------- */
  const ORB_VERT = `varying vec3 vN; varying vec3 vV;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv; }`;
  const ORB_FRAG = `uniform vec3 uColor; uniform float uOpacity;
    varying vec3 vN; varying vec3 vV;
    void main(){
      float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
      float k = clamp(1.0 - f, 0.0, 1.0);
      vec3 c = mix(uColor, vec3(1.0), pow(k, 4.0) * 0.75);
      gl_FragColor = vec4(c, pow(k, 1.3) * uOpacity); }`;
  const orbMaterial = (color) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.95 } },
    vertexShader: ORB_VERT, fragmentShader: ORB_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const projPool = [];
  const projGeo = new THREE.SphereGeometry(1, 16, 12);
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(projGeo, orbMaterial(0xffffff));
    m.visible = false;
    root.add(m);
    projPool.push({ m, on: false, pos: new V3(), vel: new V3(), r: 0.5, dmg: 0, life: 0, turn: 0, speed: 0, color: 0xffffff, splash: 0, owner: null });
  }
  function spawnProj(o) {
    const p = projPool.find((x) => !x.on) || projPool[0];
    Object.assign(p, { on: true, life: 4, turn: 0, splash: 0, r: 0.45 }, o);
    p.pos.copy(o.pos);
    p.vel.copy(o.vel);
    p.m.material.uniforms.uColor.value.set(p.color);
    p.m.scale.setScalar(p.r);
    p.m.visible = true;
    return p;
  }

/* ---------- 光柱 / 光束：始终朝向相机的柔边光轴 ---------- */
const SHAFT_VERT = `uniform vec3 uBase; uniform vec2 uSize;
  varying vec2 vUv;
  void main(){ vUv = uv;
    vec3 toCam = cameraPosition - uBase; toCam.y = 0.0; toCam = normalize(toCam);
    vec3 right = vec3(toCam.z, 0.0, -toCam.x);
    vec3 world = uBase + right * (position.x * uSize.x) + vec3(0.0, position.y * uSize.y, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0); }`;
const BEAM_VERT = `uniform vec3 uA; uniform vec3 uB; uniform float uWidth;
  varying vec2 vUv;
  void main(){ vUv = uv;
    vec3 axis = normalize(uB - uA);
    vec3 mid = mix(uA, uB, position.z);
    vec3 side = normalize(cross(axis, normalize(cameraPosition - mid)));
    vec3 world = mid + side * (position.x * uWidth);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0); }`;
const SHAFT_FRAG = `uniform vec3 uColor; uniform float uOpacity; uniform float uFade; uniform float uCore;
  varying vec2 vUv;
  void main(){
    float r = abs(vUv.x - 0.5) * 2.0;
    float core = pow(clamp(1.0 - r, 0.0, 1.0), uCore) + smoothstep(0.16, 0.0, r) * 1.4;
    float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), uFade);
    gl_FragColor = vec4(uColor, core * fade * uOpacity); }`;
const shaftGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
const beamGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
function shaftMaterial(color, fade = 1.3, core = 1.6) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new V3() }, uSize: { value: new THREE.Vector2(1, 1) },
      uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 }, uFade: { value: fade }, uCore: { value: core },
    },
    vertexShader: SHAFT_VERT, fragmentShader: SHAFT_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
function beamMaterial(color, fade = 0.3, core = 1.4) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uA: { value: new V3() }, uB: { value: new V3(0, 0, 1) }, uWidth: { value: 2 },
      uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 }, uFade: { value: fade }, uCore: { value: core },
    },
    vertexShader: BEAM_VERT, fragmentShader: SHAFT_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

const pillarPool = [];
for (let i = 0; i < 10; i++) {
  const m = new THREE.Mesh(shaftGeo, shaftMaterial(0xffffff, 0.85, 2.6));
  m.frustumCulled = false;
  m.visible = false;
  root.add(m);
  pillarPool.push({ m, t: 0, dur: 0.6, on: false, r: 2 });
}
  function spawnPillarFx(x, y, z, r, color) {
    const s = pillarPool.find((p) => !p.on) || pillarPool[0];
    s.on = true; s.t = 0; s.dur = 0.6; s.r = r;
    s.m.material.uniforms.uBase.value.set(x, y, z);
    s.m.material.uniforms.uColor.value.set(color);
    s.m.visible = true;
  }

  /* ---------- 屏幕特效（DOM） ---------- */
  let fxEl = document.getElementById('bossfx');
  if (!fxEl) {
    fxEl = document.createElement('div');
    fxEl.id = 'bossfx';
    fxEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:40;opacity:0;';
    document.body.appendChild(fxEl);
  }
  let flashT = 0, flashDur = 0.4, flashColor = '255,255,255', flashPeak = 0.5;
  function screenFlash(rgb, peak = 0.5, dur = 0.4) { flashColor = rgb; flashPeak = peak; flashDur = dur; flashT = 0.0001; }

  // 飘字
  const popPool = [];
  for (let i = 0; i < 14; i++) {
    const el = document.createElement('div');
    el.className = 'boss-pop';
    el.style.cssText = 'position:fixed;pointer-events:none;z-index:41;font:700 20px/1 system-ui;color:#fff;text-shadow:0 2px 6px rgba(0,0,0,.7);opacity:0;transform:translate(-50%,-50%);';
    document.body.appendChild(el);
    popPool.push({ el, t: 0, on: false, x: 0, y: 0, z: 0 });
  }
  const _pv = new V3();
  function popNumber(pos, text, color = '#fff') {
    const s = popPool.find((p) => !p.on) || popPool[0];
    s.on = true; s.t = 0; s.x = pos.x + (Math.random() - 0.5) * 1.5; s.y = pos.y + 1.5 + Math.random(); s.z = pos.z + (Math.random() - 0.5) * 1.5;
    s.el.textContent = text;
    s.el.style.color = color;
  }
  function updatePops(dt) {
    const w = window.innerWidth, h = window.innerHeight;
    for (const s of popPool) {
      if (!s.on) continue;
      s.t += dt;
      _pv.set(s.x, s.y + s.t * 2.4, s.z).project(camera);
      if (_pv.z > 1 || s.t > 0.9) { s.on = false; s.el.style.opacity = '0'; continue; }
      s.el.style.left = `${(_pv.x * 0.5 + 0.5) * w}px`;
      s.el.style.top = `${(-_pv.y * 0.5 + 0.5) * h}px`;
      s.el.style.opacity = String(clamp(1 - s.t / 0.9, 0, 1));
    }
  }

  /* ---------- HUD ---------- */
  const hudEl = document.getElementById('bossbar');
  const dashEl = document.getElementById('dashpips');
  const bannerEl = document.getElementById('bossbanner');

  /* ---------- Boss 实例 ---------- */
  const bosses = [];
  let active = false;
  let token = null;          // 当前持有出招权的 Boss
  let gap = 1.6;             // 两次出招之间的间隔
  let novaT = 0;             // 新星剩余时间（期间 Boss 伤害减半）
  let novaFx = null;         // 新星全屏演出
  let victoryT = -1;
  let stage = 0;             // 第几幕（0 太阳 / 1 月）
  let pendingDef = null;     // 待降临的下一位
  let pendingT = -1;
  let pendingName = '';
  let solo = false;          // 遗迹单幕挑战：倒下一个就算赢，不再叫下一位
  let anchor = null;         // 遗迹中心，Boss 站到它对面
  let result = null;         // 上一场的结果：'win' / 'abort'

  function makeBoss(def, x, z, yaw) {
    const model = buildTitan(def);
    const b = {
      def, model, group: model.group,
      name: def.name, kicker: def.kicker,
      pos: new V3(x, Math.max(heightAt(x, z), WATER_LEVEL - 0.4), z),
      yaw, radius: 3.6, height: 16, scl: 1.5,
      hp: NUM.health, hpMax: NUM.health, alive: true,
      atk: null, cd: 1.2 + Math.random() * 1.5,
      phase: 0, walkT: Math.random() * 6, hurtT: 0, glow: 0, armT: 0, deadT: 0,
      beam: null,
      hit(dmg, crit, color) {
        if (!b.alive) return;
        b.hp -= dmg;
        b.hurtT = 0.16;
        sparks.burst(b.pos.clone().add(new V3(0, 5.5 * b.scl, 0)), crit ? 26 : 12, color || def.core, crit ? 1.8 : 1.1, 2.2);
        popNumber(b.pos.clone().add(new V3(0, 7 * b.scl, 0)), String(Math.round(dmg)), crit ? '#ffe27a' : '#ffffff');
        if (b.hp <= 0) killBoss(b);
      },
    };
    b.group.position.copy(b.pos);
    b.group.rotation.y = yaw;
    b.group.scale.setScalar(b.scl);
    root.add(b.group);
    return b;
  }

  function killBoss(b) {
    b.alive = false;
    b.hp = 0;
    b.deadT = 0;
    if (b.beam) { root.remove(b.beam.mesh); b.beam = null; }
    b.atk = null;
    if (token === b) token = null;
    const c = b.pos.clone().add(new V3(0, 6 * b.scl, 0));
    for (let i = 0; i < 5; i++) {
      sparks.burst(c.clone().add(new V3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 4)), 60, i % 2 ? b.def.core : b.def.hot, 2.6, 2.5);
    }
    screenFlash('255,240,210', 0.8, 0.9);
    camCtrl.shake = 1.2;
    sfx.boom();
    // 先后战：第一幕倒下后延时迎来第二幕；遗迹单幕挑战则直接结算
    if (solo) {
      victoryT = 0;
      if (bannerEl) { bannerEl.textContent = '守 卫 陨 落'; bannerEl.classList.add('on'); }
    } else if (stage < DEFS.length - 1) {
      stage++;
      pendingDef = DEFS[stage];
      pendingT = 3.2;
      pendingName = stage === 1 ? '第 二 幕 · 吞 光 之 月' : '第 三 幕';
      if (bannerEl) { bannerEl.textContent = pendingName; bannerEl.classList.add('on'); setTimeout(() => bannerEl.classList.remove('on'), 2200); }
      gap = 2.4;
    } else {
      victoryT = 0;
      if (bannerEl) { bannerEl.textContent = '双 王 陨 落'; bannerEl.classList.add('on'); }
    }
  }

  /* ---------- 对玩家造成伤害 ---------- */
  function damagePlayer(dmg, opts = {}) {
    const st = player.state;
    if (st.iframes > 0) return false;             // 闪避无敌帧
    if (!opts.raw && novaT > 0) dmg *= NUM.inNova;
    combat.hurtPlayer(Math.max(1, dmg * HIS()));
    return true;
  }

  /* ---------- 技能 ---------- */
  const SK = {
    // 追光弹：五连小弹，蹭血
    shot(b) {
      b.atk = { kind: 'shot', t: 0, dur: 1.5, n: 0, next: 0.55 };
    },
    // 巨光弹：慢速追踪的大光球，落地爆炸
    great(b) {
      b.atk = { kind: 'great', t: 0, dur: 1.9, fired: false };
    },
    // 光柱：玩家脚下与四周的预警圈，随后光柱冲天
    pillar(b) {
      const p = player.state.pos;
      const spots = [[p.x, p.z]];
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2, r = 3.5 + Math.random() * 5.5;
        spots.push([p.x + Math.cos(a) * r, p.z + Math.sin(a) * r]);
      }
      b.atk = { kind: 'pillar', t: 0, dur: 2.1, spots, fired: false };
      for (const [x, z] of spots) telegraph({ kind: 'circle', x, z, r: 2.7, dur: 1.15, color: b.def.ground });
    },
    // 朱红连弹：十一枚追踪小红点
    vermilion(b) {
      b.atk = { kind: 'vermilion', t: 0, dur: 3.0, n: 0, next: 0.6 };
    },
    // 斩击：身前扇形
    cleave(b) {
      const yaw = Math.atan2(player.state.pos.x - b.pos.x, player.state.pos.z - b.pos.z);
      b.atk = { kind: 'cleave', t: 0, dur: 1.35, fired: false, yaw, range: 11, half: 0.95 };
      telegraph({ kind: 'cone', x: b.pos.x, z: b.pos.z, r: 11, dur: 0.85, color: b.def.ground });
    },
    // 圣龛：标记玩家位置，延迟后炸开一圈
    shrine(b) {
      const p = player.state.pos;
      b.atk = { kind: 'shrine', t: 0, dur: 2.1, fired: false, x: p.x, z: p.z };
      telegraph({ kind: 'circle', x: p.x, z: p.z, r: 5.2, dur: 1.5, color: b.def.ground });
    },
    // 爆发：贴身 90、边缘 30
    blast(b) {
      b.atk = { kind: 'blast', t: 0, dur: 2.3, fired: false };
      telegraph({ kind: 'circle', x: b.pos.x, z: b.pos.z, r: NUM.blast[2], dur: 1.35, color: b.def.ground });
    },
    // 太阳光束：横扫 130°
    sun(b) {
      const yaw = Math.atan2(player.state.pos.x - b.pos.x, player.state.pos.z - b.pos.z);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const span = 1.15;
      b.atk = { kind: 'sun', t: 0, dur: 1.1 + NUM.sun[2], yaw0: yaw - dir * span, yaw1: yaw + dir * span, yaw, tick: 0, started: false };
    },
    // 凝视：锥形减速 + 持续伤害
    gaze(b) {
      b.atk = { kind: 'gaze', t: 0, dur: 2.6, hit: 0 };
    },
    // 新星：升空蓄力，全屏闪白后一圈冲击波（跳起来/飞起来能躲）
    nova(b) {
      b.atk = { kind: 'nova', t: 0, dur: 4.0, fired: false, ringR: 0, passed: false };
    },
    // 长枪：直线预警后一枪穿过去
    spear(b) {
      const yaw = Math.atan2(player.state.pos.x - b.pos.x, player.state.pos.z - b.pos.z);
      b.atk = { kind: 'spear', t: 0, dur: 1.9, fired: false, yaw, len: 46, wid: 1.7 };
      telegraph({ kind: 'line', x: b.pos.x, z: b.pos.z, yaw, len: 46, wid: 1.7, dur: 0.95, color: b.def.ground });
    },
  };

  function pickAttack(b) {
    const d = Math.hypot(player.state.pos.x - b.pos.x, player.state.pos.z - b.pos.z);
    const w = d < 12
      ? { cleave: 3, blast: 2, nova: 1.1, pillar: 2, spear: 2, shot: 1 }
      : d < 32
        ? { great: 2, vermilion: 2, pillar: 2, shrine: 2, gaze: 1.5, spear: 2, shot: 2, sun: 1.2, nova: 0.5 }
        : { sun: 2, great: 2, spear: 2, shot: 2, gaze: 1.5, vermilion: 1.5 };
    const last = b.lastKind;
    if (last && w[last]) w[last] *= 0.25;
    let sum = 0;
    for (const k in w) sum += w[k];
    let r = Math.random() * sum;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'shot';
  }

  const _v = new V3(), _d = new V3();

  function updateAttack(b, dt) {
    const a = b.atk;
    if (!a) return;
    a.t += dt;
    const st = player.state;
    const hand = b.pos.clone().add(new V3(Math.sin(b.yaw) * 1.6 * b.scl, 7.6 * b.scl, Math.cos(b.yaw) * 1.6 * b.scl));
    const toP = _d.copy(st.pos).sub(b.pos).setY(0);
    const dist = toP.length();

    switch (a.kind) {
      case 'shot': {
        if (a.t >= a.next && a.n < 5) {
          a.n++; a.next = a.t + 0.13;
          const dir = toP.clone().normalize();
          dir.x += (Math.random() - 0.5) * 0.3; dir.z += (Math.random() - 0.5) * 0.3; dir.normalize();
          spawnProj({ pos: hand, vel: dir.multiplyScalar(27), r: 0.42, dmg: NUM.shot, turn: 1.4, speed: 27, color: b.def.core, owner: b });
          sfx.swing(false);
        }
        break;
      }
      case 'great': {
        if (!a.fired && a.t >= 0.95) {
          a.fired = true;
          const dir = toP.clone().normalize();
          spawnProj({ pos: hand, vel: dir.multiplyScalar(15), r: 1.25, dmg: NUM.great, turn: 1.1, speed: 15, color: b.def.hot, splash: 5.0, owner: b, life: 6 });
          sfx.fire();
        }
        break;
      }
      case 'pillar': {
        if (!a.fired && a.t >= 1.15) {
          a.fired = true;
          for (const [x, z] of a.spots) {
            const y = Math.max(heightAt(x, z), WATER_LEVEL);
            spawnPillarFx(x, y, z, 2.5, b.def.core);
            sparks.burst(new V3(x, y + 1, z), 26, b.def.beam, 1.8, 1.6);
            if (Math.hypot(st.pos.x - x, st.pos.z - z) < 2.7 && st.pos.y - y < 9) damagePlayer(NUM.pillar);
          }
          sfx.thunder();
          camCtrl.shake = Math.max(camCtrl.shake, 0.35);
        }
        break;
      }
      case 'vermilion': {
        if (a.t >= a.next && a.n < 11) {
          a.n++; a.next = a.t + 0.16;
          const dir = toP.clone().normalize();
          dir.x += (Math.random() - 0.5) * 1.2; dir.z += (Math.random() - 0.5) * 1.2; dir.normalize();
          spawnProj({ pos: hand, vel: dir.multiplyScalar(19), r: 0.5, dmg: NUM.vermilion, turn: 3.0, speed: 19, color: 0xff3b2f, owner: b, life: 3.4 });
          sfx.swing(false);
        }
        break;
      }
      case 'cleave': {
        if (!a.fired && a.t >= 0.85) {
          a.fired = true;
          const d = toP.clone().normalize();
          const dot = d.x * Math.sin(a.yaw) + d.z * Math.cos(a.yaw);
          const ang = Math.acos(clamp(dot, -1, 1));
          // 剑气弧光
          for (let i = 0; i < 40; i++) {
            const t = (i / 39 - 0.5) * 2 * a.half;
            const rr = 4 + Math.random() * (a.range - 4);
            sparks.emit(b.pos.x + Math.sin(a.yaw + t) * rr, b.pos.y + 0.4 + Math.random() * 3, b.pos.z + Math.cos(a.yaw + t) * rr,
              Math.sin(a.yaw + t) * 6, 1 + Math.random() * 2, Math.cos(a.yaw + t) * 6, 0.7, 0.4, b.def.core, 0.4);
          }
          if (dist < a.range && ang < a.half && st.pos.y - b.pos.y < 6) damagePlayer(NUM.cleave);
          sfx.swing(true);
          camCtrl.shake = Math.max(camCtrl.shake, 0.3);
        }
        break;
      }
      case 'shrine': {
        if (!a.fired && a.t >= 1.5) {
          a.fired = true;
          const y = Math.max(heightAt(a.x, a.z), WATER_LEVEL);
          spawnPillarFx(a.x, y, a.z, 5.0, b.def.core);
          sparks.burst(new V3(a.x, y + 1, a.z), 60, b.def.beam, 2.4, 3.0);
          if (Math.hypot(st.pos.x - a.x, st.pos.z - a.z) < 5.2 && st.pos.y - y < 8) damagePlayer(NUM.shrine);
          sfx.boom();
          camCtrl.shake = Math.max(camCtrl.shake, 0.4);
        }
        break;
      }
      case 'blast': {
        b.glow = Math.max(b.glow, a.t / 1.35);
        if (!a.fired && a.t >= 1.35) {
          a.fired = true;
          const [near, far, R] = NUM.blast;
          const c = b.pos.clone().add(new V3(0, 5 * b.scl, 0));
          sparks.burst(c, 120, b.def.core, 3.4, 3.5);
          sparks.burst(c, 60, b.def.hot, 2.2, 2.0);
          screenFlash('255,220,170', 0.55, 0.5);
          camCtrl.shake = 1.0;
          sfx.boom();
          if (dist < R) damagePlayer(lerp(near, far, clamp(dist / R, 0, 1)));
        }
        break;
      }
      case 'sun': {
        if (!a.started && a.t >= 1.1) {
          a.started = true;
          const mesh = new THREE.Mesh(beamGeo, beamMaterial(b.def.beam, 0.3, 1.4));
          mesh.frustumCulled = false;
          root.add(mesh);
          b.beam = { mesh, r: NUM.sun[1] };
          sfx.wind();
        }
        if (a.started) {
          const k = clamp((a.t - 1.1) / NUM.sun[2], 0, 1);
          a.yaw = lerp(a.yaw0, a.yaw1, k);
          const origin = b.pos.clone().add(new V3(0, 6.4 * b.scl, 0));
          // 光束从胸口斜着压向玩家脚下的地面
          const reach = clamp(dist, 14, 70);
          const gx = b.pos.x + Math.sin(a.yaw) * reach, gz = b.pos.z + Math.cos(a.yaw) * reach;
          const gy = Math.max(heightAt(gx, gz), WATER_LEVEL) + 1.0;
          const bu = b.beam.mesh.material.uniforms;
          bu.uA.value.copy(origin);
          bu.uB.value.set(gx, gy, gz);
          bu.uWidth.value = NUM.sun[1] * 3.0;
          bu.uOpacity.value = 0.8 + 0.2 * Math.sin(a.t * 40);          // 光束落地点烧草
          sparks.emit(gx, gy - 0.6, gz, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.8, 0.5, b.def.core, 0.5);
          // 判定：玩家与光束轴线的水平距离 + 高度差
          a.tick -= dt;
          const px = st.pos.x - b.pos.x, pz = st.pos.z - b.pos.z;
          const along = px * Math.sin(a.yaw) + pz * Math.cos(a.yaw);
          const perp = Math.abs(px * Math.cos(a.yaw) - pz * Math.sin(a.yaw));
          const beamY = origin.y + (gy - origin.y) * clamp(along / reach, 0, 1.1);
          if (along > 2 && along < reach + 4 && perp < NUM.sun[1] + 0.7 && Math.abs(st.pos.y + 1.0 - beamY) < 2.6 && a.tick <= 0) {
            if (damagePlayer(NUM.sun[0])) a.tick = 0.7;
          }
        }
        break;
      }
      case 'gaze': {
        if (a.t > 0.6) {
          const d = toP.clone().normalize();
          const dot = d.x * Math.sin(b.yaw) + d.z * Math.cos(b.yaw);
          const inCone = dist < 34 && Math.acos(clamp(dot, -1, 1)) < 0.42;
          if (inCone) {
            st.slowT = Math.max(st.slowT, 0.9);
            a.hit += dt;
            if (a.hit >= 0.5 && a.hit - dt < 0.5) damagePlayer(NUM.gaze[0]);
            if (a.hit >= 1.6 && a.hit - dt < 1.6) damagePlayer(NUM.gaze[1] - NUM.gaze[0]);
          }
          // 视线光
          for (let i = 0; i < 3; i++) {
            const r = 2 + Math.random() * 30;
            sparks.emit(b.pos.x + Math.sin(b.yaw) * r, b.pos.y + 8.4 * b.scl, b.pos.z + Math.cos(b.yaw) * r, 0, 0.2, 0, 0.55, 0.25, b.def.hot, 0);
          }
        }
        break;
      }
      case 'nova': {
        b.glow = Math.max(b.glow, a.t / 1.7);
        if (!a.fired && a.t >= 1.7) {
          a.fired = true;
          novaT = 3.2;
          // 全屏：白 → 黑底金盘 + 扩散金环 → 淡出（按游戏时间走，不依赖定时器）
          novaFx = { t: 0, boss: b, atk: a };
          camCtrl.shake = 1.3;
          sfx.boom(); sfx.thunder();
        }
        if (a.fired) {
          a.ringR += 34 * dt;
          const y = b.pos.y + 0.4;
          for (let i = 0; i < 26; i++) {
            const ang = (i / 26) * Math.PI * 2 + a.t * 2;
            sparks.emit(b.pos.x + Math.cos(ang) * a.ringR, y, b.pos.z + Math.sin(ang) * a.ringR, 0, 1.5, 0, 1.0, 0.4, b.def.core, 0);
          }
          // 冲击波扫过玩家时结算（离地 4m 以上可以躲）
          if (!a.passed && dist < a.ringR + 1.2 && dist > a.ringR - 3.0) {
            a.passed = true;
            if (st.pos.y - heightAt(st.pos.x, st.pos.z) < 4) damagePlayer(60, { raw: true });
          }
        }
        break;
      }
      case 'spear': {
        if (!a.fired && a.t >= 0.95) {
          a.fired = true;
          const dir = new V3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
          spawnProj({ pos: b.pos.clone().add(new V3(0, 5 * b.scl, 0)).addScaledVector(dir, 4.5), vel: dir.multiplyScalar(95), r: 0.9, dmg: NUM.spear[1], turn: 0, speed: 95, color: b.def.hot, splash: 4.0, splashDmg: NUM.spear[0], owner: b, life: 0.9 });
          sfx.wind();
          camCtrl.shake = Math.max(camCtrl.shake, 0.3);
        }
        break;
      }
      default: break;
    }

    if (a.t >= a.dur) {
      b.lastKind = a.kind;
      if (b.beam) { root.remove(b.beam.mesh); b.beam = null; }
      b.atk = null;
      token = null;
      gap = (b.hp < b.hpMax * 0.35 ? 0.55 : 1.0) + Math.random() * 0.7;
    }
  }

  /* ---------- 弹体更新 ---------- */
  function updateProjs(dt) {
    const st = player.state;
    for (const p of projPool) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.turn > 0) {
        _v.copy(st.pos).add(new V3(0, 1.0, 0)).sub(p.pos).normalize();
        const cur = p.vel.clone().normalize();
        cur.lerp(_v, Math.min(1, p.turn * dt)).normalize();
        p.vel.copy(cur).multiplyScalar(p.speed);
      }
      p.pos.addScaledVector(p.vel, dt);
      p.m.position.copy(p.pos);
      p.m.scale.setScalar(p.r * (1 + 0.12 * Math.sin(p.life * 30)));
      sparks.emit(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, p.r * 1.5, 0.28, p.color, 0.2);

      let dead = p.life <= 0;
      const gh = Math.max(heightAt(p.pos.x, p.pos.z), WATER_LEVEL);
      if (p.pos.y <= gh + 0.2) dead = true;
      const hitP = p.pos.distanceTo(st.pos.clone().add(new V3(0, 1.0, 0))) < p.r + 0.75;
      if (hitP) {
        damagePlayer(p.dmg);
        if (!p.splash) dead = true;
      }
      if (dead) {
        if (p.splash > 0) {
          sparks.burst(p.pos, 46, p.color, 2.2, 1.6);
          const d = p.pos.distanceTo(st.pos);
          if (d < p.splash && !hitP) damagePlayer(p.splashDmg ?? p.dmg * 0.4);
          sfx.boom();
          camCtrl.shake = Math.max(camCtrl.shake, 0.35);
        }
        p.on = false;
        p.m.visible = false;
      }
    }
  }

  /* ---------- 闪避 ---------- */
  const dash = { n: DASH.most, t: 0 };
  function tryDash(dirX, dirZ) {
    if (dash.n <= 0) return false;
    dash.n--;
    player.dash(dirX, dirZ);
    sfx.wind();
    return true;
  }

  /* ---------- 每帧 ---------- */
  let clock = 0;
  function update(dt) {
    clock += dt;
    // 第二幕降临
    if (pendingT > 0) {
      pendingT -= dt;
      if (pendingT <= 0 && pendingDef) {
        const def = pendingDef;
        pendingDef = null;
        spawnStage(def, 1);
        if (bannerEl) { bannerEl.textContent = '第 二 幕 · 吞 光 之 月 降 临'; bannerEl.classList.add('on'); setTimeout(() => bannerEl.classList.remove('on'), 2600); }
      }
    }
    sparks.update(dt);
    updateTele(dt);
    updatePops(dt);
    if (flashT > 0 && !novaFx) {
      flashT += dt;
      const k = Math.max(0, 1 - flashT / flashDur);
      fxEl.style.transition = 'none';
      fxEl.style.background = `rgba(${flashColor},1)`;
      fxEl.style.opacity = String(flashPeak * k * k);
      if (k <= 0) flashT = 0;
    }
    if (novaFx) {
      novaFx.t += dt;
      const t = novaFx.t;
      const w = window.innerWidth, h = window.innerHeight;
      // 金盘跟着 Boss 的屏幕位置走
      let cx = w * 0.5, cy = h * 0.46;
      const nb = novaFx.boss;
      if (nb && nb.group.visible) {
        _pv.set(nb.pos.x, nb.pos.y + 5 * nb.scl, nb.pos.z).project(camera);
        if (_pv.z < 1) { cx = (_pv.x * 0.5 + 0.5) * w; cy = (-_pv.y * 0.5 + 0.5) * h; }
      }
      fxEl.style.transition = 'none';
      if (t < 0.14) {
        fxEl.style.background = `radial-gradient(circle at ${cx}px ${cy}px, #fff 0%, #ffe9b0 22%, #ff9a2a 46%, #120a04 78%)`;
        fxEl.style.opacity = '1';
      } else if (t < 1.7) {
        // 黑底上：金环按冲击波半径扩散，中心金盘逐渐熄灭
        const ringR = novaFx.atk ? novaFx.atk.ringR : 0;
        let rpx = 0;
        if (ringR > 0.5) {
          _v.setFromMatrixColumn(camera.matrixWorld, 0);
          _pv.set(nb.pos.x, nb.pos.y + 5 * nb.scl, nb.pos.z).addScaledVector(_v, ringR).project(camera);
          const ex = (_pv.x * 0.5 + 0.5) * w, ey = (-_pv.y * 0.5 + 0.5) * h;
          rpx = Math.hypot(ex - cx, ey - cy);
        }
        const core = Math.max(0, 120 * (1 - (t - 0.14) / 0.9));
        const ring = rpx > 6
          ? `radial-gradient(circle at ${cx}px ${cy}px, rgba(0,0,0,0) ${Math.max(0, rpx - 16)}px, #fff3c8 ${Math.max(0, rpx - 5)}px, #ffb347 ${rpx}px, rgba(0,0,0,0) ${rpx + 22}px), `
          : '';
        fxEl.style.background = `${ring}radial-gradient(circle at ${cx}px ${cy}px, #fff 0px, #ffd98a ${core * 0.6}px, rgba(255,170,60,0.35) ${core}px, rgba(0,0,0,0) ${core * 1.7}px), #000`;
        fxEl.style.opacity = t < 1.2 ? '0.93' : String(0.93 * (1 - (t - 1.2) / 0.5));
      } else {
        fxEl.style.opacity = '0';
        novaFx = null;
      }
    }
    if (novaT > 0) novaT -= dt;
    if (gap > 0) gap -= dt;
    for (const s of pillarPool) {
      if (!s.on) continue;
      s.t += dt;
      const k = s.t / s.dur;
      const rr = s.r * (1 - k * 0.45);
      s.m.material.uniforms.uSize.value.set(rr * 1.9, 30);
      s.m.material.uniforms.uOpacity.value = 0.95 * (1 - k);
      if (k >= 1) { s.on = false; s.m.visible = false; }
    }
    if (dash.n < DASH.most) {
      dash.t += dt;
      if (dash.t >= DASH.fill) { dash.t = 0; dash.n++; }
    }
    if (dashEl) {
      const kids = dashEl.children;
      for (let i = 0; i < kids.length; i++) kids[i].classList.toggle('on', i < dash.n);
    }
    if (!active) return;

    const st = player.state;
    for (const b of bosses) {
      if (!b.alive) {
        if (b.group.visible) {
          b.deadT += dt;
          const k = clamp(b.deadT / 1.6, 0, 1);
          b.group.position.y = b.pos.y - k * 5;
          b.group.rotation.z = k * 0.5;
          b.group.scale.setScalar(b.scl * (1 - k * 0.35));
          if (k >= 1) b.group.visible = false;
        }
        continue;
      }
      const m = b.model;
      const toP = _d.copy(st.pos).sub(b.pos).setY(0);
      const dist = toP.length();
      const wantYaw = Math.atan2(toP.x, toP.z);

      // 转向
      let dy = wantYaw - b.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const turnRate = b.atk ? 0.9 : 1.9;
      b.yaw += clamp(dy, -turnRate * dt, turnRate * dt);

      // 移动：保持 16–24m
      let moving = false;
      if (!b.atk || b.atk.kind === 'gaze') {
        const want = dist > 24 ? 1 : dist < 15 ? -0.6 : 0;
        if (Math.abs(want) > 0.01) {
          const sp = (b.hp < b.hpMax * 0.35 ? 4.6 : 3.3) * want;
          b.pos.x += Math.sin(b.yaw) * sp * dt;
          b.pos.z += Math.cos(b.yaw) * sp * dt;
          moving = true;
        }
      }
      b.pos.y = Math.max(heightAt(b.pos.x, b.pos.z), WATER_LEVEL - 0.4);

      // 动画
      b.walkT += dt * (moving ? 3.4 : 1.2);
      const sw = moving ? Math.sin(b.walkT) * 0.42 : 0;
      m.legs[0].rotation.x = sw;
      m.legs[1].rotation.x = -sw;
      // 膝关节随步幅弯折，脚掌反向补偿，踩地有点重量
      for (let i = 0; i < 2; i++) {
        const w2 = i ? -sw : sw;
        m.knees[i].rotation.x = -Math.abs(w2) * 0.62 - 0.1;
        m.ankles[i].rotation.x = Math.abs(w2) * 0.42;
        m.knees[i].rotation.z = 0;
      }
      // 披风：走动与出招时甩起来
      m.cloak.rotation.x = 0.05 + Math.abs(sw) * 0.25 + Math.sin(b.walkT * 1.7) * 0.05 + (b.atk ? 0.18 : 0);
      m.cloak.rotation.z = Math.sin(b.walkT * 1.3) * 0.06;
      m.head.rotation.x = sw * 0.06 + Math.sin(b.walkT * 0.7) * 0.02;
      const breathe = Math.sin(b.walkT * 0.8) * 0.03;
      m.body.position.y = breathe * 3 + (b.atk && b.atk.kind === 'nova' ? Math.min(3.5, b.atk.t * 2.4) : 0);
      m.body.rotation.x = b.atk ? -0.06 : 0.03;
      // 手臂：出招时抬手
      const raise = b.atk ? clamp(b.atk.t / 0.5, 0, 1) : 0;
      b.armT = lerp(b.armT, raise, Math.min(1, dt * 8));
      m.arms[0].sh.rotation.x = -b.armT * 2.2 + sw * 0.4;
      m.arms[1].sh.rotation.x = -b.armT * 2.2 - sw * 0.4;
      m.arms[0].sh.rotation.z = -0.18 - b.armT * 0.35;
      m.arms[1].sh.rotation.z = 0.18 + b.armT * 0.35;
      m.arms[0].el.rotation.x = -0.25 - b.armT * 0.5;
      m.arms[1].el.rotation.x = -0.25 - b.armT * 0.5;
      m.halo.rotation.z += dt * (0.5 + b.glow * 3);
      m.ring2.rotation.y += dt * 0.9;
      for (const s of m.shards) {
        s.a += dt * s.sp * (1 + b.glow * 2);
        s.m.position.set(Math.cos(s.a) * s.r, s.y + Math.sin(s.a * 1.7) * 0.5, Math.sin(s.a) * s.r);
        s.m.rotation.y += dt * 2;
      }
      // 发光：蓄力更亮，受击闪白
      b.glow = Math.max(0, b.glow - dt * 0.9);
      if (b.hurtT > 0) b.hurtT -= dt;
      const flashK = b.hurtT > 0 ? 1 : 0;
      m.mats.glow.emissiveIntensity = 1.2 + b.glow * 3.6 + flashK * 5 + Math.sin(clock * 3) * 0.2;
      m.coreHalo.material.opacity = 0.2 + b.glow * 0.5;
      const hs = 1.08 + b.glow * 0.55;
      m.coreHalo.scale.set(hs, hs, hs * 0.55);
      m.aura.material.opacity = 0.25 + b.glow * 0.5;
      m.aura.scale.setScalar(1 + b.glow * 0.4);
      if (b.hp < b.hpMax * 0.35) m.mats.glow.emissive.setHex(0xff3b2f);
      m.group.position.copy(b.pos);
      m.group.rotation.y = b.yaw;

      // 出招调度
      if (!b.atk) {
        b.cd -= dt;
        if (b.cd <= 0 && gap <= 0 && !token) {
          const kind = pickAttack(b);
          token = b;
          SK[kind](b);
          b.cd = 1.4 + Math.random() * 1.6;
          b.glow = Math.max(b.glow, 0.4);
        }
      } else {
        updateAttack(b, dt);
      }
    }

    updateProjs(dt);

    // HUD
    if (hudEl) {
      for (let i = 0; i < bosses.length; i++) {
        const b = bosses[i];
        const el = hudEl.children[i];
        if (!el) continue;
        el.style.display = b.alive ? '' : 'none';
        const fill = el.querySelector('i');
        if (fill) fill.style.width = `${clamp(b.hp / b.hpMax, 0, 1) * 100}%`;
      }
    }
    if (victoryT >= 0) {
      victoryT += dt;
      if (victoryT > 5) stop();
    }
  }

  function spawnStage(def, side = 1, anch = null) {
    const st = player.state;
    const yaw = camCtrl.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let x, z;
    if (anch) {
      // 遗迹里：站在祭坛另一侧，正对玩家
      const dx = anch.x - st.pos.x, dz = anch.z - st.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      x = anch.x + (dx / d) * 9;
      z = anch.z + (dz / d) * 9;
    } else {
      x = st.pos.x + fx * 34 + (-fz) * side * 13;
      z = st.pos.z + fz * 34 + (fx) * side * 13;
    }
    const b = makeBoss(def, x, z, Math.atan2(st.pos.x - x, st.pos.z - z));
    bosses.push(b);
    // 降临：天顶光柱 + 落地冲击
    spawnPillarFx(x, b.pos.y, z, 5.5, def.core);
    sparks.burst(b.pos.clone().add(new V3(0, 2, 0)), 90, def.core, 3.0, 4.0);
    sparks.burst(b.pos.clone().add(new V3(0, 9, 0)), 50, def.hot, 2.2, 3.0);
    combat.setBosses(bosses);
    if (hudEl) hudEl.classList.add('on');
    camCtrl.shake = 0.8;
    sfx.boom();
    return b;
  }

  /* ---------- 开关 ---------- */
  function start(opts = {}) {
    if (active) return;
    active = true;
    victoryT = -1;
    solo = opts.act !== undefined && opts.act !== null;
    stage = solo ? opts.act : 0;
    anchor = opts.anchor || null;
    pendingDef = null; pendingT = -1;
    if (bannerEl) bannerEl.classList.remove('on');
    if (hudEl) for (const el of hudEl.children) el.style.display = 'none';
    spawnStage(DEFS[stage], -1, anchor);
    if (bannerEl) {
      bannerEl.textContent = solo ? (opts.banner || DEFS[stage].name) : '第 一 幕 · 行 走 的 太 阳';
      bannerEl.classList.add('on');
      setTimeout(() => bannerEl.classList.remove('on'), 2600);
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    result = victoryT >= 0 ? 'win' : 'abort';
    for (const b of bosses) {
      root.remove(b.group);
      if (b.beam) { root.remove(b.beam.mesh); b.beam = null; }
    }
    bosses.length = 0;
    combat.setBosses([]);
    for (const p of projPool) { p.on = false; p.m.visible = false; }
    for (const s of telePool) { s.on = false; s.ring.visible = s.disc.visible = false; }
    for (const p of pillarPool) { p.on = false; p.m.visible = false; }
    if (hudEl) hudEl.classList.remove('on');
    if (bannerEl) bannerEl.classList.remove('on');
    token = null;
    novaT = 0;
    novaFx = null;
    fxEl.style.opacity = '0';
    victoryT = -1;
    stage = 0;
    pendingDef = null;
    pendingT = -1;
    solo = false;
    anchor = null;
  }

  for (const p of pillarPool) p.m.visible = false;

  return {
    update, start, stop, tryDash, bosses,
    get active() { return active; },
    get solo() { return solo; },
    get result() { return result; },
    clearResult() { result = null; },
    get anchor() { return anchor; },
    get dash() { return dash.n; },
    setLevel(l) { if (LEVELS[l]) level = l; },
    state: () => ({ active, level, stage, pending: pendingDef ? pendingDef.name : null, novaT, token: token ? token.name : null, bosses: bosses.map((b) => ({ name: b.name, hp: Math.round(b.hp), alive: b.alive, atk: b.atk ? b.atk.kind : null, x: +b.pos.x.toFixed(1), z: +b.pos.z.toFixed(1) })) }),
    // 供调试/截图：强制某位 Boss 立刻出某个技能
    force(kind) { const b = bosses.find((x) => x.alive); if (!b || !SK[kind]) return false; if (b.beam) { root.remove(b.beam.mesh); b.beam = null; } b.atk = null; token = b; SK[kind](b); return true; },
  };
}
