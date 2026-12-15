import crypto from 'crypto';
import { scoringService } from '../services/ScoringService';
import { wordService } from '../services/WordService';
import type {
  ActiveDrawTool,
  CanvasStroke,
  ChatMessage,
  CompletedRoundReplay,
  DrawAction,
  GameOverReason,
  GamePhase,
  GameStatePayload,
  LeaderboardEntry,
  TurnEndReason,
} from '../types/domain';
import type {
  AllGuessedPayload,
  CanvasClearedPayload,
  CanvasStatePayload,
  DrawDataServerPayload,
  DrawUndonePayload,
  GameOverPayload,
  HintUpdatePayload,
  RoundEndPayload,
  RoundStartPayload,
  TimerUpdatePayload,
  WordChosenBroadcastPayload,
  WordOptionsPayload,
} from '../types/socket';
import {
  validateDrawFillPayload,
  validateDrawStartPayload,
  validatePointBatch,
  validateStrokeId,
} from '../utils/validation';
import type { Room } from './Room';

const MAX_STROKES_PER_TURN = 500;
const MAX_POINTS_PER_STROKE = 2000;
const MAX_POINTS_PER_TURN = 25000;

export interface GameTimingConfig {
  wordSelectionMs: number;
  turnEndMs: number;
  tickIntervalMs: number;
  drawTimeMsOverride?: number;
}

export const DEFAULT_GAME_TIMING: GameTimingConfig = {
  wordSelectionMs: 15000,
  turnEndMs: 4000,
  tickIntervalMs: 1000,
};

export interface GameCallbacks {
  onRoundStart?: (room: Room, payload: RoundStartPayload) => void;
  onWordOptions?: (room: Room, drawerId: string, payload: WordOptionsPayload) => void;
  onWordChosen?: (room: Room, payload: WordChosenBroadcastPayload) => void;
  onTimerUpdate?: (room: Room, payload: TimerUpdatePayload) => void;
  onHintUpdate?: (room: Room, payload: HintUpdatePayload) => void;
  onRoundEnd?: (room: Room, payload: RoundEndPayload) => void;
  onGameOver?: (room: Room, payload: GameOverPayload) => void;
  onSyncGameState?: (room: Room) => void;
  onDrawData?: (room: Room, payload: DrawDataServerPayload) => void;
  onCanvasCleared?: (room: Room, payload: CanvasClearedPayload) => void;
  onDrawUndone?: (room: Room, payload: DrawUndonePayload) => void;
  onDrawRedone?: (room: Room, payload: DrawUndonePayload) => void;
  onAllGuessed?: (room: Room, payload: AllGuessedPayload) => void;
  onSystemChat?: (room: Room, message: ChatMessage) => void;
  onReplaySaved?: (room: Room, replay: CompletedRoundReplay) => void;
  onGameCompleted?: (room: Room, payload: GameOverPayload) => void;
}

/**
 * Domain model orchestrating turn-based game phases, round & drawer rotation,
 * word selection & hint progression, authoritative timers, privacy-safe state projections,
 * scoring, and drawing replay logs.
 */
export class Game {
  public readonly room: Room;
  public phase: GamePhase = 'LOBBY';
  public currentRound = 0;
  public currentDrawerId: string | null = null;
  public drawerQueue: string[] = [];
  public playersDrawnThisRound: Set<string> = new Set();
  public wordChoices: string[] = [];
  public activeWord: string | null = null;
  public revealedIndices: Set<number> = new Set();
  public hintsTotal = 0;
  public turnStartedAtMs: number | null = null;
  public phaseEndsAtMs: number | null = null;
  public phaseTotalSeconds = 0;
  public lastTurnEndReason: TurnEndReason | null = null;
  public lastRevealedWord: string | null = null;
  public gameOverReason: GameOverReason | null = null;
  public usedWords: Set<string> = new Set();
  public replayActions: DrawAction[] = [];
  public completedReplays: CompletedRoundReplay[] = [];

  private activeStroke: DrawAction | null = null;
  private turnCounter = 0;
  private seenStrokeIds: Set<string> = new Set();
  private totalPointsInTurn = 0;
  private guessOrderThisTurn = 0;
  private drawPhaseDurationMs = 0;
  private timing: GameTimingConfig;
  private callbacks: GameCallbacks;
  private phaseTimer: NodeJS.Timeout | null = null;
  private tickInterval: NodeJS.Timeout | null = null;
  private hintTimers: NodeJS.Timeout[] = [];
  private disposed = false;

  constructor(
    room: Room,
    timing: Partial<GameTimingConfig> = {},
    callbacks: GameCallbacks = {}
  ) {
    this.room = room;
    this.timing = { ...DEFAULT_GAME_TIMING, ...timing };
    this.callbacks = callbacks;
  }

  public configureRuntime(
    timing: Partial<GameTimingConfig> = {},
    callbacks: GameCallbacks = {}
  ): void {
    this.timing = { ...DEFAULT_GAME_TIMING, ...timing };
    this.callbacks = callbacks;
  }

