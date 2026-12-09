// 天空穹顶 · 云海 · 浮空层群 · 飞鸟
import * as THREE from '../vendor/three.module.js';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunColor, uMoonDir;
uniform vec3 uCloudColor, uCloudShade;
uniform float uTime, uStars, uCloud, uMoonUp, uSunSize, uHaze, uGlow;

float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise2(p); p *= 2.03; a *= 0.5; }
  return s;
}

void main() {
  vec3 dir = normalize(vDir);
  float up = clamp(dir.y, -1.0, 1.0);

  // 天顶 → 地平线 渐变
  float t = pow(clamp(up, 0.0, 1.0), 0.62);
  vec3 col = mix(uHorizon, uZenith, t);
  // 地平线雾霭
  float hz = exp(-max(up, 0.0) * 6.5);
  col = mix(col, uGround, hz * uHaze);
  if (up < 0.0) col = mix(col, uGround * 0.72, clamp(-up * 2.2, 0.0, 1.0));

  // 太阳光晕
  float sd = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 5.0) * 0.10 + pow(sd, 96.0) * 0.40 + pow(sd, 420.0) * 0.9) * uGlow;
  float cEdge = cos(0.0065 * uSunSize);
  float cCore = cos(0.0045 * uSunSize);
  float sunDisc = smoothstep(cEdge, cCore, sd);
  col = mix(col, uSunColor * 1.35, sunDisc);

  // 月亮
  float md = max(dot(dir, uMoonDir), 0.0);
  float moonDisc = smoothstep(0.99955, 0.99985, md) * uMoonUp;
  float moonGlow = pow(md, 90.0) * 0.35 * uMoonUp;
  col += vec3(0.72, 0.8, 1.0) * moonGlow;
  col = mix(col, vec3(0.94, 0.96, 1.0), moonDisc);

  // 星空与银河
  if (uStars > 0.001 && up > -0.05) {
    vec2 sp = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0)));
    float stars = 0.0;
    for (int L = 0; L < 2; L++) {
      float cells = L == 0 ? 150.0 : 320.0;
      float size = L == 0 ? 0.22 : 0.09;
      float bright = L == 0 ? 0.85 : 1.5;
      vec2 q = sp * cells + float(L) * 37.0;
      vec2 id = floor(q);
      vec2 f = fract(q) - 0.5;
      vec2 off = (vec2(hash21(id), hash21(id + 9.1)) - 0.5) * 0.46;
      float d = length(f - off);
      float keep = step(L == 0 ? 0.90 : 0.982, hash21(id + 2.3));
      float tw = 0.6 + 0.4 * sin(uTime * 1.4 + hash21(id + 5.5) * 41.0);
      stars += smoothstep(size, 0.0, d) * keep * tw * bright;
    }
    // 银河带
    vec3 axis = normalize(vec3(0.36, 0.28, 0.89));
    float band = pow(1.0 - abs(dot(dir, axis)), 3.2);
    float mw = band * fbm2(dir.xz * 3.4 + dir.y * 2.0) * 0.9;
    float horizonFade = smoothstep(-0.02, 0.22, up);
    col += (vec3(0.85, 0.9, 1.0) * stars * 0.85 + vec3(0.55, 0.62, 0.9) * mw * 0.18) * uStars * horizonFade;
  }

  // 云层（投影到高空平面）
  if (uCloud > 0.001) {
    float y = max(dir.y, 0.022);
    vec2 cp = dir.xz / y;
    vec2 drift = vec2(uTime * 0.0045, uTime * 0.0022);
    float c1 = fbm2(cp * vec2(0.85, 1.5) + drift);
    float c2 = fbm2(cp * vec2(2.2, 3.4) - drift * 1.7 + 11.0);
    float cover = smoothstep(0.54, 0.88, c1 * 0.72 + c2 * 0.28);
    // 长条层云
    float stratus = smoothstep(0.55, 0.92, fbm2(vec2(cp.x * 0.28, cp.y * 2.6) + drift * 0.6));
    cover = max(cover, stratus * 0.42);
    float fade = smoothstep(0.015, 0.22, dir.y) * (1.0 - smoothstep(0.9, 1.0, dir.y) * 0.35);
    float lit = clamp(dot(normalize(vec3(dir.x, 0.85, dir.z)), uSunDir) * 0.5 + 0.55, 0.0, 1.0);
    vec3 cloudCol = mix(uCloudShade, uCloudColor, lit);
    cloudCol += uSunColor * pow(sd, 12.0) * 0.5 * cover;
    col = mix(col, cloudCol, cover * uCloud * fade);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSky() {
  const uniforms = {
    uZenith: { value: new THREE.Color(0x2f74c8) },
    uHorizon: { value: new THREE.Color(0xcfe3ee) },
    uGround: { value: new THREE.Color(0xb6c8d2) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff4d8) },
    uMoonDir: { value: new THREE.Vector3(-0.3, 0.7, -0.4).normalize() },
    uCloudColor: { value: new THREE.Color(0xffffff) },
    uCloudShade: { value: new THREE.Color(0xd7e3ee) },
    uTime: { value: 0 },
    uStars: { value: 0 },
    uCloud: { value: 1 },
    uMoonUp: { value: 0 },
    uSunSize: { value: 1 },
    uHaze: { value: 0.55 },
    uGlow: { value: 1 },
  };

  const geo = new THREE.SphereGeometry(1850, 48, 24);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  mesh.name = 'sky';

  return { mesh, uniforms };
}

