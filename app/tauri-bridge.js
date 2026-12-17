// window.pet for the Tauri shell (src-tauri). cat.js talks only to window.pet;
// under Electron, preload.js provides it instead and this file does nothing.
(() => {
  'use strict';
  const T = window.__TAURI__;
  if (!T || window.pet) return;

  const { invoke } = T.core;
  const me = T.webviewWindow.getCurrentWebviewWindow();

  // console and errors to the shell's stdout: the window has no devtools open
  const log = (msg) => invoke('log', { msg: String(msg) }).catch(() => {});
  for (const level of ['log', 'warn', 'error']) {
    const orig = console[level].bind(console);
    console[level] = (...a) => {
      orig(...a);
      log(`${level}: ${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'object' ? JSON.stringify(x) : x)).join(' ')}`);
    };
  }
  window.addEventListener('error', (e) => log(`error: ${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => log(`unhandled: ${e.reason && (e.reason.stack || e.reason)}`));
  const call = (cmd, args) => invoke(cmd, args).catch((err) => log(`${cmd} failed: ${err}`));
  const handlers = {};
  const on = (name) => (fn) => (handlers[name] = fn);
  const fire = (name, value) => handlers[name] && handlers[name](value);

  window.pet = {
    setIgnoreMouse: (ignore) => call('set_ignore', { ignore }),
    // move/resize this window; x, y, w, h in world (screen) DIPs
    place: (r) => call('place', { label: 'cat', x: r.x, y: r.y, w: r.w, h: r.h }),
    // the cat was dropped: if the cursor is on another screen, that one
    // becomes home; resolves to { geometry, x, y, bowlX } or null
    adopt: (a) => call('adopt', { x: a.x, y: a.y, bowlX: a.bowlX }),
    // the tray menu, at the cursor (right click on the cat)
    menu: () => call('menu'),
    // show, move or hide the food bowl window
    bowl: (b) => call('bowl', b),
    onCursor: on('cursor'),
    onGeometry: on('geometry'),
    onSettings: on('settings'),
    onCommand: on('command'),
  };

  for (const name of ['cursor', 'geometry', 'settings', 'command']) {
    me.listen(name, (e) => fire(name, e.payload));
  }

  // Ask only once the page is parsed: the answer could otherwise arrive
  // between two <script>s, before cat.js has registered its handlers.
  const start = () =>
    call('init').then((s) => {
      fire('geometry', s.geometry);
      fire('settings', s.settings);
    });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
