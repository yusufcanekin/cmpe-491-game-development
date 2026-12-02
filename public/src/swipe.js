// Convert a drag into one orthogonally adjacent swap, never across a row edge.
export function swipeTarget(from, dx, dy, cellSize, size = 7) {
  const threshold = Math.max(12, cellSize * .25);
  if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return null;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const row = Math.floor(from / size) + (horizontal ? 0 : Math.sign(dy));
  const col = from % size + (horizontal ? Math.sign(dx) : 0);
  return row < 0 || row >= size || col < 0 || col >= size ? null : row * size + col;
}

export function attachSwipe(board, {canInteract, onSwipe}) {
  let drag = null, suppressClickUntil = 0;
  function cancel() {
    const previous = drag;
    drag = null;
    if (!previous) return;
    previous.tile.classList.remove('dragging');
    previous.tile.style.transform = '';
    previous.target?.classList.remove('drag-target');
    if (previous.tile.hasPointerCapture(previous.pointerId)) previous.tile.releasePointerCapture(previous.pointerId);
  }
  board.addEventListener('pointerdown', event => {
    if (drag || !event.isPrimary || event.button !== 0 || !canInteract()) return;
    const tile = event.target.closest('.tile');
    if (!tile || tile.disabled || tile.parentElement !== board) return;
    const step = tile.getBoundingClientRect().width + (parseFloat(getComputedStyle(board).columnGap) || 0);
    drag = {tile, from: [...board.children].indexOf(tile), x: event.clientX, y: event.clientY, pointerId: event.pointerId, step, moved: false};
    tile.setPointerCapture(event.pointerId);
  });
  board.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= Math.max(12, drag.step * .25)) drag.moved = true;
    if (!drag.moved) return;
    event.preventDefault();
    drag.tile.classList.add('dragging');
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const distance = Math.max(-drag.step, Math.min(drag.step, horizontal ? dx : dy));
    drag.tile.style.transform = `translate(${horizontal ? distance : 0}px, ${horizontal ? 0 : distance}px)`;
    drag.target?.classList.remove('drag-target');
    const to = swipeTarget(drag.from, dx, dy, drag.step);
    drag.target = to === null ? null : board.children[to];
    drag.target?.classList.add('drag-target');
  });
  board.addEventListener('pointerup', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const {from, x, y, step, moved} = drag;
    const dx = event.clientX - x, dy = event.clientY - y;
    const swiped = moved || Math.max(Math.abs(dx), Math.abs(dy)) >= Math.max(12, step * .25);
    const to = swipeTarget(from, dx, dy, step);
    cancel();
    if (!swiped) return; // Normal clicks continue to the accessible two-tile selection.
    event.preventDefault();
    suppressClickUntil = performance.now() + 500;
    if (to !== null && canInteract()) onSwipe(from, to);
  });
  board.addEventListener('pointercancel', cancel);
  board.addEventListener('lostpointercapture', event => { if (drag?.pointerId === event.pointerId) cancel(); });
  board.addEventListener('click', event => {
    if (event.detail > 0 && performance.now() < suppressClickUntil) {
      event.preventDefault();event.stopImmediatePropagation();suppressClickUntil = 0;
    }
  }, true);
  return cancel;
}
