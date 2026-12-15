import { useEffect, useState } from 'react';
import type { VoteKickState } from '../types/domain';

interface VoteKickModalProps {
  votekick: VoteKickState | null;
  currentPlayerId: string;
  isSpectator: boolean;
  onCastVote: (vote: 'yes' | 'no') => void;
}

export function VoteKickModal({
  votekick,
  currentPlayerId,
  isSpectator,
  onCastVote,
}: VoteKickModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!votekick || votekick.status !== 'active') {
      setSecondsLeft(0);
      return;
    }

    const updateTimer = () => {
      setSecondsLeft(Math.max(0, Math.ceil((votekick.expiresAtMs - Date.now()) / 1000)));
    };
    updateTimer();
    const handle = window.setInterval(updateTimer, 500);
    return () => window.clearInterval(handle);
  }, [votekick]);

  if (!votekick) return null;

  const isTarget = votekick.targetPlayerId === currentPlayerId;
  const hasVoted = votekick.votedPlayerIds.includes(currentPlayerId);
  const canVote =
    votekick.status === 'active' && !isTarget && !isSpectator && !hasVoted;

  return (
    <div
      role="dialog"
      aria-label={`Vote kick against ${votekick.targetUsername}`}
      className={`mt-4 rounded-2xl border p-4 shadow-xl ${
        votekick.status === 'passed'
          ? 'border-rose-500/50 bg-rose-500/15'
          : votekick.status === 'failed' || votekick.status === 'cancelled'
            ? 'border-slate-700 bg-slate-900/90'
            : 'border-amber-500/50 bg-amber-500/10'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-200">
              Vote Kick {votekick.status !== 'active' ? `(${votekick.status})` : ''}
            </span>
            <span className="text-sm font-bold text-white">
              Kick <span className="text-amber-300">{votekick.targetUsername}</span>?
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-300">
            Nominated by {votekick.initiatorName}
            {votekick.reason ? ` — Reason: "${votekick.reason}"` : ''}
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono font-bold text-slate-200">
            Yes {votekick.yesCount}/{votekick.threshold} • No {votekick.noCount}
            {votekick.status === 'active' ? ` • ${secondsLeft}s` : ''}
          </div>

          {canVote ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onCastVote('yes')}
                className="rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-400"
              >
                Vote Yes
              </button>
              <button
                type="button"
                onClick={() => onCastVote('no')}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Vote No
              </button>
            </div>
          ) : votekick.status === 'active' ? (
            <span className="text-xs font-medium text-slate-400">
              {isTarget
                ? 'You are the nominated player'
                : isSpectator
                  ? 'Spectators cannot vote'
                  : 'Vote recorded'}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
