import mongoose, { Schema, type Document } from 'mongoose';
import type { DrawAction } from '../types/domain';

export interface RoundReplayRecordDocument extends Document {
  replayId: string;
  roomCode: string;
  round: number;
  turnIndex: number;
  drawerId: string;
  drawerName: string;
  word: string;
  durationMs: number;
  actions: DrawAction[];
  completedAt: Date;
}

const DrawPointSchema = new Schema(
  {
    x: { type: Number, required: true },
    y: { type: Number, required: true },
  },
  { _id: false }
);

const DrawActionSchema = new Schema(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      required: true,
      enum: ['stroke', 'fill', 'clear', 'undo', 'redo'],
    },
    tool: { type: String, enum: ['brush', 'eraser', 'fill'] },
    color: { type: String },
    strokeWidth: { type: Number },
    points: { type: [DrawPointSchema], default: undefined },
    origin: { type: DrawPointSchema, default: undefined },
    timestampMs: { type: Number, required: true },
  },
  { _id: false }
);

const RoundReplayRecordSchema = new Schema<RoundReplayRecordDocument>(
  {
    replayId: { type: String, required: true },
    roomCode: { type: String, required: true, uppercase: true, trim: true },
    round: { type: Number, required: true, min: 1 },
    turnIndex: { type: Number, required: true, min: 0 },
    drawerId: { type: String, required: true },
    drawerName: { type: String, required: true },
    word: { type: String, required: true },
    durationMs: { type: Number, required: true, min: 0 },
    actions: { type: [DrawActionSchema], default: [] },
    completedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

RoundReplayRecordSchema.index({ replayId: 1 }, { unique: true });
RoundReplayRecordSchema.index({ roomCode: 1, completedAt: -1 });
RoundReplayRecordSchema.index({ roomCode: 1, round: 1, turnIndex: 1 });

export const RoundReplayRecordModel =
  mongoose.models.RoundReplayRecord ||
  mongoose.model<RoundReplayRecordDocument>(
    'RoundReplayRecord',
    RoundReplayRecordSchema
  );
