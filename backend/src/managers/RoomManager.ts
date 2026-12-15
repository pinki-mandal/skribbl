import crypto from 'crypto';
import { Player, Room, type GameCallbacks, type GameTimingConfig } from '../core';
import { persistenceService } from '../services/PersistenceService';
import type {
  BannedPlayerInfo,
  ChatMessage,
  CompletedRoundReplay,
  GamePhase,
  GameStatePayload,
  PlayerRole,
  PublicRoomSummary,
  RoomSettings,
  UserReportRecord,
  VoteKickState,
} from '../types/domain';
import type {
  CanvasStatePayload,
  CreateRoomPayload,
  JoinAsSpectatorPayload,
  JoinRoomPayload,
  QuickJoinPayload,
} from '../types/socket';
import {
  DEFAULT_ROOM_SETTINGS,
  sanitizeModerationReason,
  sanitizePlayerName,
  validateAvatarConfig,
  validateReportPayload,
  validateRoomCode,
  validateRoomSettings,
  validateVisibility,
} from '../utils/validation';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const DEFAULT_RECONNECT_GRACE_MS = 8000;

export interface RoomManagerOptions {
  reconnectGraceMs?: number;
  gameTiming?: Partial<GameTimingConfig>;
  gameCallbacks?: GameCallbacks;
  onPermanentDisconnect?: (result: LeaveRoomOutcome) => void;
  onVoteKickExpired?: (room: Room, state: VoteKickState) => void;
}

export interface CreateRoomOutcome {
  ok: true;
  room: Room;
  player: Player;
}

export interface JoinRoomOutcome {
  ok: true;
  room: Room;
  player: Player;
  reconnected: boolean;
}

export interface LeaveRoomOutcome {
  roomCode: string;
  roomDeleted: boolean;
  room: Room | null;
  player: Player;
  hostTransfer: { previousHostId: string; newHost: Player } | null;
  cancelledVoteKick?: VoteKickState | null;
}

export interface ErrorOutcome {
  ok: false;
  message: string;
}

/**
 * In-memory registry and lifecycle manager for active multiplayer rooms.
 * Designed independently of Socket.IO transport so persistence can later plug in cleanly.
 */
export class RoomManager {
  private readonly rooms: Map<string, Room> = new Map();
  private readonly socketIndex: Map<string, { roomCode: string; playerId: string }> = new Map();
  private readonly disconnectTimers: Map<string, NodeJS.Timeout> = new Map();
  private readonly voteKickTimers: Map<string, NodeJS.Timeout> = new Map();
  private readonly reconnectGraceMs: number;
  private readonly gameTiming?: Partial<GameTimingConfig>;
  private readonly gameCallbacks?: GameCallbacks;
  private readonly onPermanentDisconnect?: (result: LeaveRoomOutcome) => void;
  private readonly onVoteKickExpired?: (room: Room, state: VoteKickState) => void;

  constructor(options: RoomManagerOptions = {}) {
    this.reconnectGraceMs = options.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS;
    this.gameTiming = options.gameTiming;
    this.gameCallbacks = options.gameCallbacks;
    this.onPermanentDisconnect = options.onPermanentDisconnect;
    this.onVoteKickExpired = options.onVoteKickExpired;
  }

