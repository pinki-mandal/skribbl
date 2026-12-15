import mongoose, { Schema, type Document } from 'mongoose';

export interface GameRecordDocument extends Document {
  roomCode: string;
  visibility: 'public' | 'private';
  totalRounds: number;
  completedRounds: number;
  reason: 'rounds_completed' | 'insufficient_players';
  settings: {
    maxPlayers: number;
    rounds: number;
    drawTimeSeconds: number;
    wordChoices: number;
    hints: number;
    wordCategory: string;
    gameMode: string;
  };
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
  endedAt: Date;
}

const GameRecordSchema = new Schema<GameRecordDocument>(
  {
    roomCode: { type: String, required: true, uppercase: true, trim: true },
    visibility: { type: String, required: true, enum: ['public', 'private'] },
    totalRounds: { type: Number, required: true, min: 1 },
    completedRounds: { type: Number, required: true, min: 0 },
    reason: {
      type: String,
      required: true,
      enum: ['rounds_completed', 'insufficient_players'],
    },
    settings: {
      maxPlayers: { type: Number, required: true },
      rounds: { type: Number, required: true },
      drawTimeSeconds: { type: Number, required: true },
      wordChoices: { type: Number, required: true },
      hints: { type: Number, required: true },
      wordCategory: { type: String, required: true },
      gameMode: { type: String, required: true },
    },
    winner: {
      type: {
        playerId: { type: String, required: true },
        username: { type: String, required: true },
        score: { type: Number, required: true },
        correctGuesses: { type: Number, required: true },
      },
      default: null,
      _id: false,
    },
    rankings: [
      {
        playerId: { type: String, required: true },
        username: { type: String, required: true },
        score: { type: Number, required: true },
        correctGuesses: { type: Number, required: true },
        rank: { type: Number, required: true },
        _id: false,
      },
    ],
    endedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

GameRecordSchema.index({ endedAt: -1 });
GameRecordSchema.index({ roomCode: 1, endedAt: -1 });

export const GameRecordModel =
  mongoose.models.GameRecord ||
  mongoose.model<GameRecordDocument>('GameRecord', GameRecordSchema);
