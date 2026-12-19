// Nikita Visual Arts – nikitavisual.art
// Production build: renderer with Vite, main/preload with esbuild.
import { build } from 'vite';
import { buildMain } from './build-main.mjs';

await build({ configFile: 'vite.config.mts', logLevel: 'info' });
await buildMain({ sourcemap: false });
console.log('Build complete: dist/ (renderer) and dist-electron/ (main, preload).');
