// 主程序：场景组装 · 输入 · 主循环
import * as THREE from '../vendor/three.module.js';
import { createTerrain, heightAt, WATER_LEVEL, WORLD, TOWN } from './terrain.js';
import { createWater } from './water.js';
import { createSky, createClouds, createFloatingFloors, createBirds } from './sky.js';
import { createGrassField, createFlowers, createReeds, createTrees, createRocks, createShoreStones } from './vegetation.js';
import { createTown } from './town.js';
import { createRuins } from './ruins.js';
import { createPlayer } from './player.js';
import { createCameraController } from './camera.js';
import { createPostFX } from './postfx.js';
import { createTimeOfDay } from './timeofday.js';
import { createCombat } from './combat.js';
import { createBosses } from './boss.js';
import { sfx } from './audio.js';

const params = new URLSearchParams(location.search);
const LOW_Q = params.get('quality') === 'low' || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const AUTO_START = params.get('skip') === '1';

/* ---------------- 渲染器 ---------------- */
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LOW_Q ? 1.2 : 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = !LOW_Q;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x0a1220, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xbcd4e2, 0.0007);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.12, 3000);
camera.position.set(70, 30, 170);

/* ---------------- 灯光 ---------------- */
const sun = new THREE.DirectionalLight(0xfff3d8, 3.1);
sun.position.set(60, 90, 40);
sun.castShadow = !LOW_Q;
sun.shadow.mapSize.set(LOW_Q ? 1024 : 2048, LOW_Q ? 1024 : 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 400;
const SHADOW_SPAN = 200;
sun.shadow.camera.left = -SHADOW_SPAN;
sun.shadow.camera.right = SHADOW_SPAN;
sun.shadow.camera.top = SHADOW_SPAN;
sun.shadow.camera.bottom = -SHADOW_SPAN;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 1.8;
sun.shadow.radius = 1.6;
scene.add(sun, sun.target);

const hemi = new THREE.HemisphereLight(0xbcd9f2, 0x6f7a52, 0.85);
scene.add(hemi);

// 补光：从太阳反方向补一点冷光，避免背光面（树冠、山体）压成死黑
const fill = new THREE.DirectionalLight(0xc2dcff, 0.5);
fill.castShadow = false;
scene.add(fill, fill.target);

/* ---------------- 世界容器 ---------------- */
const world = {
  terrain: null, water: null, sky: null, clouds: null, floors: null, birds: null,
  grass: null, flowers: null, reeds: null, trees: null, rocks: null, town: null, player: null,
};

/* ---------------- 载入流程 ---------------- */
const barFill = document.getElementById('barFill');
const loadTip = document.getElementById('loadTip');
const enterBtn = document.getElementById('enterBtn');
const loader = document.getElementById('loader');
const hud = document.getElementById('hud');

const steps = [
  ['隆起山川与草原…', () => {
    const t = createTerrain();
    world.terrain = t;
    scene.add(t.mesh);
    world.clouds = createClouds(LOW_Q ? 40 : 112);
    scene.add(world.clouds);
    world.skyComp = createSky();
    scene.add(world.skyComp.mesh);
  }],
  ['引入溪流与湖泊…', () => {
    const w = createWater(world.terrain.depthTexture);
    world.water = w;
    scene.add(w.mesh);
  }],
  ['铺开草浪与林木…', () => {
    // 三层草地：近处极密、中景草浪、远景稀疏（越远越模糊，边缘收进地面）
    const g = createGrassField(world.terrain.grid, LOW_Q ? 20000 : 62000, LOW_Q ? 26 : 23, { scaleMul: 0.86, tall: 0.98, seed: 11 });
    world.grass = g;
    scene.add(g.mesh);
    const gMid = createGrassField(world.terrain.grid, LOW_Q ? 12000 : 48000, LOW_Q ? 40 : 52, { scaleMul: 1.0, tall: 1.05, seed: 57 });
    world.grassMid = gMid;
    scene.add(gMid.mesh);
    const gFar = createGrassField(world.terrain.grid, LOW_Q ? 9000 : 30000, LOW_Q ? 60 : 104, { scaleMul: 1.05, tall: 1.2, seed: 91 });
    world.grassFar = gFar;
    scene.add(gFar.mesh);
    world.flowers = createFlowers(LOW_Q ? 900 : 2400);
    scene.add(world.flowers);
    world.reeds = createReeds(LOW_Q ? 700 : 1800);
    scene.add(world.reeds);
    world.trees = createTrees(LOW_Q ? 300 : 620);
    scene.add(world.trees);
    world.rocks = createRocks(LOW_Q ? 110 : 220);
    scene.add(world.rocks);
    world.stones = createShoreStones(LOW_Q ? 140 : 320);
    scene.add(world.stones);
  }],
  ['升起起始之城…', () => {
    world.town = createTown();
    scene.add(world.town);
    const sky = scene.getObjectByName('sky');
    world.sky = sky;
  }],
  ['踏勘日与月的遗迹…', () => {
    world.ruins = createRuins();
    scene.add(world.ruins.group);
  }],
  ['召唤冒险者…', () => {
    world.player = createPlayer();
    scene.add(world.player.root);
    scene.add(world.player.particles);
    if (world.town && world.town.userData.colliders) {
      world.player.setColliders(world.town.userData.colliders);
      camCtrl.setColliders(world.town.userData.colliders);
    }
    world.floors = createFloatingFloors();
    scene.add(world.floors);
    world.birds = createBirds(18);
    scene.add(world.birds);
    world.combat = createCombat({
      scene, player: world.player, camera,
      getYaw: () => camCtrl.yaw,
      terrain: world.terrain,
      grassList: [world.grass, world.grassMid, world.grassFar].filter(Boolean),
    });
    world.boss = createBosses({
      scene, player: world.player, camera, camCtrl, combat: world.combat,
    });
  }],
];

let stepIdx = 0;
function runStep() {
  if (stepIdx >= steps.length) { finishLoad(); return; }
  const [tip, fn] = steps[stepIdx];
  loadTip.textContent = tip;
  barFill.style.width = `${8 + (stepIdx / steps.length) * 88}%`;
  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        fn();
      } catch (err) {
        console.error('[world] step failed', err);
        loadTip.textContent = '构建失败：' + err.message;
        throw err;
      }
      stepIdx++;
      runStep();
    }, 16);
  });
}

