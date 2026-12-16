import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/format';
import { Button } from './ui';

export function SignaturePad({
  name,
  onChange,
}: {
  name: string;
  onChange: (dataUrl: string | null) => void;
}) {
  const [mode, setMode] = useState<'draw' | 'type'>('draw');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  useEffect(() => {
    if (mode === 'type') {
      const trimmed = name.trim();
      onChange(trimmed ? `typed:${trimmed}` : null);
    } else if (!hasDrawn) {
      onChange(null);
    }
  }, [mode, name, hasDrawn, onChange]);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = '#2B2B2B';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    setHasDrawn(true);
  }

  function onUp() {
    if (!drawing.current) return;
    drawing.current = false;
    const canvas = canvasRef.current;
    if (canvas && hasDrawn) {
      onChange(canvas.toDataURL('image/png'));
    }
  }

  function clear() {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawn(false);
    onChange(null);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Signature</span>
        <div className="flex gap-1 rounded-md bg-page p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('draw')}
            className={cn(
              'min-h-8 rounded px-2.5 cursor-pointer',
              mode === 'draw' ? 'bg-card text-ink shadow-xs' : 'text-muted'
            )}
          >
            Draw
          </button>
          <button
            type="button"
            onClick={() => setMode('type')}
            className={cn(
              'min-h-8 rounded px-2.5 cursor-pointer',
              mode === 'type' ? 'bg-card text-ink shadow-xs' : 'text-muted'
            )}
          >
            Use my name
          </button>
        </div>
      </div>

      {mode === 'draw' ? (
        <div>
          <canvas
            ref={canvasRef}
            width={640}
            height={180}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            className="h-32 w-full touch-none rounded-md border border-field bg-card cursor-crosshair"
            aria-label="Draw your signature"
          />
          <div className="mt-1.5 flex items-center justify-between text-xs text-muted">
            <span>Sign with your finger or mouse.</span>
            {hasDrawn ? (
              <Button tone="quiet" size="sm" onClick={clear} className="min-h-8 px-2.5 text-xs">
                Clear
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex min-h-24 items-center justify-center rounded-md border border-field bg-page px-4 py-3 text-center">
          <span className="font-signature text-3xl text-ink">
            {name.trim() || 'Type your name above'}
          </span>
        </div>
      )}
    </div>
  );
}

export function SignatureDisplay({
  signedName,
  signedAt,
  signatureData,
  label = 'Resident signature',
}: {
  signedName?: string | null;
  signedAt?: string | null;
  signatureData?: string | null;
  label?: string;
}) {
  if (!signedName && !signatureData) return null;
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
      {signatureData && signatureData.startsWith('data:image') ? (
        <img
          src={signatureData}
          alt={`Signature of ${signedName || 'resident'}`}
          className="mt-2 h-16 w-auto max-w-full object-contain"
        />
      ) : (
        <p className="mt-1 font-signature text-3xl text-ink">{signedName}</p>
      )}
      <p className="mt-1 text-xs text-muted">
        Signed by {signedName}
        {signedAt
          ? ` on ${new Date(signedAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}`
          : ''}
      </p>
    </div>
  );
}
