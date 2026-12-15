import {
  BRUSH_SIZE_BOUNDS,
  DRAW_PALETTE,
  REPORT_REASONS,
  WORD_CATEGORIES,
  type ActiveDrawTool,
  type AvatarConfig,
  type GameMode,
  type Point2D,
  type ReportReason,
  type RoomSettings,
  type RoomVisibility,
  type WordCategory,
} from '../types/domain';

export const CUSTOM_WORD_BOUNDS = {
  minLength: 2,
  maxLength: 24,
  maxWords: 100,
} as const;

const INAPPROPRIATE_WORDS_BLOCKLIST = new Set([
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'pussy',
  'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'nazi', 'porn',
]);

export function validateCustomWord(raw: unknown): ValidationOutcome<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Custom word must be text.' };
  }

  if (/[<>\u0000-\u001F\u007F]/.test(raw)) {
    return {
      ok: false,
      error: 'Custom word contains unsupported special characters.',
    };
  }

  const cleaned = raw.replace(/\s+/g, ' ').trim().toLowerCase();

  if (!cleaned || cleaned.length < CUSTOM_WORD_BOUNDS.minLength) {
    return {
      ok: false,
      error: `Custom word must be at least ${CUSTOM_WORD_BOUNDS.minLength} characters.`,
    };
  }

  if (cleaned.length > CUSTOM_WORD_BOUNDS.maxLength) {
    return {
      ok: false,
      error: `Custom word must be ${CUSTOM_WORD_BOUNDS.maxLength} characters or fewer.`,
    };
  }

  if (!/^[a-z0-9' -]+$/.test(cleaned) || !/[a-z0-9]{2,}/.test(cleaned)) {
    return {
      ok: false,
      error: 'Custom words may only contain letters, numbers, spaces, hyphens, and apostrophes.',
    };
  }

  const tokens = cleaned.split(/[\s'-]+/).filter(Boolean);
  for (const token of tokens) {
    if (INAPPROPRIATE_WORDS_BLOCKLIST.has(token)) {
      return { ok: false, error: 'Custom word contains inappropriate language.' };
    }
  }

  return { ok: true, value: cleaned };
}

export function validateCustomWordsList(raw: unknown): ValidationOutcome<string[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Custom words must be a list of words.' };
  }

  if (raw.length > CUSTOM_WORD_BOUNDS.maxWords) {
    return {
      ok: false,
      error: `A maximum of ${CUSTOM_WORD_BOUNDS.maxWords} custom words is allowed per room.`,
    };
  }

  const normalizedList: string[] = [];
  const seen = new Set<string>();

  for (const entry of raw) {
    const validated = validateCustomWord(entry);
    if (!validated.ok) {
      return validated;
    }
    if (seen.has(validated.value)) {
      return {
        ok: false,
        error: `Duplicate custom word "${validated.value}" is not allowed.`,
      };
    }
    seen.add(validated.value);
    normalizedList.push(validated.value);
  }

  return { ok: true, value: normalizedList };
}

export const ROOM_SETTING_BOUNDS = {
  maxPlayers: { min: 2, max: 20 },
  rounds: { min: 2, max: 10 },
  drawTimeSeconds: { min: 15, max: 240 },
  wordChoices: { min: 1, max: 5 },
  hints: { min: 0, max: 5 },
} as const;

export const GAME_MODES: readonly GameMode[] = ['normal', 'hidden', 'combination'] as const;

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

export interface ValidationResult<T> {
  ok: true;
  value: T;
}

export interface ValidationFailure {
  ok: false;
  error: string;
}

export type ValidationOutcome<T> = ValidationResult<T> | ValidationFailure;

/**
 * Sanitizes and validates a player display name.
 * Strips control characters and angle brackets, collapses whitespace, and enforces 2–20 chars.
 */
export function sanitizePlayerName(raw: unknown): ValidationOutcome<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Player name is required.' };
  }

  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 2) {
    return { ok: false, error: 'Player name must be at least 2 characters.' };
  }

  if (cleaned.length > 20) {
    return { ok: false, error: 'Player name must be 20 characters or fewer.' };
  }

  return { ok: true, value: cleaned };
}

