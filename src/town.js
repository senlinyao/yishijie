// 起始之城：村庄台地 · 传送门 · 钟楼 · 木屋
import * as THREE from '../vendor/three.module.js';
import { TOWN, heightAt } from './terrain.js';
import { mulberry } from './sky.js';

function gableRoof(w, d, h, overhang = 0.9) {
  const e = overhang;
  const x0 = -w / 2 - e, x1 = w / 2 + e;
  const z0 = -d / 2 - e, z1 = d / 2 + e;
  const ridgeY = h;
  const v = [
    // 前坡
    x0, 0, z0, x1, 0, z0, x1, ridgeY, 0,
    x0, 0, z0, x1, ridgeY, 0, x0, ridgeY, 0,
    // 后坡
    x0, 0, z1, x0, ridgeY, 0, x1, ridgeY, 0,
    x0, 0, z1, x1, ridgeY, 0, x1, 0, z1,
    // 两个山墙
    x0, 0, z0, x0, 0, z1, x0, ridgeY, 0,
    x1, 0, z0, x1, ridgeY, 0, x1, 0, z1,
    // 底（封口）
    x0, 0, z0, x1, 0, z1, x1, 0, z0,
    x0, 0, z0, x0, 0, z1, x1, 0, z1,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function house(rng, w, d, hgt) {
  const g = new THREE.Group();
  const wallCols = [0xe9dcc2, 0xe2d2b4, 0xdccbb0, 0xf0e4cc, 0xd8c3a4];
  const roofCols = [0x3f6f6a, 0x8f4638, 0x466a8c, 0x5c7b4a, 0x7d5a45];

  const wallMat = new THREE.MeshStandardMaterial({ color: wallCols[Math.floor(rng() * wallCols.length)], roughness: 0.95, metalness: 0 });
  const roofMat = new THREE.MeshStandardMaterial({ color: roofCols[Math.floor(rng() * roofCols.length)], roughness: 0.85, metalness: 0.02, flatShading: true });
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x6a5038, roughness: 1, metalness: 0 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x2c2f38, roughness: 0.6, metalness: 0.1, emissive: 0xffb45e, emissiveIntensity: 0.0 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), wallMat);
  body.position.y = hgt / 2;
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);

  // 石砌地基
  const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.42, d + 0.25),
    new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 1, metalness: 0 }));
  base.position.y = 0.21;
  base.castShadow = true; base.receiveShadow = true;
  g.add(base);

  // 四角木柱
  const postGeo = new THREE.BoxGeometry(0.22, hgt, 0.22);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, beamMat);
    post.position.set(sx * (w / 2 - 0.04), hgt / 2, sz * (d / 2 - 0.04));
    post.castShadow = true;
    g.add(post);
  }

  const roof = new THREE.Mesh(gableRoof(w, d, Math.min(3.2, w * 0.42)), roofMat);
  roof.position.y = hgt;
  roof.castShadow = true; roof.receiveShadow = true;
  g.add(roof);

  // 木构横梁
  const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 0.995, 0.28, 0.18), beamMat);
  beam.position.set(0, hgt - 0.5, d / 2 + 0.02);
  g.add(beam);

  // 门
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.16), beamMat);
  door.position.set(w * 0.16, 1.0, d / 2 + 0.03);
  g.add(door);

  // 窗
  const wins = [];
  const n = Math.max(2, Math.floor(w / 2.6));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * (w / n);
    if (Math.abs(x - w * 0.16) < 1.3) continue;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.0, 0.1), winMat);
    win.position.set(x, hgt * 0.62, d / 2 + 0.02);
    g.add(win);
    // 窗框与百叶
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.18, 0.06), beamMat);
    frame.position.set(x, hgt * 0.62, d / 2 + 0.01);
    g.add(frame);
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0x5f7d6a, roughness: 1, metalness: 0 });
    for (const sx of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.22, 0.07), shutterMat);
      sh.position.set(x + sx * 0.68, hgt * 0.62, d / 2 + 0.03);
      g.add(sh);
    }
    wins.push(win);
  }

  // 烟囱
  if (rng() > 0.35) {
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.7), beamMat);
    ch.position.set(w * 0.3, hgt + 1.2, -d * 0.22);
    g.add(ch);
  }
  g.userData.winMat = winMat;
  return g;
}

