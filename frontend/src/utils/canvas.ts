import type { CanvasStroke, Point2D } from '../types/domain';

const REFERENCE_CANVAS_WIDTH = 800;
export const CANVAS_BACKGROUND = '#ffffff';

export function clampNormalized(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function clientToNormalizedPoint(
  clientX: number,
  clientY: number,
  rect: DOMRect
): Point2D {
  const width = rect.width || 1;
  const height = rect.height || 1;
  return {
    x: clampNormalized((clientX - rect.left) / width),
    y: clampNormalized((clientY - rect.top) / height),
  };
}

export function generateStrokeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  }
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function clearCanvasSurface(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number
): void {
  ctx.save();
  ctx.fillStyle = CANVAS_BACKGROUND;
  ctx.fillRect(0, 0, cssWidth, cssHeight);
  ctx.restore();
}

function hexToRgba(hex: string): [number, number, number, number] {
  const cleaned = hex.replace('#', '');
  const value = cleaned.length === 3
    ? cleaned
        .split('')
        .map((c) => c + c)
        .join('')
    : cleaned;
  const parsed = Number.parseInt(value, 16);
  if (Number.isNaN(parsed)) {
    return [15, 23, 42, 255];
  }
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255, 255];
}

export function floodFillOnContext(
  ctx: CanvasRenderingContext2D,
  normalizedOrigin: Point2D,
  fillHexColor: string
): void {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  if (width <= 0 || height <= 0) return;

  const startX = Math.max(0, Math.min(width - 1, Math.floor(normalizedOrigin.x * width)));
  const startY = Math.max(0, Math.min(height - 1, Math.floor(normalizedOrigin.y * height)));

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  const [fillR, fillG, fillB, fillA] = hexToRgba(fillHexColor);
  const startIdx = (startY * width + startX) * 4;
  const targetR = data[startIdx];
  const targetG = data[startIdx + 1];
  const targetB = data[startIdx + 2];
  const targetA = data[startIdx + 3];

  if (
    Math.abs(targetR - fillR) <= 4 &&
    Math.abs(targetG - fillG) <= 4 &&
    Math.abs(targetB - fillB) <= 4 &&
    Math.abs(targetA - fillA) <= 4
  ) {
    return;
  }

  const tolerance = 36;
  const matchesTarget = (pixelIdx: number): boolean => {
    const dr = Math.abs(data[pixelIdx] - targetR);
    const dg = Math.abs(data[pixelIdx + 1] - targetG);
    const db = Math.abs(data[pixelIdx + 2] - targetB);
    const da = Math.abs(data[pixelIdx + 3] - targetA);
    return dr <= tolerance && dg <= tolerance && db <= tolerance && da <= tolerance;
  };

  const visited = new Uint8Array(width * height);
  const stack: number[] = [startX, startY];

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;

    let currX = x;
    while (currX >= 0) {
      const flat = y * width + currX;
      if (visited[flat] || !matchesTarget(flat * 4)) break;
      currX -= 1;
    }
    currX += 1;

    let spanAbove = false;
    let spanBelow = false;

    while (currX < width) {
      const flat = y * width + currX;
      const idx = flat * 4;
      if (visited[flat] || !matchesTarget(idx)) break;

      visited[flat] = 1;
      data[idx] = fillR;
      data[idx + 1] = fillG;
      data[idx + 2] = fillB;
      data[idx + 3] = fillA;

      if (y > 0) {
        const upFlat = (y - 1) * width + currX;
        const upMatch = !visited[upFlat] && matchesTarget(upFlat * 4);
        if (!spanAbove && upMatch) {
          stack.push(currX, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }

      if (y < height - 1) {
        const downFlat = (y + 1) * width + currX;
        const downMatch = !visited[downFlat] && matchesTarget(downFlat * 4);
        if (!spanBelow && downMatch) {
          stack.push(currX, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatch) {
          spanBelow = false;
        }
      }

      currX += 1;
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export function drawStrokeOnContext(
  ctx: CanvasRenderingContext2D,
  stroke: CanvasStroke,
  cssWidth: number,
  cssHeight: number
): void {
  if (stroke.tool === 'fill') {
    const origin = stroke.points[0];
    if (origin) {
      floodFillOnContext(ctx, origin, stroke.color);
    }
    return;
  }

  const pts = stroke.points;
  if (pts.length === 0) return;

  const scale = cssWidth / REFERENCE_CANVAS_WIDTH;
  const scaledWidth = Math.max(1.5, stroke.strokeWidth * scale);
  const strokeColor = stroke.tool === 'eraser' ? CANVAS_BACKGROUND : stroke.color;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = scaledWidth;

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x * cssWidth, pts[0].y * cssHeight, scaledWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x * cssWidth, pts[0].y * cssHeight);

  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = ((pts[i].x + pts[i + 1].x) / 2) * cssWidth;
    const midY = ((pts[i].y + pts[i + 1].y) / 2) * cssHeight;
    ctx.quadraticCurveTo(pts[i].x * cssWidth, pts[i].y * cssHeight, midX, midY);
  }

  const last = pts[pts.length - 1];
  ctx.lineTo(last.x * cssWidth, last.y * cssHeight);
  ctx.stroke();
  ctx.restore();
}

export function drawSegmentIncremental(
  ctx: CanvasRenderingContext2D,
  tool: CanvasStroke['tool'],
  color: string,
  strokeWidth: number,
  prevPrev: Point2D | null,
  prev: Point2D,
  curr: Point2D,
  cssWidth: number,
  cssHeight: number
): void {
  const scale = cssWidth / REFERENCE_CANVAS_WIDTH;
  const scaledWidth = Math.max(1.5, strokeWidth * scale);
  const strokeColor = tool === 'eraser' ? CANVAS_BACKGROUND : color;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = scaledWidth;
  ctx.beginPath();

  if (prevPrev) {
    const startX = ((prevPrev.x + prev.x) / 2) * cssWidth;
    const startY = ((prevPrev.y + prev.y) / 2) * cssHeight;
    const endX = ((prev.x + curr.x) / 2) * cssWidth;
    const endY = ((prev.y + curr.y) / 2) * cssHeight;
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(prev.x * cssWidth, prev.y * cssHeight, endX, endY);
  } else {
    ctx.moveTo(prev.x * cssWidth, prev.y * cssHeight);
    ctx.lineTo(curr.x * cssWidth, curr.y * cssHeight);
  }

  ctx.stroke();
  ctx.restore();
}
