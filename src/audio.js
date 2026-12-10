// ============ 程序化音效系统 ============
// 全部用 Web Audio 实时合成，不依赖任何外部音频文件。
import { generateSound } from "./reference/combat-source.js";
const referenceBuffers = new Map();
let referenceShot = 0,
  reloadSounds = [];
let ctx = null;
let master = null;
let muted = false;
let noiseBuf = null;
let ambientNodes = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);
  // 预生成噪声缓冲（1 秒白噪声，循环用于爆炸/风声）
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

// 用户首次交互时调用（浏览器自动播放策略）
export function unlockAudio() {
  const c = ensure();
  if (c && c.state === "suspended") c.resume();
}

function playReference(name, gain = 1, delay = 0, variant = 0) {
  const c = ensure();
  if (!c || muted) return null;
  const key = name + ":" + variant;
  let buffer = referenceBuffers.get(key);
  if (!buffer) {
    const pcm = generateSound(name, variant, 32000);
    buffer = c.createBuffer(pcm.ch.length, pcm.ch[0].length, pcm.sr);
    pcm.ch.forEach((channel, i) => buffer.copyToChannel(channel, i));
    referenceBuffers.set(key, buffer);
  }
  const source = c.createBufferSource(),
    volume = c.createGain();
  source.buffer = buffer;
  volume.gain.value = gain;
  source.connect(volume);
  volume.connect(master);
  source.onended = () => {
    source.disconnect();
    volume.disconnect();
  };
  source.start(c.currentTime + delay);
  return source;
}
export function cancelReloadSounds() {
  for (const source of reloadSounds)
    try {
      source.stop();
    } catch {}
  reloadSounds = [];
}
export function sfxReload(duration = 1.5) {
  cancelReloadSounds();
  const scale = duration / 2.02;
  for (const [name, time] of [
    ["reload_magout", 0.47],
    ["reload_magin", 1.345],
    ["reload_bolt", 1.7],
  ]) {
    const source = playReference(name, 0.65, time * scale);
    if (source) reloadSounds.push(source);
  }
}

export function setMuted(v) {
  muted = !!v;
  if (master)
    master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx.currentTime, 0.02);
  return muted;
}
export function isMuted() {
  return muted;
}
export function toggleMute() {
  return setMuted(!muted);
}

function now() {
  return ctx.currentTime;
}

