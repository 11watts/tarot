// Lightweight sound effects synthesized with the Web Audio API — no audio
// files to bundle or license. A "flip" is a short filtered noise burst; a
// "shuffle" is a rapid riffle of those bursts. Both are triggered by user
// clicks, which satisfies the browser autoplay gesture requirement.

let ctx: AudioContext | null = null;

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC =
      window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// Mute preference, kept here as a tiny external store so React can read it
// with useSyncExternalStore (handles SSR and persistence cleanly).
const STORAGE_KEY = "tarot-muted";
let muted = false;
const listeners = new Set<() => void>();

export function getMutedSnapshot() {
  return muted;
}

export function getMutedServerSnapshot() {
  return false;
}

export function subscribeMuted(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setSoundMuted(value: boolean) {
  muted = value;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, String(value));
  }
  listeners.forEach((listener) => listener());
}

// Load the saved preference (call once after mount).
export function loadMutedPreference() {
  if (typeof window === "undefined") return;
  muted = window.localStorage.getItem(STORAGE_KEY) === "true";
  listeners.forEach((listener) => listener());
}

function noiseBuffer(audio: AudioContext, duration: number): AudioBuffer {
  const length = Math.max(1, Math.floor(audio.sampleRate * duration));
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

// A single short "tick" — filtered noise with a fast attack and decay.
function playTick(
  audio: AudioContext,
  startTime: number,
  opts: { freq: number; q: number; duration: number; gain: number },
) {
  const src = audio.createBufferSource();
  src.buffer = noiseBuffer(audio, opts.duration);

  const filter = audio.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = opts.freq;
  filter.Q.value = opts.q;

  const amp = audio.createGain();
  amp.gain.setValueAtTime(0.0001, startTime);
  amp.gain.exponentialRampToValueAtTime(opts.gain, startTime + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(audio.destination);
  src.start(startTime);
  src.stop(startTime + opts.duration);
}

// One card flipping over — a quick "fwip" with an upward sweep.
export function playFlip() {
  const audio = getCtx();
  if (!audio || muted) return;

  const now = audio.currentTime;
  const duration = 0.16;

  const src = audio.createBufferSource();
  src.buffer = noiseBuffer(audio, duration);

  const filter = audio.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(500, now);
  filter.frequency.exponentialRampToValueAtTime(1900, now + duration);
  filter.Q.value = 0.7;

  const amp = audio.createGain();
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.exponentialRampToValueAtTime(0.32, now + 0.02);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(audio.destination);
  src.start(now);
  src.stop(now + duration);
}

// A riffle shuffle — a burst of randomized ticks over ~0.6s.
export function playShuffle() {
  const audio = getCtx();
  if (!audio || muted) return;

  const now = audio.currentTime;
  let t = now;
  const ticks = 16;
  for (let i = 0; i < ticks; i += 1) {
    t += 0.018 + Math.random() * 0.028;
    playTick(audio, t, {
      freq: 900 + Math.random() * 1100,
      q: 1.2,
      duration: 0.05,
      gain: 0.1 + Math.random() * 0.06,
    });
  }
}
