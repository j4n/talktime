// Tiny static dev server: bun serve.js [port]
// Needed because AudioWorklet/Worker/WASM require http(s), and .wasm/.data
// need correct MIME types.
const port = Number(process.argv[2]) || 8080;
const root = import.meta.dir;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".data": "application/octet-stream",
  ".wav": "audio/wav",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
};

Bun.serve({
  port,
  async fetch(req) {
    let path = new URL(req.url).pathname;
    if (path.endsWith("/")) path += "index.html";
    if (path.includes("..")) return new Response("nope", { status: 400 });
    const file = Bun.file(root + path);
    if (!(await file.exists())) return new Response("not found", { status: 404 });
    const ext = path.slice(path.lastIndexOf("."));
    return new Response(file, {
      headers: {
        "content-type": MIME[ext] || "application/octet-stream",
        // the sherpa-onnx WASM is a pthreads build: SharedArrayBuffer
        // requires cross-origin isolation
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
      },
    });
  },
});
// pid file so cleanup can `kill $(cat /tmp/talktime-serve.pid)` instead of
// pkill -f, which matches its own command line
await Bun.write("/tmp/talktime-serve.pid", String(process.pid));
console.log(`talktime dev server on http://localhost:${port} (pid ${process.pid})`);
