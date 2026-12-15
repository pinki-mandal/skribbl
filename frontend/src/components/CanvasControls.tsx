import type { ActiveDrawTool } from '../types/domain';

interface CanvasControlsProps {
  tool: ActiveDrawTool;
  onSelectTool: (tool: ActiveDrawTool) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  disabled?: boolean;
}

export function CanvasControls({
  tool,
  onSelectTool,
  onUndo,
  onRedo,
  onClear,
  disabled = false,
}: CanvasControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Canvas controls">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={tool === 'brush'}
        onClick={() => onSelectTool('brush')}
        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 ${
          tool === 'brush'
            ? 'border-indigo-400 bg-indigo-500/25 text-white'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
        }`}
      >
        Brush
      </button>

      <button
        type="button"
        disabled={disabled}
        aria-pressed={tool === 'fill'}
        onClick={() => onSelectTool('fill')}
        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 ${
          tool === 'fill'
            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
        }`}
      >
        Fill
      </button>

      <button
        type="button"
        disabled={disabled}
        aria-pressed={tool === 'eraser'}
        onClick={() => onSelectTool('eraser')}
        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 ${
          tool === 'eraser'
            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
        }`}
      >
        Eraser
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={onUndo}
        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Undo
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={onRedo}
        className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Redo
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={onClear}
        className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Clear
      </button>
    </div>
  );
}
