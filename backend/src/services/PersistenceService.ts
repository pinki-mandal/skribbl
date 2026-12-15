import mongoose from 'mongoose';
import {
  GameRecordModel,
  PlayerBanModel,
  PlayerProfileModel,
  RoomModerationRecordModel,
  RoundReplayRecordModel,
  UserReportModel,
  type ModerationActionType,
} from '../models';
import type {
  AvatarConfig,
  CompletedRoundReplay,
  GameOverReason,
  LeaderboardEntry,
  RoomSettings,
  RoomVisibility,
  UserReportRecord,
} from '../types/domain';

export interface PersistedGameSummary {
  id: string;
  roomCode: string;
  visibility: RoomVisibility;
  totalRounds: number;
  completedRounds: number;
  reason: GameOverReason;
  winner: {
    playerId: string;
    username: string;
    score: number;
    correctGuesses: number;
  } | null;
  rankings: Array<{
    playerId: string;
    username: string;
    score: number;
    correctGuesses: number;
    rank: number;
  }>;
  endedAt: string;
}

export interface PersistedPlayerSummary {
  username: string;
  avatar: AvatarConfig;
  gamesPlayed: number;
  gamesWon: number;
  totalScore: number;
  correctGuesses: number;
  lastSeenAt: string;
}

/**
 * Persistence facade wrapping Mongoose operations.
 * Gracefully degrades to no-op when MongoDB is disconnected so in-memory gameplay never stalls.
 */
export class PersistenceService {
  public isConnected(): boolean {
    return mongoose.connection.readyState === 1;
  }

  public async upsertPlayerProfile(options: {
    username: string;
    avatar: AvatarConfig;
    scoreDelta?: number;
    correctGuessesDelta?: number;
    gamesPlayedDelta?: number;
    gamesWonDelta?: number;
  }): Promise<void> {
    if (!this.isConnected()) return;

    try {
      const normalizedUsername = options.username.trim().toLowerCase();
      await PlayerProfileModel.findOneAndUpdate(
        { normalizedUsername },
        {
          $set: {
            username: options.username.trim(),
            normalizedUsername,
            avatar: { ...options.avatar },
            lastSeenAt: new Date(),
          },
          $inc: {
            totalScore: options.scoreDelta ?? 0,
            correctGuesses: options.correctGuessesDelta ?? 0,
            gamesPlayed: options.gamesPlayedDelta ?? 0,
            gamesWon: options.gamesWonDelta ?? 0,
          },
        },
        { upsert: true, new: true, runValidators: true }
      );
    } catch (error) {
      console.error('[persistence] Failed to upsert player profile:', error);
    }
  }

  public async saveCompletedGame(options: {
    roomCode: string;
    visibility: RoomVisibility;
    totalRounds: number;
    completedRounds: number;
    reason: GameOverReason;
    settings: RoomSettings;
    winner: LeaderboardEntry | null;
    rankings: LeaderboardEntry[];
  }): Promise<void> {
    if (!this.isConnected()) return;

    try {
      await GameRecordModel.create({
        roomCode: options.roomCode,
        visibility: options.visibility,
        totalRounds: options.totalRounds,
        completedRounds: options.completedRounds,
        reason: options.reason,
        settings: {
          maxPlayers: options.settings.maxPlayers,
          rounds: options.settings.rounds,
          drawTimeSeconds: options.settings.drawTimeSeconds,
          wordChoices: options.settings.wordChoices,
          hints: options.settings.hints,
          wordCategory: options.settings.wordCategory,
          gameMode: options.settings.gameMode,
        },
        winner: options.winner
          ? {
              playerId: options.winner.playerId,
              username: options.winner.username,
              score: options.winner.score,
              correctGuesses: options.winner.correctGuesses,
            }
          : null,
        rankings: options.rankings.map((entry) => ({
          playerId: entry.playerId,
          username: entry.username,
          score: entry.score,
          correctGuesses: entry.correctGuesses,
          rank: entry.rank,
        })),
        endedAt: new Date(),
      });

      const topScore = options.winner?.score ?? null;
      await Promise.all(
        options.rankings.map((entry) =>
          this.upsertPlayerProfile({
            username: entry.username,
            avatar: entry.avatar,
            scoreDelta: entry.score,
            correctGuessesDelta: entry.correctGuesses,
            gamesPlayedDelta: 1,
            gamesWonDelta:
              topScore !== null && topScore > 0 && entry.score === topScore ? 1 : 0,
          })
        )
      );
    } catch (error) {
      console.error('[persistence] Failed to save completed game:', error);
    }
  }

