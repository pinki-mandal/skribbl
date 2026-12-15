import { io, Socket } from 'socket.io-client';
import { env } from '../config/env';
import type { ClientToServerEvents, ServerToClientEvents } from '../types/socket';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socketInstance: AppSocket | null = null;

/**
 * Returns the shared typed Socket.IO client instance configured for the backend server.
 */
export function getSocket(): AppSocket {
  if (!socketInstance) {
    socketInstance = io(env.socketUrl, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
    });
  }
  return socketInstance;
}
