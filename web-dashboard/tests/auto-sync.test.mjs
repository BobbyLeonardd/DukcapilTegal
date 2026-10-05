import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutoSync } from '../src/lib/auto-sync.js';

test('auto-sync refreshes on interval and when a hidden tab becomes visible', async () => {
  const listeners = new Map();
  const documentObj = {
    visibilityState: 'visible',
    addEventListener(name, handler) { listeners.set(name, handler); },
    removeEventListener(name) { listeners.delete(name); },
  };
  let intervalHandler;
  let refreshCount = 0;

  const stop = createAutoSync({
    refresh: async () => { refreshCount += 1; },
    intervalMs: 15_000,
    documentObj,
    setIntervalFn(handler, delay) {
      assert.equal(delay, 15_000);
      intervalHandler = handler;
      return 7;
    },
    clearIntervalFn(id) { assert.equal(id, 7); },
  });

  await intervalHandler();
  assert.equal(refreshCount, 1);

  documentObj.visibilityState = 'hidden';
  await intervalHandler();
  assert.equal(refreshCount, 1);

  documentObj.visibilityState = 'visible';
  await listeners.get('visibilitychange')();
  assert.equal(refreshCount, 2);

  stop();
  assert.equal(listeners.has('visibilitychange'), false);
});

test('auto-sync skips polling while paused or while a refresh is still running', async () => {
  let intervalHandler;
  let paused = true;
  let release;
  let refreshCount = 0;
  const pending = new Promise((resolve) => { release = resolve; });

  const stop = createAutoSync({
    refresh: async () => {
      refreshCount += 1;
      await pending;
    },
    intervalMs: 10_000,
    isPaused: () => paused,
    documentObj: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    setIntervalFn(handler) { intervalHandler = handler; return 1; },
    clearIntervalFn() {},
  });

  await intervalHandler();
  assert.equal(refreshCount, 0);

  paused = false;
  const first = intervalHandler();
  await Promise.resolve();
  await intervalHandler();
  assert.equal(refreshCount, 1);

  release();
  await first;
  stop();
});
