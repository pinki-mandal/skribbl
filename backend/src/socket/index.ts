import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { env } from '../config/env';
import type { GameTimingConfig, Room } from '../core';
import { JoinRoomOutcome, LeaveRoomOutcome, RoomManager } from '../managers/RoomManager';
import { persistenceService } from '../services/PersistenceService';
import type {
  ClientToServerEvents,
  InterServerEvents,
  ModerationResultPayload,
  ServerToClientEvents,
  SocketData,
} from '../types/socket';
import { SocketRateLimiter } from '../utils/rateLimiter';

export type TypedSocketServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

const LOBBY_BROWSER_CHANNEL = 'lobby_browser';

export interface SocketServerContext {
  io: TypedSocketServer;
  roomManager: RoomManager;
  dispose: () => void;
}

/**
 * Attaches and configures the Socket.IO server on the provided HTTP server.
 * Socket event handlers delegate all business logic to RoomManager and domain classes.
 */
export function createSocketServer(
  httpServer: HttpServer,
  options: {
    reconnectGraceMs?: number;
    gameTiming?: Partial<GameTimingConfig>;
  } = {}
): SocketServerContext {
  const allowedOrigins = env.clientOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const io: TypedSocketServer = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  const rateLimiter = new SocketRateLimiter();

  const broadcastPublicRoomList = () => {
    io.to(LOBBY_BROWSER_CHANNEL).emit('room_list', {
      rooms: roomManager.listPublicRooms(),
    });
  };

  const emitModerationStateToHost = (room: Room) => {
    const host = room.getPlayer(room.hostId);
    if (!host || !host.isConnected || !host.socketId) {
      return;
    }
    const reportsRes = room.getReportsForHost(host.id);
    io.to(host.socketId).emit('moderation_state', {
      roomCode: room.code,
      bannedPlayers: room.getBannedList(),
      reports: reportsRes.ok ? reportsRes.reports : [],
    });
  };

  const emitLeaveOutcome = (
    outcome: LeaveRoomOutcome,
    reason: 'left' | 'disconnected' | 'kicked' | 'banned'
  ) => {
    if (!outcome.roomDeleted && outcome.room) {
      const snapshot = outcome.room.toSnapshot();
      if (outcome.player.role === 'spectator') {
        io.to(outcome.roomCode).emit('spectator_left', {
          spectatorId: outcome.player.id,
          username: outcome.player.username,
          reason,
          spectators: snapshot.spectators,
          room: snapshot,
        });
        io.to(outcome.roomCode).emit('spectator_list', {
          roomCode: outcome.roomCode,
          spectators: snapshot.spectators,
        });
      } else {
        io.to(outcome.roomCode).emit('player_left', {
          playerId: outcome.player.id,
          username: outcome.player.username,
          reason: reason === 'disconnected' ? 'disconnected' : 'left',
          room: snapshot,
        });
      }

      if (outcome.hostTransfer) {
        io.to(outcome.roomCode).emit('host_changed', {
          previousHostId: outcome.hostTransfer.previousHostId,
          newHostId: outcome.hostTransfer.newHost.id,
          newHostName: outcome.hostTransfer.newHost.username,
          room: snapshot,
        });
        emitModerationStateToHost(outcome.room);
      }

      if (outcome.cancelledVoteKick) {
        io.to(outcome.roomCode).emit('votekick_update', {
          roomCode: outcome.roomCode,
          votekick: outcome.cancelledVoteKick,
        });
      }
    }

    broadcastPublicRoomList();
  };

  const evictSocketFromRoom = (
    targetSocketId: string | undefined,
    roomCode: string,
    payload: ModerationResultPayload
  ) => {
    if (!targetSocketId) return;
    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      targetSocket.emit('moderation_result', payload);
      void targetSocket.leave(roomCode);
      void targetSocket.join(LOBBY_BROWSER_CHANNEL);
      targetSocket.data.playerId = undefined;
      targetSocket.data.roomCode = undefined;
    } else {
      io.to(targetSocketId).emit('moderation_result', payload);
    }
  };

  const emitGameStateToRoom = (room: Room) => {
    for (const player of room.players.values()) {
      if (player.isConnected && player.socketId) {
        io.to(player.socketId).emit('game_state', room.game.getStateForPlayer(player.id));
      }
    }
  };

  const roomManager = new RoomManager({
    reconnectGraceMs: options.reconnectGraceMs,
    gameTiming: options.gameTiming,
    gameCallbacks: {
      onRoundStart: (room, payload) => {
        io.to(room.code).emit('canvas_cleared', {
          roomCode: room.code,
          round: payload.round,
        });
        io.to(room.code).emit('round_start', payload);
      },
      onWordOptions: (room, drawerId, payload) => {
        const drawer = room.getPlayer(drawerId);
        if (drawer?.isConnected && drawer.socketId) {
          io.to(drawer.socketId).emit('word_options', payload);
        }
      },
      onWordChosen: (room, payload) => {
        io.to(room.code).emit('word_chosen', payload);
      },
      onTimerUpdate: (room, payload) => {
        io.to(room.code).emit('timer_update', payload);
      },
      onHintUpdate: (room, payload) => {
        io.to(room.code).emit('hint_update', payload);
      },
      onRoundEnd: (room, payload) => {
        io.to(room.code).emit('round_end', payload);
      },
      onGameOver: (room, payload) => {
        io.to(room.code).emit('game_over', payload);
      },
      onSyncGameState: (room) => {
        emitGameStateToRoom(room);
      },
      onDrawData: (room, payload) => {
        io.to(room.code).emit('draw_data', payload);
      },
      onCanvasCleared: (room, payload) => {
        io.to(room.code).emit('canvas_cleared', payload);
      },
      onDrawUndone: (room, payload) => {
        io.to(room.code).emit('draw_undone', payload);
      },
      onDrawRedone: (room, payload) => {
        io.to(room.code).emit('draw_redone', payload);
      },
      onAllGuessed: (room, payload) => {
        io.to(room.code).emit('all_guessed', payload);
      },
      onSystemChat: (room, message) => {
        io.to(room.code).emit('chat_message', message);
      },
      onReplaySaved: (_room, replay) => {
        void persistenceService.saveRoundReplay(replay);
      },
      onGameCompleted: (room, payload) => {
        const completedRounds =
          room.game.completedReplays.length > 0
            ? Math.max(...room.game.completedReplays.map((r) => r.round))
            : room.game.currentRound;
        void persistenceService.saveCompletedGame({
          roomCode: room.code,
          visibility: room.visibility,
          totalRounds: payload.totalRounds,
          completedRounds,
          reason: payload.reason,
          settings: room.settings,
          winner: payload.winner,
          rankings: payload.rankings,
        });
      },
    },
    onPermanentDisconnect: (outcome) => {
      emitLeaveOutcome(outcome, 'disconnected');
    },
    onVoteKickExpired: (room, state) => {
      io.to(room.code).emit('votekick_update', {
        roomCode: room.code,
        votekick: state,
      });
      const sysMsg = room.messageHandler.addSystemMessage(
        `Vote kick against ${state.targetUsername} timed out.`
      );
      io.to(room.code).emit('chat_message', sysMsg);
    },
  });

  const handleJoinOutcome = (socket: TypedSocket, result: JoinRoomOutcome) => {
    socket.data.playerId = result.player.id;
    socket.data.roomCode = result.room.code;

    void socket.leave(LOBBY_BROWSER_CHANNEL);
    void socket.join(result.room.code);

    const snapshot = result.room.toSnapshot(true);

    socket.emit('room_joined', {
      room: snapshot,
      playerId: result.player.id,
      reconnectToken: result.player.reconnectToken,
      chatHistory: result.room.messageHandler.getChatHistory(),
    });

    socket.emit('chat_history', {
      messages: result.room.messageHandler.getChatHistory(),
    });

    if (result.reconnected) {
      socket.to(result.room.code).emit('player_connection_changed', {
        playerId: result.player.id,
        isConnected: true,
        room: snapshot,
      });

      if (result.room.game.phase !== 'LOBBY') {
        socket.emit('game_state', result.room.game.getStateForPlayer(result.player.id));
        socket.emit('canvas_state', result.room.game.getCanvasState());
        if (
          result.player.role === 'player' &&
          result.room.game.phase === 'WORD_SELECTION' &&
          result.room.game.currentDrawerId === result.player.id &&
          result.room.game.phaseEndsAtMs
        ) {
          socket.emit('word_options', {
            round: result.room.game.currentRound,
            options: [...result.room.game.wordChoices],
            selectionSeconds: result.room.game.phaseTotalSeconds,
            expiresAtMs: result.room.game.phaseEndsAtMs,
          });
        }
      }
    } else {
      if (result.player.role === 'spectator') {
        socket.to(result.room.code).emit('spectator_joined', {
          spectator: result.player.toSnapshot(),
          spectators: snapshot.spectators,
          room: snapshot,
        });
        io.to(result.room.code).emit('spectator_list', {
          roomCode: result.room.code,
          spectators: snapshot.spectators,
        });
      } else {
        socket.to(result.room.code).emit('player_joined', {
          player: result.player.toSnapshot(),
          room: snapshot,
        });
      }

      if (result.room.game.phase !== 'LOBBY') {
        socket.emit('game_state', result.room.game.getStateForPlayer(result.player.id));
        socket.emit('canvas_state', result.room.game.getCanvasState());
      }
    }

    if (result.room.activeVoteKick) {
      socket.emit('votekick_update', {
        roomCode: result.room.code,
        votekick: result.room.toVoteKickState('active'),
      });
    }

    broadcastPublicRoomList();
  };

  const enforceRateLimit = (
    socket: TypedSocket,
    bucket: string,
    maxRequests: number,
    windowMs: number,
    errorEvent: 'join_error' | 'room_error' | 'game_start_rejected'
  ): boolean => {
    const allowed = rateLimiter.allow(`${socket.id}:${bucket}`, maxRequests, windowMs);
    if (!allowed) {
      if (errorEvent === 'game_start_rejected') {
        socket.emit('game_start_rejected', {
          reason: 'Too many requests. Please wait a moment before trying again.',
        });
      } else {
        socket.emit(errorEvent, {
          message: 'Too many requests. Please slow down.',
          code: 'RATE_LIMITED',
        });
      }
      return false;
    }
    return true;
  };

  io.on('connection', (socket) => {
    console.log(`[socket] Client connected: ${socket.id}`);

    void socket.join(LOBBY_BROWSER_CHANNEL);

    socket.emit('server:status', {
      status: 'ok',
      timestamp: new Date().toISOString(),
    });

    socket.emit('room_list', {
      rooms: roomManager.listPublicRooms(),
    });

    socket.on('client:ping', (callback) => {
      if (typeof callback === 'function') {
        callback({
          status: 'ok',
          timestamp: new Date().toISOString(),
        });
      }
    });

    socket.on('room_list', () => {
      if (!enforceRateLimit(socket, 'room_list', 10, 5000, 'room_error')) return;
      socket.emit('room_list', {
        rooms: roomManager.listPublicRooms(),
      });
    });

    socket.on('create_room', (payload) => {
      if (!enforceRateLimit(socket, 'create_room', 5, 10000, 'join_error')) return;

      const result = roomManager.createRoom(socket.id, payload ?? ({} as never));
      if (!result.ok) {
        socket.emit('join_error', { message: result.message });
        return;
      }

      socket.data.playerId = result.player.id;
      socket.data.roomCode = result.room.code;

      void socket.leave(LOBBY_BROWSER_CHANNEL);
      void socket.join(result.room.code);

      socket.emit('room_created', {
        room: result.room.toSnapshot(true),
        playerId: result.player.id,
        reconnectToken: result.player.reconnectToken,
      });

      broadcastPublicRoomList();
    });

    socket.on('join_room', (payload) => {
      if (!enforceRateLimit(socket, 'join_room', 10, 10000, 'join_error')) return;

      const result = roomManager.joinRoom(socket.id, payload ?? ({} as never));
      if (!result.ok) {
        socket.emit('join_error', { message: result.message });
        return;
      }

      handleJoinOutcome(socket, result);
    });

    socket.on('join_as_spectator', (payload) => {
      if (!enforceRateLimit(socket, 'join_as_spectator', 10, 10000, 'join_error')) return;

      const result = roomManager.joinAsSpectator(socket.id, payload ?? ({} as never));
      if (!result.ok) {
        socket.emit('join_error', { message: result.message });
        return;
      }

      handleJoinOutcome(socket, result);
    });

    socket.on('quick_join', (payload) => {
      if (!enforceRateLimit(socket, 'quick_join', 8, 10000, 'join_error')) return;

      const result = roomManager.quickJoin(socket.id, payload ?? ({} as never));
      if (!result.ok) {
        socket.emit('join_error', { message: result.message });
        return;
      }

      socket.data.playerId = result.player.id;
      socket.data.roomCode = result.room.code;

      void socket.leave(LOBBY_BROWSER_CHANNEL);
      void socket.join(result.room.code);

      const snapshot = result.room.toSnapshot(true);

      socket.emit('room_joined', {
        room: snapshot,
        playerId: result.player.id,
        reconnectToken: result.player.reconnectToken,
        chatHistory: result.room.messageHandler.getChatHistory(),
      });

      socket.emit('chat_history', {
        messages: result.room.messageHandler.getChatHistory(),
      });

      socket.to(result.room.code).emit('player_joined', {
        player: result.player.toSnapshot(),
        room: snapshot,
      });

      broadcastPublicRoomList();
    });

    socket.on('leave_room', () => {
      if (!enforceRateLimit(socket, 'leave_room', 10, 5000, 'room_error')) return;

      const outcome = roomManager.leaveRoom(socket.id, 'left');
      if (!outcome) {
        return;
      }

      void socket.leave(outcome.roomCode);
      void socket.join(LOBBY_BROWSER_CHANNEL);
      socket.data.playerId = undefined;
      socket.data.roomCode = undefined;

      emitLeaveOutcome(outcome, 'left');
    });

    socket.on('player_ready', () => {
      if (!enforceRateLimit(socket, 'ready', 12, 5000, 'room_error')) return;

      const result = roomManager.setPlayerReady(socket.id, true);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
        return;
      }

      io.to(result.room.code).emit('player_ready', {
        playerId: result.player.id,
        isReady: true,
        room: result.room.toSnapshot(true),
      });
    });

    socket.on('player_unready', () => {
      if (!enforceRateLimit(socket, 'ready', 12, 5000, 'room_error')) return;

      const result = roomManager.setPlayerReady(socket.id, false);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
        return;
      }

      io.to(result.room.code).emit('player_unready', {
        playerId: result.player.id,
        isReady: false,
        room: result.room.toSnapshot(true),
      });
    });

    socket.on('update_room_settings', (payload) => {
      if (!enforceRateLimit(socket, 'settings', 10, 5000, 'room_error')) return;

      const result = roomManager.updateRoomSettings(
        socket.id,
        payload?.settings ?? {}
      );
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
        return;
      }

      const snapshot = result.room.toSnapshot(true);
      io.to(result.room.code).emit('room_settings_updated', {
        settings: result.settings,
        room: snapshot,
      });

      broadcastPublicRoomList();
    });

    socket.on('transfer_host', (payload) => {
      if (!enforceRateLimit(socket, 'transfer_host', 5, 5000, 'room_error')) return;

      const result = roomManager.transferHost(
        socket.id,
        payload?.targetPlayerId ?? ''
      );
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
        return;
      }

      io.to(result.room.code).emit('host_changed', {
        previousHostId: result.previousHostId,
        newHostId: result.newHost.id,
        newHostName: result.newHost.username,
        room: result.room.toSnapshot(true),
      });

      broadcastPublicRoomList();
    });

    socket.on('start_game', () => {
      if (!enforceRateLimit(socket, 'start_game', 5, 5000, 'game_start_rejected')) return;

      const result = roomManager.startGame(socket.id);
      if (!result.ok) {
        socket.emit('game_start_rejected', { reason: result.message });
        return;
      }

      io.to(result.room.code).emit('game_start_accepted', {
        roomCode: result.room.code,
        phase: result.phase,
        startedAt: result.startedAt,
        room: result.room.toSnapshot(true),
      });

      broadcastPublicRoomList();
      result.room.game.startFirstRound();
    });

    socket.on('word_chosen', (payload) => {
      if (!enforceRateLimit(socket, 'word_chosen', 8, 5000, 'room_error')) return;

      const result = roomManager.selectWord(socket.id, payload?.word);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('request_game_state', () => {
      if (!enforceRateLimit(socket, 'request_game_state', 10, 5000, 'room_error')) return;

      const state = roomManager.getGameStateForSocket(socket.id);
      if (!state) {
        socket.emit('room_error', { message: 'You are not in an active room.' });
        return;
      }

      socket.emit('game_state', state);

      const session = roomManager.getSessionForSocket(socket.id);
      if (
        session &&
        session.room.game.phase === 'WORD_SELECTION' &&
        session.room.game.currentDrawerId === session.player.id &&
        session.room.game.phaseEndsAtMs
      ) {
        socket.emit('word_options', {
          round: session.room.game.currentRound,
          options: [...session.room.game.wordChoices],
          selectionSeconds: session.room.game.phaseTotalSeconds,
          expiresAtMs: session.room.game.phaseEndsAtMs,
        });
      }
    });

    socket.on('draw_start', (payload) => {
      if (!enforceRateLimit(socket, 'draw_start', 40, 2000, 'room_error')) return;

      const result = roomManager.startStroke(socket.id, payload);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('draw_move', (payload) => {
      if (!enforceRateLimit(socket, 'draw_move', 150, 2000, 'room_error')) return;

      const result = roomManager.moveStroke(socket.id, payload);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('draw_end', (payload) => {
      if (!enforceRateLimit(socket, 'draw_end', 40, 2000, 'room_error')) return;

      const result = roomManager.endStroke(socket.id, payload);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('draw_undo', () => {
      if (!enforceRateLimit(socket, 'draw_undo', 20, 3000, 'room_error')) return;

      const result = roomManager.undoDraw(socket.id);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('draw_redo', () => {
      if (!enforceRateLimit(socket, 'draw_redo', 20, 3000, 'room_error')) return;

      const result = roomManager.redoDraw(socket.id);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('draw_fill', (payload) => {
      if (!enforceRateLimit(socket, 'draw_fill', 20, 3000, 'room_error')) return;

      const result = roomManager.fillCanvas(socket.id, payload);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('canvas_clear', () => {
      if (!enforceRateLimit(socket, 'canvas_clear', 15, 3000, 'room_error')) return;

      const result = roomManager.clearCanvas(socket.id);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
      }
    });

    socket.on('request_canvas_state', () => {
      if (!enforceRateLimit(socket, 'request_canvas_state', 10, 5000, 'room_error')) return;

      const state = roomManager.getCanvasStateForSocket(socket.id);
      if (!state) {
        socket.emit('room_error', { message: 'You are not in an active room.' });
        return;
      }

      socket.emit('canvas_state', state);
    });

    socket.on('chat', (payload) => {
      if (!enforceRateLimit(socket, 'chat', 8, 3000, 'room_error')) return;

      const text = payload?.message ?? payload?.text;
      const result = roomManager.submitChat(socket.id, text);
      if (!result.ok) {
        socket.emit('room_error', { message: result.message });
        return;
      }

      io.to(result.room.code).emit('chat_message', result.chatMessage);
    });

    socket.on('guess', (payload) => {
      if (!enforceRateLimit(socket, 'guess', 8, 3000, 'room_error')) return;

      const text = payload?.text ?? payload?.guess;
      const result = roomManager.submitGuess(socket.id, text);
      if (!result.ok) {
        socket.emit('guess_result', {
          accepted: false,
          status: 'rejected',
          message: result.message,
        });
        socket.emit('room_error', { message: result.message });
        return;
      }

      if (result.status === 'incorrect') {
        socket.emit('guess_result', {
          accepted: true,
          status: 'incorrect',
          message: 'Not quite! Keep guessing.',
        });
        io.to(result.room.code).emit('chat_message', result.chatMessage);
        return;
      }

      if (result.status === 'close') {
        socket.emit('guess_result', {
          accepted: true,
          status: 'close',
          message: result.privateMessage.content,
        });
        socket.emit('chat_message', result.privateMessage);
        return;
      }

      // Correct guess: emit targeted guess_result, room announcements, score & leaderboard updates
      socket.emit('guess_result', {
        accepted: true,
        status: 'correct',
        message: `Correct! You earned +${result.pointsAwarded} points.`,
        pointsAwarded: result.pointsAwarded,
      });

      io.to(result.room.code).emit('correct_guess', {
        roomCode: result.room.code,
        playerId: result.guesserId,
        username: result.guesserName,
        pointsAwarded: result.pointsAwarded,
        drawerPointsAwarded: result.drawerPointsAwarded,
        guessOrder: result.guessOrder,
      });

      io.to(result.room.code).emit('player_guessed', {
        roomCode: result.room.code,
        playerId: result.guesserId,
        username: result.guesserName,
        hasGuessed: true,
      });

      io.to(result.room.code).emit('score_update', {
        roomCode: result.room.code,
        playerId: result.guesserId,
        score: result.guesserScore,
        turnScore: result.guesserTurnScore,
        drawerId: result.drawerId,
        drawerScore: result.drawerScore,
        drawerTurnScore: result.drawerTurnScore,
      });

      io.to(result.room.code).emit('leaderboard_update', {
        roomCode: result.room.code,
        leaderboard: result.room.game.getLeaderboard(),
      });

      io.to(result.room.code).emit('chat_message', result.announcement);
      emitGameStateToRoom(result.room);

      if (result.allGuessed) {
        result.room.game.triggerAllGuessedEnd();
      }
    });

    socket.on('kick_player', (payload) => {
      if (!enforceRateLimit(socket, 'moderation', 10, 5000, 'room_error')) return;

      const res = roomManager.kickPlayer(socket.id, payload?.targetPlayerId);
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'kick',
          message: res.message,
        });
        return;
      }

      evictSocketFromRoom(res.targetSocketId, res.room.code, {
        ok: true,
        action: 'kick',
        targetPlayerId: res.target.id,
        targetUsername: res.target.username,
        message: 'You were kicked from the room by the host.',
      });

      emitLeaveOutcome(res.leaveOutcome, 'left');

      const sysMsg = res.room.messageHandler.addSystemMessage(
        `${res.target.username} was kicked from the room by the host.`
      );
      io.to(res.room.code).emit('chat_message', sysMsg);

      socket.emit('moderation_result', {
        ok: true,
        action: 'kick',
        targetPlayerId: res.target.id,
        targetUsername: res.target.username,
        message: `Kicked ${res.target.username} from the room.`,
      });
    });

    socket.on('ban_player', (payload) => {
      if (!enforceRateLimit(socket, 'moderation', 10, 5000, 'room_error')) return;

      const res = roomManager.banPlayer(
        socket.id,
        payload?.targetPlayerId,
        payload?.reason
      );
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'ban',
          message: res.message,
        });
        return;
      }

      evictSocketFromRoom(res.targetSocketId, res.room.code, {
        ok: true,
        action: 'ban',
        targetPlayerId: res.target.id,
        targetUsername: res.target.username,
        message: 'You were permanently banned from this room by the host.',
      });

      emitLeaveOutcome(res.leaveOutcome, 'left');
      emitModerationStateToHost(res.room);

      const sysMsg = res.room.messageHandler.addSystemMessage(
        `${res.target.username} was banned from the room.`
      );
      io.to(res.room.code).emit('chat_message', sysMsg);

      socket.emit('moderation_result', {
        ok: true,
        action: 'ban',
        targetPlayerId: res.target.id,
        targetUsername: res.target.username,
        message: `Banned ${res.target.username} from the room.`,
      });
    });

    socket.on('unban_player', (payload) => {
      if (!enforceRateLimit(socket, 'moderation', 10, 5000, 'room_error')) return;

      const res = roomManager.unbanPlayer(socket.id, {
        username: payload?.username,
        targetPlayerId: payload?.targetPlayerId,
      });
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'unban',
          message: res.message,
        });
        return;
      }

      emitModerationStateToHost(res.room);
      socket.emit('moderation_result', {
        ok: true,
        action: 'unban',
        targetPlayerId: res.targetPlayerId,
        targetUsername: res.unbannedUsername,
        message: `Unbanned ${res.unbannedUsername}.`,
      });
    });

    socket.on('mute_player', (payload) => {
      if (!enforceRateLimit(socket, 'moderation', 15, 5000, 'room_error')) return;

      const res = roomManager.setPlayerMuted(socket.id, payload?.targetPlayerId, true);
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'mute',
          message: res.message,
        });
        return;
      }

      const snapshot = res.room.toSnapshot(true);
      emitGameStateToRoom(res.room);

      io.to(res.room.code).emit('moderation_result', {
        ok: true,
        action: 'mute',
        targetPlayerId: res.target.id,
        targetUsername: res.target.username,
        room: snapshot,
        message: `${res.target.username} was muted by the host.`,
      });
    });

    socket.on('unmute_player', (payload) => {
      if (!enforceRateLimit(socket, 'moderation', 15, 5000, 'room_error')) return;

      const res = roomManager.setPlayerMuted(socket.id, payload?.targetPlayerId, false);
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'unmute',
          message: res.message,
        });
        return;
      }

      const snapshot = res.room.toSnapshot(true);
      emitGameStateToRoom(res.room);

      io.to(res.room.code).emit('moderation_result', {
        ok: true,
        action: 'unmute',
        targetPlayerId: res.target.id,
        targetUsername: res.target.username,
        room: snapshot,
        message: `${res.target.username} was unmuted by the host.`,
      });
    });

    socket.on('start_votekick', (payload) => {
      if (!enforceRateLimit(socket, 'votekick', 6, 5000, 'room_error')) return;

      const res = roomManager.startVoteKick(
        socket.id,
        payload?.targetPlayerId,
        payload?.reason
      );
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'error',
          message: res.message,
        });
        return;
      }

      io.to(res.room.code).emit('votekick_update', {
        roomCode: res.room.code,
        votekick: res.state,
      });
      const sysMsg = res.room.messageHandler.addSystemMessage(
        `${res.state.initiatorName} started a vote kick against ${res.state.targetUsername} (${res.state.yesCount}/${res.state.threshold}).`
      );
      io.to(res.room.code).emit('chat_message', sysMsg);
    });

    socket.on('cast_votekick_vote', (payload) => {
      if (!enforceRateLimit(socket, 'votekick_vote', 10, 5000, 'room_error')) return;

      const res = roomManager.castVoteKickVote(socket.id, payload?.vote);
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'error',
          message: res.message,
        });
        return;
      }

      io.to(res.room.code).emit('votekick_update', {
        roomCode: res.room.code,
        votekick: res.state,
      });

      if (res.outcome === 'passed') {
        if (res.kickedTargetSocketId) {
          evictSocketFromRoom(res.kickedTargetSocketId, res.room.code, {
            ok: true,
            action: 'votekick_passed',
            targetPlayerId: res.state.targetPlayerId,
            targetUsername: res.state.targetUsername,
            message: 'You were vote-kicked from the room.',
          });
        }
        if (res.leaveOutcome) {
          emitLeaveOutcome(res.leaveOutcome, 'kicked');
        }
        const sysMsg = res.room.messageHandler.addSystemMessage(
          `Vote kick passed! ${res.state.targetUsername} was removed from the room.`
        );
        io.to(res.room.code).emit('chat_message', sysMsg);
      } else if (res.outcome === 'failed') {
        const sysMsg = res.room.messageHandler.addSystemMessage(
          `Vote kick against ${res.state.targetUsername} did not pass.`
        );
        io.to(res.room.code).emit('chat_message', sysMsg);
      }
    });

    socket.on('report_player', (payload) => {
      if (!enforceRateLimit(socket, 'report', 5, 10000, 'room_error')) return;

      const res = roomManager.reportPlayer(socket.id, payload);
      if (!res.ok) {
        socket.emit('moderation_result', {
          ok: false,
          action: 'error',
          message: res.message,
        });
        return;
      }

      socket.emit('moderation_result', {
        ok: true,
        action: 'report',
        targetPlayerId: res.report.reportedPlayerId,
        targetUsername: res.report.reportedPlayerName,
        message: 'Report submitted securely to the room host.',
      });

      emitModerationStateToHost(res.room);
    });

    socket.on('request_moderation_state', () => {
      if (!enforceRateLimit(socket, 'moderation_state', 10, 5000, 'room_error')) return;

      const res = roomManager.getModerationStateForSocket(socket.id);
      if (!res.ok) {
        socket.emit('room_error', {
          message: res.message,
          code: 'UNAUTHORIZED_MODERATION_ACCESS',
        });
        return;
      }

      socket.emit('moderation_state', {
        roomCode: res.roomCode,
        bannedPlayers: res.bannedPlayers,
        reports: res.reports,
      });
    });

    socket.on('request_replay', (payload) => {
      if (!enforceRateLimit(socket, 'request_replay', 15, 5000, 'room_error')) return;

      const res = roomManager.getCompletedReplaysForSocket(
        socket.id,
        payload?.roundIndex
      );
      if (!res.ok) {
        socket.emit('room_error', {
          message: res.message,
          code: 'REPLAY_UNAVAILABLE',
        });
        return;
      }

      socket.emit('replay_data', {
        roomCode: res.roomCode,
        replays: res.replays,
      });
    });

    socket.on('disconnect', (reason) => {
      console.log(`[socket] Client disconnected: ${socket.id} (${reason})`);
      rateLimiter.clearSocket(socket.id);

      const disconnected = roomManager.handleDisconnect(socket.id);
      if (!disconnected) {
        return;
      }

      if (disconnected.immediateOutcome) {
        emitLeaveOutcome(disconnected.immediateOutcome, 'disconnected');
        return;
      }

      io.to(disconnected.room.code).emit('player_connection_changed', {
        playerId: disconnected.player.id,
        isConnected: false,
        room: disconnected.room.toSnapshot(true),
      });
    });
  });

  return {
    io,
    roomManager,
    dispose: () => {
      roomManager.dispose();
    },
  };
}
