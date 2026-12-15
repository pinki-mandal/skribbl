import type { Player } from '../core/Player';
import type { LeaderboardEntry } from '../types/domain';

export interface ScoreAwardResult {
  guesserPoints: number;
  drawerPoints: number;
}

const BASE_GUESS_POINTS = 100;
const MAX_TIME_BONUS = 250;
const ORDER_BONUSES = [50, 25, 10] as const;
const DRAWER_BASE_POINTS_PER_GUESS = 40;
const DRAWER_TIME_BONUS_PER_GUESS = 40;

/**
 * Deterministic server-authoritative scoring & leaderboard ranking service.
 *
 * Formula:
 * - timeRatio = clamp(remainingMs / totalDrawMs, 0, 1)
 * - orderBonus = 50 for 1st guesser, 25 for 2nd, 10 for 3rd, 0 thereafter
 * - guesserPoints = round(100 + 250 * timeRatio + orderBonus)
 * - drawerPoints = round(40 + 40 * timeRatio) per correct guess
 */
export class ScoringService {
  public calculatePoints(options: {
    guessOrder: number; // 1-based index of correct guess this turn
    remainingMs: number;
    totalDrawMs: number;
  }): ScoreAwardResult {
    const safeTotal = Math.max(1, options.totalDrawMs);
    const safeRemaining = Math.max(0, Math.min(safeTotal, options.remainingMs));
    const timeRatio = safeRemaining / safeTotal;

    const orderIndex = Math.max(0, options.guessOrder - 1);
    const orderBonus = orderIndex < ORDER_BONUSES.length ? ORDER_BONUSES[orderIndex] : 0;

    const guesserPoints = Math.round(
      BASE_GUESS_POINTS + MAX_TIME_BONUS * timeRatio + orderBonus
    );
    const drawerPoints = Math.round(
      DRAWER_BASE_POINTS_PER_GUESS + DRAWER_TIME_BONUS_PER_GUESS * timeRatio
    );

    return { guesserPoints, drawerPoints };
  }

  /**
   * Builds a sorted leaderboard from active players (excluding spectators),
   * assigning shared dense ranks on tied scores.
   */
  public buildLeaderboard(
    players: Player[],
    currentDrawerId: string | null
  ): LeaderboardEntry[] {
    const sorted = [...players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctGuesses !== a.correctGuesses) return b.correctGuesses - a.correctGuesses;
      return a.username.localeCompare(b.username);
    });

    let currentRank = 0;
    let lastScore: number | null = null;

    return sorted.map((player, index) => {
      if (lastScore === null || player.score !== lastScore) {
        currentRank = index + 1;
        lastScore = player.score;
      }

      return {
        playerId: player.id,
        username: player.username,
        avatar: { ...player.avatar },
        score: player.score,
        turnScore: player.turnScore,
        correctGuesses: player.correctGuesses,
        rank: currentRank,
        hasGuessed: player.hasGuessed,
        isDrawing: player.id === currentDrawerId,
        isHost: player.isHost,
        isConnected: player.isConnected,
      };
    });
  }
}

export const scoringService = new ScoringService();
