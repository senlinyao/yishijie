// 时段：午后 · 黄昏 · 蓝调 · 夜晚（平滑过渡）
import * as THREE from '../vendor/three.module.js';

const PRESETS = [
  {
    name: '午后',
    el: 41, az: 128,
    sunColor: 0xfff3d8, sunInt: 2.45,
    hemiSky: 0xbcd9f2, hemiGround: 0x6f7a52, hemiInt: 1.85,
    zenith: 0x2a6ed2, horizon: 0xcbe3f2, ground: 0xa9c2d2, haze: 0.34,
    cloudColor: 0xffffff, cloudShade: 0xd2dfec, cloudCover: 1.0,
    fog: 0xc6dbe8, fogDensity: 0.00086,
    waterDeep: 0x0a2b36, waterShallow: 0x236a63, sunPower: 1.6,
    exposure: 1.02, bloom: 0.55, sat: 1.08, contrast: 1.05,
    lift: [0.004, 0.010, 0.018], gain: [1.0, 1.0, 0.99], shadowTint: [0.86, 0.94, 1.10],
    stars: 0.0, moonUp: 0.0, lamp: 0.0, sunSize: 1.0, glow: 1.0,
    fogFarBoost: 1.0,
  },
  {
    name: '黄昏',
    el: 9, az: 246,
    sunColor: 0xffab62, sunInt: 2.8,
    hemiSky: 0xf0b487, hemiGround: 0x6b5340, hemiInt: 1.6,
    zenith: 0x2b4478, horizon: 0xf0a866, ground: 0xd8a17c, haze: 0.6,
    cloudColor: 0xffd7a8, cloudShade: 0xa8909e, cloudCover: 1.05,
    fog: 0xdfa887, fogDensity: 0.0013,
    waterDeep: 0x0e2f3a, waterShallow: 0x2f6d6c, sunPower: 2.4,
    exposure: 1.14, bloom: 0.8, sat: 1.12, contrast: 1.06,
    lift: [0.020, 0.010, 0.006], gain: [1.03, 0.99, 0.96], shadowTint: [1.12, 0.96, 0.90],
    stars: 0.03, moonUp: 0.15, lamp: 0.35, sunSize: 1.55, glow: 1.35,
    fogFarBoost: 0.9,
  },
  {
    name: '蓝调',
    el: -6, az: 300,
    sunColor: 0x9fb6dd, sunInt: 0.5,
    hemiSky: 0x5a7196, hemiGround: 0x2c3345, hemiInt: 1.0,
    zenith: 0x13234a, horizon: 0x5c7099, ground: 0x3d4a67, haze: 0.75,
    cloudColor: 0x7d90b4, cloudShade: 0x3c4866, cloudCover: 0.9,
    fog: 0x3f5075, fogDensity: 0.0017,
    waterDeep: 0x11293a, waterShallow: 0x2f5a68, sunPower: 0.4,
    exposure: 1.4, bloom: 0.95, sat: 1.0, contrast: 1.03,
    lift: [0.006, 0.014, 0.034], gain: [0.94, 0.98, 1.08], shadowTint: [0.78, 0.9, 1.2],
    stars: 0.35, moonUp: 1.0, lamp: 1.1, sunSize: 1.0, glow: 0.4,
    fogFarBoost: 0.8,
  },
  {
    name: '夜晚',
    el: -20, az: 300, moonEl: 52, moonAz: 20,
    sunColor: 0x8fa8d8, sunInt: 0.72,
    hemiSky: 0x3a4c74, hemiGround: 0x181f2c, hemiInt: 1.05,
    zenith: 0x050914, horizon: 0x172339, ground: 0x121a29, haze: 0.85,
    cloudColor: 0x3a4763, cloudShade: 0x1a2134, cloudCover: 0.75,
    fog: 0x111a2b, fogDensity: 0.0019,
    waterDeep: 0x0b2436, waterShallow: 0x1e4657, sunPower: 0.85,
    exposure: 1.24, bloom: 1.0, sat: 0.95, contrast: 1.02,
    lift: [0.004, 0.008, 0.022], gain: [0.9, 0.95, 1.06], shadowTint: [0.7, 0.84, 1.25],
    stars: 1.0, moonUp: 1.0, lamp: 1.7, sunSize: 1.0, glow: 0.25,
    fogFarBoost: 0.7,
  },
];

const toDir = (elDeg, azDeg) => {
  const el = THREE.MathUtils.degToRad(elDeg), az = THREE.MathUtils.degToRad(azDeg);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
};

function clonePreset(p) {
  const o = {};
  for (const k in p) {
    const v = p[k];
    if (Array.isArray(v)) o[k] = v.slice();
    else if (typeof v === 'string') o[k] = v;
    else o[k] = v;
  }
  return o;
}

