// Mosslight Hollow — tiny WebAudio synth. Every sound is generated here, no audio files.
// Day ambience is soft birdsong chirps; night ambience is crickets. Effects cover chopping,
// mining, picking, eating, building, combat and the campfire crackle.
let ctx = null;
let master = null;
let muted = false;
let ambienceTimer = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

function tone(freq, dur, type, vol, slideTo) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain); gain.connect(master);
  osc.start(t); osc.stop(t + dur + 0.02);
}

function noise(dur, vol, filterFreq) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(filter); filter.connect(gain); gain.connect(master);
  src.start(t);
}

export const sfx = {
  chop() { noise(0.09, 0.5, 900); tone(120, 0.08, 'triangle', 0.25, 60); },
  mine() { tone(420, 0.07, 'square', 0.12, 180); noise(0.05, 0.2, 3000); },
  pick() { tone(660, 0.09, 'sine', 0.22, 990); },
  eat() { noise(0.12, 0.3, 600); tone(220, 0.1, 'sine', 0.15, 180); },
  build() { tone(180, 0.12, 'triangle', 0.3, 90); noise(0.08, 0.3, 1200); },
  craft() { tone(520, 0.1, 'triangle', 0.2, 780); tone(780, 0.14, 'triangle', 0.15, 1040); },
  swing() { noise(0.07, 0.15, 2500); },
  hit() { tone(160, 0.1, 'sawtooth', 0.2, 70); noise(0.06, 0.25, 1500); },
  hurt() { tone(300, 0.18, 'sawtooth', 0.25, 120); },
  wolfDie() { tone(500, 0.35, 'sawtooth', 0.18, 80); },
  growl() { tone(85, 0.4, 'sawtooth', 0.16, 60); },
  dawn() { tone(392, 0.3, 'sine', 0.15); tone(523, 0.4, 'sine', 0.12); },
  dusk() { tone(330, 0.3, 'sine', 0.12, 262); },
  denied() { tone(140, 0.12, 'square', 0.12, 110); },
};

// Called every frame with the phase of day: schedules sparse birdsong by day,
// crickets by night, and fire crackle while a campfire burns nearby.
export function updateAmbience(dt, isNight, nearFire) {
  if (!ctx || muted) return;
  ambienceTimer -= dt;
  if (ambienceTimer > 0) return;
  ambienceTimer = 0.4 + Math.random() * 1.6;
  if (nearFire && Math.random() < 0.6) { noise(0.05, 0.06, 2000); return; }
  if (!isNight) {
    const base = 2200 + Math.random() * 1200;
    tone(base, 0.09, 'sine', 0.05, base * 1.3);
    if (Math.random() < 0.5) setTimeout(() => tone(base * 1.1, 0.07, 'sine', 0.04, base * 0.9), 140);
  } else {
    tone(4200 + Math.random() * 600, 0.05, 'sine', 0.03);
    tone(4600 + Math.random() * 600, 0.05, 'sine', 0.025);
  }
}
