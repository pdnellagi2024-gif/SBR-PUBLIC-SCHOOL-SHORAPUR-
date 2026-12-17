import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eye, PenTool, RotateCcw, Save, Trash2, X } from 'lucide-react';

interface Point {
  x: number;
  y: number;
}

type Stroke = Point[];

interface SignaturePadProps {
  title?: string;
  subtitle?: string;
  existingSignatureUrl?: string | null;
  saving?: boolean;
  onSave: (pngDataUrl: string) => Promise<void> | void;
  onDeleteExisting?: () => Promise<void> | void;
  inkColor?: string;
}

/**
 * Reusable high-DPI Digital Signature Drawing Pad.
 * Supports smooth touch (finger/stylus on mobile & Android WebView) and mouse drawing,
 * with Clear, Undo, Preview (transparent PNG), and Save options.
 */
export function SignaturePad({
  title = 'Draw Digital Signature',
  subtitle = 'Draw smoothly using your finger, stylus, or mouse. Saved as a high-quality transparent PNG.',
  existingSignatureUrl,
  saving = false,
  onSave,
  onDeleteExisting,
  inkColor = '#0F172A',
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const drawingRef = useRef(false);

  const [strokeCount, setStrokeCount] = useState(0);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [penColor, setPenColor] = useState<string>(inkColor);

  const CANVAS_CSS_WIDTH = 560;
  const CANVAS_CSS_HEIGHT = 180;

  const redrawCanvas = useCallback(
    (strokes: Stroke[], color: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 2, 3);
      const targetW = Math.round(CANVAS_CSS_WIDTH * dpr);
      const targetH = Math.round(CANVAS_CSS_HEIGHT * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, CANVAS_CSS_WIDTH, CANVAS_CSS_HEIGHT);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2.6;

      for (const stroke of strokes) {
        if (stroke.length === 0) continue;
        if (stroke.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke[0].x, stroke[0].y, 1.4, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(stroke[0].x, stroke[0].y);
        for (let i = 1; i < stroke.length - 1; i++) {
          const midX = (stroke[i].x + stroke[i + 1].x) / 2;
          const midY = (stroke[i].y + stroke[i + 1].y) / 2;
          ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, midX, midY);
        }
        const last = stroke[stroke.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    },
    []
  );

  useEffect(() => {
    redrawCanvas(strokesRef.current, penColor);
  }, [penColor, redrawCanvas]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_CSS_WIDTH / rect.width;
    const scaleY = CANVAS_CSS_HEIGHT / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    setLocalError(null);
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable in some WebViews
    }
    const pt = getCanvasPoint(e);
    drawingRef.current = true;
    const newStroke: Stroke = [pt];
    activeStrokeRef.current = newStroke;
    strokesRef.current = [...strokesRef.current, newStroke];
    setStrokeCount(strokesRef.current.length);
    redrawCanvas(strokesRef.current, penColor);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e);
    const prev = activeStrokeRef.current[activeStrokeRef.current.length - 1];
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    if (dx * dx + dy * dy < 1.2) return;
    activeStrokeRef.current.push(pt);
    redrawCanvas(strokesRef.current, penColor);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    activeStrokeRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleUndo = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    setPreviewDataUrl(null);
    redrawCanvas(strokesRef.current, penColor);
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setPreviewDataUrl(null);
    setLocalError(null);
    redrawCanvas([], penColor);
  };

  /**
   * Exports the drawn signature as a neatly trimmed transparent PNG data URL
   * with balanced padding so it fits cleanly above PDF signature lines.
   */
  const exportTrimmedTransparentPng = (): string | null => {
    const strokes = strokesRef.current;
    if (strokes.length === 0) return null;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const stroke of strokes) {
      for (const pt of stroke) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

    const pad = 16;
    const rawW = Math.max(48, maxX - minX + pad * 2);
    const rawH = Math.max(28, maxY - minY + pad * 2);

    // Export at 2x resolution for crisp print/PDF rendering while staying lightweight
    const scale = 2;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.min(1200, Math.round(rawW * scale));
    outCanvas.height = Math.min(480, Math.round(rawH * scale));
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, outCanvas.width, outCanvas.height);
    const offsetX = pad - minX;
    const offsetY = pad - minY;
    const fitScaleX = outCanvas.width / rawW;
    const fitScaleY = outCanvas.height / rawH;
    const drawScale = Math.min(fitScaleX, fitScaleY);

    ctx.save();
    ctx.scale(drawScale, drawScale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = penColor;
    ctx.fillStyle = penColor;
    ctx.lineWidth = 2.8;

    for (const stroke of strokes) {
      if (stroke.length === 0) continue;
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0].x + offsetX, stroke[0].y + offsetY, 1.5, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(stroke[0].x + offsetX, stroke[0].y + offsetY);
      for (let i = 1; i < stroke.length - 1; i++) {
        const x1 = stroke[i].x + offsetX;
        const y1 = stroke[i].y + offsetY;
        const x2 = stroke[i + 1].x + offsetX;
        const y2 = stroke[i + 1].y + offsetY;
        ctx.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
      }
      const last = stroke[stroke.length - 1];
      ctx.lineTo(last.x + offsetX, last.y + offsetY);
      ctx.stroke();
    }
    ctx.restore();

    return outCanvas.toDataURL('image/png');
  };

  const handlePreview = () => {
    setLocalError(null);
    const png = exportTrimmedTransparentPng();
    if (!png) {
      setLocalError('Please draw your signature on the pad first.');
      return;
    }
    setPreviewDataUrl(png);
  };

  const handleSaveClick = async () => {
    setLocalError(null);
    const png = exportTrimmedTransparentPng();
    if (!png) {
      setLocalError('Please draw your signature before saving.');
      return;
    }
    await onSave(png);
    setPreviewDataUrl(null);
    handleClear();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <PenTool className="w-4 h-4 text-blue-700" />
            <span>{title}</span>
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>

        {/* Ink colour selector */}
        <div className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
          <span className="font-semibold">Ink:</span>
          {[
            { label: 'Navy Black', value: '#0F172A' },
            { label: 'Royal Blue', value: '#1E3A8A' },
            { label: 'Pure Black', value: '#000000' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPenColor(opt.value)}
              title={opt.label}
              className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                penColor === opt.value
                  ? 'border-amber-500 scale-110 ring-2 ring-amber-200'
                  : 'border-slate-300'
              }`}
              style={{ backgroundColor: opt.value }}
              aria-label={`Select ${opt.label} ink`}
            />
          ))}
        </div>
      </div>

      {/* Saved Signature Display */}
      {existingSignatureUrl && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <div className="h-16 min-w-[160px] max-w-[220px] px-3 py-1.5 rounded-lg bg-white border border-dashed border-slate-300 flex items-center justify-center">
              <img
                src={existingSignatureUrl}
                alt="Saved digital signature"
                className="max-h-12 max-w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                <Check className="w-3 h-3" />
                <span>Saved Transparent PNG</span>
              </span>
              <p className="text-[11px] text-slate-500 mt-1">
                Draw a new signature below to replace it at any time.
              </p>
            </div>
          </div>

          {onDeleteExisting && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onDeleteExisting()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold self-start sm:self-center cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}
        </div>
      )}

      {/* Interactive Drawing Canvas */}
      <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden select-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="w-full h-44 sm:h-48 block touch-none cursor-crosshair"
          aria-label="Digital signature drawing pad"
        />
        {/* Subtle signature baseline guide (not exported in PNG) */}
        <div className="pointer-events-none absolute inset-x-8 bottom-8 border-b border-slate-200" />
        {strokeCount === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="text-xs sm:text-sm font-medium text-slate-400">
              Sign here with finger, stylus, or mouse
            </span>
          </div>
        )}
      </div>

      {localError && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
          {localError}
        </div>
      )}

      {/* Controls: Clear, Undo, Preview, Save */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={strokeCount === 0 || saving}
            onClick={handleUndo}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-45 text-slate-800 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            disabled={strokeCount === 0 || saving}
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-45 text-slate-800 text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            disabled={strokeCount === 0 || saving}
            onClick={handlePreview}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 disabled:opacity-45 text-amber-900 border border-amber-300 text-xs font-semibold cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
        </div>

        <button
          type="button"
          disabled={strokeCount === 0 || saving}
          onClick={() => void handleSaveClick()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving Signature...' : 'Save Signature'}</span>
        </button>
      </div>

      {/* Transparent PNG Preview Box */}
      {previewDataUrl && (
        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-blue-950">
              Transparent PNG Signature Preview (As Shown on Official PDFs)
            </span>
            <button
              type="button"
              onClick={() => setPreviewDataUrl(null)}
              className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              aria-label="Close signature preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 p-4 flex flex-col items-center">
            <img
              src={previewDataUrl}
              alt="Signature preview"
              className="max-h-16 max-w-[240px] object-contain"
            />
            <div className="w-48 border-t border-slate-500 mt-1 pt-1 text-center text-[11px] font-bold text-slate-700">
              Authorised Signature
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
