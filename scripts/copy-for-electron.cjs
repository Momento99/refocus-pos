const fs = require('fs');
const path = require('path');

const root = process.cwd();
const outDir = path.join(root, 'dist-electron-app'); // временная сборка
const appDir = path.join(outDir, 'app');

function rimraf(p) {
  if (!fs.existsSync(p)) return;
  fs.rmSync(p, { recursive: true, force: true });
}
function mkdirp(p) {
  fs.mkdirSync(p, { recursive: true });
}
function copyDir(src, dst) {
  mkdirp(dst);
  for (const e of fs.readdirSync(src)) {
    const s = path.join(src, e);
    const d = path.join(dst, e);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

console.log('> prepare electron app…');
rimraf(outDir);
mkdirp(appDir);

// 1) копируем .next, node_modules, package.json (для next start)
copyDir(path.join(root, '.next'), path.join(appDir, '.next'));
copyDir(path.join(root, 'node_modules'), path.join(appDir, 'node_modules'));
fs.copyFileSync(path.join(root, 'package.json'), path.join(appDir, 'package.json'));

// 2) копируем весь ваш Next код (app, public) — на случай чтения при runtime
copyDir(path.join(root, 'app'), path.join(appDir, 'app'));
copyDir(path.join(root, 'public'), path.join(appDir, 'public'));

// 3) копируем минимальный next.config.js если требуется (опционально)
// if (fs.existsSync(path.join(root, 'next.config.js'))) {
//   fs.copyFileSync(path.join(root, 'next.config.js'), path.join(appDir, 'next.config.js'));
// }

console.log('✓ electron app prepared at', outDir);
