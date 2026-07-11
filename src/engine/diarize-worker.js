// Classic worker (importScripts is required by the emscripten glue).
// Owns the audio store and the WASM diarization engine; all segment
// post-processing (ordering, alignment, shares, interruptions) happens on
// the main thread in tested ES modules. Audio never leaves this worker.
//
// Protocol (in):
//   {type:"init", k, wasmBase}          load engine, k = expected speakers
//   {type:"audio", pcm}                 Int16Array chunk @16k (transferred)
//   {type:"run", fromSec, numClusters?} diarize [fromSec, now]
//   {type:"dropBefore", sec}            free audio older than sec
//   {type:"reset"}                      discard all audio
// Protocol (out):
//   {type:"ready", sampleRate}
//   {type:"segments", segments, fromSec, totalSec, runMs}  absolute seconds
//   {type:"error", message}

var RATE = 16000;
var engine = null;
var chunks = [];
var droppedSamples = 0;
var storedSamples = 0;

self.onmessage = function (e) {
  var m = e.data;
  try {
    if (m.type === "init") {
      init(m.k, m.wasmBase);
    } else if (m.type === "audio") {
      chunks.push(m.pcm);
      storedSamples += m.pcm.length;
    } else if (m.type === "run") {
      run(m.fromSec || 0, m.numClusters);
    } else if (m.type === "dropBefore") {
      dropBefore(m.sec);
    } else if (m.type === "reset") {
      chunks = [];
      droppedSamples = 0;
      storedSamples = 0;
    }
  } catch (err) {
    postMessage({ type: "error", message: String(err && err.message || err) });
  }
};

function init(k, wasmBase) {
  self.Module = {
    locateFile: function (f) {
      return wasmBase + f;
    },
    onRuntimeInitialized: function () {
      engine = createOfflineSpeakerDiarization(self.Module, {
        segmentation: { pyannote: { model: "./segmentation.onnx" }, debug: 0 },
        embedding: { model: "./embedding.onnx", debug: 0 },
        clustering: { numClusters: k, threshold: 0.5 },
        minDurationOn: 0.3,
        minDurationOff: 0.5,
      });
      postMessage({ type: "ready", sampleRate: engine.sampleRate });
    },
  };
  importScripts(
    wasmBase + "sherpa-onnx-speaker-diarization.js",
    wasmBase + "sherpa-onnx-wasm-main-speaker-diarization.js",
  );
}

function run(fromSec, numClusters) {
  if (!engine) {
    postMessage({ type: "error", message: "engine not ready" });
    return;
  }
  var t0 = Date.now();
  if (numClusters !== undefined) {
    engine.setConfig({ clustering: { numClusters: numClusters, threshold: 0.5 } });
  }

  var totalSamples = droppedSamples + storedSamples;
  var fromSample = Math.max(Math.floor(fromSec * RATE), droppedSamples);
  var n = totalSamples - fromSample;
  if (n <= 0) {
    postMessage({
      type: "segments",
      segments: [],
      fromSec: fromSample / RATE,
      totalSec: totalSamples / RATE,
      runMs: 0,
    });
    return;
  }

  // Float32 only for the analyzed slice; the store stays Int16.
  var f32 = new Float32Array(n);
  var skip = fromSample - droppedSamples;
  var out = 0;
  for (var i = 0; i < chunks.length; i++) {
    var c = chunks[i];
    if (skip >= c.length) {
      skip -= c.length;
      continue;
    }
    for (var j = skip; j < c.length; j++) {
      f32[out++] = c[j] / 32768;
    }
    skip = 0;
  }

  var raw = engine.process(f32);
  var offset = fromSample / RATE;
  var segments = raw.map(function (s) {
    return { start: s.start + offset, end: s.end + offset, speaker: s.speaker };
  });
  postMessage({
    type: "segments",
    segments: segments,
    fromSec: offset,
    totalSec: totalSamples / RATE,
    runMs: Date.now() - t0,
  });
}

function dropBefore(sec) {
  var target = Math.floor(sec * RATE);
  while (chunks.length > 0 && droppedSamples + chunks[0].length <= target) {
    droppedSamples += chunks[0].length;
    storedSamples -= chunks[0].length;
    chunks.shift();
  }
}
