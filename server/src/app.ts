import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { DbAdapter } from './db/adapter.js';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRoutes } from './routes/auth.routes.js';
import { userRoutes } from './routes/users.routes.js';
import { departmentRoutes } from './routes/departments.routes.js';
import { sessionRoutes } from './routes/sessions.routes.js';
import { universityRoutes } from './routes/universities.routes.js';
import { importRoutes } from './routes/import.routes.js';
import { courseRoutes } from './routes/courses.routes.js';
import { assignmentRoutes } from './routes/assignments.routes.js';
import { examRoutes } from './routes/exams.routes.js';
import { attendanceRoutes } from './routes/attendance.routes.js';
import { gradeRoutes } from './routes/grades.routes.js';
import { documentRoutes } from './routes/documents.routes.js';
import { aiRoutes } from './routes/ai.routes.js';
import { notificationRoutes } from './routes/notifications.routes.js';
import { announcementRoutes } from './routes/announcements.routes.js';
import { searchRoutes } from './routes/search.routes.js';
import { dashboardRoutes } from './routes/dashboard.routes.js';
import { analyticsRoutes } from './routes/analytics.routes.js';
import { logger } from './utils/logger.js';

export function createApp(db: DbAdapter): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false, // API-only server; the SPA is served separately
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.clientOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Not allowed by CORS'));
      },
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => {
    if (!config.isTest) logger.debug(`${req.method} ${req.path}`);
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes(db));
  app.use('/api/users', userRoutes(db));
  app.use('/api/departments', departmentRoutes(db));
  app.use('/api/academic-sessions', sessionRoutes(db));
  app.use('/api/universities', universityRoutes(db));
  app.use('/api/import', importRoutes(db));
  app.use('/api/courses', courseRoutes(db));
  app.use('/api/assignments', assignmentRoutes(db));
  app.use('/api/exams', examRoutes(db));
  app.use('/api/attendance', attendanceRoutes(db));
  app.use('/api/grades', gradeRoutes(db));
  app.use('/api/documents', documentRoutes(db));
  app.use('/api/ai', aiRoutes(db));
  app.use('/api/notifications', notificationRoutes(db));
  app.use('/api/announcements', announcementRoutes(db));
  app.use('/api/search', searchRoutes(db));
  app.use('/api/dashboard', dashboardRoutes(db));
  app.use('/api/analytics', analyticsRoutes(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
