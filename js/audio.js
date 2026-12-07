import { store } from './state.js';

let audioCtx = null;
let appWakeLock = null;

export function haptic(pattern = 20) {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (_) {}
  }
}

export function getSoundLevel() {
  const lvl = store.state && store.state.settings && store.state.settings.soundLevel;
  return ['off', 'gentle', 'clear'].includes(lvl) ? lvl : 'gentle';
}

export function isBreathSoundEnabled() {
  return !(store.state && store.state.settings && store.state.settings.breathSound === false);
}

function getAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try { audioCtx = new Ctx(); } catch (_) { return null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function unlockAudioOnce() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'running') {
    window.removeEventListener('pointerdown', unlockAudioOnce, true);
    window.removeEventListener('keydown', unlockAudioOnce, true);
  }
}

export function initAudioUnlock() {
  window.addEventListener('pointerdown', unlockAudioOnce, true);
  window.addEventListener('keydown', unlockAudioOnce, true);
}

function scheduleWarmTone(ctx, baseGain, freq, startOffset, duration, relGain = 1, opts = {}) {
  const now = ctx.currentTime;
  const t0 = now + Math.max(0, startOffset);
  const dur = Math.max(0.05, duration);
  const attack = Math.min(dur * 0.45, opts.attack || 0.014);
  const peak = Math.max(0.0005, Math.min(0.75, baseGain * relGain));

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts.cutoff || 1800, t0);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  const osc1 = ctx.createOscillator();
  osc1.type = opts.wave || 'triangle';
  osc1.frequency.setValueAtTime(freq, t0);
  if (opts.endFreq) {
    osc1.frequency.exponentialRampToValueAtTime(opts.endFreq, t0 + dur * 0.8);
  }

  // Subtle 2nd harmonic ensures warm low tones stay crisp on small phone speakers (70+)
  const osc2 = ctx.createOscillator();
  const harmGain = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(freq * 2, t0);
  if (opts.endFreq) {
    osc2.frequency.exponentialRampToValueAtTime(opts.endFreq * 2, t0 + dur * 0.8);
  }
  harmGain.gain.setValueAtTime(opts.harmonic ?? 0.16, t0);

  osc1.connect(filter);
  osc2.connect(harmGain);
  harmGain.connect(filter);
  filter.connect(env);
  env.connect(ctx.destination);

  osc1.start(t0);
  osc2.start(t0);
  osc1.stop(t0 + dur + 0.03);
  osc2.stop(t0 + dur + 0.03);
}

