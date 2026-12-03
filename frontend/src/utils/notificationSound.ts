/**
 * Short Web Audio chimes for bell notifications and incoming chat messages (no external audio
 * file to load). Browsers only allow sound after the user has interacted with the page, so the
 * AudioContext is unlocked (with a 1-sample silent buffer) on the first click / key / touch,
 * and `resume()` is awaited before scheduling tones so suspended contexts never play silently.
 */
let ctx: AudioContext | null = null;
let unlocked = false;
let lastNotificationPlayedAt = 0;
let lastMessagePlayedAt = 0;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx || ctx.state === 'closed') ctx = new Ctor();
  return ctx;
}

function unlockAudio(): void {
  try {
    const c = getContext();
    if (!c) return;
    if (c.state === 'suspended') {
      c.resume().catch(() => undefined);
    }
    if (!unlocked) {
      // Playing a 1-sample silent buffer inside a user gesture reliably unlocks Safari & Chromium.
      const buf = c.createBuffer(1, 1, 22050);
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(c.destination);
      src.start(0);
      unlocked = true;
    }
  } catch {
    // Non-fatal
  }
}

if (typeof window !== 'undefined') {
  ['pointerdown', 'click', 'keydown', 'touchstart'].forEach((evt) =>
    window.addEventListener(evt, unlockAudio, { passive: true }),
  );
}

interface ToneStep {
  freq: number;
  at: number;
  duration: number;
  peak: number;
}

function scheduleTones(c: AudioContext, tones: ToneStep[]): void {
  const start = c.currentTime + 0.01;
  tones.forEach(({ freq, at, duration, peak }) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start + at);
    gain.gain.setValueAtTime(0.0001, start + at);
    gain.gain.exponentialRampToValueAtTime(peak, start + at + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(start + at);
    osc.stop(start + at + duration + 0.04);
  });
}

function playSequence(tones: ToneStep[]): void {
  try {
    const c = getContext();
    if (!c) return;
    if (c.state === 'suspended') {
      c.resume()
        .then(() => {
          if (c.state === 'running') scheduleTones(c, tones);
        })
        .catch(() => undefined);
      return;
    }
    if (c.state === 'running') {
      scheduleTones(c, tones);
    }
  } catch {
    // Sound is a nicety: never let it break the page
  }
}

/** Crisp two-tone bell chime for new system / appointment notifications. */
export function playNotificationSound(): void {
  const nowMs = Date.now();
  if (nowMs - lastNotificationPlayedAt < 1500) return;
  lastNotificationPlayedAt = nowMs;
  playSequence([
    { freq: 880, at: 0, duration: 0.28, peak: 0.36 },
    { freq: 1174.66, at: 0.14, duration: 0.36, peak: 0.36 },
  ]);
}

/** Warm two-tone chime for incoming chat messages. */
export function playMessageSound(): void {
  const nowMs = Date.now();
  if (nowMs - lastMessagePlayedAt < 1000) return;
  lastMessagePlayedAt = nowMs;
  playSequence([
    { freq: 659.25, at: 0, duration: 0.2, peak: 0.34 },
    { freq: 987.77, at: 0.11, duration: 0.32, peak: 0.34 },
  ]);
}