// 单个振荡器音符
function tone({
  freq = 440,
  to = null,
  type = "sine",
  dur = 0.15,
  vol = 0.2,
  delay = 0,
  attack = 0.005,
}) {
  if (!ensure() || muted) return;
  const t = now() + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

// 噪声爆裂（带低通扫频，用于爆炸/枪声）
function noise({
  dur = 0.3,
  vol = 0.3,
  cutoff = 1800,
  toCutoff = 200,
  delay = 0,
  type = "lowpass",
}) {
  if (!ensure() || muted) return;
  const t = now() + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = type;
  filt.frequency.setValueAtTime(cutoff, t);
  filt.frequency.exponentialRampToValueAtTime(Math.max(40, toCutoff), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filt);
  filt.connect(g);
  g.connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

// ---- 具体音效 ----
let lastShot = 0;
export function sfxShoot(type) {
  if (!ensure() || muted) return;
  const t = now();
  // 机枪限流，避免密集射击爆音
  if (type === "gun") {
    if (t - lastShot < 0.055) return;
    lastShot = t;
    playReference("rifle_shot", 0.75, 0, referenceShot++ % 4);
    playReference("rifle_tail_out", 0.25, 0, referenceShot % 2);
  } else if (type === "cannon") {
    noise({ dur: 0.45, vol: 0.4, cutoff: 1200, toCutoff: 90 });
    tone({ freq: 110, to: 38, type: "sine", dur: 0.4, vol: 0.4 });
  } else if (type === "frost") {
    tone({ freq: 880, to: 340, type: "triangle", dur: 0.22, vol: 0.12 });
    tone({
      freq: 1320,
      to: 520,
      type: "sine",
      dur: 0.16,
      vol: 0.06,
      delay: 0.02,
    });
  } else if (type === "tesla") {
    noise({
      dur: 0.18,
      vol: 0.2,
      cutoff: 5200,
      toCutoff: 1400,
      type: "bandpass",
    });
    tone({ freq: 1600, to: 300, type: "sawtooth", dur: 0.16, vol: 0.1 });
  }
}

export function sfxExplosion(big = false) {
  noise({
    dur: big ? 0.75 : 0.42,
    vol: big ? 0.5 : 0.32,
    cutoff: big ? 900 : 1400,
    toCutoff: 60,
  });
  tone({
    freq: big ? 90 : 130,
    to: 30,
    type: "sine",
    dur: big ? 0.7 : 0.4,
    vol: big ? 0.5 : 0.32,
  });
}

let lastKill = 0;
export function sfxKill() {
  if (!ensure() || muted) return;
  const t = now();
  if (t - lastKill < 0.045) return;
  lastKill = t;
  tone({ freq: 520, to: 180, type: "triangle", dur: 0.1, vol: 0.09 });
}

export function sfxCombo(mult) {
  const base = 440 * Math.pow(1.06, Math.min(12, mult));
  tone({ freq: base, to: base * 1.5, type: "sine", dur: 0.12, vol: 0.12 });
  tone({
    freq: base * 1.5,
    to: base * 2,
    type: "sine",
    dur: 0.14,
    vol: 0.08,
    delay: 0.05,
  });
}

export function sfxBuild() {
  tone({ freq: 320, to: 480, type: "triangle", dur: 0.12, vol: 0.16 });
  tone({ freq: 480, to: 720, type: "sine", dur: 0.14, vol: 0.1, delay: 0.08 });
}

export function sfxUpgrade() {
  [523, 659, 784, 1047].forEach((f, i) =>
    tone({
      freq: f,
      to: f * 1.02,
      type: "sine",
      dur: 0.2,
      vol: 0.12,
      delay: i * 0.07,
    }),
  );
}

export function sfxLevelUp() {
  [392, 523, 659, 784, 1047].forEach((f, i) =>
    tone({ freq: f, type: "triangle", dur: 0.35, vol: 0.13, delay: i * 0.09 }),
  );
}

export function sfxFreeze() {
  noise({ dur: 0.9, vol: 0.2, cutoff: 6000, toCutoff: 500, type: "highpass" });
  tone({ freq: 1200, to: 300, type: "sine", dur: 0.8, vol: 0.12 });
}

export function sfxRepair() {
  [330, 440, 550].forEach((f, i) =>
    tone({
      freq: f,
      to: f * 1.3,
      type: "sine",
      dur: 0.3,
      vol: 0.12,
      delay: i * 0.1,
    }),
  );
}

export function sfxAirstrike() {
  tone({ freq: 700, to: 120, type: "sawtooth", dur: 0.7, vol: 0.14 });
  noise({ dur: 0.9, vol: 0.14, cutoff: 900, toCutoff: 200, delay: 0.55 });
}

export function sfxWave(boss = false) {
  if (boss) {
    tone({ freq: 140, to: 70, type: "sawtooth", dur: 1.2, vol: 0.24 });
    tone({
      freq: 210,
      to: 105,
      type: "square",
      dur: 1.0,
      vol: 0.12,
      delay: 0.1,
    });
    noise({ dur: 1.3, vol: 0.16, cutoff: 500, toCutoff: 100 });
  } else {
    tone({ freq: 330, to: 440, type: "triangle", dur: 0.3, vol: 0.16 });
    tone({
      freq: 440,
      to: 550,
      type: "triangle",
      dur: 0.35,
      vol: 0.13,
      delay: 0.16,
    });
  }
}

export function sfxBaseHit() {
  tone({ freq: 150, to: 55, type: "square", dur: 0.3, vol: 0.28 });
  noise({ dur: 0.25, vol: 0.18, cutoff: 800, toCutoff: 120 });
}

export function sfxClick() {
  tone({ freq: 660, to: 880, type: "sine", dur: 0.07, vol: 0.09 });
}

// ---- 背景氛围（低频 drone + 心跳）----
export function startAmbient(bloodMoon = false) {
  if (!ensure() || ambientNodes) return;
  const t = now();
  const g = ctx.createGain();
  g.gain.value = 0.0001;
  g.gain.setTargetAtTime(bloodMoon ? 0.075 : 0.045, t, 1.2);
  g.connect(master);
  const nodes = [g];
  // 两个略微失谐的低频振荡器营造压抑感
  [55, 55.6, 82.5].forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = i === 2 ? "triangle" : "sine";
    o.frequency.value = f;
    const og = ctx.createGain();
    og.gain.value = i === 2 ? 0.25 : 0.5;
    o.connect(og);
    og.connect(g);
    o.start(t);
    nodes.push(o, og);
  });
  ambientNodes = nodes;
}

export function setAmbientBloodMoon(on) {
  if (!ctx || !ambientNodes) return;
  ambientNodes[0].gain.setTargetAtTime(on ? 0.085 : 0.045, now(), 1.5);
}

export function stopAmbient() {
  if (!ambientNodes) return;
  const g = ambientNodes[0];
  g.gain.setTargetAtTime(0.0001, now(), 0.4);
  const nodes = ambientNodes;
  ambientNodes = null;
  setTimeout(() => {
    nodes.forEach((n) => {
      try {
        n.stop && n.stop();
      } catch {}
    });
  }, 1200);
}
