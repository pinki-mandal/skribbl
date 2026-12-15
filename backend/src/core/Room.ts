import crypto from 'crypto';
import type {
  BannedPlayerInfo,
  GamePhase,
  PlayerRole,
  PublicRoomSummary,
  ReportReason,
  RoomSettings,
  RoomSnapshot,
  RoomVisibility,
  UserReportRecord,
  VoteKickState,
} from '../types/domain';
import { validateRoomSettings } from '../utils/validation';
import { Game, type GameCallbacks, type GameTimingConfig } from './Game';
import { MessageHandler } from './MessageHandler';
import { Player } from './Player';

export interface ActiveVoteKick {
  voteId: string;
  targetPlayerId: string;
  targetUsername: string;
  initiatorId: string;
  initiatorUsername: string;
  reason?: string;
  yesVoterIds: Set<string>;
  noVoterIds: Set<string>;
  eligibleVoterIds: Set<string>;
  threshold: number;
  expiresAtMs: number;
}

const VOTEKICK_DURATION_MS = 30_000;
const VOTEKICK_COOLDOWN_MS = 30_000;

export interface RoomInitOptions {
  code: string;
  hostId: string;
  visibility: RoomVisibility;
  settings: RoomSettings;
  inviteToken?: string | null;
  gameTiming?: Partial<GameTimingConfig>;
  gameCallbacks?: GameCallbacks;
}

/**
 * Domain model encapsulating room lifecycle, player/spectator rosters,
 * configurable settings, invite metadata, ready state, host controls, and the active Game.
 */
export class Room {
  public readonly code: string;
  public readonly createdAt: Date;
  public hostId: string;
  public visibility: RoomVisibility;
  public settings: RoomSettings;
  public readonly inviteToken: string | null;
  public readonly players: Map<string, Player> = new Map();
  public readonly bannedPlayerIds: Set<string> = new Set();
  public readonly bannedPlayers: Map<string, BannedPlayerInfo> = new Map();
  public readonly reports: UserReportRecord[] = [];
  public readonly voteKickBallots: Map<string, Set<string>> = new Map();
  public activeVoteKick: ActiveVoteKick | null = null;
  private readonly voteKickTargetCooldowns: Map<string, number> = new Map();
  private readonly voteKickInitiatorCooldowns: Map<string, number> = new Map();
  public readonly game: Game;
  public readonly messageHandler: MessageHandler;

  constructor(options: RoomInitOptions) {
    this.code = options.code;
    this.hostId = options.hostId;
    this.visibility = options.visibility;
    this.settings = {
      ...options.settings,
      customWords: [...options.settings.customWords],
    };
    this.inviteToken =
      options.visibility === 'private'
        ? options.inviteToken ?? crypto.randomBytes(16).toString('hex')
        : null;
    this.createdAt = new Date();
    this.game = new Game(this, options.gameTiming, options.gameCallbacks);
    this.messageHandler = new MessageHandler(this);
  }

  public dispose(): void {
    this.game.dispose();
  }

  public getActivePlayers(): Player[] {
    return Array.from(this.players.values()).filter((player) => player.role === 'player');
  }

  public getConnectedPlayers(): Player[] {
    return this.getActivePlayers().filter((player) => player.isConnected);
  }

  public getSpectators(): Player[] {
    return Array.from(this.players.values()).filter((player) => player.role === 'spectator');
  }

  public getPlayer(playerId: string): Player | undefined {
    return this.players.get(playerId);
  }

  public getPlayerBySocketId(socketId: string): Player | undefined {
    for (const player of this.players.values()) {
      if (player.socketId === socketId) {
        return player;
      }
    }
    return undefined;
  }

  public hasUsername(username: string, excludePlayerId?: string): boolean {
    const normalized = username.trim().toLowerCase();
    for (const player of this.players.values()) {
      if (player.id !== excludePlayerId && player.username.toLowerCase() === normalized) {
        return true;
      }
    }
    return false;
  }

  public isFull(): boolean {
    return this.getActivePlayers().length >= this.settings.maxPlayers;
  }

