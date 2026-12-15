import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveDrawTool,
  CanvasStroke,
  CompletedRoundReplay,
  DrawAction,
} from '../types/domain';
import { clearCanvasSurface, drawStrokeOnContext } from '../utils/canvas';
import { ReplayControls } from './ReplayControls';

interface ReplayViewerProps {
  replays: CompletedRoundReplay[];
  loading?: boolean;
  onRequestRefresh?: () => void;
}

const LOGICAL_WIDTH = 800;
const LOGICAL_HEIGHT = 500;

/**
 * Computes visible strokes up to `cutoffMs` by replaying stroke, fill, undo, redo, and clear actions chronologically.
 */
function buildReplayStrokesAtTime(
  actions: DrawAction[],
  cutoffMs: number
): CanvasStroke[] {
  const strokes: CanvasStroke[] = [];
  const redoStack: CanvasStroke[] = [];

  for (const action of actions) {
    if (action.timestampMs > cutoffMs) {
      break;
    }

    if (action.type === 'stroke') {
      const tool: ActiveDrawTool = action.tool === 'eraser' ? 'eraser' : 'brush';
      strokes.push({
        id: action.id,
        tool,
        color: action.color ?? '#0f172a',
        strokeWidth: action.strokeWidth ?? 6,
        points: action.points ? action.points : [],
        timestampMs: action.timestampMs,
      });
      redoStack.length = 0;
    } else if (action.type === 'fill') {
      const origin = action.origin ?? action.points?.[0] ?? { x: 0.5, y: 0.5 };
      strokes.push({
        id: action.id,
        tool: 'fill',
        color: action.color ?? '#0f172a',
        strokeWidth: 1,
        points: [origin],
        timestampMs: action.timestampMs,
      });
      redoStack.length = 0;
    } else if (action.type === 'undo') {
      const popped = strokes.pop();
      if (popped) redoStack.push(popped);
    } else if (action.type === 'redo') {
      const restored = redoStack.pop();
      if (restored) strokes.push(restored);
    } else if (action.type === 'clear') {
      strokes.length = 0;
      redoStack.length = 0;
    }
  }
  return strokes;
}

export function ReplayViewer({
  replays,
  loading = false,
  onRequestRefresh,
}: ReplayViewerProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [playheadMs, setPlayheadMs] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (replays.length > 0 && selectedIndex >= replays.length) {
      setSelectedIndex(replays.length - 1);
    }
  }, [replays.length, selectedIndex]);

  const activeReplay = replays[selectedIndex] ?? null;

  const effectiveDurationMs = useMemo(() => {
    if (!activeReplay) return 0;
    const maxActionTs =
      activeReplay.actions.length > 0
        ? activeReplay.actions[activeReplay.actions.length - 1].timestampMs
        : 0;
    return Math.max(activeReplay.durationMs, maxActionTs, 1);
  }, [activeReplay]);

  // Reset to end frame or start clean when switching completed rounds.
  useEffect(() => {
    if (!activeReplay) {
      setPlayheadMs(0);
      setIsPlaying(false);
      return;
    }
    setPlayheadMs(effectiveDurationMs);
    setIsPlaying(false);
  }, [activeReplay?.replayId, effectiveDurationMs]);

  // Render strokes matching current playhead position using shared canvas helpers.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    clearCanvasSurface(ctx, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    if (!activeReplay) return;

    const visibleStrokes = buildReplayStrokesAtTime(activeReplay.actions, playheadMs);
    for (const stroke of visibleStrokes) {
      drawStrokeOnContext(ctx, stroke, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }
  }, [activeReplay, playheadMs]);

  // Drive smooth playback clock via requestAnimationFrame.
  useEffect(() => {
    if (!isPlaying || !activeReplay) {
      lastFrameTimeRef.current = null;
      return;
    }

    let frameId = 0;
    const step = (now: number) => {
      if (lastFrameTimeRef.current === null) {
        lastFrameTimeRef.current = now;
      }
      const delta = (now - lastFrameTimeRef.current) * speed;
      lastFrameTimeRef.current = now;

      setPlayheadMs((prev) => {
        const next = prev + delta;
        if (next >= effectiveDurationMs) {
          setIsPlaying(false);
          return effectiveDurationMs;
        }
        return next;
      });

      frameId = window.requestAnimationFrame(step);
    };

    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [isPlaying, speed, activeReplay, effectiveDurationMs]);

  const handleTogglePlay = () => {
    if (!activeReplay) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (playheadMs >= effectiveDurationMs) {
      setPlayheadMs(0);
    }
    setIsPlaying(true);
  };

  const handleRestart = () => {
    setPlayheadMs(0);
    setIsPlaying(true);
  };

  const handleSeek = (targetMs: number) => {
    setPlayheadMs(Math.max(0, Math.min(effectiveDurationMs, targetMs)));
  };

  return (
    <section
      aria-labelledby="replay-viewer-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h2 id="replay-viewer-heading" className="text-sm font-bold text-white">
            Completed Round Replay
          </h2>
          <p className="text-xs text-slate-400">
            Step through completed turns chronologically (strokes, undo, clear preserved).
          </p>
        </div>

        {onRequestRefresh && (
          <button
            type="button"
            disabled={loading}
            onClick={onRequestRefresh}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 hover:border-indigo-400 disabled:opacity-50"
          >
            {loading ? 'Loading...' : 'Refresh Replays'}
          </button>
        )}
      </div>

      {!activeReplay ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
          No completed round replays available yet. Completed turns appear here once finished.
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono font-bold text-indigo-300">
                Round {activeReplay.round}
              </span>
              <span className="text-slate-300">
                Drawer: <strong className="text-white">{activeReplay.drawerName}</strong>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-slate-300">
                Word:{' '}
                <strong className="capitalize text-emerald-300">{activeReplay.word}</strong>
              </span>
              <span className="font-mono text-slate-400">
                {(effectiveDurationMs / 1000).toFixed(1)}s
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-700 bg-white">
            <canvas
              ref={canvasRef}
              width={LOGICAL_WIDTH}
              height={LOGICAL_HEIGHT}
              aria-label={`Drawing replay for round ${activeReplay.round}`}
              className="block aspect-[8/5] w-full"
            />
          </div>

          <ReplayControls
            isPlaying={isPlaying}
            speed={speed}
            playheadMs={playheadMs}
            durationMs={effectiveDurationMs}
            currentIndex={selectedIndex}
            totalReplays={replays.length}
            onTogglePlay={handleTogglePlay}
            onRestart={handleRestart}
            onSeek={handleSeek}
            onChangeSpeed={setSpeed}
            onPrevRound={() => setSelectedIndex((i) => Math.max(0, i - 1))}
            onNextRound={() =>
              setSelectedIndex((i) => Math.min(replays.length - 1, i + 1))
            }
          />
        </div>
      )}
    </section>
  );
}
