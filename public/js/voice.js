// Records one spoken message and has the app's server turn it into text.
const RATE = 16000, QUIET = 1600, LONGEST = 60_000;

export function wav(samples, rate = RATE) {
  const b = new DataView(new ArrayBuffer(44 + samples.length * 2)), str = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); b.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return b.buffer;
}

/** Starts listening. `text` resolves once the speaker pauses or stop() is called; '' if nothing was said or cancel() was called. */
export async function listen({ onlevel, onstate } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('The browser only allows the microphone on this computer (127.0.0.1) or over https.');
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'The browser blocked the microphone. Allow it with the icon next to the address, then try again.' : e.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be started. Another program may be using it.'); }
  const ctx = new AudioContext(), look = ctx.createAnalyser(), rec = new MediaRecorder(mic), bits = [], buf = new Float32Array(1024);
  look.fftSize = 1024; ctx.createMediaStreamSource(mic).connect(look);
  let dropped = false, spoke = 0, last = 0, floor = 0.01;
  const t0 = performance.now(), stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  const timer = setInterval(() => {
    look.getFloatTimeDomainData(buf);
    const level = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length), now = performance.now();
    floor = level < floor ? level * 0.3 + floor * 0.7 : Math.min(0.03, floor * 1.004); // follows the room's noise
    if (level > Math.max(0.008, floor * 3)) { last = now; spoke++; }
    onlevel?.(Math.min(1, level * 9));
    if ((spoke > 3 && now - last > QUIET) || (spoke <= 3 && now - t0 > 8000) || now - t0 > LONGEST) stop();
  }, 50);
  rec.ondataavailable = e => { if (e.data.size) bits.push(e.data); };
  const text = new Promise((res, rej) => {
    rec.onerror = () => rej(new Error('The recording stopped unexpectedly.'));
    rec.onstop = async () => {
      clearInterval(timer); mic.getTracks().forEach(t => t.stop()); ctx.close();
      if (dropped || spoke <= 3) return res(''); // Whisper makes words up when it is given silence
      try {
        onstate?.('reading');
        const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await new Blob(bits, { type: rec.mimeType }).arrayBuffer()); // also converts to 16 kHz
        const r = await fetch('/voice', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav(audio.getChannelData(0)) });
        const j = await r.json().catch(() => ({ error: `The app’s server refused the recording (${r.status}).` }));
        if (j.error) throw new Error(j.error);
        res(dropped ? '' : j.text);
      } catch (e) { rej(e instanceof TypeError ? new Error('Lost the connection to the app’s server.') : e); }
    };
  });
  rec.start();
  return { text, stop, cancel() { dropped = true; stop(); } };
}
