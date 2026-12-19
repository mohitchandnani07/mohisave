import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import { buildCorsMiddleware, buildSecurityMiddleware } from './middleware/security.js';
import { generalApiLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createMediaRouter } from './routes/mediaRoutes.js';
import { createContactRouter } from './routes/contactRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '..', 'public');

const PAGE_ROUTES = {
  '/': 'index.html',
  '/about': 'about.html',
  '/how-it-works': 'how-it-works.html',
  '/privacy': 'privacy.html',
  '/contact': 'contact.html',
  '/terms': 'terms.html',
};

export function createApp(options = {}) {
  const { fetchImpl = fetch, allowLocalTest = false } = options;
  const app = express();

  // Required for HTTPS reverse proxies (Render, Railway, Cloudflare, Nginx)
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(buildSecurityMiddleware());
  app.use(buildCorsMiddleware());
  app.use(cookieParser());
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  // Keep service worker fresh so PWA updates reach mobile users quickly
  app.get('/sw.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(publicDir, 'sw.js'));
  });

  app.get('/manifest.webmanifest', (_req, res) => {
    res.type('application/manifest+json');
    res.sendFile(path.join(publicDir, 'manifest.webmanifest'));
  });

  app.use(
    express.static(publicDir, {
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  // Extensionless clean page routes
  Object.entries(PAGE_ROUTES).forEach(([routePath, fileName]) => {
    app.get(routePath, (_req, res) => {
      res.sendFile(path.join(publicDir, fileName));
    });
  });

  // API Routes
  app.use('/api', generalApiLimiter);
  app.use('/api', createHealthRouter());
  app.use('/api', createAuthRouter({ fetchImpl }));
  app.use('/api', createMediaRouter({ fetchImpl, allowLocalTest }));
  app.use('/api', createContactRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp();
