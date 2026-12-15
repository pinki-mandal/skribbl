import cors from 'cors';
import express, { Express } from 'express';
import { env } from './config/env';
import { healthRouter } from './routes/health';
import { historyRouter } from './routes/history';

/**
 * Creates and configures the Express HTTP application.
 */
export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = env.clientOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
      credentials: true,
    })
  );

  app.use(express.json());
  app.use('/health', healthRouter);
  app.use('/api/history', historyRouter);

  return app;
}
