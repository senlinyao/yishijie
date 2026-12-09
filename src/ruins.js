// 两座遗迹：日之遗迹（东）/ 月之遗迹（中北）。
// 遗迹是王战的入口——走进去才会出现"挑战"提示，按 B 开打，打完这座就封存。
import * as THREE from '../vendor/three.module.js';
import { heightAt, WATER_LEVEL } from './terrain.js';
import { RUIN_SITES } from './sites.js';

const SITES = RUIN_SITES.map((s) => ({
  ...s,
  glow: s.id === 'sun' ? 0x5a2a0c : 0x1b2246,
  banner: s.banner,
}));

/* ---------- 贴地石面：按 heightAt 采样，绝对不会浮空/穿地 ---------- */
function makeFloor(site, mat, ringMat) {
  const N = 30, R = site.r * 1.34;
  const geo = new THREE.BufferGeometry();
  const verts = (N + 1) * (N + 1);
  const pos = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const idx = [];
  const c = new THREE.Color();
  const base = new THREE.Color(0xbcb6a4);
  const dark = new THREE.Color(0x7a7463);
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const u = (i / N - 0.5) * 2, v = (j / N - 0.5) * 2;
      const x = site.x + u * R, z = site.z + v * R;
      const d = Math.hypot(u, v);
      const edge = Math.max(0, d - 0.82) / 0.18;       // 边缘往下压，收进草里
      const h = heightAt(x, z) - Math.min(1, edge) * 0.9 + 0.07;
      const k = (j * (N + 1) + i) * 3;
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
      // 石面颜色：中心亮、往外偏暗，再叠一点噪
      const t = Math.min(1, d);
      c.copy(base).lerp(dark, t * 0.55 + Math.random() * 0.10);
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i, b = a + 1, cc = a + (N + 1), d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ruin-floor-' + site.id;
  mesh.receiveShadow = true;

  // 中央法阵刻痕：一圈贴着石面的发光纹
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(site.r * 0.42, site.r * 0.47, 64),
    ringMat,
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(site.x, heightAt(site.x, site.z) + 0.10, site.z);
  ring.name = 'ruin-ring-' + site.id;
  return { mesh, ring };
}

/* ---------- 石柱 ---------- */
function pillar(mat, trimMat, h, broken) {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.88, h, 14), mat);
  shaft.position.y = h * 0.5;
  shaft.castShadow = true;
  g.add(shaft);
  // 柱身的凹槽：四根细长条，读起来才不是"一根圆管"
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const fl = new THREE.Mesh(new THREE.BoxGeometry(0.12, h * 0.92, 0.12), trimMat);
    fl.position.set(Math.cos(a) * 0.74, h * 0.5, Math.sin(a) * 0.74);
    g.add(fl);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.36, 2.15), mat);
  base.position.y = 0.18;
  g.add(base);
  const base2 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.26, 1.8), mat);
  base2.position.y = 0.46;
  g.add(base2);
  if (!broken) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.40, 2.05), mat);
    cap.position.y = h + 0.20;
    cap.castShadow = true;
    g.add(cap);
    const cap2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.30, 1.5), trimMat);
    cap2.position.y = h + 0.54;
    g.add(cap2);
  } else {
    // 断口：斜切的一块 + 几片碎块
    const cut = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.18, 14), trimMat);
    cut.position.y = h;
    cut.rotation.z = 0.22;
    g.add(cut);
  }
  return g;
}

