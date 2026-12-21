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
    'Reading dishes on this menu...',
    'Checking spice & allergen tags...',
    'Checking prices for safe picks...',
  ],
  add_to_cart: [
    'Adding to your basket...',
    'Running diet & allergen checks...',
    'Saving item to your cart...',
    'Updating your basket...',
  ],
  view_cart: [
    'Checking your basket...',
    'Reviewing items in your cart...',
    'Tallying your subtotal...',
    'Checking basket ETA...',
  ],
  preview_order: [
    'Preparing your order summary...',
    'Verifying prices & ETA...',
    'Checking your delivery address...',
    'Locking in your preview...',
  ],
  place_order: [
    'Placing your order...',
    'Verifying your confirmation...',
    'Sending order to the kitchen...',
    'Finalizing your order...',
  ],
  track_order: [
    'Tracking your order...',
    'Checking live order status...',
    'Fetching your latest ETA...',
    'Updating delivery progress...',
  ],
  cancel_order: [
    'Cancelling your order...',
    'Checking cancellation eligibility...',
    'Updating order status...',
  ],
};

// Strictly truthful pre-tool phrases: never claim to search kitchens or prices before a tool runs.
const UNDERSTANDING_PHRASES = [
  'Understanding your request...',
  'Reading your preferences...',
  'Checking your diet & allergies...',
  'Figuring out your craving...',
  'Planning the best next step...',
];

function poolFor(tool?: string, fallbackLabel?: string): string[] {
  if (tool && TOOL_PHRASES[tool]?.length) return TOOL_PHRASES[tool];
  if (fallbackLabel && !fallbackLabel.toLowerCase().startsWith('understanding your request')) {
    return [fallbackLabel];
  }
  return UNDERSTANDING_PHRASES;
}

/** Smooth fade + push-up rotating status line strictly scoped to the real current step. */
export function ThinkingStatus({
  liveTool,
  liveLabel,
  hideIcon = false,
}: {
  liveTool?: string;
  liveLabel?: string;
  hideIcon?: boolean;
}) {
  const poolKey = liveTool || liveLabel || '__understanding__';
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
