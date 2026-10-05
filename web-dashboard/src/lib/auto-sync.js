export function createAutoSync({
  refresh,
  intervalMs,
  isPaused = () => false,
  documentObj = document,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  let running = false;

  async function run() {
    if (running || isPaused() || documentObj.visibilityState !== 'visible') return;
    running = true;
    try {
      await refresh();
    } finally {
      running = false;
    }
  }

  const interval = setIntervalFn(run, intervalMs);
  const handleVisibility = () => {
    if (documentObj.visibilityState === 'visible') return run();
    return undefined;
  };
  documentObj.addEventListener('visibilitychange', handleVisibility);

  return () => {
    clearIntervalFn(interval);
    documentObj.removeEventListener('visibilitychange', handleVisibility);
  };
}
