import './server/asyncRoutes.ts';
import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import { reportError } from './server/services/alerts.ts';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { db, UPLOAD_ROOT, runMigrations, seedDatabaseIfEmpty } from './server/db.ts';
import { runEnterpriseMigrations } from './server/migrations.ts';
import { startWorker } from './server/services/jobs.ts';
import { registerEmailJobs } from './server/services/emailOnboarding.ts';
import { registerUploadJobs, encryptLegacyDocuments } from './server/services/uploadProcessing.ts';
import uploadsRoutes from './server/routes/uploads.ts';
import authRoutes from './server/routes/auth.ts';
import recordsRoutes from './server/routes/records.ts';
import adminRoutes from './server/routes/admin.ts';
import { patientRouter as sharingRoutes, accessRouter as accessRoutes } from './server/routes/sharing.ts';
import publicRoutes from './server/routes/public.ts';
import hospitalRoutes from './server/routes/hospital.ts';
import appointmentRoutes from './server/routes/appointments.ts';
import { compressIdleDocuments } from './server/services/compression.ts';
import insurerRoutes from './server/routes/insurer.ts';
import meRoutes from './server/routes/me.ts';
import adminEmailRoutes from './server/routes/adminEmail.ts';
import notificationRoutes from './server/routes/notifications.ts';

// A failed background task (for example a document-processing worker) must never take the whole
// service down for every user: log a short, non-sensitive line and keep serving.
process.on('uncaughtException', (err) => {
  console.error('[fatal-guard] uncaught exception:', err instanceof Error ? err.name : 'unknown error');
  reportError('uncaught exception', err instanceof Error ? err.name : 'unknown');
});
process.on('unhandledRejection', (reason) => {
  console.error('[fatal-guard] unhandled rejection:', reason instanceof Error ? reason.name : 'unknown reason');
  reportError('unhandled rejection', reason instanceof Error ? reason.name : 'unknown');
});

