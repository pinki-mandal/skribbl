import mongoose, { Schema, type Document } from 'mongoose';

export interface PlayerBanDocument extends Document {
  roomCode: string;
  targetPlayerId: string;
  username: string;
  normalizedUsername: string;
  bannedByPlayerId: string;
  bannedByUsername: string;
  reason: string;
  active: boolean;
  bannedAt: Date;
  unbannedAt?: Date | null;
}

const PlayerBanSchema = new Schema<PlayerBanDocument>(
  {
    roomCode: { type: String, required: true, uppercase: true, trim: true },
    targetPlayerId: { type: String, required: true },
    username: { type: String, required: true, trim: true },
    normalizedUsername: { type: String, required: true, lowercase: true, trim: true },
    bannedByPlayerId: { type: String, required: true },
    bannedByUsername: { type: String, required: true },
    reason: { type: String, required: true, default: 'Banned by host', maxlength: 200 },
    active: { type: Boolean, required: true, default: true },
    bannedAt: { type: Date, required: true, default: Date.now },
    unbannedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PlayerBanSchema.index({ roomCode: 1, normalizedUsername: 1, active: 1 });
PlayerBanSchema.index({ roomCode: 1, active: 1, bannedAt: -1 });

export const PlayerBanModel =
  mongoose.models.PlayerBan ||
  mongoose.model<PlayerBanDocument>('PlayerBan', PlayerBanSchema);
