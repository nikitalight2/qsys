// Nikita Visual Arts – nikitavisual.art
// Development runner: Vite dev server for the renderer, esbuild watch for the
// main process, and Electron restarted whenever the main process changes.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import * as esbuild from 'esbuild';
import { createServer } from 'vite';
import { mainBuildOptions } from './build-main.mjs';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const server = await createServer({ configFile: 'vite.config.mts' });
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/';
console.log(`Renderer dev server: ${url}`);

let child = null;
let quitting = false;
function startElectron() {
  if (child) {
    child.removeAllListeners('exit');
    child.kill();
  }
  child = spawn(electronPath, ['.', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: url },
  });
  child.on('exit', () => {
    if (!quitting) shutdown();
  });
}

const ctx = await esbuild.context({
  ...mainBuildOptions,
  plugins: [{
    name: 'restart-electron',
    setup(b) {
      b.onEnd((r) => { if (r.errors.length === 0) startElectron(); });
    },
  }],
});
await ctx.watch();

async function shutdown() {
  quitting = true;
  child?.kill();
  await ctx.dispose();
  await server.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
