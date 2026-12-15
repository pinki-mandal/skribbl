import { Router, Request, Response } from 'express';
import { getDatabaseHealth } from '../config/database';

export const healthRouter = Router();

healthRouter.get('/', (_req: Request, res: Response) => {
  const db = getDatabaseHealth();
  res.status(200).json({
    status: 'ok',
    service: 'skribbl-backend',
    databaseState: db.state,
    databaseConfigured: db.configured,
    ...(db.lastError ? { databaseError: db.lastError } : {}),
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});
