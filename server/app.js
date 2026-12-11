import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { auth } from './auth.js';
import { HttpError } from './util.js';
import { verifyWebhook } from './razorpay.js';
import { handleWebhook } from './payments.js';
import authRoutes from './routes/auth.js';
import skinRoutes from './routes/skin.js';
import planRoutes from './routes/plan.js';
import directory from './routes/directory.js';
import shop, { orderRouter } from './routes/shop.js';
import bookings from './routes/bookings.js';
import payments from './routes/payments.js';
import misc from './routes/misc.js';
import { portal } from './routes/portal.js';
import staff from './routes/staff.js';
import publicRoutes from './routes/public.js';
import ingredient from './routes/ingredient.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://checkout.razorpay.com'],
        frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
        connectSrc: ["'self'", 'https://lumberjack.razorpay.com', 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        mediaSrc: ["'self'", 'blob:'],
        formAction: ["'self'", 'https://api.razorpay.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }));

  // Razorpay webhook needs the raw body for signature verification
  app.post('/api/webhooks/razorpay', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    if (!verifyWebhook(req.body, req.get('x-razorpay-signature'))) return res.status(400).json({ error: 'bad signature' });
    try {
      await handleWebhook(JSON.parse(req.body.toString('utf8')));
    } catch (e) {
      console.error('webhook error', e);
      return res.status(500).json({ error: 'retry' });
    }
    res.json({ ok: true });
  });

  app.use(express.json({ limit: '200kb' }));
  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  app.use('/api/auth', authRoutes);
  app.use('/api/payments', auth, payments);
  app.use('/api/skin', auth, skinRoutes);
  app.use('/api/plan', auth, planRoutes);
  app.use('/api/bookings', auth, bookings);
  app.use('/api/orders', auth, orderRouter);
  app.use('/api/portal', auth, portal);
  app.use('/api/staff', staff);
  app.use('/api/public', publicRoutes);
  app.use('/api/v1', ingredient);
  app.use('/api/shop', shop);        // catalogue is public; orders are not
  app.use('/api/directory', directory);
  app.use('/api', auth, misc);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  app.use(['/staff', '/superadmin'], (_req, res, next) => { res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' }); next(); });
  app.use(express.static(path.join(here, '..', 'web'), { extensions: ['html'], maxAge: config.isProd ? '1h' : 0 }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, requestId: _req.id, ...err.extra });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.', code: 'input_too_large', requestId: _req.id });
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Photo is too large (max 6 MB)' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err?.error?.description) return res.status(502).json({ error: 'Payment provider error: ' + err.error.description });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
