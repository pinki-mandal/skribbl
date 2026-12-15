import type { LeaderboardEntry } from '../types/domain';
import { AvatarPreview } from './AvatarPreview';

interface LeaderboardPanelProps {
  players: LeaderboardEntry[];
  currentPlayerId: string;
}

export function LeaderboardPanel({ players, currentPlayerId }: LeaderboardPanelProps) {
  const rankCounts = new Map<number, number>();
  for (const p of players) {
    rankCounts.set(p.rank, (rankCounts.get(p.rank) ?? 0) + 1);
  }

  return (
    <aside
      aria-labelledby="scoreboard-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <h2 id="scoreboard-heading" className="text-sm font-bold text-white">
          Leaderboard ({players.length})
        </h2>
        <span className="text-[11px] text-slate-400">Live Scores</span>
      </div>

      <ul className="mt-3 space-y-2">
        {players.map((player) => {
          const isSelf = player.playerId === currentPlayerId;
          const isTied = (rankCounts.get(player.rank) ?? 0) > 1;
          return (
            <li
              key={player.playerId}
              className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                player.hasGuessed
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : player.isDrawing
                    ? 'border-indigo-500/50 bg-indigo-500/10'
                    : 'border-slate-800 bg-slate-950/70'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="w-6 shrink-0 text-center font-mono text-xs font-bold text-slate-400">
                  #{player.rank}
                </span>
                <AvatarPreview avatar={player.avatar} size="sm" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="truncate text-xs font-bold text-white sm:text-sm">
                      {player.username}
                    </span>
                    {isSelf && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                        YOU
                      </span>
                    )}
                    {player.isDrawing && (
                      <span className="rounded-full bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-bold uppercase text-indigo-200">
                        Drawing
                      </span>
                    )}
                    {player.hasGuessed && !player.isDrawing && (
                      <span className="rounded-full bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                        Guessed
                      </span>
                    )}
                    {player.isHost && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                        Host
                      </span>
                    )}
                    {isTied && player.score > 0 && (
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300">
                        Tied
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                    <span>{player.isConnected ? 'Connected' : 'Reconnecting'}</span>
                    <span>•</span>
                    <span>{player.correctGuesses} solved</span>
                  </div>
                </div>
              </div>

              <div className="shrink-0 text-right">
                <div className="font-mono text-sm font-bold text-emerald-300">
                  {player.score}
                </div>
                {player.turnScore > 0 && (
                  <div className="font-mono text-[10px] font-semibold text-emerald-400">
                    +{player.turnScore}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
