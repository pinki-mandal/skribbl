import mongoose, { Schema, type Document } from 'mongoose';

export type ModerationActionType =
  | 'kick'
  | 'ban'
  | 'unban'
  | 'mute'
  | 'unmute'
  | 'votekick_passed';

export interface RoomModerationRecordDocument extends Document {
  roomCode: string;
  action: ModerationActionType;
  actorId: string;
  actorName: string;
  targetId: string;
  targetName: string;
  reason?: string;
  occurredAt: Date;
}

const RoomModerationRecordSchema = new Schema<RoomModerationRecordDocument>(
  {
    roomCode: { type: String, required: true, uppercase: true, trim: true },
    action: {
      type: String,
      required: true,
      enum: ['kick', 'ban', 'unban', 'mute', 'unmute', 'votekick_passed'],
    },
    actorId: { type: String, required: true },
    actorName: { type: String, required: true },
    targetId: { type: String, required: true },
    targetName: { type: String, required: true },
    reason: { type: String, maxlength: 200 },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

RoomModerationRecordSchema.index({ roomCode: 1, occurredAt: -1 });

export const RoomModerationRecordModel =
  mongoose.models.RoomModerationRecord ||
  mongoose.model<RoomModerationRecordDocument>(
    'RoomModerationRecord',
    RoomModerationRecordSchema
  );
