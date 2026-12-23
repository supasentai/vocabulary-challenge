/**
 * Lightweight Web Audio API sound effects for Vocabulary Challenge.
 * Zero external audio files — instant playback on mobile and desktop.
 */

let audioCtx = null;

function getContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(ctx, freq, startOffset, duration, { type = 'sine', peak = 0.16 } = {}) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Cheerful ascending chime for a correct answer */
export function playCorrectSound(enabled = true) {
  if (!enabled) return;
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, 523.25, 0, 0.14, { type: 'triangle', peak: 0.16 });     // C5
    playTone(ctx, 659.25, 0.08, 0.16, { type: 'triangle', peak: 0.16 });  // E5
    playTone(ctx, 783.99, 0.16, 0.24, { type: 'sine', peak: 0.15 });      // G5
  } catch {
    // Ignore audio errors on restricted devices
  }
}

/** Gentle, non-harsh descending tone for a wrong answer */
export function playWrongSound(enabled = true) {
  if (!enabled) return;
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, 311.13, 0, 0.15, { type: 'triangle', peak: 0.14 });     // Eb4
    playTone(ctx, 246.94, 0.12, 0.24, { type: 'triangle', peak: 0.13 });  // B3
  } catch {
    // Ignore
  }
}

/** Soft neutral cue when clicking "Chưa nhớ" */
export function playForgotSound(enabled = true) {
  if (!enabled) return;
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, 349.23, 0, 0.18, { type: 'sine', peak: 0.11 });         // F4
  } catch {
    // Ignore
  }
}

/** Short celebration arpeggio when completing a test or review session */
export function playCompleteSound(enabled = true) {
  if (!enabled) return;
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, 523.25, 0, 0.14, { type: 'triangle', peak: 0.15 });     // C5
    playTone(ctx, 659.25, 0.09, 0.14, { type: 'triangle', peak: 0.15 });  // E5
    playTone(ctx, 783.99, 0.18, 0.16, { type: 'triangle', peak: 0.15 });  // G5
    playTone(ctx, 1046.5, 0.27, 0.34, { type: 'sine', peak: 0.16 });      // C6
  } catch {
    // Ignore
  }
}