export function createTimeOfDay(refs) {
  const cur = clonePreset(PRESETS[0]);
  let from = clonePreset(PRESETS[0]);
  let target = clonePreset(PRESETS[0]);
  let t = 1, dur = 2.0, index = 0;

  const c = (hex) => new THREE.Color(hex);

  function setIndex(i, instant = false) {
    index = i;
    from = clonePreset(cur);
    target = clonePreset(PRESETS[i]);
    t = instant ? 1 : 0;
    dur = instant ? 0.001 : 2.0;
    if (instant) Object.assign(cur, clonePreset(target));
    apply();
  }

  function lerpNum(a, b, k) { return a + (b - a) * k; }
  function lerpColor(aHex, bHex, k, out) {
    const A = c(aHex), B = c(bHex);
    out.copy(A).lerp(B, k);
    return out;
  }
  const tmpCol = new THREE.Color();

  function apply() {
    const p = cur;
    const sunDir = toDir(p.el, p.az);
    const moonDir = toDir(p.moonEl ?? 40, p.moonAz ?? 40);

    refs.sun.position.copy(sunDir).multiplyScalar(160);
    refs.sun.color.copy(tmpCol.copy(c(p.sunColor)));
    refs.sun.intensity = p.sunInt;
    refs.hemi.color.set(p.hemiSky);
    refs.hemi.groundColor.set(p.hemiGround);
    refs.hemi.intensity = p.hemiInt;
    if (refs.fill) {
      refs.fill.color.set(p.hemiSky).lerp(new THREE.Color(0xffffff), 0.35);
      refs.fill.intensity = 0.28 + p.hemiInt * 0.16;
    }

    const su = refs.skyUniforms;
    su.uZenith.value.set(p.zenith);
    su.uHorizon.value.set(p.horizon);
    su.uGround.value.set(p.ground);
    su.uHaze.value = p.haze;
    su.uSunDir.value.copy(sunDir);
    su.uSunColor.value.set(p.sunColor);
    su.uMoonDir.value.copy(moonDir);
    su.uMoonUp.value = p.moonUp;
    su.uCloudColor.value.set(p.cloudColor);
    su.uCloudShade.value.set(p.cloudShade);
    su.uCloud.value = p.cloudCover;
    su.uStars.value = p.stars;
    su.uSunSize.value = p.sunSize;
    su.uGlow.value = p.glow;

    const wu = refs.waterUniforms;
    wu.uSunDir.value.copy(sunDir);
    wu.uSunColor.value.set(p.sunColor);
    wu.uDeep.value.set(p.waterDeep);
    wu.uShallow.value.set(p.waterShallow);
    wu.uSkyZenith.value.set(p.zenith);
    wu.uSkyHorizon.value.set(p.horizon);
    wu.uCloudColor.value.set(p.cloudColor);
    wu.uSunPower.value = p.sunPower;

    if (refs.scene.fog) {
      refs.scene.fog.color.set(p.fog);
      refs.scene.fog.density = p.fogDensity;
    }

    const cm = refs.post.compMat.uniforms;
    cm.uExposure.value = p.exposure;
    cm.uBloom.value = p.bloom;
    cm.uSat.value = p.sat;
    cm.uContrast.value = p.contrast;
    cm.uLift.value.setRGB(p.lift[0], p.lift[1], p.lift[2]);
    cm.uGain.value.setRGB(p.gain[0], p.gain[1], p.gain[2]);
    cm.uShadowTint.value.setRGB(p.shadowTint[0], p.shadowTint[1], p.shadowTint[2]);

    for (const m of refs.lampMats) m.emissiveIntensity = p.lamp;
    for (const h of refs.lampHalos) h.material.opacity = Math.min(0.85, p.lamp * 0.55);
  }

  function update(dt) {
    if (t < 1) {
      t = Math.min(1, t + dt / dur);
      const k = t * t * (3 - 2 * t);
      for (const key in target) {
        if (typeof target[key] === 'number') cur[key] = lerpNum(from[key], target[key], k);
        else if (Array.isArray(target[key]) && typeof target[key][0] === 'number') {
          cur[key] = target[key].map((v, i) => lerpNum(from[key][i], v, k));
        }
      }
      // 颜色用十六进制数值插值
      for (const key of ['sunColor', 'hemiSky', 'hemiGround', 'zenith', 'horizon', 'ground', 'cloudColor', 'cloudShade', 'fog', 'waterDeep', 'waterShallow']) {
        const A = c(from[key]), B = c(target[key]);
        cur[key] = A.clone().lerp(B, k).getHex();
      }
      apply();
    }
  }

  function current() { return cur; }
  function currentIndex() { return index; }
  function presetName(i) { return PRESETS[i].name; }

  return { setIndex, update, current, currentIndex, presetName, presets: PRESETS, apply };
}
