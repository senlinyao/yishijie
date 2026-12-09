// 战斗与法术：三段剑击 · 火球 / 冰霜 / 雷击 / 风刃 · 三种魔物 · 全程序化特效与音效
import * as THREE from '../vendor/three.module.js';
import { heightAt, WATER_LEVEL, TOWN, craterShape, smoothstep } from './terrain.js';
import { mulberry } from './sky.js';
import { sfx } from './audio.js';

const V3 = THREE.Vector3;

/* =========================================================
   粒子池（世界坐标，加色混合）
   ========================================================= */
function createSparks(scene, max = 900) {
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const alpha = new Float32Array(max);
  const size = new Float32Array(max);
  const vel = new Float32Array(max * 3);
  const life = new Float32Array(max);
  const lifeMax = new Float32Array(max);
  const grav = new Float32Array(max);
  let cursor = 0;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aAlpha; attribute float aSize; attribute vec3 aColor;
      varying float vA; varying vec3 vC;
      void main(){
        vA = aAlpha; vC = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize / max(-mv.z, 0.6) * 30.0;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA; varying vec3 vC;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.0, d) * vA;
        gl_FragColor = vec4(vC, a);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = 'combat-sparks';
  scene.add(points);

  function emit(x, y, z, vx, vy, vz, s, lifeS, color, g = 1.2) {
    const i = cursor % max; cursor++;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    life[i] = lifeS; lifeMax[i] = lifeS;
    size[i] = s; grav[i] = g;
    col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
    alpha[i] = 1;
  }

  function burst(p, count, color, power = 1, spread = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = (Math.random() - 0.2) * Math.PI;
      const sp = (1.6 + Math.random() * 4.2) * power;
      emit(p.x + (Math.random() - 0.5) * spread, p.y + (Math.random() - 0.5) * spread * 0.6,
        p.z + (Math.random() - 0.5) * spread,
        Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp + 1.4, Math.sin(a) * Math.cos(b) * sp,
        (0.28 + Math.random() * 0.5) * power, 0.35 + Math.random() * 0.5, color, 1.4);
    }
  }

  function update(dt) {
    for (let i = 0; i < max; i++) {
      if (life[i] > 0) {
        life[i] -= dt;
        vel[i * 3 + 1] -= grav[i] * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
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
   魔物
   ========================================================= */
const shared = {
  barBg: new THREE.MeshBasicMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.75, depthWrite: false }),
  barGeo: new THREE.PlaneGeometry(0.96, 0.075),
  spark: null,
};

function makeSlime() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x77c25c, roughness: 0.42, metalness: 0, emissive: 0x16360c, emissiveIntensity: 0.8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), skin);
  body.scale.set(1, 0.74, 1);
  body.position.y = 0.44;
  body.castShadow = true;
  g.add(body);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x101a10, roughness: 0.3 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), eyeMat);
    eye.position.set(0.19 * s, 0.55, 0.46);
    g.add(eye);
  }
  return { group: g, body, skin, animType: 'slime' };
}

function makeBoar() {
  // 造型：低伏的长身野猪 —— 拱背、短脸、獠牙、四条有蹄的粗腿
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0x8a6b4f, roughness: 0.95, metalness: 0 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a3726, roughness: 0.92 });
  const bristle = new THREE.MeshStandardMaterial({ color: 0x3a2b1e, roughness: 0.9 });
  const tuskM = new THREE.MeshStandardMaterial({ color: 0xe0d2b2, roughness: 0.5 });

  // 躯干：前后两段，肩部拱起
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), fur);
  body.scale.set(0.70, 0.66, 1.18);
  body.position.set(0, 0.78, -0.06);
  body.castShadow = true;
  g.add(body);
  const hump = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), fur);
  hump.scale.set(0.66, 0.62, 0.62);
  hump.position.set(0, 0.92, 0.30);
  hump.castShadow = true;
  g.add(hump);
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), fur);
  rump.scale.set(0.62, 0.58, 0.55);
  rump.position.set(0, 0.80, -0.52);
  g.add(rump);
  // 颈：从肩往头的斜面
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.33, 0.34, 10), fur);
  neck.rotation.x = 0.42;
  neck.position.set(0, 0.86, 0.62);
  g.add(neck);
  // 鬃毛：一排竖起的硬毛
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.20 + (i % 3) * 0.05, 5), bristle);
    b.position.set(0, 1.14 - i * 0.012, 0.34 - i * 0.14);
    b.rotation.x = -0.22 - i * 0.07;
    g.add(b);
  }
  // 头：短脸、方下颌
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 9), fur);
  head.scale.set(1.0, 0.92, 1.20);
  head.position.set(0, 0.84, 0.92);
  head.castShadow = true;
  g.add(head);
  const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), fur);
  cheek.scale.set(1.05, 0.9, 0.95);
  cheek.position.set(0, 0.72, 0.98);
  g.add(cheek);
  // 吻部：短粗的圆台 + 鼻头
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.105, 0.26, 9), dark);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.72, 1.20);
  g.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), dark);
  nose.scale.set(1.15, 0.9, 0.7);
  nose.position.set(0, 0.72, 1.33);
  g.add(nose);
  for (const s of [-1, 1]) {
    // 獠牙，从嘴角向上弯
    const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.20, 6), tuskM);
    tusk.position.set(0.10 * s, 0.68, 1.18);
    tusk.rotation.set(-0.55, 0, 0.22 * s);
    g.add(tusk);
    // 耳：贴头的三角
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.17, 5), dark);
    ear.position.set(0.155 * s, 0.99, 0.82);
    ear.rotation.set(0.15, 0, 0.42 * s);
    g.add(ear);
    // 眼
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.038, 7, 6), new THREE.MeshBasicMaterial({ color: 0xffcf7a }));
    eye.position.set(0.115 * s, 0.88, 1.02);
    g.add(eye);
  }
  // 后腿（动画里一起摆）
  const legs = [];
  for (const [sx, sz] of [[-1, 0.40], [1, 0.40], [-1, -0.44], [1, -0.44]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.052, 0.62, 8), sz > 0 ? fur : fur);
    leg.position.set(0.20 * sx, 0.31, sz);
    leg.castShadow = true;
    g.add(leg);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.10, 7), dark);
    hoof.position.set(0.20 * sx, 0.06, sz + 0.01);
    g.add(hoof);
    legs.push(leg);
  }
  // 尾：细短带毛束
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.42, 6), dark);
  tail.rotation.x = -1.15;
  tail.position.set(0, 0.86, -0.92);
  g.add(tail);
  return { group: g, body, skin: fur, legs, animType: 'boar' };
}

let haloTexture = null;
function getHalo() {
  if (haloTexture) return haloTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const rg = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 64, 64);
  haloTexture = new THREE.CanvasTexture(c);
  return haloTexture;
}

function makeWisp() {
  const g = new THREE.Group();
  const core = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x58c8ff, emissiveIntensity: 2.4, roughness: 0.4 });
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), core);
  orb.position.y = 1.15;
  g.add(orb);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getHalo(), color: 0x8fdcff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
  }));
  halo.scale.set(1.5, 1.5, 1);
  halo.position.y = 1.15;
  g.add(halo);
  const shards = [];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.TetrahedronGeometry(0.09), core);
    g.add(s);
    shards.push(s);
  }
  return { group: g, body: orb, skin: core, halo, shards, animType: 'wisp' };
}

const TYPES = {
  slime: { hp: 58, speed: 3.4, radius: 0.62, dmg: 8, aggro: 17, range: 1.9, cd: 1.2, barY: 1.25, make: makeSlime, col: new THREE.Color(0x86e070) },
  boar: { hp: 112, speed: 4.4, radius: 0.8, dmg: 15, aggro: 22, range: 2.4, cd: 1.7, barY: 1.6, make: makeBoar, col: new THREE.Color(0xc0703f) },
  wisp: { hp: 44, speed: 2.6, radius: 0.5, dmg: 9, aggro: 26, range: 15, cd: 2.5, barY: 1.9, make: makeWisp, col: new THREE.Color(0x9fe8ff) },
};

/* =========================================================
   主系统
   ========================================================= */
