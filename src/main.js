import { startCapture } from "./audio/capture.js";
import { nextInterval, chooseMode } from "./engine/scheduler.js";
import { computeShares } from "./core/shares.js";
import { orderByFirstSpeech, relabel } from "./core/order.js";
import { alignLabels } from "./core/align.js";
import { analyze } from "./core/interruptions.js";
import { bucketize } from "./core/timeline.js";
import { listSessions, saveSession } from "./core/store.js";
import { donutSvg } from "./ui/chart.js";
import { stackedAreaSvg } from "./ui/timeline.js";
import { initWakeLock } from "./ui/wakelock.js";

const WINDOW_SEC = 600;
const OVERLAP_SEC = 60;
const BUCKET_SEC = 30;
const WASM_BASE = new URL("public/wasm/", document.baseURI).href;

const $ = (id) => document.getElementById(id);
const css = getComputedStyle(document.documentElement);
const COLORS = [0, 1, 2, 3, 4].map((i) => css.getPropertyValue(`--spk${i}`).trim());
const SILENCE_COLOR = css.getPropertyValue("--silence").trim();

let k = 2;
let threads = Math.min(4, navigator.hardwareConcurrency || 2);
let session = null;

// hydrate threads from localStorage; the dropdown offers 1..8, so clamp
try {
  const stored = parseInt(localStorage.getItem("talktime.threads"), 10);
  if (stored >= 1 && stored <= 8) threads = stored;
} catch {}
const threadsSel = $("threads");
threadsSel.value = String(threads);
threadsSel.onchange = () => {
  threads = parseInt(threadsSel.value, 10) || 1;
  try { localStorage.setItem("talktime.threads", String(threads)); } catch {}
};
const wakeLock = initWakeLock((status) => {
  $("wakelock-banner").classList.toggle(
    "show",
    status === "unsupported" || status === "failed",
  );
});

function showScreen(name) {
  for (const s of document.querySelectorAll("section")) {
    s.classList.toggle("active", s.id === `screen-${name}`);
  }
}

function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

/* ---------- setup screen ---------- */

$("k-minus").onclick = () => setK(k - 1);
$("k-plus").onclick = () => setK(k + 1);
function setK(v) {
  k = Math.min(5, Math.max(2, v));
  $("k-value").textContent = k;
}

$("start").onclick = async () => {
  if (!crossOriginIsolated) {
    // without isolation the pthreads WASM dies with a cryptic
    // DataCloneError when it tries to share its memory with a worker.
    // SharedArrayBuffer additionally requires a secure context, so on
    // http:// (other than localhost) no amount of reloading helps.
    let hint;
    if (!isSecureContext) {
      hint =
        "this origin is not a secure context: browsers only allow the " +
        "engine (SharedArrayBuffer) and the microphone on https or " +
        "localhost. Use the deployed https page, or tunnel this server " +
        "to localhost (e.g. adb reverse tcp:8517 tcp:8517).";
    } else if (location.protocol !== "https:") {
      // localhost over http: the SW deliberately does not register here
      // (its cache-first behavior would mask edits during dev), so the
      // isolation headers must come from the server itself
      hint =
        "this server does not send the COOP/COEP headers the engine " +
        "needs. Serve with 'bun serve.js' instead of a plain static " +
        "server like python http.server.";
    } else {
      hint =
        "not cross-origin isolated yet (the engine needs " +
        "SharedArrayBuffer). This should fix itself with one automatic " +
        "reload on first visit; if it persists, reload the page manually.";
    }
    $("setup-status").textContent = hint;
    return;
  }
  $("setup-status").textContent = "requesting microphone...";
  try {
    await startSession();
    showScreen("live");
  } catch (err) {
    $("setup-status").textContent = `could not start: ${err.message}`;
  }
};

$("show-sessions").onclick = (e) => {
  e.preventDefault();
  renderSessionList();
  showScreen("sessions");
};

/* ---------- live session ---------- */

