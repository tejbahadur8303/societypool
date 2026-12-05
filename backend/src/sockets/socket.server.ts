import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { verifyAccessToken } from '../middleware/auth.js';

let ioInstance: SocketIOServer | null = null;

export function getSocketIO(): SocketIOServer | null {
  return ioInstance;
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const allowedOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim());

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    try {
      const authToken =
        (socket.handshake.auth?.token as string | undefined) ||
        socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

      if (!authToken) {
        next(new Error('Authentication required for realtime updates'));
        return;
      }

      const payload = verifyAccessToken(authToken);
      socket.data.userId = payload.sub;
      socket.data.role = payload.role;
      next();
    } catch {
      next(new Error('Invalid socket authentication token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;
    socket.join(`user:${userId}`);
    logger.debug({ userId, socketId: socket.id }, 'Socket connected');

    socket.on('join:pool', (poolId: string) => {
      if (typeof poolId === 'string' && poolId.length > 0) {
        socket.join(`pool:${poolId}`);
      }
    });

    socket.on('leave:pool', (poolId: string) => {
      if (typeof poolId === 'string' && poolId.length > 0) {
        socket.leave(`pool:${poolId}`);
      }
    });

    socket.on('join:community', (communityId: string) => {
      if (typeof communityId === 'string' && communityId.length > 0) {
        socket.join(`community:${communityId}`);
      }
    });

    socket.on('join:merchant', (merchantId: string) => {
      if (typeof merchantId === 'string' && merchantId.length > 0) {
        socket.join(`merchant:${merchantId}`);
      }
    });

    socket.on('disconnect', () => {
      logger.debug({ userId, socketId: socket.id }, 'Socket disconnected');
    });
  });

  ioInstance = io;
  return io;
}

export function emitPoolUpdated(params: {
  poolId: string;
  communityId: string;
  merchantId: string;
  event: string;
  payload: Record<string, unknown>;
}): void {
  if (!ioInstance) return;
  ioInstance.to(`pool:${params.poolId}`).emit(params.event, params.payload);
  ioInstance.to(`community:${params.communityId}`).emit('pool:community_update', params.payload);
  ioInstance.to(`merchant:${params.merchantId}`).emit('pool:merchant_update', params.payload);
}

export function emitUserEvent(userId: string, event: string, payload: Record<string, unknown>): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
}
