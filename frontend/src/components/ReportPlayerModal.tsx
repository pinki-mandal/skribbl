import { useState, type FormEvent } from 'react';
import {
  REPORT_REASONS,
  type PlayerSnapshot,
  type ReportReason,
} from '../types/domain';

interface ReportPlayerModalProps {
  target: PlayerSnapshot | null;
  onClose: () => void;
  onSubmit: (targetPlayerId: string, reason: ReportReason, description?: string) => void;
}

const REASON_LABELS: Record<ReportReason, string> = {
  inappropriate_drawing: 'Inappropriate Drawing',
  offensive_chat: 'Offensive Chat or Username',
  spam: 'Spamming / Flooding',
  cheating: 'Cheating / Collaborating',
  other: 'Other Rule Violation',
};

export function ReportPlayerModal({
  target,
  onClose,
  onSubmit,
}: ReportPlayerModalProps) {
  const [reason, setReason] = useState<ReportReason>('inappropriate_drawing');
  const [description, setDescription] = useState('');

  if (!target) return null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(target.id, reason, description.trim() || undefined);
    setDescription('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-player-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="report-player-heading" className="text-lg font-extrabold text-white">
              Report {target.username}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Reports are sent privately to the room host and persisted if moderation logging is active.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="block text-xs font-semibold text-slate-300">
            Reason
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason)}
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              {REPORT_REASONS.map((opt) => (
                <option key={opt} value={opt}>
                  {REASON_LABELS[opt]}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold text-slate-300">
            Additional Details (Optional)
            <textarea
              rows={3}
              maxLength={300}
              placeholder="Briefly describe what happened..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400"
          >
            Submit Report
          </button>
        </div>
      </form>
    </div>
  );
}
