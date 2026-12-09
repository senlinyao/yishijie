// 主角：原创冒险者（奔跑 / 疾跑 / 二段跳 / 涉水 / 披风）
import * as THREE from '../vendor/three.module.js';
import { heightAt, WATER_LEVEL, WORLD } from './terrain.js';

const SKIN = 0xe8c7a6;
const CLOTH = 0x33503f;      // 林绿外衣（亮一档，远处才读得出是绿而不是黑）
const CLOTH2 = 0x1d2c24;     // 内衬 / 下摆
const PANTS = 0x393a42;
const BOOT = 0x483322;
const HAIR = 0x201a16;
const BELT = 0x6d4a2c;

function limbMesh(radius, len, mat) {
  const g = new THREE.CapsuleGeometry(radius, Math.max(0.02, len - radius * 2), 4, 8);
  const m = new THREE.Mesh(g, mat);
  m.position.y = -len / 2;
  m.castShadow = true;
  return m;
}

// 程序化布料法线贴图：经纬交织 + 随机起伏，给衣服加真正的织理
function makeClothNormal(strength = 1) {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g2d = cv.getContext('2d');
  const img = g2d.createImageData(S, S);
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const weave = Math.sin(x * Math.PI * 0.5) * Math.sin(y * Math.PI * 0.5);
      const warp = Math.sin(x * 0.93) * 0.10 + Math.sin(y * 0.71 + 1.3) * 0.10;
      h[y * S + x] = weave * 0.55 + warp + (Math.random() - 0.5) * 0.22;
    }
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const l = h[y * S + Math.max(0, x - 1)], r = h[y * S + Math.min(S - 1, x + 1)];
      const u = h[Math.max(0, y - 1) * S + x], d = h[Math.min(S - 1, y + 1) * S + x];
      const nx = (l - r) * 2.0 * strength, ny = (u - d) * 2.0 * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      img.data[i * 4] = (nx / len * 0.5 + 0.5) * 255;
      img.data[i * 4 + 1] = (ny / len * 0.5 + 0.5) * 255;
      img.data[i * 4 + 2] = (nz / len * 0.5 + 0.5) * 255;
      img.data[i * 4 + 3] = 255;
    }
  }
  g2d.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createPlayer() {
  const clothN = makeClothNormal(1.0);
  const leatherN = makeClothNormal(0.55);
  leatherN.repeat.set(8, 8);
  const mats = {
    skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.72, metalness: 0 }),
    cloth: new THREE.MeshStandardMaterial({ color: CLOTH, roughness: 0.92, metalness: 0, normalMap: clothN, normalScale: new THREE.Vector2(0.55, 0.55) }),
    cloth2: new THREE.MeshStandardMaterial({ color: CLOTH2, roughness: 0.9, metalness: 0, normalMap: clothN, normalScale: new THREE.Vector2(0.42, 0.42) }),
    pants: new THREE.MeshStandardMaterial({ color: PANTS, roughness: 0.95, metalness: 0, normalMap: leatherN, normalScale: new THREE.Vector2(0.6, 0.6) }),
    boot: new THREE.MeshStandardMaterial({ color: BOOT, roughness: 0.82, metalness: 0, normalMap: leatherN, normalScale: new THREE.Vector2(0.85, 0.85) }),
    hair: new THREE.MeshStandardMaterial({ color: HAIR, roughness: 0.78, metalness: 0 }),
    belt: new THREE.MeshStandardMaterial({ color: BELT, roughness: 0.88, metalness: 0, normalMap: leatherN, normalScale: new THREE.Vector2(0.7, 0.7) }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.35, metalness: 0.85 }),
  };

  const root = new THREE.Group();
  root.name = 'player';

  const body = new THREE.Group();
  // 成年冒险者的体型：纵向拉长、肩更宽（约 1.9m），腿显得更长
  body.scale.set(1.12, 1.14, 1.10);
  root.add(body);

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  body.add(hips);

  // 躯干
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.30, 5, 12), mats.cloth);
  torso.position.y = 0.24;
  torso.scale.set(1.18, 1.02, 0.86);      // 宽胸窄腰
  torso.castShadow = true;
  hips.add(torso);

  // 束腰与下摆
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.1, 12), mats.belt);
  belt.position.y = 0.03;
  hips.add(belt);

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.188, 0.214, 0.20, 14, 1, true), mats.cloth2);
  skirt.position.y = -0.10;
  skirt.material.side = THREE.DoubleSide;
  hips.add(skirt);

  // 头 / 五官（面朝 +Z）
  const neck = new THREE.Group();
  neck.position.y = 0.498;
  neck.scale.setScalar(0.80);          // 头身比约 7.3 头，站姿更挺拔
  hips.add(neck);

  // 头（长一点的鹅蛋脸）+ 下颌收窄成下巴
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 16), mats.skin);
  head.position.y = 0.090;
  head.scale.set(0.90, 1.12, 1.02);
  head.castShadow = true;
  neck.add(head);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.104, 16, 12), mats.skin);
  jaw.position.set(0, 0.010, 0.030);
  jaw.scale.set(0.76, 0.60, 0.94);
  neck.add(jaw);

  // 脖颈
  const neckM = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.064, 0.12, 8), mats.skin);
  neckM.position.y = -0.035;
  neck.add(neckM);

  // 眼睛：眼白 / 虹膜 / 瞳孔 / 高光
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfbf7ef, roughness: 0.32 });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x50694f, roughness: 0.28 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x14110e });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  function makeEye(side) {
    const g = new THREE.Group();
    g.position.set(0.040 * side, 0.080, 0.120);
    g.rotation.z = -0.06 * side;
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.0225, 12, 10), eyeWhiteMat);
    white.scale.set(1.14, 0.82, 0.72);
    g.add(white);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 10, 8), irisMat);
    iris.position.z = 0.0115;
    g.add(iris);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 8, 6), pupilMat);
    pupil.position.z = 0.0185;
    g.add(pupil);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.0040, 6, 5), glintMat);
    glint.position.set(0.006 * side, 0.006, 0.022);
    g.add(glint);
    return g;
  }
  neck.add(makeEye(1), makeEye(-1));

  // 眼线：压住眼球上沿，眼神才不散
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 0.7 });
  for (const s of [1, -1]) {
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.0070, 0.010), lidMat);
    lid.position.set(0.040 * s, 0.0945, 0.128);
    lid.rotation.z = -0.06 * s;
    neck.add(lid);
  }

  // 眉毛
  const browMat = new THREE.MeshStandardMaterial({ color: 0x241d18, roughness: 0.7 });
  for (const s of [1, -1]) {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.007, 0.011), browMat);
    brow.position.set(0.044 * s, 0.107, 0.126);
    brow.rotation.z = 0.18 * s;
    brow.rotation.x = -0.12;
    neck.add(brow);
  }

  // 鼻 / 嘴 / 耳
  // 鼻梁：一小片竖向的肉，别做成鸟喙
  const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.050, 0.022), mats.skin);
  noseBridge.position.set(0, 0.064, 0.130);
  noseBridge.rotation.x = -0.22;
  neck.add(noseBridge);
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 6), mats.skin);
  noseTip.position.set(0, 0.050, 0.140);
  noseTip.scale.set(1.1, 0.9, 1.0);
  neck.add(noseTip);
  // 嘴：一条带弧度的唇线（别用方块，远看会像张着嘴）
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x8a5a4a, roughness: 0.62 });
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0048, 6, 18, Math.PI * 0.58), mouthMat);
  mouth.position.set(0, 0.031, 0.130);
  mouth.rotation.set(1.22, 0, Math.PI * 0.71);
  neck.add(mouth);
  for (const s of [1, -1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.030, 10, 8), mats.skin);
    ear.position.set(0.116 * s, 0.074, 0.006);
    ear.scale.set(0.42, 0.92, 0.66);
    neck.add(ear);
  }

  // 头发：颅顶有体积的短发 + 贴着额头的斜分刘海 + 鬓角 + 后发缕
  const hairMat = mats.hair;
  // 颅顶盖：比头骨大一圈，发际线落在眉眼上方一格，别切成"钢盔"
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.140, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.36), hairMat);
  hair.position.y = 0.100;
  hair.scale.set(1.00, 1.10, 1.04);
  hair.castShadow = true;
  neck.add(hair);
  // 后脑的发量（球心后移，只有后侧露在头骨外面）
  const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.142, 16, 12), hairMat);
  backHair.position.set(0, 0.095, -0.030);
  backHair.scale.set(0.98, 1.04, 1.02);
  neck.add(backHair);
  // 刘海：一整条贴额头的发带（别再拿锥体拼，会变成额头上的三角碎块）
  const fringe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.128, 0.123, 0.072, 24, 1, true, -1.02, 2.04),
    hairMat,
  );
  fringe.position.set(0, 0.147, 0.002);
  fringe.scale.set(0.96, 1, 1.05);
  fringe.material.side = THREE.DoubleSide;
  neck.add(fringe);
  // 斜分的两片大前发：压扁的薄片，贴着额角往下扫
  for (const s of [1, -1]) {
    const sweep = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.090, 0.016), hairMat);
    sweep.position.set(0.055 * s, 0.140, 0.126);
    sweep.rotation.set(0.12, 0.30 * s, 0.55 * s);
    sweep.scale.set(1, 1, 0.6);
    neck.add(sweep);
  }
  // 中间一道垂下来的尖（发旋）
  const peak = new THREE.Mesh(new THREE.ConeGeometry(0.020, 0.048, 4), hairMat);
  peak.position.set(0.012, 0.130, 0.126);
  peak.rotation.set(Math.PI - 0.10, 0, 0.06);
  peak.scale.set(1.1, 1, 0.42);
  neck.add(peak);
  // 鬓角
  for (const s of [1, -1]) {
    const side = new THREE.Mesh(new THREE.ConeGeometry(0.030, 0.115, 5), hairMat);
    side.position.set(0.116 * s, 0.086, 0.028);
    side.rotation.set(0.28, 0, -0.42 * s);
    side.scale.set(0.8, 1, 0.7);
    neck.add(side);
  }
  // 后颈发尾
  const hairTail = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.22, 8), hairMat);
  hairTail.position.set(0, 0.040, -0.118);
  hairTail.rotation.x = 0.46;
  hairTail.scale.set(1.0, 1, 0.72);
  neck.add(hairTail);
  // 后脑的发缕：让轮廓有毛束感
  for (let i = 0; i < 7; i++) {
    const a = -0.92 + (i / 6) * 1.84;
    const len = 0.11 + Math.random() * 0.06;
    const strand = new THREE.Mesh(new THREE.ConeGeometry(0.024, len, 4), hairMat);
    strand.position.set(Math.sin(a) * 0.128, 0.108 - Math.random() * 0.02, Math.cos(a) * -0.104);
    strand.rotation.set(0.60 + Math.random() * 0.18, a * 0.6, Math.sin(a) * 0.32);
    neck.add(strand);
  }

  // 手臂
  function arm(side) {
    const g = new THREE.Group();
    g.position.set(0.252 * side, 0.41, 0);
    const upper = limbMesh(0.055, 0.30, mats.cloth2);
    g.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.30;
    g.add(elbow);
    const fore = limbMesh(0.048, 0.28, mats.cloth2);
    elbow.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.050, 8, 6), mats.skin);
    hand.position.y = -0.3;
    elbow.add(hand);
    return { g, elbow };
  }
  const armL = arm(1);
  const armR = arm(-1);
  hips.add(armL.g, armR.g);

  /* ---------------- 服装层次 ---------------- */
  // 立领
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.028, 6, 18, Math.PI * 1.35), mats.cloth2);
  collar.rotation.x = Math.PI / 2;
  collar.rotation.z = Math.PI * 0.33;
  collar.position.y = 0.425;
  hips.add(collar);
  // 肩甲（左右各三层楔形叠甲，带甲缘亮条）
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x39433d, roughness: 0.42, metalness: 0.42,
    normalMap: clothN, normalScale: new THREE.Vector2(0.30, 0.30),
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xc3a469, roughness: 0.34, metalness: 0.68 });
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const w = 0.150 - i * 0.034;
      const wedge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.052, 0.168 - i * 0.022), plateMat);
      wedge.position.set((0.224 + i * 0.016) * s, 0.412 - i * 0.042, 0);
      wedge.rotation.z = (-0.30 - i * 0.14) * s;
      wedge.castShadow = true;
      hips.add(wedge);
      const glowEdge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.012, 0.170 - i * 0.022), trimMat);
      glowEdge.position.set(wedge.position.x, wedge.position.y + 0.030, 0);
      glowEdge.rotation.z = wedge.rotation.z;
      hips.add(glowEdge);
    }
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.090, 0.010, 5, 16), mats.belt);
    rim.position.set(0.228 * s, 0.354, 0);
    rim.rotation.x = Math.PI / 2;
    hips.add(rim);
  }
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.046, 0.018), mats.metal);
  buckle.position.set(0, 0.035, 0.188);
  hips.add(buckle);
  // 胸甲：三片叠瓦护心 + 甲缘亮条
  for (let i = 0; i < 3; i++) {
    const w = 0.290 - i * 0.052;
    const pl = new THREE.Mesh(new THREE.BoxGeometry(w, 0.082, 0.042), plateMat);
    pl.position.set(0, 0.336 - i * 0.078, 0.146 - i * 0.012);
    pl.rotation.x = -0.16 + i * 0.10;
    pl.castShadow = true;
    hips.add(pl);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.011, 0.046), trimMat);
    edge.position.set(0, pl.position.y - 0.046, pl.position.z + 0.002);
    edge.rotation.x = pl.rotation.x;
    hips.add(edge);
  }
  // 心口一块宝石（一点点发光，让正面有焦点）
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.030, 0),
    new THREE.MeshStandardMaterial({ color: 0x62c9c0, roughness: 0.22, metalness: 0.4, emissive: 0x2a8f8a, emissiveIntensity: 0.5 }),
  );
  gem.position.set(0, 0.352, 0.172);
  gem.scale.set(1, 1.25, 0.7);
  hips.add(gem);
  // 腰后垂穗
  for (const s of [1, -1]) {
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.17, 5), mats.belt);
    tassel.position.set(0.06 * s, -0.14, 0.185);
    tassel.rotation.z = 0.10 * s;
    hips.add(tassel);
  }
  // 下摆前片（开衩的两片，露出裤腿，别糊成一整条黑裙）
  for (const t0 of [0.20, -1.04]) {
    const apron = new THREE.Mesh(
      new THREE.CylinderGeometry(0.192, 0.232, 0.24, 10, 1, true, t0, 0.84),
      mats.cloth2,
    );
    apron.position.set(0, -0.10, 0.004);
    apron.material.side = THREE.DoubleSide;
    hips.add(apron);
  }
  // 腰侧小包
  const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 0.07), mats.belt);
  pouch.position.set(0.185, 0.01, 0.05);
  pouch.rotation.z = -0.12;
  hips.add(pouch);
  // 护腕 + 手套
  for (const a of [armL, armR]) {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.15, 8), mats.belt);
    brace.position.y = -0.17;
    a.elbow.add(brace);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.058, 9, 7), mats.boot);
    glove.position.y = -0.295;
    glove.scale.set(1, 1.15, 1);
    a.elbow.add(glove);
  }

  // 腿
  function leg(side) {
    const g = new THREE.Group();
    g.position.set(0.112 * side, 0.0, 0);
    const thigh = limbMesh(0.094, 0.44, mats.pants);
    g.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    g.add(knee);
    const shin = limbMesh(0.080, 0.42, mats.pants);
    knee.add(shin);
    const bootM = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.16, 3, 8), mats.boot);
    bootM.position.y = -0.44;
    bootM.castShadow = true;
    knee.add(bootM);
    // 护胫（正面半包的一片甲）+ 膝甲
    const greave = new THREE.Mesh(
      new THREE.CylinderGeometry(0.080, 0.070, 0.24, 8, 1, true, Math.PI / 2 - 0.95, 1.9),
      plateMat,
    );
    greave.material.side = THREE.DoubleSide;
    greave.position.y = -0.30;
    greave.castShadow = true;
    knee.add(greave);
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 8), plateMat);
    kneeCap.position.set(0, 0.012, 0.028);
    kneeCap.scale.set(1.0, 0.7, 0.75);
    knee.add(kneeCap);
    const bootPlate = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.030, 0.16), trimMat);
    bootPlate.position.set(0, -0.44, 0.055);
    knee.add(bootPlate);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.24), mats.boot);
    foot.position.set(0, -0.54, 0.05);
    foot.castShadow = true;
    knee.add(foot);
    return { g, knee };
  }
  const legL = leg(1);
  const legR = leg(-1);
  hips.add(legL.g, legR.g);

  // 背后的剑
  const sword = new THREE.Group();
  sword.position.set(0.10, 0.02, -0.195);
  sword.rotation.set(0.16, 0.22, -0.38);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.062, 1.00, 0.013), mats.metal);
  blade.position.y = 0.48;
  sword.add(blade);
  const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.031, 0.12, 4), mats.metal);
  bladeTip.position.y = 1.02;
  sword.add(bladeTip);
  const bladeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.96, 0.016), trimMat);
  bladeEdge.position.set(0.026, 0.47, 0.004);
  sword.add(bladeEdge);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.03, 0.05), mats.belt);
  sword.add(guard);
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.20, 6), mats.belt);
  hilt.position.y = -0.11;
  sword.add(hilt);
  hips.add(sword);

  // 手持剑（攻击时从背后换到右手）
  const heldSword = new THREE.Group();
  const hBlade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.02, 0.014), mats.metal);
  hBlade.position.y = 0.62;
  heldSword.add(hBlade);
  const hTip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 4), mats.metal);
  hTip.position.y = 1.17;
  heldSword.add(hTip);
  const hGuard = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.032, 0.055), mats.belt);
  heldSword.add(hGuard);
  const hHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.20, 6), mats.belt);
  hHilt.position.y = -0.10;
  heldSword.add(hHilt);
  heldSword.position.set(0, -0.30, 0.02);
  heldSword.rotation.set(1.55, 0, 0.1);
  heldSword.visible = false;
  armR.elbow.add(heldSword);

  // 披风（逐帧形变）
  const cloakGeo = new THREE.PlaneGeometry(0.54, 0.80, 5, 7);
  cloakGeo.translate(0, -0.40, 0);
  const cloakMat = new THREE.MeshStandardMaterial({ color: 0x2f5548, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const cloak = new THREE.Mesh(cloakGeo, cloakMat);
  cloak.castShadow = true;
  cloak.position.set(0, 0.40, -0.16);
  hips.add(cloak);
  const cloakBase = cloakGeo.attributes.position.array.slice();

  // 脚下接触阴影
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d');
  const sg = sctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  sg.addColorStop(0, 'rgba(255,255,255,0.9)');
  sg.addColorStop(0.5, 'rgba(255,255,255,0.4)');
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      alphaMap: shadowTex, transparent: true, color: 0x0e140f, opacity: 0.46,
      depthWrite: false, blending: THREE.NormalBlending,
    })
  );
  shadowMesh.position.y = 0.02;
  shadowMesh.scale.setScalar(1.25);
  root.add(shadowMesh);

  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  /* ---------------- 状态 ---------------- */
  const state = {
    pos: new THREE.Vector3(62, 0, 148),
    vel: new THREE.Vector3(),
    vy: 0,
    onGround: true,
    jumps: 0,
    inWater: false,
    waterDepth: 0,
    faceYaw: Math.PI,
    speed: 0,
    sprint: false,
    phase: 0,
    landed: false,
    landPower: 0,
    stepTimer: 0,
    action: null,      // {kind, t, dur, heavy}
    actionT: 0,
    flying: false,
    flyT: 0,
    bank: 0,
    dashT: 0, dashVX: 0, dashVZ: 0,
    slowT: 0,          // 被凝视减速的剩余时间
    iframes: 0,        // 闪避无敌帧
  };
  state.pos.y = heightAt(state.pos.x, state.pos.z);

  const input = { x: 0, z: 0, jump: false, sprint: false };

  /* ---------------- 建筑碰撞（房屋 OBB / 钟楼圆柱） ---------------- */
  let colliders = [];
  function setColliders(list) { colliders = list || []; }
  const PR = 0.40;
  function resolveColliders() {
    for (const c of colliders) {
      // 高空飞过屋顶时不参与推挤
      if (c.y0 !== undefined && state.pos.y > c.y0 + (c.hgt ?? 99) + 0.2) continue;
      if (c.circle) {
        const dx = state.pos.x - c.x, dz = state.pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const min = c.r + PR;
        if (d < min && d > 1e-4) {
          const k = min / d;
          state.pos.x = c.x + dx * k;
          state.pos.z = c.z + dz * k;
          const nx = dx / d, nz = dz / d;
          const vn = state.vel.x * nx + state.vel.z * nz;
          if (vn < 0) { state.vel.x -= nx * vn; state.vel.z -= nz * vn; }
        }
        continue;
      }
      const dx = state.pos.x - c.x, dz = state.pos.z - c.z;
      const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      const hw = c.hw + PR, hd = c.hd + PR;
      if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) continue;
      const penX = hw - Math.abs(lx), penZ = hd - Math.abs(lz);
      let nlx = lx, nlz = lz;
      if (penX < penZ) nlx = (lx >= 0 ? 1 : -1) * hw;
      else nlz = (lz >= 0 ? 1 : -1) * hd;
      state.pos.x = c.x + (nlx * cs + nlz * sn);
      state.pos.z = c.z + (-nlx * sn + nlz * cs);
      state.vel.x *= 0.5; state.vel.z *= 0.5;
    }
  }

  /* ---------------- 粒子 ---------------- */
  const P_MAX = 140;
  const pPos = new Float32Array(P_MAX * 3);
  const pAlpha = new Float32Array(P_MAX);
  const pSize = new Float32Array(P_MAX);
  const pVel = new Float32Array(P_MAX * 3);
  const pLife = new Float32Array(P_MAX);
  const pColor = new Float32Array(P_MAX * 3);
  let pCursor = 0;

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  pGeo.setAttribute('aColor', new THREE.BufferAttribute(pColor, 3));
  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader: /* glsl */ `
      attribute float aAlpha; attribute float aSize; attribute vec3 aColor;
      varying float vA; varying vec3 vC;
      void main(){
        vA = aAlpha; vC = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize / -mv.z * 26.0;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA; varying vec3 vC;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.05, d) * vA;
        gl_FragColor = vec4(vC, a);
      }
    `,
  });
  const particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  particles.name = 'player-fx';

  function emit(x, y, z, vx, vy, vz, size, life, color) {
    const i = pCursor % P_MAX;
    pCursor++;
    pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
    pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
    pLife[i] = life;
    pSize[i] = size;
    pAlpha[i] = 1;
    pColor[i * 3] = color.r; pColor[i * 3 + 1] = color.g; pColor[i * 3 + 2] = color.b;
  }
  const dustCol = new THREE.Color(0x9c8a63);
  const splashCol = new THREE.Color(0xd9f2f0);
  const windCol = new THREE.Color(0xcfeee6);

  /* ---------------- 更新 ---------------- */
  const tmpV = new THREE.Vector3();

  function update(dt, camYaw, ctrl) {
    // 输入方向（相机朝向为基准）
    const ix = ctrl.x, iz = ctrl.z;
    let len = Math.hypot(ix, iz);
    let maxSpeed = state.flying ? (ctrl.sprint ? 21.0 : 13.0) : (ctrl.sprint ? 12.5 : 6.4);
    if (state.slowT > 0) { state.slowT -= dt; maxSpeed *= 0.45; }   // 被 Boss 凝视拖慢
    if (state.iframes > 0) state.iframes -= dt;
    let targetVX = 0, targetVZ = 0;
    if (len > 0.001) {
      const nx = ix / len, nz = iz / len;
      const fwx = -Math.sin(camYaw), fwz = -Math.cos(camYaw);
      const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
      const ox = fwx * nz + rx * nx;
      const oz = fwz * nz + rz * nx;
      const ol = Math.hypot(ox, oz) || 1;
      const push = Math.min(1, len);
      targetVX = (ox / ol) * maxSpeed * push;
      targetVZ = (oz / ol) * maxSpeed * push;
    }
    state.sprint = ctrl.sprint && len > 0.001;

    const ground = heightAt(state.pos.x, state.pos.z);
    state.groundY = ground;
    const waterDepth = Math.max(0, WATER_LEVEL - ground);
    state.inWater = state.pos.y < WATER_LEVEL + 0.2 && waterDepth > 0.15;
    state.waterDepth = waterDepth;

    const wading = state.inWater && waterDepth < 1.25;
    const swimming = state.inWater && waterDepth >= 1.25;
    const speedMult = wading ? 0.55 : 1;

    const tvx = targetVX * speedMult, tvz = targetVZ * speedMult;
    if (state.flying) {
      // 空中：惯性大，转向靠倾斜
      state.vel.x = THREE.MathUtils.lerp(state.vel.x, tvx, Math.min(1, 3.2 * dt));
      state.vel.z = THREE.MathUtils.lerp(state.vel.z, tvz, Math.min(1, 3.2 * dt));
    } else {
      state.vel.x = THREE.MathUtils.lerp(state.vel.x, tvx, Math.min(1, (state.onGround ? 11 : 4) * dt));
      state.vel.z = THREE.MathUtils.lerp(state.vel.z, tvz, Math.min(1, (state.onGround ? 11 : 4) * dt));
    }

    // 闪避冲刺：短暂接管水平速度
    if (state.dashT > 0) {
      state.dashT -= dt;
      state.vel.x = state.dashVX;
      state.vel.z = state.dashVZ;
      if (Math.random() < 0.9) {
        emit(state.pos.x + (Math.random() - 0.5) * 0.4, state.pos.y + 0.4 + Math.random() * 1.1, state.pos.z + (Math.random() - 0.5) * 0.4,
          -state.dashVX * 0.1, 0.4, -state.dashVZ * 0.1, 0.55, 0.32, windCol);
      }
    }

    // 跳跃 / 起飞
    if (ctrl.jump) {
      if (state.flying) {
        // 空中再按空格：不做处理，上升交给长按
      } else if (state.onGround && !swimming) {
        state.vy = 8.2;
        state.onGround = false;
        state.jumps = 1;
        state.landed = false;
        for (let i = 0; i < 6; i++) {
          emit(state.pos.x + (Math.random() - 0.5) * 0.5, state.pos.y + 0.05, state.pos.z + (Math.random() - 0.5) * 0.5,
            (Math.random() - 0.5) * 2, 1.5 + Math.random(), (Math.random() - 0.5) * 2, 0.5, 0.5, dustCol);
        }
        state.jumpEvent = true;
      } else if (!state.onGround && state.jumps < 2) {
        state.vy = 7.0;
        state.jumps = 2;
        state.jumpEvent = true;
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          emit(state.pos.x + Math.cos(a) * 0.2, state.pos.y + 0.5, state.pos.z + Math.sin(a) * 0.2,
            Math.cos(a) * 2.4, 0.6 + Math.random(), Math.sin(a) * 2.4, 0.55, 0.45, dustCol);
        }
      } else {
        // 二段跳后再按一次：起飞
        state.flying = true;
        state.flyT = 0;
        state.jumps = 3;
        state.vy = Math.max(state.vy, 3.2);
        state.jumpEvent = true;
        state.flyEvent = true;
        for (let i = 0; i < 22; i++) {
          const a = Math.random() * Math.PI * 2;
          emit(state.pos.x + Math.cos(a) * 0.35, state.pos.y + 0.6, state.pos.z + Math.sin(a) * 0.35,
            Math.cos(a) * 3.4, 1.2 + Math.random() * 2.4, Math.sin(a) * 3.4, 0.85, 0.7, dustCol);
        }
      }
    }

    // 重力 / 飞行
    if (state.flying) {
      state.flyT += dt;
      let vyT = 0;
      if (ctrl.jumpHold) vyT = 8.5;
      else if (ctrl.sprint) vyT = -11.0;
      else if (!state.onGround) vyT = Math.sin(state.flyT * 1.7) * 0.55;   // 轻微悬停起伏
      state.vy = THREE.MathUtils.lerp(state.vy, vyT, Math.min(1, dt * 4.2));
      state.pos.y += state.vy * dt;
      if (state.pos.y > 132) {
        state.pos.y = THREE.MathUtils.lerp(state.pos.y, 132, Math.min(1, dt * 6));
        state.vy = Math.min(state.vy, 0.4);
      }
      const gNow = heightAt(state.pos.x, state.pos.z);
      const landY = Math.max(gNow, WATER_LEVEL - 0.05);
      if (state.pos.y <= landY + 0.06) {
        // 落地：退出飞行（落水面时直接进入游泳状态）
        const hitWater = gNow < WATER_LEVEL;
        state.pos.y = landY;
        state.vy = 0;
        state.flying = false;
        state.onGround = true;
        state.jumps = 0;
        state.landed = true;
        state.landPower = 0.55;
        const col = hitWater ? splashCol : dustCol;
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * Math.PI * 2;
          emit(state.pos.x + Math.cos(a) * 0.4, landY + 0.05, state.pos.z + Math.sin(a) * 0.4,
            Math.cos(a) * (2 + Math.random() * 2), (hitWater ? 1.6 : 0.5) + Math.random(), Math.sin(a) * (2 + Math.random() * 2), 0.8, 0.65, col);
        }
      }
      // 风痕：飞行时在身后拉出细线粒子
      const fw = Math.hypot(state.vel.x, state.vel.z) + Math.abs(state.vy);
      if (fw > 6 && Math.random() < 0.9) {
        const back = 0.55 + Math.random() * 0.6;
        emit(
          state.pos.x - state.vel.x * 0.05, state.pos.y + 0.4 + (Math.random() - 0.5) * 1.1, state.pos.z - state.vel.z * 0.05,
          -state.vel.x * 0.22, -state.vy * 0.15 + 0.2, -state.vel.z * 0.22,
          0.55 + Math.random() * 0.45, 0.42, windCol,
        );
        if (Math.random() < 0.35) {
          emit(state.pos.x + (Math.random() - 0.5) * 1.6, state.pos.y + 0.2 + Math.random() * 0.6, state.pos.z + (Math.random() - 0.5) * 1.6,
            -state.vel.x * 0.1, 0.5, -state.vel.z * 0.1, 0.4, 0.5, windCol);
        }
      }
    } else if (!state.onGround) {
      state.vy -= (swimming ? 4 : 20) * dt;
      state.pos.y += state.vy * dt;
      if (state.pos.y <= ground && state.vy <= 0) {
        const impact = -state.vy;
        state.pos.y = ground;
        state.vy = 0;
        state.onGround = true;
        state.jumps = 0;
        state.landed = true;
        state.landPower = Math.min(1, impact / 12);
        if (state.inWater) {
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            emit(state.pos.x + Math.cos(a) * 0.3, WATER_LEVEL + 0.05, state.pos.z + Math.sin(a) * 0.3,
              Math.cos(a) * 3.2, 2.2 + Math.random() * 2, Math.sin(a) * 3.2, 0.75, 0.7, splashCol);
          }
        } else if (impact > 4) {
          for (let i = 0; i < 10; i++) {
            const a = Math.random() * Math.PI * 2;
            emit(state.pos.x + Math.cos(a) * 0.35, ground + 0.05, state.pos.z + Math.sin(a) * 0.35,
              Math.cos(a) * 2.2, 0.6 + Math.random(), Math.sin(a) * 2.2, 0.6, 0.55, dustCol);
          }
        }
      }
    } else if (swimming) {
      state.pos.y = THREE.MathUtils.lerp(state.pos.y, WATER_LEVEL - 0.25, Math.min(1, dt * 4));
    }

    // 水平位移
    state.pos.x += state.vel.x * dt;
    state.pos.z += state.vel.z * dt;

    // 边界与地形贴合
    const rr = Math.hypot(state.pos.x, state.pos.z);
    if (rr > WORLD.playR) {
      const k = WORLD.playR / rr;
      state.pos.x *= k;
      state.pos.z *= k;
      state.vel.x *= 0.2; state.vel.z *= 0.2;
    }

    if (state.onGround) {
      const g2 = heightAt(state.pos.x, state.pos.z);
      state.pos.y = THREE.MathUtils.lerp(state.pos.y, g2, Math.min(1, dt * 18));
      // 下坡不脱离地面
      state.pos.y = Math.max(state.pos.y, g2 - 0.35);
    }

    resolveColliders();

    // 朝向
    const hv = Math.hypot(state.vel.x, state.vel.z);
    state.speed = hv;
    if (hv > 0.4) {
      const want = Math.atan2(state.vel.x, state.vel.z);
      let diff = want - state.faceYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      state.faceYaw += diff * Math.min(1, dt * 11);
    }

    // 动画相位
    const stride = state.onGround ? hv : 0;
    state.phase += stride * dt * 2.05;

    // 飞行侧倾：按 A/D 压机身（左按左倾、右按右倾，滚转轴在 body 上）
    const bankT = state.flying ? ctrl.x * 0.45 : 0;
    state.bank = THREE.MathUtils.lerp(state.bank, bankT, Math.min(1, dt * 4.5));

    // 脚步声节奏
    if (state.onGround && hv > 1.2) {
      state.stepTimer -= dt * (hv / 6.4);
      if (state.stepTimer <= 0) {
        state.stepTimer = 0.46;
        state.stepEvent = state.inWater ? 'water' : 'grass';
        if (!state.inWater && Math.random() > 0.5) {
          emit(state.pos.x, state.pos.y + 0.06, state.pos.z, 0, 0.35, 0, 0.35, 0.4, dustCol);
        }
      }
    }

    // 站位姿态
    root.position.copy(state.pos);
    root.rotation.y = state.faceYaw;
    animate(dt, hv);
  }

  /* ---------------- 战斗动作 ---------------- */
  function playAttack(heavy = false) {
    state.action = { kind: 'slash', t: 0, dur: heavy ? 0.72 : 0.52, heavy };
    state.actionT = 0;
    heldSword.visible = true;
    sword.visible = false;
  }

  function playCast(kind = 'fire') {
    state.action = { kind: 'cast', t: 0, dur: 0.42, castKind: kind, heavy: false };
    state.actionT = 0;
  }

  /* ---------------- 动画 ---------------- */
  const breathe = { t: 0 };
  function animate(dt, speed) {
    breathe.t += dt;
    const p = state.phase;
    const airborne = !state.onGround;
    const runK = Math.min(1, speed / 8);
    hips.rotation.x = 0;
    if (!state.flying) cloak.rotation.x *= 0.90;

    // 躯干呼吸 / 奔跑前倾
    body.position.y = Math.sin(p * 2) * 0.035 * runK + (airborne ? 0.02 : 0);
    body.rotation.x = airborne ? -0.05 : -0.1 * runK;
    body.rotation.z = 0;
    hips.rotation.z = Math.sin(p) * 0.035 * runK;

    if (state.flying) {
      // 飞行姿态：整机"航向姿态"（俯仰 + 滚转）统统放在 body 层，
      // hips 只做腰部微调——之前把前倾塞进 hips，腿和上身各转一次，整个人是歪的
      const sp = Math.min(1, Math.hypot(state.vel.x, state.vel.z) / 15);
      // 悬停也保持一点"滑翔"底子（0.42），否则停在空中时腿是笔直下垂的，像吊着
      const travel = THREE.MathUtils.clamp(0.42 + sp * 0.88, 0, 1);
      const climb = THREE.MathUtils.clamp(-state.vy * 0.05, -0.30, 0.42);
      const pitchT = (0.92 + climb) * travel;
      state.flyPitch = THREE.MathUtils.lerp(state.flyPitch ?? 0, pitchT, Math.min(1, dt * 7));
      state.flyRoll = THREE.MathUtils.lerp(state.flyRoll ?? 0, state.bank, Math.min(1, dt * 7));
      body.rotation.x = state.flyPitch;
      body.rotation.z = state.flyRoll;
      body.position.y = 0.34 + Math.sin(breathe.t * 1.9) * 0.03;
      // 腰部：轻微反弓，飞行时躯干是被气流托住的感觉
      hips.rotation.x = 0.16 - state.flyPitch * 0.22;
      hips.rotation.z = 0;
      hips.position.y = 0.92;
      // 双腿后拖、脚背绷直
      legL.g.rotation.x = -0.30 - sp * 0.26 + Math.sin(breathe.t * 2.3) * 0.04;
      legR.g.rotation.x = -0.24 - sp * 0.26 + Math.sin(breathe.t * 2.3 + 0.7) * 0.04;
      legL.knee.rotation.x = 0.22 + sp * 0.18;
      legR.knee.rotation.x = 0.16 + sp * 0.18;
      // 双臂后掠成翼：上臂后展、肘微屈
      armL.g.rotation.x = -0.42 - sp * 0.34;
      armR.g.rotation.x = -0.42 - sp * 0.34;
      armL.g.rotation.z = 0.62 + Math.sin(breathe.t * 3.1) * 0.04;
      armR.g.rotation.z = -0.62 - Math.sin(breathe.t * 3.1 + 0.6) * 0.04;
      armL.elbow.rotation.x = -0.30;
      armR.elbow.rotation.x = -0.30;
      // 抬头：抵消机身俯角，眼睛始终看航向
      neck.rotation.x = -0.42 - state.flyPitch * 0.42;
      cloak.rotation.x = THREE.MathUtils.lerp(cloak.rotation.x, -1.15 - sp * 0.25, 0.16);
      if (!state.flyEventDone) state.flyEventDone = true;
    } else if (airborne) {
      const tuck = state.vy > 0 ? 1 : 0.6;
      legL.g.rotation.x = -0.75 * tuck;
      legR.g.rotation.x = -0.35 * tuck;
      legL.knee.rotation.x = 1.1 * tuck;
      legR.knee.rotation.x = 0.55 * tuck;
      armL.g.rotation.x = -1.5; armR.g.rotation.x = -1.2;
      armL.g.rotation.z = 0.55; armR.g.rotation.z = -0.5;
      armL.elbow.rotation.x = -0.7; armR.elbow.rotation.x = -0.5;
      neck.rotation.x = -0.08;
    } else {
      const s = Math.sin(p), c = Math.cos(p);
      legL.g.rotation.x = s * (0.55 + runK * 0.45) * runK;
      legR.g.rotation.x = -s * (0.55 + runK * 0.45) * runK;
      legL.knee.rotation.x = Math.max(0, -s) * (0.5 + runK * 0.9) + 0.05;
      legR.knee.rotation.x = Math.max(0, s) * (0.5 + runK * 0.9) + 0.05;
      armL.g.rotation.x = -s * (0.45 + runK * 0.6) * runK - (1 - runK) * 0.06;
      armR.g.rotation.x = s * (0.45 + runK * 0.6) * runK - (1 - runK) * 0.06;
      armL.g.rotation.z = 0.12 + runK * 0.1;
      armR.g.rotation.z = -0.12 - runK * 0.1;
      armL.elbow.rotation.x = -0.25 - runK * 0.85 - Math.max(0, s) * 0.4;
      armR.elbow.rotation.x = -0.25 - runK * 0.85 - Math.max(0, -s) * 0.4;
      // 落地缓冲
      if (state.landPower > 0) {
        const k = state.landPower;
        hips.position.y = 0.92 - k * 0.16;
        legL.knee.rotation.x += k * 0.8;
        legR.knee.rotation.x += k * 0.8;
        state.landPower *= Math.max(0, 1 - dt * 6);
      } else {
        hips.position.y = 0.92 + Math.sin(breathe.t * 1.6) * 0.008 * (1 - runK);
      }
      neck.rotation.x = 0.05 * runK;
    }

    // 动作覆盖（挥剑 / 施法）
    if (state.action) {
      const a = state.action;
      a.t += dt;
      const p = Math.min(1, a.t / a.dur);
      if (a.kind === 'slash') {
        const wind = 0.30, strike = 0.62;
        let x;
        if (p < wind) {
          const k = p / wind;
          x = THREE.MathUtils.lerp(-0.3, a.heavy ? -2.5 : -2.15, k * k);
          body.rotation.y = THREE.MathUtils.lerp(0, 0.55, k);
        } else if (p < strike) {
          const k = (p - wind) / (strike - wind);
          const e = 1 - Math.pow(1 - k, 3);
          x = THREE.MathUtils.lerp(a.heavy ? -2.5 : -2.15, 1.05, e);
          body.rotation.y = THREE.MathUtils.lerp(0.55, -0.85, e);
        } else {
          const k = (p - strike) / (1 - strike);
          x = THREE.MathUtils.lerp(1.05, -0.3, k * k);
          body.rotation.y = THREE.MathUtils.lerp(-0.85, 0, k);
        }
        armR.g.rotation.x = x;
        armR.g.rotation.z = -0.45 + Math.sin(p * Math.PI) * 0.5;
        armR.elbow.rotation.x = -0.35 - Math.sin(p * Math.PI) * 0.25;
        armL.g.rotation.x = -0.2 - Math.sin(p * Math.PI) * 0.9;
        armL.g.rotation.z = 0.2;
        hips.rotation.z = Math.sin(p * Math.PI) * -0.06;
      } else {
        // 施法：右手前推，左手护身
        const k = Math.sin(Math.min(1, p / 0.55) * Math.PI * 0.5);
        armR.g.rotation.x = -1.55 - k * 0.25;
        armR.g.rotation.z = -0.28;
        armL.g.rotation.x = -0.55 - k * 0.3;
        armL.g.rotation.z = 0.42;
        armR.elbow.rotation.x = -0.18;
        armL.elbow.rotation.x = -0.55;
        body.rotation.x = -0.08 * k;
        body.position.y += Math.sin(p * Math.PI) * 0.02;
      }
      if (p >= 1) {
        state.action = null;
        heldSword.visible = false;
        sword.visible = true;
        body.rotation.y = 0;
      }
    }

    // 披风形变
    const attr = cloak.geometry.attributes.position;
    const arr = attr.array;
    const t = breathe.t;
    for (let i = 0; i < attr.count; i++) {
      const bx = cloakBase[i * 3], by = cloakBase[i * 3 + 1];
      const down = Math.max(0, -by / 0.80);
      const wind = Math.sin(t * 2.4 + down * 3.2 + bx * 4.5) * 0.05
                 + Math.sin(t * 4.1 + down * 5.0) * 0.022;
      const drag = speed * 0.012 * down * down;
      const lift = Math.max(0, -state.vy) * 0.01 * down;
      arr[i * 3] = bx * (1 + down * 0.22);
      arr[i * 3 + 1] = by + lift * 0.4;
      arr[i * 3 + 2] = -0.16 * down - drag + wind - (airborne ? 0.05 : 0);
    }
    attr.needsUpdate = true;

    // 脚下阴影随高度衰减（高度超过 10m 完全消失，避免出现一个大方块）
    const air = Math.max(0, state.pos.y - (state.groundY ?? state.pos.y));
    shadowMesh.material.opacity = 0.46 * Math.max(0, 1 - air / 9);
    shadowMesh.scale.setScalar(1.25 + Math.min(air, 5) * 0.10);
    shadowMesh.visible = shadowMesh.material.opacity > 0.02;

    // 粒子
    for (let i = 0; i < P_MAX; i++) {
      if (pLife[i] > 0) {
        pLife[i] -= dt;
        pVel[i * 3 + 1] -= 1.2 * dt;
        pPos[i * 3] += pVel[i * 3] * dt;
        pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
        pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
        pAlpha[i] = Math.max(0, Math.min(1, pLife[i] * 2.2));
      } else {
        pAlpha[i] = 0;
      }
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aAlpha.needsUpdate = true;
    pGeo.attributes.aColor.needsUpdate = true;
    pGeo.attributes.aSize.needsUpdate = true;
  }

  // 初始朝向
  root.position.copy(state.pos);
  root.rotation.y = state.faceYaw;

  /* 闪避冲刺：朝给定方向冲 0.2s，并给 0.34s 无敌帧 */
  function dash(dx, dz, speed = 26) {
    const l = Math.hypot(dx, dz);
    if (l < 1e-4) { dx = Math.sin(state.faceYaw); dz = Math.cos(state.faceYaw); } else { dx /= l; dz /= l; }
    state.dashVX = dx * speed;
    state.dashVZ = dz * speed;
    state.dashT = 0.20;
    state.iframes = 0.34;
    state.faceYaw = Math.atan2(dx, dz);
    for (let i = 0; i < 12; i++) {
      emit(state.pos.x + (Math.random() - 0.5) * 0.6, state.pos.y + 0.2 + Math.random() * 1.2, state.pos.z + (Math.random() - 0.5) * 0.6,
        -dx * (2 + Math.random() * 3), 0.5 + Math.random(), -dz * (2 + Math.random() * 3), 0.6, 0.35, windCol);
    }
  }

  return { root, state, particles, update, playAttack, playCast, setColliders, dash };
}






