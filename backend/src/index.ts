import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import fs from 'fs';
import { env } from './config/env';
import { pool } from './db/pool';
import { authenticate } from './middleware/auth';
import authRoutes from './routes/auth';
import counterRoutes from './routes/counter';
import dashboardRoutes from './routes/dashboard';
import inventoryRoutes from './routes/inventory';
import locationRoutes from './routes/locations';
import reportRoutes from './routes/reports';
import sessionRoutes from './routes/sessions';
import systemRoutes from './routes/system';
import userRoutes from './routes/users';
import { startScheduler } from './services/scheduler';
import { resequenceOpenSessions } from './services/workflow';
import { errorHandler } from './utils/http';

const app = express();
app.set('trust proxy', 'loopback');
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors({ origin: env.corsOrigin, exposedHeaders: ['Content-Disposition'] }));
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true, time: new Date() });
});

app.use('/api/auth', authRoutes);
app.use('/api', authenticate, [
  dashboardRoutes, locationRoutes, userRoutes, inventoryRoutes, sessionRoutes, counterRoutes, reportRoutes, systemRoutes,
]);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// In production the API also serves the built app from frontend/dist. Any other path gets
// index.html, so links into the app still work after a page refresh.
const web = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(web)) {
  app.use(express.static(web));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(web, 'index.html')));
}

app.use(errorHandler);

app.listen(env.port, () => {
  console.log(`CPSTL IMS API listening on http://localhost:${env.port}`);
  startScheduler(env.schedulerIntervalSeconds);
  // Puts open stock counts in walking order (e.g. those planned before it existed). Counts already in order don't change.
  resequenceOpenSessions().catch((e) => console.error('[startup] walking order', e));
});