  /**
   * Transitions the game from LOBBY to STARTING after host & readiness validation passes,
   * resetting match scores and initializing round/turn tracking.
   */
  public beginStarting(): void {
    if (this.phase !== 'LOBBY') {
      throw new Error('Game can only start from the lobby.');
    }

    this.clearAllTimers();
    for (const player of this.room.getActivePlayers()) {
      player.resetMatchState();
    }

    this.currentRound = 0;
    this.currentDrawerId = null;
    this.drawerQueue = [];
    this.playersDrawnThisRound.clear();
    this.wordChoices = [];
    this.activeWord = null;
    this.revealedIndices.clear();
    this.hintsTotal = 0;
    this.turnStartedAtMs = null;
    this.phaseEndsAtMs = null;
    this.phaseTotalSeconds = 0;
    this.lastTurnEndReason = null;
    this.lastRevealedWord = null;
    this.gameOverReason = null;
    this.usedWords.clear();
    this.replayActions = [];
    this.completedReplays = [];
    this.turnCounter = 0;
    this.activeStroke = null;
    this.seenStrokeIds.clear();
    this.totalPointsInTurn = 0;
    this.guessOrderThisTurn = 0;
    this.drawPhaseDurationMs = 0;
    this.phase = 'STARTING';
  }

  /**
   * Starts Round 1 / Turn 1 from the STARTING phase.
   */
  public startFirstRound(): void {
    if (this.disposed || this.phase !== 'STARTING') {
      return;
    }

    const eligible = this.room.getConnectedPlayers();
    if (eligible.length < 2) {
      this.finishGame('insufficient_players');
      return;
    }

    this.currentRound = 1;
    this.playersDrawnThisRound.clear();
    this.drawerQueue = eligible.map((player) => player.id);
    this.startNextTurn();
  }

