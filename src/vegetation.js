// 植被：风吹草浪 · 野花 · 芦苇 · 林木 · 山岩
import * as THREE from '../vendor/three.module.js';
import { heightAt, WATER_LEVEL, WORLD, TOWN, smoothstep, fbm } from './terrain.js';
import { inRuin } from './sites.js';
import { mulberry } from './sky.js';

/* ---------- 一小丛草（6 根叶片，3 段，带弯曲） ---------- */
function tuftGeometry() {
  const pos = [];
  const col = [];
  const idx = [];
  const levels = [0, 0.42, 0.75, 1.0];
  const widths = [0.052, 0.04, 0.022, 0.0];
  let base = 0;
  for (let b = 0; b < 6; b++) {
    const ang = b * 1.05 + 0.18;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    // 每根不同的高度与倾斜，成簇自然
    const hgt = 0.36 + ((b * 37) % 11) / 11 * 0.26;
    const lean = 0.09 + ((b * 53) % 13) / 13 * 0.17;
    const bend = 0.5 + ((b * 71) % 9) / 9 * 0.45;
    for (let i = 0; i < 4; i++) {
      const y = levels[i] * hgt;
      const w = widths[i];
      const offX = lean * Math.pow(levels[i], 1.7) * bend;
      for (const side of [-1, 1]) {
        const x = offX + side * w;
        pos.push(x * ca, y, x * sa);
        // 根深尖亮：与顶部亮度差异明显，逆光更有层次
        const v = levels[i];
        const shade = 0.52 + Math.pow(v, 0.9) * 0.62;
        col.push(shade * 1.0, shade * 0.99, shade * 0.82);
      }
    }
    for (let i = 0; i < 3; i++) {
      const a = base + i * 2, bb = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, bb, bb, c, d);
    }
    base += 8;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  // 法线统一朝上：避免细长叶片自阴影产生斑驳黑点，草地受光更均匀
  const nrm = new Float32Array(pos.length);
  for (let i = 0; i < nrm.length; i += 3) {
    nrm[i] = 0; nrm[i + 1] = 1; nrm[i + 2] = 0.28;
  }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.normalizeNormals();
  return g;
}