async function startSession() {
  const worker = new Worker(new URL("engine/diarize-worker.js", import.meta.url));
  const s = {
    id: `s${Date.now()}`,
    k,
    threads,
    currentThreads: threads,
    worker,
    capture: null,
    ready: false,
    ending: false,
    paused: false,
    elapsedSec: 0, // recording time, paused time excluded
    lastTick: performance.now(),
    runTimer: null,
    runInFlight: false,
    lastRunMs: 0,
    lastRunAnalyzedSec: 0, // audio-seconds covered by the last run (for RTF)
    freezeSec: 0,
    segments: [],
    stats: null, // {shares, counts, buckets, currentSpeaker, atSec}
    updatedAt: null,
    view: "donut",
    // finalize state
    finalizeStartMs: 0,
    finalizeEstimateMs: 0,
    finalizeTicker: null,
    reinitPending: false,
    // TEMP metrics for thread/RTF tuning
    metrics: {
      device: {
        hardwareConcurrency: navigator.hardwareConcurrency || null,
        userAgent: navigator.userAgent,
      },
      threadsLive: threads,
      threadsFinalize: null,
      reinitMs: null,
      finalizeEstimateMs: null,
      finalizeActualMs: null,
      runs: [],
    },
  };
  session = s;

  worker.onmessage = (e) => onWorkerMessage(s, e.data);
  worker.postMessage({ type: "init", k, threads, wasmBase: WASM_BASE });

  // capture must start inside this user-gesture call chain (iOS)
  s.capture = await startCapture((pcm) => {
    if (!s.ending) worker.postMessage({ type: "audio", pcm }, [pcm.buffer]);
  });

  wakeLock.enable();
  s.ticker = setInterval(() => tick(s), 1000);
  $("live-status").textContent = "loading diarization engine...";
  $("toggle-view").textContent = "Timeline";
  $("live-timeline").hidden = true;
  $("donut-svg").parentElement.style.display = "";
  renderLive(s);
}

function tick(s) {
  const now = performance.now();
  if (!s.paused && !s.ending) s.elapsedSec += (now - s.lastTick) / 1000;
  s.lastTick = now;
  $("elapsed").textContent = fmtTime(s.elapsedSec);
  if (s.updatedAt !== null && s.stats) {
    if (s.segments.length === 0) {
      // engine runs fine but segmentation finds no speech: silent room,
      // muted mic, or the wrong input device
      $("live-status").textContent =
        "no speech detected yet. Check that the right microphone is " +
        "selected and not muted.";
    } else {
      const ago = Math.round((now - s.updatedAt) / 1000);
      $("live-status").textContent = `updated ${ago}s ago`;
    }
  }
}

function scheduleRun(s, delaySec) {
  clearTimeout(s.runTimer);
  const wait = delaySec ?? nextInterval(s.lastRunMs / 1000);
  s.runTimer = setTimeout(() => requestRun(s), wait * 1000);
}

function requestRun(s) {
  if (s.runInFlight || s.paused) return;
  s.runInFlight = true;
  const mode = chooseMode(s.elapsedSec, s.lastRunMs / 1000);
  if (mode === "full") {
    s.worker.postMessage({ type: "run", fromSec: 0 });
  } else {
    const fromSec = Math.max(
      s.freezeSec,
      s.elapsedSec - WINDOW_SEC - OVERLAP_SEC,
    );
    s.pendingWindow = { fromSec };
    s.worker.postMessage({ type: "run", fromSec });
  }
  s.pendingMode = mode;
}

function onWorkerMessage(s, msg) {
  if (msg.type === "progress") {
    const bar = $("load-progress");
    bar.hidden = false;
    bar.max = msg.total;
    bar.value = msg.loaded;
    $("live-status").textContent =
      msg.loaded >= msg.total
        ? "starting engine..."
        : `downloading model... ${Math.round((msg.loaded / msg.total) * 100)}%` +
          ` of ${Math.round(msg.total / 1048576)} MB`;
  } else if (msg.type === "ready") {
    s.ready = true;
    if (s.reinitPending) {
      // finalize path: reinit finished, kick off the last full run
      s.reinitPending = false;
      s.metrics.reinitMs = msg.reinitMs ?? null;
      s.currentThreads = s.metrics.threadsFinalize;
      s.pendingMode = s.freezeSec > 0 ? "window" : "full";
      const fromSec = s.pendingMode === "window" ? s.freezeSec : 0;
      s.runInFlight = true;
      s.worker.postMessage({ type: "run", fromSec });
      return;
    }
    $("load-progress").hidden = true;
    $("live-status").textContent = "listening... first update in ~10s";
    scheduleRun(s, 10);
  } else if (msg.type === "segments") {
    s.runInFlight = false;
    s.lastRunMs = msg.runMs;
    s.lastRunAnalyzedSec = Math.max(0.001, msg.totalSec - msg.fromSec);
    s.metrics.runs.push({
      atSec: Math.round(s.elapsedSec),
      mode: s.pendingMode || "full",
      fromSec: msg.fromSec,
      totalSec: msg.totalSec,
      runMs: msg.runMs,
      threads: s.currentThreads,
      ending: !!s.ending,
    });
    integrateSegments(s, msg);
    updateStats(s, msg.totalSec);
    renderLive(s);
    if (s.ending) {
      s.metrics.finalizeActualMs = Date.now() - s.finalizeStartMs;
      finishSession(s);
    } else {
      scheduleRun(s);
    }
  } else if (msg.type === "error") {
    s.runInFlight = false;
    $("load-progress").hidden = true;
    $("live-status").textContent = `engine error: ${msg.message}`;
    if (s.ending) finishSession(s);
    else scheduleRun(s);
  }
}