/**
 * Validates and normalizes a 6-character alphanumeric room code.
 */
export function validateRoomCode(raw: unknown): ValidationOutcome<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Room code is required.' };
  }

  const normalized = raw.trim().toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(normalized)) {
    return { ok: false, error: 'Room code must be 6 alphanumeric characters.' };
  }

  return { ok: true, value: normalized };
}

/**
 * Validates avatar selection against server-approved presets.
 */
export function validateAvatarConfig(raw: unknown): ValidationOutcome<AvatarConfig> {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: true,
      value: {
        color: AVATAR_COLORS[0],
        eyes: AVATAR_EYES[0],
        mouth: AVATAR_MOUTHS[0],
        accessory: AVATAR_ACCESSORIES[0],
      },
    };
  }

  const candidate = raw as Record<string, unknown>;
  const color = typeof candidate.color === 'string' && (AVATAR_COLORS as readonly string[]).includes(candidate.color)
    ? candidate.color
    : AVATAR_COLORS[0];
  const eyes = typeof candidate.eyes === 'string' && (AVATAR_EYES as readonly string[]).includes(candidate.eyes)
    ? candidate.eyes
    : AVATAR_EYES[0];
  const mouth = typeof candidate.mouth === 'string' && (AVATAR_MOUTHS as readonly string[]).includes(candidate.mouth)
    ? candidate.mouth
    : AVATAR_MOUTHS[0];
  const accessory =
    typeof candidate.accessory === 'string' && (AVATAR_ACCESSORIES as readonly string[]).includes(candidate.accessory)
      ? candidate.accessory
      : AVATAR_ACCESSORIES[0];

  return {
    ok: true,
    value: { color, eyes, mouth, accessory },
  };
}

export function validateVisibility(raw: unknown): ValidationOutcome<RoomVisibility> {
  if (raw === undefined) {
    return { ok: true, value: 'public' };
  }
  if (raw === 'public' || raw === 'private') {
    return { ok: true, value: raw };
  }
  return { ok: false, error: 'Room visibility must be public or private.' };
}

function validateIntegerRange(
  value: unknown,
  fieldLabel: string,
  min: number,
  max: number,
  fallback: number
): ValidationOutcome<number> {
  if (value === undefined) {
    return { ok: true, value: fallback };
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { ok: false, error: `${fieldLabel} must be a whole number.` };
  }
  if (value < min || value > max) {
    return { ok: false, error: `${fieldLabel} must be between ${min} and ${max}.` };
  }
  return { ok: true, value };
}

/**
 * Validates complete or partial room settings on the backend.
 * Never trusts client-supplied numbers or enums outside server bounds.
 */