  /**
   * Advances to the next eligible drawer in the current round, moves to the next round
   * once everyone has drawn, or finishes the game when all configured rounds complete.
   */
  private startNextTurn(): void {
    if (this.disposed) return;

    this.clearAllTimers();

    const connectedEligible = this.room.getConnectedPlayers();
    if (connectedEligible.length < 2) {
      this.finishGame('insufficient_players');
      return;
    }

    let nextDrawerId = this.pullNextEligibleDrawerId();

    while (!nextDrawerId) {
      if (this.currentRound >= this.room.settings.rounds) {
        this.finishGame('rounds_completed');
        return;
      }

      this.currentRound += 1;
      this.playersDrawnThisRound.clear();
      this.drawerQueue = this.room.getConnectedPlayers().map((player) => player.id);
      nextDrawerId = this.pullNextEligibleDrawerId();

      if (!nextDrawerId) {
        this.finishGame('insufficient_players');
        return;
      }
    }

    const drawer = this.room.getPlayer(nextDrawerId);
    if (!drawer || !drawer.isConnected || drawer.role !== 'player') {
      this.finishGame('insufficient_players');
      return;
    }

    for (const player of this.room.getActivePlayers()) {
      player.resetTurnState();
    }

    this.playersDrawnThisRound.add(drawer.id);
    this.currentDrawerId = drawer.id;
    this.activeWord = null;
    this.revealedIndices.clear();
    this.hintsTotal = 0;
    this.lastTurnEndReason = null;
    this.lastRevealedWord = null;
    this.replayActions = [];
    this.activeStroke = null;
    this.seenStrokeIds.clear();
    this.totalPointsInTurn = 0;
    this.guessOrderThisTurn = 0;
    this.drawPhaseDurationMs = 0;

    this.wordChoices = wordService.selectWordOptions({
      category: this.room.settings.wordCategory,
      gameMode: this.room.settings.gameMode,
      count: this.room.settings.wordChoices,
      usedWords: this.usedWords,
      customWords: this.room.settings.customWords,
      useCustomWordsOnly: this.room.settings.useCustomWordsOnly,
    });

    const selectionMs = Math.max(200, this.timing.wordSelectionMs);
    const selectionSeconds = Math.max(1, Math.ceil(selectionMs / 1000));
    const now = Date.now();

    this.phase = 'WORD_SELECTION';
    this.turnStartedAtMs = now;
    this.phaseEndsAtMs = now + selectionMs;
    this.phaseTotalSeconds = selectionSeconds;

    const publicCategory =
      this.room.settings.gameMode === 'hidden' ? null : this.room.settings.wordCategory;

    this.callbacks.onRoundStart?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
      totalRounds: this.room.settings.rounds,
      drawerId: drawer.id,
      drawerName: drawer.username,
      drawerAvatar: { ...drawer.avatar },
      turnOrder: [...this.drawerQueue],
      gameMode: this.room.settings.gameMode,
      category: publicCategory,
      selectionSeconds,
      phaseEndsAtMs: this.phaseEndsAtMs,
    });

    // Privacy: word options are emitted ONLY to the current drawer's socket.
    this.callbacks.onWordOptions?.(this.room, drawer.id, {
      round: this.currentRound,
      options: [...this.wordChoices],
      selectionSeconds,
      expiresAtMs: this.phaseEndsAtMs,
    });

    const roundMsg = this.room.messageHandler.addSystemMessage(
      `Round ${this.currentRound}/${this.room.settings.rounds}: ${drawer.username} is choosing a word.`
    );
    this.callbacks.onSystemChat?.(this.room, roundMsg);

    this.callbacks.onSyncGameState?.(this.room);

    this.startTimerLoop(() => {
      if (this.phase !== 'WORD_SELECTION' || this.activeWord !== null) {
        return;
      }
      const fallbackWord = this.wordChoices[0];
      if (!fallbackWord || !this.currentDrawerId) {
        this.endTurn('time_expired');
        return;
      }
      this.activateChosenWord(fallbackWord);
    }, selectionMs);
  }

  private pullNextEligibleDrawerId(): string | null {
    while (this.drawerQueue.length > 0) {
      const candidateId = this.drawerQueue.shift()!;
      const player = this.room.getPlayer(candidateId);
      if (
        player &&
        player.role === 'player' &&
        player.isConnected &&
        !this.playersDrawnThisRound.has(player.id)
      ) {
        return player.id;
      }
    }

    // Also include any eligible connected player who joined/reconnected and hasn't drawn yet this round.
    for (const player of this.room.getConnectedPlayers()) {
      if (!this.playersDrawnThisRound.has(player.id)) {
        return player.id;
      }
    }

    return null;
  }

  /**
   * Validates and applies a drawer's word selection.
   * Rejects unauthorized callers, wrong phases, repeated selections, and unknown words.
   */
  public selectWord(
    playerId: string,
    rawWord: unknown
  ): { ok: true } | { ok: false; message: string } {
    if (this.phase !== 'WORD_SELECTION') {
      return { ok: false, message: 'Word selection is not active right now.' };
    }

    if (playerId !== this.currentDrawerId) {
      return { ok: false, message: 'Only the current drawer can select a word.' };
    }

    if (this.activeWord !== null) {
      return { ok: false, message: 'A word has already been selected for this turn.' };
    }

    if (typeof rawWord !== 'string') {
      return { ok: false, message: 'Invalid word selection.' };
    }

    const normalized = rawWord.trim().toLowerCase();
    const matched = this.wordChoices.find((option) => option.toLowerCase() === normalized);
    if (!matched) {
      return { ok: false, message: 'Selected word is not among the offered options.' };
    }

    this.activateChosenWord(matched);
    return { ok: true };
  }

  private activateChosenWord(chosenWord: string): void {
    if (this.disposed || this.phase !== 'WORD_SELECTION') {
      return;
    }

    this.clearAllTimers();

    this.activeWord = chosenWord;
    this.usedWords.add(chosenWord);
    this.wordChoices = [];
    this.revealedIndices.clear();
    this.guessOrderThisTurn = 0;

    const drawMs =
      this.timing.drawTimeMsOverride ?? this.room.settings.drawTimeSeconds * 1000;
    this.drawPhaseDurationMs = drawMs;
    const drawSeconds = Math.max(1, Math.ceil(drawMs / 1000));
    const now = Date.now();

    this.phase = 'DRAWING';
    this.turnStartedAtMs = now;
    this.phaseEndsAtMs = now + drawMs;
    this.phaseTotalSeconds = drawSeconds;

    const maskInfo = wordService.buildMaskedWord(chosenWord, this.revealedIndices);

    // Hidden mode never reveals hints or category.
    const isHiddenMode = this.room.settings.gameMode === 'hidden';
    const maxSafeHints = Math.max(0, maskInfo.revealableIndices.length - 1);
    this.hintsTotal = isHiddenMode
      ? 0
      : Math.min(this.room.settings.hints, maxSafeHints);

    const publicCategory = isHiddenMode ? null : this.room.settings.wordCategory;

    this.callbacks.onWordChosen?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
      drawerId: this.currentDrawerId ?? '',
      maskedWord: maskInfo.maskedWord,
      wordLengths: maskInfo.wordLengths,
      drawTimeSeconds: drawSeconds,
      phaseEndsAtMs: this.phaseEndsAtMs,
      hintsTotal: this.hintsTotal,
      category: publicCategory,
      gameMode: this.room.settings.gameMode,
    });

    this.callbacks.onSyncGameState?.(this.room);

    this.scheduleHints(chosenWord, maskInfo.revealableIndices, drawMs);

    this.startTimerLoop(() => {
      this.endTurn('time_expired');
    }, drawMs);
  }

  private scheduleHints(
    word: string,
    revealableIndices: number[],
    drawMs: number
  ): void {
    if (this.hintsTotal <= 0 || revealableIndices.length <= 1) {
      return;
    }

    const availableIndices = [...revealableIndices];
    for (let hintNumber = 1; hintNumber <= this.hintsTotal; hintNumber += 1) {
      const delayMs = Math.max(
        50,
        Math.floor((drawMs * hintNumber) / (this.hintsTotal + 1))
      );

      const timer = setTimeout(() => {
        if (this.disposed || this.phase !== 'DRAWING' || this.activeWord !== word) {
          return;
        }
        if (this.room.settings.gameMode === 'hidden') {
          return;
        }

        const remainingPool = availableIndices.filter(
          (idx) => !this.revealedIndices.has(idx)
        );
        if (remainingPool.length <= 1) {
          return;
        }

        const pickedIndex =
          remainingPool[Math.floor(Math.random() * remainingPool.length)];
        this.revealedIndices.add(pickedIndex);

        const maskInfo = wordService.buildMaskedWord(word, this.revealedIndices);
        this.callbacks.onHintUpdate?.(this.room, {
          maskedWord: maskInfo.maskedWord,
          hintsRevealed: this.revealedIndices.size,
          hintsTotal: this.hintsTotal,
        });
        this.callbacks.onSyncGameState?.(this.room);
      }, delayMs);

      this.hintTimers.push(timer);
    }
  }

  private startTimerLoop(onExpire: () => void, durationMs: number): void {
    const tickMs = Math.max(50, this.timing.tickIntervalMs);

    this.tickInterval = setInterval(() => {
      if (this.disposed || !this.phaseEndsAtMs) return;
      const remainingSeconds = Math.max(
        0,
        Math.ceil((this.phaseEndsAtMs - Date.now()) / 1000)
      );
      this.callbacks.onTimerUpdate?.(this.room, {
        phase: this.phase,
        remainingSeconds,
        totalSeconds: this.phaseTotalSeconds,
        phaseEndsAtMs: this.phaseEndsAtMs,
      });
    }, tickMs);

    this.phaseTimer = setTimeout(() => {
      this.clearAllTimers();
      onExpire();
    }, durationMs);
  }

  /**
   * Ends the current turn safely, preventing duplicate transitions.
   */
  public endTurn(reason: TurnEndReason): void {
    if (this.disposed) return;
    if (this.phase !== 'WORD_SELECTION' && this.phase !== 'DRAWING') {
      return;
    }

    this.clearAllTimers();

    const drawer = this.currentDrawerId
      ? this.room.getPlayer(this.currentDrawerId) ?? null
      : null;

    if (this.activeStroke) {
      this.replayActions.push(this.activeStroke);
      this.activeStroke = null;
    }

    const revealedWord = this.activeWord;
    if (revealedWord !== null) {
      const turnIndex = this.turnCounter;
      this.turnCounter += 1;
      const snapshotActions: DrawAction[] = this.replayActions.map((action) => ({
        ...action,
        ...(action.points ? { points: action.points.map((pt) => ({ ...pt })) } : {}),
      }));
      const lastActionTs =
        snapshotActions.length > 0
          ? snapshotActions[snapshotActions.length - 1].timestampMs
          : 0;
      const computedDuration = this.turnStartedAtMs
        ? Math.max(0, Date.now() - this.turnStartedAtMs, lastActionTs)
        : lastActionTs;

      const replay: CompletedRoundReplay = {
        replayId: `${this.room.code}-${this.currentRound}-${turnIndex}-${crypto
          .randomUUID()
          .slice(0, 8)}`,
        roomCode: this.room.code,
        round: this.currentRound,
        turnIndex,
        drawerId: drawer?.id ?? this.currentDrawerId ?? '',
        drawerName: drawer?.username ?? 'Former Player',
        word: revealedWord,
        durationMs: computedDuration,
        completedAt: new Date().toISOString(),
        actions: snapshotActions,
      };
      this.completedReplays.push(replay);
      this.callbacks.onReplaySaved?.(this.room, replay);
    }

    this.phase = 'TURN_END';
    this.activeWord = null;
    this.wordChoices = [];
    this.lastTurnEndReason = reason;
    this.lastRevealedWord = revealedWord;

    const turnEndMs = Math.max(50, this.timing.turnEndMs);
    const nextTurnInSeconds = Math.max(1, Math.ceil(turnEndMs / 1000));
    const now = Date.now();
    this.phaseEndsAtMs = now + turnEndMs;
    this.phaseTotalSeconds = nextTurnInSeconds;

    this.callbacks.onRoundEnd?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
      totalRounds: this.room.settings.rounds,
      drawerId: drawer?.id ?? this.currentDrawerId,
      drawerName: drawer?.username ?? null,
      revealedWord,
      reason,
      nextTurnInSeconds,
      leaderboard: this.getLeaderboard(),
    });

    if (revealedWord) {
      const endNotice =
        reason === 'all_guessed'
          ? `Everyone guessed the word! It was "${revealedWord}".`
          : `Turn ended (${reason.replace('_', ' ')}). The word was "${revealedWord}".`;
      const sysMsg = this.room.messageHandler.addSystemMessage(endNotice);
      this.callbacks.onSystemChat?.(this.room, sysMsg);
    }

    this.callbacks.onSyncGameState?.(this.room);

    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null;
      this.startNextTurn();
    }, turnEndMs);
  }

  /**
   * Handles a player leaving or disconnecting during an active game.
   * Ensures the game never stalls if the drawer leaves or active player count drops below 2.
   */
  public handlePlayerDeparture(
    playerId: string,
    reason: 'left' | 'disconnected',
    isPermanent: boolean
  ): void {
    if (this.disposed || this.phase === 'LOBBY' || this.phase === 'GAME_END') {
      return;
    }

    this.drawerQueue = this.drawerQueue.filter((id) => id !== playerId);

    const connectedCount = this.room.getConnectedPlayers().length;
    const activeCount = this.room.getActivePlayers().length;

    if (activeCount < 2 || (isPermanent && connectedCount < 2)) {
      this.finishGame('insufficient_players');
      return;
    }

    if (
      playerId === this.currentDrawerId &&
      (this.phase === 'WORD_SELECTION' || this.phase === 'DRAWING')
    ) {
      if (connectedCount < 2) {
        // Wait briefly for reconnect grace period if only 1 connected player remains;
        // if permanent removal triggers, finishGame('insufficient_players') will run.
        return;
      }
      this.endTurn(reason === 'left' ? 'drawer_left' : 'drawer_disconnected');
      return;
    }

    if (this.phase === 'DRAWING' && this.haveAllEligibleGuessersGuessed()) {
      this.triggerAllGuessedEnd();
      return;
    }

    this.callbacks.onSyncGameState?.(this.room);
  }

  public haveAllEligibleGuessersGuessed(): boolean {
    const eligibleGuessers = this.room
      .getConnectedPlayers()
      .filter((player) => player.id !== this.currentDrawerId);

    return (
      eligibleGuessers.length > 0 &&
      eligibleGuessers.every((player) => player.hasGuessed)
    );
  }

  public triggerAllGuessedEnd(): void {
    if (this.disposed || this.phase !== 'DRAWING') {
      return;
    }

    this.clearAllTimers();
    this.callbacks.onAllGuessed?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
      drawerId: this.currentDrawerId,
      leaderboard: this.getLeaderboard(),
    });
    this.endTurn('all_guessed');
  }

  /**
   * Records a validated correct guess, awards deterministic points to guesser and drawer,
   * and evaluates whether all eligible connected guessers have now answered.
   */
  public recordCorrectGuess(playerId: string): {
    ok: true;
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
  } | { ok: false; message: string } {
    if (this.phase !== 'DRAWING' || !this.activeWord) {
      return { ok: false, message: 'Guesses can only be scored during an active round.' };
    }

    const player = this.room.getPlayer(playerId);
    if (!player || player.role !== 'player' || !player.isConnected) {
      return { ok: false, message: 'Only connected active players can earn guess points.' };
    }

    if (player.id === this.currentDrawerId) {
      return { ok: false, message: 'The drawer cannot guess their own word.' };
    }

    if (player.hasGuessed) {
      return { ok: false, message: 'You have already guessed the word this round.' };
    }

    player.hasGuessed = true;
    player.correctGuesses += 1;
    this.guessOrderThisTurn += 1;

    const remainingMs = this.phaseEndsAtMs
      ? Math.max(0, this.phaseEndsAtMs - Date.now())
      : 0;
    const totalDrawMs =
      this.drawPhaseDurationMs > 0
        ? this.drawPhaseDurationMs
        : this.room.settings.drawTimeSeconds * 1000;

    const { guesserPoints, drawerPoints } = scoringService.calculatePoints({
      guessOrder: this.guessOrderThisTurn,
      remainingMs,
      totalDrawMs,
    });

    player.score += guesserPoints;
    player.turnScore += guesserPoints;

    const drawer = this.currentDrawerId
      ? this.room.getPlayer(this.currentDrawerId) ?? null
      : null;
    if (drawer && drawer.role === 'player') {
      drawer.score += drawerPoints;
      drawer.turnScore += drawerPoints;
    }

    const allGuessed = this.haveAllEligibleGuessersGuessed();

    return {
      ok: true,
      guesserId: player.id,
      guesserName: player.username,
      guesserScore: player.score,
      guesserTurnScore: player.turnScore,
      drawerId: drawer?.id ?? this.currentDrawerId,
      drawerScore: drawer?.score ?? 0,
      drawerTurnScore: drawer?.turnScore ?? 0,
      pointsAwarded: guesserPoints,
      drawerPointsAwarded: drawer ? drawerPoints : 0,
      guessOrder: this.guessOrderThisTurn,
      allGuessed,
    };
  }

  public finishGame(reason: GameOverReason): void {
    if (this.disposed || this.phase === 'GAME_END') {
      return;
    }

    this.clearAllTimers();

    this.phase = 'GAME_END';
    this.currentDrawerId = null;
    this.drawerQueue = [];
    this.wordChoices = [];
    this.activeWord = null;
    this.revealedIndices.clear();
    this.replayActions = [];
    this.activeStroke = null;
    this.seenStrokeIds.clear();
    this.totalPointsInTurn = 0;
    this.phaseEndsAtMs = null;
    this.phaseTotalSeconds = 0;
    this.gameOverReason = reason;

    const rankings = this.getLeaderboard();
    const winner = rankings[0] ?? null;
    const gameOverPayload: GameOverPayload = {
      roomCode: this.room.code,
      reason,
      totalRounds: this.room.settings.rounds,
      winner,
      rankings,
    };

    this.callbacks.onGameOver?.(this.room, gameOverPayload);
    this.callbacks.onGameCompleted?.(this.room, gameOverPayload);

    this.callbacks.onSyncGameState?.(this.room);
  }

  public getRemainingSeconds(): number {
    if (!this.phaseEndsAtMs) return 0;
    return Math.max(0, Math.ceil((this.phaseEndsAtMs - Date.now()) / 1000));
  }

  /**
   * Builds a privacy-aware GameStatePayload tailored to a specific recipient.
   * Secret words and word options are strictly restricted to the active drawer.
   */
  public getStateForPlayer(playerId: string): GameStatePayload {
    const recipient = this.room.getPlayer(playerId);
    const isSpectator = Boolean(recipient) && recipient?.role === 'spectator';
    const isDrawer =
      Boolean(recipient) &&
      recipient?.role === 'player' &&
      playerId === this.currentDrawerId;

    const drawer = this.currentDrawerId
      ? this.room.getPlayer(this.currentDrawerId) ?? null
      : null;

    const isHiddenMode = this.room.settings.gameMode === 'hidden';
    const maskInfo = this.activeWord
      ? wordService.buildMaskedWord(
          this.activeWord,
          isHiddenMode ? new Set() : this.revealedIndices
        )
      : null;

    const rankings = this.phase === 'GAME_END' ? this.getLeaderboard() : undefined;

    return {
      roomCode: this.room.code,
      phase: this.phase,
      currentRound: this.currentRound,
      totalRounds: this.room.settings.rounds,
      currentDrawerId: this.currentDrawerId,
      currentDrawerName: drawer?.username ?? null,
      currentDrawerAvatar: drawer ? { ...drawer.avatar } : null,
      turnOrder: [...this.drawerQueue],
      isDrawer,
      isSpectator,
      gameMode: this.room.settings.gameMode,
      category: isHiddenMode && !isDrawer ? null : this.room.settings.wordCategory,
      maskedWord: maskInfo?.maskedWord ?? null,
      wordLengths: maskInfo?.wordLengths ?? [],
      hintsRevealed: isHiddenMode ? 0 : this.revealedIndices.size,
      hintsTotal: isHiddenMode ? 0 : this.hintsTotal,
      remainingSeconds: this.getRemainingSeconds(),
      totalSeconds: this.phaseTotalSeconds,
      phaseEndsAtMs: this.phaseEndsAtMs,
      players: this.getLeaderboard(),
      ...(isDrawer
        ? {
            secretWord: this.activeWord,
            ...(this.phase === 'WORD_SELECTION'
              ? { wordOptions: [...this.wordChoices] }
              : {}),
          }
        : {}),
      ...(this.phase === 'TURN_END'
        ? {
            revealedWord: this.lastRevealedWord,
            turnEndReason: this.lastTurnEndReason,
          }
        : {}),
      ...(this.phase === 'GAME_END'
        ? {
            gameOverReason: this.gameOverReason,
            winner: rankings?.[0] ?? null,
            rankings,
          }
        : {}),
    };
  }

  public getLeaderboard(): LeaderboardEntry[] {
    return scoringService.buildLeaderboard(
      this.room.getActivePlayers(),
      this.currentDrawerId
    );
  }

  /**
   * Returns completed turn replays only. Never exposes active or unfinished turns.
   */
  public getCompletedReplays(
    roundIndex?: number
  ): { ok: true; replays: CompletedRoundReplay[] } | { ok: false; message: string } {
    if (roundIndex !== undefined) {
      if (!Number.isInteger(roundIndex) || roundIndex < 0) {
        return { ok: false, message: 'Invalid replay round index.' };
      }
      if (roundIndex >= this.completedReplays.length) {
        return {
          ok: false,
          message: 'Requested round replay is not completed yet.',
        };
      }
      return {
        ok: true,
        replays: [this.completedReplays[roundIndex]],
      };
    }

    return {
      ok: true,
      replays: [...this.completedReplays],
    };
  }

  public clearAllTimers(): void {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    for (const timer of this.hintTimers) {
      clearTimeout(timer);
    }
    this.hintTimers = [];
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAllTimers();
  }

  private assertAuthorizedDrawer(
    playerId: string
  ): { ok: true } | { ok: false; message: string } {
    if (this.phase !== 'DRAWING') {
      return { ok: false, message: 'Drawing is only allowed during an active drawing phase.' };
    }

    const player = this.room.getPlayer(playerId);
    if (
      !player ||
      player.role !== 'player' ||
      !player.isConnected ||
      player.id !== this.currentDrawerId
    ) {
      return { ok: false, message: 'Only the active drawer can modify the canvas.' };
    }

    return { ok: true };
  }

  private getRelativeTimestampMs(): number {
    return this.turnStartedAtMs ? Math.max(0, Date.now() - this.turnStartedAtMs) : 0;
  }

  public startStroke(
    playerId: string,
    rawPayload: unknown
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    const validated = validateDrawStartPayload(rawPayload);
    if (!validated.ok) {
      return { ok: false, message: validated.error };
    }

    const { strokeId, tool, color, strokeWidth, point } = validated.value;
    if (this.seenStrokeIds.has(strokeId)) {
      return { ok: false, message: 'Duplicate stroke ID.' };
    }

    const completedStrokeCount = this.replayActions.filter(
      (a) => a.type === 'stroke' || a.type === 'fill'
    ).length;
    if (completedStrokeCount >= MAX_STROKES_PER_TURN) {
      return { ok: false, message: 'Maximum stroke limit reached for this turn.' };
    }

    if (this.totalPointsInTurn + 1 > MAX_POINTS_PER_TURN) {
      return { ok: false, message: 'Maximum drawing data limit reached for this turn.' };
    }

    if (this.activeStroke) {
      this.replayActions.push(this.activeStroke);
      this.callbacks.onDrawData?.(this.room, {
        kind: 'end',
        strokeId: this.activeStroke.id,
      });
      this.activeStroke = null;
    }

    const timestampMs = this.getRelativeTimestampMs();
    const action: DrawAction = {
      id: strokeId,
      type: 'stroke',
      tool,
      color,
      strokeWidth,
      points: [point],
      timestampMs,
    };

    this.activeStroke = action;
    this.seenStrokeIds.add(strokeId);
    this.totalPointsInTurn += 1;

    this.callbacks.onDrawData?.(this.room, {
      kind: 'start',
      strokeId,
      tool,
      color,
      strokeWidth,
      point,
      timestampMs,
    });

    return { ok: true };
  }

  public moveStroke(
    playerId: string,
    rawPayload: unknown
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return { ok: false, message: 'Invalid draw move payload.' };
    }

    const input = rawPayload as Record<string, unknown>;
    const strokeIdResult = validateStrokeId(input.strokeId);
    if (!strokeIdResult.ok) {
      return { ok: false, message: strokeIdResult.error };
    }

    if (!this.activeStroke || this.activeStroke.id !== strokeIdResult.value) {
      return { ok: false, message: 'No matching active stroke.' };
    }

    const batchResult = validatePointBatch(input.points);
    if (!batchResult.ok) {
      return { ok: false, message: batchResult.error };
    }

    const existingPoints = this.activeStroke.points ?? [];
    if (existingPoints.length + batchResult.value.length > MAX_POINTS_PER_STROKE) {
      return { ok: false, message: 'Stroke exceeds maximum point limit.' };
    }

    if (this.totalPointsInTurn + batchResult.value.length > MAX_POINTS_PER_TURN) {
      return { ok: false, message: 'Maximum drawing data limit reached for this turn.' };
    }

    existingPoints.push(...batchResult.value);
    this.activeStroke.points = existingPoints;
    this.totalPointsInTurn += batchResult.value.length;

    this.callbacks.onDrawData?.(this.room, {
      kind: 'move',
      strokeId: strokeIdResult.value,
      points: batchResult.value,
    });

    return { ok: true };
  }

  public endStroke(
    playerId: string,
    rawPayload: unknown
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return { ok: false, message: 'Invalid draw end payload.' };
    }

    const input = rawPayload as Record<string, unknown>;
    const strokeIdResult = validateStrokeId(input.strokeId);
    if (!strokeIdResult.ok) {
      return { ok: false, message: strokeIdResult.error };
    }

    if (!this.activeStroke || this.activeStroke.id !== strokeIdResult.value) {
      return { ok: false, message: 'No matching active stroke to end.' };
    }

    if (Array.isArray(input.points) && input.points.length > 0) {
      const batchResult = validatePointBatch(input.points);
      if (!batchResult.ok) {
        return { ok: false, message: batchResult.error };
      }

      const existingPoints = this.activeStroke.points ?? [];
      if (
        existingPoints.length + batchResult.value.length <= MAX_POINTS_PER_STROKE &&
        this.totalPointsInTurn + batchResult.value.length <= MAX_POINTS_PER_TURN
      ) {
        existingPoints.push(...batchResult.value);
        this.activeStroke.points = existingPoints;
        this.totalPointsInTurn += batchResult.value.length;

        this.callbacks.onDrawData?.(this.room, {
          kind: 'move',
          strokeId: strokeIdResult.value,
          points: batchResult.value,
        });
      }
    }

    this.replayActions.push(this.activeStroke);
    this.activeStroke = null;

    this.callbacks.onDrawData?.(this.room, {
      kind: 'end',
      strokeId: strokeIdResult.value,
    });

    return { ok: true };
  }

  public undoLastStroke(
    playerId: string
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    if (this.activeStroke) {
      this.replayActions.push(this.activeStroke);
      this.activeStroke = null;
    }

    const currentStrokes = this.getActiveCanvasStrokes();
    if (currentStrokes.length === 0) {
      return { ok: false, message: 'Nothing to undo.' };
    }

    const undoneStroke = currentStrokes[currentStrokes.length - 1];
    this.replayActions.push({
      id: crypto.randomUUID(),
      type: 'undo',
      timestampMs: this.getRelativeTimestampMs(),
    });

    const updatedStrokes = this.getActiveCanvasStrokes();
    this.callbacks.onDrawUndone?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
      strokeId: undoneStroke.id,
      strokes: updatedStrokes,
    });

    return { ok: true };
  }

  public redoLastStroke(
    playerId: string
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    if (this.activeStroke) {
      this.replayActions.push(this.activeStroke);
      this.activeStroke = null;
    }

    const { redoStack } = this.foldReplayHistory();
    if (redoStack.length === 0) {
      return { ok: false, message: 'Nothing to redo.' };
    }

    const restored = redoStack[redoStack.length - 1];
    this.replayActions.push({
      id: crypto.randomUUID(),
      type: 'redo',
      timestampMs: this.getRelativeTimestampMs(),
    });

    const updatedStrokes = this.getActiveCanvasStrokes();
    this.callbacks.onDrawRedone?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
      strokeId: restored.id,
      strokes: updatedStrokes,
    });

    return { ok: true };
  }

  public fillCanvas(
    playerId: string,
    rawPayload: unknown
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    const validated = validateDrawFillPayload(rawPayload);
    if (!validated.ok) {
      return { ok: false, message: validated.error };
    }

    const { strokeId, color, point } = validated.value;
    if (this.seenStrokeIds.has(strokeId)) {
      return { ok: false, message: 'Duplicate fill ID.' };
    }

    const completedOpsCount = this.replayActions.filter(
      (a) => a.type === 'stroke' || a.type === 'fill'
    ).length;
    if (completedOpsCount >= MAX_STROKES_PER_TURN) {
      return { ok: false, message: 'Maximum drawing limit reached for this turn.' };
    }

    if (this.activeStroke) {
      this.replayActions.push(this.activeStroke);
      this.callbacks.onDrawData?.(this.room, {
        kind: 'end',
        strokeId: this.activeStroke.id,
      });
      this.activeStroke = null;
    }

    const timestampMs = this.getRelativeTimestampMs();
    const action: DrawAction = {
      id: strokeId,
      type: 'fill',
      tool: 'fill',
      color,
      origin: point,
      points: [point],
      timestampMs,
    };

    this.seenStrokeIds.add(strokeId);
    this.replayActions.push(action);

    this.callbacks.onDrawData?.(this.room, {
      kind: 'fill',
      strokeId,
      color,
      point,
      timestampMs,
    });

    return { ok: true };
  }

  public clearCanvas(
    playerId: string
  ): { ok: true } | { ok: false; message: string } {
    const auth = this.assertAuthorizedDrawer(playerId);
    if (!auth.ok) return auth;

    this.activeStroke = null;
    this.replayActions.push({
      id: crypto.randomUUID(),
      type: 'clear',
      timestampMs: this.getRelativeTimestampMs(),
    });

    this.callbacks.onCanvasCleared?.(this.room, {
      roomCode: this.room.code,
      round: this.currentRound,
    });

    return { ok: true };
  }

  private foldReplayHistory(): {
    strokes: CanvasStroke[];
    redoStack: CanvasStroke[];
  } {
    const strokes: CanvasStroke[] = [];
    const redoStack: CanvasStroke[] = [];

    for (const action of this.replayActions) {
      if (action.type === 'stroke') {
        const tool: ActiveDrawTool = action.tool === 'eraser' ? 'eraser' : 'brush';
        strokes.push({
          id: action.id,
          tool,
          color: action.color ?? '#0f172a',
          strokeWidth: action.strokeWidth ?? 6,
          points: action.points ? action.points.map((p) => ({ ...p })) : [],
          timestampMs: action.timestampMs,
        });
        redoStack.length = 0;
      } else if (action.type === 'fill') {
        const origin = action.origin ?? action.points?.[0] ?? { x: 0.5, y: 0.5 };
        strokes.push({
          id: action.id,
          tool: 'fill',
          color: action.color ?? '#0f172a',
          strokeWidth: 1,
          points: [{ ...origin }],
          timestampMs: action.timestampMs,
        });
        redoStack.length = 0;
      } else if (action.type === 'undo') {
        const popped = strokes.pop();
        if (popped) redoStack.push(popped);
      } else if (action.type === 'redo') {
        const restored = redoStack.pop();
        if (restored) strokes.push(restored);
      } else if (action.type === 'clear') {
        strokes.length = 0;
        redoStack.length = 0;
      }
    }

    return { strokes, redoStack };
  }

  /**
   * Reconstructs the current round's visible canvas strokes from replayActions
   * (folding stroke, fill, undo, redo, and clear actions in order).
   */
  public getActiveCanvasStrokes(): CanvasStroke[] {
    const { strokes } = this.foldReplayHistory();

    if (this.activeStroke && this.phase === 'DRAWING') {
      const tool: ActiveDrawTool =
        this.activeStroke.tool === 'eraser' ? 'eraser' : 'brush';
      strokes.push({
        id: this.activeStroke.id,
        tool,
        color: this.activeStroke.color ?? '#0f172a',
        strokeWidth: this.activeStroke.strokeWidth ?? 6,
        points: this.activeStroke.points
          ? this.activeStroke.points.map((p) => ({ ...p }))
          : [],
        timestampMs: this.activeStroke.timestampMs,
      });
    }

    return strokes;
  }

  public getCanvasState(): CanvasStatePayload {
    const canShowStrokes = this.phase === 'DRAWING' || this.phase === 'TURN_END';
    return {
      roomCode: this.room.code,
      phase: this.phase,
      round: this.currentRound,
      drawerId: this.currentDrawerId,
      strokes: canShowStrokes ? this.getActiveCanvasStrokes() : [],
    };
  }
}