function integrateSegments(s, msg) {
  if (s.pendingMode !== "window") {
    s.segments = relabel(msg.segments, orderByFirstSpeech(msg.segments));
    return;
  }
  const cut = msg.fromSec;
  // evidence region = everything the old result and the fresh window share
  const map = alignLabels(s.segments, msg.segments, cut, msg.totalSec);
  const fresh = relabel(msg.segments, map);
  const kept = s.segments
    .filter((seg) => seg.start < cut)
    .map((seg) => (seg.end > cut ? { ...seg, end: cut } : seg));
  s.segments = [...kept, ...fresh];
  s.freezeSec = cut;
  // audio older than the next possible window start is never needed again
  s.worker.postMessage({
    type: "dropBefore",
    sec: Math.max(0, msg.totalSec - WINDOW_SEC - OVERLAP_SEC - 5),
  });
}

function updateStats(s, analyzedSec) {
  const { counts, segments } = analyze(s.segments);
  const shares = computeShares(segments, analyzedSec);
  const buckets = bucketize(segments, analyzedSec, BUCKET_SEC);
  let currentSpeaker = null;
  for (const seg of segments) {
    if (seg.end >= analyzedSec - 2) {
      if (currentSpeaker === null || seg.end > currentSpeaker.end) {
        currentSpeaker = seg;
      }
    }
  }
  s.stats = {
    shares,
    counts,
    buckets,
    atSec: analyzedSec,
    currentSpeaker: currentSpeaker ? currentSpeaker.speaker : null,
  };
  s.updatedAt = performance.now();
}

function speakerIds(s) {
  const ids = new Set(s.segments.map((seg) => seg.speaker));
  for (let i = 0; i < Math.max(s.k, ids.size); i++) ids.add(i);
  return [...ids].sort((a, b) => a - b).slice(0, 8);
}

function donutSlices(stats, ids) {
  const per = stats ? stats.shares.perSpeaker : {};
  const silence = stats ? stats.shares.silenceSec : 1;
  const denom =
    ids.reduce((sum, id) => sum + (per[id] || 0), 0) + silence || 1;
  const slices = ids.map((id) => ({
    frac: (per[id] || 0) / denom,
    color: COLORS[id % COLORS.length],
  }));
  slices.push({ frac: silence / denom, color: SILENCE_COLOR });
  return slices;
}

function legendHtml(stats, ids, names = {}) {
  const per = stats ? stats.shares.perSpeaker : {};
  const silence = stats ? stats.shares.silenceSec : 0;
  const denom = ids.reduce((sum, id) => sum + (per[id] || 0), 0) + silence || 1;
  return ids
    .map((id) => {
      const sec = per[id] || 0;
      const pct = Math.round((sec / denom) * 100);
      const ints = stats ? stats.counts[id] || 0 : 0;
      const speaking = stats && stats.currentSpeaker === id ? " speaking" : "";
      const name = names[id] || `Speaker ${id + 1}`;
      return (
        `<div class="item${speaking}">` +
        `<span class="dot" style="background:${COLORS[id % COLORS.length]}"></span>` +
        `<span>${name}</span><span>${pct}%</span>` +
        `<span>${fmtTime(sec)}</span>` +
        `<span class="ints">${ints} int</span></div>`
      );
    })
    .join("");
}

function renderLive(s) {
  const ids = speakerIds(s);
  $("donut-svg").innerHTML = donutSvg({ slices: donutSlices(s.stats, ids) });
  $("live-legend").innerHTML = legendHtml(s.stats, ids);
  if (s.view === "timeline" && s.stats) {
    $("live-timeline").innerHTML = stackedAreaSvg({
      buckets: s.stats.buckets,
      speakerIds: ids,
      colors: COLORS,
      silenceColor: SILENCE_COLOR,
      bucketSec: BUCKET_SEC,
    });
  }
}

