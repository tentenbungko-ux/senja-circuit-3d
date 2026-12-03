// audio.js — fully synthesised WebAudio sounds: engine hum tied to speed,
// skid noise, countdown beeps, lap chime and a finish fanfare. No audio files.
export function makeAudio() {
  let ctx = null;
  let engineOsc = null, engineOsc2 = null, engineGain = null;
  let skidSrc = null, skidGain = null, skidFilter = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      // engine: two detuned saws through a lowpass
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(lp); engineOsc2.connect(lp);
      lp.connect(engineGain); engineGain.connect(ctx.destination);
      engineOsc.start(); engineOsc2.start();
      // skid: looping noise buffer through a bandpass
      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      skidSrc = ctx.createBufferSource();
      skidSrc.buffer = buf; skidSrc.loop = true;
      skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass'; skidFilter.frequency.value = 900; skidFilter.Q.value = 0.8;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(skidFilter); skidFilter.connect(skidGain); skidGain.connect(ctx.destination);
      skidSrc.start();
      started = true;
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type = 'sine', vol = 0.25, when = 0) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  return {
    unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {}); },
    setMuted(m) {
      muted = m;
      if (engineGain) engineGain.gain.value = 0;
      if (skidGain) skidGain.gain.value = 0;
    },
    isMuted() { return muted; },
    update(speedKmh, drifting, racing) {
      if (!ctx || !started || muted) return;
      if (ctx.state === 'suspended') return;
      const f = 55 + speedKmh * 1.15;
      engineOsc.frequency.value = f;
      engineOsc2.frequency.value = f * 1.5 + 3;
      engineGain.gain.value = racing ? 0.05 + Math.min(0.09, speedKmh / 260 * 0.09) : 0;
      skidGain.gain.value = drifting && racing ? 0.12 : 0;
    },
    beep(final) { tone(final ? 880 : 440, 0.22, 'square', 0.2); },
    lapChime() { tone(660, 0.18, 'sine', 0.22); tone(990, 0.3, 'sine', 0.22, 0.12); },
    fanfare() {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 'triangle', 0.25, i * 0.14));
    },
  };
}
