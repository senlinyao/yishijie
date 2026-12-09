// 地形：山川 · 草原 · 溪流 · 湖泊（浮空层第一层的原野）
import * as THREE from '../vendor/three.module.js';

export const WATER_LEVEL = 0;
export const WORLD = { size: 1600, half: 800, seg: 448, playR: 345, lake: { x: 0, z: 240, r: 96 } };

/* ---------------- 噪声 ---------------- */
function hash2(ix, iz, seed) {
  let h = ix * 374761393 + iz * 668265263 + seed * 1442695041;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967295;
}
function vnoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function fbm(x, z, oct, seed) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += amp * (vnoise(x * f, z * f, seed + i * 19) * 2 - 1);
    f *= 2.03; amp *= 0.5;
  }
  return s;
}
function ridged(x, z, oct, seed) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    const n = 1 - Math.abs(vnoise(x * f, z * f, seed + i * 37) * 2 - 1);
    s += amp * n * n;
    f *= 2.0; amp *= 0.5;
  }
  return s;
}
function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function lerp(a, b, t) { return a + (b - a) * t; }

/* ---------------- 溪流路径 ---------------- */
// 从山间峡谷流出，蜿蜒穿过草原，注入湖中
export const RIVER = {
  pts: [
    [-150, -352], [-118, -286], [-70, -218], [-96, -150], [-118, -80],
    [-86, -14], [-34, 44], [-6, 108], [-2, 176], [8, 236],
  ],
  // 每段半宽（沿程变宽）
  halfW: [5.0, 5.4, 5.8, 6.4, 7.0, 7.8, 8.6, 9.6, 10.4, 11.4],
};

function riverDistance(x, z) {
  let best = 1e9, bestT = 0, bestHw = 0;
  const p = RIVER.pts;
  for (let i = 0; i < p.length - 1; i++) {
    const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    let t = ((x - ax) * dx + (z - az) * dz) / len2;
    t = Math.min(1, Math.max(0, t));
    const px = ax + dx * t, pz = az + dz * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < best) {
      best = d2;
      bestT = (i + t) / (p.length - 1);
      bestHw = lerp(RIVER.halfW[i], RIVER.halfW[i + 1], t);
    }
  }
  return { d: Math.sqrt(best), t: bestT, hw: bestHw };
}

/* ---------------- 高度场 ---------------- */
function baseHeight(x, z) {
  const r = Math.hypot(x, z);
  let h = 15.0 + fbm(x * 0.0034, z * 0.0034, 4, 3) * 8.5 + fbm(x * 0.014, z * 0.014, 3, 71) * 2.2;

  // 外圈山脉（推远一点，避免近处像一堵灰墙）
  const ring = smoothstep(430, 600, r);
  if (ring > 0) {
    const rid = ridged(x * 0.0092 + 5, z * 0.0092 - 9, 4, 11);
    const rid2 = ridged(x * 0.019, z * 0.019, 3, 43);
    const rid3 = ridged(x * 0.042, z * 0.042, 2, 97);
    // 高频脊线：让山脊线锯齿起来，不再是光滑的白馒头
    const rid4 = ridged(x * 0.086, z * 0.086, 3, 131);
    const rid5 = ridged(x * 0.17, z * 0.17, 2, 179);
    h += ring * (14 + rid * 158 + rid2 * 54 + rid3 * 18 + rid4 * 7.0 + rid5 * 2.2);
  }
  // 出界断崖（浮空层边缘）
  const edge = smoothstep(646, 742, r);
  h -= edge * (h + 240);
  return h;
}

function carveRiver(h, x, z) {
  const { d, t, hw } = riverDistance(x, z);
  const infl = 1 - smoothstep(hw * 0.5, hw + 14, d);
  if (infl <= 0) return h;
  const bed = -2.6 + t * 0.5;
  // 河岸坡度带噪声：不要一条笔直的斜带，边缘要有冲刷出的凹凸
  const slope = 0.72 + fbm(x * 0.055, z * 0.055, 3, 17) * 0.34;
  const bank = bed + Math.max(0, d - hw) * slope;
  const target = Math.min(h, bank);
  return lerp(h, target, infl);
}

