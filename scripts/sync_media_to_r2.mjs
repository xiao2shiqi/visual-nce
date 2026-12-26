#!/usr/bin/env node
/**
 * 增量同步 public/audio 与 public/images 到 Cloudflare R2 (visual-nce-media)。
 *
 * 用法：
 *   node scripts/sync_media_to_r2.mjs            # 增量上传（跳过已上传且未变更的文件）
 *   node scripts/sync_media_to_r2.mjs --force    # 强制全量重传
 *   node scripts/sync_media_to_r2.mjs --concurrency 12
 */

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MANIFEST_PATH = path.join(ROOT_DIR, '.r2-sync-manifest.json');
const WRANGLER_BIN = path.join(ROOT_DIR, 'node_modules', '.bin', 'wrangler');

const BUCKET = process.env.R2_BUCKET || 'visual-nce-media';
const TARGET_DIRS = ['audio', 'images'];
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const concIdx = args.indexOf('--concurrency');
const CONCURRENCY = concIdx !== -1 && args[concIdx + 1] ? Number(args[concIdx + 1]) : 16;

const MIME_TYPES = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.lrc': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

async function walk(dir) {
  const results = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return results;
    throw err;
  }
  for (const entry of entries) {
    if (entry.name === '.DS_Store' || entry.name.startsWith('._')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walk(full)));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

async function loadManifest() {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function saveManifest(manifest) {
  const tmp = `${MANIFEST_PATH}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(manifest, null, 2));
  await fs.rename(tmp, MANIFEST_PATH);
}

function uploadOne(key, filePath, retries = 3) {
  const contentType = getMimeType(filePath);
  const cliArgs = [
    'r2',
    'object',
    'put',
    `${BUCKET}/${key}`,
    '--file',
    filePath,
    '--content-type',
    contentType,
    '--cache-control',
    CACHE_CONTROL,
    '--remote',
  ];

  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      execFile(
        WRANGLER_BIN,
        cliArgs,
        { cwd: ROOT_DIR, maxBuffer: 1024 * 1024 },
        (err, stdout, stderr) => {
          if (!err) return resolve();
          if (n > 1) {
            setTimeout(() => attempt(n - 1), 1500 * (retries - n + 1));
          } else {
            reject(new Error(`Failed ${key}: ${stderr || stdout || err.message}`));
          }
        }
      );
    };
    attempt(retries);
  });
}

async function main() {
  const manifest = FORCE ? {} : await loadManifest();
  const files = [];

  const invalidNames = [];
  for (const sub of TARGET_DIRS) {
    const dir = path.join(PUBLIC_DIR, sub);
    const found = await walk(dir);
    for (const fullPath of found) {
      const rel = path.relative(PUBLIC_DIR, fullPath).split(path.sep).join('/');
      if (rel.includes('..')) {
        invalidNames.push(rel);
        continue;
      }
      const stat = await fs.stat(fullPath);
      const prev = manifest[rel];
      if (!FORCE && prev && prev.size === stat.size && prev.mtimeMs === Math.floor(stat.mtimeMs)) {
        continue;
      }
      files.push({ key: rel, fullPath, size: stat.size, mtimeMs: Math.floor(stat.mtimeMs) });
    }
  }

  if (invalidNames.length > 0) {
    console.error('ERROR: Filenames containing ".." trigger Cloudflare API WAF 403. Rename these files first:');
    for (const name of invalidNames) console.error(`  - public/${name}`);
    process.exit(1);
  }

  const total = files.length;
  console.log(`R2 bucket: ${BUCKET} | pending uploads: ${total} | concurrency: ${CONCURRENCY}`);
  if (total === 0) {
    console.log('Everything is already up to date.');
    return;
  }

  let index = 0;
  let completed = 0;
  let failed = [];
  const startTime = Date.now();

  const worker = async () => {
    while (true) {
      const i = index++;
      if (i >= total) break;
      const item = files[i];
      try {
        await uploadOne(item.key, item.fullPath);
        manifest[item.key] = { size: item.size, mtimeMs: item.mtimeMs };
        completed++;
        if (completed % 50 === 0 || completed === total) {
          await saveManifest(manifest);
          const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
          const pct = ((completed / total) * 100).toFixed(1);
          console.log(`[${completed}/${total}] ${pct}% (${elapsed}s) last: ${item.key}`);
        }
      } catch (err) {
        failed.push({ key: item.key, error: err.message });
        console.error(`ERROR ${item.key}: ${err.message}`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker()));
  await saveManifest(manifest);

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`Finished: ${completed}/${total} uploaded in ${elapsed}s, ${failed.length} failed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
