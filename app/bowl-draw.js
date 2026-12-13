// The food bowl, drawn on a 2D canvas. Used by the bowl window (Tauri) and by
// the full-screen page (Electron, the web demo).
//
// drawBowl(ctx, cx, bottom, scale, fill): cx = centre, bottom = y of the
// bowl's base, fill = 1 (full) .. 0 (empty).
(() => {
  'use strict';

  // Kibble pieces on a dome, in unscaled px relative to the rim's centre.
  // Sorted bottom-up, so as the bowl empties the top of the heap goes first.
  const PIECES = (() => {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const colors = ['#c98140', '#a3602c', '#dc9a52', '#b46e34'];
    const out = [];
    for (let i = 0; i < 26; i++) {
      const u = rnd() * 2 - 1;
      const x = u * 25;
      const dome = 12 * (1 - u * u);
      out.push({ x, y: 2 - rnd() * (dome + 2), rot: rnd() * Math.PI, color: colors[i % colors.length] });
    }
    return out.sort((a, b) => b.y - a.y);
  })();

  window.drawBowl = function drawBowl(ctx, cx, bottom, s, fill) {
    const w = 62 * s;
    const bodyH = 22 * s;
    const rimY = bottom - bodyH;
    const rimRy = 6 * s;
    const ink = '#5a2320';
    const lw = Math.max(1.4, 2 * s);

    ctx.save();
    ctx.lineJoin = 'round';

    // shadow on the taskbar
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, bottom, w * 0.44, 3 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // inside of the bowl and the back of the rim
    ctx.fillStyle = '#7a2e2a';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(cx, rimY, w / 2, rimRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // kibble
    const n = Math.ceil(PIECES.length * Math.max(0, Math.min(1, fill)));
    ctx.lineWidth = Math.max(0.8, 1 * s);
    ctx.strokeStyle = '#4a2a14';
    for (let i = 0; i < n; i++) {
      const p = PIECES[i];
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(cx + p.x * s, rimY + p.y * s, 3.6 * s, 2.7 * s, p.rot, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // front of the bowl, which hides the bottom of the heap
    ctx.fillStyle = '#e25a50';
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, rimY);
    ctx.lineTo(cx - w * 0.39, bottom - 2.5 * s);
    ctx.quadraticCurveTo(cx - w * 0.38, bottom, cx - w * 0.33, bottom);
    ctx.lineTo(cx + w * 0.33, bottom);
    ctx.quadraticCurveTo(cx + w * 0.38, bottom, cx + w * 0.39, bottom - 2.5 * s);
    ctx.lineTo(cx + w / 2, rimY);
    ctx.ellipse(cx, rimY, w / 2, rimRy, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // a light band along the rim
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1, 1.6 * s);
    ctx.beginPath();
    ctx.ellipse(cx, rimY + 2.5 * s, w / 2 - 3 * s, rimRy - 1 * s, 0, 0.25, Math.PI - 0.25, false);
    ctx.stroke();

    // paw print on the front
    const px = cx;
    const py = rimY + bodyH * 0.6;
    ctx.fillStyle = '#fff1e4';
    ctx.beginPath();
    ctx.ellipse(px, py + 1.5 * s, 4.2 * s, 3.4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [dx, dy] of [[-5, -3.2], [-1.8, -5.6], [1.8, -5.6], [5, -3.2]]) {
      ctx.beginPath();
      ctx.arc(px + dx * s, py + dy * s, 1.5 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  };
})();
