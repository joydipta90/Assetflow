import path from 'path';
import fs from 'fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { attachSession, verifyCsrf } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';

import setupRoutes from './modules/setup/setupRoutes';
import authRoutes from './modules/auth/authRoutes';
import orgRoutes from './modules/org/orgRoutes';
import userRoutes from './modules/users/userRoutes';
import assetRoutes from './modules/assets/assetRoutes';
import requestRoutes from './modules/requests/requestRoutes';
import deploymentRoutes from './modules/deployments/deploymentRoutes';
import messagingRoutes from './modules/messaging/messagingRoutes';
import notificationRoutes from './modules/notifications/notificationRoutes';
import auditRoutes from './modules/audit/auditRoutes';
import reportRoutes from './modules/reports/reportRoutes';
import systemRoutes from './modules/system/systemRoutes';
import extensionRoutes from './modules/extension/extensionRoutes';

export function createApp() {
  const app = express();

  if (env.trustProxy > 0) {
    app.set('trust proxy', env.trustProxy);
  }

  // Security headers
  app.use(
    helmet({
      contentSecurityPolicy: env.isProd
        ? {
            directives: {
              defaultSrc: ["'self'"],
              imgSrc: ["'self'", 'data:', 'blob:'],
              styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
              fontSrc: ["'self'", 'https://fonts.gstatic.com'],
              connectSrc: ["'self'", 'ws:', 'wss:'],
              scriptSrc: ["'self'"],
            },
          }
        : false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (
          origin.startsWith('chrome-extension://') ||
          origin.startsWith('moz-extension://') ||
          origin.startsWith('ms-browser-extension://')
        ) {
          return cb(null, true);
        }
        if (!env.isProd || origin === env.appUrl) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Rate limiting (relaxed in test environment)
  if (!env.isTest) {
    const apiLimiter = rateLimit({
      windowMs: env.rateLimitWindowMs,
      max: env.rateLimitMax,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please slow down.' } },
    });
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: env.authRateLimitMax,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Please wait 15 minutes.' } },
    });
    app.use('/api', apiLimiter);
    app.use('/api/auth/login', authLimiter);
    app.use('/api/extension/auth/login', authLimiter);
  }

  // Attach user session + verify CSRF token on mutating calls
  app.use(attachSession);
  app.use('/api', verifyCsrf);

  // Serve public org logos & authenticated uploads safely
  app.use(
    '/uploads/logos',
    express.static(path.join(env.uploadsDir, 'logos'), { dotfiles: 'deny', index: false })
  );
  app.use(
    '/uploads',
    (req, res, next) => {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required to access files.' } });
        return;
      }
      next();
    },
    express.static(env.uploadsDir, {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res, filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
          res.setHeader('Content-Disposition', 'attachment');
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  // API Routes
  app.use('/api/setup', setupRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/org', orgRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/assets', assetRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api/deployments', deploymentRoutes);
  app.use('/api/messaging', messagingRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/system', systemRoutes);
  app.use('/api/extension', extensionRoutes);

  // Unknown API route
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found.' } });
  });

  // Serve built React SPA in production
  if (fs.existsSync(env.frontendDistDir)) {
    app.use(express.static(env.frontendDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(env.frontendDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  return app;
}