$("center-tap").onclick = () => {
  if (!session || session.ending) return;
  session.paused = !session.paused;
  session.capture.setPaused(session.paused);
  $("pause-glyph").textContent = session.paused ? "paused - tap to resume" : "listening";
  if (session.paused) clearTimeout(session.runTimer);
  else scheduleRun(session, 5);
};

$("toggle-view").onclick = () => {
  if (!session) return;
  session.view = session.view === "donut" ? "timeline" : "donut";
  const timelineMode = session.view === "timeline";
  $("live-timeline").hidden = !timelineMode;
  $("live-donut").style.display = timelineMode ? "none" : "";
  $("toggle-view").textContent = timelineMode ? "Donut" : "Timeline";
  renderLive(session);
};

$("end-session").onclick = async () => {
  const s = session;
  if (!s || s.ending) return;
  s.ending = true;
  clearTimeout(s.runTimer);
  clearInterval(s.ticker);
  await s.capture.stop();
  wakeLock.disable();
  if (!s.ready) {
    finishSession(s);
    return;
  }

  // decide final thread count: bump to hardware max if higher
  const maxThreads = Math.max(
    s.threads,
    Math.min(8, navigator.hardwareConcurrency || s.threads),
  );
  s.metrics.threadsFinalize = maxThreads;

  // estimate finalize duration from observed RTF, scaled by threads ratio
  const audioSec = Math.max(s.elapsedSec, s.lastRunAnalyzedSec || 0);
  const analyzedSec = s.lastRunAnalyzedSec || audioSec || 1;
  const observedRtf = s.lastRunMs > 0 ? s.lastRunMs / (analyzedSec * 1000) : null;
  const speedup = maxThreads / (s.currentThreads || s.threads || 1);
  const estRunMs = observedRtf
    ? (audioSec * observedRtf * 1000) / Math.max(1, speedup)
    : null;
  const REINIT_MS_GUESS = 2500;
  const willReinit = maxThreads !== s.currentThreads;
  const estTotalMs = estRunMs
    ? estRunMs + (willReinit ? REINIT_MS_GUESS : 0)
    : null;
  s.metrics.finalizeEstimateMs = estTotalMs;
  s.finalizeEstimateMs = estTotalMs || 0;
  s.finalizeStartMs = Date.now();

  // show a determinate bar if we have an ETA; otherwise indeterminate
  const bar = $("load-progress");
  bar.hidden = false;
  if (estTotalMs) {
    bar.max = 1;
    bar.value = 0;
  } else {
    bar.removeAttribute("value"); // indeterminate
  }

  startFinalizeTicker(s);

  if (willReinit) {
    $("live-status").textContent = "finalizing... switching to max CPU";
    s.reinitPending = true;
    s.worker.postMessage({ type: "reinit", k: s.k, threads: maxThreads });
  } else {
    s.currentThreads = maxThreads;
    s.pendingMode = s.freezeSec > 0 ? "window" : "full";
    s.runInFlight = true;
    s.worker.postMessage({
      type: "run",
      fromSec: s.pendingMode === "window" ? s.freezeSec : 0,
    });
  }
};

function startFinalizeTicker(s) {
  clearInterval(s.finalizeTicker);
  const bar = $("load-progress");
  s.finalizeTicker = setInterval(() => {
    const elapsed = Date.now() - s.finalizeStartMs;
    if (s.finalizeEstimateMs > 0) {
      const frac = Math.min(0.98, elapsed / s.finalizeEstimateMs);
      bar.value = frac;
      const remaining = Math.max(0, s.finalizeEstimateMs - elapsed);
      $("live-status").textContent =
        `finalizing (${s.metrics.threadsFinalize} threads)... ~${fmtTime(remaining / 1000)} remaining`;
    } else {
      $("live-status").textContent = "finalizing...";
    }
  }, 250);
}

/* ---------- summary ---------- */

function finishSession(s) {
  clearInterval(s.finalizeTicker);
  $("load-progress").hidden = true;
  s.worker.postMessage({ type: "reset" });
  s.worker.terminate();
  const record = buildRecord(s);
  saveSession(record);
  session = null;
  openSummary(record, "Session summary");
  showScreen("summary");
}