/* ---------------- 高空云团（体积感云簇） ---------------- */
export function createClouds(count = 104) {
  const geo = new THREE.SphereGeometry(1, 12, 8);
  // 顶部略扁、底部带一点拉伸，堆叠起来更像积云
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    emissive: 0x8ea2b8,
    emissiveIntensity: 0.34,
    flatShading: false,
    transparent: true,
    opacity: 0.96,
    depthWrite: true,
    fog: true,
  });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.name = 'clouds';
  inst.castShadow = false;
  inst.receiveShadow = false;
  inst.frustumCulled = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();

  const rng = mulberry(2026);
  let idx = 0;
  const clusters = 14;
  for (let c = 0; c < clusters; c++) {
    const ang = rng() * Math.PI * 2;
    const rad = 480 + rng() * 700;
    const base = new THREE.Vector3(Math.cos(ang) * rad, 350 + rng() * 190, Math.sin(ang) * rad);
    const puffs = 8;
    const wide = 1 + rng() * 0.8;
    for (let i = 0; i < puffs && idx < count; i++) {
      const t = i / (puffs - 1);
      p.copy(base).add(new THREE.Vector3((rng() - 0.5) * 200 * wide, Math.sin(t * Math.PI) * 30 + (rng() - 0.5) * 20, (rng() - 0.5) * 130));
      const sc = 64 + Math.sin(t * Math.PI) * 66 + rng() * 30;
      s.set(sc * (1 + rng() * 0.5), sc * (0.40 + rng() * 0.18), sc * (0.8 + rng() * 0.4));
      q.setFromEuler(new THREE.Euler(0, rng() * Math.PI, 0));
      m.compose(p, q, s);
      inst.setMatrixAt(idx, m);
      col.setHex(0xffffff);
      col.offsetHSL(0.58, 0.08, -0.02 + rng() * 0.04);
      inst.setColorAt(idx, col);
      idx++;
    }
  }
  for (; idx < count; idx++) {
    m.compose(new THREE.Vector3(0, -9999, 0), q, new THREE.Vector3(0.01, 0.01, 0.01));
    inst.setMatrixAt(idx, m);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return inst;
}