function addWind(mat, uTime, fadeFar, innerK = 0.62) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uFadeFar = { value: fadeFar };
    shader.uniforms.uInner = { value: fadeFar * innerK };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform float uFadeFar;
        uniform float uInner;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 iOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 wOrigin = modelMatrix * iOrigin;
        float cdist = distance(cameraPosition, wOrigin.xyz);
        transformed *= 1.0 - smoothstep(uInner, uFadeFar, cdist);
        float ph = uTime * 1.55 + wOrigin.x * 0.11 + wOrigin.z * 0.085;
        float amp = pow(max(position.y, 0.0), 1.5) * 0.30;
        transformed.x += sin(ph) * amp + sin(uTime * 3.4 + wOrigin.z * 0.3) * amp * 0.25;
        transformed.z += cos(uTime * 1.15 + wOrigin.z * 0.09) * amp * 0.45;`);
    // 叶片法线统一朝上：双面渲染时背面不会被翻成死黑
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `vec3 normal = normalize(vec3(0.0, 1.0, 0.24));
       vec3 nonPerturbedNormal = normal;`
    );
  };
  mat.customProgramCacheKey = () => 'wind' + fadeFar + innerK;
}

/* ---------- 草卡片贴图（透明底，画一丛草） ---------- */
function grassCardTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rnd = mulberry(60607);
  const blades = 38;
  for (let i = 0; i < blades; i++) {
    const baseX = size * (0.06 + rnd() * 0.88);
    const h = size * (0.55 + rnd() * 0.42);
    const lean = (rnd() - 0.5) * size * 0.48;
    const w0 = size * (0.010 + rnd() * 0.016);
    const tipX = baseX + lean;
    const tipY = size - h;
    const dark = 0.72 + rnd() * 0.3;

    const grd = ctx.createLinearGradient(baseX, size, tipX, tipY);
    grd.addColorStop(0, `rgb(${Math.round(62 * dark)},${Math.round(92 * dark)},${Math.round(44 * dark)})`);
    grd.addColorStop(0.5, `rgb(${Math.round(112 * dark)},${Math.round(152 * dark)},${Math.round(70 * dark)})`);
    grd.addColorStop(1, `rgb(${Math.round(178 * dark)},${Math.round(208 * dark)},${Math.round(112 * dark)})`);

    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.moveTo(baseX - w0, size);
    ctx.quadraticCurveTo(baseX - w0 * 0.4 + lean * 0.35, size - h * 0.55, tipX, tipY);
    ctx.quadraticCurveTo(baseX + w0 * 0.4 + lean * 0.35, size - h * 0.55, baseX + w0, size);
    ctx.closePath();
    ctx.fill();
  }

  // 几片宽叶，增加层次
  for (let i = 0; i < 7; i++) {
    const baseX = size * (0.15 + rnd() * 0.7);
    const h = size * (0.30 + rnd() * 0.3);
    const lean = (rnd() - 0.5) * size * 0.5;
    const w0 = size * 0.045;
    const grd = ctx.createLinearGradient(baseX, size, baseX + lean, size - h);
    grd.addColorStop(0, 'rgba(48,74,34,1)');
    grd.addColorStop(1, 'rgba(120,160,78,1)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.moveTo(baseX - w0, size);
    ctx.quadraticCurveTo(baseX + lean * 0.5 - w0 * 0.2, size - h * 0.5, baseX + lean, size - h);
    ctx.quadraticCurveTo(baseX + lean * 0.5 + w0 * 0.2, size - h * 0.5, baseX + w0, size);
    ctx.closePath();
    ctx.fill();
  }

  // 边缘羽化遮罩：去掉卡片四边的硬直边，让相邻草卡自然融合
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(size / 2, size * 0.62, size * 0.10, size / 2, size * 0.62, size * 0.56);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.72, 'rgba(0,0,0,0.96)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ---------- 十字草卡（两片交叉的面片，贴草卡片贴图） ---------- */
function grassCardGeometry() {
  const w = 0.98, h = 1.0;
  const pos = [
    -w / 2, 0, 0, w / 2, 0, 0, w / 2, h, 0, -w / 2, h, 0,
    0, 0, -w / 2, 0, 0, w / 2, 0, h, w / 2, 0, h, -w / 2,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  const nrm = [];
  for (let i = 0; i < 8; i++) nrm.push(0, 1, 0.22);
  const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.normalizeNormals();
  g.setIndex(idx);
  return g;
}

/* ---------- 草地（跟随主角的草卡场，保证近景密度） ---------- */
/* ---------- 草叶几何（带 aT 沿叶参数、aBlade 每叶随机） ---------- */
function bladeTuftGeometry() {
  const pos = [], aT = [], aBlade = [], idx = [];
  const rows = [0, 0.34, 0.68, 1.0];
  const ws = [0.014, 0.010, 0.005, 0.0];
  const BLADES = 6;
  let base = 0;
  for (let b = 0; b < BLADES; b++) {
    const ang = b * 1.0472 + 0.35 + (b % 2) * 0.32;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const lean = 0.26 + (b % 3) * 0.09 + b * 0.012;
    const shade = 0.26 + b * 0.13;
    const hh = 0.34 + (b % 3) * 0.06 + (b % 2) * 0.04;
    for (let i = 0; i < 4; i++) {
      const t = rows[i];
      const y = t * hh;
      const w = ws[i] * (0.92 + (b % 3) * 0.06);
      const off = lean * Math.pow(t, 2.4);
      for (const side of [-1, 1]) {
        pos.push((off + side * w) * ca, y, (off + side * w) * sa);
        aT.push(t);
        aBlade.push(shade);
      }
    }
    for (let i = 0; i < 3; i++) {
      const a = base + i * 2, bb = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, bb, bb, c, d);
    }
    base += 8;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(aBlade, 1));
  g.setIndex(idx);
  return g;
}

const GRASS_VERT = /* glsl */ `
precision highp float;
attribute float aT;
attribute float aBlade;
uniform float uTime, uFadeNear, uFadeFar, uWindAmp;
uniform vec2 uWindDir;
varying vec3 vWorld;
varying float vT;
varying float vShade;
varying float vFade;
varying vec3 vInst;
void main(){
  #ifdef USE_INSTANCING
    vec3 origin = instanceMatrix[3].xyz;
    vec4 wp0 = instanceMatrix * vec4(position, 1.0);
  #else
    vec3 origin = vec3(0.0);
    vec4 wp0 = vec4(position, 1.0);
  #endif
  #ifdef USE_INSTANCING_COLOR
    vInst = instanceColor;
  #else
    vInst = vec3(1.0);
  #endif

  float h = max(wp0.y - origin.y, 0.0);
  float k = clamp(h / 0.40, 0.0, 1.0);

  float ph = dot(origin.xz, uWindDir) * 0.09 - uTime * 1.25 + aBlade * 2.4;
  float gust = 0.55 + 0.45 * sin(uTime * 0.5 + dot(origin.xz, vec2(0.055, 0.043)) * 2.4);
  float amp = k * k * uWindAmp * gust;
  wp0.xz += uWindDir * amp * (0.9 + 0.18 * sin(ph));
  wp0.xz += vec2(-uWindDir.y, uWindDir.x) * sin(ph * 1.6) * amp * 0.32;

  float dist = distance(cameraPosition, origin);
  vFade = 1.0 - smoothstep(uFadeNear, uFadeFar, dist);
  // 边缘把草缩回地面，避免出现整齐的边界
  float shrink = mix(0.15, 1.0, smoothstep(0.0, 1.0, vFade));
  vec3 dissolved = mix(origin, wp0.xyz, shrink);

  vT = aT; vShade = aBlade;
  vWorld = dissolved;
  gl_Position = projectionMatrix * viewMatrix * vec4(dissolved, 1.0);
}
`;

const GRASS_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir, uSunColor, uSkyColor, uGroundColor, uFogColor;
uniform float uSunInt, uAmbient, uFogDensity, uTime;
varying vec3 vWorld;
varying float vT;
varying float vShade;
varying float vFade;
varying vec3 vInst;

float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main(){
  vec3 albedo = mix(vec3(0.10, 0.17, 0.06), vec3(0.48, 0.62, 0.27), pow(vT, 1.15));
  albedo *= vInst * (0.80 + 0.36 * vShade);

  // 大尺度草皮色斑：让原野有干湿、明暗的块面变化
  float cp1 = sin(vWorld.x * 0.048) * cos(vWorld.z * 0.041);
  float cp2 = sin(vWorld.x * 0.013 + 2.1) * sin(vWorld.z * 0.017 - 1.3);
  float mottle = clamp(cp1 * 0.5 + cp2 * 0.5 + 0.5, 0.0, 1.0);
  albedo = mix(albedo, albedo * vec3(1.06, 1.00, 0.80), mottle * mottle * 0.42);
  albedo *= 0.92 + mottle * 0.16;

  // 草地自己的明暗块面：云影 + 地势起伏，避免一整片均匀绿
  float patchN = gn(vWorld.xz * 0.011 + vec2(uTime * 0.006, 0.0)) * 0.65
               + gn(vWorld.xz * 0.036 - vec2(0.0, uTime * 0.004)) * 0.35;
  albedo *= 0.86 + patchN * 0.26;

  // 叶片朝向：横向法线，随风摆动后逐叶不同
  float a = vShade * 6.2831 + vT * 0.6;
  vec3 N = normalize(vec3(sin(a) * 0.55, 0.82, cos(a) * 0.55));
  float ndl = clamp(dot(N, uSunDir), 0.0, 1.0);
  vec3 V = normalize(cameraPosition - vWorld);

  // 逆光透光：从叶片背后看会发亮
  float trans = pow(clamp(dot(V, -uSunDir), 0.0, 1.0), 2.6);
  vec3 c = albedo * (uSkyColor * uAmbient * 0.82 + uSunColor * uSunInt * (0.14 + ndl * 0.40));
  c += albedo * uSunColor * trans * uSunInt * 0.30 * (0.3 + vT);
  // 根部 AO
  c *= (0.52 + 0.48 * pow(vT, 0.75));

  // 距离雾 + 边缘融入地面
  float d = distance(cameraPosition, vWorld);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  c = mix(c, uFogColor, fog);
  c = mix(c, albedo * uSkyColor * uAmbient * 0.9, 1.0 - smoothstep(0.0, 1.0, vFade) * 0.85);

  gl_FragColor = vec4(c, 1.0);
}
`;

