import crypto from 'node:crypto';
import { Router } from 'express';
import { env, getCapabilities, getInstagramRedirectUri } from '../config/env.js';
import {
  buildInstagramAuthUrl,
  exchangeCodeForToken,
  fetchInstagramProfile,
  fetchUserVideoMedia,
} from '../services/instagramOAuthService.js';
import { createDownloadToken } from '../services/downloadTokenService.js';
import {
  clearInstagramSession,
  getInstagramSession,
  setInstagramSession,
  setOAuthStateCookie,
  verifyOAuthStateCookie,
} from '../utils/sessionCookie.js';

export function createAuthRouter({ fetchImpl = fetch } = {}) {
  const router = Router();

  router.get('/auth/status', (req, res) => {
    const session = getInstagramSession(req);
    res.json({
      ok: true,
      connected: Boolean(session),
      user: session
        ? {
            username: session.username,
            accountType: session.accountType,
            tokenSource: session.tokenSource || 'oauth',
          }
        : null,
      capabilities: getCapabilities(),
    });
  });

  router.get('/auth/instagram', (req, res) => {
    if (!env.instagramAppId || !env.instagramAppSecret) {
      return res.redirect('/?auth_error=oauth_not_configured');
    }

    const state = crypto.randomBytes(24).toString('hex');
    setOAuthStateCookie(res, req, state);
    const redirectUri = getInstagramRedirectUri(req);
    const authUrl = buildInstagramAuthUrl(redirectUri, state);
    return res.redirect(authUrl);
  });

  router.get('/auth/instagram/callback', async (req, res) => {
    const { code, state, error } = req.query;

    if (error) {
      return res.redirect(`/?auth_error=${encodeURIComponent(String(error))}`);
    }

    if (!verifyOAuthStateCookie(req, res, state)) {
      return res.redirect('/?auth_error=invalid_oauth_state');
    }

    if (!code || typeof code !== 'string') {
      return res.redirect('/?auth_error=missing_authorization_code');
    }

    try {
      const redirectUri = getInstagramRedirectUri(req);
      const tokenData = await exchangeCodeForToken(code, redirectUri, fetchImpl);
      const profile = await fetchInstagramProfile(tokenData.accessToken, fetchImpl);

      setInstagramSession(res, req, {
        accessToken: tokenData.accessToken,
        userId: profile.userId || tokenData.userId,
        username: profile.username,
        accountType: profile.accountType,
        expiresAt: tokenData.expiresAt,
        tokenSource: 'oauth',
      });

      return res.redirect('/?auth_connected=1');
    } catch (err) {
      console.error('[MohiSave OAuth Callback Error]', err.message);
      return res.redirect('/?auth_error=oauth_exchange_failed');
    }
  });

  router.post('/auth/token', async (req, res, next) => {
    try {
      if (!env.allowUserGraphToken) {
        return res.status(403).json({
          ok: false,
          code: 'TOKEN_LOGIN_DISABLED',
          message: 'Direct Graph API token sign-in is disabled by the server administrator.',
        });
      }

      const accessToken = String(req.body?.accessToken || '').trim();
      if (!accessToken || accessToken.length < 20 || accessToken.length > 512) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_ACCESS_TOKEN',
          message: 'Please paste a valid official Instagram Graph API access token.',
        });
      }

      const profile = await fetchInstagramProfile(accessToken, fetchImpl);
      setInstagramSession(res, req, {
        accessToken,
        userId: profile.userId,
        username: profile.username,
        accountType: profile.accountType,
        expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
        tokenSource: 'user_graph_token',
      });

      return res.json({
        ok: true,
        connected: true,
        user: {
          username: profile.username,
          accountType: profile.accountType,
          tokenSource: 'user_graph_token',
        },
      });
    } catch (err) {
      if (err.status === 401) {
        return res.status(401).json({
          ok: false,
          code: 'INVALID_INSTAGRAM_TOKEN',
          message: err.message,
        });
      }
      return next(err);
    }
  });

  router.get('/auth/my-media', async (req, res, next) => {
    try {
      const session = getInstagramSession(req);
      if (!session) {
        return res.status(401).json({
          ok: false,
          code: 'NOT_AUTHENTICATED',
          message: 'Connect your Instagram Professional account first to view your authorized videos.',
        });
      }

      const result = await fetchUserVideoMedia(session.accessToken, 24, fetchImpl);
      const videoItems = result.items
        .filter((item) => item.mediaType === 'VIDEO' || item.mediaType === 'CAROUSEL_ALBUM')
        .map((item) => {
          const thumbToken = item.thumbnailUrl
            ? createDownloadToken({
                url: item.thumbnailUrl,
                filename: `thumb-${item.id}.jpg`,
                ext: 'jpg',
                contentType: 'image/jpeg',
                maxBytes: 10 * 1024 * 1024,
              })
            : null;
          return {
            id: item.id,
            caption: item.caption,
            mediaType: item.mediaType,
            mediaProductType: item.mediaProductType,
            permalink: item.permalink,
            timestamp: item.timestamp,
            username: item.username || session.username,
            thumbnailUrl: thumbToken ? `/api/thumbnail?token=${encodeURIComponent(thumbToken)}` : null,
          };
        });

      return res.json({
        ok: true,
        username: session.username,
        items: videoItems,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/auth/logout', (req, res) => {
    clearInstagramSession(res, req);
    res.json({ ok: true, connected: false });
  });

  return router;
}
