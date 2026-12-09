// 后处理：深度重建 → SSAO → 泛光 → 体积光 → ACES 调色 · 暗角 · 颗粒
import * as THREE from '../vendor/three.module.js';

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const BRIGHT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform float uThreshold, uKnee;
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((lum - uThreshold + uKnee) / max(0.0001, 2.0 * uKnee), 0.0, 1.0);
  soft = soft * soft * uKnee;
  float w = max(soft, lum - uThreshold) / max(lum, 0.0001);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tInput;
uniform vec2 uDirection;
uniform float uTexel;
void main(){
  vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
  vec2 off1 = uDirection * uTexel * 1.3846153846;
  vec2 off2 = uDirection * uTexel * 3.2307692308;
  sum += texture2D(tInput, vUv + off1).rgb * 0.3162162162;
  sum += texture2D(tInput, vUv - off1).rgb * 0.3162162162;
  sum += texture2D(tInput, vUv + off2).rgb * 0.0702702703;
  sum += texture2D(tInput, vUv - off2).rgb * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}
`;

/* 从深度重建视空间位置，做屏幕空间环境光遮蔽 */
const AO_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear, uFar;
uniform mat4 uProjInv;
uniform float uRadius, uIntensity;

float lin(float d){ return (2.0 * uNear * uFar) / (uFar + uNear - (d * 2.0 - 1.0) * (uFar - uNear)); }
vec3 viewPos(vec2 uv, float d){
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 v = uProjInv * ndc;
  return v.xyz / v.w;
}
void main(){
  float d0 = texture2D(tDepth, vUv).r;
  if (d0 >= 0.9999) { gl_FragColor = vec4(1.0); return; }
  float z0 = lin(d0);
  vec3 p0 = viewPos(vUv, d0);

  float occ = 0.0;
  float rad = uRadius / max(0.2, z0);
  const int DIRS = 8;
  for (int i = 0; i < DIRS; i++) {
    float a = float(i) * 0.7853981634 + 0.2;
    vec2 dir = vec2(cos(a), sin(a));
    for (int k = 1; k <= 2; k++) {
      vec2 off = dir * rad * (float(k) * 0.62);
      float d1 = texture2D(tDepth, vUv + off * uTexel).r;
      if (d1 >= 0.9999) continue;
      float z1 = lin(d1);
      if (z1 < z0 - 0.02 && z1 > z0 - 4.5) {
        // 邻域越近越遮挡；按距离权重
        occ += clamp(1.0 - (z0 - z1) / 4.5, 0.0, 1.0);
      }
    }
  }
  float ao = 1.0 - clamp(occ / 9.0, 0.0, 1.0) * uIntensity;
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}
`;

