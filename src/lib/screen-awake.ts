import { invoke, isTauri } from '@tauri-apps/api/core';

const isAndroidApp = () => isTauri() && /Android/i.test(navigator.userAgent);
export const supportsKeepScreenOn = () => isAndroidApp() || !!navigator.wakeLock;

let androidUpdate = Promise.resolve();

export function keepScreenAwake(onError: () => void): () => void {
  let disposed = false;
  if (isAndroidApp()) {
    const setEnabled = (enabled: boolean) => {
      androidUpdate = androidUpdate.then(() => invoke<void>('set_keep_screen_on', { enabled })).catch(() => {
        if (!disposed) onError();
      });
    };
    setEnabled(true);
    return () => { disposed = true; setEnabled(false); };
  }

  let lock: WakeLockSentinel | undefined;
  let requesting = false;
  const isActive = () => !disposed && !document.hidden && document.hasFocus();

  async function update() {
    if (!isActive()) {
      const previous = lock;
      lock = undefined;
      if (previous && !previous.released) await previous.release();
      return;
    }
    if ((lock && !lock.released) || requesting) return;
    requesting = true;
    try {
      const next = await navigator.wakeLock.request('screen');
      if (isActive()) lock = next;
      else await next.release();
    } catch {
      if (isActive()) onError();
    } finally {
      requesting = false;
    }
  }

  const refresh = () => void update();
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  window.addEventListener('blur', refresh);
  refresh();
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('focus', refresh);
    window.removeEventListener('blur', refresh);
    refresh();
  };
}
