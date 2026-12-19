import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { buildSampleMp4Buffer } from './mp4Metadata.test.js';

function startHttpServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('end-to-end API routes, OAuth token flow, MP4 probe, and Range streaming', async () => {
  const sampleMp4 = buildSampleMp4Buffer({ width: 1080, height: 1920, durationSeconds: 9 });

  // Local mock CDN serving the sample MP4 with full HTTP Range support
  const cdn = await startHttpServer((req, res) => {
    if (req.url === '/video/test-reel.mp4') {
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');

      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', String(sampleMp4.length));
        res.statusCode = 200;
        res.end();
        return;
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const start = Number.parseInt(match[1], 10);
          const end = match[2] ? Math.min(Number.parseInt(match[2], 10), sampleMp4.length - 1) : sampleMp4.length - 1;
          const slice = sampleMp4.subarray(start, end + 1);
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${sampleMp4.length}`);
          res.setHeader('Content-Length', String(slice.length));
          res.end(slice);
          return;
        }
      }

      res.statusCode = 200;
      res.setHeader('Content-Length', String(sampleMp4.length));
      res.end(sampleMp4);
      return;
    }

    res.statusCode = 404;
    res.end();
  });

  // Mock fetch handling graph.instagram.com while delegating local CDN fetches to real fetch
  const mockFetch = async (url, options) => {
    const strUrl = String(url);
    if (strUrl.startsWith('https://graph.instagram.com/')) {
      if (strUrl.includes('/me?')) {
        return new Response(
          JSON.stringify({ user_id: '9001', username: 'mohit_creator', account_type: 'CREATOR' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (strUrl.includes('/me/media')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'media_1',
                caption: 'Sunrise Reel',
                media_type: 'VIDEO',
                media_product_type: 'REELS',
                media_url: `${cdn.baseUrl}/video/test-reel.mp4`,
                permalink: 'https://www.instagram.com/reel/TestReel123/',
                timestamp: '2026-12-01T10:00:00Z',
                username: 'mohit_creator',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }
    return fetch(url, options);
  };

  const app = createApp({ fetchImpl: mockFetch, allowLocalTest: true });
  const appHost = await startHttpServer(app);

  try {
    // 1. Health & all 6 HTML pages
    const healthRes = await fetch(`${appHost.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.service, 'MohiSave');

    for (const page of ['/', '/about.html', '/how-it-works.html', '/privacy.html', '/contact.html', '/terms.html']) {
      const pageRes = await fetch(`${appHost.baseUrl}${page}`);
      assert.equal(pageRes.status, 200, `Expected 200 for ${page}`);
    }

    // 2. Reject invalid Instagram URL
    const invalidAnalyze = await fetch(`${appHost.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://not-instagram.example/video/123' }),
    });
    assert.equal(invalidAnalyze.status, 400);

    // 3. Honest unauthenticated state returns zero fake qualities
    const unauthAnalyze = await fetch(`${appHost.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.instagram.com/reel/TestReel123/' }),
    });
    assert.equal(unauthAnalyze.status, 200);
    const unauthJson = await unauthAnalyze.json();
    assert.equal(unauthJson.status, 'authorization_required');
    assert.equal(unauthJson.qualities.length, 0);

    // 4. Connect Graph API token -> stores encrypted HttpOnly cookie
    const tokenRes = await fetch(`${appHost.baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: 'IGQVJ_MOCK_VALID_GRAPH_TOKEN_1234567890' }),
    });
    assert.equal(tokenRes.status, 200);
    const cookieHeader = tokenRes.headers.get('set-cookie');
    assert.ok(cookieHeader && cookieHeader.includes('mohisave_session='));
    const sessionCookie = cookieHeader.split(';')[0];

    // 5. Analyze authorized user Reel -> real dimensions & verified download token
    const authAnalyze = await fetch(`${appHost.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ url: 'https://www.instagram.com/reel/TestReel123/?igsh=abc' }),
    });
    assert.equal(authAnalyze.status, 200);
    const authJson = await authAnalyze.json();
    assert.equal(authJson.status, 'authorized_download');
    assert.equal(authJson.qualities.length, 1);
    assert.equal(authJson.qualities[0].label, 'Original Quality');
    assert.equal(authJson.qualities[0].resolution, '1080×1920');
    assert.equal(authJson.qualities[0].sizeBytes, sampleMp4.length);
    assert.equal(authJson.qualities[0].supportsResume, true);

    // 6. Full download stream + HTTP Range partial download
    const downloadUrl = `${appHost.baseUrl}${authJson.qualities[0].downloadUrl}`;
    const fullRes = await fetch(downloadUrl);
    assert.equal(fullRes.status, 200);
    const downloadedBuf = Buffer.from(await fullRes.arrayBuffer());
    assert.deepEqual(downloadedBuf, sampleMp4);

    const rangeRes = await fetch(downloadUrl, {
      headers: { Range: 'bytes=10-29' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), `bytes 10-29/${sampleMp4.length}`);
    const partialBuf = Buffer.from(await rangeRes.arrayBuffer());
    assert.deepEqual(partialBuf, sampleMp4.subarray(10, 30));

    // 7. Reject tampered download token
    const badDownload = await fetch(`${appHost.baseUrl}/api/download?token=tampered.token`);
    assert.equal(badDownload.status, 400);

    // 8. Contact endpoint validation & creation
    const contactRes = await fetch(`${appHost.baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mohit',
        email: 'mohit@example.com',
        category: 'General Question',
        subject: 'Testing MohiSave',
        message: 'Checking that the contact endpoint works cleanly.',
      }),
    });
    assert.equal(contactRes.status, 201);
    const contactJson = await contactRes.json();
    assert.equal(contactJson.ok, true);
    assert.match(contactJson.referenceId, /^MS-/);
  } finally {
    cdn.server.close();
    appHost.server.close();
  }
});