export function validateRoomSettings(
  raw: unknown,
  base: RoomSettings = DEFAULT_ROOM_SETTINGS
): ValidationOutcome<RoomSettings> {
  if (raw === undefined || raw === null) {
    return { ok: true, value: { ...base, customWords: [...base.customWords] } };
  }

  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid room settings payload.' };
  }

  const input = raw as Record<string, unknown>;

  const maxPlayers = validateIntegerRange(
    input.maxPlayers,
    'Max players',
    ROOM_SETTING_BOUNDS.maxPlayers.min,
    ROOM_SETTING_BOUNDS.maxPlayers.max,
    base.maxPlayers
  );
  if (!maxPlayers.ok) return maxPlayers;

  const rounds = validateIntegerRange(
    input.rounds,
    'Number of rounds',
    ROOM_SETTING_BOUNDS.rounds.min,
    ROOM_SETTING_BOUNDS.rounds.max,
    base.rounds
  );
  if (!rounds.ok) return rounds;

  const drawTimeSeconds = validateIntegerRange(
    input.drawTimeSeconds,
    'Draw time',
    ROOM_SETTING_BOUNDS.drawTimeSeconds.min,
    ROOM_SETTING_BOUNDS.drawTimeSeconds.max,
    base.drawTimeSeconds
  );
  if (!drawTimeSeconds.ok) return drawTimeSeconds;

  const wordChoices = validateIntegerRange(
    input.wordChoices,
    'Word choices',
    ROOM_SETTING_BOUNDS.wordChoices.min,
    ROOM_SETTING_BOUNDS.wordChoices.max,
    base.wordChoices
  );
  if (!wordChoices.ok) return wordChoices;

  const hints = validateIntegerRange(
    input.hints,
    'Hints',
    ROOM_SETTING_BOUNDS.hints.min,
    ROOM_SETTING_BOUNDS.hints.max,
    base.hints
  );
  if (!hints.ok) return hints;

  let wordCategory: WordCategory = base.wordCategory;
  if (input.wordCategory !== undefined) {
    if (
      typeof input.wordCategory !== 'string' ||
      !(WORD_CATEGORIES as readonly string[]).includes(input.wordCategory)
    ) {
      return { ok: false, error: 'Invalid word category selected.' };
    }
    wordCategory = input.wordCategory as WordCategory;
  }

  let gameMode: GameMode = base.gameMode;
  if (input.gameMode !== undefined) {
    if (
      typeof input.gameMode !== 'string' ||
      !(GAME_MODES as readonly string[]).includes(input.gameMode)
    ) {
      return { ok: false, error: 'Invalid game mode selected.' };
    }
    gameMode = input.gameMode as GameMode;
  }

  let customWords = [...base.customWords];
  if (input.customWords !== undefined) {
    const customWordsResult = validateCustomWordsList(input.customWords);
    if (!customWordsResult.ok) {
      return customWordsResult;
    }
    customWords = customWordsResult.value;
  }

  const useCustomWordsOnly =
    typeof input.useCustomWordsOnly === 'boolean'
      ? input.useCustomWordsOnly
      : base.useCustomWordsOnly;

  if (useCustomWordsOnly && customWords.length === 0) {
    return {
      ok: false,
      error: 'Add at least 1 custom word before enabling Custom Words Only mode.',
    };
  }

  const allowSpectators =
    typeof input.allowSpectators === 'boolean'
      ? input.allowSpectators
      : base.allowSpectators;

  return {
    ok: true,
    value: {
      maxPlayers: maxPlayers.value,
      rounds: rounds.value,
      drawTimeSeconds: drawTimeSeconds.value,
      wordChoices: wordChoices.value,
      hints: hints.value,
      wordCategory,
      gameMode,
      customWords,
      useCustomWordsOnly,
      allowSpectators,
    },
  };
}

const STROKE_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
const ERASER_COLOR = '#ffffff';
const MAX_POINTS_PER_BATCH = 64;

export function validateStrokeId(raw: unknown): ValidationOutcome<string> {
  if (typeof raw !== 'string' || !STROKE_ID_PATTERN.test(raw)) {
    return { ok: false, error: 'Invalid stroke ID.' };
  }
  return { ok: true, value: raw };
}

export function validatePoint2D(raw: unknown): ValidationOutcome<Point2D> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid drawing coordinate.' };
  }
  const candidate = raw as Record<string, unknown>;
  const { x, y } = candidate;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return { ok: false, error: 'Drawing coordinates must be finite numbers.' };
  }
  if (x < 0 || x > 1 || y < 0 || y > 1) {
    return { ok: false, error: 'Drawing coordinates are out of bounds.' };
  }
  return { ok: true, value: { x, y } };
}