export function createTown() {
  const group = new THREE.Group();
  group.name = 'town';
  const rng = mulberry(424242);
  const lampMats = [];
  const colliders = [];

  const baseY = TOWN.h;

  /* 广场 */
  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(TOWN.r * 0.52, 48),
    new THREE.MeshStandardMaterial({ color: 0xa8987c, roughness: 1, metalness: 0 })
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(TOWN.x, baseY + 0.06, TOWN.z);
  plaza.receiveShadow = true;
  group.add(plaza);

  /* 传送门 */
  const gate = new THREE.Group();
  gate.position.set(TOWN.x - 2, baseY, TOWN.z - TOWN.r * 0.42);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb8ab93, roughness: 0.9, metalness: 0, flatShading: true });
  const runeMat = [];
  for (const sx of [-4.2, 4.2]) {
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 10, 6), stoneMat);
    pil.position.set(sx, 5, 0);
    pil.castShadow = true;
    gate.add(pil);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 2.2), stoneMat);
    cap.position.set(sx, 10.2, 0);
    gate.add(cap);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(10.4, 1.0, 1.6), stoneMat);
  lintel.position.set(0, 10.9, 0);
  gate.add(lintel);
  const crest = new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.8, 4), stoneMat);
  crest.position.set(0, 12.3, 0);
  crest.rotation.y = Math.PI / 4;
  gate.add(crest);

  // 门内光幕
  const gateUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0x6fd8ff) },
    uStrength: { value: 1 },
  };
  const veilMat = new THREE.ShaderMaterial({
    uniforms: gateUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime, uStrength;
      uniform vec3 uColor;
      float hash21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float noise2(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        float a=hash21(i), b=hash21(i+vec2(1,0)), c=hash21(i+vec2(0,1)), d=hash21(i+vec2(1,1));
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
      }
      void main(){
        vec2 p = vUv * vec2(10.0, 22.0);
        float n = noise2(p + vec2(0.0, -uTime*1.6)) * 0.6 + noise2(p*2.3 - vec2(0.0, uTime*2.4)) * 0.4;
        float band = smoothstep(0.35, 0.75, n);
        float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x)
                   * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float vert = 0.55 + 0.45 * sin(vUv.y * 30.0 + uTime * 3.0);
        float a = edge * (0.28 + band * 0.5) * vert * uStrength;
        gl_FragColor = vec4(uColor * (1.4 + band), a);
      }
    `,
  });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 9.4), veilMat);
  veil.position.set(0, 5.0, 0);
  gate.add(veil);

  // 上升的光粒
  const pcount = 220;
  const ppos = new Float32Array(pcount * 3);
  const prnd = new Float32Array(pcount);
  for (let i = 0; i < pcount; i++) {
    const a = rng() * Math.PI * 2;
    const rr = 1.2 + rng() * 2.6;
    ppos[i * 3] = Math.cos(a) * rr;
    ppos[i * 3 + 1] = rng() * 9.4;
    ppos[i * 3 + 2] = Math.sin(a) * rr * 0.4;
    prnd[i] = rng();
  }
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
  pgeo.setAttribute('aSeed', new THREE.BufferAttribute(prnd, 1));
  const pmat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x9fe8ff) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vA;
      void main(){
        vec3 p = position;
        float sp = 0.6 + aSeed * 0.9;
        p.y = mod(p.y + uTime * sp, 9.4);
        p.x += sin(uTime * 0.8 + aSeed * 12.0) * 0.35;
        vA = smoothstep(0.0, 0.25, p.y / 9.4) * smoothstep(1.0, 0.55, p.y / 9.4) * (0.45 + aSeed * 0.6);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (7.0 + aSeed * 8.0) / -mv.z * 12.0;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vA;
      uniform vec3 uColor;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        float a = smoothstep(0.5, 0.0, d) * vA;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  const points = new THREE.Points(pgeo, pmat);
  gate.add(points);
  group.add(gate);
  gate.userData.update = (t) => {
    gateUniforms.uTime.value = t;
    pmat.uniforms.uTime.value = t;
  };
  group.userData.gate = gate;

  /* 钟楼 */
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xe3d6bd, roughness: 0.95, metalness: 0 });
  const towerRoof = new THREE.MeshStandardMaterial({ color: 0x3f6f6a, roughness: 0.85, metalness: 0, flatShading: true });
  const tower = new THREE.Group();
  tower.position.set(TOWN.x + 4, baseY, TOWN.z + TOWN.r * 0.3);
  const tbody = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.6, 20, 10), towerMat);
  tbody.position.y = 10;
  tbody.castShadow = true;
  tower.add(tbody);
  const ttop = new THREE.Mesh(new THREE.ConeGeometry(3.9, 6.5, 10), towerRoof);
  ttop.position.y = 23.2;
  ttop.castShadow = true;
  tower.add(ttop);
  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(1.5, 20),
    new THREE.MeshStandardMaterial({ color: 0xf4efe1, roughness: 0.7, emissive: 0xffd9a0, emissiveIntensity: 0.15 })
  );
  clockFace.position.set(0, 16.5, 3.62);
  tower.add(clockFace);
  lampMats.push(clockFace.material);
  group.add(tower);
  // 钟楼也要挡住人（圆形碰撞体）
  colliders.push({ x: TOWN.x + 4, z: TOWN.z + TOWN.r * 0.3, r: 3.9, circle: true });

  /* 木屋群 */
  const houses = 14;
  for (let i = 0; i < houses; i++) {
    const a = (i / houses) * Math.PI * 2 + rng() * 0.2;
    const rr = TOWN.r * (0.62 + rng() * 0.24);
    const x = TOWN.x + Math.cos(a) * rr;
    const z = TOWN.z + Math.sin(a) * rr;
    const w = 6.5 + rng() * 4.5;
    const d = 5.5 + rng() * 3.5;
    const hgt = 4.2 + rng() * 2.2;
    const h = new THREE.Group();
    h.add(house(rng, w, d, hgt));
    const y = heightAt(x, z);
    h.position.set(x, y - 0.05, z);
    h.rotation.y = -a + Math.PI / 2 + (rng() - 0.5) * 0.5;
    group.add(h);
    colliders.push({ x, z, hw: w / 2 + 0.30, hd: d / 2 + 0.30, rot: h.rotation.y, y0: y, hgt });
    const wm = h.children[0].userData.winMat;
    if (wm) lampMats.push(wm);
  }

  /* 围栏 + 路灯 */
  const postMat = new THREE.MeshStandardMaterial({ color: 0x6a5038, roughness: 1, metalness: 0 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffc070, emissiveIntensity: 0.2, roughness: 0.5 });
  lampMats.push(lampMat);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    const rr = TOWN.r * 0.5;
    const x = TOWN.x + Math.cos(a) * rr, z = TOWN.z + Math.sin(a) * rr;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3.4, 6), postMat);
    post.position.set(x, baseY + 1.7, z);
    post.castShadow = true;
    group.add(post);
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), lampMat);
    head.position.set(x, baseY + 3.6, z);
    group.add(head);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffc98a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.set(2.6, 2.6, 1);
    halo.position.set(x, baseY + 3.6, z);
    group.add(halo);
    halo.userData.lamp = true;
    lampHalos.push(halo);
  }

  group.userData.lampMats = lampMats;
  group.userData.lampHalos = lampHalos;
  group.userData.colliders = colliders;
  group.userData.update = (t) => {
    gate.userData.update(t);
  };

  return group;
}

const lampHalos = [];

export { lampHalos };

