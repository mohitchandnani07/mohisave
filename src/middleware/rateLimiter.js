import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

function createLimiter({ max, windowMs = env.rateLimitWindowMs, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message,
      });
    },
  });
}

export const generalApiLimiter = createLimiter({
  max: env.rateLimitMaxRequests,
  message: 'Too many requests from this network. Please wait a few minutes and try again.',
});

export const analyzeLimiter = createLimiter({
  max: env.analyzeRateLimitMax,
  message: 'Too many video analysis requests. Please wait a bit before analyzing more links.',
});

export const downloadLimiter = createLimiter({
  max: env.downloadRateLimitMax,
  message: 'Too many download stream requests. Please wait a moment and try again.',
});

export const contactLimiter = createLimiter({
  max: 8,
  windowMs: 15 * 60 * 1000,
  message: 'Too many contact messages sent recently. Please try again later.',
});
