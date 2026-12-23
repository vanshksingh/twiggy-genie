import { useEffect, useRef, useState } from 'react';
import { Clock, ShieldCheck, X } from 'lucide-react';
import { SlideToOrder } from './SlideToOrder';

export interface PendingApprovalItem {
  approval_id: string;
  total: number;
  expires_at?: string;
  restaurant_name?: string;
  delivery_address?: string;
  items?: Array<{ dish_name?: string; dish_id?: string; quantity?: number }>;
}

interface PendingApprovalPillProps {
  approvals: PendingApprovalItem[];
  busyId: string | null;
  onDecision: (approvalId: string, decision: 'approve' | 'reject') => void;
}

const APPROVAL_HYPE = [
  'Almost approved!',
  'Lock it in!',
  'Keep sliding!',
  'One step left!',
];

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export function PendingApprovalPill({
  approvals,
  busyId,
  onDecision,
}: PendingApprovalPillProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoRejectedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (approvals.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [approvals.length]);

  useEffect(() => {
    for (const apr of approvals) {
      if (!apr.expires_at || autoRejectedRef.current.has(apr.approval_id)) continue;
      const expMs = Date.parse(apr.expires_at);
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        autoRejectedRef.current.add(apr.approval_id);
        onDecision(apr.approval_id, 'reject');
      }
    }
  }, [approvals, nowMs, onDecision]);

  if (approvals.length === 0) return null;

  // Show the most recent pending approval cleanly in a single compact slot
  const apr = approvals[0];
  const summary = (apr.items || [])
    .map((it) => `${it.quantity || 1}x ${it.dish_name || it.dish_id || 'Item'}`)
    .join(', ');
  const busy = busyId === apr.approval_id;
  const remainingSec = apr.expires_at ? Math.max(0, (Date.parse(apr.expires_at) - nowMs) / 1000) : null;
  const urgent = remainingSec !== null && remainingSec <= 60;

  return (
    <div className="fixed bottom-[5.5rem] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-md pointer-events-none">
      <div
        key={apr.approval_id}
        className="pointer-events-auto rounded-3xl border border-stone-200/90 bg-white/95 backdrop-blur-md shadow-lg shadow-stone-200/60 overflow-hidden animate-carousel-pop"
      >
        {/* Header matching Checkout confirm dialogue */}
        <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-stone-100">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-6 w-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[12px] font-black text-stone-900 leading-tight truncate">
                {apr.restaurant_name || 'Approval Needed'}
                {approvals.length > 1 && (
                  <span className="ml-1.5 text-[10px] font-bold text-stone-400">
                    +{approvals.length - 1} more
                  </span>
                )}
              </div>
              {summary && (
                <div className="text-[10px] font-semibold text-stone-500 leading-tight truncate">
                  {summary}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {remainingSec !== null && Number.isFinite(remainingSec) && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                  urgent
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-stone-100 text-stone-600'
                }`}
              >
                <Clock className="h-3 w-3" />
                {formatCountdown(remainingSec)}
              </span>
            )}
            <span className="text-[13px] font-black text-stone-900 tabular-nums">
              ₹{apr.total}
            </span>
          </div>
        </div>

        {/* Slide to approve + Reject button */}
        <div className="px-2.5 py-2 bg-stone-50/60 flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <SlideToOrder
              key={`${apr.approval_id}_${apr.total}`}
              label={`Slide to approve · ₹${apr.total}`}
              doneLabel="Approved!"
              hypePhrases={APPROVAL_HYPE}
              disabled={busy}
              onComplete={() => onDecision(apr.approval_id, 'approve')}
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecision(apr.approval_id, 'reject')}
            title="Reject approval"
            aria-label="Reject approval"
            className="tw-press h-[52px] shrink-0 rounded-full border-[1.5px] border-stone-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-600 px-3.5 flex items-center justify-center gap-1 text-xs font-extrabold text-stone-600 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">Reject</span>
          </button>
        </div>
      </div>
    </div>
  );
}
