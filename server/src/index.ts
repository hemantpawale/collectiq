import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Server as SocketIOServer } from 'socket.io';
import authRoutes from './routes/auth.ts';
import onboardingRoutes from './routes/onboarding.ts';
import dashboardRoutes from './routes/dashboard.ts';
import accountRoutes from './routes/accounts.ts';
import allocationsApiRoutes from './routes/allocationsApi.ts';
import operationsRoutes from './routes/operations.ts';
import { authenticate, requireActiveSubscription } from './middleware/auth.ts';
import { createPortfolioRouter } from './routes/portfolios.ts';
import { createPortfolioSettingsRouter, startRevertPolicyScheduler } from './routes/portfolioSettings.ts';
import { createFieldWorkRouter } from './routes/fieldWork.ts';
import { createAgencyVoiceCallingRouter } from './routes/agencyVoiceCalling.ts';
import { createTasksAndPaymentsRouter } from './routes/tasksAndPayments.ts';
import { createReportsAndHistoryRouter } from './routes/reportsAndHistory.ts';
import { createInvoicesBillingRouter } from './routes/invoicesBilling.ts';
import { createAutoDialAndRemindersRouter } from './routes/autoDialAndReminders.ts';
import { cleanupExpiredFieldExports, ensureFieldWorkTables } from './services/fieldWorkStore.ts';
import { startExpirySchedulers } from './services/expiryScheduler.ts';
import { setupRealtime } from './socket/realtime.ts';
import { mockDb } from './data/mockDb.ts';
import {
  checkPostgresHealth,
  flushPostgresSave,
  getMaskedDatabaseHost,
  getPersistenceDiagnostics,
  getStorageMode,
  getTableRowCounts,
  initPersistence,
  initPostgresPersistence,
  saveDatabase,
  scheduleSaveDatabase,
} from './data/persistence.ts';
import { createTelephonyProvider, startRecordingFallbackSync } from './telephony/provider.ts';
import { createVobizWebhookRouter } from './telephony/webhooks.ts';
import { createCallLogsRouter, createDidRouter, createTelephonyRouter } from './telephony/routes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const CORS_ORIGIN = process.env.CORS_ORIGIN || process.env.CLIENT_ORIGIN || '';

function ensureSeeded() {
  // When DATABASE_URL is configured, defer initialization to initPostgresPersistence()
  // so an empty ephemeral container never writes a blank snapshot before Postgres loads.
  if (process.env.DATABASE_URL?.trim()) {
    return;
  }
  initPersistence();
  if (NODE_ENV === 'production' && getStorageMode() === 'ephemeral-json') {
    console.error(
      '[CRITICAL][DB] Running in production with ephemeral-json storage (DATABASE_URL not set and /var/data not mounted). Saved data will be lost on restart/redeploy!',
    );
  }
  console.log(
    `[Seed] Ready (${mockDb.accounts.length} accounts, ${mockDb.users.length} users, ${mockDb.agents.length} agents)`,
  );
}

ensureSeeded();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
  }),
);

const allowedOrigins = CORS_ORIGIN
  ? CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      `http://localhost:${PORT}`,
      `http://127.0.0.1:${PORT}`,
      ...(process.env.PUBLIC_BASE_URL ? [process.env.PUBLIC_BASE_URL.replace(/\/$/, '')] : []),
      'https://collectiq-kx6d.onrender.com',
    ];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else if (NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS origin not allowed'));
      }
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: '25mb' }));
app.use((err: { type?: string; status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({ error: 'File/payload exceeds the 25 MB maximum upload limit.' });
    return;
  }
  next(err);
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

// Guarantee every successful mutating API request persists to disk
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode < 400 && NODE_ENV !== 'test') {
        scheduleSaveDatabase(150);
      }
    });
  }
  next();
});

// Health checks (before static fallback)
app.get('/healthz', (_req, res) => {
  res.status(200).send('OK');
});

