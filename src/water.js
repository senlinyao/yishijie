// 溪流 · 湖泊：着色器水面（天光反射、多层波纹、日耀、岸边白沫）
import * as THREE from '../vendor/three.module.js';
import { WORLD, WATER_LEVEL, RIVER, heightAt } from './terrain.js';

const VERT = /* glsl */ `
precision highp float;
attribute float aDepth;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vDepth = aDepth;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uFlow, uSunPower, uExposure;
uniform vec3 uSunDir, uSunColor, uCamPos;
uniform vec3 uDeep, uShallow, uFoamColor, uSkyZenith, uSkyHorizon, uCloudColor, uSand;

varying vec3 vWorld;
varying float vDepth;

float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise2(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise2(p); p *= 2.07; a *= 0.5; }
  return s;
}

// 六道方向波叠加的解析法线
vec3 waveNormal(vec2 p, float t) {
  vec2 k1 = vec2(0.055, 0.021), k2 = vec2(-0.031, 0.062), k3 = vec2(0.012, -0.05);
  vec2 k4 = vec2(0.11, 0.06), k5 = vec2(-0.15, 0.09), k6 = vec2(0.07, -0.13);
  vec2 d = vec2(0.0);
  d += k1 * cos(dot(p, k1) + t * 0.9) * 0.045;
  d += k2 * cos(dot(p, k2) - t * 0.7 + 1.3) * 0.05;
  d += k3 * cos(dot(p, k3) + t * 0.55 + 2.1) * 0.06;
  d += k4 * cos(dot(p, k4) - t * 1.5) * 0.022;
  d += k5 * cos(dot(p, k5) + t * 1.9 + 0.7) * 0.018;
  d += k6 * cos(dot(p, k6) - t * 2.2 + 2.6) * 0.014;
  return normalize(vec3(-d.x * 2.1, 1.0, -d.y * 2.1));
}

vec3 skyReflect(vec3 R) {
  float up = clamp(R.y, 0.0, 1.0);
  vec3 c = mix(uSkyHorizon, uSkyZenith, pow(up, 0.55));
  vec2 cp = R.xz / max(R.y, 0.06);
  float cl = fbm2(cp * 1.5 + vec2(uTime * 0.006, 0.0));
  float cover = smoothstep(0.46, 0.82, cl);
  c = mix(c, uCloudColor, cover * smoothstep(0.02, 0.25, R.y) * 0.62);
  return c;
}

void main() {
  float depth = vDepth;
  if (depth < 0.006) discard;

  float r = length(vWorld.xz);
  if (r > 470.0) discard;

  float camDist = length(uCamPos - vWorld);
  float detail = 1.0 / (1.0 + camDist * 0.025);

  vec3 N = waveNormal(vWorld.xz, uTime);

  // 细波纹（远处衰减，避免闪烁）：两个尺度叠在一起，大浪上再压碎小纹
  vec2 p = vWorld.xz * 0.34 + vec2(uTime * 0.05 * uFlow, -uTime * 0.16);
  float e = 0.06;
  float n0 = fbm2(p);
  float nx = fbm2(p + vec2(e, 0.0));
  float nz = fbm2(p + vec2(0.0, e));
  vec2 p2 = vWorld.xz * 1.25 + vec2(-uTime * 0.19, uTime * 0.28);
  float e2 = 0.025;
  float m0 = fbm2(p2);
  float mx = fbm2(p2 + vec2(e2, 0.0));
  float mz = fbm2(p2 + vec2(0.0, e2));
  N = normalize(N + vec3((n0 - nx) * 2.0 + (m0 - mx) * 2.4, 0.0, (n0 - nz) * 2.0 + (m0 - mz) * 2.4) * detail);

  vec3 V = normalize(uCamPos - vWorld);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);

  // 水体本体：浅滩透出砾石沙底，深处转为清澈的深青绿
  vec3 body = mix(uShallow, uDeep, smoothstep(0.4, 5.0, depth));
  vec3 bedCol = mix(uSand, uShallow, smoothstep(0.0, 1.4, depth));
  body = mix(bedCol, body, smoothstep(0.0, 1.1, depth));

  // 浅水里的水下流纹（贴在水底、随流走）
  float bedRipple = smoothstep(0.62, 0.9, fbm2(vWorld.xz * 0.9 + vec2(uTime * 0.20 * uFlow, -uTime * 0.42)));
  body = mix(body, uSand * 1.15, bedRipple * smoothstep(1.6, 0.2, depth) * 0.30);

  vec2 roff = vec2(fbm2(vWorld.xz * 1.4 + uTime * 0.15), fbm2(vWorld.xz * 1.4 - uTime * 0.19 + 7.0)) - 0.5;
  vec3 R = reflect(-V, normalize(N + vec3(roff.x * 0.22, 0.0, roff.y * 0.22)));
  vec3 refl = skyReflect(normalize(R + vec3(0.0, 0.05, 0.0)));
  float fmix = clamp(0.04 + fres * 0.95, 0.05, 0.82);
  vec3 col = mix(body, refl, fmix);

  // 浪面朝向造成的明暗（波纹因此可见）
  vec2 slope = normalize(N.xz + vec2(1e-5));
  float litBySun = dot(slope, normalize(uSunDir.xz));
  col *= 0.90 + 0.14 * clamp(litBySun * 0.5 + 0.5, 0.0, 1.0);
  col *= 0.92 + 0.10 * clamp(N.y, 0.0, 1.0);

  // 波纹明暗（风格化水面的层次）
  float band = fbm2(vWorld.xz * 1.15 + vec2(uTime * 0.12, -uTime * 0.21));
  col *= 0.90 + 0.16 * band;

  // 迎光浪面：Blinn 高光打碎成一串细亮点
  vec3 H = normalize(uSunDir + V);
  float spec = pow(clamp(dot(N, H), 0.0, 1.0), 190.0) * 2.4;
  spec += pow(clamp(dot(N, H), 0.0, 1.0), 34.0) * 0.10;
  col += uSunColor * spec * uSunPower;

  // 太阳高光与被浪打碎的日耀
  float rv = clamp(dot(R, uSunDir), 0.0, 1.0);
  col += uSunColor * pow(rv, 42.0) * 0.08 * uSunPower;
  col += uSunColor * pow(rv, 420.0) * 0.6 * uSunPower * detail;

  // 碎光闪点：细碎的高频噪点在浪尖上闪，水面因此不呆板
  float glint = smoothstep(0.86, 0.98, fbm2(vWorld.xz * 5.5 + vec2(uTime * 0.35, -uTime * 0.5)));
  col += uSunColor * glint * pow(clamp(dot(R, uSunDir), 0.0, 1.0), 8.0) * 0.45 * uSunPower * detail;

  // 岸边白沫
  float shore = smoothstep(0.45, 0.02, depth);
  float fn = fbm2(vWorld.xz * 0.34 + vec2(0.0, uTime * 0.5 * uFlow)) * 0.68
           + fbm2(vWorld.xz * 1.05 - vec2(uTime * 0.28, 0.0)) * 0.32;
  float foam = shore * smoothstep(0.5, 0.9, fn) * 0.55;
  // 水线亮边
  foam += exp(-pow((depth - 0.08) / 0.14, 2.0)) * 0.18;
  // 缓流里的漂浮白纹
  foam += smoothstep(0.66, 0.96, fn) * smoothstep(2.6, 0.6, depth) * 0.06;
  col = mix(col, uFoamColor, clamp(foam, 0.0, 1.0));

  // 水越深越不透明，浅滩透出水底沙石——不再是一块实心色板
  float alpha = clamp(0.26 + depth * 0.10 + fres * 0.66 + foam, 0.24, 0.97);
  gl_FragColor = vec4(col * uExposure, alpha);
}
`;

