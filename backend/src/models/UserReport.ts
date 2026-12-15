import mongoose, { Schema, type Document } from 'mongoose';

export interface UserReportDocument extends Document {
  reportId: string;
  roomCode: string;
  reporterId: string;
  reporterName: string;
  reportedPlayerId: string;
  reportedPlayerName: string;
  reason: string;
  description: string;
  status: 'open' | 'reviewed';
  createdAt: Date;
}

const UserReportSchema = new Schema<UserReportDocument>(
  {
    reportId: { type: String, required: true },
    roomCode: { type: String, required: true, uppercase: true, trim: true },
    reporterId: { type: String, required: true },
    reporterName: { type: String, required: true },
    reportedPlayerId: { type: String, required: true },
    reportedPlayerName: { type: String, required: true },
    reason: {
      type: String,
      required: true,
      enum: ['inappropriate_drawing', 'offensive_chat', 'spam', 'cheating', 'other'],
    },
    description: { type: String, default: '', maxlength: 300 },
    status: { type: String, required: true, enum: ['open', 'reviewed'], default: 'open' },
  },
  { timestamps: true }
);

UserReportSchema.index({ reportId: 1 }, { unique: true });
UserReportSchema.index({ roomCode: 1, createdAt: -1 });
UserReportSchema.index({ status: 1, createdAt: -1 });

export const UserReportModel =
  mongoose.models.UserReport ||
  mongoose.model<UserReportDocument>('UserReport', UserReportSchema);
