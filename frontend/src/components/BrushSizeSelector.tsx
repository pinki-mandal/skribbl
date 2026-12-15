import { BRUSH_SIZE_BOUNDS, BRUSH_SIZE_PRESETS } from '../types/domain';

interface BrushSizeSelectorProps {
  brushSize: number;
  onChangeBrushSize: (size: number) => void;
  disabled?: boolean;
}

export function BrushSizeSelector({
  brushSize,
  onChangeBrushSize,
  disabled = false,
}: BrushSizeSelectorProps) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Brush size">
      <div className="flex items-center gap-1.5">
        {BRUSH_SIZE_PRESETS.map((size) => {
          const isSelected = brushSize === size;
          const dotPx = Math.max(4, Math.min(18, Math.round(size * 0.55)));
          return (
            <button
              key={size}
              type="button"
              disabled={disabled}
              aria-label={`Brush size ${size}px`}
              aria-pressed={isSelected}
              onClick={() => onChangeBrushSize(size)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                isSelected
                  ? 'border-indigo-400 bg-indigo-500/25 text-white'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span
                className="rounded-full bg-current"
                style={{ width: `${dotPx}px`, height: `${dotPx}px` }}
              />
            </button>
          );
        })}
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-300">
        <span className="font-mono w-8 text-right">{brushSize}px</span>
        <input
          type="range"
          aria-label="Custom brush size"
          min={BRUSH_SIZE_BOUNDS.min}
          max={BRUSH_SIZE_BOUNDS.max}
          value={brushSize}
          disabled={disabled}
          onChange={(e) => onChangeBrushSize(Number(e.target.value))}
          className="w-20 accent-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
        />
      </label>
    </div>
  );
}