function carveLake(h, x, z) {
  const L = WORLD.lake;
  const dl = Math.hypot(x - L.x, z - L.z);
  const infl = 1 - smoothstep(L.r * 0.42, L.r + 14, dl);
  if (infl <= 0) return h;
  const bed = -4.6 + Math.pow(Math.min(1, dl / L.r), 2) * 3.2;
  const slope = 0.62 + fbm(x * 0.05, z * 0.05, 2, 29) * 0.42;
  const shelf = bed + Math.max(0, dl - L.r * 0.72) * slope;
  const target = Math.min(h, shelf);
  return lerp(h, target, infl);
}

// 村庄台地（起点之城的平地）
export const TOWN = { x: 178, z: 62, r: 54, h: 0 };
function flattenTown(h, x, z) {
  const d = Math.hypot(x - TOWN.x, z - TOWN.z);
  if (d > TOWN.r + 46) return h;
  const infl = 1 - smoothstep(TOWN.r - 6, TOWN.r + 46, d);
  return lerp(h, TOWN.h + smoothstep(46, 0, d) * 0.6, infl);
}

export function heightAt(x, z) {
  let h = baseHeight(x, z);
  h = carveRiver(h, x, z);
  h = carveLake(h, x, z);
  h = flattenTown(h, x, z);
  for (let i = 0; i < DEFORMS.length; i++) {
    const d = DEFORMS[i];
    const dx = x - d.x, dz = z - d.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > d.r * d.r * 2.25) continue;
    h += d.depth * craterShape(Math.sqrt(d2) / d.r);
  }
  return h;
}

// 弹坑剖面：碗状下陷 + 外沿隆起一圈土埂
export const DEFORMS = [];
export function craterShape(t) {
  if (t < 1) return -Math.pow(1 - t * t, 1.5);
  if (t < 1.5) return 0.26 * Math.sin(Math.PI * (t - 1) / 0.5);
  return 0;
}

// 村庄台地高度取原地形高度（避免出现洼地）
TOWN.h = baseHeight(TOWN.x, TOWN.z) + 0.9;

