import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

let cleanupTimer = null;

export async function ensureTempDir(dirPath = env.tempDir) {
  await fs.mkdir(dirPath, { recursive: true });
  return dirPath;
}

export function createTempFilePath(prefix = 'media', ext = 'tmp', dirPath = env.tempDir) {
  const safeExt = String(ext).replace(/[^a-z0-9]/gi, '').toLowerCase() || 'tmp';
  const safePrefix = String(prefix).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'media';
  const id = crypto.randomBytes(8).toString('hex');
  return path.join(dirPath, `${safePrefix}-${Date.now()}-${id}.${safeExt}`);
}

export async function removeTempFile(filePath) {
  if (!filePath) return false;
  try {
    await fs.unlink(filePath);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

export async function cleanupExpiredTempFiles(options = {}) {
  const {
    dirPath = env.tempDir,
    ttlMs = env.tempFileTtlMs,
    now = Date.now(),
  } = options;

  let removed = 0;
  let retained = 0;

  try {
    await ensureTempDir(dirPath);
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(dirPath, entry.name);
      try {
        const stats = await fs.stat(fullPath);
        if (now - stats.mtimeMs >= ttlMs) {
          await fs.unlink(fullPath);
          removed += 1;
        } else {
          retained += 1;
        }
      } catch {
        // Ignore race conditions with concurrent deletions
      }
    }
  } catch {
    return { removed: 0, retained: 0 };
  }

  return { removed, retained };
}

export async function getTempStats(dirPath = env.tempDir) {
  try {
    await ensureTempDir(dirPath);
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    let fileCount = 0;
    let totalBytes = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const stats = await fs.stat(path.join(dirPath, entry.name));
      fileCount += 1;
      totalBytes += stats.size;
    }
    return { fileCount, totalBytes };
  } catch {
    return { fileCount: 0, totalBytes: 0 };
  }
}

export function startTempCleanupScheduler() {
  if (cleanupTimer) return cleanupTimer;
  ensureTempDir().then(() => cleanupExpiredTempFiles()).catch(() => {});
  cleanupTimer = setInterval(() => {
    cleanupExpiredTempFiles().catch(() => {});
  }, env.tempCleanupIntervalMs);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
  return cleanupTimer;
}

export function stopTempCleanupScheduler() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