const AO_BLUR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tInput;
uniform vec2 uTexel;
void main(){
  float s = 0.0;
  s += texture2D(tInput, vUv + vec2( uTexel.x, 0.0)).r * 0.16;
  s += texture2D(tInput, vUv + vec2(-uTexel.x, 0.0)).r * 0.16;
  s += texture2D(tInput, vUv + vec2(0.0,  uTexel.y)).r * 0.16;
  s += texture2D(tInput, vUv + vec2(0.0, -uTexel.y)).r * 0.16;
  s += texture2D(tInput, vUv + uTexel * vec2( 1.0,  1.0)).r * 0.09;
  s += texture2D(tInput, vUv + uTexel * vec2(-1.0,  1.0)).r * 0.09;
  s += texture2D(tInput, vUv + uTexel * vec2( 1.0, -1.0)).r * 0.09;
  s += texture2D(tInput, vUv).r * 0.10;
  gl_FragColor = vec4(s, s, s, 1.0);
}
`;

/* 体积光：从太阳屏幕位置做径向模糊 */
const GOD_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tBright;
uniform vec2 uSunUv;
uniform float uAspect;
void main(){
  vec2 dir = (uSunUv - vUv);
  dir.x *= uAspect;
  float dist = length(dir);
  vec2 stepv = (uSunUv - vUv) / 26.0;
  vec3 acc = vec3(0.0);
  float decay = 0.94;
  vec2 uv = vUv;
  for (int i = 0; i < 26; i++) {
    uv += stepv;
    acc += texture2D(tBright, clamp(uv, vec2(0.0), vec2(1.0))).rgb * pow(decay, float(i));
  }
  acc /= 12.0;
  gl_FragColor = vec4(acc * smoothstep(1.25, 0.2, dist), 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene, tBloom1, tBloom2, tAO, tGod;
uniform float uBloom, uExposure, uVignette, uGrain, uTime, uSat, uContrast;
uniform float uAO, uGodRay, uAberration;
uniform vec3 uLift, uGain, uShadowTint;
uniform vec2 uTexel;

vec3 aces(vec3 x){
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 toSRGB(vec3 c){
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0/2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main(){
  vec2 uv = vUv;
  // 轻微色散：边缘 RGB 分离
  vec2 ca = (uv - 0.5) * uAberration;
  vec3 c;
  c.r = texture2D(tScene, uv - ca).r;
  c.g = texture2D(tScene, uv).g;
  c.b = texture2D(tScene, uv + ca).b;

  // FXAA-lite：按亮度梯度做方向性混合，压掉单像素锯齿
  float lw = dot(texture2D(tScene, uv - vec2(uTexel.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
  float le = dot(texture2D(tScene, uv + vec2(uTexel.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
  float ln = dot(texture2D(tScene, uv - vec2(0.0, uTexel.y)).rgb, vec3(0.299, 0.587, 0.114));
  float ls = dot(texture2D(tScene, uv + vec2(0.0, uTexel.y)).rgb, vec3(0.299, 0.587, 0.114));
  float lc = dot(c, vec3(0.299, 0.587, 0.114));
  float gx = abs(le - lw), gy = abs(ls - ln);
  float edge = smoothstep(0.035, 0.16, max(gx, gy));
  if (edge > 0.01) {
    vec2 dir = (gx > gy) ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
    vec2 off = dir * uTexel * (gx > gy ? gy : gx) * 1.4;
    vec3 alt = (texture2D(tScene, uv + off).rgb + texture2D(tScene, uv - off).rgb) * 0.5;
    c = mix(c, alt, edge * 0.85);
  }

  float ao = texture2D(tAO, uv).r;
  c *= mix(1.0, ao, uAO);

  vec3 b1 = texture2D(tBloom1, uv).rgb;
  vec3 b2 = texture2D(tBloom2, uv).rgb;
  c += b1 * uBloom + b2 * uBloom * 0.85;
  c += texture2D(tGod, uv).rgb * uGodRay;

  c *= uExposure;
  c = aces(c);

  // 调色：暗部冷暖 + 对比 + 饱和
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, c * uShadowTint, (1.0 - smoothstep(0.0, 0.55, lum)) * 0.6);
  // 高光去饱和（胶片感）
  c = mix(c, vec3(lum), smoothstep(0.72, 1.0, lum) * 0.28);
  c = c * uGain + uLift;
  c = mix(vec3(lum), c, uSat);
  // S 曲线对比
  c = (c - 0.5) * uContrast + 0.5;

  // 暗角
  vec2 p = uv - 0.5;
  float vig = smoothstep(0.95, 0.26, length(p) * 1.32);
  c *= mix(1.0, vig, uVignette);

  // 颗粒：暗部少一点，别让夜景糊成噪点
  float g = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 137.0);
  float gl = clamp(dot(c, vec3(0.33)), 0.0, 1.0);
  c += (g - 0.5) * uGrain * (0.22 + 0.78 * gl);

  c = toSRGB(clamp(c, 0.0, 1.0));
  gl_FragColor = vec4(c, 1.0);
}
`;

function fsQuad() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.frustumCulled = false;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { mesh, cam, scene };
}