export function createCombat({ scene, player, camera, getYaw, terrain, grassList = [] }) {
  const rng = mulberry(90909);
  const root = new THREE.Group();
  root.name = 'combat';
  scene.add(root);

  const sparks = createSparks(scene, 900);
  shared.spark = sparks;

  const state = {
    hp: 100, hpMax: 100, mp: 100, mpMax: 100,
    dead: false,
    shake: 0,
    combo: 0, comboT: 0,
    invuln: 0,
    killCount: 0,
    hitFlash: 0,
    fxCount: 0, // 特效触发计数（无头截图用来对齐时机）
    lastFx: '',
  };

  /* ---------------- 地面圈 / 剑光 / 爆炸 ---------------- */
  const ringGeo = new THREE.RingGeometry(0.86, 1.0, 40);
  const ringMatBase = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const rings = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(ringGeo, ringMatBase.clone());
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    root.add(m);
    rings.push({ mesh: m, t: 0, dur: 1, r0: 1, r1: 4, alpha: 1 });
  }
  function spawnRing(x, y, z, r0, r1, dur, alpha, color) {
    let slot = rings.find((r) => !r.mesh.visible) || rings[0];
    slot.mesh.position.set(x, y, z);
    slot.mesh.visible = true;
    slot.mesh.material.color.set(color);
    slot.t = 0; slot.dur = dur; slot.r0 = r0; slot.r1 = r1; slot.alpha = alpha;
  }
  function updateRings(dt) {
    for (const r of rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      const rr = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 2));
      r.mesh.scale.set(rr, rr, rr);
      r.mesh.material.opacity = r.alpha * (1 - k) * (1 - k);
      if (k >= 1) r.mesh.visible = false;
    }
  }

  // 半球爆闪：加法混合的球壳，从中心胀开再淡掉，草再高也盖不住
  const domeGeo = new THREE.SphereGeometry(1, 18, 12);
  const domes = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({
      color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    m.visible = false;
    root.add(m);
    domes.push({ mesh: m, t: 0, dur: 1, r0: 0.4, r1: 4, alpha: 0.6, y0: 0 });
  }
  function spawnDome(pos, r0, r1, dur, color, alpha, flat = 0.82) {
    let slot = domes.find((d) => !d.mesh.visible) || domes[0];
    slot.mesh.position.copy(pos);
    slot.mesh.visible = true;
    slot.mesh.material.color.set(color);
    slot.mesh.scale.set(r0, r0 * flat, r0);
    slot.t = 0; slot.dur = dur; slot.r0 = r0; slot.r1 = r1; slot.alpha = alpha; slot.flat = flat;
    slot.y0 = pos.y;
  }
  function updateDomes(dt) {
    for (const d of domes) {
      if (!d.mesh.visible) continue;
      d.t += dt;
      const k = Math.min(1, d.t / d.dur);
      const rr = d.r0 + (d.r1 - d.r0) * (1 - Math.pow(1 - k, 2.2));
      d.mesh.scale.set(rr, rr * (d.flat ?? 0.82), rr);
      d.mesh.material.opacity = d.alpha * Math.pow(1 - k, 1.6);
      if (k >= 1) d.mesh.visible = false;
    }
  }

  /* ---------------- 地形可破坏：法术在地面凿出弹坑 ---------------- */
  function impactDeform(x, z, r, depth, kind) {
    if (!terrain || !terrain.deform) return;
    terrain.deform(x, z, r, depth, kind);
    for (const g of grassList) if (g && g.refresh) g.refresh();
  }

  /* ---------------- 冰晶尖刺 ---------------- */
  const shardGeo = new THREE.ConeGeometry(0.30, 1, 5, 1, true);
  shardGeo.translate(0, 0.5, 0);
  const shardPool = [];
  for (let i = 0; i < 3; i++) {
    const grp = new THREE.Group(); grp.visible = false; root.add(grp);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xa9e0ff, roughness: 0.06, metalness: 0.15,
      emissive: 0x1f5d86, emissiveIntensity: 0.55,
      flatShading: true, transparent: true, opacity: 0.72,
    });
    const list = [];
    for (let k = 0; k < 9; k++) {
      const m = new THREE.Mesh(shardGeo, mat);
      grp.add(m);
      list.push({ m, h: 1, r: 1, delay: 0 });
    }
    shardPool.push({ grp, list, mat, t: 0, dur: 2.6, active: false });
  }
  function spawnShards(x, y, z, radius, power = 1) {
    const slot = shardPool.find((s) => !s.active) || shardPool[0];
    slot.active = true; slot.t = 0; slot.dur = 2.6;
    slot.grp.position.set(x, y, z);
    slot.grp.visible = true;
    slot.mat.opacity = 0.94;
    const n = slot.list.length;
    for (let i = 0; i < n; i++) {
      const s = slot.list[i];
      const a = (i / n) * Math.PI * 2 + rng() * 0.8;
      const rr = radius * (0.22 + 0.55 * Math.sqrt(rng()));
      s.m.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
      s.m.rotation.set((rng() - 0.5) * 0.32, rng() * 6.28, (rng() - 0.5) * 0.32);
      s.h = (1.45 + rng() * 1.3) * power;
      s.r = 0.40 + rng() * 0.42;
      s.delay = rng() * 0.2;
      s.m.scale.set(s.r, 0.001, s.r);
    }
  }
  function updateShards(dt) {
    for (const s of shardPool) {
      if (!s.active) continue;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      for (const sh of s.list) {
        const st = Math.max(0, Math.min(1, (s.t - sh.delay) / 0.22));
        const grow = 1 - Math.pow(1 - st, 3);
        const shrink = k > 0.74 ? Math.max(0, 1 - (k - 0.74) / 0.26) : 1;
        const xy = sh.r * (0.45 + 0.55 * shrink);
        sh.m.scale.set(xy, Math.max(0.001, sh.h * grow * shrink), xy);
      }
      s.mat.opacity = 0.94 * (1 - Math.max(0, k - 0.66) / 0.34);
      if (k >= 1) { s.active = false; s.grp.visible = false; }
    }
  }

  /* ---------------- 炸飞的碎石 / 熔岩块 ---------------- */
  const debrisGeo = new THREE.DodecahedronGeometry(0.17, 0);
  const debrisMat = new THREE.MeshStandardMaterial({ color: 0x2d2118, roughness: 0.9, emissive: 0xff4a10, emissiveIntensity: 0.55 });
  const debrisPool = [];
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(debrisGeo, debrisMat);
    m.visible = false; root.add(m);
    debrisPool.push({ m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), t: 0, life: 0 });
  }
  function spawnDebris(pos, count, power = 1) {
    for (let i = 0; i < count; i++) {
      const slot = debrisPool.find((d) => d.life <= 0);
      if (!slot) return;
      const a = rng() * 6.28;
      slot.m.position.copy(pos);
      slot.vel.set(Math.cos(a) * (3 + rng() * 6) * power, (5 + rng() * 7) * power, Math.sin(a) * (3 + rng() * 6) * power);
      slot.spin.set(rng() * 8, rng() * 8, rng() * 8);
      slot.life = 1.1 + rng() * 0.6; slot.t = 0;
      slot.m.scale.setScalar(0.26 + rng() * 0.42);
      slot.m.visible = true;
    }
  }
  function updateDebris(dt) {
    for (const d of debrisPool) {
      if (d.life <= 0) continue;
      d.t += dt;
      d.vel.y -= 11 * dt;
      d.m.position.addScaledVector(d.vel, dt);
      d.m.rotation.x += d.spin.x * dt; d.m.rotation.y += d.spin.y * dt; d.m.rotation.z += d.spin.z * dt;
      const gy = heightAt(d.m.position.x, d.m.position.z) + 0.12;
      if (d.m.position.y < gy) {
        d.m.position.y = gy;
        d.vel.y = Math.abs(d.vel.y) * 0.3; d.vel.x *= 0.6; d.vel.z *= 0.6;
      }
      if (d.t > d.life) { d.life = 0; d.m.visible = false; }
    }
  }

  /* ---------------- 弹坑网格：地形本身分辨率不够，单独盖一层高精度碗 ---------------- */
  const CR_N = 13, CR_A = 32;
  const craterPool = [];
  {
    const idx = [];
    for (let ri = 0; ri < CR_N - 1; ri++) {
      for (let ai = 0; ai < CR_A; ai++) {
        const a0 = ri * CR_A + ai, a1 = ri * CR_A + ((ai + 1) % CR_A);
        const b0 = (ri + 1) * CR_A + ai, b1 = (ri + 1) * CR_A + ((ai + 1) % CR_A);
        idx.push(a0, a1, b0, a1, b1, b0);
      }
    }
    const craterMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1.0, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
    });
    for (let i = 0; i < 5; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CR_N * CR_A * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CR_N * CR_A * 3), 3));
      geo.setIndex(idx.slice());
      const m = new THREE.Mesh(geo, craterMat);
      m.visible = false;
      m.frustumCulled = false;
      root.add(m);
      craterPool.push({ m, geo, t: 0, life: 0, active: false });
    }
  }
  // 必须在 deform 之前调用：用未破坏的地面高度铺这层碗
  function spawnCrater(x, z, radius, depth, kind = 'char') {
    const slot = craterPool.find((c) => !c.active) || craterPool[0];
    const pos = slot.geo.attributes.position, col = slot.geo.attributes.color;
    const c = new THREE.Color();
    for (let ri = 0; ri < CR_N; ri++) {
      const fr = ri / (CR_N - 1);
      for (let ai = 0; ai < CR_A; ai++) {
        const ang = (ai / CR_A) * Math.PI * 2;
        const rr = radius * 1.18 * fr;
        const px = x + Math.cos(ang) * rr;
        const pz = z + Math.sin(ang) * rr;
        const t = rr / radius;
        const h = heightAt(px, pz) + depth * craterShape(t) + 0.03
          + (Math.sin(ang * 6.0 + rr * 1.7) * 0.5 + Math.sin(rr * 3.3) * 0.5) * Math.abs(depth) * 0.09;
        const i3 = (ri * CR_A + ai) * 3;
        pos.array[i3] = px; pos.array[i3 + 1] = h; pos.array[i3 + 2] = pz;

        // 颜色：坑心焦黑 → 坑壁生土 → 外圈回到草色（接缝不露馅）
        const kIn = 1 - smoothstep(0.35, 1.12, t);      // 1 = 坑心
        const kEdge = smoothstep(1.02, 1.16, t);         // 1 = 外圈
        if (kind === 'frost') {
          c.setRGB(0.62 + kEdge * 0.02, 0.74 + kEdge * 0.02, 0.88);
          c.multiplyScalar(0.9 + kIn * 0.1);
        } else if (kind === 'dust') {
          c.setRGB(0.24 - kIn * 0.08, 0.19 - kIn * 0.07, 0.12 - kIn * 0.05);
        } else {
          c.setRGB(0.085 - kIn * 0.062, 0.068 - kIn * 0.050, 0.050 - kIn * 0.036);
        }
        // 坑口余烬：内壁透出一圈暗红，像刚烧过
        if (kind !== 'frost' && kind !== 'dust') {
          const emb = smoothstep(0.45, 0.92, t) * (1 - smoothstep(0.95, 1.12, t));
          c.r += 0.17 * emb; c.g += 0.04 * emb; c.b += 0.012 * emb;
        }
        if (kEdge > 0) {
          c.lerp(new THREE.Color(0.16, 0.19, 0.09), kEdge * 0.38);
        }
        col.array[i3] = c.r; col.array[i3 + 1] = c.g; col.array[i3 + 2] = c.b;
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    slot.geo.computeVertexNormals();
    slot.geo.computeBoundingSphere();
    slot.m.visible = true; slot.active = true; slot.t = 0; slot.life = 26;
  }
  function updateCraters(dt) {
    return;
    /* 坑一直留着 */
  }

  /* ---------------- 地面焦痕：从坑心向外爬的发光裂缝 ---------------- */
  const scarPool = [];
  {
    for (let i = 0; i < 26; i++) {
      const geo = new THREE.BufferGeometry();
      const N = 24;
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
      const idx = new Uint16Array((N - 1) * 6);
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff6a1e, transparent: true, opacity: 1,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.visible = false;
      root.add(m);
      scarPool.push({ m, geo, t: 0, life: 5, active: false });
    }
  }
  function spawnScar(x, z, ang, len, width, color, life) {
    const slot = scarPool.find((s) => !s.active);
    if (!slot) return;
    const posAttr = slot.geo.attributes.position;
    const idxAttr = slot.geo.index;
    const N = 24;
    let px = x, pz = z, a = ang;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      a += (rng() - 0.5) * 0.32;
      const r = len * t;
      px = x + Math.cos(a) * r;
      pz = z + Math.sin(a) * r;
      const w = width * (1 - t) * (1 - t) + 0.015;
      const py = heightAt(px, pz) + 0.06;
      const dx = Math.cos(a), dz = Math.sin(a);
      posAttr.array[i * 6 + 0] = px - dz * w;
      posAttr.array[i * 6 + 1] = py;
      posAttr.array[i * 6 + 2] = pz + dx * w;
      posAttr.array[i * 6 + 3] = px + dz * w;
      posAttr.array[i * 6 + 4] = py;
      posAttr.array[i * 6 + 5] = pz - dx * w;
      if (i > 0) {
        const b = (i - 1) * 6;
        idxAttr.array[b + 0] = (i - 1) * 2; idxAttr.array[b + 1] = i * 2; idxAttr.array[b + 2] = (i - 1) * 2 + 1;
        idxAttr.array[b + 3] = (i - 1) * 2 + 1; idxAttr.array[b + 4] = i * 2; idxAttr.array[b + 5] = i * 2 + 1;
      }
    }
    posAttr.needsUpdate = true;
    idxAttr.needsUpdate = true;
    slot.geo.computeBoundingSphere();
    slot.m.visible = true;
    slot.m.material.color.setHex(color);
    slot.m.material.opacity = 1;
    slot.active = true; slot.t = 0; slot.life = life || 6;
  }
  /* ---------------- 蓄力：按住不放，地上压出一支箭头 ---------------- */
  const charge = { active: false, kind: null, t: 0, max: 1.15 };
  function arrowTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    // 箭头朝下（贴到地面后指向前方）
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(128, 250);      // tip
      ctx.lineTo(196, 176);
      ctx.lineTo(158, 176);
      ctx.lineTo(158, 20);
      ctx.lineTo(98, 20);
      ctx.lineTo(98, 176);
      ctx.lineTo(60, 176);
      ctx.closePath();
    };
    ctx.fillStyle = 'rgba(20,13,8,0.86)';
    path(); ctx.fill();
    ctx.shadowColor = 'rgba(255,150,60,0.95)';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = 'rgba(255,186,104,0.98)';
    ctx.lineWidth = 7;
    path(); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,240,200,0.55)';
    ctx.lineWidth = 2.4;
    path(); ctx.stroke();
    // 内嵌的刻线
    ctx.strokeStyle = 'rgba(255,150,70,0.5)';
    ctx.lineWidth = 5;
    for (const y of [64, 112, 160]) {
      ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(196, y); ctx.stroke();
    }
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  }
  const arrowTex = arrowTexture();
  const arrowGeo = new THREE.PlaneGeometry(1.55, 2.35);
  arrowGeo.rotateX(-Math.PI / 2);
  const arrowMat = new THREE.MeshBasicMaterial({
    map: arrowTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
  });
  // 地面刻度：五段短线绕着脚排开，蓄力时一起向内收
  const tickGeo = new THREE.PlaneGeometry(0.26, 0.85);
  tickGeo.rotateX(-Math.PI / 2);
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0xffb974, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  const chargeTicks = [];
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(tickGeo, tickMat);
    m.renderOrder = 986;
    m.visible = false;
    root.add(m);
    chargeTicks.push(m);
  }

  const chargeRingMat = new THREE.MeshBasicMaterial({
    color: 0xffb15c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  const chargeRingGeo = new THREE.RingGeometry(0.90, 1.0, 64);
  chargeRingGeo.rotateX(-Math.PI / 2);
  const chargeRing = new THREE.Mesh(chargeRingGeo, chargeRingMat);
  chargeRing.renderOrder = 986;
  chargeRing.visible = false;
  root.add(chargeRing);

  function beginCharge(kind) {
    if (state.dead) return false;
    const def = spellDef[kind];
    if (!def || cd[kind] > 0 || state.mp < def.mp || charge.active) return false;
    charge.active = true; charge.kind = kind; charge.t = 0;
    return true;
  }
  function cancelCharge() {
    charge.active = false; charge.kind = null; charge.t = 0;
  }
  function releaseCharge(onlyKind) {
    if (!charge.active) return false;
    if (onlyKind && charge.kind !== onlyKind) return false;
    const kind = charge.kind;
    const p = Math.min(1, charge.t / charge.max);
    cancelCharge();
    return cast(kind, p);
  }
  function updateCharge(dt) {
    const p = charge.active ? Math.min(1, charge.t / charge.max) : 0;
    if (charge.active) {
      charge.t += dt;
      const fw = forwardVec();
      const pos = player.state.pos;
      const yaw = Math.atan2(fw.x, fw.z);
      const rad = 2.45 - p * 0.85;
      const sc = 0.75 + p * 0.85;
      for (let i = 0; i < chargeTicks.length; i++) {
        const m = chargeTicks[i];
        const a = yaw + (i - 2) * 0.34;
        const x = pos.x + Math.sin(a) * rad, z = pos.z + Math.cos(a) * rad;
        m.visible = true;
        m.position.set(x, heightAt(x, z) + 0.10, z);
        m.rotation.y = a;
        m.scale.set(sc, 1, sc);
      }
      tickMat.opacity = 0.22 + p * 0.68 + Math.sin(charge.t * 22) * 0.05 * p;
      chargeRing.visible = true;
      const rr = 2.6 - p * 1.25;
      chargeRing.position.set(pos.x, heightAt(pos.x, pos.z) + 0.1, pos.z);
      chargeRing.scale.set(rr, 1, rr);
      chargeRingMat.opacity = 0.25 + p * 0.5;
      chargeRingMat.color.setHex(p > 0.92 ? 0xfff0c8 : 0xff9a45);
    } else {
      if (chargeTicks[0].visible) {
        tickMat.opacity = Math.max(0, tickMat.opacity - dt * 6);
        chargeRingMat.opacity = Math.max(0, chargeRingMat.opacity - dt * 6);
        if (tickMat.opacity <= 0.01) {
          for (const m of chargeTicks) m.visible = false;
          chargeRing.visible = false;
        }
      }
    }
    const el = document.getElementById('chargeFill');
    if (el) {
      const box = document.getElementById('chargebar');
      if (box) box.classList.toggle('on', charge.active || tickMat.opacity > 0.02);
      el.style.width = `${(charge.active ? p : 0) * 100}%`;
    }
    if (charge.active && p > 0.98) {
      const sk = document.querySelector(`.skill[data-skill="${charge.kind}"]`);
      if (sk) sk.classList.add('pulse');
    }
  }


  /* ---------------- 地面裂纹：SDF 程序化裂缝 decal ---------------- */
  const crackDecals = [];
  {
    const SEG = 44, RINGS = 9;
    const verts = 1 + SEG * RINGS;
    for (let i = 0; i < 16; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
      geo.setAttribute('aLocal', new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
      const idx = [];
      for (let s = 0; s < SEG; s++) {
        const s2 = (s + 1) % SEG;
        idx.push(0, 1 + s, 1 + s2);
      }
      for (let r = 1; r < RINGS; r++) {
        const b = 1 + (r - 1) * SEG, n = 1 + r * SEG;
        for (let s = 0; s < SEG; s++) {
          const s2 = (s + 1) % SEG;
          idx.push(b + s, n + s, b + s2, b + s2, n + s, n + s2);
        }
      }
      geo.setIndex(idx);
      // 单位圆盘的 aLocal（-1..1），只建一次
      const loc = geo.attributes.aLocal;
      loc.array[0] = 0; loc.array[1] = 0;
      for (let r = 1; r <= RINGS; r++) {
        const rr = r / RINGS;
        for (let s = 0; s < SEG; s++) {
          const a = (s / SEG) * Math.PI * 2;
          const vi = 1 + (r - 1) * SEG + s;
          loc.array[vi * 2] = Math.cos(a) * rr;
          loc.array[vi * 2 + 1] = Math.sin(a) * rr;
        }
      }
      loc.needsUpdate = true;
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: true,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        uniforms: {
          uT: { value: 0 }, uA: { value: 1 },
          uColor: { value: new THREE.Color(0xff6a1e) }, uSeed: { value: 0 },
        },
        vertexShader: /* glsl */ `
          attribute vec2 aLocal;
          varying vec2 vL;
          void main(){ vL = aLocal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: /* glsl */ `
          uniform float uT; uniform float uA; uniform vec3 uColor; uniform float uSeed;
          varying vec2 vL;
          float hash(float n){ return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
          float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i.x + i.y * 57.0), hash(i.x + 1.0 + i.y * 57.0), f.x),
                       mix(hash(i.x + (i.y + 1.0) * 57.0), hash(i.x + 1.0 + (i.y + 1.0) * 57.0), f.x), f.y); }
          void main(){
            float r = length(vL);
            if (r > 1.0) discard;
            float a = atan(vL.y, vL.x);
            float crack = 0.0, halo = 0.0;
            for (int i = 0; i < 10; i++) {
              float fi = float(i);
              float ai = (fi / 10.0) * 6.28318 + hash(fi + uSeed * 37.0) * 0.65;
              float wob = sin(r * (8.0 + hash(fi + uSeed * 11.0) * 7.0) + fi * 2.1) * 0.05 * (0.35 + r);
              float da = a - ai + wob;
              da = mod(da + 3.14159, 6.28318) - 3.14159;
              float dist = abs(da) * r;
              float w = 0.030 * (1.0 - 0.72 * r) + 0.004;
              float r0 = 0.12 + hash(fi + uSeed * 5.0) * 0.55;
              float live = smoothstep(r0 - 0.06, r0 + 0.10, r);
              live *= 0.35 + 0.65 * n2(vL * 6.0 + fi);
              crack += smoothstep(w, 0.0, dist) * live;
              halo += exp(-dist * 9.0) * live * 0.55;
              // 二次斜插的枝裂
              float ds = abs(da - 0.16) * r;
              crack += smoothstep(w * 0.6, 0.0, ds) * live * 0.5 * step(0.55, hash(fi * 3.0 + uSeed));
            }
            crack = min(crack, 1.5);
            float reveal = smoothstep(1.05, 0.15, r / max(uT, 0.001));
            float heat = exp(-r * 3.4) * 0.9 * reveal;
            vec3 col = uColor * (crack * 3.4 + halo * 1.15) + uColor * heat * 0.85;
            float al = (crack * 0.9 + halo * 0.5 + heat * 0.55) * reveal * uA;
            gl_FragColor = vec4(col, clamp(al, 0.0, 1.0));
          }
        `,
      });
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.visible = false;
      m.renderOrder = 990;
      root.add(m);
      crackDecals.push({ m, mat, geo, t: 0, life: 6, dur: 0.65, active: false });
    }
  }
  function spawnCrackDecal(x, z, radius, color, life = 6) {
    const slot = crackDecals.find((s) => !s.active);
    if (!slot) return;
    const posAttr = slot.geo.attributes.position;
    const loc = slot.geo.attributes.aLocal.array;
    posAttr.array[0] = x; posAttr.array[1] = heightAt(x, z) + 0.14; posAttr.array[2] = z;
    for (let i = 1; i < posAttr.count; i++) {
      const lx = loc[i * 2] * radius, lz = loc[i * 2 + 1] * radius;
      posAttr.array[i * 3 + 0] = x + lx;
      posAttr.array[i * 3 + 1] = heightAt(x + lx, z + lz) + 0.14;
      posAttr.array[i * 3 + 2] = z + lz;
    }
    posAttr.needsUpdate = true;
    slot.geo.computeBoundingSphere();
    slot.mat.uniforms.uColor.value.setHex(color);
    slot.mat.uniforms.uSeed.value = rng() * 9.0;
    slot.mat.uniforms.uT.value = 0;
    slot.mat.uniforms.uA.value = 1;
    slot.m.visible = true;
    slot.active = true; slot.t = 0; slot.life = life;
  }
  function updateCrackDecals(dt) {
    for (const s of crackDecals) {
      if (!s.active) continue;
      s.t += dt;
      s.mat.uniforms.uT.value = Math.min(1, s.t / s.dur);
      const k = s.t / s.life;
      s.mat.uniforms.uA.value = 1 - k * k;
      if (k >= 1) { s.active = false; s.m.visible = false; }
    }
  }

  function spawnScarFan(x, z, count, len, color, life) {
    spawnCrackDecal(x, z, len, color, life);
  }
  function updateScars(dt) {
    for (const s of scarPool) {
      if (!s.active) continue;
      s.t += dt;
      const k = s.t / s.life;
      s.m.material.opacity = Math.max(0, 0.7 * (1 - k * k));
      if (k >= 1) { s.active = false; s.m.visible = false; }
    }
  }

  /* ---------------- 施法法阵：地面上的旋转符文圈 ---------------- */
  function sigilTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const cx = 128, cy = 128;
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.shadowColor = 'rgba(255,255,255,0.85)'; ctx.shadowBlur = 7;
    for (const [r, w] of [[122, 5.2], [112, 2.2], [86, 4.2], [50, 2.6]]) {
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.2832); ctx.stroke();
    }
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * 6.2832;
      const r0 = 116, r1 = i % 4 === 0 ? 100 : 106;
      ctx.lineWidth = i % 4 === 0 ? 5.4 : 2.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    for (const off of [0, Math.PI / 3]) {
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = off + (i * 2 * Math.PI) / 3;
        const x = cx + Math.cos(a) * 84, y = cy + Math.sin(a) * 84;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.2832;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40, 7.5, 0, 6.2832); ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const sigilTex = sigilTexture();
  const sigilGeo = new THREE.CircleGeometry(1, 56);
  const sigils = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(sigilGeo, new THREE.MeshBasicMaterial({
      map: sigilTex, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
      side: THREE.DoubleSide,
    }));
    m.renderOrder = 998;
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    root.add(m);
    sigils.push({ m, t: 0, dur: 1, rad: 5, active: false, spin: 0 });
  }
  function spawnSigil(x, z, radius, color, life = 1.0, withBeam = true) {
    const slot = sigils.find((s) => !s.active) || sigils[0];
    slot.active = true; slot.t = 0; slot.dur = life; slot.rad = radius;
    slot.spin = (rng() - 0.5) * 1.4;
    slot.m.position.set(x, heightAt(x, z) + 0.12, z);
    slot.m.material.color.setHex(color);
    slot.m.visible = true;
    slot.m.scale.setScalar(radius * 0.35);
    if (withBeam) spawnBeam(x, heightAt(x, z) + 0.05, z, color, life);
  }

  /* 法阵上方的光柱，让落点在远处也一眼看见 */
  const beamPool = [];
  {
    const g = new THREE.CylinderGeometry(0.40, 0.72, 9, 14, 1, true);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: 0xffa050, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      m.visible = false;
      root.add(m);
      beamPool.push({ m, t: 0, dur: 1, active: false });
    }
  }
  function spawnBeam(x, y, z, color, life) {
    const slot = beamPool.find((b) => !b.active) || beamPool[0];
    slot.active = true; slot.t = 0; slot.dur = life;
    slot.m.position.set(x, y + 4.5, z);
    slot.material = slot.m.material;
    slot.m.material.color.setHex(color);
    slot.m.visible = true;
    slot.m.scale.set(1, 0.2, 1);
  }
  function updateBeams(dt) {
    for (const b of beamPool) {
      if (!b.active) continue;
      b.t += dt;
      const k = Math.min(1, b.t / b.dur);
      const grow = Math.min(1, k / 0.25);
      b.m.scale.set(1 - k * 0.2, 0.2 + 0.8 * (1 - Math.pow(1 - grow, 3)), 1 - k * 0.2);
      b.m.material.opacity = 0.22 * (k < 0.2 ? k / 0.2 : 1) * (1 - Math.max(0, (k - 0.55) / 0.45));
      if (k >= 1) { b.active = false; b.m.visible = false; }
    }
  }
  function updateSigils(dt) {
    for (const s of sigils) {
      if (!s.active) continue;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      // 展开 → 保持 → 消失
      const grow = Math.min(1, k / 0.28);
      const sc = s.rad * (0.35 + 0.65 * (1 - Math.pow(1 - grow, 3)));
      s.m.scale.set(sc, sc, 1);
      s.m.rotation.z += dt * (0.6 + s.spin);
      const a = k < 0.16 ? k / 0.16 : k > 0.72 ? Math.max(0, 1 - (k - 0.72) / 0.28) : 1;
      s.m.material.opacity = 0.78 * a;
      if (k >= 1) { s.active = false; s.m.visible = false; }
    }
  }

  /* ---------------- 体积尾迹：沿视线 raymarch 的火焰烟柱 ---------------- */
  const volPool = [];
  {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOrigin: { value: new THREE.Vector3() },
          uHot: { value: new THREE.Color(0xffd98a) },
          uWarm: { value: new THREE.Color(0xff7a22) },
          uCool: { value: new THREE.Color(0xd82c05) },
          uInt: { value: 1 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vP;
          void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform vec3 uOrigin; uniform vec3 uHot; uniform vec3 uWarm; uniform vec3 uCool; uniform float uInt;
          varying vec3 vP;
          float hash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float noise(vec3 x){
            vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
          }
          float fbm(vec3 p){ float s = 0.0, a = 0.55;
            for (int i = 0; i < 3; i++){ s += a * noise(p); p *= 2.07; a *= 0.5; } return s; }
          void main(){
            vec3 ro = uOrigin;
            vec3 rd = normalize(vP - ro);
            float t0 = 0.0, t1 = 1e4;
            if (abs(rd.x) < 1e-5) { if (abs(ro.x) > 0.5) discard; }
            else { float a0 = (-0.5 - ro.x) / rd.x, a1 = (0.5 - ro.x) / rd.x;
              t0 = max(t0, min(a0, a1)); t1 = min(t1, max(a0, a1)); }
            if (abs(rd.y) < 1e-5) { if (abs(ro.y) > 0.5) discard; }
            else { float b0 = (-0.5 - ro.y) / rd.y, b1 = (0.5 - ro.y) / rd.y;
              t0 = max(t0, min(b0, b1)); t1 = min(t1, max(b0, b1)); }
            if (abs(rd.z) < 1e-5) { if (abs(ro.z) > 0.5) discard; }
            else { float c0 = (-0.5 - ro.z) / rd.z, c1 = (0.5 - ro.z) / rd.z;
              t0 = max(t0, min(c0, c1)); t1 = min(t1, max(c0, c1)); }
            t0 = max(t0, 0.0);
            if (t1 <= t0) discard;
            float span = t1 - t0;
            float stepLen = span / 14.0;
            vec3 acc = vec3(0.0);
            float thick = 0.0;
            for (int i = 0; i < 14; i++){
              vec3 p = ro + rd * (t0 + stepLen * (float(i) + 0.5));
              float h = clamp(0.5 - p.y, 0.0, 1.0);
              float rr = length(p.xz);
              float radial = exp(-rr * rr * 4.2);
              float n = fbm(p * 3.4 + vec3(0.0, uTime * 0.7, uTime * 0.15));
              float turb = 0.12 + 1.85 * n;
              float body = radial * turb * smoothstep(1.0, 0.10, h) * smoothstep(0.0, 0.05, h);
              body *= 0.55 + 0.85 * smoothstep(0.06, 0.5, h);
              vec3 col = mix(uHot, uWarm, smoothstep(0.0, 0.42, h));
              col = mix(col, uCool, smoothstep(0.42, 1.0, h));
              acc += col * body * (stepLen * 2.5);
              thick += body * stepLen;
            }
            gl_FragColor = vec4(acc * uInt, clamp(thick * 2.2, 0.0, 1.0));
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 992;
      root.add(mesh);
      volPool.push({ mesh, mat, t: 0, life: 1, len: 1, rad: 1, active: false, out: 0, outDur: 0.28, peak: 1, dying: false });
    }
  }
  const _vd = new V3(), _camL = new V3(), _up = new V3(0, 1, 0);
  function updateVolPos(slot, pos, dirV, len, rad) {
    _vd.copy(dirV).normalize();
    if (_vd.lengthSq() < 1e-6) _vd.set(0, 1, 0);
    slot.mesh.position.copy(pos).addScaledVector(_vd, -len * 0.5);
    slot.mesh.quaternion.setFromUnitVectors(_up, _vd);
    slot.mesh.scale.set(rad * 2, len, rad * 2);
  }
  function spawnVolTrail(pos, dirV, len, rad, life, inten = 1, hot = 0xfff2c0, warm = 0xff7a22, cool = 0xd82c05) {
    const slot = volPool.find((s) => !s.active);
    if (!slot) return null;
    slot.active = true; slot.t = 0; slot.life = life; slot.len = len; slot.rad = rad; slot.peak = inten;
    updateVolPos(slot, pos, dirV, len, rad);
    slot.mesh.visible = true;
    slot.mat.uniforms.uInt.value = inten;
    slot.mat.uniforms.uHot.value.setHex(hot);
    slot.mat.uniforms.uWarm.value.setHex(warm);
    slot.mat.uniforms.uCool.value.setHex(cool);
    slot.mat.uniforms.uTime.value = rng() * 12;
    return slot;
  }
  function killVolTrail(slot, dur = 0.28) {
    if (!slot || !slot.active || slot.dying) return;
    slot.dying = true; slot.out = dur; slot.outDur = dur;
  }
  function updateVolTrails(dt) {
    for (const s of volPool) {
      if (!s.active) continue;
      s.t += dt;
      s.mat.uniforms.uTime.value += dt;
      s.mesh.updateMatrixWorld();
      _camL.copy(camera.position);
      s.mesh.worldToLocal(_camL);
      s.mat.uniforms.uOrigin.value.copy(_camL);
      if (s.dying) {
        s.out = Math.max(0, s.out - dt);
        s.mat.uniforms.uInt.value = s.peak * (s.out / s.outDur);
        if (s.out <= 0) { s.active = false; s.dying = false; s.mesh.visible = false; }
        continue;
      }
      const k = s.t / s.life;
      const fade = k < 1 ? smoothstep(0.60, 1.0, k) : 1;
      s.mat.uniforms.uInt.value = s.peak * (1 - fade);
      if (k >= 1) { s.active = false; s.mesh.visible = false; }
    }
  }

  /* ---------------- 陨石：从天上砸进法阵 ---------------- */
  const meteorGeo = new THREE.IcosahedronGeometry(0.62, 1);
  const meteorMat = new THREE.MeshStandardMaterial({
    color: 0x1b120c, emissive: 0xff5a14, emissiveIntensity: 2.0,
    roughness: 0.95, metalness: 0.0, flatShading: true,
  });
  const meteors = [];
  function spawnMeteor(tgt, power = 1.3) {
    const mesh = new THREE.Mesh(meteorGeo, meteorMat);
    mesh.position.set(tgt.x - 4.0, tgt.y + 19, tgt.z - 3.0);
    mesh.scale.setScalar(1.75);
    root.add(mesh);
    const light = new THREE.PointLight(0xff7a2c, 10, 22, 2);
    mesh.add(light);
    meteors.push({ mesh, tgt: tgt.clone(), power, t: 0, speed: 17, vol: spawnVolTrail(mesh.position, new V3(4, -19, 3), 8.5, 1.35, 99, 0.72) });
  }
  function updateMeteors(dt) {
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.t += dt;
      m.speed += 16 * dt;                    // 越落越快
      const dir = m.tgt.clone().sub(m.mesh.position);
      const dist = dir.length();
      if (dist < 1.4) {
        explodeFire(m.tgt.clone(), m.power);
        killVolTrail(m.vol, 0.32);
        root.remove(m.mesh);
        meteors.splice(i, 1);
        continue;
      }
      dir.normalize();
      m.mesh.position.addScaledVector(dir, m.speed * dt);
      m.mesh.rotation.x += dt * 7; m.mesh.rotation.z += dt * 4.5;
      if (m.vol) updateVolPos(m.vol, m.mesh.position, dir, 7.4 + m.speed * 0.14, 1.30);
      // 拖尾：燃烧的碎屑 + 黑烟
      for (let n = 0; n < 4; n++) {
        sparks.emit(
          m.mesh.position.x + (rng() - 0.5) * 1.1,
          m.mesh.position.y + (rng() - 0.5) * 1.1,
          m.mesh.position.z + (rng() - 0.5) * 1.1,
          -dir.x * 2 + (rng() - 0.5) * 2, -dir.y * 0.5 + (rng() - 0.5) * 2, -dir.z * 2 + (rng() - 0.5) * 2,
          0.5 + rng() * 0.4, 1.2 + rng() * 1.8,
          new THREE.Color(n === 0 ? 0xfff0c0 : 0xff6a1e), 0.6,
        );
      }
      if (rng() < 0.22) {
        sparks.emit(m.mesh.position.x, m.mesh.position.y, m.mesh.position.z,
          (rng() - 0.5) * 1.4, 1.6, (rng() - 0.5) * 1.4, 1.1, 3.2, new THREE.Color(0x8d8378), 1.0);
      }
    }
  }

  /* ---------------- 爆炸火团贴图（柔和的径向爆燃，比球壳像火） ---------------- */
  function blastTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 63);
    g.addColorStop(0.0, 'rgba(255,252,235,1)');
    g.addColorStop(0.22, 'rgba(255,226,150,0.96)');
    g.addColorStop(0.46, 'rgba(255,152,54,0.72)');
    g.addColorStop(0.72, 'rgba(196,72,18,0.30)');
    g.addColorStop(1.0, 'rgba(90,24,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 44;
      const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
      const rg = ctx.createRadialGradient(x, y, 1, x, y, 10 + Math.random() * 20);
      rg.addColorStop(0, Math.random() > 0.5 ? 'rgba(255,246,214,0.5)' : 'rgba(255,150,60,0.42)');
      rg.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, 32, 0, 6.29); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const blastTex = blastTexture();
  const blastPool = [];
  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: blastTex, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    sp.visible = false; root.add(sp);
    blastPool.push({ sp, t: 0, life: 0.5, s0: 3, s1: 9 });
  }
  function spawnBlast(x, y, z, s0, s1, life = 0.5) {
    const slot = blastPool.find((b) => !b.sp.visible) || blastPool[0];
    slot.sp.position.set(x, y, z);
    slot.sp.visible = true;
    slot.sp.material.opacity = 1;
    slot.sp.scale.set(s0, s0, 1);
    slot.t = 0; slot.life = life; slot.s0 = s0; slot.s1 = s1;
  }
  function updateBlast(dt) {
    for (const b of blastPool) {
      if (!b.sp.visible) continue;
      b.t += dt;
      const k = Math.min(1, b.t / b.life);
      const sc = b.s0 + (b.s1 - b.s0) * (1 - Math.pow(1 - k, 2.4));
      b.sp.scale.set(sc, sc, 1);
      b.sp.material.opacity = Math.pow(1 - k, 1.5);
      if (k >= 1) b.sp.visible = false;
    }
  }

  /* ---------------- 尘土团（普通混合的软云，用于龙卷/裂地扬尘） ---------------- */
  function makeDustTex() {
    const S = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const rad = g.createRadialGradient(S / 2, S / 2, S * 0.06, S / 2, S / 2, S * 0.5);
    rad.addColorStop(0, 'rgba(255,255,255,0.92)');
    rad.addColorStop(0.45, 'rgba(255,255,255,0.52)');
    rad.addColorStop(0.78, 'rgba(255,255,255,0.16)');
    rad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rad;
    g.fillRect(0, 0, S, S);
    // 边缘打碎，别是规整的圆
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.283, r = S * (0.30 + Math.random() * 0.22);
      g.fillStyle = `rgba(0,0,0,${0.10 + Math.random() * 0.22})`;
      g.beginPath();
      g.ellipse(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, S * 0.06, S * 0.09, a, 0, 6.283);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    return new THREE.CanvasTexture(cv);
  }
  const dustTex = makeDustTex();
  const dustPool = [];
  for (let i = 0; i < 20; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: dustTex, transparent: true, opacity: 0, depthWrite: false,
      color: 0xbfae8e,
    }));
    sp.visible = false; root.add(sp);
    dustPool.push({ sp, t: 0, life: 1, s0: 1, s1: 3, vy: 0.4, drift: new V3() });
  }
  function spawnDust(x, y, z, s0, s1, life = 0.9, color = 0xbfae8e, driftX = 0, driftY = 0.5, driftZ = 0) {
    const slot = dustPool.find((b) => !b.sp.visible) || dustPool[0];
    slot.sp.position.set(x, y, z);
    slot.sp.material.color.setHex(color);
    slot.sp.material.opacity = 0.0;
    slot.sp.visible = true;
    slot.sp.scale.set(s0, s0, 1);
    slot.t = 0; slot.life = life; slot.s0 = s0; slot.s1 = s1;
    slot.drift.set(driftX, driftY, driftZ);
    slot.sp.material.rotation = Math.random() * 6.283;
    return slot;
  }
  function updateDust(dt) {
    for (const b of dustPool) {
      if (!b.sp.visible) continue;
      b.t += dt;
      const k = Math.min(1, b.t / b.life);
      const sc = b.s0 + (b.s1 - b.s0) * (1 - Math.pow(1 - k, 2.2));
      b.sp.scale.set(sc, sc, 1);
      b.sp.position.addScaledVector(b.drift, dt);
      // 起得快、落得慢
      b.sp.material.opacity = 0.62 * Math.sin(Math.min(1, k * 1.35) * Math.PI) * (1 - k * 0.35);
      b.sp.material.rotation += dt * 0.5;
      if (k >= 1) b.sp.visible = false;
    }
  }

  /* ---------------- 全屏闪光 ---------------- */
  let flashFx = 0;
  let flashFxCol = '255,240,210';
  function screenFlash(color, amount) {
    flashFxCol = color;
    flashFx = Math.max(flashFx, amount);
  }

  // 剑光弧
  const arcGeo = new THREE.RingGeometry(1.12, 1.29, 40, 1, -1.32, 2.64);
  {
    const pos = arcGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ang = Math.atan2(pos.getY(i), pos.getX(i));
      const t = Math.min(1, Math.max(0, (ang + 1.32) / 2.64));
      const w = Math.pow(Math.sin(Math.PI * t), 0.6);
      cols[i * 3] = w; cols[i * 3 + 1] = w; cols[i * 3 + 2] = w;
    }
    arcGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const arcs = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(arcGeo, new THREE.MeshBasicMaterial({ color: 0xdcefff, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.visible = false;
    root.add(m);
    arcs.push({ mesh: m, t: 0, dur: 0.26 });
  }
  function spawnArc(pos, yaw, heavy) {
    let slot = arcs.find((a) => !a.mesh.visible) || arcs[0];
    const a = slot.mesh;
    a.visible = true;
    const fw = new V3(Math.sin(player.state.faceYaw), 0, Math.cos(player.state.faceYaw));
    a.position.copy(pos).addScaledVector(fw, 0.62);
    a.position.y = pos.y + 1.02;
    a.rotation.set(0.42, yaw, 0);
    a.material.color.set(heavy ? 0xffd9a8 : 0xd8eeff);
    a.material.opacity = heavy ? 0.72 : 0.52;
    slot.t = 0;
    slot.dur = heavy ? 0.32 : 0.24;
    a.scale.setScalar(heavy ? 1.18 : 0.94);
    slot.heavy = heavy;
    slot.s0 = a.scale.x;
  }
  function updateArcs(dt) {
    for (const a of arcs) {
      if (!a.mesh.visible) continue;
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      a.mesh.material.opacity = (a.heavy ? 0.72 : 0.52) * Math.pow(1 - k, 1.25);
      const s = a.s0 * (1 + k * 0.16);
      a.mesh.scale.set(s, s, 1);
      if (k >= 1) a.mesh.visible = false;
    }
  }

  // 一个复用的爆炸点光
  const flash = new THREE.PointLight(0xffb066, 0, 26, 2);
  flash.position.set(0, 0, 0);
  scene.add(flash);
  let flashT = 0, flashDur = 1, flashPeak = 0;
  function popLight(pos, color, peak, dur) {
    flash.position.copy(pos);
    flash.color.set(color);
    flashPeak = peak; flashDur = dur; flashT = 0;
  }

  /* ---------------- 伤害数字 ---------------- */
  const dmgPool = [];
  for (let i = 0; i < 16; i++) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 64;
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
    spr.scale.set(0.62, 0.31, 1);
    spr.visible = false;
    spr.renderOrder = 999;
    root.add(spr);
    dmgPool.push({ spr, tex, canvas: c, t: 0, life: 0.9 });
  }
  function popDamage(pos, amount, kind = 'normal') {
    const slot = dmgPool.find((d) => !d.spr.visible) || dmgPool[0];
    const c = slot.canvas, ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    const txt = kind === 'crit' ? `${amount}!` : kind === 'player' ? `-${amount}` : `${amount}`;
    ctx.font = `bold ${kind === 'crit' ? 52 : 42}px "Songti SC", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(10,12,16,0.85)';
    ctx.strokeText(txt, 64, 34);
    ctx.fillStyle = kind === 'crit' ? '#ffd07a' : kind === 'player' ? '#ff8b7a' : '#f4f0e4';
    ctx.fillText(txt, 64, 34);
    slot.tex.needsUpdate = true;
    slot.spr.position.copy(pos).add(new V3((Math.random() - 0.5) * 0.5, 1.1, (Math.random() - 0.5) * 0.5));
    slot.spr.visible = true;
    slot.spr.material.opacity = 1;
    slot.spr.scale.set(0.62, 0.31, 1);
    slot.t = 0;
  }
  function updateDamage(dt) {
    for (const d of dmgPool) {
      if (!d.spr.visible) continue;
      d.t += dt;
      const k = d.t / d.life;
      d.spr.position.y += dt * 1.1;
      d.spr.material.opacity = 1 - k * k;
      const s = 0.62 * (1 + k * 0.35);
      d.spr.scale.set(s, s * 0.5, 1);
      if (k >= 1) d.spr.visible = false;
    }
  }

  /* ---------------- 魔物管理 ---------------- */
  const enemies = [];
  const MAX_ENEMIES = 14;
  const poolTypes = ['slime', 'slime', 'boar', 'wisp', 'slime', 'boar'];

  let shadowTex = null;
function getShadowTex() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const rg = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  rg.addColorStop(0, 'rgba(255,255,255,0.95)');
  rg.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}