/* ---------------- 程序化细节贴图 ---------------- */
function grassGroundTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  // 底色（接近中性浅色，颜色由顶点色决定，避免叠加变暗）
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, '#e4e8db');
  g.addColorStop(0.5, '#f0f2e5');
  g.addColorStop(1, '#dee3d2');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // 大块明暗
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 60 + Math.random() * 120;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() > 0.5;
    rg.addColorStop(0, dark ? 'rgba(96,120,74,0.08)' : 'rgba(226,236,200,0.08)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  // 细碎明暗颗粒（不画笔触，避免拉出方向性条纹）
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 2 + Math.random() * 9;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() > 0.45;
    rg.addColorStop(0, dark ? 'rgba(88,112,66,0.13)' : 'rgba(214,226,186,0.11)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(110, 110);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------------- 高度网格（草场分布 / 水面深度共用） ---------------- */
function buildHeightGrid(n = 640) {
  const data = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) {
    const z = -WORLD.half + (j / n) * WORLD.size;
    for (let i = 0; i <= n; i++) {
      const x = -WORLD.half + (i / n) * WORLD.size;
      data[j * (n + 1) + i] = heightAt(x, z);
    }
  }
  const step = WORLD.size / n;
  return {
    n, step, data,
    get(x, z) {
      const fx = (x + WORLD.half) / step, fz = (z + WORLD.half) / step;
      const i = Math.max(0, Math.min(n - 1, Math.floor(fx)));
      const j = Math.max(0, Math.min(n - 1, Math.floor(fz)));
      const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
      const a = data[j * (n + 1) + i], b = data[j * (n + 1) + i + 1];
      const c = data[(j + 1) * (n + 1) + i], d = data[(j + 1) * (n + 1) + i + 1];
      return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
    },
  };
}

function buildDepthTexture(grid) {
  const n = grid.n;
  const px = (n + 1) * (n + 1);
  const data = new Float32Array(px * 4);
  for (let k = 0; k < px; k++) {
    const depth = WATER_LEVEL - grid.data[k];
    const v = depth <= 0 ? 0 : Math.min(depth, 14);
    data[k * 4] = v;
    data[k * 4 + 1] = v;
    data[k * 4 + 2] = v;
    data[k * 4 + 3] = 1;
  }
  const tex = new THREE.DataTexture(data, n + 1, n + 1, THREE.RGBAFormat, THREE.FloatType);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/* ---------------- 顶点着色 ---------------- */
const C_GRASS_A = new THREE.Color(0x5e7c46);
const C_GRASS_B = new THREE.Color(0x86a268);
const C_GRASS_DRY = new THREE.Color(0x9d9a58);
const C_ROCK = new THREE.Color(0x76796f);
const C_SNOW = new THREE.Color(0xeef4f8);
const C_SAND = new THREE.Color(0xc9b895);
const C_DIRT = new THREE.Color(0x8f7752);

function terrainColor(x, z, h, ny, out) {
  const r = Math.hypot(x, z);
  const n = fbm(x * 0.0075, z * 0.0075, 3, 23) * 0.5 + 0.5;
  const micro = fbm(x * 0.021, z * 0.021, 2, 31) * 0.5 + 0.5;
  const macro = fbm(x * 0.0026, z * 0.0026, 2, 57) * 0.5 + 0.5;

  out.copy(C_GRASS_A).lerp(C_GRASS_B, n * 0.75 + micro * 0.25);

  // 高处干草
  out.lerp(C_GRASS_DRY, smoothstep(30, 74, h) * smoothstep(0.55, 0.2, 1 - ny) * 0.5);

  // 岸边湿润带（窄一点，避免大片裸沙）
  const wet = smoothstep(0.35, -0.30, h - WATER_LEVEL);
  out.lerp(C_SAND, wet);

  // 岩石：陡坡 / 高处
  const slope = 1 - ny;
  out.lerp(C_ROCK, smoothstep(0.26, 0.58, slope));
  out.lerp(C_ROCK, smoothstep(38, 74, h) * smoothstep(0.06, 0.26, slope));
  out.lerp(C_ROCK, smoothstep(74, 145, h) * 0.92);

  // 雪（高山雪帽，不看坡度，用噪声让雪线起伏）
  const snowLine = 156 + fbm(x * 0.018, z * 0.018, 2, 91) * 16;
  out.lerp(C_SNOW, smoothstep(snowLine, snowLine + 26, h));
  out.lerp(C_SNOW, smoothstep(186, 230, h) * 0.9);

  // 村口泥地
  const dt = Math.hypot(x - TOWN.x, z - TOWN.z);
  out.lerp(C_DIRT, smoothstep(TOWN.r + 10, TOWN.r - 8, dt) * 0.8);

  // 大尺度色斑，打破重复感
  out.multiplyScalar(0.88 + macro * 0.24);

  // 边缘暗化
  out.multiplyScalar(lerp(1, 0.86, smoothstep(300, 430, r)));
  return out;
}

/* ---------------- 生成 ---------------- */
export function createTerrain() {
  const { size, seg } = WORLD;
  const grid = buildHeightGrid(640);
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
  }
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    terrainColor(pos.getX(i), pos.getZ(i), pos.getY(i), nrm.getY(i), tmp);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.99,
    metalness: 0.0,
    dithering: true,
  });

  // 程序化地表细节：多倍频噪声做细碎色差 + 干土斑块 + 飘过的云影
  const uCloudT = { value: 0 };
  const uHaze = { value: new THREE.Color(0xc6dbe8) };
  mat.userData.uCloudT = uCloudT;
  mat.userData.uHaze = uHaze;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudT = uCloudT;
    shader.uniforms.uHaze = uHaze;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNT;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNT = normalize(mat3(modelMatrix) * normal);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNT;
        uniform float uCloudT;
        uniform vec3 uHaze;
        float thash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tnoise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = thash(i), b = thash(i + vec2(1.0, 0.0));
          float c = thash(i + vec2(0.0, 1.0)), d = thash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float tfbm(vec2 p){
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++){ v += a * tnoise(p); p *= 2.03; a *= 0.5; }
          return v;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dn1 = tnoise(vWPos.xz * 0.85);
        float dn2 = tnoise(vWPos.xz * 3.4);
        float dn3 = tfbm(vWPos.xz * 0.05);
        // 细碎草色起伏
        diffuseColor.rgb *= (0.88 + dn1 * 0.16 + dn2 * 0.07);
        // 干土/枯草斑块
        float dirtMask = smoothstep(0.55, 0.82, tfbm(vWPos.xz * 0.11 + 4.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.33, 0.24) * (0.75 + dn2 * 0.5), dirtMask * 0.22);
        // 大尺度明暗（云影 + 地势潮湿度）
        diffuseColor.rgb *= (0.94 + dn3 * 0.12);
        float cloud = smoothstep(0.40, 0.78, tfbm(vWPos.xz * 0.0075 + vec2(uCloudT, uCloudT * 0.6)));
        diffuseColor.rgb *= 1.0 - cloud * 0.16;

        // ---- 岩壁：横向岩层条纹 + 岩缝暗部 + 碎斑，山的表面不再是光滑塑料 ----
        float hgt = vWPos.y;
        float rockAmt = smoothstep(46.0, 112.0, hgt);
        if (rockAmt > 0.0) {
          float strata = tfbm(vec2(vWPos.x * 0.42, vWPos.z * 0.42));
          float band = sin((hgt + strata * 9.0) * 0.62 + vWPos.x * 0.09);
          vec3 rockTint = mix(vec3(0.27, 0.29, 0.31), vec3(0.40, 0.39, 0.35), dn2);
          diffuseColor.rgb = mix(diffuseColor.rgb, rockTint * (0.9 + band * 0.18), rockAmt * 0.45);
          diffuseColor.rgb *= 1.0 + rockAmt * band * 0.09;
          float crev = smoothstep(0.48, 0.16, strata);
          diffuseColor.rgb *= 1.0 - rockAmt * crev * 0.30;
          diffuseColor.rgb *= 1.0 + rockAmt * (tnoise(vWPos.xz * 3.1 + hgt) - 0.5) * 0.14;
        }
        // 雪帽：边缘斑驳，不是一整片白漆
        float snowAmt = smoothstep(158.0, 196.0, hgt);
        float snowNoise = tfbm(vWPos.xz * 0.35) * 0.7 + dn1 * 0.3;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.98), smoothstep(0.25, 0.75, snowNoise + (hgt - 158.0) * 0.008) * snowAmt * 0.85);
        diffuseColor.rgb *= 1.0 - snowAmt * 0.05 * dn2;
        // 高处的岩体偏冷，向天空的蓝灰靠，远山不再是一坨土黄
        float cool = smoothstep(70.0, 175.0, hgt);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.94, 1.08), cool * 0.5);

        // 空气透视：远山向天空色淡出，拉开层次
        float haze = smoothstep(260.0, 900.0, distance(vWPos, cameraPosition));
        diffuseColor.rgb = mix(diffuseColor.rgb, uHaze * vec3(0.84, 0.91, 1.0), haze * 0.42);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        // 地形细节法线：贴地的碎起伏 + 岩壁的碎岩，让受光面不再像一块光滑橡皮
        {
          float e = 0.55;
          vec2 gp = vWPos.xz;
          float h0 = tnoise(gp * 1.6) + 0.5 * tnoise(gp * 5.1);
          float hx = tnoise((gp + vec2(e, 0.0)) * 1.6) + 0.5 * tnoise((gp + vec2(e, 0.0)) * 5.1);
          float hz = tnoise((gp + vec2(0.0, e)) * 1.6) + 0.5 * tnoise((gp + vec2(0.0, e)) * 5.1);
          vec2 grad = vec2(hx - h0, hz - h0);
          float steep = smoothstep(0.92, 0.45, vWNT.y);
          float fadeN = 1.0 - smoothstep(90.0, 300.0, distance(vWPos, cameraPosition));
          vec3 wn = normalize(vWNT + vec3(-grad.x, 0.0, -grad.y) * (1.6 + steep * 9.0) * fadeN);
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }`);
  };
  mat.customProgramCacheKey = () => 'terrainDetail';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';

  /* ---------------- 地形可破坏：法术炸出弹坑 ---------------- */
  const baseColors = colors.slice();
  let deformCount = 0;

  function deform(cx, cz, radius, depth, kind = 'char') {
    if (deformCount > 40) return;           // 防止无限累积
    deformCount++;
    const entry = { x: cx, z: cz, r: radius, depth };
    DEFORMS.push(entry);
    if (DEFORMS.length > 48) DEFORMS.shift();

    const R = radius * 1.5, R2 = R * R;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const dx = x - cx, dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2) continue;
      const t = Math.sqrt(d2) / radius;

      pos.setY(i, pos.getY(i) + depth * craterShape(t));

      // 烧焦 / 霜冻的土色，坑心最深，坑沿露出生土
      const wCore = 1 - smoothstep(0.50, 1.10, t);
      const wRim = smoothstep(0.85, 1.15, t) * (1 - smoothstep(1.25, 1.5, t));
      const c0 = baseColors[i * 3], c1 = baseColors[i * 3 + 1], c2 = baseColors[i * 3 + 2];
      if (kind === 'frost') {
        colors[i * 3]     = lerp(c0, 0.66, wCore * 0.55) + wRim * 0.05;
        colors[i * 3 + 1] = lerp(c1, 0.76, wCore * 0.55) + wRim * 0.05;
        colors[i * 3 + 2] = lerp(c2, 0.86, wCore * 0.62) + wRim * 0.05;
      } else if (kind === 'dust') {
        colors[i * 3]     = lerp(c0, 0.42, wCore * 0.62) + wRim * 0.03;
        colors[i * 3 + 1] = lerp(c1, 0.35, wCore * 0.62) + wRim * 0.025;
        colors[i * 3 + 2] = lerp(c2, 0.25, wCore * 0.62) + wRim * 0.02;
      } else {
        colors[i * 3]     = lerp(c0, 0.115, wCore * 0.92) + wRim * 0.05;
        colors[i * 3 + 1] = lerp(c1, 0.095, wCore * 0.92) + wRim * 0.035;
        colors[i * 3 + 2] = lerp(c2, 0.080, wCore * 0.92) + wRim * 0.025;
      }
    }

    geo.computeVertexNormals();
    geo.attributes.normal.needsUpdate = true;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;

    // 同步到高度网格（草/水/敌人取地面高度都读它）
    const g = grid.data, n = grid.n, step = grid.step, half = WORLD.half;
    const i0 = Math.max(0, Math.floor((cx - R + half) / step));
    const i1 = Math.min(n, Math.ceil((cx + R + half) / step));
    const j0 = Math.max(0, Math.floor((cz - R + half) / step));
    const j1 = Math.min(n, Math.ceil((cz + R + half) / step));
    for (let j = j0; j <= j1; j++) {
      const z = -half + j * step;
      for (let i = i0; i <= i1; i++) {
        const x = -half + i * step;
        g[j * (n + 1) + i] = heightAt(x, z);
      }
    }
  }

  return {
    mesh,
    grid,
    depthTexture: buildDepthTexture(grid),
    deform,
  };
}

export { smoothstep, lerp, fbm, ridged };
