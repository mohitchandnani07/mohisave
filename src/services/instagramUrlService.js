const ALLOWED_INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
  'www.instagr.am',
]);

const SHORTCODE_REGEX = /^[A-Za-z0-9_-]{5,45}$/;
const USERNAME_REGEX = /^[A-Za-z0-9._]{1,30}$/;
const STORY_ID_REGEX = /^\d{5,30}$/;

const RESERVED_ROOT_SEGMENTS = new Set([
  'accounts',
  'explore',
  'direct',
  'reels',
  'reel',
  'p',
  'tv',
  'stories',
  'about',
  'legal',
  'api',
  'oauth',
  'developer',
]);

export function parseInstagramUrl(rawInput) {
  if (typeof rawInput !== 'string') {
    return { valid: false, error: 'Please provide an Instagram URL as text.' };
  }

  let candidate = rawInput.trim();
  if (!candidate) {
    return { valid: false, error: 'Please paste an Instagram Reel or video URL.' };
  }

  if (candidate.length > 2048) {
    return { valid: false, error: 'The provided URL is too long.' };
  }

  // Allow users pasting without scheme like "instagram.com/reel/..."
  if (/^(www\.|m\.)?(instagram\.com|instagr\.am)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      error: 'That does not look like a valid web URL. Example: https://www.instagram.com/reel/CODE/',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only HTTP/HTTPS Instagram URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Invalid URL format.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_INSTAGRAM_HOSTS.has(hostname)) {
    return {
      valid: false,
      error: 'Please enter a valid Instagram URL (instagram.com or instagr.am).',
    };
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    return {
      valid: false,
      error: 'Please paste a specific Instagram Reel, Post (/p/), or Video (/tv/) URL.',
    };
  }

  // Handle share links or classic links:
  // /reel/<shortcode>
  // /reels/<shortcode>
  // /p/<shortcode>
  // /tv/<shortcode>
  // /<username>/reel/<shortcode>
  // /<username>/p/<shortcode>
  // /stories/<username>/<storyId>
  let kind = null;
  let shortcode = null;
  let ownerHint = null;

  const first = segments[0].toLowerCase();

  if ((first === 'reel' || first === 'reels' || first === 'p' || first === 'tv') && segments[1]) {
    kind = first === 'reels' ? 'reel' : first === 'p' ? 'post' : first;
    shortcode = segments[1];
  } else if (
    segments.length >= 3 &&
    !RESERVED_ROOT_SEGMENTS.has(first) &&
    USERNAME_REGEX.test(segments[0]) &&
    ['reel', 'reels', 'p', 'tv'].includes(segments[1].toLowerCase())
  ) {
    ownerHint = segments[0];
    const typeSeg = segments[1].toLowerCase();
    kind = typeSeg === 'reels' ? 'reel' : typeSeg === 'p' ? 'post' : typeSeg;
    shortcode = segments[2];
  } else if (first === 'stories' && segments.length >= 3 && USERNAME_REGEX.test(segments[1])) {
    ownerHint = segments[1];
    const storyId = segments[2];
    if (!STORY_ID_REGEX.test(storyId)) {
      return { valid: false, error: 'Invalid Instagram Story link format.' };
    }
    return {
      valid: true,
      kind: 'story',
      shortcode: storyId,
      ownerHint,
      canonicalUrl: `https://www.instagram.com/stories/${ownerHint}/${storyId}/`,
      isStory: true,
    };
  } else if (first === 'share' && segments.length >= 2) {
    // Support Instagram share shortlinks such as /share/reel/<id> or /share/<id>
    const subType = segments[1].toLowerCase();
    if ((subType === 'reel' || subType === 'p') && segments[2] && SHORTCODE_REGEX.test(segments[2])) {
      kind = subType === 'p' ? 'post' : 'reel';
      shortcode = segments[2];
    } else if (SHORTCODE_REGEX.test(segments[1])) {
      kind = 'reel';
      shortcode = segments[1];
    }
  }

  if (!kind || !shortcode || !SHORTCODE_REGEX.test(shortcode)) {
    return {
      valid: false,
      error:
        'Unsupported Instagram link. Paste a direct Reel (/reel/...), Post (/p/...), or IGTV (/tv/...) URL.',
    };
  }

  const canonicalPathSegment = kind === 'post' ? 'p' : kind;
  const canonicalUrl = `https://www.instagram.com/${canonicalPathSegment}/${shortcode}/`;

  return {
    valid: true,
    kind,
    shortcode,
    ownerHint,
    canonicalUrl,
    isStory: false,
  };
}
