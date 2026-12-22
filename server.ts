import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/server/routes/api.ts';
import {
  backfillMissingOrganisationSubscriptions,
  runSubscriptionLifecycleJob,
} from './src/server/billing/subscriptions.ts';
import { auditProductionRevocationStartup } from './src/server/routes/platform.ts';
import { platformTelemetryMiddleware } from './src/server/platformTelemetry.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function scheduleSubscriptionLifecycleTimer() {
  if (process.env.NODE_ENV === 'test') return;
  if (!process.env.SQL_HOST && !process.env.DATABASE_URL) return;

  let running = false;
  const executeSafe = async () => {
    if (running) return;
    running = true;
    try {
      await runSubscriptionLifecycleJob({
        triggeredByName: 'System Scheduler',
        recordJobRow: true,
      });
    } catch (err) {
      console.warn('Scheduled subscription lifecycle check skipped:', (err as Error)?.message || err);
    } finally {
      running = false;
    }
  };

  const initialDelay = setTimeout(() => {
    void executeSafe();
  }, 45_000);
  initialDelay.unref();

  const periodicInterval = setInterval(() => {
    void executeSafe();
  }, 6 * 60 * 60 * 1000);
  periodicInterval.unref();
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const hmrDisabled = process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE);

  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && req.path.startsWith('/api')) {
      if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any).status === 400)) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      if (err.type === 'entity.too.large' || (err as any).status === 413) {
        res.status(413).json({ error: 'Request payload is too large.' });
        return;
      }
    }
    next(err);
  });

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', platformTelemetryMiddleware);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'asetra' });
  });

  app.use('/api', apiRouter);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  await auditProductionRevocationStartup();

  if (process.env.NODE_ENV !== 'test' && (process.env.SQL_HOST || process.env.DATABASE_URL)) {
    try {
      const backfill = await backfillMissingOrganisationSubscriptions();
      if (backfill.createdCount > 0) {
        console.log(
          `Provisioned default subscriptions (${backfill.defaultPlanCode}/${backfill.defaultStatus}) for ${backfill.createdCount} organisation(s).`
        );
      }
    } catch (err) {
      console.warn(
        'Startup subscription backfill skipped:',
        (err as Error)?.message || err
      );
    }
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`ASETRA server listening on port ${port}`);
    scheduleSubscriptionLifecycleTimer();
  });
}

startServer().catch((err) => {
  console.error('Failed to start ASETRA server:', err);
  process.exit(1);
});