export function createGrassField(grid, count = 52000, radius = 78, opts = {}) {
  const geo = bladeTuftGeometry();
  const sm = opts.scaleMul ?? 1.0;
  const tall = opts.tall ?? 1.0;

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff3d8) },
    uSkyColor: { value: new THREE.Color(0xbcd9f2) },
    uGroundColor: { value: new THREE.Color(0x6f7a52) },
    uFogColor: { value: new THREE.Color(0xc6dbe8) },
    uSunInt: { value: 2.4 },
    uAmbient: { value: 1.6 },
    uFogDensity: { value: 0.00086 },
    uFadeNear: { value: radius * 0.72 },
    uFadeFar: { value: radius * 1.02 },
    uWindAmp: { value: 0.055 },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GRASS_VERT,
    fragmentShader: GRASS_FRAG,
    side: THREE.DoubleSide,
  });
  mat.name = 'grassMat';

  const uTime = uniforms.uTime;

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'grass';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const greens = [0xccd9a0, 0xbfcd92, 0xdae4b6, 0xaec283, 0xc6d39a, 0xa8bb7c];

  let seed = opts.seed ?? 11;
  let centerX = 1e9, centerZ = 1e9;
  let cursor = 0;
  let rebuilding = false;
  let tx = 0, tz = 0;

  function rnd(i, k) {
    const v = Math.sin(i * 127.1 + k * 311.7 + seed * 74.7) * 43758.5453123;
    return v - Math.floor(v);
  }

  function write(i) {
    const a = rnd(i, 1) * Math.PI * 2;
    const rr = Math.sqrt(rnd(i, 2)) * radius;
    const x = tx + Math.cos(a) * rr;
    const z = tz + Math.sin(a) * rr;
    const h = grid.get(x, z);

    let scale = 0;
    if (h > 1.05 && h < 56 && !inRuin(x, z, 1.2)) {
      const sx = grid.get(x + 1.6, z), sz = grid.get(x, z + 1.6);
      const slope = Math.hypot(sx - h, sz - h) / 1.6;
      if (slope < 0.7) {
        const patch = fbm(x * 0.045, z * 0.045, 3, 17) * 0.5 + 0.5;
        scale = (0.48 + rnd(i, 3) * 0.24 + patch * 0.10) * sm;
      }
    }

    if (scale > 0) {
      const dt = Math.hypot(x - TOWN.x, z - TOWN.z);
      if (dt < TOWN.r * 0.55) scale = 0;
      else if (dt < TOWN.r) scale *= 0.3;
    }

    if (scale <= 0) {
      m.compose(new THREE.Vector3(0, -999, 0), q.identity(), new THREE.Vector3(0.0001, 0.0001, 0.0001));
      mesh.setMatrixAt(i, m);
      return;
    }

    p.set(x, h - 0.02, z);
    s.set(scale * (1.05 + rnd(i, 4) * 0.45), scale * tall * (0.85 + rnd(i, 5) * 0.45), scale * (1.05 + rnd(i, 6) * 0.45));
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(i, 7) * Math.PI * 2);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);

    col.setHex(greens[Math.floor(rnd(i, 8) * greens.length)]);
    if (rnd(i, 12) < 0.09) col.setHex(0xc2b47e);   // 少量枯草穗，打破满屏同色
    col.lerp(new THREE.Color(0x9dab63), smoothstep(34, 62, h) * 0.2);
    col.offsetHSL((rnd(i, 10) - 0.5) * 0.04, (rnd(i, 11) - 0.5) * 0.1, (rnd(i, 9) - 0.5) * 0.08);
    mesh.setColorAt(i, col);
  }

  function rebuild(cx, cz, instant = true) {
    tx = cx; tz = cz;
    seed = Math.floor(Math.abs(cx * 13.7 + cz * 7.1)) % 9973 + 11;
    cursor = 0;
    rebuilding = true;
    if (instant) {
      while (cursor < count) { write(cursor); cursor++; }
      finish();
    }
  }

  function finish() {
    rebuilding = false;
    centerX = tx; centerZ = tz;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function update(pos, budget = 9000) {
    const d2 = (pos.x - centerX) ** 2 + (pos.z - centerZ) ** 2;
    if (!rebuilding && d2 > 15 * 15) rebuild(pos.x, pos.z, false);
    if (rebuilding) {
      const end = Math.min(count, cursor + budget);
      while (cursor < end) { write(cursor); cursor++; }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (cursor >= count) finish();
    }
  }

  rebuild(30, 120, true);

  // 光照同步：由主循环每帧把太阳/半球光/雾的实时参数喂给草的自定义着色器
  function setLight(sunDir, sunColor, sunInt, skyColor, ambient, fogColor, fogDensity) {
    uniforms.uSunDir.value.copy(sunDir);
    uniforms.uSunColor.value.copy(sunColor);
    uniforms.uSkyColor.value.copy(skyColor);
    uniforms.uSunInt.value = sunInt;
    uniforms.uAmbient.value = ambient;
    uniforms.uFogColor.value.copy(fogColor);
    uniforms.uFogDensity.value = fogDensity;
  }

  return {
    mesh, uTime, update, count, setLight, uniforms,
    // 地形被炸过后，让草按新高度重新铺设（分帧重建，不会卡住）
    refresh(x, z) {
      rebuild(x ?? tx ?? centerX, z ?? tz ?? centerZ, false);
    },
  };
}

