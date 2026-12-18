// Ovozlar: hammasi Web Audio bilan sintez qilinadi (tashqi fayl kerak emas)
window.Sound = (() => {
  'use strict';
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  const VOL = 0.55;
  const loops = {};

  try { muted = localStorage.getItem('neon.muted') === '1'; } catch (e) { /* bo'sh */ }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = muted ? 0 : VOL;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Dvigatel: arra + kvadrat to'lqin, past chastotali filtr orqali
    const eg = ctx.createGain();
    eg.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    lp.Q.value = 4;
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 50;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 25;
    const g2 = ctx.createGain();
    g2.gain.value = 0.45;
    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(eg);
    eg.connect(master);
    o1.start();
    o2.start();
    loops.engine = { g: eg, lp, o1, o2 };

    loops.skid = noiseLoop('bandpass', 1500, 2.2);
    loops.wind = noiseLoop('lowpass', 420, 0.7);
    loops.nitro = noiseLoop('highpass', 1700, 0.8);
  }

  function noiseLoop(type, freq, q) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
    return { g, f };
  }

  function to(param, v, tc) {
    param.setTargetAtTime(v, ctx.currentTime, tc);
  }

  // Har kadrda chaqiriladi
  function drive(o) {
    if (!ctx) return;
    const e = loops.engine;
    const on = !!o.on;
    const f = 36 + o.rpm * 125 + (o.nitro ? 14 : 0);
    to(e.o1.frequency, f, 0.04);
    to(e.o2.frequency, f / 2, 0.04);
    to(e.lp.frequency, 280 + o.rpm * 900 + o.throttle * 1000, 0.05);
    to(e.g.gain, on ? 0.09 + o.throttle * 0.08 : 0, 0.12);
    to(loops.skid.g.gain, on ? Math.min(1, o.skid) * 0.2 : 0, 0.05);
    to(loops.wind.g.gain, on ? Math.min(1, o.speed) * 0.16 : 0, 0.25);
    to(loops.nitro.g.gain, on && o.nitro ? 0.11 : 0, 0.06);
  }

  function tone(freq, dur, type, vol, when) {
    if (!ctx) return;
    const t = ctx.currentTime + (when || 0);
    const o = ctx.createOscillator();
    o.type = type || 'square';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function burst(type, freq, dur, vol) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  return {
    init,
    drive,
    beep(high) { tone(high ? 880 : 440, high ? 0.6 : 0.2, 'square', 0.18); },
    lap() { tone(660, 0.14, 'triangle', 0.3); tone(990, 0.3, 'triangle', 0.3, 0.13); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.7 : 0.25, 'triangle', 0.3, i * 0.14)); },
    finish() { tone(784, 0.2, 'triangle', 0.28); tone(587, 0.45, 'triangle', 0.28, 0.18); },
    thud(s) { burst('lowpass', 160, 0.3, Math.min(0.7, 0.15 + s * 0.04)); },
    whoosh() { burst('bandpass', 900, 0.6, 0.35); },
    click() { tone(1300, 0.04, 'square', 0.05); },
    pickup() { [660, 880, 1320].forEach((f, i) => tone(f, 0.12, 'triangle', 0.22, i * 0.06)); },
    fire() { burst('bandpass', 1400, 0.45, 0.35); tone(300, 0.3, 'sawtooth', 0.12); },
    boom(v) {
      const k = v == null ? 1 : v;
      if (k < 0.05) return;
      burst('lowpass', 220, 0.9, 0.7 * k);
      burst('bandpass', 700, 0.35, 0.35 * k);
    },
    shield() { tone(520, 0.15, 'sine', 0.25); tone(1040, 0.35, 'sine', 0.2, 0.1); },
    shock() { burst('lowpass', 120, 0.8, 0.7); tone(180, 0.5, 'sawtooth', 0.15); },
    splash() { burst('bandpass', 500, 0.5, 0.4); },
    spikes() { burst('highpass', 2500, 0.25, 0.35); burst('lowpass', 200, 0.25, 0.4); },
    boost() { [440, 660, 990].forEach((f, i) => tone(f, 0.1, 'sawtooth', 0.12, i * 0.05)); },
    bump(s) { burst('lowpass', 260, 0.18, Math.min(0.5, 0.1 + s * 0.03)); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      try { localStorage.setItem('neon.muted', muted ? '1' : '0'); } catch (e) { /* bo'sh */ }
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : VOL, ctx.currentTime, 0.05);
      return muted;
    },
  };
})();
