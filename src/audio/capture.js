// Microphone -> AudioWorklet -> Int16 16 kHz chunks via onChunk callback.
// Must be called from a user-gesture handler (iOS requires the AudioContext
// to be created and resumed inside the tap).
export async function startCapture(onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const ctx = new AudioContext();
  await ctx.resume();
  await ctx.audioWorklet.addModule(new URL("./worklet.js", import.meta.url));
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "downsampler-16k", {
    numberOfInputs: 1,
    numberOfOutputs: 0,
  });
  node.port.onmessage = (e) => onChunk(e.data.pcm);
  source.connect(node);

  return {
    sampleRate: ctx.sampleRate,
    setPaused(paused) {
      node.port.postMessage({ paused });
    },
    async stop() {
      source.disconnect();
      node.port.onmessage = null;
      for (const track of stream.getTracks()) track.stop();
      await ctx.close();
    },
  };
}
