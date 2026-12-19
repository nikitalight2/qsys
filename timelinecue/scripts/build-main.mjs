// Nikita Visual Arts – nikitavisual.art
// Bundles the Electron main and preload scripts with esbuild.
import * as esbuild from 'esbuild';

export const mainBuildOptions = {
  entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
  banner: { js: '// Nikita Visual Arts – nikitavisual.art' },
  legalComments: 'none',
};

export async function buildMain(extra = {}) {
  return esbuild.build({ ...mainBuildOptions, ...extra });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('build-main.mjs')) {
  await buildMain({ sourcemap: false });
}
