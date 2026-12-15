import crypto from 'crypto';
import type { AvatarConfig, PlayerRole, PlayerSnapshot } from '../types/domain';

export interface PlayerInitOptions {
  id: string;
  socketId: string;
  username: string;
  avatar: AvatarConfig;
  role?: PlayerRole;
  isHost?: boolean;
  isReady?: boolean;
  reconnectToken?: string;
}

/**
 * Domain model representing a connected participant (active player or spectator)
 * inside a multiplayer room.
 */
export class Player {
  public readonly id: string;
  public socketId: string;
  public username: string;
  public avatar: AvatarConfig;
  public role: PlayerRole;
  public isHost: boolean;
  public isReady: boolean;
  public score = 0;
  public turnScore = 0;
  public correctGuesses = 0;
  public hasGuessed = false;
  public isConnected = true;
  public isMuted = false;
  public readonly reconnectToken: string;
  public disconnectedAt: number | null = null;

  constructor(options: PlayerInitOptions) {
    this.id = options.id;
    this.socketId = options.socketId;
    this.username = options.username;
    this.avatar = options.avatar;
    this.role = options.role ?? 'player';
    this.isHost = options.isHost ?? false;
    this.isReady = options.isReady ?? false;
    this.reconnectToken = options.reconnectToken ?? crypto.randomBytes(16).toString('hex');
  }

  public setReady(ready: boolean): void {
    this.isReady = ready;
  }

  public setConnected(connected: boolean, socketId?: string): void {
    this.isConnected = connected;
    if (connected) {
      if (socketId) {
        this.socketId = socketId;
      }
      this.disconnectedAt = null;
    } else {
      this.disconnectedAt = Date.now();
    }
  }

  public resetTurnState(): void {
    this.turnScore = 0;
    this.hasGuessed = false;
  }

  public resetMatchState(): void {
    this.score = 0;
    this.correctGuesses = 0;
    this.resetTurnState();
  }

  public toSnapshot(): PlayerSnapshot {
    return {
      id: this.id,
      username: this.username,
      avatar: { ...this.avatar },
      role: this.role,
      isHost: this.isHost,
      isReady: this.isReady,
      isConnected: this.isConnected,
      isMuted: this.isMuted,
      score: this.score,
    };
  }
}
