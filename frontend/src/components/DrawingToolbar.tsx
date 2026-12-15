import type { ActiveDrawTool } from '../types/domain';
import { BrushSizeSelector } from './BrushSizeSelector';
import { CanvasControls } from './CanvasControls';
import { ColorPalette } from './ColorPalette';

interface DrawingToolbarProps {
  canDraw: boolean;
  tool: ActiveDrawTool;
  color: string;
  brushSize: number;
  onSelectTool: (tool: ActiveDrawTool) => void;
  onSelectColor: (color: string) => void;
  onChangeBrushSize: (size: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

export function DrawingToolbar({
  canDraw,
  tool,
  color,
  brushSize,
  onSelectTool,
  onSelectColor,
  onChangeBrushSize,
  onUndo,
  onRedo,
  onClear,
}: DrawingToolbarProps) {
  if (!canDraw) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2.5 text-xs text-slate-400">
        <span>Read-Only Canvas — watching live strokes from the active drawer</span>
        <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
          Tools Disabled
        </span>
      </div>
    );
  }

  return (
    <div
      aria-label="Drawing toolbar"
      className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ColorPalette
          selectedColor={color}
          onSelectColor={(nextColor) => {
            onSelectColor(nextColor);
            if (tool === 'eraser') {
              onSelectTool('brush');
            }
          }}
          disabled={!canDraw}
        />
        <CanvasControls
          tool={tool}
          onSelectTool={onSelectTool}
          onUndo={onUndo}
          onRedo={onRedo}
          onClear={onClear}
          disabled={!canDraw}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-2.5">
        <BrushSizeSelector
          brushSize={brushSize}
          onChangeBrushSize={onChangeBrushSize}
          disabled={!canDraw}
        />
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>Active Tool:</span>
          <span className="font-semibold capitalize text-white">{tool}</span>
        </div>
      </div>
    </div>
  );
}
