import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';
import archiver from 'archiver';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildRoot = path.join(rootDir, 'build');
const sharedOut = path.join(buildRoot, 'shared');

const argTarget = process.argv[2];
const targets = argTarget ? [argTarget] : ['chromium', 'firefox'];

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function zipDir(sourceDir, outZipPath) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outZipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    output.on('close', () => resolve(archive.pointer()));
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}

async function main() {
  fs.rmSync(buildRoot, { recursive: true, force: true });
  fs.mkdirSync(sharedOut, { recursive: true });

  // 1. Build popup + options HTML/JS/CSS with relative base paths
  await viteBuild({
    root: path.join(rootDir, 'src'),
    base: './',
    plugins: [react()],
    css: {
      postcss: path.join(rootDir, 'postcss.config.cjs'),
    },
    build: {
      outDir: sharedOut,
      emptyOutDir: true,
      rollupOptions: {
        input: {
          popup: path.join(rootDir, 'src/popup/index.html'),
          options: path.join(rootDir, 'src/options/index.html'),
        },
        output: {
          entryFileNames: 'assets/[name].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
    logLevel: 'warn',
  });

  // 2. Build background worker as a standalone ES module
  await viteBuild({
    root: rootDir,
    build: {
      outDir: sharedOut,
      emptyOutDir: false,
      lib: {
        entry: path.join(rootDir, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'warn',
  });

  // 3. Copy generated icons into shared/icons
  copyDirSync(path.join(rootDir, 'src/assets'), path.join(sharedOut, 'icons'));

  // 4. Package each target browser family
  for (const target of targets) {
    const manifestPath = path.join(rootDir, `manifests/${target}.json`);
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Manifest not found for target: ${target}`);
    }
    const targetDir = path.join(buildRoot, target);
    copyDirSync(sharedOut, targetDir);
    fs.copyFileSync(manifestPath, path.join(targetDir, 'manifest.json'));

    const zipPath = path.join(buildRoot, `assetflow-${target}.zip`);
    const bytes = await zipDir(targetDir, zipPath);
    console.log(`Built ${target}: ${targetDir} and ${zipPath} (${(bytes / 1024).toFixed(1)} KB)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
