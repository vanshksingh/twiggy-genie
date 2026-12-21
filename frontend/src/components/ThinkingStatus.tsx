import { useEffect, useRef, useState } from 'react';

const TOOL_PHRASES: Record<string, string[]> = {
  search_restaurants: [
    'Searching restaurants...',
    'Scanning open kitchens nearby...',
    'Checking ratings & ETAs...',
    'Filtering spots for your diet...',
  ],
  get_menu: [
    'Exploring the menu...',
    'Reading every dish carefully...',
    'Checking spice & allergen tags...',
    'Comparing prices for you...',
  ],
  add_to_cart: [
    'Adding to your basket...',
    'Checking allergy safety first...',
    'Tucking that into your cart...',
  ],
  view_cart: [
    'Checking your basket...',
    'Tallying your subtotal...',
    'Making sure everything fits...',
  ],
  preview_order: [
    'Preparing your order summary...',
    'Double-checking prices & ETA...',
    'Verifying your delivery address...',
  ],
  place_order: [
    'Placing your order...',
    'Confirming with the kitchen...',
    'Locking in your delicious meal...',
  ],
  track_order: [
    'Tracking your order...',
    'Checking live delivery status...',
    'Peeking at your ETA...',
  ],
  cancel_order: [
    'Cancelling your order...',
    'Checking cancellation window...',
  ],
};

const FALLBACK_PHRASES = [
  'Rubbing the lamp...',
  'Scanning open kitchens...',
  'Checking your diet & allergies...',
  'Peeking at prices & ETAs...',
  'Picking the tastiest bites...',
  'Almost ready...',
];

function poolFor(tool?: string, fallbackLabel?: string): string[] {
  if (tool && TOOL_PHRASES[tool]?.length) return TOOL_PHRASES[tool];
  if (fallbackLabel) return [fallbackLabel];
  return FALLBACK_PHRASES;
}

/** Smooth fade + push-up rotating status line (no typewriter width jitter). */
export function ThinkingStatus({
  liveTool,
  liveLabel,
  hideIcon = false,
}: {
  liveTool?: string;
  liveLabel?: string;
  hideIcon?: boolean;
}) {
  const poolKey = liveTool || liveLabel || '__idle__';
  const [shown, setShown] = useState<{ key: string; text: string; seq: number }>(() => ({
    key: poolKey,
    text: poolFor(liveTool, liveLabel)[0],
    seq: 0,
  }));

  const targetRef = useRef<{ key: string; tool?: string; label?: string }>({
    key: poolKey,
    tool: liveTool,
    label: liveLabel,
  });
  const poolIndexRef = useRef<Record<string, number>>({ [poolKey]: 0 });

  useEffect(() => {
    targetRef.current = { key: poolKey, tool: liveTool, label: liveLabel };
  }, [poolKey, liveTool, liveLabel]);

  useEffect(() => {
    const interval = setInterval(() => {
      const next = targetRef.current;
      const pool = poolFor(next.tool, next.label);
      const prevIdx = poolIndexRef.current[next.key] ?? -1;
      const nextIdx = (prevIdx + 1) % pool.length;
      poolIndexRef.current[next.key] = nextIdx;
      setShown((cur) => ({ key: next.key, text: pool[nextIdx], seq: cur.seq + 1 }));
    }, 1850);
    return () => clearInterval(interval);
  }, []);

  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      {!hideIcon && (
        <img
          src="/assets/genie-lamp.png"
          alt="Genie working"
          className="h-5 w-5 object-contain shrink-0 animate-lamp-sway"
        />
      )}
      <span className="inline-flex items-center overflow-hidden min-h-[1.35rem]">
        <span
          key={shown.seq}
          className="text-[13.5px] font-semibold text-stone-600 whitespace-nowrap animate-status-push"
        >
          {shown.text}
        </span>
      </span>
    </span>
  );
}
