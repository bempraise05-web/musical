// Singing voice: sings solfa syllables at pitch using formant synthesis.
// Three slightly detuned voices (small choir), voice-like source, 5 vowel formants,
// gradual vibrato, glides between notes, breath noise and a light room reverb.
const SingingVoice = (() => {
  // Soprano vowel formants: centre freq (Hz), level (dB), bandwidth (Hz)
  const VOWELS = {
    a: { f: [800, 1150, 2900, 3900, 4950], db: [0, -6, -32, -20, -50], bw: [80, 90, 120, 130, 140] },
    e: { f: [350, 2000, 2800, 3600, 4950], db: [0, -20, -15, -40, -56], bw: [60, 100, 120, 150, 200] },
    i: { f: [270, 2140, 2950, 3900, 4950], db: [0, -12, -26, -26, -44], bw: [60, 90, 100, 120, 120] },
    o: { f: [450, 800, 2830, 3800, 4950], db: [0, -11, -22, -22, -50], bw: [70, 80, 100, 130, 135] },
    u: { f: [325, 700, 2700, 3800, 4950], db: [0, -16, -35, -40, -60], bw: [50, 60, 170, 180, 200] }
  };
  // Loudness balance per vowel (measured so every vowel sings at a similar level)
  const LEVEL = { a: 1, e: 0.72, i: 0.5, o: 0.55, u: 0.8 };
  let MAKEUP = 3;

  const VOWEL_OF = { d: 'o', r: 'e', m: 'i', f: 'a', s: 'o', l: 'a', t: 'i' };
  const vowelOf = syl => (syl.length >= 2 ? (syl[1] === 'a' ? 'a' : 'i') : VOWEL_OF[syl] || 'a');
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const fit = m => { while (m < 55) m += 12; while (m > 79) m -= 12; return m; };

  let ctxRef = null, bus = null, wave = null, noiseBuf = null;
  const live = new Set();

  function setup(ctx, destination) {
    if (ctxRef === ctx) return;
    ctxRef = ctx;
    const dest = destination || ctx.destination;

    // Voice-like source: harmonics falling off like a human glottal pulse
    const N = 60;
    const real = new Float32Array(N), imag = new Float32Array(N);
    for (let n = 1; n < N; n++) imag[n] = 1 / Math.pow(n, 1.4);
    wave = ctx.createPeriodicWave(real, imag);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    bus = ctx.createGain();
    bus.gain.value = 1;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    bus.connect(lp).connect(comp).connect(dest);

    // Small-room reverb
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.18;
    lp.connect(verb).connect(wet).connect(comp);
  }

  function defaultCtx() {
    return typeof Tone !== 'undefined' ? Tone.context.rawContext : null;
  }

  // syl: 'd', 'fe', ... ; midi: pitch ; time: start (AudioContext seconds) ; dur: seconds
  function sing(syl, midi, time, dur, prevMidi, ctx, destination) {
    ctx = ctx || defaultCtx();
    if (!ctx) return;
    setup(ctx, destination);

    const vowel = vowelOf(syl);
    const V = VOWELS[vowel];
    const f0 = mtof(fit(midi));
    const fPrev = prevMidi != null ? mtof(fit(prevMidi)) : null;
    const c = syl[0];
    const fric = c === 'f' || c === 's';
    const soft = c === 'm' || c === 'l' || c === 'r';
    const vStart = time + (fric ? 0.07 : soft ? 0.03 : 0.015);
    const end = time + Math.max(0.2, dur) + 0.03;
    const level = 0.5 * MAKEUP * LEVEL[vowel];

    const master = ctx.createGain();
    master.gain.setValueAtTime(0, time);
    master.gain.linearRampToValueAtTime(level, vStart + (soft ? 0.08 : 0.05));
    master.gain.setValueAtTime(level, end - 0.02);
    master.gain.setTargetAtTime(0, end - 0.02, 0.05);
    master.connect(bus);

    // Three detuned voices summed into one source
    const src = ctx.createGain();
    const oscs = [];
    [[-8, 5.1], [0, 5.6], [8, 6.0]].forEach(([cents, rate], k) => {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.detune.value = cents;
      if (fPrev && fPrev !== f0) {
        osc.frequency.setValueAtTime(fPrev, time);
        osc.frequency.exponentialRampToValueAtTime(f0, time + 0.08);
      } else {
        osc.frequency.setValueAtTime(f0, time);
      }
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, time);
      depth.gain.linearRampToValueAtTime(f0 * 0.016, time + 0.45);
      lfo.connect(depth).connect(osc.frequency);
      const og = ctx.createGain();
      og.gain.value = 1 / 3;
      osc.connect(og).connect(src);
      oscs.push(osc, lfo);
    });

    // Breath
    const breath = ctx.createBufferSource();
    breath.buffer = noiseBuf;
    breath.loop = true;
    const bg = ctx.createGain();
    bg.gain.value = 0.05;
    breath.connect(bg).connect(src);
    oscs.push(breath);

    // Vowel formants
    V.f.forEach((freq, k) => {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = freq / V.bw[k];
      if (k === 0 && soft) {
        bp.frequency.setValueAtTime(250, time);
        bp.frequency.linearRampToValueAtTime(freq, vStart + 0.08);
      } else {
        bp.frequency.value = freq;
      }
      const g = ctx.createGain();
      g.gain.value = Math.pow(10, V.db[k] / 20);
      src.connect(bp).connect(g).connect(master);
    });

    // Consonant
    if (fric || c === 'd' || c === 't') {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = fric ? 'highpass' : 'bandpass';
      f.frequency.value = c === 's' ? 5000 : c === 'f' ? 2500 : c === 't' ? 3500 : 1500;
      const ng = ctx.createGain();
      const len = fric ? 0.08 : 0.02;
      const peak = (c === 's' ? 0.12 : c === 'f' ? 0.07 : c === 't' ? 0.15 : 0.08) * MAKEUP;
      ng.gain.setValueAtTime(0, time);
      ng.gain.linearRampToValueAtTime(peak, time + 0.006);
      ng.gain.linearRampToValueAtTime(0, time + len);
      n.connect(f).connect(ng).connect(bus);
      n.start(time);
      n.stop(time + len + 0.02);
    }

    const stopAt = end + 0.35;
    oscs.forEach(o => { o.start(time); o.stop(stopAt); });
    const item = { master, oscs };
    live.add(item);
    oscs[0].onended = () => { live.delete(item); master.disconnect(); };
  }

  function stopAll() {
    if (!ctxRef) return;
    const now = ctxRef.currentTime;
    live.forEach(it => {
      try {
        it.master.gain.cancelScheduledValues(now);
        it.master.gain.setTargetAtTime(0, now, 0.03);
        it.oscs.forEach(o => o.stop(now + 0.15));
      } catch (e) { /* already stopped */ }
    });
  }

  function _calibrate(makeup, levels) { MAKEUP = makeup; Object.assign(LEVEL, levels); }

  return { sing, stopAll, _calibrate, vowelOf };
})();

if (typeof module !== 'undefined') module.exports = SingingVoice;
