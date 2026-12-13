// The bowl window (Tauri only): a small click-through window on the taskbar,
// created when the cat is fed and closed once the bowl is empty. It only
// draws the bowl.
(() => {
  'use strict';
  const canvas = document.getElementById('bowl');
  const ctx = canvas.getContext('2d');
  let state = { fill: 1, scale: 0.7 };

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    window.drawBowl(ctx, w / 2, h - 4, state.scale, state.fill);
  }

  window.addEventListener('resize', draw);
  const T = window.__TAURI__;
  if (T) {
    T.webviewWindow.getCurrentWebviewWindow().listen('bowl', (e) => {
      state = e.payload;
      draw();
    });
    // this window is created on demand: catch up on what we missed
    T.core.invoke('bowl_state').then((s) => {
      state = s;
      draw();
    });
  }
  draw();
})();
