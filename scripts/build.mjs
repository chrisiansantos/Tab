import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { generateIcons } from './generate-icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const distDir = path.join(rootDir, 'dist');

async function build() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(srcDir, 'background', 'service-worker.ts')],
      bundle: true,
      format: 'esm',
      target: ['chrome120'],
      outfile: path.join(distDir, 'background.js'),
      minify: true,
      sourcemap: false,
      legalComments: 'none',
    }),
    esbuild.build({
      entryPoints: [path.join(srcDir, 'popup', 'popup.ts')],
      bundle: true,
      format: 'esm',
      target: ['chrome120'],
      outfile: path.join(distDir, 'popup.js'),
      minify: true,
      sourcemap: false,
      legalComments: 'none',
    }),
  ]);

  fs.copyFileSync(path.join(srcDir, 'manifest.json'), path.join(distDir, 'manifest.json'));
  fs.copyFileSync(path.join(srcDir, 'popup', 'popup.html'), path.join(distDir, 'popup.html'));
  fs.copyFileSync(path.join(srcDir, 'popup', 'popup.css'), path.join(distDir, 'popup.css'));

  generateIcons(path.join(distDir, 'icons'));

  console.log('Build completed successfully ->', distDir);
}

build().catch((error) => {
  console.error('Build failed:', error);
  process.exit(1);
});
