import test from 'node:test';
import assert from 'node:assert/strict';
import { startFrameLoop } from '../src/frame-loop.js';

test('a hidden tab cancels its frame and resumes once without catching up', () => {
  const page = new EventTarget();
  const callbacks = new Map();
  let id = 0;
  page.defaultView = {
    requestAnimationFrame(fn) { callbacks.set(id, fn); return id++; },
    cancelAnimationFrame(key) { callbacks.delete(key); }
  };
  function hide(hidden) {
    page.hidden = hidden;
    page.dispatchEvent(new Event('visibilitychange'));
  }
  function tick(time) {
    assert.equal(callbacks.size, 1);
    const [key, fn] = callbacks.entries().next().value;
    callbacks.delete(key);
    fn(time);
  }

  const frames = [];
  let pauses = 0;
  page.hidden = true;
  startFrameLoop(dt => frames.push(dt), () => pauses++, page);
  assert.equal(callbacks.size, 0);
  hide(false);
  hide(true);
  assert.equal(callbacks.size, 0);
  hide(false);
  tick(100);
  tick(116);
  hide(true);
  assert.equal(callbacks.size, 0);
  hide(false);
  hide(false);
  tick(50116);
  tick(50216);
  assert.equal(pauses, 3);
  assert.deepEqual(frames, [0, .016, 0, .05]);
  assert.equal(callbacks.size, 1);
});
