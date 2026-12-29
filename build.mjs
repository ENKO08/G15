// Builds index.html and vendor.js at the repository root, ready for GitHub Pages.
import { build, transform } from 'esbuild';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';

await build({
  entryPoints: ['src/vendor.ts'], bundle: true, minify: true, format: 'iife', outfile: 'vendor.js',
  define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'inline',
});
execSync('npx tailwindcss -c tailwind.config.js -i src/app.css -o .app.css --minify', { stdio: 'inherit' });

const source = readFileSync('src/DeliveryRobot.tsx', 'utf8');
const { code } = await transform(source, { loader: 'tsx', target: 'es2022', jsx: 'transform' });
// The libraries live in vendor.js, so the module imports become one line that reads them from there.
const app = 'const { React, ReactDOM: { createRoot }, THREE, OrbitControls, RoomEnvironment, Reflector, RoundedBoxGeometry } = window.VENDOR;\n'
  + code.replace(/^import .*;\n/gm, '');
writeFileSync('index.html', readFileSync('src/shell.html', 'utf8')
  .replace('/*CSS*/', () => readFileSync('.app.css', 'utf8'))
  .replace('<!--VENDOR-->', '<script src="vendor.js"></script>')
  .replace('<!--APP-->', () => `<script type="module">\n${app}</script>`));
rmSync('.app.css');
