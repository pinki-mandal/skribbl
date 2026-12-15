import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { getSocket } from '../services/socket';
import type {
  ActiveDrawTool,
  CanvasStroke,
  GamePhase,
  Point2D,
} from '../types/domain';
import type {
  CanvasClearedPayload,
  CanvasStatePayload,
  DrawDataServerPayload,
  DrawUndonePayload,
} from '../types/socket';
import {
  clearCanvasSurface,
  clientToNormalizedPoint,
  drawSegmentIncremental,
  drawStrokeOnContext,
  generateStrokeId,
} from '../utils/canvas';

interface DrawingCanvasProps {
  roomCode: string;
  currentRound: number;
  phase: GamePhase;
  canDraw: boolean;
  tool: ActiveDrawTool;
  color: string;
  brushSize: number;
}

const MOVE_BATCH_INTERVAL_MS = 24;
const MAX_BATCH_BEFORE_FLUSH = 16;

export function DrawingCanvas({
  roomCode,
  currentRound,
  phase,
  canDraw,
  tool,
  color,
  brushSize,
}: DrawingCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cssSizeRef = useRef<{ width: number; height: number }>({ width: 800, height: 500 });

  const strokesRef = useRef<CanvasStroke[]>([]);
  const strokeMapRef = useRef<Map<string, CanvasStroke>>(new Map());
  const localOwnedIdsRef = useRef<Set<string>>(new Set());

  const activeLocalStrokeIdRef = useRef<string | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const pendingPointsRef = useRef<Point2D[]>([]);
  const flushTimerRef = useRef<number | null>(null);

  const canDrawRef = useRef(canDraw);
  const toolRef = useRef(tool);
  const colorRef = useRef(color);
  const brushSizeRef = useRef(brushSize);

  canDrawRef.current = canDraw;
  toolRef.current = tool;
  colorRef.current = color;
  brushSizeRef.current = brushSize;

  const getContext = (): CanvasRenderingContext2D | null => {
    return canvasRef.current?.getContext('2d') ?? null;
  };

  const redrawAll = () => {
    const ctx = getContext();
    if (!ctx) return;
    const { width, height } = cssSizeRef.current;
    clearCanvasSurface(ctx, width, height);
    for (const stroke of strokesRef.current) {
      drawStrokeOnContext(ctx, stroke, width, height);
    }
  };

  const clearFlushTimer = () => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  };

  const flushMovePoints = () => {
    clearFlushTimer();
    const strokeId = activeLocalStrokeIdRef.current;
    if (!strokeId || pendingPointsRef.current.length === 0) {
      return;
    }
    const batch = pendingPointsRef.current.splice(0, pendingPointsRef.current.length);
    getSocket().emit('draw_move', {
      strokeId,
      points: batch,
    });
  };

  const finishActiveLocalStroke = () => {
    clearFlushTimer();
    const strokeId = activeLocalStrokeIdRef.current;
    if (!strokeId) {
      activePointerIdRef.current = null;
      pendingPointsRef.current = [];
      return;
    }

    const remaining = pendingPointsRef.current.splice(0, pendingPointsRef.current.length);
    activeLocalStrokeIdRef.current = null;
    activePointerIdRef.current = null;

    if (canDrawRef.current) {
      getSocket().emit('draw_end', {
        strokeId,
        ...(remaining.length > 0 ? { points: remaining } : {}),
      });
    }
  };

  // Stop any in-progress stroke immediately if drawing permissions end.
  useEffect(() => {
    if (!canDraw && activeLocalStrokeIdRef.current) {
      finishActiveLocalStroke();
    }
  }, [canDraw, phase]);

  // Responsive High-DPI resize observer preserving existing strokes.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      cssSizeRef.current = { width: rect.width, height: rect.height };

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        redrawAll();
      }
    };

    resizeCanvas();
    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(container);
    window.addEventListener('resize', resizeCanvas);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resizeCanvas);
    };
  }, []);

  // Subscribe cleanly to Socket.IO canvas synchronization events without React re-renders.
  useEffect(() => {
    const socket = getSocket();

    const applySnapshot = (strokes: CanvasStroke[]) => {
      strokesRef.current = strokes.map((s) => ({
        ...s,
        points: s.points.map((p) => ({ ...p })),
      }));
      const nextMap = new Map<string, CanvasStroke>();
      for (const s of strokesRef.current) {
        nextMap.set(s.id, s);
      }
      strokeMapRef.current = nextMap;
      redrawAll();
    };

    const onDrawData = (payload: DrawDataServerPayload) => {
      if (localOwnedIdsRef.current.has(payload.strokeId)) {
        return;
      }

      const ctx = getContext();
      const { width, height } = cssSizeRef.current;

      if (payload.kind === 'start') {
        if (strokeMapRef.current.has(payload.strokeId)) {
          return;
        }
        const stroke: CanvasStroke = {
          id: payload.strokeId,
          tool: payload.tool,
          color: payload.color,
          strokeWidth: payload.strokeWidth,
          points: [payload.point],
          timestampMs: payload.timestampMs,
        };
        strokesRef.current.push(stroke);
        strokeMapRef.current.set(stroke.id, stroke);
        if (ctx) {
          drawStrokeOnContext(ctx, stroke, width, height);
        }
        return;
      }

      if (payload.kind === 'fill') {
        if (strokeMapRef.current.has(payload.strokeId)) {
          return;
        }
        const fillStroke: CanvasStroke = {
          id: payload.strokeId,
          tool: 'fill',
          color: payload.color,
          strokeWidth: 1,
          points: [payload.point],
          timestampMs: payload.timestampMs,
        };
        strokesRef.current.push(fillStroke);
        strokeMapRef.current.set(fillStroke.id, fillStroke);
        if (ctx) {
          drawStrokeOnContext(ctx, fillStroke, width, height);
        }
        return;
      }

      if (payload.kind === 'move') {
        const stroke = strokeMapRef.current.get(payload.strokeId);
        if (!stroke || payload.points.length === 0) return;

        for (const pt of payload.points) {
          const pts = stroke.points;
          const prevPrev = pts.length >= 2 ? pts[pts.length - 2] : null;
          const prev = pts[pts.length - 1];
          pts.push(pt);
          if (ctx && prev) {
            drawSegmentIncremental(
              ctx,
              stroke.tool,
              stroke.color,
              stroke.strokeWidth,
              prevPrev,
              prev,
              pt,
              width,
              height
            );
          }
        }
      }
    };

    const onCanvasCleared = (payload: CanvasClearedPayload) => {
      if (payload.roomCode !== roomCode) return;
      clearFlushTimer();
      activeLocalStrokeIdRef.current = null;
      activePointerIdRef.current = null;
      pendingPointsRef.current = [];
      localOwnedIdsRef.current.clear();
      applySnapshot([]);
    };

    const onDrawUndone = (payload: DrawUndonePayload) => {
      if (payload.roomCode !== roomCode) return;
      localOwnedIdsRef.current.delete(payload.strokeId);
      applySnapshot(payload.strokes);
    };

    const onCanvasState = (payload: CanvasStatePayload) => {
      if (payload.roomCode !== roomCode) return;
      localOwnedIdsRef.current.clear();
      applySnapshot(payload.strokes);
    };

    socket.on('draw_data', onDrawData);
    socket.on('canvas_cleared', onCanvasCleared);
    socket.on('draw_undone', onDrawUndone);
    socket.on('draw_redone', onDrawUndone);
    socket.on('canvas_state', onCanvasState);

    socket.emit('request_canvas_state');

    return () => {
      clearFlushTimer();
      socket.off('draw_data', onDrawData);
      socket.off('canvas_cleared', onCanvasCleared);
      socket.off('draw_undone', onDrawUndone);
      socket.off('draw_redone', onDrawUndone);
      socket.off('canvas_state', onCanvasState);
    };
  }, [roomCode, currentRound]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!canDrawRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const canvas = canvasRef.current;
    const ctx = getContext();
    if (!canvas || !ctx) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable in synthetic test environments
    }

    if (activeLocalStrokeIdRef.current) {
      finishActiveLocalStroke();
    }

    const rect = canvas.getBoundingClientRect();
    const point = clientToNormalizedPoint(e.clientX, e.clientY, rect);
    const strokeId = generateStrokeId();
    const activeTool = toolRef.current;

    if (activeTool === 'fill') {
      const fillColor = colorRef.current;
      const fillStroke: CanvasStroke = {
        id: strokeId,
        tool: 'fill',
        color: fillColor,
        strokeWidth: 1,
        points: [point],
        timestampMs: Date.now(),
      };
      localOwnedIdsRef.current.add(strokeId);
      strokesRef.current.push(fillStroke);
      strokeMapRef.current.set(strokeId, fillStroke);

      const { width, height } = cssSizeRef.current;
      drawStrokeOnContext(ctx, fillStroke, width, height);

      getSocket().emit('draw_fill', {
        strokeId,
        color: fillColor,
        point,
      });
      return;
    }

    const activeColor = activeTool === 'eraser' ? '#ffffff' : colorRef.current;
    const activeWidth = brushSizeRef.current;

    const stroke: CanvasStroke = {
      id: strokeId,
      tool: activeTool,
      color: activeColor,
      strokeWidth: activeWidth,
      points: [point],
      timestampMs: Date.now(),
    };

    localOwnedIdsRef.current.add(strokeId);
    strokesRef.current.push(stroke);
    strokeMapRef.current.set(strokeId, stroke);
    activeLocalStrokeIdRef.current = strokeId;
    activePointerIdRef.current = e.pointerId;
    pendingPointsRef.current = [];

    const { width, height } = cssSizeRef.current;
    drawStrokeOnContext(ctx, stroke, width, height);

    getSocket().emit('draw_start', {
      strokeId,
      tool: activeTool,
      color: activeColor,
      strokeWidth: activeWidth,
      point,
    });
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!canDrawRef.current) return;
    if (activePointerIdRef.current !== e.pointerId) return;

    const strokeId = activeLocalStrokeIdRef.current;
    const canvas = canvasRef.current;
    const ctx = getContext();
    if (!strokeId || !canvas || !ctx) return;

    const stroke = strokeMapRef.current.get(strokeId);
    if (!stroke) return;

    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const point = clientToNormalizedPoint(e.clientX, e.clientY, rect);

    const pts = stroke.points;
    const prev = pts[pts.length - 1];
    if (prev && Math.abs(prev.x - point.x) < 0.0005 && Math.abs(prev.y - point.y) < 0.0005) {
      return;
    }

    const prevPrev = pts.length >= 2 ? pts[pts.length - 2] : null;
    pts.push(point);

    const { width, height } = cssSizeRef.current;
    if (prev) {
      drawSegmentIncremental(
        ctx,
        stroke.tool,
        stroke.color,
        stroke.strokeWidth,
        prevPrev,
        prev,
        point,
        width,
        height
      );
    }

    pendingPointsRef.current.push(point);
    if (pendingPointsRef.current.length >= MAX_BATCH_BEFORE_FLUSH) {
      flushMovePoints();
    } else if (flushTimerRef.current === null) {
      flushTimerRef.current = window.setTimeout(flushMovePoints, MOVE_BATCH_INTERVAL_MS);
    }
  };

  const handlePointerUpOrCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release failures
      }
    }
    finishActiveLocalStroke();
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-[16/10] overflow-hidden rounded-2xl border-2 border-slate-700 bg-white shadow-inner"
    >
      <canvas
        ref={canvasRef}
        aria-label="Drawing canvas"
        data-can-draw={canDraw ? 'true' : 'false'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        className={`block h-full w-full touch-none select-none ${
          canDraw ? 'cursor-crosshair' : 'cursor-default'
        }`}
      />
    </div>
  );
}