app.get('/api/health', async (_req, res) => {
  const pg = await checkPostgresHealth();
  const diag = getPersistenceDiagnostics();
  const mode = diag.storageMode;
  const dbOk = mode === 'postgresql' ? pg.connected && !diag.lastPgSaveError : true;
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    service: 'solvance-api',
    env: NODE_ENV,
    storage: mode,
    persistent: mode !== 'ephemeral-json',
    warning:
      NODE_ENV === 'production' && mode === 'ephemeral-json'
        ? 'Ephemeral JSON storage active. Configure DATABASE_URL (PostgreSQL) or /var/data Persistent Disk on Render to prevent data loss across restarts.'
        : diag.lastPgSaveError
          ? `PostgreSQL write error: ${diag.lastPgSaveError}`
          : undefined,
    dbHost: getMaskedDatabaseHost(),
    dbConnected: mode === 'postgresql' ? pg.connected : true,
    lastPgSavedAt: diag.lastPgSavedAt,
    counts: getTableRowCounts(),
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api', onboardingRoutes);
app.use('/api/dashboard', authenticate, requireActiveSubscription, dashboardRoutes);
app.use('/api/accounts', authenticate, requireActiveSubscription, accountRoutes);
app.use('/api', operationsRoutes);
app.use('/api', allocationsApiRoutes);

// Socket.IO
const io = new SocketIOServer(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
});

const ticker = setupRealtime(io);
app.use('/api/portfolios', authenticate, requireActiveSubscription, createPortfolioRouter(io));
app.use('/api/portfolio-settings', authenticate, requireActiveSubscription, createPortfolioSettingsRouter(io));
app.use('/api', createFieldWorkRouter(io));
app.use('/api', createTasksAndPaymentsRouter());
app.use('/api', createReportsAndHistoryRouter());
app.use('/api', createInvoicesBillingRouter());
startRevertPolicyScheduler(io);
const expirySchedulerTimer = NODE_ENV !== 'test' ? startExpirySchedulers() : null;
const fieldExportCleanupTimer =
  NODE_ENV !== 'test'
    ? setInterval(() => {
        cleanupExpiredFieldExports();
      }, 6 * 3600_000)
    : null;

// Telephony (VOBIZ Real-Time WebRTC & Webhooks)
const telephonyProvider = createTelephonyProvider(io);
app.use('/api', createAgencyVoiceCallingRouter(telephonyProvider));
app.use('/api', createAutoDialAndRemindersRouter(telephonyProvider, io));
const vobizWebhookRouter = createVobizWebhookRouter(io, telephonyProvider);
const telephonyRouter = createTelephonyRouter(telephonyProvider, io);
app.use('/webhooks/vobiz', vobizWebhookRouter);
app.use('/api/webhooks/vobiz', vobizWebhookRouter);
app.use('/api/telephony/webhook', vobizWebhookRouter);
app.use('/api/telephony', authenticate, requireActiveSubscription, telephonyRouter);
app.use('/api/call-logs', authenticate, requireActiveSubscription, createCallLogsRouter(telephonyProvider, io));
app.use('/api/dids', authenticate, requireActiveSubscription, createDidRouter(telephonyProvider));

const didSyncInterval =
  NODE_ENV !== 'test'
    ? setInterval(() => {
        void telephonyProvider.syncDids?.().catch(() => undefined);
      }, 10 * 60 * 1000)
    : null;

const recordingFallbackInterval =
  NODE_ENV !== 'test' ? startRecordingFallbackSync(telephonyProvider, io) : null;

// Serve built client static files & SPA fallback
const clientDistDir = path.resolve(__dirname, '../../dist');
if (fs.existsSync(path.join(clientDistDir, 'index.html'))) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io') || req.path.startsWith('/webhooks')) {
      return next();
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[API Error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

process.on('SIGTERM', () => {
  clearInterval(ticker);
  if (didSyncInterval) clearInterval(didSyncInterval);
  if (recordingFallbackInterval) clearInterval(recordingFallbackInterval);
  if (expirySchedulerTimer) clearInterval(expirySchedulerTimer);
  if (fieldExportCleanupTimer) clearInterval(fieldExportCleanupTimer);
  try {
    saveDatabase();
  } catch {
    // ignore shutdown save error
  }
  void flushPostgresSave().finally(() => {
    server.close();
  });
});

initPostgresPersistence()
  .then(() => ensureFieldWorkTables())
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Solvance (${NODE_ENV}, storage=${getStorageMode()}) listening on http://0.0.0.0:${PORT}`);
      if (NODE_ENV !== 'test' && process.env.PUBLIC_BASE_URL) {
        void telephonyProvider.ensureVobizProvisioned?.(process.env.PUBLIC_BASE_URL);
      }
    });
  })
  .catch((err) => {
    console.error('[FATAL] Database startup failed; refusing to serve requests:', err);
    process.exit(1);
  });