async function startServer() {
  // Initialize SQLite normalized schema and synthetic demo seed data
  runMigrations();
  runEnterpriseMigrations();
  seedDatabaseIfEmpty();
  registerUploadJobs();
  registerEmailJobs();
  await encryptLegacyDocuments();
  // Idle-file compression: once a day, plus shortly after start.
  const runCompression = () => compressIdleDocuments().then((r) => { if (r.compressed) console.log(`[storage] compressed ${r.compressed} idle file(s), saved ${r.saved_bytes} bytes`); }).catch(() => {});
  setTimeout(runCompression, 120_000).unref();
  setInterval(runCompression, 24 * 3600_000).unref();
  startWorker();

  const app = express();
  const isProdEnv = process.env.NODE_ENV === 'production';

  // Optional privacy analytics (Umami Cloud free tier, no card): cookieless, no personal data,
  // respects Do Not Track, and loads only on the pages in PUBLIC_ANALYTICS_PAGES.
  const ANALYTICS_ID = /^[0-9a-f-]{36}$/.test(process.env.PUBLIC_ANALYTICS_ID || '')
    ? (process.env.PUBLIC_ANALYTICS_ID as string)
    : '';
  const PUBLIC_ANALYTICS_PAGES = new Set(['/', '/login', '/register', '/forgot-password']);
  const ANALYTICS_TAG = ANALYTICS_ID
    ? `<script defer src="https://cloud.umami.is/script.js" data-website-id="${ANALYTICS_ID}" data-do-not-track="true"></script>`
    : '';
  let INDEX_HTML = '';
  try {
    INDEX_HTML = fs.readFileSync(path.resolve(process.cwd(), 'dist', 'index.html'), 'utf8');
  } catch { /* dev mode: dist may not exist yet */ }
  app.disable('x-powered-by');
  // Behind the hosting platform's reverse proxy the real client IP arrives in X-Forwarded-For.
  // Without this every visitor shares the proxy's IP, so rate limits (and audit-log IPs) would be
  // shared by all users. TRUST_PROXY_HOPS can be set to 0 when running without a proxy.
  const trustHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  if (trustHops > 0) app.set('trust proxy', trustHops);
  // Gzip text responses (the app bundle, JSON). Already-compressed downloads are skipped automatically.
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // The demo is a top-level app only; never allow it to be framed.
    res.setHeader('X-Frame-Options', 'DENY');
    // QR scanning needs the camera on our own origin; nothing else does.
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (isProdEnv) {
      // Browsers only honour HSTS over HTTPS; the hosting platform terminates TLS.
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
      // Content-Security-Policy for the shipped single-page app: scripts only from our own origin,
      // Google Fonts (already used by the page) for styles/fonts, no plugins, no framing.
      // The privacy analytics host (Umami, cookieless) is allowed only when PUBLIC_ANALYTICS_ID is set.
      const analyticsHost = ANALYTICS_ID ? ' https://cloud.umami.is' : '';
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          `script-src 'self'${analyticsHost}`,
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' data: https://fonts.gstatic.com",
          "img-src 'self' data: blob:",
          "media-src 'self' blob:",
          `connect-src 'self'${analyticsHost}`,
          "worker-src 'self' blob:",
          "frame-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'",
        ].join('; ')
      );
    }
    next();
  });

  // API responses can contain medical data: never let browsers or proxies cache them.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Readiness: database answers and the storage directory is writable. Safe to expose: no data, no versions.
  app.get('/api/health/ready', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      const probe = path.join(UPLOAD_ROOT, '.ready-probe');
      fs.writeFileSync(probe, String(Date.now()));
      fs.rmSync(probe, { force: true });
      res.json({ ready: true });
    } catch {
      res.status(503).json({ ready: false });
    }
  });

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SWASTHYA API',
    });
  });

  // Modular API Routers
  app.use('/api/auth', authRoutes);
  app.use('/api/records', recordsRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/uploads', uploadsRoutes);
  app.use('/api/sharing', sharingRoutes);
  app.use('/api/access', accessRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/public', publicRoutes);
app.use('/api/hospital', hospitalRoutes);
  app.use('/api/appointments', appointmentRoutes);
app.use('/api/insurer', insurerRoutes);
  app.use('/api/admin/email', adminEmailRoutes);
  app.use('/api/notifications', notificationRoutes);

  // Unknown API routes return JSON instead of falling through to the HTML app shell.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // Global API error fallback. Client mistakes (bad JSON, oversized body/upload, rejected file)
  // get a precise 4xx message; anything unexpected is logged server-side and returned as a generic
  // message so internal details (SQL errors, file paths, stack traces) never reach the client.
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const e = err as { status?: number; statusCode?: number; type?: string; name?: string; code?: string; message?: string };
    if (res.headersSent) return res.end();
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    if (e?.type === 'entity.too.large' || e?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Request or file is too large (uploads are limited to 10 MB).' });
    }
    if (e?.name === 'MulterError') return res.status(400).json({ error: 'Invalid upload request.' });
    const status = e?.status ?? e?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500 && e?.message) {
      return res.status(status).json({ error: e.message });
    }
    console.error('[api-error]', e?.name || 'Error', e?.code || '');
    reportError('server error on an API call', e?.name || 'Error', e?.code || '');
    res.status(500).json({ error: 'Unexpected server error. Please try again.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    // Vite fingerprints everything under /assets, so it can be cached for a year; the HTML shell
    // must always be revalidated so users pick up new deployments.
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`) && !filePath.includes(`${path.sep}assets${path.sep}aistudio${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      // Privacy analytics (Umami: cookieless, no personal data, honours Do Not Track) is injected
      // ONLY on the public marketing/auth pages. Patient, admin and viewer screens never get it.
      if (!ANALYTICS_ID || !INDEX_HTML || !PUBLIC_ANALYTICS_PAGES.has(req.path)) {
        res.sendFile(path.join(distDir, 'index.html'));
        return;
      }
      const html = INDEX_HTML.replace('</head>', `${ANALYTICS_TAG}</head>`);
      res.type('html').send(html);
    });
  }

  // Graceful shutdown on platform restarts/deploys: Railway sends SIGTERM before replacing the
  // container; exiting 0 keeps the redeploy from being reported as a crash. Registered before
  // listen so a signal during a slow boot also exits cleanly.
  let server: ReturnType<typeof app.listen> | null = null;
  const shutdown = () => {
    if (!server) return process.exit(0);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  const port = Number(process.env.PORT) || 3000;
  server = app.listen(port, '0.0.0.0', () => {
    console.log(`SWASTHYA server running on http://0.0.0.0:${port}`);
  });
  // Slow-client protection (slowloris).
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 65_000;
}

startServer().catch((err) => {
  console.error('Failed to start SWASTHYA server:', err);
  process.exit(1);
});
