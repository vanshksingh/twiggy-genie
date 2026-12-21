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

export function ThinkingStatus({
  liveTool,
  liveLabel,
  hideIcon = false,
}: {
  liveTool?: string;
  liveLabel?: string;
  hideIcon?: boolean;
}) {
  // What is currently being typed/deleted on screen (never swapped mid-animation)
  const [shownPoolKey, setShownPoolKey] = useState<string>(liveTool || liveLabel || '__idle__');
  const [shownText, setShownText] = useState<string>(() => poolFor(liveTool, liveLabel)[0]);
  const [charCount, setCharCount] = useState(0);
  const [phase, setPhase] = useState<'typing' | 'holding' | 'deleting'>('typing');

  // Keep latest requested tool & rotating index in refs so we never clip mid-animation
  const targetRef = useRef<{ key: string; tool?: string; label?: string }>({
    key: liveTool || liveLabel || '__idle__',
    tool: liveTool,
    label: liveLabel,
  });
  const poolIndexRef = useRef<Record<string, number>>({});

  useEffect(() => {
    targetRef.current = {
      key: liveTool || liveLabel || '__idle__',
      tool: liveTool,
      label: liveLabel,
    };
  }, [liveTool, liveLabel]);

  useEffect(() => {
    const isTargetChanged = targetRef.current.key !== shownPoolKey;

    if (phase === 'typing') {
      if (charCount < shownText.length) {
        const timer = setTimeout(() => setCharCount((c) => c + 1), 34);
        return () => clearTimeout(timer);
      }
      // Finished typing current phrase -> hold briefly (shorter if next tool is already waiting)
      const timer = setTimeout(() => setPhase('holding'), 0);
      return () => clearTimeout(timer);
    }

    if (phase === 'holding') {
      const holdMs = isTargetChanged ? 480 : 1250;
      const timer = setTimeout(() => setPhase('deleting'), holdMs);
      return () => clearTimeout(timer);
    }

    // deleting phase: cleanly erase down to 0 before switching text
    if (charCount > 0) {
      const timer = setTimeout(() => setCharCount((c) => c - 1), 22);
      return () => clearTimeout(timer);
    }

    // Reached 0 characters -> safely switch to next queued tool or next variation in pool
    const next = targetRef.current;
    const pool = poolFor(next.tool, next.label);
    const prevIdx = poolIndexRef.current[next.key] ?? -1;
    const nextIdx = (prevIdx + 1) % pool.length;
    poolIndexRef.current[next.key] = nextIdx;

    setShownPoolKey(next.key);
    setShownText(pool[nextIdx]);
    setPhase('typing');
  }, [phase, charCount, shownText, shownPoolKey]);

  const visible = shownText.slice(0, charCount);

  return (
    <span className="inline-flex items-center gap-2">
      {!hideIcon && (
        <img
          src="/assets/genie-lamp.png"
          alt="Genie working"
          className="h-5 w-5 object-contain shrink-0 animate-lamp-sway"
        />
      )}
      <span className="text-[13.5px] font-semibold text-stone-600 typing-caret min-h-[1.35rem] inline-flex items-center">
        {visible}
      </span>
    </span>
  );
}
