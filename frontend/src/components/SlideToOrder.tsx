import React, { useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, ChevronsRight, Sparkles } from 'lucide-react';

const HYPE_PHRASES = [
  'Almost there!',
  'Great things to come!',
  'Feast incoming!',
  'Good food awaits!',
  'Keep sliding!',
];

interface SlideToOrderProps {
  label?: string;
  doneLabel?: string;
  hypePhrases?: string[];
  disabled?: boolean;
  muted?: boolean;
  onComplete: () => void;
}

export function SlideToOrder({
  label = 'Slide to place order',
  doneLabel = 'Placing order...',
  hypePhrases = HYPE_PHRASES,
  disabled = false,
  muted = false,
  onComplete,
}: SlideToOrderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const startXRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1
  const [done, setDone] = useState(false);

  const hypeText = useMemo(
    () => hypePhrases[Math.floor(Math.random() * hypePhrases.length)],
    [hypePhrases],
  );

  const handleSize = 42; // px
  const insetPx = 4; // px from inner left & right edges

  const getMaxDrag = () => {
    const w = trackRef.current?.clientWidth || 260;
    return Math.max(1, w - handleSize - insetPx * 2);
  };

  const snapBack = () => {
    setDragging(false);
    startXRef.current = null;
    if (!done) setProgress(0);
  };

  const triggerComplete = () => {
    if (muted || disabled || done) {
      snapBack();
      return;
    }
    setDone(true);
    setProgress(1);
    setDragging(false);
    startXRef.current = null;
    setTimeout(() => {
      onComplete();
    }, 180);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || done) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startXRef.current = e.clientX;
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || startXRef.current === null || disabled || done) return;
    const dx = e.clientX - startXRef.current;
    const pct = Math.min(1, Math.max(0, dx / getMaxDrag()));
    setProgress(pct);
    // Require reaching the very end (no premature gravity pull).
    // Muted/older cards never confirm; they just snap back on release.
    if (!muted && pct >= 0.995) {
      triggerComplete();
    }
  };

  const onPointerUp = () => {
    if (done) return;
    if (!muted && progress >= 0.99) {
      triggerComplete();
    } else {
      snapBack();
    }
  };

  const maxDrag = getMaxDrag();
  const offsetPx = progress * maxDrag;
  const pastMid = progress >= 0.42;
  const shouldNudge = !muted && !disabled && !done && !dragging && progress === 0;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled || muted ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-disabled={disabled || muted}
      onKeyDown={(e) => {
        if (!muted && !disabled && !done && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          triggerComplete();
        }
      }}
      className={`relative h-[52px] w-full rounded-full select-none overflow-hidden border-[1.5px] backdrop-blur-sm transition-colors ${
        muted
          ? 'bg-stone-100 border-stone-200/90 opacity-75 saturate-50'
          : disabled
            ? 'bg-stone-100 border-stone-200 cursor-not-allowed opacity-60'
            : done
              ? 'bg-emerald-600 border-emerald-600'
              : 'bg-gradient-to-r from-emerald-50/95 via-teal-50/80 to-emerald-50/95 border-emerald-300/80 shadow-[inset_0_1px_3px_rgba(16,185,129,0.12)]'
      }`}
    >
      {/* Dynamic rounded-capsule emerald fill (full width at progress=1) */}
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 rounded-full ${
          muted
            ? 'bg-gradient-to-r from-stone-400/70 to-stone-300/70'
            : 'bg-gradient-to-r from-emerald-500 to-teal-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
        } ${dragging ? '' : 'transition-[width] duration-350 ease-[cubic-bezier(0.32,0.72,0,1)]'}`}
        style={{
          width: progress > 0 ? (progress >= 0.995 ? '100%' : `${offsetPx + handleSize + insetPx * 2}px`) : '0px',
        }}
      />

      {/* Idle rounded green trail peeking right in sync with the thumb nudge */}
      {shouldNudge && (
        <div
          aria-hidden="true"
          className="tw-slide-nudge-trail pointer-events-none absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-400/70 to-teal-400/50"
        />
      )}

      {/* Sweeping "slide to unlock" sheen across 100% of track width when idle */}
      {shouldNudge && (
        <div
          aria-hidden="true"
          className="tw-slide-sheen pointer-events-none absolute inset-0 rounded-full"
          style={{
            backgroundImage:
              'linear-gradient(108deg, transparent 0%, transparent 38%, rgba(255,255,255,0.85) 50%, transparent 62%, transparent 100%)',
            backgroundSize: '220% 100%',
          }}
        />
      )}

      {/* True-centered prompt label */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-black tracking-normal leading-none transition-opacity duration-150"
        style={{ opacity: done || (pastMid && !muted) ? 0 : Math.max(0, 1 - progress * 2.1) }}
      >
        <span className={disabled || muted ? 'text-stone-500 inline-flex items-center gap-1' : 'text-emerald-950 inline-flex items-center gap-1'}>
          {label}
          <ChevronsRight className={`h-4 w-4 ${muted || disabled ? 'text-stone-400' : 'text-emerald-600 animate-pulse'}`} />
        </span>
      </div>

      {/* True-centered hype message revealed once past the midpoint (active cards only) */}
      {!done && !muted && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-black text-white tracking-normal leading-none transition-all duration-200"
          style={{
            opacity: pastMid ? Math.min(1, (progress - 0.38) * 3.5) : 0,
            transform: pastMid ? 'translate3d(0,0,0)' : 'translate3d(-8px,0,0)',
          }}
        >
          <span className="inline-flex items-center gap-1.5 drop-shadow-xs">
            <Sparkles className="h-3.5 w-3.5" /> {hypeText}
          </span>
        </div>
      )}

      {/* Completed state (never shown on muted/older cards) */}
      {done && !muted && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-black text-white leading-none gap-1.5">
          <Check className="h-4 w-4 stroke-[3]" /> {doneLabel}
        </div>
      )}

      {/* Vertically centered draggable white circle */}
      <div
        className={`absolute top-1/2 z-10 ${
          dragging ? '' : 'transition-transform duration-350 ease-[cubic-bezier(0.32,0.72,0,1)]'
        }`}
        style={{
          left: `${insetPx}px`,
          transform: `translate3d(${offsetPx}px, -50%, 0)`,
        }}
      >
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={snapBack}
          style={{ width: `${handleSize}px`, height: `${handleSize}px` }}
          className={`rounded-full flex items-center justify-center shadow-md touch-none ${
            shouldNudge ? 'tw-slide-nudge ring-2 ring-emerald-300/80 shadow-lg shadow-emerald-200/70' : ''
          } ${
            disabled
              ? 'bg-stone-200 text-stone-400'
              : muted
                ? 'bg-white text-stone-400 cursor-grab active:cursor-grabbing ring-1 ring-stone-200'
                : done
                  ? 'bg-white text-emerald-600'
                  : 'bg-white text-emerald-600 hover:scale-[1.04] active:scale-[0.98] cursor-grab active:cursor-grabbing ring-1 ring-emerald-200'
          }`}
        >
          {done && !muted ? <Check className="h-5 w-5 stroke-[2.75]" /> : <ChevronRight className="h-5 w-5 stroke-[2.75]" />}
        </div>
      </div>
    </div>
  );
}
