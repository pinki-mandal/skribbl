import type {
  ActiveDrawTool,
  AvatarConfig,
  BannedPlayerInfo,
  CanvasStroke,
  ChatMessage,
  CompletedRoundReplay,
  GameMode,
  GameOverReason,
  GamePhase,
  GameStatePayload,
  LeaderboardEntry,
  PlayerRole,
  PlayerSnapshot,
  Point2D,
  PublicRoomSummary,
  ReportReason,
  RoomSettings,
  RoomSnapshot,
  RoomVisibility,
  TurnEndReason,
  UserReportRecord,
  VoteKickState,
  WordCategory,
} from './domain';

export interface ServerStatusPayload {
  status: 'ok';
  timestamp: string;
}

export interface CreateRoomPayload {
  playerName: string;
  avatar?: Partial<AvatarConfig>;
  visibility?: RoomVisibility;
  settings?: Partial<RoomSettings>;
}

export interface JoinRoomPayload {
  roomCode: string;
  playerName: string;
  avatar?: Partial<AvatarConfig>;
  role?: PlayerRole;
  inviteToken?: string;
  reconnectToken?: string;
  playerId?: string;
}

export interface QuickJoinPayload {
  playerName: string;
  avatar?: Partial<AvatarConfig>;
}

export interface UpdateRoomSettingsPayload {
  settings: Partial<RoomSettings>;
}

export interface TransferHostPayload {
  targetPlayerId: string;
}

export interface WordChosenClientPayload {
  word: string;
}

export interface DrawStartClientPayload {
  strokeId: string;
  tool: ActiveDrawTool;
  color: string;
  strokeWidth: number;
  point: Point2D;
}

export interface DrawMoveClientPayload {
  strokeId: string;
  points: Point2D[];
}

export interface DrawEndClientPayload {
  strokeId: string;
  points?: Point2D[];
}

export interface DrawFillClientPayload {
  strokeId: string;
  color: string;
  point: Point2D;
}

export type DrawDataServerPayload =
  | {
      kind: 'start';
      strokeId: string;
      tool: ActiveDrawTool;
      color: string;
      strokeWidth: number;
      point: Point2D;
      timestampMs: number;
    }
  | {
      kind: 'move';
      strokeId: string;
      points: Point2D[];
    }
  | {
      kind: 'end';
      strokeId: string;
    }
  | {
      kind: 'fill';
      strokeId: string;
      color: string;
      point: Point2D;
      timestampMs: number;
    };

export interface CanvasClearedPayload {
  roomCode: string;
  round: number;
}

export interface DrawUndonePayload {
  roomCode: string;
  round: number;
  strokeId: string;
  strokes: CanvasStroke[];
}

export interface ChatClientPayload {
  message?: string;
  text?: string;
}

export interface GuessClientPayload {
  text?: string;
  guess?: string;
}

export interface GuessResultPayload {
  accepted: boolean;
  status: 'correct' | 'close' | 'incorrect' | 'rejected';
  message: string;
  pointsAwarded?: number;
}

export interface CorrectGuessPayload {
  roomCode: string;
  playerId: string;
  username: string;
  pointsAwarded: number;
  drawerPointsAwarded: number;
  guessOrder: number;
}

export interface PlayerGuessedPayload {
  roomCode: string;
  playerId: string;
  username: string;
  hasGuessed: true;
}

export interface ScoreUpdatePayload {
  roomCode: string;
  playerId: string;
  score: number;
  turnScore: number;
  drawerId: string | null;
  drawerScore: number;
  drawerTurnScore: number;
}

export interface LeaderboardUpdatePayload {
  roomCode: string;
  leaderboard: LeaderboardEntry[];
}

export interface AllGuessedPayload {
  roomCode: string;
  round: number;
  drawerId: string | null;
  leaderboard: LeaderboardEntry[];
}

// Phase 6 Moderation, Spectator & Replay payloads
export interface ModerationTargetPayload {
  targetPlayerId: string;
  reason?: string;
}

export interface UnbanPlayerPayload {
  targetPlayerId?: string;
  username?: string;
}

export interface StartVoteKickPayload {
  targetPlayerId: string;
  reason?: string;
}

export interface CastVoteKickPayload {
  vote: 'yes' | 'no';
}

export interface ReportPlayerPayload {
  targetPlayerId: string;
  reason: ReportReason;
  description?: string;
}

export interface JoinAsSpectatorPayload {
  roomCode: string;
  playerName: string;
  avatar?: Partial<AvatarConfig>;
  inviteToken?: string;
}

export interface RequestReplayPayload {
  roundIndex?: number;
}