/* ---------- 野花 ---------- */

/* ---------- 野花 ---------- */
export function createFlowers(count = 2400) {
  const geo = new THREE.SphereGeometry(0.075, 5, 4);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, emissiveIntensity: 0.15 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'flowers';
  mesh.castShadow = false;
  const rng = mulberry(31337);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const palette = [0xf2e7c1, 0xf6d35c, 0xe98dbb, 0xb48fe0, 0xffffff, 0xf08a5d];

  let placed = 0, tries = 0;
  while (placed < count && tries < count * 6) {
    tries++;
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 300;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = heightAt(x, z);
    if (inRuin(x, z, 1.6)) continue;      // 遗迹石面上不长东西
    if (h < 1.5 || h > 40) continue;
    const hx = heightAt(x + 1.2, z), hz = heightAt(x, z + 1.2);
    if (Math.abs(hx - h) + Math.abs(hz - h) > 1.2) continue;
    const dt = Math.hypot(x - TOWN.x, z - TOWN.z);
    if (dt < 40) continue;
    const patch = Math.sin(x * 0.05) * Math.cos(z * 0.043);
    if (patch < 0.15 && rng() > 0.4) continue;

    p.set(x, h + 0.32 + rng() * 0.35, z);
    const sc = 0.7 + rng() * 0.9;
    s.set(sc, sc * 0.7, sc);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed, m);
    col.setHex(palette[Math.floor(rng() * palette.length)]);
    mesh.setColorAt(placed, col);
    placed++;
  }
  for (let i = placed; i < count; i++) {
    m.compose(new THREE.Vector3(0, -999, 0), q, new THREE.Vector3(0.001, 0.001, 0.001));
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/* ---------- 水边芦苇 ---------- */
export function createReeds(count = 1800) {
  const geo = tuftGeometry();
  geo.scale(1.0, 1.55, 1.0);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'reeds';
  mesh.frustumCulled = false;
  const rng = mulberry(555);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 8) {
    tries++;
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 330;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = heightAt(x, z);
    if (inRuin(x, z, 1.6)) continue;      // 遗迹石面上不长东西
    if (h < 0.15 || h > 2.6) continue;   // 只长在浅滩
    const sc = 0.8 + rng() * 0.8;
    p.set(x, h - 0.05, z);
    s.set(sc, sc * (1.0 + rng() * 0.6), sc);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed, m);
    col.setHex(rng() > 0.5 ? 0x8ea24e : 0xa8b465);
    mesh.setColorAt(placed, col);
    placed++;
  }
  for (let i = placed; i < count; i++) {
    m.compose(new THREE.Vector3(0, -999, 0), q, new THREE.Vector3(0.001, 0.001, 0.001));
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/* ---------- 树冠构造：把多个球/锥合并成一个带 AO 顶点色的冠，单次实例化 ---------- */
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

function buildCrown(parts) {
  const P = [], N = [], C = [], I = [];
  let off = 0;
  for (const part of parts) {
    const gp = part.geo.attributes.position;
    const gn = part.geo.attributes.normal;
    const gi = part.geo.index;
    const nm = new THREE.Matrix3().getNormalMatrix(part.matrix);
    for (let i = 0; i < gp.count; i++) {
      _v.fromBufferAttribute(gp, i).applyMatrix4(part.matrix);
      _n.fromBufferAttribute(gn, i).applyMatrix3(nm).normalize();
      P.push(_v.x, _v.y, _v.z);
      N.push(_n.x, _n.y, _n.z);
      // 局部高度 + 朝上程度 → 假的体积遮蔽（下暗上亮），比纯球体立体
      const ly = gp.getY(i);
      const s = 0.78 + 0.16 * (ly * 0.5 + 0.5) + 0.10 * Math.max(0, _n.y);
      C.push(part.color.r * s, part.color.g * s, part.color.b * s);
    }
    if (gi) for (let i = 0; i < gi.count; i++) I.push(gi.getX(i) + off);
    else for (let i = 0; i < gp.count; i++) I.push(i + off);
    off += gp.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

function spherePart(x, y, z, r, ry, color) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion(),
    new THREE.Vector3(r, ry, r)
  );
  return { geo: UNIT_SPHERE, matrix: m, color };
}

function clumpPart(x, y, z, r, color) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion(),
    new THREE.Vector3(r, r * 0.86, r)
  );
  return { geo: UNIT_SPHERE_LO, matrix: m, color };
}

const UNIT_SPHERE = new THREE.SphereGeometry(1, 14, 10);
{
  // 让球形冠有一点不规则起伏，避免"完美球"的塑料感
  const p = UNIT_SPHERE.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.15 * Math.sin(x * 2.7 + y * 3.2) * Math.sin(z * 2.3 - y * 2.8)
                + 0.07 * Math.sin(x * 5.4 + z * 4.6)
                + 0.04 * Math.sin(y * 8.1 + x * 3.3);
    p.setXYZ(i, x * n, y * n * 0.95, z * n);
  }
  UNIT_SPHERE.computeVertexNormals();
}
const UNIT_SPHERE_LO = new THREE.SphereGeometry(1, 7, 5);
{
  const p = UNIT_SPHERE_LO.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.22 * Math.sin(x * 3.1 + y * 4.2) * Math.sin(z * 2.9 - y * 3.4);
    p.setXYZ(i, x * n, y * n * 0.85, z * n);
  }
  UNIT_SPHERE_LO.computeVertexNormals();
}
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 12, 2).translate(0, 0.5, 0);

