import { useEffect, useRef } from 'react';
import { createAutoSync } from './auto-sync.js';

export function useAutoSync(refresh, intervalMs, paused = false) {
  const refreshRef = useRef(refresh);
  const pausedRef = useRef(paused);
  refreshRef.current = refresh;
  pausedRef.current = paused;

  useEffect(() => createAutoSync({
    refresh: () => refreshRef.current(),
    intervalMs,
    isPaused: () => pausedRef.current,
  }), [intervalMs]);
}
