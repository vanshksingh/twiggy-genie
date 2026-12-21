import { useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { ActivityUpdate, ToolTraceItem } from '../types';

const LABEL_FALLBACK: Record<string, string> = {
  search_restaurants: 'Searching restaurants',
  get_menu: 'Exploring the menu',
  add_to_cart: 'Adding to basket',
  view_cart: 'Checking your basket',
  preview_order: 'Preparing your order summary',
  place_order: 'Placing your order',
  track_order: 'Tracking your order',
  cancel_order: 'Cancelling your order',
};

function TraceStep({ item, index, isLast }: { item: ToolTraceItem; index: number; isLast: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const status = item.status || (item.is_error ? 'failed' : 'completed');
  const displayLabel = item.label || LABEL_FALLBACK[item.tool] || item.tool;

  return (
    <div className="relative flex gap-2.5 animate-step-in">
      {!isLast && <span className="absolute left-[11px] top-6 bottom-0 w-px bg-stone-200" aria-hidden="true" />}

      <div className="relative z-10 mt-0.5 shrink-0">
        {status === 'running' ? (
          <div className="h-6 w-6 rounded-full bg-orange-100 border border-orange-300 flex items-center justify-center">
            <Loader2 className="h-3.5 w-3.5 text-orange-600 animate-spin" />
          </div>
        ) : status === 'failed' ? (
          <div className="h-6 w-6 rounded-full bg-red-100 border border-red-300 flex items-center justify-center">
            <AlertCircle className="h-3.5 w-3.5 text-red-600" />
          </div>
        ) : (
          <div className="h-6 w-6 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          </div>
        )}
      </div>

      <div
        className={`flex-1 min-w-0 mb-2 rounded-xl border transition-all ${
          status === 'running'
            ? 'border-orange-300 bg-orange-50/70'
            : status === 'failed'
              ? 'border-red-200 bg-red-50/70'
              : 'border-stone-200 bg-white'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="w-full px-3 py-2 text-left flex items-start justify-between gap-2"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-stone-900">{displayLabel}</span>
              <code className="px-1.5 py-0.5 rounded bg-stone-100 border border-stone-200 text-[10px] font-mono text-stone-600">
                {item.step || index + 1}. {item.tool}
              </code>
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                  status === 'running'
                    ? 'bg-orange-200/70 text-orange-800'
                    : status === 'failed'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {status === 'running' ? 'Running' : status === 'failed' ? item.error_code || 'Failed' : 'Done'}
              </span>
            </div>
            <p className="text-[11px] text-stone-600 mt-0.5 truncate">
              {status === 'running' ? 'Checking live data...' : item.summary}
            </p>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-stone-400 shrink-0 mt-0.5">
            {status !== 'running' && <span>{item.duration_ms}ms</span>}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </div>
        </button>

        <div className="tw-accordion" data-open={expanded}>
          <div>
            <div className="px-3 py-2 border-t border-stone-200/80 bg-stone-50/70 space-y-2 rounded-b-xl">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                  Arguments
                </div>
                <pre className="rounded-lg border border-stone-200 bg-white p-2 text-[10px] text-stone-700 overflow-x-auto">
                  {JSON.stringify(item.args, null, 2)}
                </pre>
              </div>
              {status !== 'running' && (
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                    Raw result
                  </div>
                  <pre className="rounded-lg border border-stone-200 bg-white p-2 text-[10px] text-stone-600 max-h-40 overflow-auto">
                    {JSON.stringify(item.result, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ExecutionTimelineProps {
  activity?: ActivityUpdate | null;
  toolCalls: ToolTraceItem[];
  streaming?: boolean;
}

export function ExecutionTimeline({ activity, toolCalls, streaming }: ExecutionTimelineProps) {
  const [traceOpen, setTraceOpen] = useState(false);
  const runningTool = [...toolCalls].reverse().find((t) => t.status === 'running');
  const hasRunning = Boolean(streaming || runningTool);
  const showPanel = hasRunning || traceOpen;

  if (!activity && toolCalls.length === 0) return null;

  const liveHeadline = runningTool
    ? `${runningTool.label || LABEL_FALLBACK[runningTool.tool] || runningTool.tool}...`
    : activity?.title
      ? activity.title
      : 'Genie is working...';

  return (
    <div className="w-full max-w-[92%] mb-2 rounded-2xl border border-stone-200 bg-white shadow-xs overflow-hidden animate-step-in">
      <button
        type="button"
        onClick={() => setTraceOpen((o) => !o)}
        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left transition cursor-pointer ${
          hasRunning ? 'bg-gradient-to-r from-orange-50 via-amber-50/70 to-orange-50' : 'bg-stone-50/80 hover:bg-stone-100/80'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/genie-lamp.png"
            alt="Genie lamp"
            className={`h-7 w-7 object-contain shrink-0 ${hasRunning ? 'animate-lamp-sway' : 'opacity-85'}`}
          />
          <div className="min-w-0">
            <div
              key={hasRunning ? liveHeadline : `done_${toolCalls.length}`}
              className="text-[13px] font-bold text-stone-900 truncate animate-step-in"
            >
              {hasRunning
                ? liveHeadline
                : toolCalls.length === 0
                  ? 'Answered directly'
                  : `Trace · ${toolCalls.length} step${toolCalls.length === 1 ? '' : 's'}`}
            </div>
            {activity && (
              <div className="text-[11px] text-stone-500 truncate">
                {runningTool ? runningTool.summary || activity.detail : activity.detail}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
            {hasRunning ? 'Live' : showPanel ? 'Hide' : 'Trace'}
          </span>
          {showPanel ? <ChevronUp className="h-3.5 w-3.5 text-stone-400" /> : <ChevronDown className="h-3.5 w-3.5 text-stone-400" />}
        </div>
      </button>

      <div className="tw-accordion" data-open={showPanel && toolCalls.length > 0}>
        <div>
          <div className="px-3.5 pt-3 pb-1 border-t border-stone-100">
            {toolCalls.map((tc, i) => (
              <TraceStep key={tc.call_id || `${tc.tool}_${i}`} item={tc} index={i} isLast={i === toolCalls.length - 1} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
