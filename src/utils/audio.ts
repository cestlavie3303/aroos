// Web Audio API Sound Synthesizer for Notifications & Alerts
// Works reliably across all browsers and mobile devices without external mp3 files

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

// Unlock audio on first user touch/click
if (typeof window !== 'undefined') {
  const unlockAudio = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        window.removeEventListener('click', unlockAudio);
        window.removeEventListener('touchstart', unlockAudio);
        window.removeEventListener('keydown', unlockAudio);
      }).catch(() => {});
    }
  };
  window.addEventListener('click', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
}

/**
 * Check if sound notifications are enabled in user settings
 */
export function isSoundNotificationEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const stored = localStorage.getItem('arous_chat_sound_enabled');
    return stored === null ? true : stored === 'true';
  } catch {
    return true;
  }
}

/**
 * Set sound notifications enabled or disabled
 */
export function setSoundNotificationEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('arous_chat_sound_enabled', enabled ? 'true' : 'false');
  } catch {}
}

/**
 * Play a pleasant, modern, dual-tone chime for incoming chat messages
 * D5 (587Hz) -> A5 (880Hz) with smooth exponential envelope
 */
export function playMessageNotificationSound(): void {
  if (!isSoundNotificationEnabled()) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // First Tone: 587.33 Hz (D5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    
    // Harmonic warmth
    const osc1Harmonic = ctx.createOscillator();
    const gainHarmonic = ctx.createGain();
    osc1Harmonic.type = 'triangle';
    osc1Harmonic.frequency.setValueAtTime(1174.66, now);

    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.28, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    gainHarmonic.gain.setValueAtTime(0, now);
    gainHarmonic.gain.linearRampToValueAtTime(0.06, now + 0.02);
    gainHarmonic.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1Harmonic.connect(gainHarmonic);
    gainHarmonic.connect(ctx.destination);

    osc1.start(now);
    osc1Harmonic.start(now);
    osc1.stop(now + 0.3);
    osc1Harmonic.stop(now + 0.3);

    // Second Tone: 880.00 Hz (A5) - slightly louder and bright
    const now2 = now + 0.11;
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880.0, now2);

    const osc2Harmonic = ctx.createOscillator();
    const gainHarmonic2 = ctx.createGain();
    osc2Harmonic.type = 'triangle';
    osc2Harmonic.frequency.setValueAtTime(1760.0, now2);

    gain2.gain.setValueAtTime(0, now2);
    gain2.gain.linearRampToValueAtTime(0.35, now2 + 0.02);
    gain2.gain.exponentialRampToValueAtTime(0.001, now2 + 0.45);

    gainHarmonic2.gain.setValueAtTime(0, now2);
    gainHarmonic2.gain.linearRampToValueAtTime(0.08, now2 + 0.02);
    gainHarmonic2.gain.exponentialRampToValueAtTime(0.001, now2 + 0.35);

    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2Harmonic.connect(gainHarmonic2);
    gainHarmonic2.connect(ctx.destination);

    osc2.start(now2);
    osc2Harmonic.start(now2);
    osc2.stop(now2 + 0.5);
    osc2Harmonic.stop(now2 + 0.5);
  } catch (err) {
    console.warn('Notification sound error:', err);
  }
}

/**
 * Play a light, crisp outgoing 'pop' / 'chirp' tone when the user sends a message
 * WhatsApp-style outgoing message sound
 */
export function playMessageSentSound(): void {
  if (!isSoundNotificationEnabled()) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    // Subtle downward pitch sweep from 1500Hz to 1100Hz for a crisp pop
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(950, now + 0.07);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.08);
  } catch (err) {
    console.warn('Outgoing message sound error:', err);
  }
}

/**
 * Play an attention chime for urgent transfer requests
 * Three-tone bright major arpeggio: C5 (523Hz) -> E5 (659Hz) -> G5 (784Hz) -> C6 (1046Hz)
 */
export function playRequestNotificationSound(): void {
  if (!isSoundNotificationEnabled()) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const notes = [523.25, 659.25, 783.99, 1046.50];
    const startTime = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const noteTime = startTime + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, noteTime);

      gain.gain.setValueAtTime(0, noteTime);
      gain.gain.linearRampToValueAtTime(0.25, noteTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(noteTime);
      osc.stop(noteTime + 0.4);
    });
  } catch (err) {
    console.warn('Request sound error:', err);
  }
}

