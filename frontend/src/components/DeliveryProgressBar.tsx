import { Check } from 'lucide-react';

export const DELIVERY_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

const STEP_LABELS: Record<string, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On way',
  DELIVERED: 'Delivered',
};

const STEP_PCT: Record<string, number> = {
  PLACED: 12,
  ACCEPTED: 32,
  PREPARING: 56,
  OUT_FOR_DELIVERY: 82,
  DELIVERED: 100,
};

interface DeliveryProgressBarProps {
  status: string;
  compact?: boolean;
  showLabels?: boolean;
}

/** Cute lightweight inline SVG runner carrying a covered hot dish. */
export function RunningGenieIcon({ active }: { active: boolean }) {
  return (
    <div className={`relative select-none ${active ? 'tw-genie-run' : ''}`} aria-hidden="true">
      {active && (
        <span className="tw-steam-puff absolute -top-2 right-0.5 text-[10px] leading-none text-orange-400 font-bold">
          ~
        </span>
      )}
      <svg width="26" height="24" viewBox="0 0 26 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        {/* Hot dish cloche */}
        <path d="M16 9.5C16 7.567 17.567 6 19.5 6C21.433 6 23 7.567 23 9.5H16Z" fill="#f59e0b" stroke="#92400e" strokeWidth="1.2" />
        <circle cx="19.5" cy="5.2" r="1" fill="#d97706" />
        <rect x="14.5" y="9.5" width="10" height="2" rx="1" fill="#78350f" />
        {/* Genie head */}
        <circle cx="9.5" cy="6.5" r="4" fill="#38bdf8" stroke="#0369a1" strokeWidth="1.2" />
        {/* Little hair swirl */}
        <path d="M8.5 2.5C9.5 0.5 11.5 1 11 3" stroke="#0284c7" strokeWidth="1.3" strokeLinecap="round" />
        {/* Happy eye & smile */}
        <circle cx="10.8" cy="6" r="0.7" fill="#0f172a" />
        <path d="M9.6 8C10.3 8.5 11.1 8.4 11.6 7.8" stroke="#0f172a" strokeWidth="0.9" strokeLinecap="round" />
        {/* Orange Twiggy tee body */}
        <path d="M6.2 10.6C6.2 10.2 6.5 10 7 10H11.5C12.2 10 12.8 10.5 13 11.2L13.6 14.5C13.7 15.1 13.2 15.6 12.6 15.6H6.2C5.6 15.6 5.2 15 5.4 14.4L6.2 10.6Z" fill="#f97316" stroke="#c2410c" strokeWidth="1.1" />
        {/* Arm holding dish */}
        <path d="M12.2 12.1L15.4 10.9" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
        {/* Swirly genie tail trailing behind */}
        <path d="M7.5 15.6C6.2 17.8 3.2 18.6 1.5 20.2C4.2 20.8 7.8 20.2 10.4 17.4C11 16.8 11.4 16.2 11.7 15.6" fill="#0ea5e9" opacity="0.9" />
      </svg>
    </div>
  );
}

export function DeliveryProgressBar({ status, compact = false, showLabels = false }: DeliveryProgressBarProps) {
  const stepIdx = DELIVERY_STEPS.indexOf(status as (typeof DELIVERY_STEPS)[number]);
  const pct = STEP_PCT[status] ?? 20;
  const isDelivered = status === 'DELIVERED';
  const clampedIconPct = Math.min(Math.max(pct, 8), 94);

  return (
    <div className={compact ? 'w-full pt-1' : 'w-full pt-8'}>
      <div className="relative">
        {/* Running Genie gliding along the bar */}
        {!compact && (
          <div
            className="absolute -top-[27px] z-10 -translate-x-1/2 transition-[left] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ left: `${clampedIconPct}%` }}
          >
            <RunningGenieIcon active={!isDelivered} />
          </div>
        )}

        {/* Track + animated white & green shimmer progress fill */}
        <div
          className={`relative w-full overflow-hidden rounded-full bg-white border border-emerald-200/90 shadow-inner ${
            compact ? 'h-1.5' : 'h-2.5'
          }`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isDelivered ? 'bg-emerald-500' : 'tw-progress-shimmer'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Milestone dots */}
        {!compact && (
          <div className="mt-2 grid grid-cols-5 gap-1">
            {DELIVERY_STEPS.map((s, idx) => {
              const done = idx <= stepIdx;
              const current = idx === stepIdx;
              return (
                <div key={s} className="flex flex-col items-center gap-1">
                  <div
                    className={`h-3.5 w-3.5 rounded-full flex items-center justify-center transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      done
                        ? current && !isDelivered
                          ? 'bg-emerald-500 ring-2 ring-emerald-200 text-white'
                          : 'bg-emerald-500 text-white'
                        : 'bg-white border border-emerald-200 text-transparent'
                    }`}
                  >
                    {done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </div>
                  {showLabels && (
                    <span
                      className={`text-[9px] font-bold tracking-tight transition-colors duration-500 ${
                        done ? 'text-emerald-700' : 'text-emerald-600/50'
                      }`}
                    >
                      {STEP_LABELS[s]}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
