import sys
from playwright.sync_api import sync_playwright

SHELL = "/claude/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=SHELL, args=["--no-sandbox"])
    page = browser.new_page()
    page.on("console", lambda m: print("[console]", m.text[:200]))
    page.on("pageerror", lambda e: print("[pageerror]", e))
    page.goto("http://localhost:8517/test/e2e.html")
    page.wait_for_function(
        "document.title.startsWith('PASS') || document.title.startsWith('FAIL')",
        timeout=600000,
    )
    print(page.locator("#log").inner_text())
    title = page.title()
    browser.close()
    sys.exit(0 if title.startswith("PASS") else 1)
