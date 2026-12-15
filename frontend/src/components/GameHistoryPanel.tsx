import { useCallback, useEffect, useState } from 'react';
import { env } from '../config/env';
import type { PersistedGameSummary, PersistedPlayerSummary } from '../types/domain';
import { AvatarPreview } from './AvatarPreview';

interface HistoryResponse {
  available: boolean;
  games?: PersistedGameSummary[];
  players?: PersistedPlayerSummary[];
}

export function GameHistoryPanel() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dbAvailable, setDbAvailable] = useState<boolean>(true);
  const [games, setGames] = useState<PersistedGameSummary[]>([]);
  const [players, setPlayers] = useState<PersistedPlayerSummary[]>([]);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [gamesRes, playersRes] = await Promise.all([
        fetch(`${env.apiUrl}/api/history/games?limit=5`),
        fetch(`${env.apiUrl}/api/history/players?limit=5`),
      ]);
      if (!gamesRes.ok || !playersRes.ok) {
        throw new Error('Failed to load match history from server.');
      }
      const gamesJson = (await gamesRes.json()) as HistoryResponse;
      const playersJson = (await playersRes.json()) as HistoryResponse;

      setDbAvailable(Boolean(gamesJson.available || playersJson.available));
      setGames(gamesJson.games ?? []);
      setPlayers(playersJson.players ?? []);
    } catch {
      setError('Unable to reach history API right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <section
      aria-labelledby="game-history-heading"
      className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h2 id="game-history-heading" className="text-base font-bold text-white">
            Match History &amp; Hall of Fame
          </h2>
          <p className="text-xs text-slate-400">
            Persisted match results and top player records when MongoDB is connected.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={loading}
          className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-indigo-400 disabled:opacity-50"
        >
          {loading ? 'Refreshing...' : 'Refresh History'}
        </button>
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </p>
      ) : loading ? (
        <p className="mt-4 text-xs text-slate-400">Loading match history...</p>
      ) : !dbAvailable ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 px-4 py-3 text-xs text-slate-400">
          Database persistence is inactive (running in fast in-memory mode). Configure{' '}
          <code className="text-slate-300">MONGODB_URI</code> on the backend to persist match history and player records across restarts.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recent Matches ({games.length})
            </h3>
            {games.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-3 py-4 text-xs text-slate-500">
                No completed matches recorded yet. Finish a game to log results here.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {games.map((game) => (
                  <li
                    key={game.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-indigo-300">
                          {game.roomCode}
                        </span>
                        <span className="text-slate-400">
                          {game.completedRounds}/{game.totalRounds} rounds
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-300">
                        Winner:{' '}
                        <strong className="text-white">
                          {game.winner?.username ?? 'No winner'}
                        </strong>
                      </p>
                    </div>
                    {game.winner && (
                      <span className="font-mono font-bold text-emerald-300">
                        {game.winner.score} pts
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Top Players ({players.length})
            </h3>
            {players.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-3 py-4 text-xs text-slate-500">
                No persistent player stats recorded yet.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {players.map((p) => (
                  <li
                    key={p.username}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <AvatarPreview avatar={p.avatar} size="sm" />
                      <div>
                        <div className="font-bold text-white">{p.username}</div>
                        <div className="text-[11px] text-slate-400">
                          {p.gamesWon} wins • {p.gamesPlayed} games
                        </div>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-amber-300">
                      {p.totalScore} pts
                    </span>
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
