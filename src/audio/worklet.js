// AudioWorkletProcessor: accumulates 1 s of native-rate audio, downsamples
// to 16 kHz mono, posts Int16 chunks as transferables.
//
// The linear-interp resampler is duplicated from src/audio/downsample.js
// (which carries the unit tests) because Firefox does not support static
// imports inside worklet modules; keep both in sync.
const TARGET_RATE = 16000;

class Downsampler16k extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate); // 1 s at native rate
    this.filled = 0;
    this.paused = false;
    this.port.onmessage = (e) => {
      if (typeof e.data.paused === "boolean") this.paused = e.data.paused;
    };
  }

  process(inputs) {
    const channels = inputs[0];
    if (this.paused || !channels || channels.length === 0) return true;
    const n = channels[0].length;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let c = 0; c < channels.length; c++) v += channels[c][i];
      this.buf[this.filled++] = v / channels.length;
      if (this.filled === this.buf.length) this.flush();
    }
    return true;
  }

  flush() {
    const input = this.buf;
    const ratio = sampleRate / TARGET_RATE;
    const outLen = Math.round(input.length / ratio);
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(i0 + 1, input.length - 1);
      const frac = pos - i0;
      const s = input[i0] * (1 - frac) + input[i1] * frac;
      pcm[i] = Math.max(-32768, Math.min(32767, Math.round(s * 32767)));
    }
    this.filled = 0;
    this.port.postMessage({ pcm }, [pcm.buffer]);
  }
}

registerProcessor("downsampler-16k", Downsampler16k);