/* ---------- 溪流水带 + 湖面圆盘（深度写在顶点属性里） ---------- */
function buildRiverRibbon() {
  const p = RIVER.pts;
  const hw = RIVER.halfW;
  const stations = [];
  const step = 2.2;
  for (let i = 0; i < p.length - 1; i++) {
    const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1];
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      stations.push({
        x: ax + (bx - ax) * t,
        z: az + (bz - az) * t,
        nx: -dz,
        nz: dx,
        hw: hw[i] + (hw[i + 1] - hw[i]) * t,
      });
    }
  }
  const last = p[p.length - 1], prev = p[p.length - 2];
  const le = Math.hypot(last[0] - prev[0], last[1] - prev[1]);
  stations.push({
    x: last[0], z: last[1],
    nx: -(last[1] - prev[1]) / le, nz: (last[0] - prev[0]) / le,
    hw: hw[hw.length - 1],
  });

  const M = 9; // 横向顶点数
  const pos = [], dep = [], uv2 = [], idx = [];
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const w = s.hw * 1.5 + 4.0;
    for (let j = 0; j < M; j++) {
      const u = (j / (M - 1)) * 2 - 1;
      const x = s.x + s.nx * u * w;
      const z = s.z + s.nz * u * w;
      const h = heightAt(x, z);
      const d = Math.max(0, WATER_LEVEL - h);
      pos.push(x, 0, z);
      dep.push(d);
      uv2.push(u);
    }
  }
  // 河流入湖处：裁掉与湖面圆盘重叠的面，避免两层水面叠加出一道直边方块
  const LK = WORLD.lake;
  const inLake = (x, z) => {
    const dx = x - LK.x, dz = z - LK.z;
    return dx * dx + dz * dz < (LK.r + 1.0) * (LK.r + 1.0);
  };
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = a + M, d = c + 1;
      const cx = (pos[a * 3] + pos[d * 3]) * 0.5;
      const cz = (pos[a * 3 + 2] + pos[d * 3 + 2]) * 0.5;
      if (inLake(cx, cz)) continue;
      idx.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

