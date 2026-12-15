import { Router, type Request, type Response } from 'express';
import { getDatabaseState } from '../config/database';
import { persistenceService } from '../services/PersistenceService';

export const historyRouter = Router();

historyRouter.get('/games', async (_req: Request, res: Response) => {
  const available = persistenceService.isConnected();
  const games = await persistenceService.getRecentGames(10);
  res.status(200).json({
    available,
    databaseState: getDatabaseState(),
    games,
  });
});

historyRouter.get('/players', async (_req: Request, res: Response) => {
  const available = persistenceService.isConnected();
  const players = await persistenceService.getTopPlayers(10);
  res.status(200).json({
    available,
    databaseState: getDatabaseState(),
    players,
  });
});
