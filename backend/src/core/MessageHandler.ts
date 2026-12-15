import crypto from 'crypto';
import { wordMatcher, type WordMatchStatus } from '../services/WordMatcher';
import type { ChatMessage } from '../types/domain';
import type { Player } from './Player';
import type { Room } from './Room';

export const MAX_CHAT_MESSAGE_LENGTH = 120;
const RATE_LIMIT_MAX_MESSAGES = 6;
const RATE_LIMIT_WINDOW_MS = 3000;
const DUPLICATE_COOLDOWN_MS = 1500;
const MAX_CHAT_HISTORY = 100;

export type ChatProcessOutcome =
  | {
      ok: true;
      broadcastMessage: ChatMessage;
      privateNotice: null;
    }
  | {
      ok: false;
      errorMessage: string;
      blockedSecretLeak?: boolean;
    };

export type GuessValidationOutcome =
  | {
      ok: true;
      sanitizedText: string;
      matchStatus: WordMatchStatus;
    }
  | {
      ok: false;
      errorMessage: string;
    };

/**
 * Domain coordinator responsible for validating incoming chat/guess payloads,
 * enforcing rate limits, mute status, duplicate-submission prevention,
 * secret-word leak prevention, and maintaining bounded room chat history.
 */
export class MessageHandler {
  public readonly room: Room;
  public readonly lastMessageAtByPlayer: Map<string, number> = new Map();
  private readonly messageTimestampsByPlayer: Map<string, number[]> = new Map();
  private readonly lastContentByPlayer: Map<string, { text: string; at: number }> = new Map();
  private readonly chatHistory: ChatMessage[] = [];

  constructor(room: Room) {
    this.room = room;
  }

  public getChatHistory(): ChatMessage[] {
    return [...this.chatHistory];
  }

  public addSystemMessage(content: string): ChatMessage {
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: null,
      senderName: 'System',
      content,
      type: 'system',
      timestamp: new Date().toISOString(),
    };
    this.appendHistory(message);
    return message;
  }

  public addGuessCorrectMessage(player: Player, pointsAwarded: number): ChatMessage {
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: player.id,
      senderName: player.username,
      senderAvatar: { ...player.avatar },
      content: `${player.username} guessed the word! (+${pointsAwarded} pts)`,
      type: 'guess_correct',
      timestamp: new Date().toISOString(),
    };
    this.appendHistory(message);
    return message;
  }

  public createPlayerMessage(
    player: Player,
    content: string,
    type: ChatMessage['type']
  ): ChatMessage {
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: player.id,
      senderName: player.username,
      senderAvatar: { ...player.avatar },
      content,
      type,
      timestamp: new Date().toISOString(),
    };
    this.appendHistory(message);
    return message;
  }

  public sanitizeText(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
    if (typeof raw !== 'string') {
      return { ok: false, error: 'Message must be text.' };
    }

    const cleaned = raw
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleaned.length === 0) {
      return { ok: false, error: 'Message cannot be empty.' };
    }

    if (cleaned.length > MAX_CHAT_MESSAGE_LENGTH) {
      return {
        ok: false,
        error: `Message must be ${MAX_CHAT_MESSAGE_LENGTH} characters or fewer.`,
      };
    }

    return { ok: true, value: cleaned };
  }

  private checkPlayerGuards(
    player: Player,
    cleanedText: string,
    kind: 'chat' | 'guess'
  ): string | null {
    if (!player.isConnected) {
      return 'Disconnected players cannot send messages.';
    }

    if (player.isMuted) {
      return 'You are muted and cannot send messages.';
    }

    const now = Date.now();
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    const key = `${player.id}:${kind}`;
    const recent = (this.messageTimestampsByPlayer.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= RATE_LIMIT_MAX_MESSAGES) {
      this.messageTimestampsByPlayer.set(key, recent);
      return 'You are sending messages too quickly. Please slow down.';
    }

    const last = this.lastContentByPlayer.get(key);
    if (
      last &&
      last.text === cleanedText.toLowerCase() &&
      now - last.at < DUPLICATE_COOLDOWN_MS
    ) {
      return 'Duplicate message ignored. Please wait a moment before sending the same text.';
    }

    recent.push(now);
    this.messageTimestampsByPlayer.set(key, recent);
    this.lastMessageAtByPlayer.set(player.id, now);
    this.lastContentByPlayer.set(key, { text: cleanedText.toLowerCase(), at: now });

    return null;
  }

  public processChat(player: Player, rawText: unknown): ChatProcessOutcome {
    const sanitized = this.sanitizeText(rawText);
    if (!sanitized.ok) {
      return { ok: false, errorMessage: sanitized.error };
    }

    const guardError = this.checkPlayerGuards(player, sanitized.value, 'chat');
    if (guardError) {
      return { ok: false, errorMessage: guardError };
    }

    const activeWord = this.room.game.activeWord;
    if (
      this.room.game.phase === 'DRAWING' &&
      activeWord &&
      wordMatcher.containsSecretWord(sanitized.value, activeWord)
    ) {
      return {
        ok: false,
        errorMessage: 'Secret word cannot be revealed in general chat. Use the guess input!',
        blockedSecretLeak: true,
      };
    }

    const broadcastMessage = this.createPlayerMessage(player, sanitized.value, 'chat');
    return {
      ok: true,
      broadcastMessage,
      privateNotice: null,
    };
  }

  public processGuess(player: Player, rawText: unknown): GuessValidationOutcome {
    if (this.room.game.phase !== 'DRAWING' || !this.room.game.activeWord) {
      return {
        ok: false,
        errorMessage: 'Guesses can only be submitted while a round is active.',
      };
    }

    if (player.role === 'spectator') {
      return {
        ok: false,
        errorMessage: 'Spectators cannot submit word guesses.',
      };
    }

    if (player.id === this.room.game.currentDrawerId) {
      return {
        ok: false,
        errorMessage: 'The drawer cannot guess their own word.',
      };
    }

    if (player.hasGuessed) {
      return {
        ok: false,
        errorMessage: 'You have already guessed the word this round.',
      };
    }

    const sanitized = this.sanitizeText(rawText);
    if (!sanitized.ok) {
      return { ok: false, errorMessage: sanitized.error };
    }

    const guardError = this.checkPlayerGuards(player, sanitized.value, 'guess');
    if (guardError) {
      return { ok: false, errorMessage: guardError };
    }

    const evaluation = wordMatcher.evaluate(sanitized.value, this.room.game.activeWord);
    return {
      ok: true,
      sanitizedText: sanitized.value,
      matchStatus: evaluation.status,
    };
  }

  public clearHistory(): void {
    this.chatHistory.length = 0;
  }

  private appendHistory(message: ChatMessage): void {
    this.chatHistory.push(message);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.shift();
    }
  }
}
