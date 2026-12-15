import type { PublicRoomSummary } from '../types/domain';

interface PublicRoomBrowserProps {
  rooms: PublicRoomSummary[];
  isBusy: boolean;
  onRefresh: () => void;
  onJoinRoom: (roomCode: string) => void;
  onWatchRoom?: (roomCode: string) => void;
}

export function PublicRoomBrowser({
  rooms,
  isBusy,
  onRefresh,
  onJoinRoom,
  onWatchRoom,
}: PublicRoomBrowserProps) {
  return (
    <section
      aria-labelledby="public-rooms-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h2 id="public-rooms-heading" className="text-base font-bold text-white">
            Public Rooms
          </h2>
          <p className="text-xs text-slate-400">
            Live lobbies open for players ({rooms.length} available)
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isBusy}
          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-400 hover:text-white disabled:opacity-50"
        >
          Refresh
        </button>
      </div>

      {rooms.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-8 text-center">
          <p className="text-sm font-medium text-slate-300">No open public rooms right now</p>
          <p className="mt-1 text-xs text-slate-500">
            Create a public room to appear here automatically for other players.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {rooms.map((room) => (
            <li
              key={room.code}
              className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-indigo-300">
                    {room.code}
                  </span>
                  <span className="text-sm font-semibold text-white">
                    Host: {room.hostName}
                  </span>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    {room.playerCount} / {room.maxPlayers} players
                  </span>
                  {room.spectatorCount > 0 && (
                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-medium text-cyan-200">
                      {room.spectatorCount} watching
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
                  <span className="capitalize">Mode: {room.settings.gameMode}</span>
                  <span className="capitalize">Category: {room.settings.wordCategory}</span>
                  <span>{room.settings.rounds} rounds</span>
                  <span>{room.settings.drawTimeSeconds}s draw</span>
                  <span>
                    {room.settings.hints === 0 ? 'No hints' : `${room.settings.hints} hints`}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {room.settings.allowSpectators && onWatchRoom && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onWatchRoom(room.code)}
                    className="rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Watch
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onJoinRoom(room.code)}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Join Room
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