  private clearVoteKickTimer(roomCode: string): void {
    const existing = this.voteKickTimers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      this.voteKickTimers.delete(roomCode);
    }
  }

  public getRoom(roomCode: string): Room | undefined {
    return this.rooms.get(roomCode.trim().toUpperCase());
  }

  public getSessionForSocket(
    socketId: string
  ): { room: Room; player: Player } | null {
    const ref = this.socketIndex.get(socketId);
    if (!ref) {
      return null;
    }
    const room = this.rooms.get(ref.roomCode);
    if (!room) {
      this.socketIndex.delete(socketId);
      return null;
    }
    const player = room.getPlayer(ref.playerId);
    if (!player) {
      this.socketIndex.delete(socketId);
      return null;
    }
    return { room, player };
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = '';
      const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Unable to generate a unique room code.');
  }

  public createRoom(
    socketId: string,
    payload: CreateRoomPayload
  ): CreateRoomOutcome | ErrorOutcome {
    if (this.socketIndex.has(socketId)) {
      return { ok: false, message: 'Leave your current room before creating a new one.' };
    }

    const nameResult = sanitizePlayerName(payload?.playerName);
    if (!nameResult.ok) {
      return { ok: false, message: nameResult.error };
    }

    const visibilityResult = validateVisibility(payload?.visibility);
    if (!visibilityResult.ok) {
      return { ok: false, message: visibilityResult.error };
    }

    const settingsResult = validateRoomSettings(payload?.settings, DEFAULT_ROOM_SETTINGS);
    if (!settingsResult.ok) {
      return { ok: false, message: settingsResult.error };
    }

    const avatarResult = validateAvatarConfig(payload?.avatar);
    if (!avatarResult.ok) {
      return { ok: false, message: avatarResult.error };
    }

    const code = this.generateUniqueRoomCode();
    const playerId = crypto.randomUUID();

    const hostPlayer = new Player({
      id: playerId,
      socketId,
      username: nameResult.value,
      avatar: avatarResult.value,
      role: 'player',
      isHost: true,
      isReady: false,
    });

    const room = new Room({
      code,
      hostId: hostPlayer.id,
      visibility: visibilityResult.value,
      settings: settingsResult.value,
      gameTiming: this.gameTiming,
      gameCallbacks: this.gameCallbacks,
    });
    room.addPlayer(hostPlayer);

    this.rooms.set(code, room);
    this.socketIndex.set(socketId, { roomCode: code, playerId: hostPlayer.id });
    void persistenceService.upsertPlayerProfile({
      username: hostPlayer.username,
      avatar: hostPlayer.avatar,
    });

    return { ok: true, room, player: hostPlayer };
  }

  public joinRoom(
    socketId: string,
    payload: JoinRoomPayload
  ): JoinRoomOutcome | ErrorOutcome {
    if (this.socketIndex.has(socketId)) {
      return { ok: false, message: 'You are already in a room.' };
    }

    const codeResult = validateRoomCode(payload?.roomCode);
    if (!codeResult.ok) {
      return { ok: false, message: codeResult.error };
    }

    const room = this.rooms.get(codeResult.value);
    if (!room) {
      return { ok: false, message: 'Room not found or invitation link is invalid.' };
    }

    // Attempt reconnect first when both playerId and reconnectToken match.
    if (
      typeof payload.playerId === 'string' &&
      typeof payload.reconnectToken === 'string' &&
      payload.playerId &&
      payload.reconnectToken
    ) {
      const existing = room.getPlayer(payload.playerId);
      if (
        existing &&
        existing.reconnectToken.length === payload.reconnectToken.length &&
        crypto.timingSafeEqual(
          Buffer.from(existing.reconnectToken),
          Buffer.from(payload.reconnectToken)
        )
      ) {
        const timerKey = `${room.code}:${existing.id}`;
        const pendingTimer = this.disconnectTimers.get(timerKey);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          this.disconnectTimers.delete(timerKey);
        }

        if (existing.socketId && existing.socketId !== socketId) {
          this.socketIndex.delete(existing.socketId);
        }

        existing.setConnected(true, socketId);
        this.socketIndex.set(socketId, { roomCode: room.code, playerId: existing.id });

        return { ok: true, room, player: existing, reconnected: true };
      }
    }

    const nameResult = sanitizePlayerName(payload?.playerName);
    if (!nameResult.ok) {
      return { ok: false, message: nameResult.error };
    }

    const avatarResult = validateAvatarConfig(payload?.avatar);
    if (!avatarResult.ok) {
      return { ok: false, message: avatarResult.error };
    }

    const requestedRole: PlayerRole =
      payload?.role === 'spectator' ? 'spectator' : 'player';

    const canJoin = room.canJoin({
      username: nameResult.value,
      inviteToken: typeof payload?.inviteToken === 'string' ? payload.inviteToken : undefined,
      role: requestedRole,
    });
    if (!canJoin.ok) {
      return { ok: false, message: canJoin.reason };
    }

    const player = new Player({
      id: crypto.randomUUID(),
      socketId,
      username: nameResult.value,
      avatar: avatarResult.value,
      role: requestedRole,
      isHost: false,
      isReady: false,
    });

    room.addPlayer(player);
    this.socketIndex.set(socketId, { roomCode: room.code, playerId: player.id });
    void persistenceService.upsertPlayerProfile({
      username: player.username,
      avatar: player.avatar,
    });

    return { ok: true, room, player, reconnected: false };
  }

  public joinAsSpectator(
    socketId: string,
    payload: JoinAsSpectatorPayload
  ): JoinRoomOutcome | ErrorOutcome {
    return this.joinRoom(socketId, {
      roomCode: payload?.roomCode,
      playerName: payload?.playerName,
      avatar: payload?.avatar,
      inviteToken: payload?.inviteToken,
      role: 'spectator',
    });
  }

  public quickJoin(
    socketId: string,
    payload: QuickJoinPayload
  ): JoinRoomOutcome | ErrorOutcome {
    if (this.socketIndex.has(socketId)) {
      return { ok: false, message: 'You are already in a room.' };
    }

    const nameResult = sanitizePlayerName(payload?.playerName);
    if (!nameResult.ok) {
      return { ok: false, message: nameResult.error };
    }

    const candidateRooms = Array.from(this.rooms.values())
      .filter((room) => room.toPublicSummary() !== null && !room.hasUsername(nameResult.value))
      .sort((a, b) => b.getActivePlayers().length - a.getActivePlayers().length);

    if (candidateRooms.length === 0) {
      return {
        ok: false,
        message: 'No open public rooms are available right now. Create one to get started!',
      };
    }

    return this.joinRoom(socketId, {
      roomCode: candidateRooms[0].code,
      playerName: nameResult.value,
      avatar: payload?.avatar,
    });
  }

  public leaveRoom(
    socketId: string,
    reason: 'left' | 'disconnected' = 'left'
  ): LeaveRoomOutcome | null {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return null;
    }

    return this.removePlayerFromRoom(session.room, session.player, reason);
  }

  private removePlayerFromRoom(
    room: Room,
    player: Player,
    reason: 'left' | 'disconnected'
  ): LeaveRoomOutcome {
    const timerKey = `${room.code}:${player.id}`;
    const pendingTimer = this.disconnectTimers.get(timerKey);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.disconnectTimers.delete(timerKey);
    }

    this.socketIndex.delete(player.socketId);
    const wasHost = player.id === room.hostId;
    room.removePlayer(player.id);

    let cancelledVoteKick: VoteKickState | null = null;
    if (room.activeVoteKick && room.activeVoteKick.targetPlayerId === player.id) {
      this.clearVoteKickTimer(room.code);
      cancelledVoteKick = room.cancelVoteKick('cancelled');
    }

    if (room.players.size === 0) {
      this.clearVoteKickTimer(room.code);
      room.dispose();
      this.rooms.delete(room.code);
      return {
        roomCode: room.code,
        roomDeleted: true,
        room: null,
        player,
        hostTransfer: null,
        cancelledVoteKick,
      };
    }

    let hostTransfer: { previousHostId: string; newHost: Player } | null = null;
    if (wasHost) {
      hostTransfer = room.promoteNextEligibleHost();
    }

    // If no connected players remain, delete the abandoned room.
    if (room.getConnectedPlayers().length === 0) {
      this.clearVoteKickTimer(room.code);
      for (const remaining of room.players.values()) {
        const key = `${room.code}:${remaining.id}`;
        const t = this.disconnectTimers.get(key);
        if (t) {
          clearTimeout(t);
          this.disconnectTimers.delete(key);
        }
        this.socketIndex.delete(remaining.socketId);
      }
      room.dispose();
      this.rooms.delete(room.code);
      return {
        roomCode: room.code,
        roomDeleted: true,
        room: null,
        player,
        hostTransfer: null,
        cancelledVoteKick,
      };
    }

    room.game.handlePlayerDeparture(player.id, reason, true);

    return {
      roomCode: room.code,
      roomDeleted: false,
      room,
      player,
      hostTransfer,
      cancelledVoteKick,
    };
  }

  /**
   * Marks a disconnected player as offline and schedules permanent removal
   * after reconnectGraceMs unless they reconnect first.
   */
  public handleDisconnect(
    socketId: string
  ): { room: Room; player: Player; immediateOutcome: LeaveRoomOutcome | null } | null {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return null;
    }

    const { room, player } = session;
    this.socketIndex.delete(socketId);
    player.setConnected(false);

    // If no connected players remain at all, clean up immediately.
    if (room.getConnectedPlayers().length === 0 || this.reconnectGraceMs <= 0) {
      const immediateOutcome = this.removePlayerFromRoom(room, player, 'disconnected');
      return { room, player, immediateOutcome };
    }

    room.game.handlePlayerDeparture(player.id, 'disconnected', false);

    const timerKey = `${room.code}:${player.id}`;
    const existingTimer = this.disconnectTimers.get(timerKey);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.disconnectTimers.delete(timerKey);
      const currentRoom = this.rooms.get(room.code);
      const currentPlayer = currentRoom?.getPlayer(player.id);
      if (!currentRoom || !currentPlayer || currentPlayer.isConnected) {
        return;
      }
      const outcome = this.removePlayerFromRoom(currentRoom, currentPlayer, 'disconnected');
      this.onPermanentDisconnect?.(outcome);
    }, this.reconnectGraceMs);

    this.disconnectTimers.set(timerKey, timer);
    return { room, player, immediateOutcome: null };
  }

  public setPlayerReady(
    socketId: string,
    ready: boolean
  ): { ok: true; room: Room; player: Player } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    try {
      const player = session.room.setPlayerReady(session.player.id, ready);
      return { ok: true, room: session.room, player };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'Unable to update ready status.',
      };
    }
  }

  public updateRoomSettings(
    socketId: string,
    partialSettings: Partial<RoomSettings>
  ): { ok: true; room: Room; settings: RoomSettings } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const result = session.room.updateSettings(session.player.id, partialSettings);
    if (!result.ok) {
      return { ok: false, message: result.reason };
    }

    return { ok: true, room: session.room, settings: result.settings };
  }

  public transferHost(
    socketId: string,
    targetPlayerId: string
  ):
    | { ok: true; room: Room; previousHostId: string; newHost: Player }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    if (typeof targetPlayerId !== 'string' || !targetPlayerId.trim()) {
      return { ok: false, message: 'Target player is required.' };
    }

    const result = session.room.transferHost(session.player.id, targetPlayerId);
    if (!result.ok) {
      return { ok: false, message: result.reason };
    }

    return {
      ok: true,
      room: session.room,
      previousHostId: result.previousHostId,
      newHost: result.newHost,
    };
  }

  public startGame(
    socketId: string
  ): { ok: true; room: Room; phase: GamePhase; startedAt: string } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const result = session.room.startGame(session.player.id);
    if (!result.ok) {
      return { ok: false, message: result.reason };
    }

    return {
      ok: true,
      room: session.room,
      phase: result.phase,
      startedAt: result.startedAt,
    };
  }

  public selectWord(
    socketId: string,
    word: unknown
  ): { ok: true; room: Room } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const result = session.room.game.selectWord(session.player.id, word);
    if (!result.ok) {
      return { ok: false, message: result.message };
    }

    return { ok: true, room: session.room };
  }

  public getGameStateForSocket(socketId: string): GameStatePayload | null {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return null;
    }
    return session.room.game.getStateForPlayer(session.player.id);
  }

  public startStroke(
    socketId: string,
    payload: unknown
  ): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.startStroke(session.player.id, payload);
  }

  public moveStroke(
    socketId: string,
    payload: unknown
  ): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.moveStroke(session.player.id, payload);
  }

  public endStroke(
    socketId: string,
    payload: unknown
  ): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.endStroke(session.player.id, payload);
  }

  public undoDraw(socketId: string): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.undoLastStroke(session.player.id);
  }

  public redoDraw(socketId: string): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.redoLastStroke(session.player.id);
  }

  public fillCanvas(
    socketId: string,
    payload: unknown
  ): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.fillCanvas(session.player.id, payload);
  }

  public clearCanvas(socketId: string): { ok: true } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    return session.room.game.clearCanvas(session.player.id);
  }

  public getCanvasStateForSocket(socketId: string): CanvasStatePayload | null {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return null;
    }
    return session.room.game.getCanvasState();
  }

  public submitChat(
    socketId: string,
    rawMessage: unknown
  ): { ok: true; room: Room; chatMessage: ChatMessage } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const result = session.room.messageHandler.processChat(session.player, rawMessage);
    if (!result.ok) {
      return { ok: false, message: result.errorMessage };
    }

    return { ok: true, room: session.room, chatMessage: result.broadcastMessage };
  }

  public submitGuess(
    socketId: string,
    rawGuess: unknown
  ):
    | {
        ok: true;
        status: 'incorrect';
        room: Room;
        chatMessage: ChatMessage;
      }
    | {
        ok: true;
        status: 'close';
        room: Room;
        privateMessage: ChatMessage;
      }
    | {
        ok: true;
        status: 'correct';
        room: Room;
        announcement: ChatMessage;
        guesserId: string;
        guesserName: string;
        guesserScore: number;
        guesserTurnScore: number;
        drawerId: string | null;
        drawerScore: number;
        drawerTurnScore: number;
        pointsAwarded: number;
        drawerPointsAwarded: number;
        guessOrder: number;
        allGuessed: boolean;
      }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const { room, player } = session;
    const validation = room.messageHandler.processGuess(player, rawGuess);
    if (!validation.ok) {
      return { ok: false, message: validation.errorMessage };
    }

    if (validation.matchStatus === 'incorrect') {
      const chatMessage = room.messageHandler.createPlayerMessage(
        player,
        validation.sanitizedText,
        'guess_incorrect'
      );
      return { ok: true, status: 'incorrect', room, chatMessage };
    }

    if (validation.matchStatus === 'close') {
      const privateMessage: ChatMessage = {
        id: `${Date.now()}_close_${player.id}`,
        senderId: null,
        senderName: 'Hint',
        content: `"${validation.sanitizedText}" is close!`,
        type: 'close_guess',
        timestamp: new Date().toISOString(),
      };
      return { ok: true, status: 'close', room, privateMessage };
    }

    const scored = room.game.recordCorrectGuess(player.id);
    if (!scored.ok) {
      return { ok: false, message: scored.message };
    }

    const announcement = room.messageHandler.addGuessCorrectMessage(
      player,
      scored.pointsAwarded
    );

    return {
      ok: true,
      status: 'correct',
      room,
      announcement,
      guesserId: scored.guesserId,
      guesserName: scored.guesserName,
      guesserScore: scored.guesserScore,
      guesserTurnScore: scored.guesserTurnScore,
      drawerId: scored.drawerId,
      drawerScore: scored.drawerScore,
      drawerTurnScore: scored.drawerTurnScore,
      pointsAwarded: scored.pointsAwarded,
      drawerPointsAwarded: scored.drawerPointsAwarded,
      guessOrder: scored.guessOrder,
      allGuessed: scored.allGuessed,
    };
  }

  public listPublicRooms(): PublicRoomSummary[] {
    const summaries: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const summary = room.toPublicSummary();
      if (summary) {
        summaries.push(summary);
      }
    }
    return summaries.sort((a, b) => b.playerCount - a.playerCount);
  }

  public kickPlayer(
    socketId: string,
    targetPlayerId: unknown
  ):
    | {
        ok: true;
        room: Room;
        actor: Player;
        target: Player;
        targetSocketId: string;
        leaveOutcome: LeaveRoomOutcome;
      }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    if (typeof targetPlayerId !== 'string' || !targetPlayerId.trim()) {
      return { ok: false, message: 'Target player ID is required.' };
    }

    const validation = session.room.validateHostModerationTarget(
      session.player.id,
      targetPlayerId
    );
    if (!validation.ok) {
      return { ok: false, message: validation.reason };
    }

    const target = validation.target;
    const targetSocketId = target.socketId;
    const leaveOutcome = this.removePlayerFromRoom(session.room, target, 'left');

    void persistenceService.saveModerationEvent({
      roomCode: session.room.code,
      action: 'kick',
      actorId: session.player.id,
      actorName: session.player.username,
      targetId: target.id,
      targetName: target.username,
    });

    return {
      ok: true,
      room: session.room,
      actor: session.player,
      target,
      targetSocketId,
      leaveOutcome,
    };
  }

  public banPlayer(
    socketId: string,
    targetPlayerId: unknown,
    rawReason?: unknown
  ):
    | {
        ok: true;
        room: Room;
        actor: Player;
        target: Player;
        targetSocketId: string;
        banEntry: BannedPlayerInfo;
        leaveOutcome: LeaveRoomOutcome;
      }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    if (typeof targetPlayerId !== 'string' || !targetPlayerId.trim()) {
      return { ok: false, message: 'Target player ID is required.' };
    }

    const reason = sanitizeModerationReason(rawReason, 'Banned by host');

    const banned = session.room.banPlayer(
      session.player.id,
      targetPlayerId,
      reason
    );
    if (!banned.ok) {
      return { ok: false, message: banned.reason };
    }

    const targetSocketId = banned.target.socketId;
    const leaveOutcome = this.removePlayerFromRoom(
      session.room,
      banned.target,
      'left'
    );

    void persistenceService.saveBan({
      roomCode: session.room.code,
      targetPlayerId: banned.target.id,
      username: banned.banEntry.username,
      bannedByPlayerId: session.player.id,
      bannedByUsername: session.player.username,
      reason,
    });
    void persistenceService.saveModerationEvent({
      roomCode: session.room.code,
      action: 'ban',
      actorId: session.player.id,
      actorName: session.player.username,
      targetId: banned.target.id,
      targetName: banned.banEntry.username,
      reason,
    });

    return {
      ok: true,
      room: session.room,
      actor: session.player,
      target: banned.target,
      targetSocketId,
      banEntry: banned.banEntry,
      leaveOutcome,
    };
  }

  public unbanPlayer(
    socketId: string,
    target: { username?: unknown; targetPlayerId?: unknown }
  ):
    | { ok: true; room: Room; actor: Player; unbannedUsername: string; targetPlayerId: string }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    const username =
      typeof target?.username === 'string' ? target.username.trim() : undefined;
    const targetPlayerId =
      typeof target?.targetPlayerId === 'string'
        ? target.targetPlayerId.trim()
        : undefined;
    if (!username && !targetPlayerId) {
      return { ok: false, message: 'Username or player ID to unban is required.' };
    }

    const unbanned = session.room.unbanPlayer(session.player.id, {
      username,
      targetPlayerId,
    });
    if (!unbanned.ok) {
      return { ok: false, message: unbanned.reason };
    }

    void persistenceService.deactivateBan(
      session.room.code,
      unbanned.normalizedUsername
    );
    void persistenceService.saveModerationEvent({
      roomCode: session.room.code,
      action: 'unban',
      actorId: session.player.id,
      actorName: session.player.username,
      targetId: unbanned.playerId,
      targetName: unbanned.username,
    });

    return {
      ok: true,
      room: session.room,
      actor: session.player,
      unbannedUsername: unbanned.username,
      targetPlayerId: unbanned.playerId,
    };
  }

  public setPlayerMuted(
    socketId: string,
    targetPlayerId: unknown,
    muted: boolean
  ):
    | { ok: true; room: Room; actor: Player; target: Player; muted: boolean }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    if (typeof targetPlayerId !== 'string' || !targetPlayerId.trim()) {
      return { ok: false, message: 'Target player ID is required.' };
    }

    const result = session.room.setPlayerMuted(
      session.player.id,
      targetPlayerId,
      muted
    );
    if (!result.ok) {
      return { ok: false, message: result.reason };
    }

    void persistenceService.saveModerationEvent({
      roomCode: session.room.code,
      action: muted ? 'mute' : 'unmute',
      actorId: session.player.id,
      actorName: session.player.username,
      targetId: result.target.id,
      targetName: result.target.username,
    });

    return {
      ok: true,
      room: session.room,
      actor: session.player,
      target: result.target,
      muted,
    };
  }

  public startVoteKick(
    socketId: string,
    targetPlayerId: unknown,
    rawReason?: unknown
  ): { ok: true; room: Room; state: VoteKickState } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    if (typeof targetPlayerId !== 'string' || !targetPlayerId.trim()) {
      return { ok: false, message: 'Target player ID is required.' };
    }

    const reason = sanitizeModerationReason(rawReason, '');

    const started = session.room.startVoteKick(
      session.player.id,
      targetPlayerId,
      reason
    );
    if (!started.ok) {
      return { ok: false, message: started.reason };
    }

    const roomCode = session.room.code;
    this.clearVoteKickTimer(roomCode);
    const timer = setTimeout(() => {
      this.voteKickTimers.delete(roomCode);
      const room = this.rooms.get(roomCode);
      if (!room || !room.activeVoteKick) {
        return;
      }
      const failedState = room.cancelVoteKick('failed');
      if (failedState) {
        this.onVoteKickExpired?.(room, failedState);
      }
    }, started.durationMs);
    this.voteKickTimers.set(roomCode, timer);

    return { ok: true, room: session.room, state: started.vote };
  }

  public castVoteKickVote(
    socketId: string,
    vote: unknown
  ):
    | {
        ok: true;
        room: Room;
        outcome: 'pending' | 'passed' | 'failed';
        state: VoteKickState;
        kickedTarget?: Player | null;
        kickedTargetSocketId?: string | null;
        leaveOutcome?: LeaveRoomOutcome | null;
      }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }
    if (vote !== 'yes' && vote !== 'no') {
      return { ok: false, message: 'Vote must be "yes" or "no".' };
    }

    const result = session.room.castVoteKickVote(session.player.id, vote);
    if (!result.ok) {
      return { ok: false, message: result.reason };
    }

    if (result.outcome !== 'pending') {
      this.clearVoteKickTimer(session.room.code);
    }

    if (result.outcome === 'passed') {
      const target = session.room.getPlayer(result.state.targetPlayerId) ?? null;
      const targetSocketId = target?.socketId ?? null;
      const leaveOutcome = target
        ? this.removePlayerFromRoom(session.room, target, 'left')
        : null;

      void persistenceService.saveModerationEvent({
        roomCode: session.room.code,
        action: 'votekick_passed',
        actorId: result.state.initiatorId,
        actorName: result.state.initiatorName,
        targetId: result.state.targetPlayerId,
        targetName: result.state.targetUsername,
        reason: result.state.reason || undefined,
      });

      return {
        ok: true,
        room: session.room,
        outcome: result.outcome,
        state: result.state,
        kickedTarget: target,
        kickedTargetSocketId: targetSocketId,
        leaveOutcome,
      };
    }

    return {
      ok: true,
      room: session.room,
      outcome: result.outcome,
      state: result.state,
    };
  }

  public reportPlayer(
    socketId: string,
    rawPayload: unknown
  ): { ok: true; room: Room; report: UserReportRecord } | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const validated = validateReportPayload(rawPayload);
    if (!validated.ok) {
      return { ok: false, message: validated.error };
    }

    const result = session.room.addReport({
      reporterId: session.player.id,
      targetPlayerId: validated.value.targetPlayerId,
      reason: validated.value.reason,
      description: validated.value.description,
    });
    if (!result.ok) {
      return { ok: false, message: result.reason };
    }

    void persistenceService.saveReport(result.report);
    return { ok: true, room: session.room, report: result.report };
  }

  public getModerationStateForSocket(socketId: string):
    | {
        ok: true;
        roomCode: string;
        bannedPlayers: BannedPlayerInfo[];
        reports: UserReportRecord[];
        activeVoteKick: VoteKickState | null;
      }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    const reportsRes = session.room.getReportsForHost(session.player.id);
    if (!reportsRes.ok) {
      return { ok: false, message: reportsRes.reason };
    }

    return {
      ok: true,
      roomCode: session.room.code,
      bannedPlayers: session.room.getBannedList(),
      reports: reportsRes.reports,
      activeVoteKick: session.room.activeVoteKick
        ? session.room.toVoteKickState('active')
        : null,
    };
  }

  public getCompletedReplaysForSocket(
    socketId: string,
    roundIndex?: unknown
  ):
    | {
        ok: true;
        roomCode: string;
        replays: CompletedRoundReplay[];
        totalCompletedRounds: number;
      }
    | ErrorOutcome {
    const session = this.getSessionForSocket(socketId);
    if (!session) {
      return { ok: false, message: 'You are not in a room.' };
    }

    if (roundIndex !== undefined && typeof roundIndex !== 'number') {
      return { ok: false, message: 'Round index must be a number.' };
    }

    const result = session.room.game.getCompletedReplays(roundIndex);
    if (!result.ok) {
      return { ok: false, message: result.message };
    }

    return {
      ok: true,
      roomCode: session.room.code,
      replays: result.replays,
      totalCompletedRounds: session.room.game.completedReplays.length,
    };
  }

  public dispose(): void {
    for (const timer of this.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectTimers.clear();
    for (const timer of this.voteKickTimers.values()) {
      clearTimeout(timer);
    }
    this.voteKickTimers.clear();
    for (const room of this.rooms.values()) {
      room.dispose();
    }
    this.rooms.clear();
    this.socketIndex.clear();
  }
}
