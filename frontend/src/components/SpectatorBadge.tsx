interface SpectatorBadgeProps {
  compact?: boolean;
  spectatorCount?: number;
}

export function SpectatorBadge({
  compact = false,
  spectatorCount,
}: SpectatorBadgeProps) {
  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-200">
        <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
        Watching
        {typeof spectatorCount === 'number' ? ` (${spectatorCount})` : ''}
      </span>
    );
  }

  return (
    <div
      role="status"
      aria-label="Spectator watching mode"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-xs text-cyan-100"
    >
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-0.5 font-bold uppercase tracking-wider text-cyan-200">
          <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
          WATCHING
        </span>
        <span>
          You are in Spectator Mode. You can watch every drawing turn live and use general room chat, but cannot draw, guess for points, or receive drawer words.
        </span>
      </div>
    </div>
  );
}