function buildRecord(s) {
  const ids = speakerIds(s);
  const stats = s.stats;
  const per = stats ? stats.shares.perSpeaker : {};
  const silence = stats ? stats.shares.silenceSec : 0;
  const denom = ids.reduce((sum, id) => sum + (per[id] || 0), 0) + silence || 1;
  return {
    id: s.id,
    k: s.k,
    durationSec: Math.round(s.elapsedSec),
    silenceSec: Math.round(silence),
    speakers: ids.map((id) => ({
      id,
      name: `Speaker ${id + 1}`,
      seconds: Math.round(per[id] || 0),
      percent: Math.round(((per[id] || 0) / denom) * 100),
      interruptions: stats ? stats.counts[id] || 0 : 0,
    })),
    buckets: stats ? stats.buckets : [],
    // TEMP metrics for thread/RTF tuning
    metrics: s.metrics,
  };
}

function openSummary(record, title) {
  $("summary-title").textContent = title;
  const ids = record.speakers.map((sp) => sp.id);
  const denom =
    record.speakers.reduce((sum, sp) => sum + sp.seconds, 0) +
      record.silenceSec || 1;
  const slices = record.speakers.map((sp) => ({
    frac: sp.seconds / denom,
    color: COLORS[sp.id % COLORS.length],
  }));
  slices.push({ frac: record.silenceSec / denom, color: SILENCE_COLOR });
  $("summary-donut").innerHTML =
    donutSvg({ slices }) +
    `<div class="donut-center"><div class="big">${fmtTime(record.durationSec)}</div>` +
    `<div class="dim">total</div></div>`;
  $("summary-timeline").innerHTML = record.buckets.length
    ? stackedAreaSvg({
        buckets: record.buckets,
        speakerIds: ids,
        colors: COLORS,
        silenceColor: SILENCE_COLOR,
        bucketSec: BUCKET_SEC,
      })
    : "";

  $("summary-legend").innerHTML = record.speakers
    .map(
      (sp) =>
        `<div class="item">` +
        `<span class="dot" style="background:${COLORS[sp.id % COLORS.length]}"></span>` +
        `<input class="name-input" data-id="${sp.id}" value="${escapeHtml(sp.name)}">` +
        `<span>${sp.percent}%</span>` +
        `<span>${fmtTime(sp.seconds)}</span>` +
        `<span class="ints">${sp.interruptions} int</span></div>`,
    )
    .join("");
  for (const input of document.querySelectorAll("#summary-legend .name-input")) {
    input.oninput = () => {
      const sp = record.speakers.find(
        (x) => x.id === Number(input.dataset.id),
      );
      sp.name = input.value;
      saveSession(record);
    };
  }

}

function escapeHtml(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

// readable text color for a #rrggbb background
function textOn(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#10131a" : "#fff";
}

$("new-session").onclick = () => showScreen("setup");
$("summary-to-sessions").onclick = () => {
  renderSessionList();
  showScreen("sessions");
};

/* ---------- sessions ---------- */

function renderSessionList() {
  const sessions = listSessions();
  $("session-list").innerHTML = sessions.length
    ? sessions
        .map((rec) => {
          const total =
            rec.speakers.reduce((sum, sp) => sum + sp.seconds, 0) +
              rec.silenceSec || 1;
          const bars = rec.speakers
            .map((sp) => {
              const color = COLORS[sp.id % COLORS.length];
              return (
                `<div style="width:${(sp.seconds / total) * 100}%;` +
                `background:${color};color:${textOn(color)}">` +
                `${escapeHtml(sp.name)}</div>`
              );
            })
            .join("");
          return (
            `<div class="session-item" data-id="${rec.id}">` +
            `<div class="row spread">` +
            `<span class="when">${new Date(rec.savedAt).toLocaleString()}</span>` +
            `<span>${fmtTime(rec.durationSec)}</span></div>` +
            `<div class="bars">${bars}<div style="flex:1;background:var(--silence)"></div></div>` +
            `</div>`
          );
        })
        .join("")
    : "<p>No sessions yet.</p>";
  for (const el of document.querySelectorAll(".session-item")) {
    el.onclick = () => {
      const rec = listSessions().find((r) => r.id === el.dataset.id);
      if (rec) {
        openSummary(rec, new Date(rec.savedAt).toLocaleString());
        showScreen("summary");
      }
    };
  }
}

$("sessions-back").onclick = () => showScreen("setup");

// service worker registration lives in index.html so COOP/COEP injection
// happens before any WASM loading
