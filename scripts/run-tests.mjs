import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const testsDir = path.join(rootDir, 'tests');
const outDir = path.join(rootDir, '.test-dist');

async function runTests() {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const testFiles = fs
    .readdirSync(testsDir)
    .filter((file) => file.endsWith('.test.ts'))
    .map((file) => path.join(testsDir, file));

  if (testFiles.length === 0) {
    console.error('No test files found.');
    process.exit(1);
  }

  await esbuild.build({
    entryPoints: testFiles,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: ['node22'],
    outdir: outDir,
    outExtension: { '.js': '.mjs' },
  });

  const compiledTests = fs
    .readdirSync(outDir)
    .filter((file) => file.endsWith('.test.mjs'))
    .map((file) => path.join(outDir, file));

  const result = spawnSync(process.execPath, ['--test', ...compiledTests], {
    stdio: 'inherit',
  });

  fs.rmSync(outDir, { recursive: true, force: true });
  process.exit(result.status ?? 1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
