// After `tauri build`: copy the single .exe to dist/ under a clear name.
// It needs nothing else next to it (the pages are embedded), only the
// WebView2 runtime that Windows 10/11 already have.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const src = path.join(root, 'src-tauri', 'target', 'release', 'paidi.exe');
const out = path.join(root, 'dist', `Paidi-${version}-portable.exe`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.copyFileSync(src, out);
console.log(`${out}  ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