export interface ModerationResultPayload {
  ok: boolean;
  action:
    | 'kick'
    | 'ban'
    | 'unban'
    | 'mute'
    | 'unmute'
    | 'votekick_started'
    | 'votekick_vote'
    | 'votekick_passed'
    | 'votekick_failed'
    | 'votekick_cancelled'
    | 'report'
    | 'error';
  message: string;
  targetPlayerId?: string;
  targetUsername?: string;
  room?: RoomSnapshot;
}

export interface ModerationStatePayload {
  roomCode: string;
  bannedPlayers: BannedPlayerInfo[];
  reports: UserReportRecord[];
}

export interface SpectatorJoinedPayload {
  spectator: PlayerSnapshot;
  spectators: PlayerSnapshot[];
  room: RoomSnapshot;
}

export interface SpectatorLeftPayload {
  spectatorId: string;
  username: string;
  reason: 'left' | 'disconnected' | 'kicked' | 'banned';
  spectators: PlayerSnapshot[];
  room: RoomSnapshot;
}

export interface SpectatorListPayload {
  roomCode: string;
  spectators: PlayerSnapshot[];
}

export interface ReplayDataPayload {
  roomCode: string;
  replays: CompletedRoundReplay[];
}

export interface CanvasStatePayload {
  roomCode: string;
  phase: GamePhase;
  round: number;
  drawerId: string | null;
  strokes: CanvasStroke[];
}

export interface RoomSessionPayload {
  room: RoomSnapshot;
  playerId: string;
  reconnectToken: string;
  chatHistory?: ChatMessage[];
}

export interface RoomErrorPayload {
  message: string;
  code?: string;
}

export interface PlayerLeftPayload {
  playerId: string;
  username: string;
  reason: 'left' | 'disconnected';
  room: RoomSnapshot;
}

export interface PlayerReadyChangedPayload {
  playerId: string;
  isReady: boolean;
  room: RoomSnapshot;
}

export interface PlayerConnectionChangedPayload {
  playerId: string;
  isConnected: boolean;
  room: RoomSnapshot;
}

export interface HostChangedPayload {
  previousHostId: string;
  newHostId: string;
  newHostName: string;
  room: RoomSnapshot;
}

export interface GameStartAcceptedPayload {
  roomCode: string;
  phase: GamePhase;
  startedAt: string;
  room: RoomSnapshot;
}

export interface GameStartRejectedPayload {
  reason: string;
}

export interface RoundStartPayload {
  roomCode: string;
  round: number;
  totalRounds: number;
  drawerId: string;
  drawerName: string;
  drawerAvatar: AvatarConfig;
  turnOrder: string[];
  gameMode: GameMode;
  category: WordCategory | null;
  selectionSeconds: number;
  phaseEndsAtMs: number;
}

export interface WordOptionsPayload {
  round: number;
  options: string[];
  selectionSeconds: number;
  expiresAtMs: number;
}

export interface WordChosenBroadcastPayload {
  roomCode: string;
  round: number;
  drawerId: string;
  maskedWord: string;
  wordLengths: number[];
  drawTimeSeconds: number;
  phaseEndsAtMs: number;
  hintsTotal: number;
  category: WordCategory | null;
  gameMode: GameMode;
}

export interface TimerUpdatePayload {
  phase: GamePhase;
  remainingSeconds: number;
  totalSeconds: number;
  phaseEndsAtMs: number;
}

export interface HintUpdatePayload {
  maskedWord: string;
  hintsRevealed: number;
  hintsTotal: number;
}

export interface RoundEndPayload {
  roomCode: string;
  round: number;
  totalRounds: number;
  drawerId: string | null;
  drawerName: string | null;
  revealedWord: string | null;
  reason: TurnEndReason;
  nextTurnInSeconds: number;
  leaderboard: LeaderboardEntry[];
}

export interface GameOverPayload {
  roomCode: string;
  reason: GameOverReason;
  totalRounds: number;
  winner: LeaderboardEntry | null;
  rankings: LeaderboardEntry[];
}

export interface ServerToClientEvents {
  'server:status': (payload: ServerStatusPayload) => void;
  room_created: (payload: RoomSessionPayload) => void;
  room_joined: (payload: RoomSessionPayload) => void;
  join_error: (payload: RoomErrorPayload) => void;
  player_joined: (payload: { player: PlayerSnapshot; room: RoomSnapshot }) => void;
  player_left: (payload: PlayerLeftPayload) => void;
  player_ready: (payload: PlayerReadyChangedPayload) => void;
  player_unready: (payload: PlayerReadyChangedPayload) => void;
  player_connection_changed: (payload: PlayerConnectionChangedPayload) => void;
  room_settings_updated: (payload: { settings: RoomSettings; room: RoomSnapshot }) => void;
  room_list: (payload: { rooms: PublicRoomSummary[] }) => void;
  host_changed: (payload: HostChangedPayload) => void;
  game_start_accepted: (payload: GameStartAcceptedPayload) => void;
  game_start_rejected: (payload: GameStartRejectedPayload) => void;
  room_error: (payload: RoomErrorPayload) => void;

