import mongoose from 'mongoose';
import {
  GameRecordModel,
  PlayerBanModel,
  PlayerProfileModel,
  RoomModerationRecordModel,
  RoundReplayRecordModel,
  UserReportModel,
} from '../models';
import { env } from './env';

export type DatabaseConnectionState =
  | 'disconnected'
  | 'connected'
  | 'connecting'
  | 'disconnecting';

const MONGOOSE_STATE_MAP: Record<number, DatabaseConnectionState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let lastConnectionError: string | null = null;
let listenersAttached = false;

function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    lastConnectionError = err instanceof Error ? err.message : String(err);
    console.error(`[database] Mongoose connection error: ${lastConnectionError}`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[database] MongoDB connection closed.');
  });
}

/**
 * Ensures all Mongoose collection indexes are created once connected (including MongoDB Atlas).
 */
export async function ensureDatabaseIndexes(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;

  await Promise.all([
    PlayerProfileModel.createIndexes(),
    GameRecordModel.createIndexes(),
    PlayerBanModel.createIndexes(),
    RoomModerationRecordModel.createIndexes(),
    UserReportModel.createIndexes(),
    RoundReplayRecordModel.createIndexes(),
  ]);
}

/**
 * Connects to MongoDB / MongoDB Atlas via Mongoose when a URI is configured.
 * Reports failures clearly and continues gracefully without crashing the server.
 */
export async function connectDatabase(uriOverride?: string): Promise<boolean> {
  const targetUri = (uriOverride ?? env.mongodbUri).trim();
  if (!targetUri) {
    lastConnectionError = null;
    console.log('[database] MONGODB_URI not configured; running with in-memory state.');
    return false;
  }

  attachConnectionListeners();

  try {
    await mongoose.connect(targetUri, {
      serverSelectionTimeoutMS: env.nodeEnv === 'production' ? 5000 : 3000,
    });
    lastConnectionError = null;
    await ensureDatabaseIndexes();
    console.log('[database] Connected to MongoDB and verified collection indexes.');
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown connection error';
    lastConnectionError = message;
    console.error(
      `[database] MongoDB connection failed (${message}); continuing in in-memory mode.`
    );
    return false;
  }
}

/**
 * Closes the active Mongoose connection if open.
 */
export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Returns a human-readable Mongoose connection status.
 */
export function getDatabaseState(): DatabaseConnectionState {
  return MONGOOSE_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

export function getDatabaseHealth(): {
  state: DatabaseConnectionState;
  configured: boolean;
  lastError: string | null;
} {
  return {
    state: getDatabaseState(),
    configured: Boolean(env.mongodbUri.trim()),
    lastError: lastConnectionError,
  };
}