export function validatePointBatch(raw: unknown): ValidationOutcome<Point2D[]> {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: 'Drawing movement requires at least one point.' };
  }
  if (raw.length > MAX_POINTS_PER_BATCH) {
    return { ok: false, error: 'Drawing movement batch exceeds maximum size.' };
  }

  const points: Point2D[] = [];
  for (const item of raw) {
    const pointResult = validatePoint2D(item);
    if (!pointResult.ok) {
      return pointResult;
    }
    points.push(pointResult.value);
  }
  return { ok: true, value: points };
}

export function validateDrawStartPayload(raw: unknown): ValidationOutcome<{
  strokeId: string;
  tool: ActiveDrawTool;
  color: string;
  strokeWidth: number;
  point: Point2D;
}> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid draw start payload.' };
  }
  const input = raw as Record<string, unknown>;

  const strokeIdResult = validateStrokeId(input.strokeId);
  if (!strokeIdResult.ok) return strokeIdResult;

  if (input.tool !== 'brush' && input.tool !== 'eraser') {
    return { ok: false, error: 'Invalid drawing tool.' };
  }
  const tool: ActiveDrawTool = input.tool;

  let color = ERASER_COLOR;
  if (tool === 'brush') {
    if (
      typeof input.color !== 'string' ||
      !(DRAW_PALETTE as readonly string[]).includes(input.color.toLowerCase())
    ) {
      return { ok: false, error: 'Selected brush color is not permitted.' };
    }
    color = input.color.toLowerCase();
  }

  const { strokeWidth } = input;
  if (
    typeof strokeWidth !== 'number' ||
    !Number.isFinite(strokeWidth) ||
    strokeWidth < BRUSH_SIZE_BOUNDS.min ||
    strokeWidth > BRUSH_SIZE_BOUNDS.max
  ) {
    return {
      ok: false,
      error: `Brush size must be between ${BRUSH_SIZE_BOUNDS.min} and ${BRUSH_SIZE_BOUNDS.max}.`,
    };
  }

  const pointResult = validatePoint2D(input.point);
  if (!pointResult.ok) return pointResult;

  return {
    ok: true,
    value: {
      strokeId: strokeIdResult.value,
      tool,
      color,
      strokeWidth,
      point: pointResult.value,
    },
  };
}

export function validateDrawFillPayload(raw: unknown): ValidationOutcome<{
  strokeId: string;
  color: string;
  point: Point2D;
}> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid draw fill payload.' };
  }
  const input = raw as Record<string, unknown>;

  const strokeIdResult = validateStrokeId(input.strokeId);
  if (!strokeIdResult.ok) return strokeIdResult;

  if (
    typeof input.color !== 'string' ||
    !(DRAW_PALETTE as readonly string[]).includes(input.color.toLowerCase())
  ) {
    return { ok: false, error: 'Selected fill color is not permitted.' };
  }

  const pointResult = validatePoint2D(input.point);
  if (!pointResult.ok) return pointResult;

  return {
    ok: true,
    value: {
      strokeId: strokeIdResult.value,
      color: input.color.toLowerCase(),
      point: pointResult.value,
    },
  };
}

export function sanitizeModerationReason(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, 200) : fallback;
}

export function validateReportPayload(raw: unknown): ValidationOutcome<{
  targetPlayerId: string;
  reason: ReportReason;
  description: string;
}> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid report payload.' };
  }
  const input = raw as Record<string, unknown>;
  if (typeof input.targetPlayerId !== 'string' || !input.targetPlayerId.trim()) {
    return { ok: false, error: 'Reported player ID is required.' };
  }
  if (
    typeof input.reason !== 'string' ||
    !(REPORT_REASONS as readonly string[]).includes(input.reason)
  ) {
    return { ok: false, error: 'Invalid report reason.' };
  }

  const description =
    typeof input.description === 'string'
      ? input.description
          .replace(/[\u0000-\u001F\u007F<>]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300)
      : '';

  return {
    ok: true,
    value: {
      targetPlayerId: input.targetPlayerId.trim(),
      reason: input.reason as ReportReason,
      description,
    },
  };
}