  // Phase 3 Game Engine events
  game_state: (payload: GameStatePayload) => void;
  round_start: (payload: RoundStartPayload) => void;
  word_options: (payload: WordOptionsPayload) => void;
  word_chosen: (payload: WordChosenBroadcastPayload) => void;
  timer_update: (payload: TimerUpdatePayload) => void;
  hint_update: (payload: HintUpdatePayload) => void;
  round_end: (payload: RoundEndPayload) => void;
  game_over: (payload: GameOverPayload) => void;

  // Phase 4 Drawing Canvas events
  draw_data: (payload: DrawDataServerPayload) => void;
  canvas_cleared: (payload: CanvasClearedPayload) => void;
  draw_undone: (payload: DrawUndonePayload) => void;
  draw_redone: (payload: DrawUndonePayload) => void;
  canvas_state: (payload: CanvasStatePayload) => void;

  // Phase 5 Chat, Guessing, Scoring & Leaderboard events
  chat_message: (payload: ChatMessage) => void;
  chat_history: (payload: { messages: ChatMessage[] }) => void;
  guess_result: (payload: GuessResultPayload) => void;
  correct_guess: (payload: CorrectGuessPayload) => void;
  player_guessed: (payload: PlayerGuessedPayload) => void;
  score_update: (payload: ScoreUpdatePayload) => void;
  leaderboard_update: (payload: LeaderboardUpdatePayload) => void;
  all_guessed: (payload: AllGuessedPayload) => void;

  // Phase 6 Moderation, Spectator & Replay events
  votekick_update: (payload: { roomCode: string; votekick: VoteKickState }) => void;
  moderation_result: (payload: ModerationResultPayload) => void;
  moderation_state: (payload: ModerationStatePayload) => void;
  spectator_joined: (payload: SpectatorJoinedPayload) => void;
  spectator_left: (payload: SpectatorLeftPayload) => void;
  spectator_list: (payload: SpectatorListPayload) => void;
  replay_data: (payload: ReplayDataPayload) => void;
}

export interface ClientToServerEvents {
  'client:ping': (callback: (payload: ServerStatusPayload) => void) => void;
  create_room: (payload: CreateRoomPayload) => void;
  join_room: (payload: JoinRoomPayload) => void;
  quick_join: (payload: QuickJoinPayload) => void;
  leave_room: () => void;
  player_ready: () => void;
  player_unready: () => void;
  update_room_settings: (payload: UpdateRoomSettingsPayload) => void;
  room_list: () => void;
  transfer_host: (payload: TransferHostPayload) => void;
  start_game: () => void;

  // Phase 3 Game Engine events
  word_chosen: (payload: WordChosenClientPayload) => void;
  request_game_state: () => void;

  // Phase 4 Drawing Canvas events
  draw_start: (payload: DrawStartClientPayload) => void;
  draw_move: (payload: DrawMoveClientPayload) => void;
  draw_end: (payload: DrawEndClientPayload) => void;
  draw_fill: (payload: DrawFillClientPayload) => void;
  canvas_clear: () => void;
  draw_undo: () => void;
  draw_redo: () => void;
  request_canvas_state: () => void;

  // Phase 5 Chat & Guessing events
  chat: (payload: ChatClientPayload) => void;
  guess: (payload: GuessClientPayload) => void;

  // Phase 6 Moderation, Spectator & Replay events
  kick_player: (payload: ModerationTargetPayload) => void;
  ban_player: (payload: ModerationTargetPayload) => void;
  unban_player: (payload: UnbanPlayerPayload) => void;
  mute_player: (payload: ModerationTargetPayload) => void;
  unmute_player: (payload: ModerationTargetPayload) => void;
  start_votekick: (payload: StartVoteKickPayload) => void;
  cast_votekick_vote: (payload: CastVoteKickPayload) => void;
  report_player: (payload: ReportPlayerPayload) => void;
  request_moderation_state: () => void;
  join_as_spectator: (payload: JoinAsSpectatorPayload) => void;
  request_replay: (payload?: RequestReplayPayload) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  playerId?: string;
  roomCode?: string;
}
