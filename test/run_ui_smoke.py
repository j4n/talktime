"""UI smoke test: fake mic, click Start, watch status/progress transitions.

Exercises the real app (not the e2e harness page): cross-origin isolation
check, model download progress bar, and the transition to "listening...".
Passes when the engine reaches ready with no page errors.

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

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=str(CHROMIUM),
        args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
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
    print(f"page errors: {errors or 'none'}")
    ok = ready and not errors
    print("SMOKE PASS" if ok else "SMOKE FAIL")
    browser.close()
    sys.exit(0 if ok else 1)
