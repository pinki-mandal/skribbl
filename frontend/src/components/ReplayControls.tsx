interface ReplayControlsProps {
  isPlaying: boolean;
  speed: number;
  playheadMs: number;
  durationMs: number;
  currentIndex: number;
  totalReplays: number;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (timeMs: number) => void;
  onChangeSpeed: (speed: number) => void;
  onPrevRound: () => void;
  onNextRound: () => void;
}

const SPEED_OPTIONS = [0.5, 1, 2, 4] as const;

function formatSeconds(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  return `${totalSec.toFixed(1)}s`;
}

export function ReplayControls({
  isPlaying,
  speed,
  playheadMs,
  durationMs,
  currentIndex,
  totalReplays,
  onTogglePlay,
  onRestart,
  onSeek,
  onChangeSpeed,
  onPrevRound,
  onNextRound,
}: ReplayControlsProps) {
  const safeDuration = Math.max(1, durationMs);

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/75 p-3">
      {/* Timeline Scrubber */}
      <div className="flex items-center gap-3">
        <span className="w-12 font-mono text-[11px] text-slate-300">
          {formatSeconds(playheadMs)}
        </span>
        <input
          type="range"
          min={0}
          max={safeDuration}
          step={25}
          value={Math.min(playheadMs, safeDuration)}
          aria-label="Replay timeline seek"
          onChange={(e) => onSeek(Number.parseInt(e.target.value, 10) || 0)}
          className="h-1.5 flex-1 cursor-pointer accent-indigo-500"
        />
        <span className="w-12 text-right font-mono text-[11px] text-slate-400">
          {formatSeconds(durationMs)}
        </span>
      </div>

      {/* Transport & Round Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-400"
          >
            {isPlaying ? 'Pause' : playheadMs >= durationMs ? 'Replay' : 'Play'}
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            Restart
          </button>

          <div className="ml-1 flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onChangeSpeed(opt)}
                className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                  speed === opt
                    ? 'bg-indigo-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentIndex <= 0}
            onClick={onPrevRound}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Prev Round
          </button>
          <span className="px-1.5 font-mono text-[11px] text-slate-400">
            {currentIndex + 1} / {totalReplays}
          </span>
          <button
            type="button"
            disabled={currentIndex >= totalReplays - 1}
            onClick={onNextRound}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next Round
          </button>
        </div>
      </div>
    </div>
  );
}
