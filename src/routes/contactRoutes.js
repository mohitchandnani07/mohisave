import crypto from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { contactLimiter } from '../middleware/rateLimiter.js';
import { safeFetch } from '../utils/httpClient.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_CATEGORIES = new Set([
  'General Question',
  'Authorization & API Setup',
  'Technical Support',
  'Copyright / Rights Inquiry',
  'Bug Report',
  'Feature Request',
]);

export function createContactRouter() {
  const router = Router();

  router.post('/contact', contactLimiter, async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim();
    const category = String(req.body?.category || 'General Question').trim();
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();
    const relatedUrl = String(req.body?.relatedUrl || '').trim();

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_NAME',
        message: 'Please enter your name (2–80 characters).',
      });
    }

    if (!EMAIL_REGEX.test(email) || email.length > 120) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_EMAIL',
        message: 'Please provide a valid email address.',
      });
    }

    if (subject.length < 3 || subject.length > 140) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_SUBJECT',
        message: 'Please enter a brief subject (3–140 characters).',
      });
    }

    if (message.length < 10 || message.length > 3000) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Please write a message between 10 and 3,000 characters.',
      });
    }

    const safeCategory = VALID_CATEGORIES.has(category) ? category : 'General Question';
    const referenceId = `MS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const submission = {
      referenceId,
      name,
      email,
      category: safeCategory,
      subject,
      relatedUrl: relatedUrl.slice(0, 300),
      message,
      receivedAt: new Date().toISOString(),
    };

    if (env.contactWebhookUrl) {
      try {
        await safeFetch(env.contactWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(submission),
        });
      } catch (err) {
        console.warn('[MohiSave Contact Webhook Warning]', err.message);
      }
    } else {
      console.info(
        `[MohiSave Contact] ${referenceId} | ${safeCategory} | ${subject} (from ${email})`
      );
    }

    return res.status(201).json({
      ok: true,
      referenceId,
      message: `Thank you, ${name}! Your message has been received (Ref: ${referenceId}).`,
    });
  });

  return router;
}
