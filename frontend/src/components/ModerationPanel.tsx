import { useState } from 'react';
import type { PlayerSnapshot } from '../types/domain';
import type { ModerationStatePayload } from '../types/socket';
import { AvatarPreview } from './AvatarPreview';

interface ModerationPanelProps {
  players: PlayerSnapshot[];
  spectators: PlayerSnapshot[];
  currentPlayerId: string;
  isHost: boolean;
  moderationState: ModerationStatePayload | null;
  onRefreshState: () => void;
  onKickPlayer: (playerId: string) => void;
  onBanPlayer: (playerId: string, reason?: string) => void;
  onUnbanPlayer: (target: { username?: string; targetPlayerId?: string }) => void;
  onMutePlayer: (playerId: string, muted: boolean) => void;
  onStartVoteKick: (playerId: string) => void;
  onOpenReportModal: (player: PlayerSnapshot) => void;
}

export function ModerationPanel({
  players,
  spectators,
  currentPlayerId,
  isHost,
  moderationState,
  onRefreshState,
  onKickPlayer,
  onBanPlayer,
  onUnbanPlayer,
  onMutePlayer,
  onStartVoteKick,
  onOpenReportModal,
}: ModerationPanelProps) {
  const [banReason, setBanReason] = useState('');
  const allParticipants = [...players, ...spectators];

  return (
    <section
      aria-labelledby="moderation-panel-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h2 id="moderation-panel-heading" className="text-base font-bold text-white">
            Room Moderation &amp; Safety
          </h2>
          <p className="text-xs text-slate-400">
            {isHost
              ? 'Host controls: mute, kick, ban, unban, and review room reports.'
              : 'Community safety: nominate disruptive players for votekick or report to the host.'}
          </p>
        </div>

        {isHost && (
          <button
            type="button"
            onClick={onRefreshState}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-indigo-400"
          >
            Refresh Logs
          </button>
        )}
      </div>

      {isHost && (
        <div className="mt-3">
          <label className="block text-[11px] font-medium text-slate-400">
            Optional Ban Reason (applied when clicking Ban)
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. Spamming chat or inappropriate drawing"
              value={banReason}
              onChange={(e) => setBanReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </label>
        </div>
      )}

      <div className="mt-4 space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Participants ({allParticipants.length})
        </h3>
        {allParticipants.filter((p) => p.id !== currentPlayerId).length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-3 py-3 text-xs text-slate-500">
            No other participants in the room right now.
          </p>
        ) : (
          <ul className="space-y-2">
            {allParticipants
              .filter((participant) => participant.id !== currentPlayerId)
              .map((participant) => (
                <li
                  key={participant.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <AvatarPreview avatar={participant.avatar} size="sm" />
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-white">
                          {participant.username}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] capitalize text-slate-300">
                          {participant.role}
                        </span>
                        {participant.isMuted && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            Muted
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isHost && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onMutePlayer(participant.id, !participant.isMuted)
                          }
                          className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400"
                        >
                          {participant.isMuted ? 'Unmute' : 'Mute'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onKickPlayer(participant.id)}
                          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20"
                        >
                          Kick
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onBanPlayer(participant.id, banReason.trim() || undefined)
                          }
                          className="rounded-lg border border-rose-500/50 bg-rose-500/25 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500/40"
                        >
                          Ban
                        </button>
                      </>
                    )}

                    {participant.role === 'player' && players.length >= 3 && (
                      <button
                        type="button"
                        onClick={() => onStartVoteKick(participant.id)}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
                      >
                        Votekick
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenReportModal(participant)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-rose-400 hover:text-rose-200"
                    >
                      Report
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </div>

      {isHost && moderationState && (
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-800 pt-4 md:grid-cols-2">
          {/* Banned Players List */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Banned Players ({moderationState.bannedPlayers.length})
            </h3>
            {moderationState.bannedPlayers.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-3 py-3 text-xs text-slate-500">
                No players banned in this room.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {moderationState.bannedPlayers.map((ban) => (
                  <li
                    key={ban.playerId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-white">{ban.username}</div>
                      <div className="truncate text-[11px] text-rose-200/80">
                        {ban.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUnbanPlayer({ username: ban.username })}
                      className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      Unban
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Host-Only Private Reports */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Submitted Reports ({moderationState.reports.length})
            </h3>
            {moderationState.reports.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-3 py-3 text-xs text-slate-500">
                No player reports submitted yet.
              </p>
            ) : (
              <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto pr-1">
                {moderationState.reports.map((report) => (
                  <li
                    key={report.id}
                    className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        {report.reportedPlayerName}
                      </span>
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        {report.reason.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-300">
                      Reported by <span className="font-semibold">{report.reporterName}</span>
                      {report.description ? ` — "${report.description}"` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
