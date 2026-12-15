import http from 'http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { createSocketServer } from './socket';

async function bootstrap(): Promise<void> {
  const app = createApp();
  const httpServer = http.createServer(app);
  const socketContext = createSocketServer(httpServer);

  if (env.nodeEnv === 'production') {
    if (!env.mongodbUri.trim()) {
      console.warn(
        '[server] Warning: MONGODB_URI is not set in production; match history & persistence are disabled.'
      );
    }
    if (env.clientOrigin.trim() === '*' || !env.clientOrigin.trim()) {
      console.warn(
        '[server] Warning: CLIENT_ORIGIN should be locked to explicit frontend URLs in production.'
      );
    }
  }

  await connectDatabase();

  httpServer.listen(env.port, () => {
    console.log(
      `[server] Express & Socket.IO listening on port ${env.port} (${env.nodeEnv})`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('[server] Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    socketContext.dispose();
    socketContext.io.close();
    httpServer.close(async () => {
      await disconnectDatabase();
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('[server] Fatal startup error:', error);
  process.exit(1);
});