/* ---------------- 子系统 ---------------- */
const camCtrl = createCameraController(camera);
const post = createPostFX(renderer);
post.resize(window.innerWidth, window.innerHeight);

let timeOfDay = null;
const clock = new THREE.Clock();

function finishLoad() {
  barFill.style.width = '100%';
  loadTip.textContent = '世界已就绪';

  timeOfDay = createTimeOfDay({
    sun, hemi, scene, fill,
    skyUniforms: world.skyComp.uniforms,
    waterUniforms: world.water.uniforms,
    post,
    lampMats: world.town.userData.lampMats,
    lampHalos: world.town.userData.lampHalos,
  });
  timeOfDay.setIndex(0, true);

  enterBtn.disabled = false;
  enterBtn.textContent = '进入世界';
  enterBtn.addEventListener('click', startGame, { once: true });
  if (AUTO_START) startGame();
  window.__game.ready = true;
  animate();
}

/* ---------------- 输入 ---------------- */
const keys = Object.create(null);
let jumpQueued = false;
let attackQueued = false;
let dashQueued = false;
let flyGustT = 0.2;
const castQueued = [];
let started = false;

/* 法术：按下开始蓄力，松开按蓄力时长提升威力 */
function startCharge(kind) {
  if (!world.combat || !started) return;
  world.combat.beginCharge(kind);
}
function endCharge(kind) {
  if (!world.combat) return;
  world.combat.releaseCharge(kind);
}
const ctrl = { x: 0, z: 0, jump: false, sprint: false };