const shadowMat = new THREE.MeshBasicMaterial({
  alphaMap: getShadowTex(), transparent: true, color: 0x0d130d, opacity: 0.5,
  depthWrite: false, blending: THREE.NormalBlending,
});
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

function buildEnemyGroup(T) {
  const model = T.make();
  const group = new THREE.Group();
  group.add(model.group);
  const barBg = new THREE.Mesh(shared.barGeo, shared.barBg);
  const barFg = new THREE.Mesh(shared.barGeo, new THREE.MeshBasicMaterial({ color: 0xd6473c }));
  barBg.position.y = T.barY; barFg.position.y = T.barY;
  barBg.renderOrder = 2; barFg.renderOrder = 3;
  barBg.visible = false; barFg.visible = false;
  group.add(barBg, barFg);
  // 接地阴影：把魔物“钉”在地面上
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.03;
  shadow.scale.setScalar(T.radius * 3.2);
  shadow.renderOrder = 1;
  group.add(shadow);
  return { group, model, barBg, barFg, shadow };
}

function makeEnemy(typeKey) {
  const T = TYPES[typeKey];
  const built = buildEnemyGroup(T);
  const g = built.group;
  root.add(g);
  return {
    type: typeKey, T, group: g, model: built.model,
    hp: T.hp, hpMax: T.hp,
    pos: new V3(0, -999, 0), vel: new V3(),
    home: new V3(),
    alive: false, respawn: 0,
    atkCd: 0, frozen: 0, stun: 0, hurt: 0,
    dir: 0, phase: Math.random() * 6.28,
    barBg: built.barBg, barFg: built.barFg, shadow: built.shadow,
    charge: 0, chargeCd: 2 + Math.random() * 3,
  };
}

  function placeEnemy(e, far = true) {
    const px = player.state.pos.x, pz = player.state.pos.z;
    for (let tries = 0; tries < 40; tries++) {
      const a = rng() * Math.PI * 2;
      const rr = far ? 20 + rng() * 45 : 8 + rng() * 16;
      const x = px + Math.cos(a) * rr;
      const z = pz + Math.sin(a) * rr;
      if (Math.hypot(x, z) > 330) continue;
      const h = heightAt(x, z);
      if (h < WATER_LEVEL + 0.6 || h > 30) continue;
      if (Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.r + 6) continue;
      const hx = heightAt(x + 1.5, z), hz = heightAt(x, z + 1.5);
      if (Math.abs(hx - h) + Math.abs(hz - h) > 1.8) continue;
      e.pos.set(x, h, z);
      e.home.copy(e.pos);
      e.alive = true;
      e.hp = e.hpMax;
      e.group.visible = true;
      e.group.scale.setScalar(1);
      e.group.position.copy(e.pos);
      e.barBg.visible = false; e.barFg.visible = false;
      e.frozen = 0; e.stun = 0; e.hurt = 0; e.charge = 0;
      return true;
    }
    return false;
  }

  for (let i = 0; i < MAX_ENEMIES; i++) {
    const e = makeEnemy(poolTypes[i % poolTypes.length]);
    e.group.visible = false;
    enemies.push(e);
  }

  function resetEnemyType(e, key) {
    root.remove(e.group);
    disposeGroup(e.group);
    const T = TYPES[key];
    const built = buildEnemyGroup(T);
    root.add(built.group);
    e.type = key; e.T = T; e.model = built.model; e.group = built.group;
    e.barBg = built.barBg; e.barFg = built.barFg; e.shadow = built.shadow;
    e.hpMax = T.hp; e.hp = T.hp;
  }

  function disposeGroup(g) {
    g.traverse((o) => {
      if (o.isMesh && o.material && o.material !== shared.barBg && o.material !== shadowMat) {
        o.material.dispose?.();
      }
    });
  }

  /* ---------------- 投射物 ---------------- */
  const projectiles = [];
  const fireGeo = new THREE.SphereGeometry(0.22, 12, 10);
  const fireCoreMat = new THREE.MeshBasicMaterial({ color: 0xffd07a });
  const fireShellMat = new THREE.MeshBasicMaterial({ color: 0xff6b2a, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false });

  function spawnFire(origin, dir) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(fireGeo, fireCoreMat);
    g.add(core);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 10), fireShellMat);
    g.add(shell);
    g.position.copy(origin);
    root.add(g);
    const light = new THREE.PointLight(0xff7a30, 6, 16, 2);
    g.add(light);
    projectiles.push({ kind: 'fire', group: g, pos: origin.clone(), vel: dir.clone().multiplyScalar(27), life: 2.4, dmg: 58, radius: 0.5, owner: 'player', t: 0 });
    sfx.fire();
  }

  /* ---------------- 黑洞：奇点 + 吸积盘 + 内爆 ---------------- */
  const singularities = [];
  function spawnSingularity(pos, power = 1) {
    const g = new THREE.Group();
    g.name = 'singularity';
    g.position.copy(pos);
    const R = 1.15 * power;
    // 事件视界：纯黑球（不参与光照，读起来就是个"洞"）
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.6, 26, 18),
      new THREE.MeshBasicMaterial({ color: 0x030108, depthWrite: true }),
    );
    g.add(core);
    // 视界外一圈紫色光壳（BackSide 做边缘光）
    const rim = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.78, 26, 18),
      new THREE.MeshBasicMaterial({
        color: 0x8a4bff, transparent: true, opacity: 0.45,
        blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false,
      }),
    );
    g.add(rim);
    // 吸积盘：两圈不同倾角，反向转
    const discs = [];
    for (let i = 0; i < 2; i++) {
      const geo = new THREE.RingGeometry(R * (0.95 + i * 0.42), R * (1.95 + i * 0.7), 64, 2);
      const mat = new THREE.MeshBasicMaterial({
        color: i ? 0xe4d2ff : 0xb98cff, transparent: true, opacity: i ? 0.42 : 0.6,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.rotation.set(-Math.PI / 2 + (i ? -0.62 : 0.24), i ? 0.7 : 0, i ? -0.6 : 0.2);
      g.add(m);
      discs.push({ m, spd: i ? -1.9 : 2.9 });
    }
    root.add(g);
    singularities.push({
      g, core, rim, discs, power, t: 0, life: 1.62, suckT: 0, tickT: 0, sparkT: 0,
      pos: pos.clone(), dead: false,
    });
    popLight(pos.clone(), 0x9a5bff, 26, 0.7);
    screenFlash('120,60,200', 0.16);
  }
  function updateSingularities(dt) {
    for (let i = singularities.length - 1; i >= 0; i--) {
      const s = singularities[i];
      s.t += dt;
      const grow = Math.min(1, s.t / 0.32) * (1 + 0.12 * Math.sin(s.t * 12));
      const k = Math.min(1, s.t / (s.life - 0.18));
      s.g.scale.setScalar(grow * (1 + k * 0.5));
      for (const d of s.discs) d.m.rotation.z += dt * d.spd;
      s.rim.material.opacity = 0.45 * (1 - k * 0.4);
      // 奇点悬空慢慢下沉
      s.g.position.y -= dt * 0.5;

      s.tickT += dt;
      const tick = s.tickT > 0.3;
      if (tick) s.tickT = 0;
      const c = s.g.position;
      const pullR = 11.5 * s.power;
      for (const e of enemies) {
        if (!e.alive) continue;
        const dx = c.x - e.pos.x, dz = c.z - e.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > pullR) continue;
        const w = 1 - Math.min(1, d / pullR);
        // 向心 + 切向，形成螺旋吸入
        e.pos.x += (dx / (d || 1)) * 11 * w * dt - (dz / (d || 1)) * 4 * w * dt;
        e.pos.z += (dz / (d || 1)) * 11 * w * dt + (dx / (d || 1)) * 4 * w * dt;
        if (tick) hurtEnemy(e, (5 + 9 * w) * s.power, 0, false, new THREE.Color(0xb98cff));
      }
      if (tick) {
        for (const b of bosses) {
          if (!b.alive) continue;
          const d = Math.hypot(c.x - b.pos.x, c.z - b.pos.z) - b.radius;
          if (d < pullR * 0.9) b.hit(16 * s.power, false, new THREE.Color(0xb98cff));
        }
      }

      // 被拽进去的碎屑：螺旋尾迹
      s.sparkT += dt;
      if (s.sparkT > 0.02 && s.t < s.life - 0.2) {
        s.sparkT = 0;
        const a = rng() * 6.2832, rr = s.power * (3.5 + rng() * 3.5);
        const sx = c.x + Math.cos(a) * rr, sz = c.z + Math.sin(a) * rr, sy = c.y + 0.6 + rng() * 2.2;
        sparks.emit(sx, sy, sz,
          -Math.cos(a) * 5.5 - Math.sin(a) * 3.2, (c.y - sy) * 1.2, -Math.sin(a) * 5.5 + Math.cos(a) * 3.2,
          0.32 + rng() * 0.3, 0.9 + rng() * 0.9,
          new THREE.Color(rng() < 0.5 ? 0xc9a6ff : 0x8f6bff), 0.35);
      }

      if (s.t >= s.life && !s.dead) {
        s.dead = true;
        // 内爆：黑闪 → 一圈紫白冲击环 + 塌陷坑
        const gy = heightAt(c.x, c.z);
        spawnCrater(c.x, c.z, 4.2 * s.power, 1.7 * s.power, 'char');
        impactDeform(c.x, c.z, 4.0 * s.power, 1.6 * s.power, 'char');
        spawnRing(c.x, Math.max(c.y, gy) + 0.05, c.z, 0.6, 9.5 * s.power, 0.7, 0.75, 0xd8b8ff);
        spawnRing(c.x, gy + 0.05, c.z, 0.3, 6.4 * s.power, 0.5, 0.55, 0x9a5bff);
        spawnBlast(c.x, Math.max(c.y, gy) + 1.0, c.z, 2.2 * s.power, 12 * s.power, 0.5);
        spawnDebris(new V3(c.x, gy + 0.5, c.z), Math.round(12 * s.power), 1.1 * s.power);
        sparks.burst(new V3(c.x, Math.max(c.y, gy) + 1.2, c.z), 40, new THREE.Color(0xc9a6ff), 2.0, 1.4);
        popLight(new V3(c.x, gy + 2.2, c.z), 0xb47bff, 40 * s.power, 0.8);
        screenFlash('150,90,255', 0.4);
        sfx.boom();
        state.shake = Math.max(state.shake, 0.95);
        for (const e of enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(e.pos.x - c.x, e.pos.z - c.z);
          if (d < 6.0 * s.power) {
            hurtEnemy(e, (78 - 26 * (d / (6.0 * s.power))) * s.power, 2.4, true, new THREE.Color(0xb98cff));
            e.pos.y += 0.9;
          }
        }
        hitBosses(new V3(c.x, gy, c.z), 6.2 * s.power, 72 * s.power, false, new THREE.Color(0xb98cff));
        root.remove(s.g);
        s.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        singularities.splice(i, 1);
      }
    }
  }

  /* ---------------- 裂地：切出一道沟 ---------------- */
  function cutGround(from, dir, len, power = 1, charge01 = 0) {
    const step = 2.0;
    const r = 1.9 * power;
    const depth = 1.85 * power;
    // 从身前 2.6m 起切：自己脚下留一块实地，不然人会站在坑里、坑沿刚好挡住镜头
    const s0 = 2.6;
    const ox = from.x + dir.x * s0, oz = from.z + dir.z * s0;
    const gy0 = heightAt(ox, oz);
    spawnRing(ox, gy0 + 0.05, oz, 0.4, 3.0, 0.35, 0.7, 0xffcf9a);
    sparks.burst(new V3(ox, gy0 + 0.3, oz), 18, new THREE.Color(0xd9c08a), 1.4, 1.1);
    for (let s = s0; s <= s0 + len; s += step) {
      const x = from.x + dir.x * s, z = from.z + dir.z * s;
      const gy = heightAt(x, z);
      if (gy < WATER_LEVEL + 0.3) continue;      // 不切水面
      impactDeform(x, z, r, depth, 'dust');
      spawnCrackDecal(x, z, r * 1.5, 0xffb066, 5.0);
      spawnDebris(new V3(x, gy + 0.35, z), 5, 0.85 * power);
      sparks.burst(new V3(x, gy + 0.4, z), 8, new THREE.Color(0xc9b184), 1.2, 0.95);
      // 沟沿两侧掀起的土块
      for (let side = -1; side <= 1; side += 2) {
        const nx = -dir.z * side, nz = dir.x * side;
        sparks.emit(x + nx * r * 0.9, gy + 0.2, z + nz * r * 0.9, nx * 3.4, 3.0 + rng() * 3, nz * 3.4,
          0.55, 1.2 + rng() * 0.8, new THREE.Color(0x8f7a52), 0.9);
      }
    }
    // 判定：贴着中线的敌人被挑飞
    for (const e of enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - from.x, dz = e.pos.z - from.z;
      const proj = dx * dir.x + dz * dir.z;
      if (proj < s0 || proj > s0 + len) continue;
      const perp = Math.abs(dx * dir.z - dz * dir.x);
      if (perp > r + e.T.radius * 0.5) continue;
      hurtEnemy(e, (52 + 22 * charge01) * power, 1.8, true, new THREE.Color(0xd9c08a));
      e.pos.y += 0.7;
    }
    for (const b of bosses) {
      if (!b.alive) continue;
      const dx = b.pos.x - from.x, dz = b.pos.z - from.z;
      const proj = dx * dir.x + dz * dir.z;
      if (proj < s0 - b.radius || proj > s0 + len + b.radius) continue;
      if (Math.abs(dx * dir.z - dz * dir.x) > r + b.radius) continue;
      b.hit(66 * power, true, new THREE.Color(0xd9c08a));
    }
    // 沿着切口补几团小型尘爆（不要大球，会糊住镜头）
    for (let s2 = s0 + 1.4; s2 <= s0 + len; s2 += len / 4) {
      const x2 = from.x + dir.x * s2, z2 = from.z + dir.z * s2;
      spawnBlast(x2, heightAt(x2, z2) + 0.5, z2, 0.7, 2.6, 0.45);
    }
    popLight(new V3(from.x + dir.x * (s0 + len * 0.4), heightAt(from.x, from.z) + 1.0, from.z + dir.z * (s0 + len * 0.4)), 0xffb066, 7, 0.5);
    screenFlash('255,190,120', 0.16);
  }

  /* ---------------- 风系：真旋风 ----------------
     三层反向旋转的锥筒（带斜纹贴图，转起来才看得出"在卷"）+ 涡心 + 地面尘环，
     沿路犁出浅沟，把半径内的魔物往涡心拽并持续割伤 */
  const tornadoes = [];
  // 斜纹贴图：细长的亮条，贴在锥面上旋转就是涡流；顶端渐隐（涡口是虚的）
  function makeSwirlTex() {
    const S = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, S, S);
    // 斜向条纹（倾斜 ~26°）：贴到圆柱上绕一圈就是螺旋，转起来才有"在卷"的感觉
    // 横向画三份保证无缝平铺
    const slant = S * 0.42;
    const stroke = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    for (let pass = -1; pass <= 1; pass++) {
      for (let i = 0; i < 16; i++) {
        const x = (i / 16) * S + pass * S + (Math.random() - 0.5) * 6;
        const w = 6 + Math.random() * 22;
        const bright = Math.random() < 0.55;
        g.strokeStyle = bright
          ? `rgba(255,255,255,${0.16 + Math.random() * 0.5})`
          : `rgba(24,18,12,${0.14 + Math.random() * 0.42})`;
        g.lineWidth = w;
        stroke(x, -20, x + slant, S + 20);
      }
      // 再加一层更细的丝，边缘才不糊
      for (let i = 0; i < 26; i++) {
        const x = Math.random() * S + pass * S;
        g.strokeStyle = `rgba(255,252,240,${0.05 + Math.random() * 0.22})`;
        g.lineWidth = 1.5 + Math.random() * 3.5;
        stroke(x, -20, x + slant * 1.15, S + 20);
      }
    }
    // 竖向斑驳噪声，打散规整感
    for (let i = 0; i < 220; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const r = 4 + Math.random() * 18;
      const dark = Math.random() < 0.5;
      g.fillStyle = dark ? `rgba(20,14,8,${0.04 + Math.random() * 0.14})` : `rgba(255,250,238,${0.04 + Math.random() * 0.13})`;
      g.beginPath();
      g.ellipse(x, y, r * 0.55, r, 0, 0, 6.283);
      g.fill();
    }
    // 上口淡出（涡顶虚）、根部实
    g.globalCompositeOperation = 'destination-in';
    const grad = g.createLinearGradient(0, S, 0, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0.98)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.92)');
    grad.addColorStop(0.86, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'source-over';
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    return t;
  }
  const swirlTex = makeSwirlTex();
  const spinMatBase = () => new THREE.MeshBasicMaterial({
    map: swirlTex, color: 0xcfc0a2, transparent: true, opacity: 0.5,
    depthWrite: false, side: THREE.DoubleSide,
  });
  function spawnTornado(origin, dir, power = 1) {
    const g = new THREE.Group();
    g.name = 'tornado';
    // 在身前 9m 落地，不然漏斗会把人整个罩住
    const d0 = dir.clone().setY(0).normalize();
    const sx = origin.x + d0.x * 3.2, sz = origin.z + d0.z * 3.2;
    const gy = heightAt(sx, sz);
    g.position.set(sx, gy, sz);
    // 漏斗会整体倾斜：真涡是歪的，直立就显得像挂了一条纱
    const tilt = new THREE.Group();
    g.add(tilt);
    const shells = [];
    // 细高漏斗：根细、往上张到云底
    const H = 14 * power;
    // 螺旋带：整条漏斗绕成一根"钻头"，转起来才看得出是在卷
    const helixMats = [];
    for (let t2 = 0; t2 < 2; t2++) {
      const pts = [];
      const TN = 66;
      for (let i = 0; i <= TN; i++) {
        const tt = i / TN;
        const ang = t2 * Math.PI + tt * 2.35 * 6.2832;
        const rr = (0.42 + 2.1 * Math.pow(tt, 0.72)) * power;
        pts.push(new V3(Math.cos(ang) * rr, 0.3 + tt * H, Math.sin(ang) * rr));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 84, 0.30 * power, 5, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: 0xd9caa9, map: swirlTex, transparent: true, opacity: 0.52,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tilt.add(tube);
      helixMats.push({ tube, op: 0.52 });
    }
    // 尘团叠成的漏斗本体：一层层软云绕轴转，比硬锥筒像样得多
    const puffs = [];
    for (let i = 0; i < 9; i++) {
      const hk = i / 8;
      const rr = (0.55 + 2.5 * Math.pow(hk, 0.78)) * power;
      const sc = (1.5 + 2.6 * hk) * power;
      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * 6.2832 + i * 0.9;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: dustTex, color: hk > 0.6 ? 0x9d8f72 : 0x7a6a4e, transparent: true,
          opacity: 0.62, depthWrite: false,
        }));
        sp.material.rotation = rng() * 6.2832;
        sp.position.set(Math.cos(ang) * rr * 0.55, hk * H + 0.6, Math.sin(ang) * rr * 0.55);
        sp.scale.set(sc, sc * 0.72, 1);
        tilt.add(sp);
        puffs.push({ sp, ang, rr: rr * 0.55, hk, sc, base: 0.85 });
      }
    }
    // 涡芯的暗尘：让中间有一点"深"，不至于整根发白
    for (let i = 0; i < 5; i++) {
      const hk = 0.15 + (i / 4) * 0.75;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: dustTex, color: 0x6b5a41, transparent: true, opacity: 0.40, depthWrite: false,
      }));
      sp.position.set(0, hk * H, 0);
      const sc = (1.1 + 1.6 * hk) * power;
      sp.scale.set(sc, sc * 0.8, 1);
      tilt.add(sp);
      puffs.push({ sp, ang: 0, rr: 0, hk, sc, base: 0.32 });
    }
    // 涡脚跟：贴地的几团浓尘，让漏斗真的踩在土里
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * 6.2832;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: dustTex, color: 0xa2916f, transparent: true, opacity: 0.9, depthWrite: false,
      }));
      sp.material.rotation = rng() * 6.2832;
      const rr = (0.5 + rng() * 0.5) * power;
      const sc = (3.6 + rng() * 1.4) * power;
      sp.position.set(Math.cos(ang) * rr, 0.65, Math.sin(ang) * rr);
      sp.scale.set(sc, sc * 0.62, 1);
      tilt.add(sp);
      puffs.push({ sp, ang, rr, hk: 0.03, sc, base: 0.9 });
    }
    // 粒子漏斗：一圈圈被卷起来的细尘（真正让它看起来"在转"的是这些粒子）
    const N = 1500;
    const pg = new THREE.BufferGeometry();
    const aAng = new Float32Array(N), aRad = new Float32Array(N), aHh = new Float32Array(N);
    const aSpd = new Float32Array(N), aSz = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      aAng[i] = rng() * 6.2832;
      aRad[i] = Math.pow(rng(), 0.7);
      aHh[i] = Math.pow(rng(), 0.85);
      aSpd[i] = 1.5 + rng() * 2.6;
      aSz[i] = (0.45 + rng() * 0.85) * power;
    }
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    pg.setAttribute('aAng', new THREE.BufferAttribute(aAng, 1));
    pg.setAttribute('aRad', new THREE.BufferAttribute(aRad, 1));
    pg.setAttribute('aH', new THREE.BufferAttribute(aHh, 1));
    pg.setAttribute('aSpd', new THREE.BufferAttribute(aSpd, 1));
    pg.setAttribute('aSize', new THREE.BufferAttribute(aSz, 1));
    const pMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uH: { value: H }, uPow: { value: power }, uTail: { value: 1 },
      },
      vertexShader: `
        uniform float uTime; uniform float uH; uniform float uPow;
        attribute float aAng; attribute float aRad; attribute float aH; attribute float aSpd; attribute float aSize;
        varying float vA; varying float vShade;
        void main() {
          float h = aH;
          float ang = aAng + uTime * aSpd * (1.0 - 0.42 * h);
          float rad = mix(0.55, 3.7, pow(h, 0.70)) * (0.45 + aRad * 1.15) * uPow;
          vec3 p = vec3(cos(ang) * rad, h * uH, sin(ang) * rad);
          p.x += sin(uTime * 1.6 + aAng * 2.0) * 0.30 * h * uPow;
          p.z += cos(uTime * 1.2 + aAng * 2.0) * 0.30 * h * uPow;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = aSize * (110.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
          vA = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(0.62, 1.0, h));
          vShade = 0.55 + 0.45 * (1.0 - aRad);
        }
      `,
      fragmentShader: `
        uniform float uTail;
        varying float vA; varying float vShade;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = length(d);
          if (r > 0.5) discard;
          float a = smoothstep(0.5, 0.16, r) * 0.42 * vA * uTail;
          vec3 col = mix(vec3(0.26, 0.21, 0.15), vec3(0.62, 0.55, 0.42), vShade);
          gl_FragColor = vec4(col, a);
        }
      `,
      transparent: true, depthWrite: false,
    });
    const pts = new THREE.Points(pg, pMat);
    pts.frustumCulled = false;
    tilt.add(pts);
    // 底座尘云：两片软边圆盘，外圈虚、内圈实
    const baseGeo = new THREE.RingGeometry(0.3 * power, 2.3 * power, 26, 1);
    const base = new THREE.Mesh(baseGeo, new THREE.MeshBasicMaterial({
      color: 0x9c8c6d, transparent: true, opacity: 0.45,
      depthWrite: false, side: THREE.DoubleSide, map: swirlTex,
    }));
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.05;
    g.add(base);
    const base2 = new THREE.Mesh(new THREE.RingGeometry(1.2 * power, 3.8 * power, 26, 1), new THREE.MeshBasicMaterial({
      color: 0x8d7f63, transparent: true, opacity: 0.22,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    base2.rotation.x = -Math.PI / 2;
    base2.position.y = 0.03;
    g.add(base2);
    root.add(g);
    const tw = {
      g, tilt, puffs, helixMats, base, base2, pts, power, t: 0, life: 2.6, H,
      dir: dir.clone().setY(0).normalize(), cutT: 0, tickT: 0, dustT: 0,
      spin: 0, baseR: 1.45 * power,
    };
    tornadoes.push(tw);
    return tw;
  }
  function updateTornadoes(dt) {
    for (let i = tornadoes.length - 1; i >= 0; i--) {
      const s = tornadoes[i];
      s.t += dt;
      // 前进（略微加速，越走越猛）
      const spd = (7.6 + s.t * 2.2) * s.power;
      s.g.position.addScaledVector(s.dir, spd * dt);
      const gh = Math.max(heightAt(s.g.position.x, s.g.position.z), WATER_LEVEL);
      s.g.position.y = gh;
      s.spin += dt;
      for (const hm of s.helixMats) {
        hm.tube.rotation.y += dt * 2.6;
        hm.tube.material.opacity = hm.op * (1 - Math.max(0, (s.t - (s.life - 0.35)) / 0.35));
      }
      // 尘团绕轴转（越靠上转得越快），并做轻微浮沉
      for (const q of s.puffs) {
        if (q.rr > 0) {
          q.ang += dt * (0.85 + q.hk * 1.6);
          const bob = Math.sin(s.spin * 2.2 + q.hk * 5) * 0.22;
          q.sp.position.set(Math.cos(q.ang) * q.rr, q.hk * s.H + 0.6 + bob, Math.sin(q.ang) * q.rr);
        }
        q.sp.material.rotation += dt * (0.5 + q.hk);
      }
      // 漏斗整体摇摆 + 呼吸式粗细变化
      s.tilt.rotation.z = Math.sin(s.spin * 1.9) * 0.085;
      s.tilt.rotation.x = Math.cos(s.spin * 1.5) * 0.06;
      s.tilt.scale.set(1 + Math.sin(s.spin * 3.1) * 0.05, 1 + Math.sin(s.spin * 6.4) * 0.03, 1 + Math.cos(s.spin * 3.1) * 0.05);
      const tail = 1 - Math.max(0, (s.t - (s.life - 0.35)) / 0.35);
      s.base.scale.setScalar(0.94 + Math.sin(s.spin * 8) * 0.10);
      s.base2.scale.setScalar(1.02 + Math.sin(s.spin * 5.2 + 1) * 0.08);
      s.base.material.opacity = 0.45 * tail;
      s.base2.material.opacity = 0.22 * tail;
      s.base.rotation.z += dt * 1.6;
      for (const q of s.puffs) q.sp.material.opacity = q.base * tail;
      s.pts.material.uniforms.uTime.value = s.t;
      s.pts.material.uniforms.uTail.value = Math.max(0, tail);

      // 沿路犁沟 + 尘土
      s.cutT += dt;
      if (s.cutT > 0.32 && s.t < s.life - 0.3) {
        s.cutT = 0;
        impactDeform(s.g.position.x, s.g.position.z, 1.5 * s.power, 0.42, 'dust');
        spawnCrackDecal(s.g.position.x, s.g.position.z, 2.2 * s.power, 0xcfeee6, 2.6);
      }
      // 尘屑沿漏斗螺旋上升：从根部被卷到涡口，是"在转"最直接的证据
      s.dustT += dt;
      if (s.dustT > 0.028) {
        s.dustT = 0;
        const a = rng() * 6.2832;
        const hh = rng() * s.H * 0.9;
        const rr = (0.7 + (hh / s.H) * 2.4) * s.power * (0.75 + rng() * 0.5);
        const cx = s.g.position.x + Math.cos(a) * rr, cz = s.g.position.z + Math.sin(a) * rr;
        const tang = 5.4 + rng() * 2.6;
        sparks.emit(
          cx, gh + hh, cz,
          -Math.sin(a) * tang, 1.4 + rng() * 2.2, Math.cos(a) * tang,
          0.32 + rng() * 0.4, 0.7 + rng() * 1.1,
          new THREE.Color(rng() < 0.4 ? 0x8d7c5e : (rng() < 0.5 ? 0xd8cdb4 : 0x6f9a55)), 0.85,
        );
        // 根部尘云：涡脚要在土里"踩"出东西，不然像悬着的一条布
        if (rng() < 0.55) {
          const ba = rng() * 6.2832, br = s.baseR * (0.9 + rng() * 1.6);
          spawnDust(
            s.g.position.x + Math.cos(ba) * br, gh + 0.25 + rng() * 1.1, s.g.position.z + Math.sin(ba) * br,
            1.5 * s.power, 4.2 * s.power, 0.75 + rng() * 0.5,
            rng() < 0.5 ? 0xbfae8e : 0xa89a7c,
            -Math.sin(ba) * 3.4, 0.9 + rng() * 1.4, Math.cos(ba) * 3.4,
          );
        }
        // 漏斗中段的擦痕尘
        if (rng() < 0.35) {
          const ma = rng() * 6.2832, mh = (0.35 + rng() * 0.4) * s.H;
          const mr = (0.7 + (mh / s.H) * 2.4) * s.power;
          spawnDust(
            s.g.position.x + Math.cos(ma) * mr * 0.95, gh + mh, s.g.position.z + Math.sin(ma) * mr * 0.95,
            1.1 * s.power, 2.8 * s.power, 0.5 + rng() * 0.35, 0xb3a184,
            0, 1.6, 0,
          );
        }
      }

      // 吸附 + 持续割伤
      s.tickT += dt;
      const tick = s.tickT >= 0.22;
      if (tick) s.tickT = 0;
      const c = s.g.position;
      for (const e of enemies) {
        if (!e.alive) continue;
        const dx = c.x - e.pos.x, dz = c.z - e.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 6.0 * s.power) continue;
        const k = 1 - Math.min(1, d / (6.0 * s.power));
        e.pos.x += (dx / (d || 1)) * 6.5 * k * dt;
        e.pos.z += (dz / (d || 1)) * 6.5 * k * dt;
        if (tick) hurtEnemy(e, (7 + 9 * k) * s.power, 0, false, new THREE.Color(0xd8efe4));
      }
      if (tick) {
        for (const b of bosses) {
          if (!b.alive) continue;
          const d = Math.hypot(c.x - b.pos.x, c.z - b.pos.z) - b.radius;
          if (d < 5.0 * s.power) b.hit(11 * s.power, false, new THREE.Color(0xd8efe4));
        }
      }

      if (s.t >= s.life) {
        // 收尾：涡散开，一圈风压
        spawnRing(c.x, gh + 0.06, c.z, 0.4, 6.4 * s.power, 0.55, 0.55, 0xdfeee8);
        sparks.burst(new V3(c.x, gh + 1.2, c.z), 26, new THREE.Color(0xe6f2ea), 1.4, 1.2);
        sfx.gust();
        root.remove(s.g);
        s.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        tornadoes.splice(i, 1);
      }
    }
  }

  const orbGeo = new THREE.SphereGeometry(0.16, 10, 8);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0x9fd8ff });
  function spawnOrb(origin, dir) {
    const m = new THREE.Mesh(orbGeo, orbMat);
    m.position.copy(origin);
    root.add(m);
    projectiles.push({ kind: 'orb', mesh: m, pos: origin.clone(), vel: dir.clone().multiplyScalar(10), life: 3.2, dmg: TYPES.wisp.dmg, radius: 0.3, owner: 'enemy', t: 0 });
  }

  function disposeProjectile(p) {
    if (p.group) root.remove(p.group);
    else if (p.mesh) root.remove(p.mesh);
  }

  /* ---------------- 玩家数值 ---------------- */
  const spellDef = {
    fire: { mp: 20, cd: 1.1, label: '火球' },
    frost: { mp: 26, cd: 4.6, label: '冰霜' },
    thunder: { mp: 34, cd: 7.0, label: '雷击' },
    wind: { mp: 14, cd: 1.9, label: '旋风' },
    void: { mp: 42, cd: 9.5, label: '黑洞' },
    earth: { mp: 30, cd: 5.5, label: '裂地' },
  };
  const cd = { fire: 0, frost: 0, thunder: 0, wind: 0, void: 0, earth: 0, attack: 0 };
  const mpRegen = 9;
  let attackMoveImpulse = 0;

  function forwardVec() {
    const yaw = getYaw();
    return new V3(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
  }

  function nearestEnemy(pos, maxDist = 30) {
    let best = null, bd = maxDist;
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(pos);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /* ---------------- Boss 目标（由 boss.js 注册） ---------------- */
  let bosses = [];
  function setBosses(list) { bosses = list || []; }
  // 对半径内的 Boss 造成伤害；返回是否命中
  function hitBosses(center, radius, dmg, crit = false, color = null) {
    let any = false;
    for (const b of bosses) {
      if (!b.alive) continue;
      const d = Math.hypot(b.pos.x - center.x, b.pos.z - center.z) - b.radius;
      if (d > radius) continue;
      if (Math.abs(b.pos.y - center.y) > (b.height ?? 12) + radius) continue;
      b.hit(dmg, crit, color);
      any = true;
    }
    return any;
  }

  function hurtEnemy(e, dmg, knock = 1, crit = false, color) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.hurt = 0.22;
    e.barBg.visible = true; e.barFg.visible = true;
    const dirv = e.pos.clone().sub(player.state.pos).setY(0).normalize();
    e.pos.addScaledVector(dirv, knock * 0.32);
    popDamage(e.pos.clone(), Math.round(dmg), crit ? 'crit' : 'normal');
    sparks.burst(e.pos.clone().add(new V3(0, 0.7, 0)), crit ? 16 : 9, color || e.T.col, crit ? 1.5 : 1, 0.9);
    if (e.hp <= 0) killEnemy(e);
  }

  function killEnemy(e) {
    e.alive = false;
    e.group.visible = false;
    e.respawn = 4.5 + Math.random() * 3.5;
    state.killCount++;
    sparks.burst(e.pos.clone().add(new V3(0, 0.75, 0)), 34, e.T.col, 1.6, 1.1);
    spawnRing(e.pos.x, e.pos.y + 0.06, e.pos.z, 0.2, 2.4, 0.6, 0.5, e.T.col.getHex());
    sfx.defeat();
    // 掉落一点法力/生命
    state.mp = Math.min(state.mpMax, state.mp + 6);
    state.hp = Math.min(state.hpMax, state.hp + 3);
  }

  function hurtPlayer(dmg) {
    if (state.dead || state.invuln > 0) return;
    state.hp -= dmg;
    state.invuln = 0.75;
    state.shake = Math.min(1, 0.35 + dmg / 40);
    state.hitFlash = 1;
    popDamage(player.state.pos.clone().add(new V3(0, 1.6, 0)), Math.round(dmg), 'player');
    sfx.hurt();
    if (state.hp <= 0) {
      state.hp = 0;
      state.dead = true;
      document.body.classList.add('dead');
      setTimeout(() => {
        state.dead = false;
        state.hp = state.hpMax;
        state.mp = state.mpMax;
        player.state.pos.set(TOWN.x + 8, 0, TOWN.z + 12);
        player.state.pos.y = heightAt(player.state.pos.x, player.state.pos.z);
        player.state.vel.set(0, 0, 0);
        state.invuln = 2.5;
        document.body.classList.remove('dead');
      }, 1800);
    }
  }

  /* ---------------- 攻击 ---------------- */
  /* ---------------- 剑技：三式连招 ----------------
     0 横斩（宽扇面）· 1 上挑（竖撩）· 2 旋斩（360° 大范围 + 剑气波）
     判定半径整体放大，且不要求面对目标（旋斩是绕身一圈） */
  function attack() {
    if (state.dead) return;
    if (cd.attack > 0) return;
    const yaw = getYaw();
    player.state.faceYaw = yaw + Math.PI;
    state.combo = state.comboT > 0 ? (state.combo + 1) % 3 : 0;
    state.comboT = 1.05;
    const tech = state.combo;
    const heavy = tech === 2;
    cd.attack = heavy ? 0.88 : 0.5;
    player.playAttack(heavy);
    attackMoveImpulse = heavy ? 0.72 : 0.38;
    sfx.swing(heavy);

    const p0 = player.state.pos;
    const fw = new V3(Math.sin(player.state.faceYaw), 0, Math.cos(player.state.faceYaw));
    spawnArc(p0, player.state.faceYaw, heavy);

    // 每式的手感：横斩平推、上挑带地裂、旋斩全周爆开
    if (tech === 1) {
      spawnRing(p0.x, p0.y + 0.06, p0.z, 0.4, 3.2, 0.34, 0.45, 0xd8eeff);
      for (let i = 0; i < 10; i++) {
        const a = -0.6 + rng() * 1.2;
        sparks.emit(p0.x + Math.sin(a) * 1.2, p0.y + 0.1, p0.z + Math.cos(a) * 1.2,
          Math.sin(a) * 2.2, 2.4 + rng() * 2.4, Math.cos(a) * 2.2, 0.4, 0.9, new THREE.Color(0xe2f4ff), 0.6);
      }
    } else if (tech === 2) {
      spawnRing(p0.x, p0.y + 0.05, p0.z, 0.6, 6.0, 0.5, 0.6, 0xffd8a8);
      spawnRing(p0.x, p0.y + 0.05, p0.z, 0.3, 4.2, 0.36, 0.4, 0xfff0cf);
      sparks.burst(p0.clone().add(new V3(0, 0.35, 0)), 24, new THREE.Color(0xd9c08a), 1.4, 1.3);
      sfx.boom();
      spawnSlashWave(p0, player.state.faceYaw);            // 剑气离体，能打到 15m 外
    }

    // 命中判定
    const baseDmg = tech === 1 ? 44 : heavy ? 68 : 38;
    const R = heavy ? 5.6 : tech === 1 ? 4.8 : 4.4;
    const minDot = heavy ? -1 : tech === 1 ? 0.12 : 0.16;
    const dmg = () => baseDmg + Math.round(Math.random() * 5);
    let hitAny = false;
    for (const e of enemies) {
      if (!e.alive) continue;
      const to = e.pos.clone().sub(p0).setY(0);
      const d = to.length();
      if (d > R + e.T.radius * 0.6) continue;
      if (Math.abs(e.pos.y + 0.4 - (p0.y + 0.6)) > 2.6) continue;
      if (minDot > -1 && to.normalize().dot(fw) < minDot) continue;
      hurtEnemy(e, dmg(), heavy ? 2.0 : tech === 1 ? 1.4 : 1.0, tech === 1, null);
      if (tech === 1) e.pos.y += 0.5;                      // 上挑把魔物撩起来
      hitAny = true;
    }
    for (const b of bosses) {
      if (!b.alive) continue;
      const to = b.pos.clone().sub(p0).setY(0);
      const d = to.length() - b.radius;
      if (d > R + 1.4) continue;
      if (minDot > -1 && d > 0.6 && to.normalize().dot(fw) < minDot - 0.1) continue;
      b.hit(dmg() + 30, heavy, null);
      hitAny = true;
    }
    if (hitAny) {
      sfx.hit(heavy);
      state.shake = heavy ? 0.62 : tech === 1 ? 0.4 : 0.3;
      state.invuln = Math.max(state.invuln, 0.14);
    }
  }

  /* 剑气波：一道横向弧形冲击，向前推开并穿透 */
  const waveGeo = new THREE.RingGeometry(0.85, 1.28, 26, 1, Math.PI * 0.18, Math.PI * 0.64);
  const waveMat0 = new THREE.MeshBasicMaterial({ color: 0xfff0cf, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  function spawnSlashWave(pos, yaw) {
    const m = new THREE.Mesh(waveGeo, waveMat0.clone());
    m.position.copy(pos).add(new V3(Math.sin(yaw) * 1.1, 1.1, Math.cos(yaw) * 1.1));
    m.rotation.set(0, yaw, 0);
    m.scale.setScalar(0.9);
    root.add(m);
    projectiles.push({
      kind: 'wave', mesh: m, pos: m.position.clone(), yaw,
      vel: new V3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(23),
      life: 0.72, dmg: 34, radius: 1.15, owner: 'player', t: 0,
    });
    sfx.wind();
  }

  /* ---------------- 法术 ---------------- */
  /* ---------------- 冰霜裂解波前 ---------------- */
  const frontCracks = [];
  const crackGeo = new THREE.PlaneGeometry(1.0, 0.065);
  for (let i = 0; i < 38; i++) {
    const m = new THREE.Mesh(crackGeo, new THREE.MeshBasicMaterial({
      color: 0xa8dcff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    root.add(m);
    frontCracks.push({ m, a: rng() * 6.2832, r: 2.2 + rng() * 5.4, len: 0.6 + rng() * 1.3, t: 0, on: false });
  }
  const frontSpikes = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1, 5), new THREE.MeshStandardMaterial({
      color: 0xd6f0ff, emissive: 0x2b6f96, emissiveIntensity: 0.85,
      roughness: 0.3, metalness: 0.15, flatShading: true,
      transparent: true, opacity: 0.92,
    }));
    m.visible = false;
    root.add(m);
    frontSpikes.push({ m, a: (i / 10) * 6.2832 + rng() * 0.25, r: 3.0 + rng() * 4.6, t: 0, on: false, h: 0.6 + rng() * 0.75 });
  }
  const frostWave = { active: false, t: 0, dur: 0.62, x: 0, z: 0, R: 8.0, mist: 0 };
  function frostFront(x, z, R = 8.0) {
    frostWave.active = true; frostWave.t = 0; frostWave.dur = 0.62;
    frostWave.x = x; frostWave.z = z; frostWave.R = R; frostWave.mist = 0;
    for (const c of frontCracks) { c.on = false; c.t = 0; c.m.visible = false; }
    for (const sp of frontSpikes) { sp.on = false; sp.t = 0; sp.m.visible = false; }
  }
  function updateFrostFront(dt) {
    if (!frostWave.active) return;
    frostWave.t += dt;
    const k = Math.min(1, frostWave.t / frostWave.dur);
    const live = k < 1;                       // 波前还在推进；推进结束后只做收尾
    const rF = frostWave.R * (1 - Math.pow(1 - k, 2.5));
    // 沿波前喷起的霜雾
    frostWave.mist += dt;
    if (live && frostWave.mist > 0.055) {
      frostWave.mist = 0;
      for (let i = 0; i < 2; i++) {
        const a = rng() * 6.2832;
        const px = frostWave.x + Math.cos(a) * rF, pz = frostWave.z + Math.sin(a) * rF;
        sparks.emit(px, heightAt(px, pz) + 0.15, pz,
          Math.cos(a) * 1.4, 0.5 + rng() * 0.9, Math.sin(a) * 1.4,
          0.5 + rng() * 0.4, 1.5 + rng() * 0.8, new THREE.Color(0xdcf4ff), 0.9);
      }
    }
    for (const c of frontCracks) {
      if (!c.on) {
        // 波前结束后不再补新的裂缝，否则会一台一台地重放，永远收不了场
        if (!live || rF < c.r) continue;
        c.on = true; c.t = 0;
        const px = frostWave.x + Math.cos(c.a) * c.r, pz = frostWave.z + Math.sin(c.a) * c.r;
        c.m.position.set(px, heightAt(px, pz) + 0.06, pz);
        c.m.quaternion.setFromAxisAngle(new V3(0, 1, 0), -c.a)
          .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
        c.m.scale.set(0.35, 1, 1);
        c.m.visible = true;
      }
      c.t += dt;
      const g = c.t / 1.1;
      if (g >= 1) { c.m.visible = false; c.on = false; continue; }
      c.m.material.opacity = 0.46 * (g < 0.14 ? g / 0.14 : 1 - Math.max(0, (g - 0.5) / 0.5));
      c.m.scale.set(0.35 + c.len * Math.min(1, g * 3), 1, 1);
    }
    for (const sp of frontSpikes) {
      if (!sp.on) {
        if (!live || rF < sp.r) continue;
        sp.on = true; sp.t = 0;
        const px = frostWave.x + Math.cos(sp.a) * sp.r, pz = frostWave.z + Math.sin(sp.a) * sp.r;
        const gy = heightAt(px, pz);
        sp.m.position.set(px, gy - 0.15, pz);
        sp.m.rotation.set((rng() - 0.5) * 0.55, rng() * 3.14, (rng() - 0.5) * 0.55);
        sp.m.scale.set(0.6, 0.4, 0.6);
        sp.m.visible = true;
        sparks.burst(new V3(px, gy + 0.2, pz), 4, new THREE.Color(0xdff6ff), 1.4, 0.9);
      }
      sp.t += dt;
      const g = sp.t / 1.35;
      if (g >= 1) { sp.m.visible = false; sp.on = false; continue; }
      const pop = Math.min(1, sp.t / 0.18);
      const shrink = g > 0.7 ? 1 - (g - 0.7) / 0.3 : 1;
      sp.m.scale.set(pop * shrink, sp.h * pop * shrink, pop * shrink);
      sp.m.position.y = heightAt(sp.m.position.x, sp.m.position.z) - 0.15 + sp.h * 0.5 * pop;
      sp.m.material.opacity = 0.92 * (g > 0.75 ? 1 - (g - 0.75) / 0.25 : 1);
    }
    if (k >= 1) {
      // 还要等已经起势的尖刺/裂缝收完尾，才允许下一次施放覆盖它
      let pending = false;
      for (const sp of frontSpikes) if (sp.on) { pending = true; break; }
      if (!pending) for (const c of frontCracks) if (c.on) { pending = true; break; }
      if (!pending) frostWave.active = false;
    }
  }

  function cast(kind, charge01 = 0) {
    if (state.dead) return false;
    const def = spellDef[kind];
    if (!def || cd[kind] > 0 || state.mp < def.mp) return false;
    state.mp -= def.mp;
    cd[kind] = def.cd;
    player.playCast(kind);
    const yaw = getYaw();
    player.state.faceYaw = yaw + Math.PI;
    const fw = forwardVec();
    const pw = 1 + 0.85 * charge01;
    const hand = player.state.pos.clone().add(new V3(0, 1.35, 0)).addScaledVector(fw, 0.55);

    if (kind === 'fire') {
      // 先在地上的落点展开法阵，再从天上砸下陨石
      const tgt = player.state.pos.clone().addScaledVector(fw, 20);
      tgt.y = heightAt(tgt.x, tgt.z);
      spawnSigil(tgt.x, tgt.z, 5.2 * pw, 0xff8a3c, 1.05);
      spawnMeteor(tgt, 1.3 * pw);
      sfx.fire();
    } else if (kind === 'frost') {
      // 冰霜新星：地面霜冻 + 一圈从土里顶出来的冰晶，先涨后碎
      const p = player.state.pos.clone();
      const gy = heightAt(p.x, p.z);
      spawnSigil(p.x, p.z, 3.4 * pw, 0x9fe0ff, 0.9, false);
      frostFront(p.x, p.z, 8.0 * pw);
      spawnRing(p.x, gy + 0.05, p.z, 0.5, 7.9, 0.62, 0.34, 0xbdf0ff);
      spawnRing(p.x, gy + 0.05, p.z, 0.3, 5.4, 0.9, 0.2, 0xd9f5ff);
      spawnDome(new V3(p.x, p.y + 0.35, p.z), 0.8, 7.6, 0.55, 0xa8e4ff, 0.42, 0.14);
      spawnRing(p.x, gy + 0.06, p.z, 0.4, 7.6, 0.72, 0.9, 0xbdf0ff);
      spawnRing(p.x, gy + 0.06, p.z, 0.3, 4.6, 0.5, 0.55, 0xf0fbff);
      spawnShards(p.x, gy, p.z, 5.2 * pw, 0.85);
      // 冰屑向四周迸射 + 冷雾
      for (let i = 0; i < 40; i++) {
        const a = rng() * 6.28, rr = 0.6 + rng() * 3.2;
        sparks.emit(
          p.x + Math.cos(a) * rr, gy + 0.2 + rng() * 0.8, p.z + Math.sin(a) * rr,
          Math.cos(a) * (2 + rng() * 5), 2.4 + rng() * 5, Math.sin(a) * (2 + rng() * 5),
          0.5 + rng() * 0.6, 1.1 + rng() * 1.3, new THREE.Color(0xd6f4ff), 1.0,
        );
      }
      sparks.burst(p.clone().add(new V3(0, 0.4, 0)), 46, new THREE.Color(0xbfe9ff), 1.4, 1.6);
      popLight(p.clone().add(new V3(0, 1.2, 0)), 0x9fd8ff, 12, 0.55);
      screenFlash('190,235,255', 0.18);
      sfx.ice();
      // 冰霜柱：判定改成"圆柱"——水平半径内、上下整条都能冻到，
      // 这样飞到天上（或站在坡上）施放也不会漏掉地上的敌人
      const R = 7.4 * pw, HY = 16;
      spawnDome(new V3(p.x, gy + 0.3, p.z), 1.2, 7.6, 0.4, 0xcdefff, 0.3, 0.95);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * 6.2832 + rng(), rr = 1.2 + rng() * 2.2;
        sparks.emit(p.x + Math.cos(a) * rr, p.y, p.z + Math.sin(a) * rr,
          Math.cos(a) * 1.2, -2.6 - rng() * 2.4, Math.sin(a) * 1.2,
          0.6 + rng() * 0.5, 0.9 + rng() * 0.8, new THREE.Color(0xe4f7ff), 0.7);
      }
      for (const e of enemies) {
        if (!e.alive) continue;
        const hd = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
        if (hd > R + e.T.radius * 0.4) continue;
        if (Math.abs(e.pos.y - p.y) > HY) continue;
        e.frozen = 2.2 + 0.8 * charge01;
        hurtEnemy(e, 30 + 14 * charge01, 0.4, false, new THREE.Color(0xbfe9ff));
      }
      // Boss 用地面高度的中心去判，飞行中施法同样命中
      hitBosses(new V3(p.x, heightAt(p.x, p.z), p.z), R, 34 + 16 * charge01, false, new THREE.Color(0xbfe9ff));
      state.shake = 0.55;
    } else if (kind === 'thunder') {
      // 落雷：正前方 10m，先亮法阵再劈
      const tgt = player.state.pos.clone().addScaledVector(fw, 10);
      tgt.y = heightAt(tgt.x, tgt.z);
      spawnSigil(tgt.x, tgt.z, 4.4, 0xa9d8ff, 0.9, false);
      thunderStrike(tgt, 78 + 26 * charge01, 4.2 * pw);
      sfx.thunder();
      state.shake = 1.05;
    } else if (kind === 'wind') {
      const p = player.state.pos.clone();
      const gy = heightAt(p.x, p.z);
      spawnTornado(new V3(p.x, gy, p.z).addScaledVector(fw, 1.6), fw, pw * 0.9);
      spawnRing(p.x, gy + 0.05, p.z, 0.4, 3.2, 0.42, 0.32, 0xd8e6dd);
      sparks.burst(p.clone().add(new V3(0, 0.6, 0)), 22, new THREE.Color(0xe6f2ea), 1.2, 1.1);
      sfx.wind();
      sfx.gust();
      state.shake = 0.28;
    } else if (kind === 'void') {
      // 黑洞：先投出奇点，吸附 → 内爆
      const tgt = player.state.pos.clone().addScaledVector(fw, 15);
      tgt.y = heightAt(tgt.x, tgt.z) + 3.4;
      spawnSingularity(tgt, pw);
      sfx.gust();
      sfx.boom();
      state.shake = 0.55;
    } else if (kind === 'earth') {
      // 裂地：沿正前方切一道深沟，沟沿隆起、土石炸开
      const p0 = player.state.pos.clone();
      const len = 15 + 5 * charge01;
      cutGround(p0, fw, len, pw, charge01);
      state.shake = 0.8;
      sfx.boom();
      sfx.swing(true);
    }
    return true;
  }

  // 雷击特效：几段折线 + 地面环 + 闪光
  const boltGroup = new THREE.Group();
  boltGroup.visible = false;
  root.add(boltGroup);
  const boltMat = new THREE.MeshBasicMaterial({ color: 0x6f9dff, transparent: true, opacity: 0.98, depthWrite: false });
  const boltGlowMat = new THREE.MeshBasicMaterial({ color: 0x4a7bff, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
  const boltGeo = new THREE.CylinderGeometry(0.15, 0.24, 1, 6);
  // 细丝束：5 根细长光柱，靠偏移与微倾角聚成一束电
  const boltThin = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.CylinderGeometry(0.10, 0.14, 1, 6, 1, true);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0xe8f6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    m.visible = false;
    root.add(m);
    boltThin.push(m);
  }
  // 斜劈分支
  const branchPool = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.CylinderGeometry(0.05, 0.075, 1, 5, 1, true);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0xd6ecff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    m.visible = false;
    root.add(m);
    branchPool.push(m);
  }
  const boltHaloGeo = new THREE.CylinderGeometry(0.26, 0.40, 1, 6);
  const boltSegs = [];
  for (let s = 0; s < 5; s++) {
    const segs = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(boltGeo, boltMat);
      const halo = new THREE.Mesh(boltHaloGeo, boltGlowMat);
      halo.scale.set(1, 1.01, 1);
      m.add(halo);
      boltGroup.add(m);
      segs.push(m);
    }
    boltSegs.push({ segs, ox: 0, oz: 0 });
  }
  // 分叉细丝：从主干横向劈出去、再折回地面的短枝
  const forkGeo = new THREE.CylinderGeometry(0.05, 0.07, 1, 5);
  const forkMat = new THREE.MeshBasicMaterial({ color: 0xcdeaff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  const forks = [];
  for (let i = 0; i < 18; i++) {
    const m = new THREE.Mesh(forkGeo, forkMat);
    m.visible = false;
    boltGroup.add(m);
    forks.push(m);
  }
  let boltT = 0;
  let boltFlash2 = 0;

  function placeSeg(m, p0, p1) {
    const d = new V3(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
    const len = Math.max(0.3, d.length());
    m.position.set((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
  }
  function thunderStrike(tgt, dmg, radius) {
    boltGroup.visible = false;      // 旧的折线束不再使用
    const TA = { x: tgt.x, y: tgt.y, z: tgt.z };
    // 细丝束：5 根细长光柱 + 8 根斜劈分支，靠偏移和微倾角做出"一束电"
    boltT = 0.30;
    boltFlash2 = 0.10;
    spawnBeam(TA.x, TA.y, TA.z, 0x9fd8ff, 0.34);
    spawnBeam(TA.x + 0.9, TA.y, TA.z + 0.4, 0xbfe4ff, 0.30);
    spawnBeam(TA.x - 0.7, TA.y, TA.z - 0.5, 0x8fc8ff, 0.28);
    for (let i = 0; i < boltThin.length; i++) {
      const m = boltThin[i];
      const a = i * 2.3 + 0.5;
      const off = i === 0 ? 0 : 0.45 + i * 0.30;
      m.position.set(TA.x + Math.cos(a) * off, TA.y + 4.6, TA.z + Math.sin(a) * off);
      m.scale.set(i === 0 ? 1 : 0.82, 9.2, i === 0 ? 1 : 0.82);
      m.rotation.set((rng() - 0.5) * 0.14, 0, (rng() - 0.5) * 0.14);
      m.material.color.setHex(i === 0 ? 0xf0faff : 0xa9d2ff);
      m.material.opacity = i === 0 ? 0.9 : 0.6;
      m.visible = true;
    }
    for (let i = 0; i < branchPool.length; i++) {
      const m = branchPool[i];
      const a = i * 0.9 + 0.3;
      const h = 2.6 + (i % 3) * 1.5;
      const len = 2.4 + (i % 2) * 1.1;
      const dx = Math.cos(a), dz = Math.sin(a);
      m.position.set(TA.x + dx * len * 0.5, TA.y + h, TA.z + dz * len * 0.5);
      m.scale.set(1, len, 1);
      m.rotation.set(0, -a, 0);
      m.rotateZ(-1.15);            // 从竖直方向往外劈
      m.material.color.setHex(0xd6ecff);
      m.material.opacity = 0.5;
      m.visible = true;
    }
    // 落地：焦黑坑 + 电枝 + 白热核心 + 冲击环
    const gy2 = heightAt(tgt.x, tgt.z);
    spawnCrater(tgt.x, tgt.z, 3.6, 2.3, 'char');
    impactDeform(tgt.x, tgt.z, 3.4, 2.3, 'char');
    spawnScarFan(tgt.x, tgt.z, 9, 4.2, 0xa9d8ff, 6);
    spawnBlast(tgt.x, gy2 + 1.0, tgt.z, 1.4, 4.2, 0.22);
    spawnRing(tgt.x, gy2 + 0.04, tgt.z, 0.3, radius * 1.9, 0.34, 0.95, 0xf2fbff);
    spawnRing(tgt.x, gy2 + 0.04, tgt.z, 0.4, radius * 2.5, 0.62, 0.55, 0xb8dcff);
    spawnDome(new V3(tgt.x, gy2 + 0.5, tgt.z), 0.3, 2.0, 0.22, 0xffffff, 0.55, 0.35);
    sparks.burst(tgt.clone().add(new V3(0, 1, 0)), 90, new THREE.Color(0xdff5ff), 3.0, 1.4);
    sparks.burst(tgt.clone().add(new V3(0, 0.4, 0)), 26, new THREE.Color(0x6a4a34), 2.0, 1.2);
    spawnDebris(new V3(tgt.x, gy2 + 0.5, tgt.z), 12, 0.9);
    popLight(tgt.clone().add(new V3(0, 2, 0)), 0xbfe0ff, 30, 0.55);
    screenFlash('225,240,255', 0.34);
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.pos.distanceTo(tgt) <= radius) {
        e.stun = 1.3;
        hurtEnemy(e, dmg, 0.6, true, new THREE.Color(0xdff5ff));
      }
    }
    hitBosses(tgt, radius + 1.2, dmg, true, new THREE.Color(0xdff5ff));
  }

  /* ---------------- 每帧更新 ---------------- */
  const tmp = new V3();
  let pulseT = 0;

  function updateEnemies(dt) {
    const pp = player.state.pos;
    for (const e of enemies) {
      if (!e.alive) {
        e.respawn -= dt;
        if (e.respawn <= 0) {
          const key = poolTypes[Math.floor(rng() * poolTypes.length)];
          if (key !== e.type) resetEnemyType(e, key);
          if (!placeEnemy(e, true)) e.respawn = 2;
        }
        continue;
      }

      e.atkCd -= dt;
      e.hurt -= dt;
      if (e.frozen > 0) e.frozen -= dt;
      if (e.stun > 0) e.stun -= dt;
      const frozen = e.frozen > 0 || e.stun > 0;

      const dist = e.pos.distanceTo(pp);
      const dirToP = tmp.copy(pp).sub(e.pos).setY(0).normalize();

      if (!frozen) {
        if (e.type === 'boar') {
          e.chargeCd -= dt;
          if (e.charge > 0) {
            e.charge -= dt;
            e.vel.copy(dirToP).multiplyScalar(13);
          } else if (e.chargeCd <= 0 && dist > 4.5 && dist < 15) {
            e.charge = 0.65;
            e.chargeCd = 4.2;
            sfx.hit(false);
          } else if (dist < e.T.aggro) {
            e.vel.copy(dirToP).multiplyScalar(e.T.speed);
          } else {
            e.vel.multiplyScalar(0.9);
          }
        } else if (e.type === 'wisp') {
          if (dist < e.T.aggro) {
            if (dist > 9) e.vel.copy(dirToP).multiplyScalar(e.T.speed);
            else if (dist < 6) e.vel.copy(dirToP).multiplyScalar(-e.T.speed * 0.7);
            else e.vel.multiplyScalar(0.9);
            if (e.atkCd <= 0 && dist < 17 && dist > 2) {
              e.atkCd = e.T.cd;
              const from = e.pos.clone().add(new V3(0, 1.1, 0));
              const d = pp.clone().add(new V3(0, 0.9, 0)).sub(from).normalize();
              spawnOrb(from, d);
            }
          } else e.vel.multiplyScalar(0.92);
        } else {
          // slime：一跳一跳地靠近
          if (dist < e.T.aggro) {
            e.phase += dt * 5.2;
            const hop = Math.max(0, Math.sin(e.phase));
            e.vel.copy(dirToP).multiplyScalar(e.T.speed * (0.45 + hop * 1.1));
          } else {
            e.vel.multiplyScalar(0.88);
          }
        }
      } else {
        e.vel.multiplyScalar(0.82);
      }

      // 位移（限制在水里与陡坡）
      const nx = e.pos.x + e.vel.x * dt;
      const nz = e.pos.z + e.vel.z * dt;
      const nh = heightAt(nx, nz);
      if (nh > WATER_LEVEL + 0.35 && nh < 40) {
        e.pos.x = nx; e.pos.z = nz;
      } else {
        e.vel.multiplyScalar(0.6);
      }
      const gh = heightAt(e.pos.x, e.pos.z);
      const floatY = e.type === 'wisp' ? 1.5 + Math.sin(e.phase * 1.6) * 0.25 : gh;
      e.pos.y = THREE.MathUtils.lerp(e.pos.y, floatY, Math.min(1, dt * (e.type === 'wisp' ? 4 : 14)));

      // 互相分开一点
      for (const o of enemies) {
        if (o === e || !o.alive) continue;
        const dx = e.pos.x - o.pos.x, dz = e.pos.z - o.pos.z;
        const dd = dx * dx + dz * dz;
        const rr = (e.T.radius + o.T.radius) * 1.1;
        if (dd < rr * rr && dd > 0.0001) {
          const d = Math.sqrt(dd);
          e.pos.x += (dx / d) * (rr - d) * 0.5;
          e.pos.z += (dz / d) * (rr - d) * 0.5;
        }
      }
      // 不让人和兽叠在一起：硬性推到体型距离外，并抹掉往里冲的速度
      if (e.type !== 'wisp') {
        const px = e.pos.x - pp.x, pz = e.pos.z - pp.z;
        const pd = Math.hypot(px, pz);
        const minD = e.T.radius + 0.62;
        if (pd < minD && pd > 0.001) {
          const nx = px / pd, nz = pz / pd;
          e.pos.x = pp.x + nx * minD;
          e.pos.z = pp.z + nz * minD;
          const vn = e.vel.x * nx + e.vel.z * nz;
          if (vn < 0) { e.vel.x -= nx * vn; e.vel.z -= nz * vn; }
          const gh2 = heightAt(e.pos.x, e.pos.z);
          if (gh2 > WATER_LEVEL + 0.35 && gh2 < 40) e.pos.y = Math.max(e.pos.y, gh2);
        }
      }

      // 攻击
      if (!frozen && dist < e.T.range && e.atkCd <= 0 && e.type !== 'wisp') {
        e.atkCd = e.T.cd;
        hurtPlayer(e.T.dmg);
      }
      if (!frozen && dist > e.T.aggro * 1.8) {
        // 走太远就往家飘
        e.vel.addScaledVector(tmp.copy(e.home).sub(e.pos).setY(0).normalize(), 1.2);
      }

      // 姿态
      e.dir = Math.atan2(dirToP.x, dirToP.z);
      e.group.position.copy(e.pos);
      let yaw = e.dir;
      if (e.type === 'wisp') yaw += Math.sin(e.phase * 0.7) * 0.4;
      let cur = e.group.rotation.y;
      let diff = yaw - cur;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      e.group.rotation.y = cur + diff * Math.min(1, dt * 7);

      const m = e.model;
      if (m.animType === 'slime') {
        const sq = 1 + Math.sin(e.phase * 2) * 0.12;
        m.body.scale.set(2 - sq, 0.74 * sq, 2 - sq);
      } else if (m.animType === 'boar') {
        const sp = e.vel.length();
        e.phase += dt * (2 + sp * 1.6);
        const s = Math.sin(e.phase);
        m.legs[0].rotation.x = s * 0.8;
        m.legs[1].rotation.x = -s * 0.8;
        m.legs[2].rotation.x = -s * 0.8;
        m.legs[3].rotation.x = s * 0.8;
      } else {
        e.phase += dt * 2.2;
        m.body.position.y = 1.15 + Math.sin(e.phase) * 0.12;
        m.halo.position.y = m.body.position.y;
        for (let i = 0; i < m.shards.length; i++) {
          const a = e.phase * 1.4 + i * 2.09;
          m.shards[i].position.set(Math.cos(a) * 0.55, m.body.position.y + Math.sin(a * 2) * 0.2, Math.sin(a) * 0.55);
          m.shards[i].rotation.y += dt * 3;
        }
      }

      // 受击 / 冰冻变色
      const baseEmis = e.T.col;
      if (e.hurt > 0) {
        m.skin.emissive?.setHex(0xff8855);
        m.skin.emissiveIntensity = 1.6;
      } else if (e.frozen > 0) {
        m.skin.emissive?.setHex(0x4fb8e0);
        m.skin.emissiveIntensity = 1.3;
      } else {
        m.skin.emissive?.copy(baseEmis).multiplyScalar(0.35);
        m.skin.emissiveIntensity = e.type === 'wisp' ? 2.2 : 0.7;
      }

      // 血条
      if (e.hp < e.hpMax) {
        e.barBg.visible = true; e.barFg.visible = true;
        const camQ = camera.quaternion;
        e.barBg.quaternion.copy(camQ);
        e.barFg.quaternion.copy(camQ);
        e.barFg.position.y = e.T.barY;
        const k = Math.max(0, e.hp / e.hpMax);
        e.barFg.scale.set(k, 1, 1);
        e.barFg.position.x = -0.48 * (1 - k);
      }
    }
  }

  function updateProjectiles(dt) {
    const pp = player.state.pos;
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.t += dt;
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      // 火球带一点重力，出手是抛物线，落地就炸
      if (p.kind === 'fire') p.vel.y -= 3.2 * dt;
      if (p.group) p.group.position.copy(p.pos);
      if (p.mesh) {
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.y = Math.atan2(p.vel.x, p.vel.z);
        p.mesh.rotation.z += dt * 8;
      }

      // 火焰拖尾：raymarch 体积烟柱 + 亮屑
      if (p.kind === 'fire') {
        if (!p.vol) p.vol = spawnVolTrail(p.pos, p.vel, 4.4, 0.52, 99, 0.95);
        else updateVolPos(p.vol, p.pos, p.vel, 4.4 + p.t * 1.6, 0.52 + p.t * 0.1);
        for (let n = 0; n < 3; n++) {
          sparks.emit(
            p.pos.x + (Math.random() - 0.5) * 0.5, p.pos.y + (Math.random() - 0.5) * 0.5, p.pos.z + (Math.random() - 0.5) * 0.5,
            -p.vel.x * 0.06 + (Math.random() - 0.5) * 1.4, 0.6 + Math.random() * 1.6, -p.vel.z * 0.06 + (Math.random() - 0.5) * 1.4,
            0.45 + Math.random() * 0.25, 0.30 + Math.random() * 0.5,
            new THREE.Color(n === 0 ? 0xffe6b0 : 0xff8a33), 0.3,
          );
        }
      }

      let hit = false;
      if (p.owner === 'player') {
        for (const e of enemies) {
          if (!e.alive) continue;
          const r = e.T.radius + p.radius;
          if (p.pos.distanceToSquared(e.pos.clone().add(new V3(0, 0.8, 0))) < r * r) {
            if (p.kind === 'fire') {
              explodeFire(p.pos);
            } else {
              hurtEnemy(e, p.dmg, 0.8, false, new THREE.Color(0xcfeee6));
              sparks.burst(p.pos.clone(), 8, new THREE.Color(0xcfeee6), 0.8, 0.6);
            }
            hit = true;
            break;
          }
        }
        if (!hit) {
          for (const b of bosses) {
            if (!b.alive) continue;
            const r = b.radius + p.radius;
            const dy = p.pos.y - (b.pos.y + (b.height ?? 12) * 0.5);
            if (Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z) < r && Math.abs(dy) < (b.height ?? 12) * 0.75) {
              if (p.kind === 'fire') explodeFire(p.pos);
              else b.hit(p.dmg, false, new THREE.Color(0xcfeee6));
              hit = true;
              break;
            }
          }
        }
      } else {
        const r = 0.55;
        if (p.pos.distanceToSquared(pp.clone().add(new V3(0, 1.0, 0))) < r * r) {
          hurtPlayer(p.dmg);
          hit = true;
        }
      }

      // 撞地
      const gh = heightAt(p.pos.x, p.pos.z);
      if (p.pos.y <= Math.max(gh, WATER_LEVEL) + 0.1) {
        if (p.kind === 'fire') explodeFire(p.pos.clone());
        else if (p.kind === 'wave') {
          // 剑气劈地：一道浅痕 + 尘
          spawnCrater(p.pos.x, p.pos.z, 1.6, 0.3, 'dust');
          impactDeform(p.pos.x, p.pos.z, 1.4, 0.3, 'dust');
          sparks.burst(p.pos.clone(), 10, new THREE.Color(0xfff0cf), 1.0, 0.7);
        } else if (p.kind === 'wind') {
          // 风刃犁开地面：一条浅沟 + 草屑飞散
          spawnCrater(p.pos.x, p.pos.z, 2.0, 0.5, 'dust');
          impactDeform(p.pos.x, p.pos.z, 1.9, 0.5, 'dust');
          sparks.burst(p.pos.clone(), 12, new THREE.Color(0xcfeee6), 0.8, 0.7);
          sparks.burst(p.pos.clone(), 8, new THREE.Color(0x7a8b4a), 0.6, 0.6);
        }
        hit = true;
      }

      if (hit || p.life <= 0) {
        if (!hit && p.kind === 'fire') explodeFire(p.pos.clone());
        if (p.vol) { killVolTrail(p.vol, 0.3); p.vol = null; }
        disposeProjectile(p);
        projectiles.splice(i, 1);
      }
    }
  }

  function explodeFire(pos, power = 1) {
    state.fxCount++; state.lastFx = 'boom';
    const gy = Math.max(pos.y, heightAt(pos.x, pos.z));
    const R = 4.4 * power, D = 1.9 * power;
    // 真正把地面炸出一个坑：碗状下陷 + 外沿土埂 + 焦土
    spawnCrater(pos.x, pos.z, R, D, 'char');
    impactDeform(pos.x, pos.z, R, D, 'char');
    spawnScarFan(pos.x, pos.z, 7 + Math.round(power * 3), 5.6 * power, 0xff6412, 7);
    spawnBlast(pos.x, gy + 1.5, pos.z, 3.0 * power, 13.0 * power, 0.66);
    spawnBlast(pos.x + (rng() - 0.5) * 1.4, gy + 1.9, pos.z + (rng() - 0.5) * 1.4, 1.6 * power, 6.4 * power, 0.42);
    spawnDome(new V3(pos.x, gy + 1.1, pos.z), 0.4, 4.2 * power, 0.5, 0xff7a2c, 0.5);
    spawnDome(new V3(pos.x, gy + 0.8, pos.z), 0.3, 2.2 * power, 0.32, 0xffdca0, 0.6);
    spawnDome(new V3(pos.x, gy + 0.25, pos.z), 0.2, 1.6 * power, 0.24, 0xfffbe8, 1.0, 0.55);
    spawnRing(pos.x, gy + 0.05, pos.z, 0.5, 6.6 * power, 0.75, 0.75, 0xffa347);
    spawnRing(pos.x, gy + 0.05, pos.z, 0.3, 3.6 * power, 0.55, 0.55, 0xffe9bc);
    spawnRing(pos.x, gy + 1.4, pos.z, 0.6, 4.4 * power, 0.4, 0.5, 0xffbf72);
    sparks.burst(pos.clone(), Math.round(90 * power), new THREE.Color(0xff8c33), 2.6 * power, 1.6 * power);
    sparks.burst(pos.clone(), Math.round(34 * power), new THREE.Color(0xfff0cc), 1.8 * power, 1.0);
    // 烟柱：暗色慢速粒子往上飘，让爆炸有体积
    for (let i = 0; i < 26; i++) {
      const a = rng() * 6.28, rr = 0.2 + rng() * 1.9 * power;
      sparks.emit(
        pos.x + Math.cos(a) * rr, gy + 0.3 + rng() * 1.2, pos.z + Math.sin(a) * rr,
        Math.cos(a) * (0.4 + rng() * 1.1), 1.6 + rng() * 2.4, Math.sin(a) * (0.4 + rng() * 1.1),
        0.7 + rng() * 0.6, 2.2 + rng() * 1.6, new THREE.Color(0x8a7f74), 1.1,
      );
    }
    spawnDebris(new V3(pos.x, gy + 0.5, pos.z), Math.round(9 * power), 0.9 * power);
    // 火柱：三层上叠火团，从坑口向上抽，让爆炸有"冲天的火"
    spawnBlast(pos.x, gy + 3.2, pos.z, 2.1 * power, 7.0 * power, 0.5);
    spawnBlast(pos.x, gy + 6.4, pos.z, 1.5 * power, 4.6 * power, 0.62);
    spawnBlast(pos.x, gy + 9.2, pos.z, 1.0 * power, 3.0 * power, 0.7);
    for (let i = 0; i < 18; i++) {
      const a = rng() * 6.28, rr = rng() * 1.4 * power;
      sparks.emit(
        pos.x + Math.cos(a) * rr, gy + 0.6 + rng() * 1.4, pos.z + Math.sin(a) * rr,
        Math.cos(a) * 0.5, 4.2 + rng() * 4.0, Math.sin(a) * 0.5,
        0.5 + rng() * 0.4, 2.4 + rng() * 1.6, new THREE.Color(0xff7a26), 1.0,
      );
    }
    popLight(pos.clone(), 0xff8033, 34 * power, 0.9);
    screenFlash('255,150,70', 0.45);
    sfx.boom();
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(pos);
      if (d < 4.6 * power) hurtEnemy(e, 58 * (1 - d / (5.8 * power)) + 14, 1.6, false, new THREE.Color(0xffb060));
    }
    hitBosses(pos, 5.2 * power, 62 * power, false, new THREE.Color(0xffb060));
    state.shake = Math.max(state.shake, 0.85 * power);
  }

  /* ---------------- 输入 ---------------- */
  function getAll() {
    return { enemies, projectiles, state, cd, spellDef };
  }

  function setHud() {
    const hpFill = document.getElementById('hpFill');
    const mpFill = document.getElementById('mpFill');
    const hpText = document.getElementById('hpText');
    const mpText = document.getElementById('mpText');
    if (hpFill) hpFill.style.width = `${Math.max(0, state.hp / state.hpMax) * 100}%`;
    if (mpFill) mpFill.style.width = `${Math.max(0, state.mp / state.mpMax) * 100}%`;
    if (hpText) hpText.textContent = `${Math.max(0, Math.round(state.hp))}`;
    if (mpText) mpText.textContent = `${Math.round(state.mp)}`;
    const combo = document.getElementById('combo');
    if (combo) {
      if (state.comboT > 0 && state.combo > 0) {
        combo.textContent = state.combo === 2 ? '重 斩' : `${state.combo + 1} HIT`;
        combo.classList.add('on');
      } else combo.classList.remove('on');
    }
    if (pulseT <= 0) {
      for (const kind of ['attack', 'fire', 'frost', 'thunder', 'wind', 'void', 'earth']) {
        const el = document.querySelector(`.skill[data-skill="${kind}"]`);
        if (!el) continue;
        const c = cd[kind];
        const dur = kind === 'attack' ? 0.44 : spellDef[kind].cd;
        const pct = Math.max(0, Math.min(1, c / dur));
        const bar = el.querySelector('.cd');
        if (bar) bar.style.height = `${pct * 100}%`;
        const need = kind === 'attack' ? 0 : spellDef[kind].mp;
        el.classList.toggle('low', state.mp < need);
        el.classList.toggle('ready', c <= 0.001 && state.mp >= need);
      }
    }
    pulseT -= 0.016;
  }

  /* ---------------- 主更新 ---------------- */
  function update(dt) {
    // 冷却 / 回蓝 / 连段计时
    for (const k in cd) if (cd[k] > 0) cd[k] = Math.max(0, cd[k] - dt);
    state.mp = Math.min(state.mpMax, state.mp + mpRegen * dt);
    state.invuln = Math.max(0, state.invuln - dt);
    state.shake = Math.max(0, state.shake - dt * 3.2);
    state.hitFlash = Math.max(0, state.hitFlash - dt * 5);
    if (state.comboT > 0) {
      state.comboT -= dt;
      if (state.comboT <= 0) state.combo = 0;
    }
    pulseT = Math.max(pulseT, 0);
    if (pulseT <= 0) pulseT = 0;

    updateEnemies(dt);
    updateProjectiles(dt);
    updateRings(dt);
    updateDomes(dt);
    updateArcs(dt);
    updateShards(dt);
    updateDebris(dt);
    updateBlast(dt);
    updateDust(dt);
    updateScars(dt);
    updateCrackDecals(dt);
    updateSigils(dt);
    updateBeams(dt);
    updateMeteors(dt);
    updateVolTrails(dt);
    updateCharge(dt);
    updateFrostFront(dt);
    updateTornadoes(dt);
    updateSingularities(dt);
    updateDamage(dt);
    sparks.update(dt);

    if (flashFx > 0) {
      flashFx = Math.max(0, flashFx - dt * 2.4);
      const el = document.getElementById('flashfx');
      if (el) el.style.opacity = String(flashFx * 0.9);
    }

    if (flashT < flashDur) {
      flashT += dt;
      const k = Math.max(0, 1 - flashT / flashDur);
      flash.intensity = flashPeak * k * k;
    } else flash.intensity = 0;

    if (boltFlash2 > 0) {
      boltFlash2 -= dt;
      if (boltFlash2 <= 0) screenFlash('240,250,255', 0.18);
    }
    if (boltT > 0) {
      boltT -= dt;
      boltGroup.visible = false;
      boltMat.opacity = Math.max(0, boltT / 0.30);
      boltGlowMat.opacity = Math.max(0, 0.22 * (boltT / 0.30));
      forkMat.opacity = Math.max(0, 0.75 * (boltT / 0.30));
      for (const m of boltThin) m.material.opacity = Math.max(0, (m === boltThin[0] ? 0.9 : 0.6) * (boltT / 0.30));
      for (const m of branchPool) m.material.opacity = Math.max(0, 0.5 * (boltT / 0.30));
      if (boltT <= 0) {
        for (const m of boltThin) m.visible = false;
        for (const m of branchPool) m.visible = false;
      }
    }

    // 屏幕反馈
    const hurtfx = document.getElementById('hurtfx');
    if (hurtfx) hurtfx.classList.toggle('on', state.hitFlash > 0.6);

    // 准星锁定
    const cross = document.getElementById('crosshair');
    if (cross) {
      const fw = forwardVec();
      const n = nearestEnemy(player.state.pos.clone().setY(0), 26);
      let hot = false;
      if (n) {
        const to = n.pos.clone().sub(player.state.pos).setY(0).normalize();
        hot = to.dot(fw) > 0.75;
      }
      cross.classList.toggle('hot', hot);
    }

    setHud();
  }

  return { update, attack, cast, state, enemies, getAll, hurtPlayer, spawnRing, beginCharge, releaseCharge, cancelCharge, setBosses };
}














