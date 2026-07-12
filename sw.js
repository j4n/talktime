// Cache-first service worker. The app shell is precached on install; the
// ~61 MB WASM/model assets are cached lazily on first successful fetch
// (Safari can balk at very large addAll transactions, lazy put is safer).
//
// This worker also injects COOP/COEP headers on every response
// (coi-serviceworker pattern): the sherpa-onnx WASM is a pthreads build
// that needs crossOriginIsolated, and GitHub Pages cannot send custom
// headers. index.html reloads once after the first install so the page
// starts controlled and isolated.
// "dev" is replaced with the commit SHA by the deploy workflow; without
// that stamp the cache-first strategy would serve the first-ever deploy
// to returning clients indefinitely.
const VERSION = "dev";
const CACHE = `talktime-${VERSION}`;

const SHELL = [
  ".",
  "index.html",
  "icon.svg",
  "manifest.webmanifest",
  "src/main.js",
  "src/audio/capture.js",
  "src/audio/worklet.js",
  "src/audio/downsample.js",
  "src/engine/diarize-worker.js",
  "src/engine/scheduler.js",
  "src/core/shares.js",
  "src/core/align.js",
  "src/core/order.js",
  "src/core/interruptions.js",
  "src/core/timeline.js",
  "src/core/store.js",
  "src/ui/chart.js",
  "src/ui/timeline.js",
  "src/ui/wakelock.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

function withIsolationHeaders(resp) {
  if (resp.status === 0) return resp;
  const headers = new Headers(resp.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers,
  });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    caches
      .match(e.request)
      .then(
        (hit) =>
          hit ||
          fetch(e.request).then((resp) => {
            if (resp.ok) {
              const copy = resp.clone();
              caches.open(CACHE).then((c) => c.put(e.request, copy));
            }
            return resp;
          }),
      )
      .then(withIsolationHeaders),
  );
});
