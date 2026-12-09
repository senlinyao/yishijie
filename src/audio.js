// 全程序化音效：Web Audio 合成，不加载任何音频文件
let ctx = null;
let master = null;
let noiseBuf = null;
let ambient = null;
let muted = false;

function init() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.85;
  master.connect(ctx.destination);
  // 预生成 2 秒白噪声
  const len = Math.floor(ctx.sampleRate * 2);
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

function now() { return ctx ? ctx.currentTime : 0; }

// 无音频环境（如无头浏览器）下的空实现，保证调用链不崩
const NOOP_PARAM = {
  value: 0,
  setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
};
const NOOP_GAIN = { gain: NOOP_PARAM, frequency: NOOP_PARAM, connect() {}, disconnect() {} };

function noise(vol = 1, dur = 0.2, filter = null) {
  if (!ctx) return NOOP_GAIN;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  let node = src;
  let filt = null;
  if (filter) {
    const f = ctx.createBiquadFilter();
    f.type = filter.type || 'lowpass';
    f.frequency.value = filter.freq || 800;
    f.Q.value = filter.q || 1;
    node.connect(f);
    node = f;
    filt = f;
  }
  const g = ctx.createGain();
  g.gain.value = vol;
  node.connect(g);
  g.connect(master);
  src.start();
  src.stop(now() + dur);
  g._f = filt;
  return g;
}

function tone(freq, dur, type = 'sine', vol = 1, detune = 0) {
  if (!ctx) return { o: NOOP_GAIN, g: NOOP_GAIN };
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.detune.value = detune;
  const g = ctx.createGain();
  g.gain.value = vol;
  o.connect(g);
  g.connect(master);
  o.start();
  o.stop(now() + dur);
  return { o, g };
}