/* 冠内芯：色调压暗，主要用来堵住叶团之间的空隙 */
function coreTone(v) {
  const c = 0.58 + v * 0.22;
  return new THREE.Color(c * 0.94, c * 0.96, c * 0.86);
}
/* 叶团色调：上亮下暗 */
function leafTone(y) {
  const v = 0.62 + Math.max(-0.2, Math.min(1, (y + 0.55) / 1.1)) * 0.34;
  return new THREE.Color(v, v * 1.01, v * 0.88);
}

/* 阔叶冠 A：圆润多层次（叶团拼出来的轮廓） */
function crownRound() {
  const parts = [];
  const rng = mulberry(8811);
  parts.push(spherePart(0, 0, 0, 0.62, 0.48, coreTone(0.5)));
  parts.push(spherePart(0.2, -0.05, -0.15, 0.5, 0.4, coreTone(0.4)));
  parts.push(spherePart(-0.22, 0.1, 0.18, 0.48, 0.4, coreTone(0.55)));
  for (let i = 0; i < 44; i++) {
    const a = rng() * Math.PI * 2;
    const yy = -0.58 + rng() * 1.15;
    const shrink = 1 - Math.pow(Math.abs(yy), 1.5) * 0.42;
    const rr = (0.70 + rng() * 0.16) * shrink;
    const sz = 0.17 + rng() * 0.20;
    parts.push(clumpPart(Math.cos(a) * rr, yy, Math.sin(a) * rr, sz, leafTone(yy)));
  }
  return buildCrown(parts);
}

/* 阔叶冠 B：宽伞形，边缘下垂（更像吉卜力的大树） */
function crownWide() {
  const parts = [];
  const rng = mulberry(4477);
  parts.push(spherePart(0, 0.05, 0, 0.86, 0.44, coreTone(0.55)));
  parts.push(spherePart(0.3, 0.0, 0.2, 0.6, 0.4, coreTone(0.45)));
  // 伞缘的叶团向下垂
  for (let i = 0; i < 58; i++) {
    const a = rng() * Math.PI * 2;
    const yy = -0.62 + rng() * 1.2;
    const shrink = 1 - Math.pow(Math.abs(yy + 0.15), 1.4) * 0.36;
    const rr = (0.96 + rng() * 0.22) * shrink;
    const sz = 0.16 + rng() * 0.19;
    parts.push(clumpPart(Math.cos(a) * rr, yy, Math.sin(a) * rr, sz, leafTone(yy)));
  }
  return buildCrown(parts);
}

/* 针叶冠：三层锥 + 枝梢小团 */
function crownConifer() {
  const parts = [];
  const rng = mulberry(9133);
  const layers = [
    [0.0, 0.95, 1.35],
    [0.55, 0.74, 1.15],
    [1.02, 0.5, 0.95],
  ];
  for (const [y, r, h] of layers) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(0, y, 0), new THREE.Quaternion(), new THREE.Vector3(r, h, r));
    parts.push({ geo: UNIT_CONE, matrix: m, color: coreTone(0.5 + y) });
  }
  for (let i = 0; i < 40; i++) {
    const a = rng() * Math.PI * 2;
    const yy = 0.08 + rng() * 1.55;
    const rr = (0.90 * (1 - yy / 2.0) + 0.05) * (1 + (rng() - 0.5) * 0.16);
    parts.push(clumpPart(Math.cos(a) * rr, yy, Math.sin(a) * rr, 0.16 + rng() * 0.16, leafTone(yy * 0.7)));
  }
  return buildCrown(parts);
}

/* ---------- 叶片卡片树冠：每棵树由上百片"叶子卡"组成，轮廓由叶子堆出来 ----------
   做法参照 Small Magic 的 dab 树冠：每片卡是带 3 片叶子的 alpha 卡片，
   着色时用"它所属树冠的球面法线"而不是卡片法线，于是整棵树仍按一个体积受光，
   再叠逆光透叶与内层压暗，卡片之间留出的缝就是叶隙。 */
