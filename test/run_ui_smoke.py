"""UI smoke test: fixture WAV as fake mic, full capture pipeline to legend.

Exercises the real app (not the e2e harness page, which posts PCM straight
into the worker): cross-origin isolation check, model download progress
bar, "listening...", and then the entire mic path (getUserMedia ->
AudioWorklet downsampler -> worker -> engine -> legend) by feeding
test/fixtures/two-speakers.wav through Chrome's fake capture device.
Passes when at least one speaker accumulates talk time with no page
errors.

Usage (server must be running, same as run_e2e.py):
    /claude/.bun/bin/bun serve.js 8517 &
    uv run --with playwright python3 test/run_ui_smoke.py
    kill $(cat /tmp/talktime-serve.pid)
"""
import re
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

CHROMIUM = next(
    Path("/claude/.cache/ms-playwright").glob(
        "chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell"
    )
)
FIXTURE = Path(__file__).parent / "fixtures" / "two-speakers.wav"

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=str(CHROMIUM),
        args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            f"--use-file-for-fake-audio-capture={FIXTURE}",
        ],
    )
    ctx = browser.new_context(permissions=["microphone"])
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on(
        "console",
        lambda m: errors.append(f"console.error: {m.text}") if m.type == "error" else None,
    )
    page.goto("http://localhost:8517/")

    iso = page.evaluate("crossOriginIsolated")
    print(f"crossOriginIsolated: {iso}")

    page.click("#start")
    seen = []
    deadline = time.time() + 240
    ready = False
    while time.time() < deadline:
        status = page.text_content("#live-status") or ""
        bar_hidden = page.evaluate("document.getElementById('load-progress').hidden")
        state = f"{status!r} bar_hidden={bar_hidden}"
        if not seen or seen[-1] != state:
            seen.append(state)
            print("status:", state)
        if status.startswith("listening"):
            ready = True
            break
        if status.startswith("engine error") or status.startswith("could not start"):
            break
        time.sleep(0.25)

    saw_progress = any(re.search(r"downloading model|starting engine", s) for s in seen)
    print(f"saw progress states: {saw_progress}")

    # phase 2: the fixture is playing through the fake mic; wait until the
    # legend shows talk time for at least one speaker (first run at ~10s,
    # this environment processes at RTF > 2)
    spoke = False
    deadline = time.time() + 240
    while ready and time.time() < deadline:
        spoke = page.evaluate(
            """[...document.querySelectorAll('#live-legend .item')]
                 .some(it => it.children[3].textContent !== '0:00')"""
        )
        if spoke:
            legend = page.text_content("#live-legend")
            print("legend:", " ".join(legend.split()))
            break
        time.sleep(2)
    if ready and not spoke:
        print("no talk time appeared; status:", page.text_content("#live-status"))

    print(f"page errors: {errors or 'none'}")
    ok = ready and spoke and not errors
    print("SMOKE PASS" if ok else "SMOKE FAIL")
    browser.close()
    sys.exit(0 if ok else 1)
