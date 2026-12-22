import { copyFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
await Promise.all([
  build({
    entryPoints: ['src/background.js', 'src/offscreen.js'],
    outdir: 'dist',
    bundle: true,
    format: 'esm',
    target: 'chrome116',
    minify: true,
    legalComments: 'linked',
  }),
  copyFile('src/manifest.json', 'dist/manifest.json'),
  copyFile('src/offscreen.html', 'dist/offscreen.html'),
  copyFile('src/icon.png', 'dist/icon.png'),
  copyFile('THIRD_PARTY.md', 'dist/THIRD_PARTY.md'),
  copyFile('node_modules/mediabunny/LICENSE', 'dist/Mediabunny-LICENSE.txt'),
]);