/* ---------------- 提示 / 地名 ---------------- */
let toastT = 0;
function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('on');
  toastT = 2.6;
}
let zoneKey = '';
let zoneT = 0;
function showZone(z) {
  const el = document.getElementById('zonebanner');
  if (!el) return;
  el.querySelector('.zb-name').textContent = z.name;
  el.querySelector('.zb-sub').textContent = z.sub || '';
  el.classList.add('on');
  zoneT = 3.0;
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (e.code === 'Space') { if (!e.repeat) jumpQueued = true; e.preventDefault(); }
  if (k === 'p') document.getElementById('fps').classList.toggle('on');
  if (k === 'j') attackQueued = true;
  if (k === 'c' || k === 'control') { if (!e.repeat) dashQueued = true; }
  if (k === 'b' && world.boss) {
    if (world.boss.active) { world.boss.stop(); return; }
    const ruin = world.ruins ? world.ruins.nearRuin(world.player.state.pos.x, world.player.state.pos.z) : null;
    if (ruin) {
      if (ruin.cleared) { toast(`${ruin.name} 的守卫已经陨落`); return; }
      ruin.challenging = true;
      world.boss.start({ act: ruin.act, anchor: { x: ruin.x, z: ruin.z }, banner: ruin.banner });
    } else {
      toast('先走进「日之遗迹」或「月之遗迹」，才能接受守卫的挑战');
    }
  }
  if (k === 'q') startCharge('fire');
  if (k === 'e') startCharge('frost');
  if (k === 'r') startCharge('thunder');
  if (k === 'f') startCharge('wind');
  if (k === 't') startCharge('void');
  if (k === 'g') startCharge('earth');
  if (['1', '2', '3', '4'].includes(k) && timeOfDay) {
    const i = Number(k) - 1;
    timeOfDay.setIndex(i);
    document.querySelectorAll('.tod').forEach((b) => b.classList.toggle('active', Number(b.dataset.tod) === i));
  }
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    document.getElementById('hints')?.classList.add('off');
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  keys[k] = false;
  if (k === 'q') endCharge('fire');
  if (k === 'e') endCharge('frost');
  if (k === 'r') endCharge('thunder');
  if (k === 'f') endCharge('wind');
  if (k === 't') endCharge('void');
  if (k === 'g') endCharge('earth');
});
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

/* 鼠标左键：挥剑（拖拽仍可转视角） */
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) attackQueued = true;
  sfx.resume();
});

/* 技能栏：按住蓄力，松手施法（触屏/鼠标通用） */
document.querySelectorAll('.skill').forEach((el) => {
  const kind = el.dataset.skill;
  if (kind === 'attack') {
    el.addEventListener('pointerdown', () => { attackQueued = true; });
    return;
  }
  el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); startCharge(kind); });
  el.addEventListener('pointerup', () => endCharge(kind));
  el.addEventListener('pointercancel', () => endCharge(kind));
  el.addEventListener('pointerleave', () => endCharge(kind));
});

/* ---------------- 开始游戏 ---------------- */
function startGame() {
  if (started) return;
  started = true;
  loader.classList.add('off');
  hud.classList.remove('hidden');
  setTimeout(() => document.getElementById('hints').classList.add('off'), 9000);
  setTimeout(() => document.getElementById('lockHint').classList.add('off'), 4500);
  // 首次进入镜头由远拉近
  camCtrl.dist = 15;
  camCtrl.targetDist = 7.2;
  sfx.resume();
  sfx.startAmbient();
}

/* 时间按钮 */
document.querySelectorAll('.tod').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!timeOfDay) return;
    const i = Number(btn.dataset.tod);
    timeOfDay.setIndex(i);
    document.querySelectorAll('.tod').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

/* ---------------- 主循环 ---------------- */
let elapsed = 0;
let lastHud = 0;
let frames = 0, fpsTimer = 0, fpsVal = 0;

