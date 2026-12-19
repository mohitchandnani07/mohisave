import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDownloadToken,
  sanitizeDownloadFilename,
  verifyDownloadToken,
} from '../src/services/downloadTokenService.js';

test('creates and verifies signed ephemeral download tokens', () => {
  const token = createDownloadToken(
    {
      url: 'https://cdn.example.com/reel.mp4',
      filename: 'my reel (1080p)',
      ext: 'mp4',
      contentType: 'video/mp4',
      expectedBytes: 123456,
    },
    { secret: 'test-secret-key-32-chars-minimum-len', ttlSeconds: 60 }
  );

  const verified = verifyDownloadToken(token, {
    secret: 'test-secret-key-32-chars-minimum-len',
  });
  assert.equal(verified.valid, true);
  assert.equal(verified.claims.url, 'https://cdn.example.com/reel.mp4');
  assert.equal(verified.claims.filename, 'my-reel-1080p.mp4');
});

test('rejects tampered or expired tokens', () => {
  const token = createDownloadToken(
    { url: 'https://cdn.example.com/reel.mp4', filename: 'clip.mp4' },
    { secret: 'secret-a', ttlSeconds: 60 }
  );

  assert.equal(verifyDownloadToken(`${token}x`, { secret: 'secret-a' }).valid, false);
  assert.equal(verifyDownloadToken(token, { secret: 'wrong-secret' }).valid, false);

  const expiredToken = createDownloadToken(
    { url: 'https://cdn.example.com/reel.mp4', filename: 'clip.mp4' },
    { secret: 'secret-a', ttlSeconds: -5 }
  );
  assert.equal(verifyDownloadToken(expiredToken, { secret: 'secret-a' }).valid, false);
});

test('sanitizes filenames safely', () => {
  assert.equal(sanitizeDownloadFilename('../../evil name?.mp4', 'mp4'), 'evil-name-.mp4');
});