export function playSound(kind, opts = {}) {
  const level = opts.forceLevel || getSoundLevel();
  if (level === 'off') return;
  if ((kind === 'breathIn' || kind === 'breathOut') && !opts.forceBreath && !isBreathSoundEnabled()) {
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const baseGain = level === 'clear' ? 0.36 : 0.15;

  try {
    switch (kind) {
      case 'smoked':
        // Neutral, grounded wooden tap (no alarm or judgment)
        scheduleWarmTone(ctx, baseGain, 392.00, 0.00, 0.14, 0.92, {
          endFreq: 349.23, wave: 'triangle', cutoff: 1250, harmonic: 0.20
        });
        break;

      case 'skipped':
        // Warm ascending major third (C5 -> E5) — calm agency
        scheduleWarmTone(ctx, baseGain, 523.25, 0.00, 0.20, 0.90, { wave: 'triangle', cutoff: 1900 });
        scheduleWarmTone(ctx, baseGain, 659.25, 0.095, 0.30, 1.00, { wave: 'triangle', cutoff: 2000 });
        break;

      case 'tap':
        // Soft tactile confirmation click for trigger/level chips
        scheduleWarmTone(ctx, baseGain, 587.33, 0.00, 0.075, 0.62, {
          wave: 'sine', cutoff: 1600, attack: 0.008, harmonic: 0.12
        });
        break;

      case 'undo':
        // Descending step (C5 -> G4) — action reverted
        scheduleWarmTone(ctx, baseGain, 523.25, 0.00, 0.12, 0.82, { wave: 'triangle', cutoff: 1600 });
        scheduleWarmTone(ctx, baseGain, 392.00, 0.085, 0.18, 0.82, { wave: 'triangle', cutoff: 1400 });
        break;

      case 'timerStart':
        // Clear rising fourth (A4 -> D5)
        scheduleWarmTone(ctx, baseGain, 440.00, 0.00, 0.12, 0.86, { wave: 'triangle', cutoff: 1800 });
        scheduleWarmTone(ctx, baseGain, 587.33, 0.08, 0.20, 0.96, { wave: 'triangle', cutoff: 1950 });
        break;

      case 'timerStop':
        // Settling falling fourth (D5 -> A4)
        scheduleWarmTone(ctx, baseGain, 587.33, 0.00, 0.12, 0.86, { wave: 'triangle', cutoff: 1800 });
        scheduleWarmTone(ctx, baseGain, 440.00, 0.085, 0.22, 0.96, { wave: 'triangle', cutoff: 1650 });
        break;

      case 'breathIn':
        // Pillowy upward interval (G4 -> B4) for 4s inhale
        scheduleWarmTone(ctx, baseGain, 392.00, 0.00, 0.44, 0.68, {
          wave: 'sine', attack: 0.05, cutoff: 1400, harmonic: 0.14
        });
        scheduleWarmTone(ctx, baseGain, 493.88, 0.14, 0.56, 0.76, {
          wave: 'sine', attack: 0.06, cutoff: 1500, harmonic: 0.14
        });
        break;

      case 'breathOut':
        // Pillowy downward release (A4 -> E4) for 6s exhale
        scheduleWarmTone(ctx, baseGain, 440.00, 0.00, 0.46, 0.68, {
          wave: 'sine', attack: 0.055, cutoff: 1350, harmonic: 0.15
        });
        scheduleWarmTone(ctx, baseGain, 329.63, 0.16, 0.72, 0.76, {
          wave: 'sine', attack: 0.065, cutoff: 1200, harmonic: 0.22
        });
        break;

      case 'sosComplete':
        // Gentle singing-bowl triad (C5 -> E5 -> G5)
        scheduleWarmTone(ctx, baseGain, 523.25, 0.00, 0.65, 0.90, { wave: 'sine', attack: 0.02, cutoff: 1900 });
        scheduleWarmTone(ctx, baseGain, 659.25, 0.16, 0.65, 0.95, { wave: 'sine', attack: 0.02, cutoff: 2000 });
        scheduleWarmTone(ctx, baseGain, 783.99, 0.32, 0.85, 1.02, { wave: 'sine', attack: 0.02, cutoff: 2100 });
        break;

      case 'delayComplete':
        // Calm double chime (D5 -> G5 x2)
        scheduleWarmTone(ctx, baseGain, 587.33, 0.00, 0.24, 0.92, { wave: 'triangle', cutoff: 1950 });
        scheduleWarmTone(ctx, baseGain, 783.99, 0.13, 0.40, 1.00, { wave: 'triangle', cutoff: 2100 });
        scheduleWarmTone(ctx, baseGain, 587.33, 0.56, 0.24, 0.92, { wave: 'triangle', cutoff: 1950 });
        scheduleWarmTone(ctx, baseGain, 783.99, 0.69, 0.52, 1.05, { wave: 'triangle', cutoff: 2100 });
        break;

      case 'safeguard':
        // Distinct 3-group warm reminder for the 7-minute stopwatch safeguard
        scheduleWarmTone(ctx, baseGain, 783.99, 0.00, 0.18, 1.12, { wave: 'triangle', cutoff: 2100 });
        scheduleWarmTone(ctx, baseGain, 587.33, 0.11, 0.24, 1.08, { wave: 'triangle', cutoff: 1950 });
        scheduleWarmTone(ctx, baseGain, 783.99, 0.42, 0.18, 1.12, { wave: 'triangle', cutoff: 2100 });
        scheduleWarmTone(ctx, baseGain, 587.33, 0.53, 0.24, 1.08, { wave: 'triangle', cutoff: 1950 });
        scheduleWarmTone(ctx, baseGain, 783.99, 0.84, 0.18, 1.15, { wave: 'triangle', cutoff: 2100 });
        scheduleWarmTone(ctx, baseGain, 880.00, 0.96, 0.44, 1.20, { wave: 'triangle', cutoff: 2200 });
        break;
    }
  } catch (_) {}
}

export function syncBreathSoundControls() {
  const setCb = document.getElementById('set-breath-sound');
  if (setCb) setCb.checked = isBreathSoundEnabled();
  const sosCb = document.getElementById('sos-breath-sound');
  if (sosCb) sosCb.checked = isBreathSoundEnabled() && getSoundLevel() !== 'off';
}

export function shouldHoldWakeLock() {
  const sosModalEl = document.getElementById('sos-modal');
  const sosPanelEl = document.getElementById('sos-panel');
  const sosRunning =
    sosModalEl && sosModalEl.classList.contains('open') &&
    sosPanelEl && sosPanelEl.style.display !== 'none' &&
    store.ui.sos.startedAt !== null &&
    !store.ui.sos.completedNotified;

  const measureModalEl = document.getElementById('measure-modal');
  const measureOpenRunning =
    measureModalEl && measureModalEl.classList.contains('open') &&
    !!store.state.activeMeasure;

  return !!(sosRunning || measureOpenRunning);
}

export async function syncScreenWakeLock() {
  if (!('wakeLock' in navigator)) return;
  if (shouldHoldWakeLock() && document.visibilityState === 'visible') {
    if (!appWakeLock) {
      try {
        appWakeLock = await navigator.wakeLock.request('screen');
        appWakeLock.addEventListener('release', () => { appWakeLock = null; });
      } catch (_) {}
    }
  } else if (appWakeLock) {
    try { await appWakeLock.release(); } catch (_) {}
    appWakeLock = null;
  }
}