function animate() {
  requestAnimationFrame(animate);
  const raw = window.__gamePaused ? 0 : clock.getDelta();
  const dt = Math.min(0.05, raw);
  elapsed += dt;

  if (!world.player) { return; }

  // 键盘 → 控制向量
  let ix = 0, iz = 0;
  if (keys['w'] || keys['arrowup']) iz += 1;
  if (keys['s'] || keys['arrowdown']) iz -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  ctrl.x = ix; ctrl.z = iz;
  ctrl.sprint = !!(keys['shift']);
  ctrl.jump = jumpQueued;
  ctrl.jumpHold = !!keys[' '];
  jumpQueued = false;

  const p = world.player;
  const st = p.state;

  p.update(dt, camCtrl.yaw, ctrl);
  if (world.combat) {
    if (attackQueued) { world.combat.attack(); attackQueued = false; }
    while (castQueued.length) world.combat.cast(castQueued.shift());
    world.combat.update(dt);
    camCtrl.shake = Math.max(camCtrl.shake, world.combat.state.shake * 0.4);
  }
  if (world.boss) {
    if (dashQueued) {
      dashQueued = false;
      // 闪避方向：当前移动输入；没按方向键就朝镜头前方
      let dx = 0, dz = 0;
      if (ix || iz) {
        const s = Math.sin(camCtrl.yaw), c = Math.cos(camCtrl.yaw);
        dx = ix * c + iz * s; dz = -ix * s + iz * c;
      } else {
        dx = -Math.sin(camCtrl.yaw); dz = -Math.cos(camCtrl.yaw);
      }
      const n = Math.hypot(dx, dz) || 1;
      world.boss.tryDash(dx / n, dz / n);
    }
    world.boss.update(dt);
    // 死了就算挑战失败：守卫退回遗迹深处，别让 0 血的人还在场上被打
    if (world.boss.active && world.combat && world.combat.state.dead) world.boss.stop();
  }

  /* ---- 遗迹 / 关卡氛围 ---- */
  if (world.ruins) {
    world.ruins.update(dt);
    const sp = st.pos;
    const zone = world.ruins.zoneAt(sp.x, sp.z);
    if (zone.key !== zoneKey) { zoneKey = zone.key; showZone(zone); }
    const ruin = world.boss && !world.boss.active && st.onGround ? world.ruins.nearRuin(sp.x, sp.z) : null;
    const ch = document.getElementById('challenge');
    if (ch) {
      const on = !!ruin && !ruin.cleared;
      ch.classList.toggle('on', on);
      if (ruin) ch.querySelector('span').textContent = `接受「${ruin.name}」的挑战`;
    }
    // 挑战结算：赢了就把这座遗迹封印
    if (world.boss) {
      const r = world.boss.result;
      if (r === 'win' || r === 'abort') {
        const site = world.ruins.sites.find((s) => s.challenging);
        if (site) {
          site.challenging = false;
          if (r === 'win') { site.cleared = true; toast(`${site.name} · 守卫已陨落，封印解除`); }
        }
        world.boss.clearResult();
      }
    }
  }
  if (zoneT > 0) { zoneT -= dt; if (zoneT <= 0) document.getElementById('zonebanner')?.classList.remove('on'); }
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) document.getElementById('toast')?.classList.remove('on'); }
  // 王战取景：进入/退出挑战时镜头拉远抬高的过渡
  const ftWant = world.boss && world.boss.active ? 1 : 0;
  camCtrl.fightT = THREE.MathUtils.lerp(camCtrl.fightT || 0, ftWant, Math.min(1, dt * 4.6));
  const bAct = ftWant ? (world.boss.bosses.find((bb) => !bb.gone) || null) : null;
  if (bAct) {
    // 取景目标 = Boss 胸口（略低一点，人才能落在画面下方而不被裁掉）
    camCtrl.aim.set(bAct.pos.x, bAct.pos.y + 5.6 * (bAct.scl || 1), bAct.pos.z);
    camCtrl.aimW = THREE.MathUtils.lerp(camCtrl.aimW || 0, 1, Math.min(1, dt * 4.0));
    // 自动把镜头摆到"玩家背后、正对 Boss"的方位（拖拽时让位给玩家）
    if (!camCtrl.dragging) {
      const ux = st.pos.x - bAct.pos.x, uz = st.pos.z - bAct.pos.z;
      let dy = Math.atan2(ux, uz) - camCtrl.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      camCtrl.yaw += dy * Math.min(1, dt * 1.5);
    }
  } else {
    camCtrl.aimW = THREE.MathUtils.lerp(camCtrl.aimW || 0, 0, Math.min(1, dt * 2));
  }
  camCtrl.update(dt, st.pos, st.faceYaw, st);

  if (st.landPower > 0.35) camCtrl.shake = 0.12 * st.landPower;
  // 飞行：起飞啸声 + 巡航风切 + 镜头抬高
  if (st.flyEvent) { st.flyEvent = false; sfx.fly(); camCtrl.shake = Math.max(camCtrl.shake, 0.10); }
  if (st.flying) {
    flyGustT -= dt;
    if (flyGustT <= 0 && Math.hypot(st.vel.x, st.vel.z) > 8) { sfx.gust(); flyGustT = 0.55 + Math.random() * 0.5; }
  } else flyGustT = 0.2;

  // 太阳与阴影跟随
  const sunDir = timeOfDay ? timeOfDay.current() : null;
  const sunWorld = new THREE.Vector3(0, 1, 0);
  if (sunDir) {
    const dir = new THREE.Vector3(
      Math.cos(THREE.MathUtils.degToRad(sunDir.el)) * Math.sin(THREE.MathUtils.degToRad(sunDir.az)),
      Math.sin(THREE.MathUtils.degToRad(sunDir.el)),
      Math.cos(THREE.MathUtils.degToRad(sunDir.el)) * Math.cos(THREE.MathUtils.degToRad(sunDir.az))
    );
    sunWorld.copy(dir);
    sun.position.copy(st.pos).addScaledVector(dir, 150);
    sun.target.position.copy(st.pos);
    sun.target.updateMatrixWorld();
    if (fill) {
      fill.position.copy(st.pos).addScaledVector(dir, -120).setY(st.pos.y + 40);
      fill.target.position.copy(st.pos);
      fill.target.updateMatrixWorld();
    }
  }

  // 天空跟随相机
  const skyMesh = scene.getObjectByName('sky');
  if (skyMesh) skyMesh.position.copy(camera.position);

  // 夜里把曝光抬一点，星空下的草地不该黑成一片
  if (world.skyComp) {
    const stars = world.skyComp.uniforms.uStars.value;
    post.compMat.uniforms.uExposure.value = 1.0 + stars * 0.55;
  }

  if (world.water) {
    world.water.uniforms.uTime.value = elapsed;
    world.water.uniforms.uCamPos.value.copy(camera.position);
  }
  if (world.terrain && world.terrain.mesh.material.userData.uCloudT) {
    world.terrain.mesh.material.userData.uCloudT.value = elapsed * 0.02;
    if (world.terrain.mesh.material.userData.uHaze) {
      world.terrain.mesh.material.userData.uHaze.value.copy(scene.fog.color);
    }
  }
  if (world.trees && world.trees.userData.setSun) {
    world.trees.userData.setSun(sun.position.clone().normalize(), sun.color, sun.intensity);
    if (world.trees.userData.setLight) {
      const sd = sun.position.clone().normalize();
      world.trees.userData.setLight(sd, sun.color, sun.intensity, hemi.color, hemi.intensity * 0.55, scene.fog.color, scene.fog.density);
    }
    if (world.trees.userData.uTime) world.trees.userData.uTime.value = elapsed;
  }
  // 云团跟着天色走：夜里不应该是几块发灰的石头挂在天上
  if (world.clouds && world.skyComp) {
    const cu = world.skyComp.uniforms.uCloudColor.value;
    world.clouds.material.color.copy(cu);
    world.clouds.material.emissive.copy(cu).multiplyScalar(0.22);
  }
  if (world.grass) {
    world.grass.uTime.value = elapsed;
    world.grass.update(st.pos, LOW_Q ? 6000 : 14000);
    if (world.grass.setLight) {
      const sd = sun.position.clone().normalize();
      world.grass.setLight(sd, sun.color, sun.intensity, hemi.color, hemi.intensity * 0.55, scene.fog.color, scene.fog.density);
    }
  }
  if (world.grassMid) {
    world.grassMid.uTime.value = elapsed;
    world.grassMid.update(st.pos, LOW_Q ? 5000 : 12000);
    if (world.grassMid.setLight) {
      const sd = sun.position.clone().normalize();
      world.grassMid.setLight(sd, sun.color, sun.intensity, hemi.color, hemi.intensity * 0.55, scene.fog.color, scene.fog.density);
    }
  }
  if (world.grassFar) {
    world.grassFar.uTime.value = elapsed;
    world.grassFar.update(st.pos, LOW_Q ? 6000 : 12000);
    if (world.grassFar.setLight) {
      const sd = sun.position.clone().normalize();
      world.grassFar.setLight(sd, sun.color, sun.intensity, hemi.color, hemi.intensity * 0.55, scene.fog.color, scene.fog.density);
    }
  }
  if (world.town) world.town.userData.update(elapsed);
  if (world.floors) world.floors.userData.update(elapsed);
  if (world.birds) world.birds.userData.update(elapsed);
  if (timeOfDay) timeOfDay.update(dt);

  // HUD
  lastHud += dt;
  if (lastHud > 0.25) {
    lastHud = 0;
    const el = document.getElementById('pcoord');
    if (el) el.textContent = `X ${st.pos.x.toFixed(0)} · Z ${st.pos.z.toFixed(0)}`;
    const ps = document.getElementById('pstate');
    if (ps) {
      if (st.flying) {
        const alt = Math.max(0, st.pos.y - (st.groundY ?? st.pos.y));
        ps.textContent = `飞行 · 高度 ${alt.toFixed(0)}m`;
        ps.classList.add('flying');
      } else {
        ps.classList.remove('flying');
        ps.textContent = st.inWater ? (st.waterDepth > 1.25 ? '涉水' : '浅滩') : (!st.onGround ? '腾空' : '地面上');
      }
    }
    const flybar = document.getElementById('flybar');
    if (flybar) flybar.classList.toggle('on', !!st.flying);
  }
  frames++;
  fpsTimer += raw;
  if (fpsTimer > 0.5) {
    fpsVal = frames / fpsTimer;
    frames = 0; fpsTimer = 0;
    const fe = document.getElementById('fps');
    if (fe) fe.textContent = `${fpsVal.toFixed(0)} fps · ${renderer.info.render.calls} draw · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tri`;
  }

  post.render(scene, camera, dt, sunWorld);
}

/* ---------------- 尺寸 ---------------- */
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  post.resize(w, h, renderer.getPixelRatio());
});

/* ---------------- 自测接口 ---------------- */
window.__game = {
  ready: false,
  get state() { return world.player ? world.player.state : null; },
  get world() { return world; },
  get camera() { return camera; },
  get camCtrl() { return camCtrl; },
  get fps() { return fpsVal; },
  setTime: (i) => timeOfDay && timeOfDay.setIndex(i, true),
  teleport: (x, z) => {
    if (!world.player) return;
    const s = world.player.state;
    s.pos.set(x, heightAt(x, z) + 0.05, z);
    s.vy = 0; s.onGround = true; s.flying = false; s.jumps = 0;
  },
  renderer,
  scene,
  heightAt,
  WATER_LEVEL,
  TOWN,
  get combat() { return world.combat; },
  get boss() { return world.boss; },
  get ruins() { return world.ruins; },
};

/* 启动载入 */
runStep();


