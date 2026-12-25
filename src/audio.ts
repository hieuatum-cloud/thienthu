/** Toàn bộ âm thanh được tổng hợp tại chỗ, không tải tệp nào. */
let ac: AudioContext | null = null, out: GainNode, verb: ConvolverNode, noiseBuf: AudioBuffer;
let muted = false;
try { muted = localStorage.getItem('thienthu:cam') === '1'; } catch { /* bỏ qua */ }
let drone: { g: GainNode; f: BiquadFilterNode } | null = null;

export function wake() {
  if (!ac) {
    const C = window.AudioContext ?? (window as any).webkitAudioContext; if (!C) return;
    ac = new C(); out = ac.createGain(); out.gain.value = muted ? 0 : 0.8;
    const cp = ac.createDynamicsCompressor(); out.connect(cp).connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ir = ac.createBuffer(2, ac.sampleRate * 2.4, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const q = ir.getChannelData(c); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * (1 - i / q.length) ** 3.2; }
    verb = ac.createConvolver(); verb.buffer = ir; const w = ac.createGain(); w.gain.value = 0.32; verb.connect(w).connect(out);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
}
export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; if (ac) out.gain.setTargetAtTime(m ? 0 : 0.8, ac.currentTime, 0.05); try { localStorage.setItem('thienthu:cam', m ? '1' : '0'); } catch { /* bỏ qua */ } }

function env(v: number, a: number, d: number, at = 0) {
  const g = ac!.createGain(), t = ac!.currentTime + at;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(out); g.connect(verb); return g;
}
function osc(type: OscillatorType, f: number, v: number, a: number, d: number, at = 0, f2 = f) {
  const o = ac!.createOscillator(), t = ac!.currentTime + at; o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  o.connect(env(v, a, d, at)); o.start(t); o.stop(t + a + d + 0.05);
}
function noise(type: BiquadFilterType, f: number, q: number, v: number, a: number, d: number, at = 0, f2 = f) {
  const s = ac!.createBufferSource(), b = ac!.createBiquadFilter(), t = ac!.currentTime + at; s.buffer = noiseBuf; s.loop = true;
  b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t); if (f2 !== f) b.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  s.connect(b).connect(env(v, a, d, at)); s.start(t, Math.random()); s.stop(t + a + d + 0.05);
}
const SCALE = [0, 2, 5, 7, 9, 12, 14, 17];
const pluck = (n: number, v = 0.16, at = 0) => { const f = 293.7 * 2 ** (SCALE[n % 8] / 12); osc('triangle', f, v, 0.004, 0.9, at, f * 0.995); osc('sine', f * 2.01, v * 0.35, 0.003, 0.4, at); };
const drumHit = (v = 0.6, f = 92, at = 0) => { osc('sine', f, v, 0.004, 0.7, at, f * 0.55); osc('sine', f * 2.7, v * 0.25, 0.002, 1.3, at); osc('sine', f * 4.1, v * 0.12, 0.002, 1.8, at); noise('lowpass', 900, 1, v * 0.4, 0.002, 0.09, at); };
const stone = (v = 0.3, d = 0.7) => { noise('lowpass', 260, 2, v, 0.04, d, 0, 110); noise('bandpass', 1100, 3, v * 0.18, 0.02, d * 0.7); };

const S: Record<string, () => void> = {
  tap: () => pluck(0, 0.07),
  build: () => { drumHit(0.22, 150); pluck(3, 0.1, 0.05); },
  deny: () => osc('square', 130, 0.05, 0.005, 0.14, 0, 95),
  arm: () => stone(0.16, 0.5),
  rift: () => { noise('bandpass', 2400, 8, 0.1, 0.15, 1, 0, 500); stone(0.12, 1.2); },
  dig: () => { for (let i = 0; i < 3; i++) noise('bandpass', 700 + i * 120, 4, 0.16, 0.01, 0.12, i * 0.24); },
  erase: () => { drumHit(0.55, 70); noise('highpass', 900, 0.8, 0.13, 0.3, 1.7, 0, 5200); [7, 5, 3, 1].forEach((n, i) => pluck(n, 0.1, 0.12 + i * 0.09)); },
  restore: () => { noise('highpass', 5000, 0.8, 0.09, 0.4, 0.9, 0, 700); [1, 3, 4].forEach((n, i) => pluck(n, 0.08, i * 0.1)); },
  down: () => { osc('sawtooth', 190, 0.13, 0.005, 0.6, 0, 48); drumHit(0.6, 60, 0.05); stone(0.35, 0.9); },
  crumble: () => { stone(0.4, 0.6); noise('bandpass', 420, 1.2, 0.3, 0.004, 0.3); },
  creak: () => osc('sawtooth', 320, 0.05, 0.02, 0.2, 0, 210),
  hiss: () => noise('highpass', 4200, 1, 0.15, 0.08, 0.8),
  splash: () => { noise('bandpass', 1400, 1, 0.26, 0.01, 0.4, 0, 380); },
  douse: () => noise('highpass', 2600, 0.7, 0.2, 0.01, 0.6, 0, 6500),
  torch: () => { noise('bandpass', 480, 0.8, 0.24, 0.04, 0.4, 0, 1500); },
  bank: () => { drumHit(0.6, 98); [0, 2, 3, 5, 7].forEach((n, i) => pluck(n, 0.15, i * 0.08)); },
  read: () => { pluck(4, 0.1); pluck(6, 0.1, 0.13); },
  glass: () => { [7, 6, 5, 3, 2, 0].forEach((n, i) => pluck(n, 0.09, i * 0.05)); noise('highpass', 600, 0.6, 0.08, 0.6, 1.6, 0, 6000); },
  go: () => { drumHit(0.75, 82); drumHit(0.5, 82, 0.22); stone(0.4, 1.6); },
  last: () => { for (let i = 0; i < 5; i++) drumHit(0.6, 70, i * 0.2); stone(0.5, 2.6); },
  end: () => { drumHit(0.8, 65); drumHit(0.4, 98, 0.4); },
  tick: () => pluck(2, 0.12),
  win: () => [0, 2, 3, 5, 4, 5, 7].forEach((n, i) => pluck(n, 0.17, i * 0.13)),
  step: () => noise('lowpass', 520, 1, 0.045, 0.004, 0.06),
};
export function play(k: string) { if (ac && ac.state === 'running' && !muted) S[k]?.(); }

/** Nền trầm: ấm ở thời Vua, hun hút ở thời sau; càng về cuối càng căng. */
export function mood(level: number, cold: boolean) {
  if (!ac) return;
  if (!drone) {
    const g = ac.createGain(); g.gain.value = 0; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    for (const q of [55, 82.4, 110.3]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = q; o.detune.value = Math.random() * 9; o.connect(f); o.start(); }
    const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const ng = ac.createGain(); ng.gain.value = 0.35; n.connect(ng).connect(f); n.start();
    f.connect(g).connect(out); drone = { g, f };
  }
  drone.g.gain.setTargetAtTime(0.05 * level, ac.currentTime, 0.8);
  drone.f.frequency.setTargetAtTime(cold ? 170 + level * 60 : 260 + level * 60, ac.currentTime, 0.8);
}
export const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* bỏ qua */ } };
