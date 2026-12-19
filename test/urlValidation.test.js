import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInstagramUrl } from '../src/services/instagramUrlService.js';

test('parses standard Instagram Reel URLs and strips tracking query params', () => {
  const res = parseInstagramUrl(
    'https://www.instagram.com/reel/Cx9AbCdEf12/?igsh=MzRlODBiNWFlZA=='
  );
  assert.equal(res.valid, true);
  assert.equal(res.kind, 'reel');
  assert.equal(res.shortcode, 'Cx9AbCdEf12');
  assert.equal(res.canonicalUrl, 'https://www.instagram.com/reel/Cx9AbCdEf12/');
  assert.equal(res.isStory, false);
});

test('normalizes /reels/ and /username/reel/ and /p/ and /tv/ URLs', () => {
  const r1 = parseInstagramUrl('https://instagram.com/reels/AbCd12345/');
  assert.equal(r1.valid, true);
  assert.equal(r1.canonicalUrl, 'https://www.instagram.com/reel/AbCd12345/');

  const r2 = parseInstagramUrl('https://www.instagram.com/creator_name/reel/ZxCvBnM99/');
  assert.equal(r2.valid, true);
  assert.equal(r2.ownerHint, 'creator_name');
  assert.equal(r2.shortcode, 'ZxCvBnM99');

  const r3 = parseInstagramUrl('instagr.am/p/PostCode123/');
  assert.equal(r3.valid, true);
  assert.equal(r3.kind, 'post');
  assert.equal(r3.canonicalUrl, 'https://www.instagram.com/p/PostCode123/');

  const r4 = parseInstagramUrl('https://m.instagram.com/tv/TvCode987/');
  assert.equal(r4.valid, true);
  assert.equal(r4.kind, 'tv');
});

test('parses Story URLs and flags isStory', () => {
  const res = parseInstagramUrl('https://www.instagram.com/stories/mohit_creator/33123456789012345/');
  assert.equal(res.valid, true);
  assert.equal(res.kind, 'story');
  assert.equal(res.isStory, true);
});

test('rejects non-Instagram hosts, profile URLs, and unsafe protocols', () => {
  assert.equal(parseInstagramUrl('').valid, false);
  assert.equal(parseInstagramUrl('https://example.com/reel/AbCd12345/').valid, false);
  assert.equal(parseInstagramUrl('https://www.instagram.com/username/').valid, false);
  assert.equal(parseInstagramUrl('javascript:alert(1)').valid, false);
  assert.equal(parseInstagramUrl('https://user:pass@www.instagram.com/reel/AbCd12345/').valid, false);
});