/* ---------------- 浮空层群（艾恩葛朗特式层叠） ---------------- */
export function createFloatingFloors() {
  const group = new THREE.Group();
  group.name = 'floors';

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a4239, roughness: 1, metalness: 0, flatShading: true });
  const topMat = new THREE.MeshStandardMaterial({ color: 0x557f3a, roughness: 0.95, metalness: 0 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x6d6055, roughness: 1, metalness: 0 });
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xd8cdb6, roughness: 0.9, metalness: 0 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4a6b6f, roughness: 0.85, metalness: 0 });

  const rng = mulberry(77123);
  const layers = [
    { ang: 2.1, dist: 1180, y: 620, r: 92, tilt: 0.05 },
    { ang: 3.5, dist: 1360, y: 800, r: 70, tilt: -0.04 },
    { ang: 0.6, dist: 1520, y: 980, r: 108, tilt: 0.03 },
    { ang: 4.6, dist: 1290, y: 1180, r: 54, tilt: -0.06 },
  ];

  for (const L of layers) {
    const g = new THREE.Group();
    g.position.set(Math.cos(L.ang) * L.dist, L.y, Math.sin(L.ang) * L.dist);
    g.rotation.y = rng() * Math.PI;
    g.rotation.z = L.tilt;

    // 顶面草原圆盘
    const top = new THREE.Mesh(new THREE.CylinderGeometry(L.r, L.r * 0.98, 7, 24, 1), topMat);
    top.position.y = 0;
    g.add(top);

    // 岩体：倒锥台阶，越往下越窄，像被"切"下来的一块陆地
    const strata = 3;
    for (let i = 0; i < strata; i++) {
      const t = i / strata;
      const rt = L.r * (1 - t * 0.55);
      const rb = L.r * (1 - (t + 1 / strata) * 0.55);
      const hh = L.r * 0.32;
      const layer = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, hh, 22, 1), i % 2 ? rockMat : wallMat);
      layer.position.y = -4 - i * hh * 0.95;
      g.add(layer);
    }
    // 底下挂几块碎岩
    for (let i = 0; i < 4; i++) {
      const a = rng() * Math.PI * 2;
      const rr = rng() * L.r * 0.4;
      const sz = 8 + rng() * 16;
      const chunk = new THREE.Mesh(new THREE.IcosahedronGeometry(sz, 0), rockMat);
      chunk.position.set(Math.cos(a) * rr, -8 - L.r * 0.95 - rng() * 20, Math.sin(a) * rr);
      chunk.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      chunk.scale.set(1, 1.4, 1);
      g.add(chunk);
    }

    // 边缘岩层
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(L.r * 1.005, L.r * 0.95, 9, 24, 1), wallMat);
    rim.position.y = -6;
    g.add(rim);

    // 层上的城镇剪影
    const n = 5 + Math.floor(rng() * 5);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const rr = rng() * L.r * 0.68;
      const h = 8 + rng() * 22;
      const w = 4 + rng() * 7;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), wallMat);
      b.position.set(Math.cos(a) * rr, 3.5 + h / 2, Math.sin(a) * rr);
      g.add(b);
      if (h > 14) {
        const r = new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, h * 0.42, 4), roofMat);
        r.position.set(b.position.x, 3.5 + h + h * 0.21, b.position.z);
        r.rotation.y = Math.PI / 4;
        g.add(r);
      }
    }
    // 一盏中心高塔
    const th = 34 + rng() * 26;
    const tw = 9;
    const t1 = new THREE.Mesh(new THREE.CylinderGeometry(tw * 0.7, tw, th, 8), towerMat);
    t1.position.y = 3.5 + th / 2;
    g.add(t1);
    const t2 = new THREE.Mesh(new THREE.ConeGeometry(tw * 0.95, th * 0.5, 8), roofMat);
    t2.position.y = 3.5 + th + th * 0.25;
    g.add(t2);

    // 落下的细瀑布
    const wf = new THREE.Mesh(
      new THREE.PlaneGeometry(4.5, L.r * 1.5),
      new THREE.MeshBasicMaterial({ color: 0xcfeff5, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, fog: true })
    );
    wf.position.set(L.r * 0.55, -L.r * 0.7, 0);
    wf.rotation.y = Math.PI / 2;
    g.add(wf);

    g.userData.baseY = L.y;
    g.userData.phase = rng() * Math.PI * 2;
    group.add(g);
  }

  group.userData.update = (t) => {
    for (const g of group.children) {
      g.position.y = g.userData.baseY + Math.sin(t * 0.12 + g.userData.phase) * 5;
    }
  };
  return group;
}

/* ---------------- 飞鸟 ---------------- */
export function createBirds(count = 18) {
  const group = new THREE.Group();
  group.name = 'birds';
  const mat = new THREE.MeshLambertMaterial({ color: 0x2b3038, side: THREE.DoubleSide });
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1.15, 0, 0.18, 0.1, 0, -0.55], 3));
  wingGeo.computeVertexNormals();

  const rng = mulberry(4417);
  const birds = [];
  for (let i = 0; i < count; i++) {
    const b = new THREE.Group();
    const wl = new THREE.Mesh(wingGeo, mat);
    const wr = new THREE.Mesh(wingGeo, mat);
    wr.scale.x = -1;
    b.add(wl, wr);
    const s = 0.7 + rng() * 0.6;
    b.scale.setScalar(s);
    b.userData = {
      wingL: wl, wingR: wr,
      phase: rng() * Math.PI * 2,
      radius: 90 + rng() * 130,
      speed: 0.16 + rng() * 0.12,
      h: 34 + rng() * 26,
      center: new THREE.Vector3((rng() - 0.5) * 240, 0, (rng() - 0.5) * 240),
      flap: 5 + rng() * 3,
    };
    birds.push(b);
    group.add(b);
  }

  group.userData.update = (t) => {
    for (const b of birds) {
      const u = b.userData;
      const a = t * u.speed + u.phase;
      b.position.set(
        u.center.x + Math.cos(a) * u.radius,
        u.h + Math.sin(t * 0.6 + u.phase) * 3 + 14,
        u.center.z + Math.sin(a) * u.radius * 0.8
      );
      b.rotation.y = -a + Math.PI / 2;
      b.rotation.z = Math.sin(t * 0.7 + u.phase) * 0.15;
      const flap = Math.sin(t * u.flap + u.phase) * 0.62;
      u.wingL.rotation.z = flap;
      u.wingR.rotation.z = -flap;
    }
  };
  return group;
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
