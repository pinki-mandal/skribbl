import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawPort = Number(process.env.PORT ?? 4000);

export const env = {
  port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 4000,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI?.trim() ?? '',
} as const;
