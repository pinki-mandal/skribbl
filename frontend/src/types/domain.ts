export type PlayerRole = 'player' | 'spectator';

export type RoomVisibility = 'public' | 'private';

export type GamePhase =
  | 'LOBBY'
  | 'STARTING'
  | 'WORD_SELECTION'
  | 'DRAWING'
  | 'TURN_END'
  | 'GAME_END';

export type GameMode = 'normal' | 'hidden' | 'combination';

export const WORD_CATEGORIES = [
  'general',
  'animals',
  'objects',
  'food',
  'places',
  'actions',
] as const;

export type WordCategory = (typeof WORD_CATEGORIES)[number];

export type TurnEndReason =
  | 'time_expired'
  | 'drawer_left'
  | 'drawer_disconnected'
  | 'all_guessed';

export type GameOverReason = 'rounds_completed' | 'insufficient_players';

export type ActiveDrawTool = 'brush' | 'eraser' | 'fill';

export const DRAW_PALETTE = [
  '#0f172a',
  '#ffffff',
  '#64748b',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#f43f5e',
  '#92400e',
  '#fde047',
] as const;

export const BRUSH_SIZE_PRESETS = [4, 8, 14, 22, 32] as const;

export const BRUSH_SIZE_BOUNDS = {
  min: 2,
  max: 40,
} as const;

export interface Point2D {
  x: number;
  y: number;
}

export interface DrawAction {
  id: string;
  type: 'stroke' | 'fill' | 'clear' | 'undo' | 'redo';
  tool?: ActiveDrawTool;
  color?: string;
  strokeWidth?: number;
  points?: Point2D[];
  origin?: Point2D;
  timestampMs: number;
}

export const REPORT_REASONS = [
  'inappropriate_drawing',
  'offensive_chat',
  'spam',
  'cheating',
  'other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export interface BannedPlayerInfo {
  playerId: string;
  username: string;
  reason: string;
  bannedAt: string;
}

export interface UserReportRecord {
  id: string;
  roomCode: string;
  reporterId: string;
  reporterName: string;
  reportedPlayerId: string;
  reportedPlayerName: string;
  reason: ReportReason;
  description: string;
  createdAt: string;
}

export interface VoteKickState {
  id: string;
  targetPlayerId: string;
  targetUsername: string;
  initiatorId: string;
  initiatorName: string;
  reason: string;
  yesCount: number;
  noCount: number;
  threshold: number;
  eligibleCount: number;
  expiresAtMs: number;
  status: 'active' | 'passed' | 'failed' | 'cancelled';
  votedPlayerIds: string[];
}

export interface CompletedRoundReplay {
  replayId: string;
  roomCode: string;
  round: number;
  turnIndex: number;
  drawerId: string;
  drawerName: string;
  word: string;
  durationMs: number;
  actions: DrawAction[];
  completedAt: string;
}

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

export interface CanvasStroke {
  id: string;
  tool: ActiveDrawTool;
  color: string;
  strokeWidth: number;
  points: Point2D[];
  timestampMs: number;
}

export const GAME_MODES: readonly GameMode[] = ['normal', 'hidden', 'combination'] as const;

export const ROOM_SETTING_BOUNDS = {
  maxPlayers: { min: 2, max: 20 },
  rounds: { min: 2, max: 10 },
  drawTimeSeconds: { min: 15, max: 240 },
  wordChoices: { min: 1, max: 5 },
  hints: { min: 0, max: 5 },
} as const;

export const AVATAR_COLORS = [
  '#6366f1',
  '#ec4899',
  '#10b981',
  '#f59e0b',
  '#06b6d4',
  '#8b5cf6',
  '#f43f5e',
  '#84cc16',
] as const;

export const AVATAR_EYES = ['classic', 'happy', 'wink', 'wide', 'cool'] as const;
export const AVATAR_MOUTHS = ['smile', 'grin', 'surprised', 'chill', 'cat'] as const;
export const AVATAR_ACCESSORIES = ['none', 'crown', 'glasses', 'cap', 'headband'] as const;

export interface AvatarConfig {
  color: string;
  eyes: string;
  mouth: string;
  accessory: string;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  color: AVATAR_COLORS[0],
  eyes: AVATAR_EYES[0],
  mouth: AVATAR_MOUTHS[0],
  accessory: AVATAR_ACCESSORIES[0],
};

export interface RoomSettings {
  maxPlayers: number;
  rounds: number;
  drawTimeSeconds: number;
  wordChoices: number;
  hints: number;
  wordCategory: WordCategory;
  gameMode: GameMode;
  customWords: string[];
  useCustomWordsOnly: boolean;
  allowSpectators: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  maxPlayers: 8,
  rounds: 3,
  drawTimeSeconds: 80,
  wordChoices: 3,
  hints: 2,
  wordCategory: 'general',
  gameMode: 'normal',
  customWords: [],
  useCustomWordsOnly: false,
  allowSpectators: true,
};

export interface PlayerSnapshot {
  id: string;
  username: string;
  avatar: AvatarConfig;
  role: PlayerRole;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  isMuted: boolean;
  score: number;
}

export interface PublicRoomSummary {
  code: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  spectatorCount: number;
  phase: GamePhase;
  settings: RoomSettings;
}

export interface RoomSnapshot {
  code: string;
  visibility: RoomVisibility;
  hostId: string;
  phase: GamePhase;
  settings: RoomSettings;
  players: PlayerSnapshot[];
  spectators: PlayerSnapshot[];
  invitePath?: string;
}

export interface LeaderboardEntry {
  playerId: string;
  username: string;
  avatar: AvatarConfig;
  score: number;
  turnScore: number;
  correctGuesses: number;
  rank: number;
  hasGuessed: boolean;
  isDrawing: boolean;
  isHost: boolean;
  isConnected: boolean;
}

export type ChatMessageType =
  | 'chat'
  | 'guess_incorrect'
  | 'guess_correct'
  | 'close_guess'
  | 'system';

export interface ChatMessage {
  id: string;
  senderId: string | null;
  senderName: string;
  senderAvatar?: AvatarConfig;
  content: string;
  type: ChatMessageType;
  timestamp: string;
}

export interface GameStatePayload {
  roomCode: string;
  phase: GamePhase;
  currentRound: number;
  totalRounds: number;
  currentDrawerId: string | null;
  currentDrawerName: string | null;
  currentDrawerAvatar: AvatarConfig | null;
  turnOrder: string[];
  isDrawer: boolean;
  isSpectator: boolean;
  gameMode: GameMode;
  category: WordCategory | null;
  maskedWord: string | null;
  wordLengths: number[];
  hintsRevealed: number;
  hintsTotal: number;
  remainingSeconds: number;
  totalSeconds: number;
  phaseEndsAtMs: number | null;
  players: LeaderboardEntry[];
  secretWord?: string | null;
  wordOptions?: string[];
  revealedWord?: string | null;
  turnEndReason?: TurnEndReason | null;
  gameOverReason?: GameOverReason | null;
  winner?: LeaderboardEntry | null;
  rankings?: LeaderboardEntry[];
}
