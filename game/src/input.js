// input.js — keyboard (arrows/WASD) plus the on-screen start button and
// mouse clicks. Exposes a simple control state the main loop reads.
export function makeInput(callbacks) {
  const keys = new Set();
  const state = { throttle: 0, brake: 0, steer: 0 };

  function recompute() {
    const up = keys.has('ArrowUp') || keys.has('KeyW');
    const down = keys.has('ArrowDown') || keys.has('KeyS');
    const left = keys.has('ArrowLeft') || keys.has('KeyA');
    const right = keys.has('ArrowRight') || keys.has('KeyD');
    state.throttle = up ? 1 : 0;
    state.brake = down ? 1 : 0;
    state.steer = (left ? -1 : 0) + (right ? 1 : 0);
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    recompute();
    if (e.code === 'Enter' && callbacks.onConfirm) callbacks.onConfirm();
    if (e.code === 'KeyR' && callbacks.onRestart) callbacks.onRestart();
    if (e.code === 'KeyC' && callbacks.onCamera) callbacks.onCamera();
    if (e.code === 'KeyM' && callbacks.onMute) callbacks.onMute();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    recompute();
  });
  window.addEventListener('blur', () => { keys.clear(); recompute(); });

  const startBtn = document.getElementById('startBtn');
  if (startBtn) startBtn.addEventListener('click', () => callbacks.onConfirm && callbacks.onConfirm());
  const results = document.getElementById('results');
  if (results) results.addEventListener('click', () => callbacks.onRestart && callbacks.onRestart());

  return state;
}
