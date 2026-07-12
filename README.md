# talktime

Live speaker talk-time tracking for casual conversations (2-5 people,
one shared phone microphone). Put the phone on the table, tell it how
many people are talking, and watch who gets the floor.

Everything runs on the device: audio is processed locally in a Web
Worker and discarded when the session ends. Nothing is uploaded, there
is no backend.

**Try it: <https://j4n.github.io/talktime/>**

## Features

- Live donut chart of per-speaker talk time, with a muted arc for
  silence; tap the center to pause/resume.
- Timeline view: stacked area chart of speech share over time (30 s
  buckets), toggleable during the session and shown in the summary.
- Interruption counters per speaker (backchannels like "mm-hm" are not
  counted; aborted speech attempts credit the speaker who kept going).
- Session summary with editable speaker names, saved to localStorage as
  a session history.
- Installable PWA, works offline after the first load.

## How it works

The diarization engine ([sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)
compiled to WASM) is strictly offline: whole waveform in, labeled
segments out. "Live" is therefore periodic re-analysis in a worker:

- Full re-runs over all audio so far, with an adaptive interval
  (2x the last run's duration, clamped to 10-120 s).
- For long sessions the app switches to windowed mode: the per-speaker
  totals of the old prefix are frozen and only the last ~10 minutes
  (plus a 60 s overlap) are re-diarized. Window-local speaker labels are
  mapped back to global ones by brute-force permutation over the overlap
  region (k <= 5, so no Hungarian algorithm needed). This bounds both
  CPU and memory for 1-2 h conversations on older phones.
- Speaker labels stay stable across re-runs by ordering speakers by
  first speech time (full mode) and overlap alignment (windowed mode).

The audio chain: getUserMedia (echo cancellation and noise suppression
off) -> AudioWorklet downsampler to 16 kHz mono Int16 chunks -> worker
audio store -> Float32 conversion only for the analyzed slice. Windowed
mode drops audio older than the frozen prefix, capping worker RAM.

The WASM build uses pthreads, so the page must be crossOriginIsolated
(SharedArrayBuffer). GitHub Pages cannot send COOP/COEP headers, so a
service worker injects them and the page reloads once on first visit;
the local dev server sends real headers instead.

## Development

Requires [bun](https://bun.sh) and ~60 MB of WASM assets (not committed,
fetched from the pinned upstream release):

    scripts/fetch-wasm.sh        # download + sha256-check the engine
    bun serve.js 8517            # dev server (COOP/COEP + correct MIME)
    bun test                     # unit tests for the pure modules

A plain static server (e.g. python http.server) will NOT work: the
engine needs the isolation headers that only serve.js (locally) or the
service worker (on https) provides.

End-to-end tests (need the dev server running and Python with
[playwright](https://playwright.dev/python/)):

    python3 test/run_e2e.py      # real engine vs. ground-truth fixture
    python3 test/run_ui_smoke.py # full mic pipeline via fake capture

The 60 s test fixture is built by scripts/make-fixture.sh from two
public-domain LibriVox readings with a known turn layout that doubles as
ground truth.

Deployment: GitHub Actions fetches the WASM bundle and publishes to
GitHub Pages (.github/workflows/deploy.yml).

## Credits

- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (k2-fsa project,
  Apache-2.0): the speaker diarization engine, used as the prebuilt WASM
  bundle from the upstream releases.
- [pyannote segmentation-3.0](https://huggingface.co/pyannote/segmentation-3.0)
  (Herve Bredin et al., MIT): speech segmentation model, baked into the
  sherpa-onnx bundle.
- [3D-Speaker CAM++](https://github.com/modelscope/3D-Speaker) (Alibaba
  ModelScope, Apache-2.0): speaker embedding model, baked into the
  sherpa-onnx bundle.
- [coi-serviceworker](https://github.com/gzuidhof/coi-serviceworker)
  (Guido Zuidhof, MIT): the pattern of injecting COOP/COEP headers from
  a service worker for hosts that cannot send them.
- Test fixture voices from [LibriVox](https://librivox.org) (public
  domain): Moby Dick read by Stewart Wills, Pride and Prejudice read by
  Karen Savage.
- Speaker colors: the colorblind-safe palette by Masataka Okabe and Kei
  Ito.

## License

MIT, see LICENSE. The bundled models and engine keep their own licenses
listed above.
