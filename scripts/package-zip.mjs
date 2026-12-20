import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const zipPath = path.resolve(rootDir, '..', 'Tab.zip');

if (!fs.existsSync(distDir)) {
  console.error('dist directory does not exist. Run npm run build first.');
  process.exit(1);
}

if (fs.existsSync(zipPath)) {
  fs.rmSync(zipPath, { force: true });
}

// Create standards-compliant ZIP with forward slashes for cross-platform & Chrome Web Store compatibility.
const psScript = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dist = '${distDir.replace(/'/g, "''")}'
$zipFile = '${zipPath.replace(/'/g, "''")}'
$archive = [System.IO.Compression.ZipFile]::Open($zipFile, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Get-ChildItem -Path $dist -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($dist.Length + 1).Replace('\\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $archive.Dispose()
}
`;

const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
  stdio: 'inherit',
});

if (result.status !== 0 || !fs.existsSync(zipPath)) {
  console.error('Failed to create Tab.zip');
  process.exit(result.status ?? 1);
}

const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
console.log(`Packaged ${zipPath} (${sizeKb} KB)`);