const LEAF_VERT = /* glsl */ `
precision highp float;
attribute vec3 aPos;
attribute vec3 aNrm;
attribute vec2 aSize;
attribute vec3 aCol;
attribute vec4 aCrown;
attribute float aSeed;
uniform float uTime;
uniform vec2 uWindDir;
varying vec2 vUv;
varying vec3 vCol;
varying vec3 vWorld;
varying vec3 vCardN;
varying vec4 vCrown;
varying float vInner;
varying float vSeed;
void main(){
  vUv = uv;
  vCol = aCol;
  vCrown = aCrown;
  vInner = aSeed;          // 0=内层 1=表层
  vSeed = fract(aSeed * 7.31 + aPos.x * 0.13 + aPos.z * 0.07);

  vec3 n = normalize(aNrm);
  vec3 up = abs(n.y) > 0.93 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 t = normalize(cross(up, n));
  vec3 b = cross(n, t);
  // 叶片自己扑动
  float fl = sin(uTime * 1.9 + vSeed * 31.0) * 0.32 + sin(uTime * 3.3 + vSeed * 17.0) * 0.11;
  float cs = cos(fl), sn = sin(fl);
  vec3 t2 = t * cs + b * sn;
  vec3 b2 = -t * sn + b * cs;
  vec3 p = aPos + t2 * position.x * aSize.x + b2 * position.y * aSize.y;

  // 整棵树随风摆动：越高越远摆得越多
  float ph = dot(aCrown.xz, uWindDir) * 0.07 - uTime * 1.15;
  float gust = 0.55 + 0.45 * sin(uTime * 0.45 + aCrown.x * 0.05 + aCrown.z * 0.04);
  float hfac = clamp((p.y - aCrown.y) / max(aCrown.w, 0.01) * 0.5 + 0.5, 0.0, 1.2);
  p.xz += uWindDir * (sin(ph) * 0.5 + 0.5) * gust * 0.11 * aCrown.w * hfac;
  p.y += sin(ph * 1.7 + vSeed * 6.0) * 0.02 * aCrown.w * hfac;

  vCardN = n;
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const LEAF_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir, uSunColor, uSkyColor, uFogColor;
uniform float uSunInt, uAmbient, uFogDensity;
varying vec2 vUv;
varying vec3 vCol;
varying vec3 vWorld;
varying vec3 vCardN;
varying vec4 vCrown;
varying float vInner;
varying float vSeed;

// 一片叶子：沿 v 方向的尖椭圆
float leaf(vec2 p, float ang, vec2 o, float len, float wid){
  vec2 q = p - o;
  float c = cos(ang), s = sin(ang);
  q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
  float t = q.y / len;
  if (abs(t) > 1.0) return 0.0;
  float w = wid * sqrt(max(0.0, 1.0 - t * t)) * (0.62 + 0.38 * (0.5 - t * 0.5));
  float aa = fwidth(q.x) + 1e-4;
  return 1.0 - smoothstep(-aa, aa, abs(q.x) - w);
}

void main(){
  vec2 p = vUv * 2.0 - 1.0;
  // 一张卡上 7 片小叶：中间一片，两侧各三片
  float m = leaf(p, 0.0, vec2(0.0, -0.05), 0.60, 0.21);
  m = max(m, leaf(p, 0.85, vec2(-0.30, -0.20), 0.52, 0.19));
  m = max(m, leaf(p, -0.85, vec2(0.30, -0.20), 0.52, 0.19));
  m = max(m, leaf(p, 1.75, vec2(-0.42, -0.48), 0.44, 0.17));
  m = max(m, leaf(p, -1.75, vec2(0.42, -0.48), 0.44, 0.17));
  m = max(m, leaf(p, 0.35, vec2(-0.18, 0.42), 0.40, 0.16));
  m = max(m, leaf(p, -0.35, vec2(0.18, 0.42), 0.40, 0.16));
  if (m < 0.5) discard;

  // 叶脉 + 每片叶自己的明暗差
  float vein = smoothstep(0.03, 0.0, abs(p.x)) * 0.08;
  vec3 albedo = vCol * (1.0 - vein) * (0.86 + 0.28 * fract(vSeed * 13.7 + p.y * 2.3));

  // 按"树冠球面法线"受光，卡片法线只掺一点，整棵树才有体积感
  vec3 sphN = normalize(vWorld - vCrown.xyz + vec3(0.0, 0.25 * vCrown.w, 0.0));
  vec3 N = normalize(mix(sphN, vCardN, 0.30));
  float ndl = clamp(dot(N, uSunDir) * 0.55 + 0.45, 0.0, 1.0);
  float ao = mix(0.30, 1.0, vInner);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 c = albedo * (uSkyColor * uAmbient * 0.34 + uSunColor * uSunInt * (0.03 + ndl * 0.34)) * ao;
  // 逆光透叶
  float trans = pow(clamp(dot(V, -uSunDir), 0.0, 1.0), 3.0);
  c += albedo * uSunColor * uSunInt * trans * 0.30 * ao;

  float d = distance(cameraPosition, vWorld);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  c = mix(c, uFogColor, fog);
  gl_FragColor = vec4(c, 1.0);
}
`;

function buildLeafCards(trees, seed = 4242) {
  const rng = mulberry(seed);
  const counts = trees.map((t) => (t.kind === 2 ? 300 : t.kind === 1 ? 500 : 460));
  const total = counts.reduce((a, b) => a + b, 0);
  const aPos = new Float32Array(total * 3);
  const aNrm = new Float32Array(total * 3);
  const aSize = new Float32Array(total * 2);
  const aCol = new Float32Array(total * 3);
  const aCrown = new Float32Array(total * 4);
  const aInner = new Float32Array(total);

  let k = 0;
  for (let ti = 0; ti < trees.length; ti++) {
    const t = trees[ti];
    for (let i = 0; i < counts[ti]; i++, k++) {
      let dx, dy, dz, rx, ry, yoff = 0;
      if (t.kind === 2) {
        // 针叶：沿三层圆锥的表面铺
        const tt = Math.pow(rng(), 0.8);
        const rr = (1 - tt) * 0.96 + 0.05;
        const ang = rng() * Math.PI * 2;
        yoff = tt * 1.95;
        dx = Math.cos(ang); dz = Math.sin(ang); dy = 0.30;
        rx = rr; ry = 1;
      } else {
        const u = rng() * 2 - 1, a = rng() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        dx = s * Math.cos(a); dy = u; dz = s * Math.sin(a);
        if (t.kind === 1) { rx = 1.24; ry = 0.60; } else { rx = 1.02; ry = 0.88; }
      }
      const deep = rng() < 0.38;
      const depth = deep ? 0.70 + rng() * 0.20 : 0.94 + rng() * 0.18;
      const px = t.x + dx * rx * t.r * depth;
      const py = t.y + yoff * t.r + dy * ry * t.r * depth;
      const pz = t.z + dz * rx * t.r * depth;

      // 卡片朝外并带随机偏转，阔叶略下垂
      let nx = dx + (rng() - 0.5) * 0.9, ny = dy + (rng() - 0.5) * 0.9 - (t.kind === 2 ? 0.1 : 0.28), nz = dz + (rng() - 0.5) * 0.9;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      const sz = t.r * (t.kind === 2 ? 0.24 + rng() * 0.12 : 0.27 + rng() * 0.15);
      const top = t.kind === 2 ? (yoff / 1.95) : (dy * 0.5 + 0.5);
      const shade = (0.70 + 0.42 * top) * (deep ? 0.62 : 1.0) * (0.86 + rng() * 0.28);

      aPos[k * 3] = px; aPos[k * 3 + 1] = py; aPos[k * 3 + 2] = pz;
      aNrm[k * 3] = nx; aNrm[k * 3 + 1] = ny; aNrm[k * 3 + 2] = nz;
      aSize[k * 2] = sz; aSize[k * 2 + 1] = sz * (0.9 + rng() * 0.3);
      aCol[k * 3] = t.col.r * shade; aCol[k * 3 + 1] = t.col.g * shade; aCol[k * 3 + 2] = t.col.b * shade;
      aCrown[k * 4] = t.x; aCrown[k * 4 + 1] = t.y + (t.kind === 2 ? t.r * 0.9 : 0); aCrown[k * 4 + 2] = t.z; aCrown[k * 4 + 3] = t.r;
      aInner[k] = deep ? 0.15 + rng() * 0.25 : 0.72 + rng() * 0.28;
    }
  }

  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(aPos, 3));
  geo.setAttribute('aNrm', new THREE.InstancedBufferAttribute(aNrm, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(aSize, 2));
  geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(aCol, 3));
  geo.setAttribute('aCrown', new THREE.InstancedBufferAttribute(aCrown, 4));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aInner, 1));
  geo.instanceCount = total;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), 900);

  const uniforms = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff3d8) },
    uSkyColor: { value: new THREE.Color(0xbcd9f2) },
    uFogColor: { value: new THREE.Color(0xc6dbe8) },
    uSunInt: { value: 2.4 },
    uAmbient: { value: 1.6 },
    uFogDensity: { value: 0.00086 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: LEAF_VERT, fragmentShader: LEAF_FRAG, side: THREE.DoubleSide,
  });
  mat.name = 'leafCardMat';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'tree-leaves';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return { mesh, uniforms, count: total };
}