export function createPostFX(renderer) {
  const quad = fsQuad();
  const size = new THREE.Vector2();
  renderer.getSize(size);

  function RT(w, h, samples = 0, withDepth = false) {
    const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples,
    });
    if (withDepth) {
      const dt = new THREE.DepthTexture(Math.max(1, w), Math.max(1, h));
      dt.type = THREE.UnsignedIntType;
      dt.minFilter = THREE.NearestFilter;
      dt.magFilter = THREE.NearestFilter;
      rt.depthTexture = dt;
    }
    return rt;
  }

  let sceneRT = RT(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio(), 0, true);
  let bright = RT(size.x / 2, size.y / 2);
  let bA = RT(size.x / 2, size.y / 2);
  let bB = RT(size.x / 2, size.y / 2);
  let qA = RT(size.x / 4, size.y / 4);
  let qB = RT(size.x / 4, size.y / 4);
  let qC = RT(size.x / 4, size.y / 4);
  let aoRT = RT(size.x / 2, size.y / 2);
  let aoBlur = RT(size.x / 2, size.y / 2);
  let godRT = RT(size.x / 4, size.y / 4);

  const brightMat = new THREE.ShaderMaterial({
    uniforms: { tScene: { value: null }, uThreshold: { value: 0.86 }, uKnee: { value: 0.22 } },
    vertexShader: FS_VERT, fragmentShader: BRIGHT_FRAG, depthTest: false, depthWrite: false,
  });
  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tInput: { value: null }, uDirection: { value: new THREE.Vector2(0, 1) }, uTexel: { value: 1 } },
    vertexShader: FS_VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false,
  });
  const aoMat = new THREE.ShaderMaterial({
    uniforms: {
      tDepth: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 0.12 }, uFar: { value: 3000 },
      uProjInv: { value: new THREE.Matrix4() },
      uRadius: { value: 22 }, uIntensity: { value: 0.42 },
    },
    vertexShader: FS_VERT, fragmentShader: AO_FRAG, depthTest: false, depthWrite: false,
  });
  const aoBlurMat = new THREE.ShaderMaterial({
    uniforms: { tInput: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } },
    vertexShader: FS_VERT, fragmentShader: AO_BLUR_FRAG, depthTest: false, depthWrite: false,
  });
  const godMat = new THREE.ShaderMaterial({
    uniforms: {
      tBright: { value: null }, uSunUv: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 },
    },
    vertexShader: FS_VERT, fragmentShader: GOD_FRAG, depthTest: false, depthWrite: false,
  });
  const compMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null }, tBloom1: { value: null }, tBloom2: { value: null },
      tAO: { value: null }, tGod: { value: null },
      uBloom: { value: 0.55 }, uExposure: { value: 1.0 },
      uVignette: { value: 0.55 }, uGrain: { value: 0.016 }, uTime: { value: 0 },
      uSat: { value: 1.06 }, uContrast: { value: 1.04 },
      uAO: { value: 0.55 }, uGodRay: { value: 0.35 }, uAberration: { value: 0.0012 },
      uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uLift: { value: new THREE.Color(0.006, 0.012, 0.02) },
      uGain: { value: new THREE.Color(1, 1, 1) },
      uShadowTint: { value: new THREE.Color(0.86, 0.93, 1.1) },
    },
    vertexShader: FS_VERT, fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false,
  });

  function pass(mat, target) {
    quad.mesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(quad.scene, quad.cam);
  }

  function resize(w, h) {
    const pr = renderer.getPixelRatio();
    const W = Math.floor(w * pr), H = Math.floor(h * pr);
    sceneRT.setSize(W, H);
    if (sceneRT.depthTexture) sceneRT.depthTexture.image.width = W, sceneRT.depthTexture.image.height = H, sceneRT.depthTexture.needsUpdate = true;
    bright.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1));
    bA.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1));
    bB.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1));
    qA.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
    qB.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
    qC.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
    aoRT.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1));
    aoBlur.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1));
    godRT.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
  }

  const sunUv = new THREE.Vector2(0.5, 0.5);
  const v4 = new THREE.Vector4();
  const tmpV = new THREE.Vector3();

  // sunWorld: 太阳方向（归一化，指向太阳）
  function render(gameScene, camera, dt, sunWorld = null) {
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(gameScene, camera);

    // SSAO（半分辨率）
    aoMat.uniforms.tDepth.value = sceneRT.depthTexture;
    aoMat.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
    aoMat.uniforms.uNear.value = camera.near;
    aoMat.uniforms.uFar.value = camera.far;
    aoMat.uniforms.uTexel.value.set(1 / aoRT.width, 1 / aoRT.height);
    pass(aoMat, aoRT);
    aoBlurMat.uniforms.tInput.value = aoRT.texture;
    aoBlurMat.uniforms.uTexel.value.set(1 / aoBlur.width, 1 / aoBlur.height);
    pass(aoBlurMat, aoBlur);

    // 亮部提取 + 模糊
    brightMat.uniforms.tScene.value = sceneRT.texture;
    pass(brightMat, bright);

    blurMat.uniforms.tInput.value = bright.texture;
    blurMat.uniforms.uDirection.value.set(1, 0);
    blurMat.uniforms.uTexel.value = 1 / bA.width;
    pass(blurMat, bA);
    blurMat.uniforms.tInput.value = bA.texture;
    blurMat.uniforms.uDirection.value.set(0, 1);
    blurMat.uniforms.uTexel.value = 1 / bB.height;
    pass(blurMat, bB);

    blurMat.uniforms.tInput.value = bB.texture;
    blurMat.uniforms.uDirection.value.set(1, 0);
    blurMat.uniforms.uTexel.value = 1 / qA.width;
    pass(blurMat, qA);
    blurMat.uniforms.tInput.value = qA.texture;
    blurMat.uniforms.uDirection.value.set(0, 1);
    blurMat.uniforms.uTexel.value = 1 / qB.height;
    pass(blurMat, qB);
    blurMat.uniforms.tInput.value = qB.texture;
    blurMat.uniforms.uDirection.value.set(1, 0);
    blurMat.uniforms.uTexel.value = 1 / qC.width;
    pass(blurMat, qC);

    // 体积光
    let godStrength = 0;
    if (sunWorld) {
      tmpV.copy(camera.position).addScaledVector(sunWorld, 1000).project(camera);
      if (tmpV.z < 1 && tmpV.z > -1) {
        sunUv.set(tmpV.x * 0.5 + 0.5, tmpV.y * 0.5 + 0.5);
        const edge = Math.min(1, Math.max(0, 1 - Math.max(Math.abs(sunUv.x - 0.5), Math.abs(sunUv.y - 0.5)) / 0.5));
        const facing = Math.max(0, sunWorld.dot(camera.getWorldDirection(tmpV)));
        godStrength = Math.min(1, edge) * Math.max(0, (facing + 0.2)) * 0.6;
      }
    }
    godMat.uniforms.tBright.value = bright.texture;
    godMat.uniforms.uSunUv.value.copy(sunUv);
    godMat.uniforms.uAspect.value = godRT.width / godRT.height;
    pass(godMat, godRT);

    compMat.uniforms.tScene.value = sceneRT.texture;
    compMat.uniforms.tBloom1.value = bB.texture;
    compMat.uniforms.tBloom2.value = qC.texture;
    compMat.uniforms.tAO.value = aoBlur.texture;
    compMat.uniforms.tGod.value = godRT.texture;
    compMat.uniforms.uGodRay.value = godStrength * 0.9;
    compMat.uniforms.uTexel.value.set(1 / sceneRT.width, 1 / sceneRT.height);
    compMat.uniforms.uTime.value += dt;
    quad.mesh.material = compMat;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(quad.scene, quad.cam);
  }

  return { render, resize, compMat, brightMat, blurMat, scene: sceneRT, get RT() { return sceneRT; } };
}
