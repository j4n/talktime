// Classic worker (importScripts is required by the emscripten glue).
// Owns the audio store and the WASM diarization engine; all segment
// post-processing (ordering, alignment, shares, interruptions) happens on
// the main thread in tested ES modules. Audio never leaves this worker.
//
// Protocol (in):
//   {type:"init", k, threads, wasmBase} load engine, k = expected speakers,
//                                       threads = ONNX intra-op threads
//   {type:"reinit", k, threads}         tear down and rebuild engine with
//                                       new thread count (finalize bump)
//   {type:"audio", pcm}                 Int16Array chunk @16k (transferred)
//   {type:"run", fromSec, numClusters?} diarize [fromSec, now]
//   {type:"dropBefore", sec}            free audio older than sec
//   {type:"reset"}                      discard all audio
// Protocol (out):
//   {type:"ready", sampleRate, reinitMs?}
//   {type:"progress", loaded, total}    model .data download, bytes
//   {type:"segments", segments, fromSec, totalSec, runMs}  absolute seconds
//   {type:"error", message}
//
// NOTE: importScripts(glue) executes after this script parses, and the
// emscripten glue defines top-level globals like `run`, `abort`, `err`,
// `chunks`. Any top-level name here that collides is silently overwritten
// (a "run" message then calls emscripten's run() instead of ours, which
// re-enters runtime init and never answers). Keep all top-level names here
// prefixed or unmistakably unique.

var RATE = 16000;
var engine = null;
var audioChunks = [];
var droppedSamples = 0;
var storedSamples = 0;

self.onmessage = function (e) {
  var m = e.data;
  try {
    if (m.type === "init") {
      initEngine(m.k, m.threads || 1, m.wasmBase);
    } else if (m.type === "reinit") {
      reinitEngine(m.k, m.threads || 1);
    } else if (m.type === "audio") {
      audioChunks.push(m.pcm);
      storedSamples += m.pcm.length;
    } else if (m.type === "run") {
      runDiarization(m.fromSec || 0, m.numClusters);
    } else if (m.type === "dropBefore") {
      dropAudioBefore(m.sec);
    } else if (m.type === "reset") {
      audioChunks = [];
      droppedSamples = 0;
      storedSamples = 0;
    }
  } catch (err) {
    postMessage({ type: "error", message: String(err && err.message || err) });
  }
};

function buildEngine(k, threads) {
  return createOfflineSpeakerDiarization(self.Module, {
    segmentation: { pyannote: { model: "./segmentation.onnx" }, numThreads: threads, debug: 0 },
    embedding: { model: "./embedding.onnx", numThreads: threads, debug: 0 },
    clustering: { numClusters: k, threshold: 0.5 },
    minDurationOn: 0.3,
    minDurationOff: 0.5,
  });
}

function initEngine(k, threads, wasmBase) {
  self.Module = {
    locateFile: function (f) {
      return wasmBase + f;
    },
    // Pthread workers are spawned from the "main script" URL. Inside a
    // classic worker the emscripten glue falls back to self.location.href
    // (this file), so the pthreads would load diarize-worker.js and never
    // start, deadlocking engine init. Point them at the real glue script.
    mainScriptUrlOrBlob: wasmBase + "sherpa-onnx-wasm-main-speaker-diarization.js",
    // the glue's file packager reports .data download progress here as
    // "Downloading data... (loaded/total)"; other status texts are ignored
    setStatus: function (text) {
      var m = /\((\d+)\/(\d+)\)/.exec(text);
      if (m) postMessage({ type: "progress", loaded: +m[1], total: +m[2] });
    },
    onRuntimeInitialized: function () {
      // re-fires when blocking pthread spawns re-enter run(); ignore
      if (engine) return;
      engine = buildEngine(k, threads);
      postMessage({ type: "ready", sampleRate: engine.sampleRate });
    },
  };
  importScripts(
    wasmBase + "sherpa-onnx-speaker-diarization.js",
    wasmBase + "sherpa-onnx-wasm-main-speaker-diarization.js",
  );
}

// Rebuild the engine with a new thread count. Runtime is already
// initialized, so we skip importScripts and go straight to the factory.
function reinitEngine(k, threads) {
  var t0 = Date.now();
  if (engine && engine.free) engine.free();
  engine = null;
  engine = buildEngine(k, threads);
  postMessage({
    type: "ready",
    sampleRate: engine.sampleRate,
    reinitMs: Date.now() - t0,
  });
}

function runDiarization(fromSec, numClusters) {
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
  var out2 = 0;
  for (var i = 0; i < audioChunks.length; i++) {
    var c = audioChunks[i];
    if (skip >= c.length) {
      skip -= c.length;
      continue;
    }
    for (var j = skip; j < c.length; j++) {
      f32[out2++] = c[j] / 32768;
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

function dropAudioBefore(sec) {
  var target = Math.floor(sec * RATE);
  while (audioChunks.length > 0 && droppedSamples + audioChunks[0].length <= target) {
    droppedSamples += audioChunks[0].length;
    storedSamples -= audioChunks[0].length;
    audioChunks.shift();
  }
}
