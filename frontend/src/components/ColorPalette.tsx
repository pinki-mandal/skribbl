import { DRAW_PALETTE } from '../types/domain';

interface ColorPaletteProps {
  selectedColor: string;
  onSelectColor: (color: string) => void;
  disabled?: boolean;
}

export function ColorPalette({
  selectedColor,
  onSelectColor,
  disabled = false,
}: ColorPaletteProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Color palette">
      {DRAW_PALETTE.map((color) => {
        const isSelected = selectedColor.toLowerCase() === color.toLowerCase();
        return (
          <button
            key={color}
            type="button"
            disabled={disabled}
            aria-label={`Select color ${color}`}
            aria-pressed={isSelected}
            onClick={() => onSelectColor(color)}
            className={`h-7 w-7 rounded-lg border-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50 ${
              isSelected
                ? 'scale-110 border-white ring-2 ring-indigo-400'
                : 'border-slate-700 hover:scale-105'
            }`}
            style={{ backgroundColor: color }}
          />
        );
      })}
    </div>
  );
}
