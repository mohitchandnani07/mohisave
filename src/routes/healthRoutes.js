import { Router } from 'express';
import { getCapabilities, getPublicBaseUrl } from '../config/env.js';
import { getTempStats } from '../services/tempStorageService.js';
import { getInstagramSession } from '../utils/sessionCookie.js';

export function createHealthRouter() {
  const router = Router();

  router.get('/health', async (req, res) => {
    const tempStats = await getTempStats();
    res.json({
      ok: true,
      service: 'MohiSave',
      tagline: 'Save Your Moments, Your Way.',
      version: '1.0.0',
      uptimeSeconds: Math.round(process.uptime()),
      publicBaseUrl: getPublicBaseUrl(req),
      capabilities: getCapabilities(),
      tempStats,
    });
  });

  router.get('/capabilities', (req, res) => {
    const session = getInstagramSession(req);
    res.json({
      ok: true,
      capabilities: getCapabilities(),
      authenticated: Boolean(session),
      user: session
        ? {
            username: session.username,
            accountType: session.accountType,
            tokenSource: session.tokenSource || 'oauth',
          }
        : null,
    });
  });

  return router;
}