export function createRuins() {
  const group = new THREE.Group();
  group.name = 'ruins';
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.03, flatShading: true, vertexColors: true });
  const stoneMat2 = new THREE.MeshStandardMaterial({ color: 0xaba595, roughness: 0.88, metalness: 0.03, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x86806d, roughness: 0.82, metalness: 0.05, flatShading: true });
  const braziers = [];
  const rings = [];
  const cores = [];

  for (const site of SITES) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: site.color, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const floor = makeFloor(site, stoneMat, ringMat);
    group.add(floor.mesh, floor.ring);
    rings.push({ m: floor.ring, mat: ringMat, site });

    // 石柱环：10 根，北/南两侧留出进出的口子，其中 3 根是断柱
    const pillarH = 7.4;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.15;
      if (i === 2 || i === 7) continue;                 // 入口缺口
      const px = site.x + Math.cos(a) * site.r * 0.86;
      const pz = site.z + Math.sin(a) * site.r * 0.86;
      const broken = i === 0 || i === 4 || i === 8;
      const h = broken ? pillarH * (0.42 + Math.random() * 0.22) : pillarH;
      const p = pillar(stoneMat2, trimMat, h, broken);
      const gy = heightAt(px, pz);
      p.position.set(px, gy - 0.55, pz);
      p.rotation.y = Math.random() * 0.4;
      group.add(p);
      if (broken) {
        // 倒下的上半截躺在旁边
        const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, pillarH * 0.5, 14), stoneMat2);
        const fa = a + 1.1;
        const fx = site.x + Math.cos(fa) * (site.r * 0.62);
        const fz = site.z + Math.sin(fa) * (site.r * 0.62);
        fallen.position.set(fx, heightAt(fx, fz) + 0.62, fz);
        fallen.rotation.set(0.08, fa, Math.PI / 2 - 0.1);
        fallen.castShadow = true;
        group.add(fallen);
      }
    }

    // 场子边界：一圈矮石坎，把"战斗场地"圈出来
    const curbSeg = 10;
    for (let i = 0; i < curbSeg; i++) {
      const a = (i / curbSeg) * Math.PI * 2;
      if (i === 2 || i === 7) continue;
      const cx = site.x + Math.cos(a) * site.r * 1.12;
      const cz = site.z + Math.sin(a) * site.r * 1.12;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(site.r * 0.62, 0.55, 0.8), trimMat);
      seg.position.set(cx, heightAt(cx, cz) + 0.18, cz);
      seg.rotation.y = -a + Math.PI / 2;
      seg.receiveShadow = true;
      group.add(seg);
    }

    // 入口拱门（朝出生点方向）
    const toSpawn = Math.atan2(62 - site.x, 148 - site.z);
    const archA = toSpawn + Math.PI;                    // 门朝外
    const ax = site.x + Math.sin(archA) * site.r * 1.02;
    const az = site.z + Math.cos(archA) * site.r * 1.02;
    const arch = new THREE.Group();
    arch.position.set(ax, heightAt(ax, az), az);
    arch.rotation.y = archA;
    for (const s of [1, -1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.5, 7.0, 1.5), stoneMat2);
      leg.position.set(4.6 * s, 3.5, 0);
      leg.castShadow = true;
      arch.add(leg);
      const baseL = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 2.1), trimMat);
      baseL.position.set(4.6 * s, 0.25, 0);
      arch.add(baseL);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(11.4, 1.3, 1.9), stoneMat2);
    lintel.position.y = 7.3;
    lintel.castShadow = true;
    arch.add(lintel);
    const keystone = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.9, 2.2), trimMat);
    keystone.position.y = 7.3;
    arch.add(keystone);
    // 门楣上的发光符
    const glyphMat = new THREE.MeshBasicMaterial({ color: site.color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 5; i++) {
      const gmesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), glyphMat);
      gmesh.position.set(-3.6 + i * 1.8, 7.3, 1.0);
      arch.add(gmesh);
    }
    group.add(arch);

    // 中央祭坛（挑战台）：三层石阶 + 发光核心
    const cy = heightAt(site.x, site.z);
    for (let i = 0; i < 3; i++) {
      const w = 3.6 - i * 0.85;
      const st = new THREE.Mesh(new THREE.BoxGeometry(w, 0.42, w), stoneMat2);
      st.position.set(site.x, cy + 0.14 + i * 0.42, site.z);
      st.castShadow = true;
      st.receiveShadow = true;
      group.add(st);
    }
    const coreMat = new THREE.MeshStandardMaterial({
      color: site.color, emissive: site.color, emissiveIntensity: 0.9,
      roughness: 0.3, metalness: 0.2,
    });
    const altarCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.30, 0), coreMat);
    altarCore.position.set(site.x, cy + 3.35, site.z);
    altarCore.name = 'ruin-core-' + site.id;
    group.add(altarCore);
    cores.push({ m: altarCore, y0: cy + 3.35, t: Math.random() * 6 });

    // 祭坛真光：夜里遗迹不该靠一堆加色火苗硬撑，得有光把石面照亮
    const lamp = new THREE.PointLight(site.lamp, 14, 38, 1.7);
    lamp.position.set(site.x, cy + 2.6, site.z);
    group.add(lamp);
    // 入口再补一盏，站在门口就能看见门楣上的发光符
    const gateLamp = new THREE.PointLight(site.lamp, 6, 22, 1.8);
    gateLamp.position.set(ax, heightAt(ax, az) + 4.2, az);
    group.add(gateLamp);

    // 四座火盆
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.78;
      const bx = site.x + Math.cos(a) * site.r * 0.55;
      const bz = site.z + Math.sin(a) * site.r * 0.55;
      const by = heightAt(bx, bz);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.30, 0.46, 10), trimMat);
      bowl.position.set(bx, by + 0.95, bz);
      bowl.castShadow = true;
      group.add(bowl);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.20, 1.0, 8), trimMat);
      post.position.set(bx, by + 0.5, bz);
      group.add(post);
      const flameMat = new THREE.MeshBasicMaterial({
        color: site.color, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.05, 7), flameMat);
      flame.position.set(bx, by + 1.6, bz);
      group.add(flame);
      braziers.push({ m: flame, mat: flameMat, x: bx, y: by + 1.6, z: bz, t: Math.random() * 6 });
    }

    // 地上的碎块与裂痕感：一圈矮碎砖
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.2832;
      const r = site.r * (0.92 + Math.random() * 0.35);
      const bx = site.x + Math.cos(a) * r, bz = site.z + Math.sin(a) * r;
      const s = 0.25 + Math.random() * 0.5;
      const rub = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.6, s * 0.9), trimMat);
      rub.position.set(bx, heightAt(bx, bz) + s * 0.22, bz);
      rub.rotation.set(Math.random(), Math.random() * 3, Math.random() * 0.3);
      rub.castShadow = true;
      group.add(rub);
    }
  }

  /* ---------- 关卡分区 ---------- */
  const zones = [
    { key: 'town', name: '风语镇', sub: 'WINDWHISPER', x: 178, z: 62, r: 56 },
    { key: 'sun', name: '日之遗迹', sub: 'THE SUNKEN COURT', x: 180, z: 240, r: 26 },
    { key: 'moon', name: '月之遗迹', sub: 'THE HOLLOW RING', x: 80, z: 0, r: 26 },
    { key: 'lake', name: '镜 湖', sub: 'MIRROR LAKE', x: 0, z: 240, r: 108 },
    { key: 'peak', name: '远山雪线', sub: 'THE SHIVERING RIDGE', x: 0, z: 0, r: 9999, ring: [252, 999] },
  ];
  function zoneAt(x, z) {
    for (const zz of zones) {
      if (zz.ring) {
        const d = Math.hypot(x, z);
        if (d < zz.ring[0]) continue;
        return zz;
      }
      if (Math.hypot(x - zz.x, z - zz.z) < zz.r) return zz;
    }
    return { key: 'field', name: '起始草原', sub: 'THE OPEN FIELD' };
  }
  // 站在遗迹圈内时给出挑战目标
  function nearRuin(x, z) {
    for (const site of SITES) {
      if (Math.hypot(x - site.x, z - site.z) < site.r * 1.15) return site;
    }
    return null;
  }

  let t = 0;
  function update(dt) {
    t += dt;
    for (const r of rings) {
      r.mat.opacity = 0.34 + Math.sin(t * 1.6 + (r.site.act ? 1.2 : 0)) * 0.14;
    }
    for (const b of braziers) {
      b.t += dt;
      const k = 0.85 + Math.sin(b.t * 9.0) * 0.14 + Math.sin(b.t * 3.1) * 0.08;
      b.m.scale.set(1 + Math.sin(b.t * 13) * 0.07, k, 1 + Math.cos(b.t * 11) * 0.07);
      b.mat.opacity = 0.55 + k * 0.35;
    }
    for (const c of cores) {
      c.t += dt;
      c.m.rotation.y += dt * 0.9;
      c.m.rotation.x = Math.sin(c.t * 0.8) * 0.12;
      c.m.position.y = c.y0 + Math.sin(c.t * 1.4) * 0.12;
    }
  }

  return { group, sites: SITES, zones, zoneAt, nearRuin, update, braziers };
}

export { SITES };
