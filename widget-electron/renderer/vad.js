'use strict';

/**
 * Listen before speaking: is someone talking in the room right now?
 *
 * Before a widget plays a clip it samples the mic for a moment (SAMPLE_MS)
 * and holds the clip while the user is talking — an agent must not talk over
 * a person, dictating or not. The detector is plain WebAudio energy in the
 * voice band (300–3400 Hz) against an adaptive noise floor: no model, no
 * download, a few ms of CPU. A frame counts as voice when its band energy is
 * VOICE_DB_OVER_FLOOR above the quietest level heard lately and above an
 * absolute minimum; the sample is "talking" when VOICED_FRACTION of its
 * frames are voice. Echo cancellation keeps this machine's own speaker out.
 *
 * Pure part (classify, nextFloor) loads with require() for the node tests;
 * the mic part (listen) runs in the widget window as window.LasVad.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LasVad = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SAMPLE_MS = 400;
  const FRAME_MS = 20;
  const BAND_HZ = [300, 3400];
  const VOICE_DB_OVER_FLOOR = 12;
  const MIN_VOICE_DB = -75;
  const VOICED_FRACTION = 0.3;
  const FLOOR_RISE_DB = 1; // per quiet sample: a room that got noisier is learned slowly, never at once

  /** Mean power (dB) of the voice band in one getFloatFrequencyData frame. */
  function bandDb(freqDb, sampleRate, fftSize) {
    const hzPerBin = sampleRate / fftSize;
    const lo = Math.max(1, Math.floor(BAND_HZ[0] / hzPerBin));
    const hi = Math.min(freqDb.length - 1, Math.ceil(BAND_HZ[1] / hzPerBin));
    let power = 0;
    for (let i = lo; i <= hi; i++) power += Math.pow(10, freqDb[i] / 10);
    return 10 * Math.log10(power / (hi - lo + 1) || 1e-12);
  }

  /** Talking or not, from a sample's per-frame band levels and the floor so far. */
  function classify(frameDbs, floorDb) {
    if (!frameDbs.length) return false;
    const floor = Number.isFinite(floorDb) ? floorDb : Math.min(...frameDbs);
    const voiced = frameDbs.filter((db) => db > MIN_VOICE_DB && db - floor >= VOICE_DB_OVER_FLOOR).length;
    return voiced / frameDbs.length >= VOICED_FRACTION;
  }

  /** The floor after a sample: drops at once to a quieter room, rises slowly to a louder one. */
  function nextFloor(floorDb, frameDbs) {
    if (!frameDbs.length) return floorDb;
    const sorted = [...frameDbs].sort((a, b) => a - b);
    const quiet = sorted[Math.floor(sorted.length * 0.2)];
    if (!Number.isFinite(floorDb)) return quiet;
    return quiet < floorDb ? quiet : Math.min(quiet, floorDb + FLOOR_RISE_DB);
  }

  // AirPods & co.: opening a Bluetooth headset's mic flips it from music
  // quality (A2DP) to call mode (HFP) — the voice that plays next jumps in
  // volume for a moment, then settles (José, 2026-12-04: a word lost every
  // time). So the room is sampled with a wired/built-in mic, never a
  // Bluetooth one; with no other mic, the check is skipped (fails open).
  const BLUETOOTH_RE = /airpods|bluetooth|beats|buds|headset|hands-?free|wh-1000|bose|jabra/i;

  /** The deviceId to sample with: not a Bluetooth headset; null = don't sample. */
  function pickMic(devices) {
    const inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'communications');
    const safe = inputs.filter((d) => !BLUETOOTH_RE.test(d.label || ''));
    if (!safe.length) return null;
    const def = inputs.find((d) => d.deviceId === 'default');
    if (def && !BLUETOOTH_RE.test(def.label || '')) return 'default';
    const builtIn = safe.find((d) => /built-?in|macbook|integrad|internal/i.test(d.label || '') && d.deviceId !== 'default');
    return (builtIn || safe.find((d) => d.deviceId !== 'default') || safe[0]).deviceId;
  }

  let floorDb = NaN;

  /** Sample the mic; resolves true when someone is talking. Fails open (false). */
  async function listen() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return false;
    let stream = null;
    let ctx = null;
    try {
      const deviceId = pickMic(await navigator.mediaDevices.enumerateDevices());
      if (!deviceId) return false; // only a Bluetooth mic: opening it would jump the volume
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const freq = new Float32Array(analyser.frequencyBinCount);
      const frames = [];
      const t0 = performance.now();
      await new Promise((r) => setTimeout(r, 60)); // let the stream settle
      while (performance.now() - t0 < SAMPLE_MS) {
        await new Promise((r) => setTimeout(r, FRAME_MS));
        analyser.getFloatFrequencyData(freq);
        if (Number.isFinite(freq[1])) frames.push(bandDb(freq, ctx.sampleRate, analyser.fftSize));
      }
      const talking = classify(frames, floorDb);
      if (!talking) floorDb = nextFloor(floorDb, frames);
      return talking;
    } catch (err) {
      console.warn('[vad] mic sample failed — playing without listening first', err && err.message);
      return false;
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close().catch(() => {});
    }
  }

  return { SAMPLE_MS, VOICE_DB_OVER_FLOOR, MIN_VOICE_DB, VOICED_FRACTION, bandDb, classify, nextFloor, pickMic, listen };
});
