import mongoose, { Schema, type Document } from 'mongoose';

export interface PlayerProfileDocument extends Document {
  username: string;
  normalizedUsername: string;
  avatar: {
    color: string;
    eyes: string;
    mouth: string;
    accessory: string;
  };
  gamesPlayed: number;
  gamesWon: number;
  totalScore: number;
  correctGuesses: number;
  lastSeenAt: Date;
}

const AvatarSchema = new Schema(
  {
    color: { type: String, required: true },
    eyes: { type: String, required: true },
    mouth: { type: String, required: true },
    accessory: { type: String, required: true, default: 'none' },
  },
  { _id: false }
);

const PlayerProfileSchema = new Schema<PlayerProfileDocument>(
  {
    username: { type: String, required: true, trim: true, minlength: 2, maxlength: 20 },
    normalizedUsername: { type: String, required: true, lowercase: true, trim: true },
    avatar: { type: AvatarSchema, required: true },
    gamesPlayed: { type: Number, required: true, default: 0, min: 0 },
    gamesWon: { type: Number, required: true, default: 0, min: 0 },
    totalScore: { type: Number, required: true, default: 0, min: 0 },
    correctGuesses: { type: Number, required: true, default: 0, min: 0 },
    lastSeenAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

PlayerProfileSchema.index({ normalizedUsername: 1 }, { unique: true });
PlayerProfileSchema.index({ totalScore: -1 });

export const PlayerProfileModel =
  mongoose.models.PlayerProfile ||
  mongoose.model<PlayerProfileDocument>('PlayerProfile', PlayerProfileSchema);
