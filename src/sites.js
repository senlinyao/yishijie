// 世界地标常量（遗迹位置等）：ruins / vegetation 共用，避免循环引用
export const RUIN_SITES = [
  { id: 'sun', name: '日之遗迹', sub: 'THE SUNKEN COURT', x: 180, z: 240, r: 17, act: 0, color: 0xff9a3c, lamp: 0xffb066, banner: '第 一 幕 · 行 走 的 太 阳' },
  { id: 'moon', name: '月之遗迹', sub: 'THE HOLLOW RING', x: 80, z: 0, r: 17, act: 1, color: 0x9fb0e8, lamp: 0x8aa4ff, banner: '第 二 幕 · 吞 光 之 月' },
];

// 这个点是不是落在某座遗迹的石面上（含一点外扩），用来禁止植树/草/石
export function inRuin(x, z, pad = 0) {
  for (const s of RUIN_SITES) {
    if (Math.hypot(x - s.x, z - s.z) < s.r * 1.34 + pad) return true;
  }
  return false;
}