/* ---------------- 具体音效 ---------------- */
export const sfx = {
  resume() {
    init();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  },

  swing(heavy = false) {
    init(); if (!ctx) return;
    const g = noise(0.0, heavy ? 0.34 : 0.24, { type: 'bandpass', freq: 900, q: 2.2 });
    if (!g) return;
    const t = now();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(heavy ? 0.5 : 0.34, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.3 : 0.2));
  },

  hit(heavy = false) {
    init(); if (!ctx) return;
    const t = now();
    const g = noise(0.0, 0.18, { type: 'lowpass', freq: 460 });
    g.gain.setValueAtTime(heavy ? 0.7 : 0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    const p = tone(heavy ? 92 : 130, 0.14, 'triangle', 0.25);
    if (!p) return;
    p.o.frequency.setValueAtTime(heavy ? 120 : 170, t);
    p.g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
  },

  fire() {
    init(); if (!ctx) return;
    const t = now();
    const g = noise(0.0, 0.6, { type: 'bandpass', freq: 700, q: 1.1 });
    g.gain.setValueAtTime(0.05, t);
    g.gain.linearRampToValueAtTime(0.4, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.02, t + 0.6);
    const o = tone(220, 0.5, 'sawtooth', 0.06);
    o.o.frequency.exponentialRampToValueAtTime(90, t + 0.5);
  },

  boom() {
    init(); if (!ctx) return;
    const t = now();
    const g = noise(0.0, 0.5, { type: 'lowpass', freq: 900 });
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    const o = tone(70, 0.4, 'sine', 0.35);
    o.o.frequency.exponentialRampToValueAtTime(36, t + 0.4);
  },

  ice() {
    init(); if (!ctx) return;
    const t = now();
    for (let i = 0; i < 7; i++) {
      const o = tone(1400 + Math.random() * 2200, 0.09, 'triangle', 0.14);
      o.o.frequency.setValueAtTime(3200 + Math.random() * 2400, t + i * 0.03);
      o.o.frequency.exponentialRampToValueAtTime(900, t + i * 0.03 + 0.09);
      o.g.gain.setValueAtTime(0.16, t + i * 0.03);
      o.g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.03 + 0.1);
    }
    noise(0.28, 0.35, { type: 'highpass', freq: 1800 });
  },

  // 起飞：上升的气流啸声
  fly() {
    init(); if (!ctx) return;
    const t = now();
    const g = noise(0.0, 1.0, { type: 'bandpass', freq: 420, q: 1.5 });
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.40, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.02, t + 0.95);
    if (g._f) {
      g._f.frequency.setValueAtTime(360, t);
      g._f.frequency.exponentialRampToValueAtTime(1500, t + 0.55);
    }
    const o = tone(150, 0.8, 'sine', 0.05);
    o.o.frequency.exponentialRampToValueAtTime(320, t + 0.55);
  },

  // 风掠过：飞行巡航时的短促风切
  gust() {
    init(); if (!ctx) return;
    const t = now();
    const f = 900 + Math.random() * 900;
    const g = noise(0.0, 0.45, { type: 'bandpass', freq: f, q: 2.6 });
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.004, t + 0.42);
    if (g._f) {
      g._f.frequency.setValueAtTime(f, t);
      g._f.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.4);
    }
  },

  thunder() {
    init(); if (!ctx) return;
    const t = now();
    const g = noise(0.0, 1.1, { type: 'lowpass', freq: 1200 });
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    const o = tone(58, 0.8, 'sine', 0.3);
    o.o.frequency.exponentialRampToValueAtTime(30, t + 0.7);
  },

  wind() {
    init(); if (!ctx) return;
    const t = now();
    const g = noise(0.0, 0.5, { type: 'bandpass', freq: 520, q: 0.9 });
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.4, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.01, t + 0.5);
  },

  hurt() {
    init(); if (!ctx) return;
    const t = now();
    noise(0.3, 0.2, { type: 'lowpass', freq: 700 });
    const o = tone(160, 0.18, 'sawtooth', 0.12);
    o.o.frequency.exponentialRampToValueAtTime(90, t + 0.15);
  },

  step(water = false) {
    init(); if (!ctx) return;
    const g = noise(water ? 0.16 : 0.09, water ? 0.24 : 0.12,
      water ? { type: 'bandpass', freq: 700, q: 1.4 } : { type: 'lowpass', freq: 320 });
    if (!g) return;
  },

  coin() {
    init(); if (!ctx) return;
    const t = now();
    const o = tone(880, 0.22, 'sine', 0.1);
    o.o.frequency.setValueAtTime(980, t);
    o.o.frequency.exponentialRampToValueAtTime(1480, t + 0.12);
    const o2 = tone(1480, 0.16, 'sine', 0.07);
    o2.o.frequency.setValueAtTime(1480, t + 0.1);
  },

  defeat() {
    init(); if (!ctx) return;
    const t = now();
    noise(0.4, 0.4, { type: 'lowpass', freq: 500 });
    const o = tone(300, 0.5, 'triangle', 0.1);
    o.o.frequency.exponentialRampToValueAtTime(80, t + 0.5);
  },

  /* 环境：风声 + 偶尔鸟鸣 */
  startAmbient() {
    init(); if (!ctx || ambient) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 480; f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0.055;
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
    ambient = { src, g, f };
    // 风势起伏
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.03;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    lfo.start();
    ambient.lfo = lfo;

    // 鸟鸣
    ambient.birdTimer = setInterval(() => {
      if (!ctx || muted || ctx.state !== 'running') return;
      if (Math.random() > 0.45) return;
      const t = now();
      const base = 1600 + Math.random() * 1200;
      for (let i = 0; i < 3; i++) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        const gg = ctx.createGain();
        o.frequency.setValueAtTime(base, t + i * 0.14);
        o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), t + i * 0.14 + 0.07);
        gg.gain.setValueAtTime(0.0, t + i * 0.14);
        gg.gain.linearRampToValueAtTime(0.02, t + i * 0.14 + 0.02);
        gg.gain.exponentialRampToValueAtTime(0.0005, t + i * 0.14 + 0.11);
        o.connect(gg); gg.connect(master);
        o.start(t + i * 0.14); o.stop(t + i * 0.14 + 0.12);
      }
    }, 9000);
  },

  setMuted(v) {
    muted = v;
    if (master) master.gain.value = v ? 0 : 0.85;
  },
};