/* ---------- 树叶质感：世界坐标斑驳 + 背光透叶 ---------- */
function addLeafDetail(mat) {
  const uSunDir = { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() };
  const uSunColor = { value: new THREE.Color(0xffffff) };
  const uSunInt = { value: 2.4 };
  mat.userData.sunDir = uSunDir;
  mat.userData.sunColor = uSunColor;
  mat.userData.sunInt = uSunInt;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = uSunDir;
    shader.uniforms.uSunColor = uSunColor;
    shader.uniforms.uSunInt = uSunInt;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPosL;
        varying vec3 vWNrm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWPosL = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNrm = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPosL;
        varying vec3 vWNrm;
        uniform vec3 uSunDir, uSunColor;
        uniform float uSunInt;
        float lhash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float lnoise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(lhash(i), lhash(i + vec2(1.0, 0.0)), f.x),
                     mix(lhash(i + vec2(0.0, 1.0)), lhash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float lfbm(vec2 p){
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 3; i++){ v += a * lnoise(p); p *= 2.07; a *= 0.5; }
          return v;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float leafN = lfbm(vWPosL.xz * 1.9 + vWPosL.y * 2.8);
        float leafN2 = lnoise(vWPosL.xz * 9.0);
        diffuseColor.rgb *= (0.76 + leafN * 0.36 + leafN2 * 0.10);
        // 冠底比冠顶暗（假体积遮蔽），再叠叶隙暗部
        float _upFac = clamp(normalize(vWNrm).y * 0.5 + 0.5, 0.0, 1.0);
        diffuseColor.rgb *= 0.84 + _upFac * 0.22;
        diffuseColor.rgb *= 1.0 - smoothstep(0.34, 0.12, leafN) * 0.26;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // 背光透叶：太阳在冠后时叶缘发亮
        vec3 _V = normalize(cameraPosition - vWPosL);
        float _back = pow(max(0.0, dot(_V, -uSunDir)), 2.0);
        float _edge = pow(1.0 - abs(dot(normalize(vWNrm), _V)), 2.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunColor * uSunInt * _back * (0.18 + _edge * 0.35);`);
  };
  mat.customProgramCacheKey = () => 'leafdetail';
}

/* ---------- 树木：三种树型 · 成林 · 高矮错落 ---------- */
export function createTrees(count = 620) {
  const group = new THREE.Group();
  group.name = 'trees';

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.52, 1, 8, 2).translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3729, roughness: 1, metalness: 0 });

  const canopyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  addLeafDetail(canopyMat);
  const geos = [crownRound(), crownWide(), crownConifer()];
  const species = geos.map((g, i) => {
    const m = new THREE.InstancedMesh(g, canopyMat, count);
    m.name = 'tree-crown-' + i;
    m.castShadow = true; m.receiveShadow = false;
    m.frustumCulled = false;
    return m;
  });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  trunkMesh.name = 'tree-trunks';
  trunkMesh.castShadow = true; trunkMesh.receiveShadow = true;
  trunkMesh.frustumCulled = false;

  const rng = mulberry(70707);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const palette = [0x567f38, 0x649042, 0x74a04a, 0x4b7431, 0x82ab55, 0x8fb85f];
  const coniferPal = [0x355c37, 0x2f5230, 0x3d663e];

  let placed = 0, tries = 0;
  const leafTrees = [];
  while (placed < count && tries < count * 14) {
    tries++;
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 330;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = heightAt(x, z);
    if (inRuin(x, z, 1.6)) continue;      // 遗迹石面上不长东西
    if (h < 1.8 || h > 62) continue;
    const dt = Math.hypot(x - TOWN.x, z - TOWN.z);
    if (dt < 64) continue;
    const hx = heightAt(x + 2.4, z), hz = heightAt(x, z + 2.4);
    if (Math.abs(hx - h) + Math.abs(hz - h) > 2.9) continue;

    // 林带：山脚、河谷与坡地密，草原中间稀疏成团
    const forest = Math.max(
      smoothstep(120, 300, rad) * 0.95,
      (0.5 + 0.5 * Math.sin(x * 0.028 + 2.1)) * 0.42 * smoothstep(40, 140, Math.abs(h - 4)) ,
      smoothstep(24, 52, h) * 0.8
    );
    if (rng() > forest + 0.07) continue;

    const conifer = h > 26 && rng() > 0.35;
    const idx = conifer ? 2 : (rng() > 0.55 ? 1 : 0);
    const sc = (conifer ? 1.0 : 0.86) + rng() * (conifer ? 1.5 : 1.1);
    const trunkH = (conifer ? 3.4 : 5.4) * sc;

    p.set(x, h - 0.15, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
    s.set(1, trunkH, 1);
    m.compose(p, q, s);
    trunkMesh.setMatrixAt(placed, m);

    // 冠
    const crownY = conifer ? h + trunkH * 0.34 : h + trunkH * 0.70;
    const crownR = conifer ? trunkH * 0.34 : trunkH * (0.42 + rng() * 0.08);
    p.set(x, crownY, z);
    s.set(crownR * 0.76, crownR * 0.76, crownR * 0.76);
    m.compose(p, q, s);
    species[idx].setMatrixAt(placed, m);

    if (conifer) {
      col.setHex(coniferPal[Math.floor(rng() * coniferPal.length)]);
      col.offsetHSL((rng() - 0.5) * 0.04, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.06);
    } else {
      col.setHex(palette[Math.floor(rng() * palette.length)]);
      col.offsetHSL((rng() - 0.5) * 0.05, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.10);
    }
    leafTrees.push({ x, y: crownY, z, r: crownR, kind: idx, col: col.clone() });
    col.multiplyScalar(0.58);   // 冠内芯压暗：它现在只负责堵缝和投影，轮廓交给叶片卡
    species[idx].setColorAt(placed, col);
    placed++;
  }

  for (let i = placed; i < count; i++) {
    m.compose(new THREE.Vector3(0, -999, 0), q, new THREE.Vector3(0.001, 0.001, 0.001));
    trunkMesh.setMatrixAt(i, m);
    for (const sp of species) sp.setMatrixAt(i, m);
  }
  trunkMesh.instanceMatrix.needsUpdate = true;
  for (const sp of species) {
    sp.instanceMatrix.needsUpdate = true;
    if (sp.instanceColor) sp.instanceColor.needsUpdate = true;
  }

  group.add(trunkMesh, ...species);
  const leaves = buildLeafCards(leafTrees);
  group.add(leaves.mesh);
  group.userData.count = placed;
  group.userData.leafCount = leaves.count;
  group.userData.uTime = leaves.uniforms.uTime;
  group.userData.setSun = (dir, color, intensity) => {
    canopyMat.userData.sunDir.value.copy(dir);
    canopyMat.userData.sunColor.value.copy(color);
    canopyMat.userData.sunInt.value = intensity;
  };
  group.userData.setLight = (sunDir, sunColor, sunInt, skyColor, ambient, fogColor, fogDensity) => {
    const u = leaves.uniforms;
    u.uSunDir.value.copy(sunDir);
    u.uSunColor.value.copy(sunColor);
    u.uSunInt.value = sunInt;
    u.uSkyColor.value.copy(skyColor);
    u.uAmbient.value = ambient;
    u.uFogColor.value.copy(fogColor);
    u.uFogDensity.value = fogDensity;
  };
  return group;
}

/* ---------- 岸边卵石（水线附近的细节） ---------- */
export function createShoreStones(count = 320) {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const rng0 = mulberry(4242);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = 0.7 + rng0() * 0.6;
    pos.setXYZ(i, pos.getX(i) * v, pos.getY(i) * v * 0.55, pos.getZ(i) * v);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'shore-stones';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const pal = [0x9a948a, 0xb0aa9c, 0x7d786f, 0xc3bcac, 0x8b8377];

  const rng = mulberry(9911);
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 14) {
    tries++;
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 350;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = heightAt(x, z);
    if (inRuin(x, z, 1.6)) continue;      // 遗迹石面上不长东西
    if (h < -0.5 || h > 1.5) continue;
    const sc = 0.24 + rng() * 0.7;
    p.set(x, h + sc * 0.14, z);
    s.set(sc * (1 + rng() * 0.5), sc * (0.6 + rng() * 0.4), sc * (1 + rng() * 0.5));
    q.setFromEuler(new THREE.Euler(rng() * 0.5, rng() * 6.28, rng() * 0.5));
    m.compose(p, q, s);
    mesh.setMatrixAt(placed, m);
    col.setHex(pal[Math.floor(rng() * pal.length)]);
    mesh.setColorAt(placed, col);
    placed++;
  }
  for (let i = placed; i < count; i++) {
    m.compose(new THREE.Vector3(0, -999, 0), q, new THREE.Vector3(0.001, 0.001, 0.001));
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/* ---------- 岩石 ---------- */
export function createRocks(count = 220) {
  // 用平滑球体加噪声位移，得到圆润的巨石（避免二十面体的碎片棱面）
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = 0.86 + 0.13 * Math.sin(x * 2.9 + y * 3.4) * Math.sin(z * 3.1 - y * 2.2)
              + 0.07 * Math.sin(x * 5.6 + z * 4.8 + 1.3)
              + 0.05 * Math.cos(y * 6.2 + x * 2.1);
    pos.setXYZ(i, x * n, y * n * 0.78, z * n);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'rocks';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  const rng2 = mulberry(888);
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 8) {
    tries++;
    const ang = rng2() * Math.PI * 2;
    const rad = Math.sqrt(rng2()) * 340;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = heightAt(x, z);
    if (inRuin(x, z, 1.6)) continue;      // 遗迹石面上不长东西
    if (h < 0.4) continue;
    const near = rng2() > 0.5 ? rad > 180 : true;
    if (!near) continue;
    const sc = 0.22 + rng2() * 0.85;
    p.set(x, h + sc * 0.22, z);
    s.set(sc * (1 + rng2() * 0.5), sc * (0.5 + rng2() * 0.45), sc * (1 + rng2() * 0.5));
    q.setFromEuler(new THREE.Euler(rng2() * 0.4, rng2() * 6.28, rng2() * 0.4));
    m.compose(p, q, s);
    mesh.setMatrixAt(placed, m);
    col.setHex(rng2() > 0.4 ? 0xa39c90 : 0x8d8578);
    mesh.setColorAt(placed, col);
    placed++;
  }
  for (let i = placed; i < count; i++) {
    m.compose(new THREE.Vector3(0, -999, 0), q, new THREE.Vector3(0.001, 0.001, 0.001));
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}