  public hasValidInviteToken(token: string | undefined): boolean {
    if (this.visibility === 'public') {
      return true;
    }
    if (!this.inviteToken || !token || token.length !== this.inviteToken.length) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(this.inviteToken), Buffer.from(token));
  }

  public canJoin(options: {
    username: string;
    inviteToken?: string;
    role?: PlayerRole;
  }): { ok: true } | { ok: false; reason: string } {
    if (!this.hasValidInviteToken(options.inviteToken)) {
      // Generic message prevents private room code enumeration.
      return { ok: false, reason: 'Room not found or invitation link is invalid.' };
    }

    const normalizedUsername = options.username.trim().toLowerCase();
    if (this.bannedPlayers.has(normalizedUsername)) {
      return { ok: false, reason: 'You are banned from this room.' };
    }

    const role = options.role ?? 'player';

    if (role === 'spectator') {
      if (!this.settings.allowSpectators) {
        return { ok: false, reason: 'Spectator mode is disabled for this room.' };
      }
      if (this.game.phase === 'GAME_END') {
        return { ok: false, reason: 'This match has already ended.' };
      }
    } else {
      if (this.game.phase !== 'LOBBY') {
        return { ok: false, reason: 'This room has already started.' };
      }

      if (this.isFull()) {
        return { ok: false, reason: 'This room is already full.' };
      }
    }

    if (this.hasUsername(options.username)) {
      return { ok: false, reason: 'A player with that name is already in the room.' };
    }

    return { ok: true };
  }

  public addPlayer(player: Player): void {
    this.players.set(player.id, player);
    if (player.isHost) {
      this.hostId = player.id;
    }
  }

  public removePlayer(playerId: string): Player | null {
    const existing = this.players.get(playerId);
    if (!existing) {
      return null;
    }
    this.players.delete(playerId);
    return existing;
  }

  public setPlayerReady(playerId: string, ready: boolean): Player {
    const player = this.players.get(playerId);
    if (!player) {
      throw new Error('Player is not in this room.');
    }
    if (this.game.phase !== 'LOBBY') {
      throw new Error('Ready status can only be changed in the lobby.');
    }
    player.setReady(ready);
    return player;
  }

  public updateSettings(
    actorId: string,
    partialSettings: Partial<RoomSettings>
  ): { ok: true; settings: RoomSettings } | { ok: false; reason: string } {
    if (actorId !== this.hostId) {
      return { ok: false, reason: 'Only the room host can update room settings.' };
    }

    if (this.game.phase !== 'LOBBY') {
      return { ok: false, reason: 'Room settings cannot be changed after the game starts.' };
    }

    const validated = validateRoomSettings(partialSettings, this.settings);
    if (!validated.ok) {
      return { ok: false, reason: validated.error };
    }

    if (validated.value.maxPlayers < this.getActivePlayers().length) {
      return {
        ok: false,
        reason: `Max players cannot be lower than current player count (${this.getActivePlayers().length}).`,
      };
    }

    this.settings = validated.value;
    return { ok: true, settings: { ...this.settings, customWords: [...this.settings.customWords] } };
  }

  public transferHost(
    actorId: string,
    targetPlayerId: string
  ):
    | { ok: true; previousHostId: string; newHost: Player }
    | { ok: false; reason: string } {
    if (actorId !== this.hostId) {
      return { ok: false, reason: 'Only the room host can transfer host ownership.' };
    }

    if (targetPlayerId === this.hostId) {
      return { ok: false, reason: 'You are already the host.' };
    }

    const target = this.players.get(targetPlayerId);
    if (!target || target.role !== 'player' || !target.isConnected) {
      return { ok: false, reason: 'Target player must be a connected active player in the room.' };
    }

    const previousHostId = this.hostId;
    const previousHost = this.players.get(previousHostId);
    if (previousHost) {
      previousHost.isHost = false;
    }

    target.isHost = true;
    this.hostId = target.id;
    return { ok: true, previousHostId, newHost: target };
  }

  /**
   * Promotes the next eligible connected player to host when the previous host leaves permanently.
   */
  public promoteNextEligibleHost(): { previousHostId: string; newHost: Player } | null {
    const previousHostId = this.hostId;
    const nextHost = this.getConnectedPlayers().find((player) => player.id !== previousHostId);
    if (!nextHost) {
      return null;
    }

    for (const player of this.players.values()) {
      player.isHost = player.id === nextHost.id;
    }
    this.hostId = nextHost.id;
    return { previousHostId, newHost: nextHost };
  }

  public validateStartGame(actorId: string): { ok: true } | { ok: false; reason: string } {
    if (actorId !== this.hostId) {
      return { ok: false, reason: 'Only the room host can start the game.' };
    }

    if (this.game.phase !== 'LOBBY') {
      return { ok: false, reason: 'Game start has already been initiated.' };
    }

    const activePlayers = this.getActivePlayers();
    if (activePlayers.length < 2) {
      return { ok: false, reason: 'At least 2 players are required to start the game.' };
    }

    const disconnectedPlayers = activePlayers.filter((player) => !player.isConnected);
    if (disconnectedPlayers.length > 0) {
      return {
        ok: false,
        reason: 'All players must be connected before starting the game.',
      };
    }

    const unreadyPlayers = activePlayers.filter((player) => !player.isReady);
    if (unreadyPlayers.length > 0) {
      return {
        ok: false,
        reason: `All players must be ready before starting (${activePlayers.length - unreadyPlayers.length}/${activePlayers.length} ready).`,
      };
    }

    return { ok: true };
  }

  public startGame(
    actorId: string
  ):
    | { ok: true; phase: GamePhase; startedAt: string }
    | { ok: false; reason: string } {
    const validation = this.validateStartGame(actorId);
    if (!validation.ok) {
      return validation;
    }

    this.game.beginStarting();
    return {
      ok: true,
      phase: this.game.phase,
      startedAt: new Date().toISOString(),
    };
  }

  public getInvitePath(): string {
    if (this.visibility === 'private' && this.inviteToken) {
      return `/?room=${encodeURIComponent(this.code)}&invite=${encodeURIComponent(this.inviteToken)}`;
    }
    return `/?room=${encodeURIComponent(this.code)}`;
  }

  public toSnapshot(includeInvite = true): RoomSnapshot {
    return {
      code: this.code,
      visibility: this.visibility,
      hostId: this.hostId,
      phase: this.game.phase,
      settings: {
        ...this.settings,
        customWords: [...this.settings.customWords],
      },
      players: this.getActivePlayers().map((player) => player.toSnapshot()),
      spectators: this.getSpectators().map((spectator) => spectator.toSnapshot()),
      ...(includeInvite ? { invitePath: this.getInvitePath() } : {}),
    };
  }

  public toPublicSummary(): PublicRoomSummary | null {
    if (this.visibility !== 'public' || this.game.phase !== 'LOBBY' || this.isFull()) {
      return null;
    }

    const host = this.players.get(this.hostId);
    return {
      code: this.code,
      hostName: host?.username ?? 'Host',
      playerCount: this.getActivePlayers().length,
      spectatorCount: this.getSpectators().length,
      maxPlayers: this.settings.maxPlayers,
      phase: this.game.phase,
      settings: {
        ...this.settings,
        customWords: [],
      },
    };
  }

  public validateHostModerationTarget(
    actorId: string,
    targetPlayerId: string
  ): { ok: true; target: Player } | { ok: false; reason: string } {
    if (actorId !== this.hostId) {
      return { ok: false, reason: 'Only the room host can perform moderation actions.' };
    }
    if (targetPlayerId === actorId) {
      return { ok: false, reason: 'You cannot moderate yourself.' };
    }
    const target = this.players.get(targetPlayerId);
    if (!target) {
      return { ok: false, reason: 'Target user is not in this room.' };
    }
    return { ok: true, target };
  }

  public banPlayer(
    actorId: string,
    targetPlayerId: string,
    reason = 'Banned by host'
  ):
    | { ok: true; target: Player; banEntry: BannedPlayerInfo }
    | { ok: false; reason: string } {
    const check = this.validateHostModerationTarget(actorId, targetPlayerId);
    if (!check.ok) {
      return check;
    }

    const normalizedUsername = check.target.username.trim().toLowerCase();
    const banEntry: BannedPlayerInfo = {
      playerId: check.target.id,
      username: check.target.username,
      reason: reason.trim() || 'Banned by host',
      bannedAt: new Date().toISOString(),
    };

    this.bannedPlayerIds.add(check.target.id);
    this.bannedPlayers.set(normalizedUsername, banEntry);

    return { ok: true, target: check.target, banEntry };
  }

  public unbanPlayer(
    actorId: string,
    target: { username?: string; targetPlayerId?: string }
  ):
    | { ok: true; username: string; playerId: string; normalizedUsername: string }
    | { ok: false; reason: string } {
    if (actorId !== this.hostId) {
      return { ok: false, reason: 'Only the room host can unban players.' };
    }

    let matchedKey: string | null = null;
    let existing: BannedPlayerInfo | undefined;

    if (target.username?.trim()) {
      matchedKey = target.username.trim().toLowerCase();
      existing = this.bannedPlayers.get(matchedKey);
    } else if (target.targetPlayerId?.trim()) {
      for (const [key, entry] of this.bannedPlayers.entries()) {
        if (entry.playerId === target.targetPlayerId.trim()) {
          matchedKey = key;
          existing = entry;
          break;
        }
      }
    }

    if (!existing || !matchedKey) {
      return { ok: false, reason: 'No active ban found for that player.' };
    }

    this.bannedPlayers.delete(matchedKey);
    this.bannedPlayerIds.delete(existing.playerId);
    return {
      ok: true,
      username: existing.username,
      playerId: existing.playerId,
      normalizedUsername: matchedKey,
    };
  }

  public setPlayerMuted(
    actorId: string,
    targetPlayerId: string,
    muted: boolean
  ): { ok: true; target: Player } | { ok: false; reason: string } {
    const check = this.validateHostModerationTarget(actorId, targetPlayerId);
    if (!check.ok) {
      return check;
    }

    check.target.isMuted = muted;
    return { ok: true, target: check.target };
  }

  public getBannedList(): BannedPlayerInfo[] {
    return Array.from(this.bannedPlayers.values()).map((entry) => ({ ...entry }));
  }

  public addReport(options: {
    reporterId: string;
    targetPlayerId: string;
    reason: ReportReason;
    description?: string;
  }):
    | { ok: true; report: UserReportRecord }
    | { ok: false; reason: string } {
    const reporter = this.players.get(options.reporterId);
    if (!reporter) {
      return { ok: false, reason: 'Reporter is not in this room.' };
    }
    if (options.targetPlayerId === options.reporterId) {
      return { ok: false, reason: 'You cannot report yourself.' };
    }
    const target = this.players.get(options.targetPlayerId);
    if (!target) {
      return { ok: false, reason: 'Reported user is not in this room.' };
    }

    const nowMs = Date.now();
    const recentDuplicate = this.reports.find(
      (entry) =>
        entry.reporterId === reporter.id &&
        entry.reportedPlayerId === target.id &&
        nowMs - Date.parse(entry.createdAt) < 60_000
    );
    if (recentDuplicate) {
      return {
        ok: false,
        reason: 'You already submitted a recent report against this player.',
      };
    }

    const report: UserReportRecord = {
      id: crypto.randomUUID(),
      roomCode: this.code,
      reporterId: reporter.id,
      reporterName: reporter.username,
      reportedPlayerId: target.id,
      reportedPlayerName: target.username,
      reason: options.reason,
      description: options.description ?? '',
      createdAt: new Date(nowMs).toISOString(),
    };
    this.reports.push(report);
    return { ok: true, report };
  }

  public getReportsForHost(
    actorId: string
  ): { ok: true; reports: UserReportRecord[] } | { ok: false; reason: string } {
    if (actorId !== this.hostId) {
      return { ok: false, reason: 'Only the room host can view room reports.' };
    }
    return { ok: true, reports: [...this.reports] };
  }

  public startVoteKick(
    initiatorId: string,
    targetPlayerId: string,
    reason?: string
  ):
    | { ok: true; vote: VoteKickState; durationMs: number }
    | { ok: false; reason: string } {
    const initiator = this.players.get(initiatorId);
    if (!initiator || initiator.role !== 'player' || !initiator.isConnected) {
      return { ok: false, reason: 'Only connected active players can start a votekick.' };
    }
    if (targetPlayerId === initiatorId) {
      return { ok: false, reason: 'You cannot start a votekick against yourself.' };
    }

    const target = this.players.get(targetPlayerId);
    if (!target || target.role !== 'player') {
      return { ok: false, reason: 'Target player is not an active player in this room.' };
    }

    if (this.activeVoteKick) {
      return { ok: false, reason: 'A votekick is already in progress.' };
    }

    const nowMs = Date.now();
    const initiatorCooldownUntil = this.voteKickInitiatorCooldowns.get(initiatorId) ?? 0;
    if (nowMs < initiatorCooldownUntil) {
      const waitSec = Math.ceil((initiatorCooldownUntil - nowMs) / 1000);
      return {
        ok: false,
        reason: `Please wait ${waitSec}s before starting another votekick.`,
      };
    }

    const targetKey = target.username.trim().toLowerCase();
    const targetCooldownUntil = this.voteKickTargetCooldowns.get(targetKey) ?? 0;
    if (nowMs < targetCooldownUntil) {
      const waitSec = Math.ceil((targetCooldownUntil - nowMs) / 1000);
      return {
        ok: false,
        reason: `A votekick against ${target.username} ended recently. Wait ${waitSec}s.`,
      };
    }

    const connectedActive = this.getConnectedPlayers();
    if (connectedActive.length < 3) {
      return {
        ok: false,
        reason: 'Votekick requires at least 3 connected active players.',
      };
    }

    const eligibleVoterIds = new Set(
      connectedActive
        .filter((p) => p.id !== target.id)
        .map((p) => p.id)
    );
    const threshold = Math.max(2, Math.floor(eligibleVoterIds.size / 2) + 1);
    const voteId = crypto.randomUUID();

    this.activeVoteKick = {
      voteId,
      targetPlayerId: target.id,
      targetUsername: target.username,
      initiatorId: initiator.id,
      initiatorUsername: initiator.username,
      ...(reason ? { reason } : {}),
      yesVoterIds: new Set([initiator.id]),
      noVoterIds: new Set(),
      eligibleVoterIds,
      threshold,
      expiresAtMs: nowMs + VOTEKICK_DURATION_MS,
    };

    this.voteKickInitiatorCooldowns.set(initiator.id, nowMs + VOTEKICK_COOLDOWN_MS);
    this.voteKickTargetCooldowns.set(targetKey, nowMs + VOTEKICK_COOLDOWN_MS);
    this.voteKickBallots.set(voteId, this.activeVoteKick.yesVoterIds);

    return {
      ok: true,
      vote: this.toVoteKickState('active'),
      durationMs: VOTEKICK_DURATION_MS,
    };
  }

  public castVoteKickVote(
    voterId: string,
    vote: 'yes' | 'no'
  ):
    | { ok: true; state: VoteKickState; outcome: 'pending' | 'passed' | 'failed' }
    | { ok: false; reason: string } {
    const active = this.activeVoteKick;
    if (!active) {
      return { ok: false, reason: 'There is no active votekick in this room.' };
    }

    const voter = this.players.get(voterId);
    if (!voter || voter.role !== 'player' || !voter.isConnected) {
      return { ok: false, reason: 'Only connected active players can vote.' };
    }

    if (voter.id === active.targetPlayerId) {
      return { ok: false, reason: 'You cannot vote on your own votekick nomination.' };
    }

    if (!active.eligibleVoterIds.has(voter.id)) {
      return { ok: false, reason: 'You are not eligible to vote in this votekick.' };
    }

    if (active.yesVoterIds.has(voter.id) || active.noVoterIds.has(voter.id)) {
      return { ok: false, reason: 'You have already voted in this votekick.' };
    }

    if (vote === 'yes') {
      active.yesVoterIds.add(voter.id);
    } else {
      active.noVoterIds.add(voter.id);
    }

    if (active.yesVoterIds.size >= active.threshold) {
      const state = this.toVoteKickState('passed');
      this.activeVoteKick = null;
      return { ok: true, state, outcome: 'passed' };
    }

    const remainingVoters =
      active.eligibleVoterIds.size - active.yesVoterIds.size - active.noVoterIds.size;
    if (active.yesVoterIds.size + remainingVoters < active.threshold) {
      const state = this.toVoteKickState('failed');
      this.activeVoteKick = null;
      return { ok: true, state, outcome: 'failed' };
    }

    return {
      ok: true,
      state: this.toVoteKickState('active'),
      outcome: 'pending',
    };
  }

  public cancelVoteKick(status: 'failed' | 'cancelled' = 'cancelled'): VoteKickState | null {
    if (!this.activeVoteKick) {
      return null;
    }
    const state = this.toVoteKickState(status);
    this.activeVoteKick = null;
    return state;
  }

  public toVoteKickState(status: VoteKickState['status'] = 'active'): VoteKickState {
    if (!this.activeVoteKick) {
      throw new Error('No active votekick to serialize.');
    }
    return {
      id: this.activeVoteKick.voteId,
      targetPlayerId: this.activeVoteKick.targetPlayerId,
      targetUsername: this.activeVoteKick.targetUsername,
      initiatorId: this.activeVoteKick.initiatorId,
      initiatorName: this.activeVoteKick.initiatorUsername,
      reason: this.activeVoteKick.reason ?? '',
      yesCount: this.activeVoteKick.yesVoterIds.size,
      noCount: this.activeVoteKick.noVoterIds.size,
      threshold: this.activeVoteKick.threshold,
      eligibleCount: this.activeVoteKick.eligibleVoterIds.size,
      votedPlayerIds: [
        ...Array.from(this.activeVoteKick.yesVoterIds),
        ...Array.from(this.activeVoteKick.noVoterIds),
      ],
      expiresAtMs: this.activeVoteKick.expiresAtMs,
      status,
    };
  }
}