function buildLakeDisc(rings = 26, seg = 72) {
  const L = WORLD.lake;
  const pos = [], dep = [], idx = [];
  const R = L.r * 1.02 + 3;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = R * Math.sqrt(t);
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const x = L.x + Math.cos(a) * r, z = L.z + Math.sin(a) * r;
      pos.push(x, 0, z);
      dep.push(Math.max(0, WATER_LEVEL - heightAt(x, z)));
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + (j + 1) % seg;
      const c = (i + 1) * seg + j, d = (i + 1) * seg + (j + 1) % seg;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

export function createWater() {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff3d2) },
    uSkyZenith: { value: new THREE.Color(0x2e72c6) },
    uSkyHorizon: { value: new THREE.Color(0xd2e6ef) },
    uCloudColor: { value: new THREE.Color(0xffffff) },
    uGrassTint: { value: new THREE.Color(0x6f8f4a) },
    uSand: { value: new THREE.Color(0xa39672) },
    uDeep: { value: new THREE.Color(0x123239) },
    uShallow: { value: new THREE.Color(0x3d7d72) },
    uFoamColor: { value: new THREE.Color(0xf2f8f6) },
    uCamPos: { value: new THREE.Vector3() },
    uSunPower: { value: 1.0 },
    uExposure: { value: 1.0 },
    uFlow: { value: 1.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  group.name = 'water';

  const river = new THREE.Mesh(buildRiverRibbon(), mat);
  river.name = 'water-river';
  river.position.y = WATER_LEVEL;
  river.frustumCulled = false;
  group.add(river);

  const lake = new THREE.Mesh(buildLakeDisc(), mat);
  lake.name = 'water-lake';
  lake.position.y = WATER_LEVEL;
  lake.frustumCulled = false;
  group.add(lake);

  return { mesh: group, uniforms, material: mat };
}
