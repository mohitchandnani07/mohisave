import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  cleanupExpiredTempFiles,
  createTempFilePath,
  ensureTempDir,
  getTempStats,
  removeTempFile,
} from '../src/services/tempStorageService.js';

test('cleans up expired temporary files while keeping recent files', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mohisave-test-'));
  try {
    await ensureTempDir(dir);
    const oldFile = createTempFilePath('old', 'mp4', dir);
    const freshFile = createTempFilePath('fresh', 'mp4', dir);

    await fs.writeFile(oldFile, Buffer.from('old-bytes'));
    await fs.writeFile(freshFile, Buffer.from('fresh-bytes'));

    // Set mtime of oldFile to 2 hours ago
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await fs.utimes(oldFile, twoHoursAgo, twoHoursAgo);

    const summary = await cleanupExpiredTempFiles({
      dirPath: dir,
      ttlMs: 30 * 60 * 1000,
    });

    assert.equal(summary.removed, 1);
    assert.equal(summary.retained, 1);

    const stats = await getTempStats(dir);
    assert.equal(stats.fileCount, 1);

    assert.equal(await removeTempFile(freshFile), true);
    assert.equal(await removeTempFile(freshFile), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
