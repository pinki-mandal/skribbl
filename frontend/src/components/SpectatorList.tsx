import type { PlayerSnapshot } from '../types/domain';
import { AvatarPreview } from './AvatarPreview';

interface SpectatorListProps {
  spectators: PlayerSnapshot[];
  currentPlayerId: string;
  allowSpectators: boolean;
  isHost?: boolean;
  onMutePlayer?: (playerId: string, muted: boolean) => void;
  onKickPlayer?: (playerId: string) => void;
  onBanPlayer?: (playerId: string) => void;
}

export function SpectatorList({
  spectators,
  currentPlayerId,
  allowSpectators,
  isHost = false,
  onMutePlayer,
  onKickPlayer,
  onBanPlayer,
}: SpectatorListProps) {
  return (
    <aside
      aria-labelledby="spectator-list-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <h2 id="spectator-list-heading" className="text-sm font-bold text-white">
            Spectators ({spectators.length})
          </h2>
          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-200">
            {allowSpectators ? 'Allowed' : 'Disabled'}
          </span>
        </div>
      </div>

      {spectators.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-3 py-3 text-center text-xs text-slate-500">
          {allowSpectators
            ? 'No spectators watching right now.'
            : 'Host has disabled spectator joining.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {spectators.map((spectator) => {
            const isSelf = spectator.id === currentPlayerId;
            return (
              <li
                key={spectator.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <AvatarPreview avatar={spectator.avatar} size="sm" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-white">
                        {spectator.username}
                      </span>
                      {isSelf && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                          YOU
                        </span>
                      )}
                      <span className="rounded-full border border-cyan-500/30 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                        Watching
                      </span>
                      {spectator.isMuted && (
                        <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                          Muted
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400">
                      {spectator.isConnected ? 'Connected' : 'Reconnecting'}
                    </p>
                  </div>
                </div>

                {isHost && !isSelf && (
                  <div className="flex items-center gap-1">
                    {onMutePlayer && (
                      <button
                        type="button"
                        onClick={() => onMutePlayer(spectator.id, !spectator.isMuted)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:border-amber-400"
                      >
                        {spectator.isMuted ? 'Unmute' : 'Mute'}
                      </button>
                    )}
                    {onKickPlayer && (
                      <button
                        type="button"
                        onClick={() => onKickPlayer(spectator.id)}
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/20"
                      >
                        Kick
                      </button>
                    )}
                    {onBanPlayer && (
                      <button
                        type="button"
                        onClick={() => onBanPlayer(spectator.id)}
                        className="rounded-lg border border-rose-500/50 bg-rose-500/20 px-2 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/30"
                      >
                        Ban
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