  public async saveRoundReplay(replay: CompletedRoundReplay): Promise<void> {
    if (!this.isConnected()) return;

    try {
      await RoundReplayRecordModel.create({
        replayId: replay.replayId,
        roomCode: replay.roomCode,
        round: replay.round,
        turnIndex: replay.turnIndex,
        drawerId: replay.drawerId,
        drawerName: replay.drawerName,
        word: replay.word,
        durationMs: replay.durationMs,
        actions: replay.actions,
        completedAt: new Date(replay.completedAt),
      });
    } catch (error) {
      console.error('[persistence] Failed to save round replay:', error);
    }
  }

  public async saveModerationEvent(options: {
    roomCode: string;
    action: ModerationActionType;
    actorId: string;
    actorName: string;
    targetId: string;
    targetName: string;
    reason?: string;
  }): Promise<void> {
    if (!this.isConnected()) return;

    try {
      await RoomModerationRecordModel.create({
        roomCode: options.roomCode,
        action: options.action,
        actorId: options.actorId,
        actorName: options.actorName,
        targetId: options.targetId,
        targetName: options.targetName,
        reason: options.reason,
        occurredAt: new Date(),
      });
    } catch (error) {
      console.error('[persistence] Failed to save moderation event:', error);
    }
  }

  public async saveBan(options: {
    roomCode: string;
    targetPlayerId: string;
    username: string;
    bannedByPlayerId: string;
    bannedByUsername: string;
    reason: string;
  }): Promise<void> {
    if (!this.isConnected()) return;

    try {
      await PlayerBanModel.findOneAndUpdate(
        {
          roomCode: options.roomCode.toUpperCase(),
          normalizedUsername: options.username.trim().toLowerCase(),
          active: true,
        },
        {
          $set: {
            roomCode: options.roomCode.toUpperCase(),
            targetPlayerId: options.targetPlayerId,
            username: options.username.trim(),
            normalizedUsername: options.username.trim().toLowerCase(),
            bannedByPlayerId: options.bannedByPlayerId,
            bannedByUsername: options.bannedByUsername,
            reason: options.reason,
            active: true,
            bannedAt: new Date(),
            unbannedAt: null,
          },
        },
        { upsert: true, new: true, runValidators: true }
      );
    } catch (error) {
      console.error('[persistence] Failed to save player ban:', error);
    }
  }

  public async deactivateBan(roomCode: string, username: string): Promise<void> {
    if (!this.isConnected()) return;

    try {
      await PlayerBanModel.updateMany(
        {
          roomCode: roomCode.toUpperCase(),
          normalizedUsername: username.trim().toLowerCase(),
          active: true,
        },
        {
          $set: {
            active: false,
            unbannedAt: new Date(),
          },
        }
      );
    } catch (error) {
      console.error('[persistence] Failed to deactivate player ban:', error);
    }
  }

  public async saveReport(report: UserReportRecord): Promise<void> {
    if (!this.isConnected()) return;

    try {
      await UserReportModel.create({
        reportId: report.id,
        roomCode: report.roomCode,
        reporterId: report.reporterId,
        reporterName: report.reporterName,
        reportedPlayerId: report.reportedPlayerId,
        reportedPlayerName: report.reportedPlayerName,
        reason: report.reason,
        description: report.description,
        status: 'open',
      });
    } catch (error) {
      console.error('[persistence] Failed to save user report:', error);
    }
  }

  public async getRecentGames(limit = 10): Promise<PersistedGameSummary[]> {
    if (!this.isConnected()) return [];

    try {
      const docs = await GameRecordModel.find()
        .sort({ endedAt: -1 })
        .limit(Math.max(1, Math.min(25, limit)))
        .lean();

      return docs.map((doc) => ({
        id: String(doc._id),
        roomCode: doc.roomCode,
        visibility: doc.visibility,
        totalRounds: doc.totalRounds,
        completedRounds: doc.completedRounds,
        reason: doc.reason,
        winner: doc.winner ?? null,
        rankings: doc.rankings ?? [],
        endedAt: new Date(doc.endedAt).toISOString(),
      }));
    } catch (error) {
      console.error('[persistence] Failed to load recent games:', error);
      return [];
    }
  }

  public async getTopPlayers(limit = 10): Promise<PersistedPlayerSummary[]> {
    if (!this.isConnected()) return [];

    try {
      const docs = await PlayerProfileModel.find()
        .sort({ totalScore: -1 })
        .limit(Math.max(1, Math.min(25, limit)))
        .lean();

      return docs.map((doc) => ({
        username: doc.username,
        avatar: doc.avatar,
        gamesPlayed: doc.gamesPlayed,
        gamesWon: doc.gamesWon,
        totalScore: doc.totalScore,
        correctGuesses: doc.correctGuesses,
        lastSeenAt: new Date(doc.lastSeenAt).toISOString(),
      }));
    } catch (error) {
      console.error('[persistence] Failed to load top players:', error);
      return [];
    }
  }
}

export const persistenceService = new PersistenceService();
