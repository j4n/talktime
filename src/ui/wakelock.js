// Screen wake lock with re-acquire on tab visibility change (locks are
// released automatically when the tab is hidden). onStatus receives
// "acquired" | "released" | "failed" | "unsupported" for the UI banner.
export function initWakeLock(onStatus = () => {}) {
  let lock = null;
  let wanted = false;

  async function acquire() {
    try {
      lock = await navigator.wakeLock.request("screen");
      lock.addEventListener("release", () => {
        lock = null;
        onStatus("released");
      });
      onStatus("acquired");
    } catch {
      onStatus("failed");
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (wanted && lock === null && document.visibilityState === "visible") {
      acquire();
    }
  });

  return {
    supported: "wakeLock" in navigator,
    enable() {
      wanted = true;
      if (!("wakeLock" in navigator)) {
        onStatus("unsupported");
        return;
      }
      acquire();
    },
    async disable() {
      wanted = false;
      if (lock) {
        await lock.release();
        lock = null;
      }
    },
  };
}
