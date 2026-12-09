// 第三人称相机：拖拽环视 · 滚轮远近 · 地形避让
import * as THREE from '../vendor/three.module.js';
import { heightAt, WATER_LEVEL } from './terrain.js';

export function createCameraController(camera) {
  const ctrl = {
    yaw: Math.PI * 0.86,
    pitch: 0.30,
    dist: 7.2,
    targetDist: 7.2,
    dragging: false,
    lastX: 0, lastY: 0,
    pitchFly: 0,
    focus: new THREE.Vector3(),
    smooth: new THREE.Vector3(),
    init: false,
    shake: 0,
    focusOff: 0,       // 调试/剧情用：临时抬高视线焦点
    fightT: 0,         // 0→1 王战取景：拉远 + 抬高，镜头越过遗迹柱顶
    aim: new THREE.Vector3(),  // 王战看的目标（Boss 躯干）
    aimW: 0,           // 0→1 往 aim 挪的权重
  };

  const canvas = document.querySelector('#view');

  function onDown(e) {
    ctrl.dragging = true;
    ctrl.lastX = e.clientX;
    ctrl.lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  }
  function onMove(e) {
    if (!ctrl.dragging) return;
    const dx = e.clientX - ctrl.lastX;
    const dy = e.clientY - ctrl.lastY;
    ctrl.lastX = e.clientX;
    ctrl.lastY = e.clientY;
    ctrl.yaw -= dx * 0.0042;
    ctrl.pitch = THREE.MathUtils.clamp(ctrl.pitch + dy * 0.0032, -0.25, 1.18);
  }
  function onUp(e) {
    ctrl.dragging = false;
    canvas.releasePointerCapture?.(e.pointerId);
  }
  function onWheel(e) {
    e.preventDefault();
    ctrl.targetDist = THREE.MathUtils.clamp(ctrl.targetDist + e.deltaY * 0.006, 3.0, 26);
  }

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const lookAt = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const base = new THREE.Vector3();

  /* 地形避让：把镜头抬到沿途地形最高点之上（地形是高度场，抬高一定不会再穿）
     建筑避让：从角色到镜头连一条线，撞到房子就把镜头拉到撞点前 */
  let colliders = [];
  function setColliders(list) { colliders = list || []; }
  const probe = new THREE.Vector3();
  function terrainClearY(from, to) {
    let need = -1e9;
    for (let i = 1; i <= 10; i++) {
      probe.lerpVectors(from, to, i / 10);
      const th = Math.max(heightAt(probe.x, probe.z) + 0.95, WATER_LEVEL + 0.55);
      if (th > need) need = th;
    }
    return need;
  }
  function clearT(from, to) {
    const N = 12;
    for (let i = 1; i <= N; i++) {
      const t = i / N;
      probe.lerpVectors(from, to, t);
      for (const c of colliders) {
        if (c.y0 !== undefined && probe.y > c.y0 + (c.hgt ?? 99) + 0.15) continue;
        if (c.circle) {
          const dx = probe.x - c.x, dz = probe.z - c.z;
          const r = c.r + 0.42;
          if (dx * dx + dz * dz < r * r) return Math.max(0.10, (i - 1) / N);
        } else {
          const dx = probe.x - c.x, dz = probe.z - c.z;
          const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
          const lx = dx * cs - dz * sn;
          const lz = dx * sn + dz * cs;
          if (Math.abs(lx) < c.hw + 0.42 && Math.abs(lz) < c.hd + 0.42) return Math.max(0.10, (i - 1) / N);
        }
      }
    }
    return 1;
  }

  function update(dt, playerPos, playerYaw, st) {
    const flying = !!(st && st.flying);
    // 王战取景：镜头轨道中心向 Boss 躯干偏移，同时拉远，人和 Boss 才能同框
    const ft = ctrl.fightT || 0;
    const aw = (ctrl.aimW || 0) * ft;
    const wantDist = THREE.MathUtils.lerp(ctrl.targetDist, Math.max(ctrl.targetDist, 26), aw);
    ctrl.dist = THREE.MathUtils.lerp(ctrl.dist, wantDist, Math.min(1, dt * 7));

    const focusY = playerPos.y + (flying ? 1.05 : 1.35) + (ctrl.focusOff || 0);
    if (!ctrl.init) {
      ctrl.smooth.set(playerPos.x, focusY, playerPos.z);
      ctrl.init = true;
    }
    ctrl.smooth.x = THREE.MathUtils.lerp(ctrl.smooth.x, playerPos.x, Math.min(1, dt * 8));
    ctrl.smooth.z = THREE.MathUtils.lerp(ctrl.smooth.z, playerPos.z, Math.min(1, dt * 8));
    ctrl.smooth.y = THREE.MathUtils.lerp(ctrl.smooth.y, focusY, Math.min(1, dt * 5));

    // 轨道中心：平时就是角色，打起来时往 Boss 躯干挪 0.62（人落在画面下方 1/4）
    base.copy(ctrl.smooth);
    if (aw > 0 && ctrl.aim) base.lerp(ctrl.aim, 0.62 * aw);

    // 飞行时镜头自动抬高俯角，从上方看滑翔姿态
    ctrl.pitchFly = THREE.MathUtils.lerp(ctrl.pitchFly, flying ? 0.26 : 0, Math.min(1, dt * 3.4));
    const pitchBase = THREE.MathUtils.clamp(ctrl.pitch + ctrl.pitchFly, -0.25, 1.18);

    // 地形避让：先用当前俯角摆机位；如果压在坡地下面，就抬高俯角重摆（最多 3 次），
    // 这样镜头是"翻过坡往下看"，而不是贴着坡面平移把角色挤成一条缝
    let pitchUse = pitchBase;
    for (let k = 0; k < 3; k++) {
      const cp = Math.cos(pitchUse), sp = Math.sin(pitchUse);
      desired.set(
        base.x + Math.sin(ctrl.yaw) * cp * ctrl.dist,
        base.y + sp * ctrl.dist,
        base.z + Math.cos(ctrl.yaw) * cp * ctrl.dist
      );
      const needY = terrainClearY(base, desired);
      if (desired.y >= needY) break;
      // 还差多少，就再多抬多少，一次补足
      const gap = needY - desired.y;
      const add = Math.atan2(sp * ctrl.dist + gap, cp * ctrl.dist) - pitchUse;
      pitchUse = Math.min(1.18, pitchUse + Math.max(0.10, add));
    }
    const needY2 = terrainClearY(base, desired);
    if (desired.y < needY2) desired.y = needY2;

    // 建筑避让：挡住就缩短镜头距离，但留出最小 2.6m，别怼进角色身体
    // 王战取景时镜头已经在遗迹柱顶之上，不再缩，否则会被祭坛/柱子挤到脸上
    const ct = aw > 0.55 ? 1 : clearT(base, desired);
    if (ct < 1) {
      const keep = desired.clone();
      desired.lerpVectors(base, desired, ct);
      const dx = desired.x - base.x, dz = desired.z - base.z;
      const flat = Math.hypot(dx, dz);
      if (flat < 2.6) {
        const k = 2.6 / (flat || 1);
        desired.x = base.x + dx * k;
        desired.z = base.z + dz * k;
      }
      // 缩到很近时再抬一点，俯视角色，避免只看到后脑勺
      const extraY = Math.max(0, (1 - ct) * 2.2);
      desired.y = Math.max(desired.y, base.y + extraY);
      ctrl.dist = Math.min(ctrl.dist, Math.max(2.6, keep.distanceTo(base)));
    }

    camera.position.lerp(desired, Math.min(1, dt * 9));

    // 抖动（落地/落地冲击）
    if (ctrl.shake > 0) {
      const s = ctrl.shake;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      ctrl.shake *= Math.max(0, 1 - dt * 8);
    }

    lookAt.set(base.x, base.y + 0.15, base.z);
    camera.lookAt(lookAt);

    ctrl.focus.copy(ctrl.smooth);
  }

  ctrl.update = update;
  ctrl.setColliders = setColliders;

  return ctrl;
}




