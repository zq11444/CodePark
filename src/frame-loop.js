// The first frame after a tab switch must not simulate the time spent hidden.
export function startFrameLoop(render, onHide, page = document) {
  const view = page.defaultView;
  let pending = null;
  let previous = null;

  function schedule() {
    if (!page.hidden && pending === null) pending = view.requestAnimationFrame(frame);
  }

  function frame(now) {
    pending = null;
    if (page.hidden) return;
    const dt = previous === null ? 0 : Math.min((now - previous) / 1000, 0.05);
    previous = now;
    render(dt);
    schedule();
  }

  function syncVisibility() {
    if (!page.hidden) return schedule();
    if (pending !== null) view.cancelAnimationFrame(pending);
    pending = null;
    previous = null;
    onHide();
  }

  page.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
}
