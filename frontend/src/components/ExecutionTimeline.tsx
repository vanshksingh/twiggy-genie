import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { ActivityUpdate, ToolTraceItem } from '../types';
import { ThinkingStatus } from './ThinkingStatus';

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

function detectStepKind(item: ToolTraceItem): 'elicitation' | 'confirming' | 'retrying' | 'tool' {
  if (item.phase && item.phase !== 'tool') return item.phase;
  const errCode = (item.error_code || '').toUpperCase();
  const label = (item.label || '').toLowerCase();
  const res = item.result && typeof item.result === 'object' ? (item.result as Record<string, unknown>) : null;
  const resErr = typeof res?.error === 'string' ? res.error.toUpperCase() : '';
  const combinedErr = `${errCode} ${resErr}`;

  if (
    combinedErr.includes('ONBOARDING') ||
    combinedErr.includes('ELICITATION') ||
    Boolean(res?.onboarding_url) ||
    Boolean(res?.approval_url) ||
    label.includes('elicit') ||
    label.includes('onboarding')
  ) {
    return 'elicitation';
  }
  if (
    combinedErr.includes('HIGH_VALUE_RECONFIRM') ||
    combinedErr.includes('CONFIRMATION_REQUIRED') ||
    Boolean(res?.approval_required) ||
    label.includes('confirming') ||
    label.includes('awaiting confirmation')
  ) {
    return 'confirming';
  }
  if (label.includes('retry') || (item.attempt && item.attempt > 1)) {
    return 'retrying';
  }
  return 'tool';
}

function TraceStep({ item, index, isLast }: { item: ToolTraceItem; index: number; isLast: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const status = item.status || (item.is_error ? 'failed' : 'completed');
  const displayLabel = item.label || LABEL_FALLBACK[item.tool] || item.tool;
  const kind = detectStepKind(item);
  const isElicitation = kind === 'elicitation';
  const isConfirming = kind === 'confirming';
  const isRetrying = kind === 'retrying';

  const resObj = item.result && typeof item.result === 'object' ? (item.result as Record<string, unknown>) : null;
  const modeTag =
    item.elicitation_mode ||
    (resObj?.onboarding_url ? 'form' : resObj?.approval_url ? 'url' : undefined);

  const badgeText = isElicitation
    ? modeTag === 'form'
      ? 'Form elicitation'
      : modeTag === 'url'
        ? 'URL elicitation'
        : 'Elicitation'
    : isConfirming
      ? 'Confirming'
      : isRetrying
        ? item.attempt && item.attempt > 1
          ? `Retry #${item.attempt}`
          : 'Retrying'
        : status === 'running'
          ? 'Running'
          : status === 'failed'
            ? item.error_code || 'Failed'
            : 'Done';

  const badgeClass = isElicitation
    ? 'bg-amber-100 text-amber-800 border border-amber-200/80'
    : isConfirming
      ? 'bg-indigo-100 text-indigo-700 border border-indigo-200/80'
      : isRetrying
        ? 'bg-sky-100 text-sky-700 border border-sky-200/80'
        : status === 'running'
          ? 'bg-orange-200/70 text-orange-800'
          : status === 'failed'
            ? 'bg-red-100 text-red-700'
            : 'bg-emerald-100 text-emerald-700';

  const cardClass = isElicitation
    ? 'border-amber-200 bg-amber-50/70'
    : isConfirming
      ? 'border-indigo-200 bg-indigo-50/60'
      : isRetrying
        ? 'border-sky-200 bg-sky-50/60'
        : status === 'running'
          ? 'border-orange-300 bg-orange-50/70'
          : status === 'failed'
            ? 'border-red-200 bg-red-50/70'
            : 'border-stone-200 bg-white';

  return (
    <div className="relative flex gap-2.5 animate-step-in">
      {!isLast && <span className="absolute left-[11px] top-6 bottom-0 w-px bg-stone-200" aria-hidden="true" />}

      <div className="relative z-10 mt-0.5 shrink-0">
        {isElicitation ? (
          <div className="h-6 w-6 rounded-full bg-amber-100 border border-amber-300 flex items-center justify-center">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
          </div>
        ) : isConfirming ? (
          <div className="h-6 w-6 rounded-full bg-indigo-100 border border-indigo-300 flex items-center justify-center">
            <ClipboardCheck className="h-3.5 w-3.5 text-indigo-700" />
          </div>
        ) : isRetrying ? (
          <div className="h-6 w-6 rounded-full bg-sky-100 border border-sky-300 flex items-center justify-center">
            <RotateCcw className={`h-3.5 w-3.5 text-sky-700 ${status === 'running' ? 'animate-spin' : ''}`} />
          </div>
        ) : status === 'running' ? (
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

      <div className={`flex-1 min-w-0 mb-2 rounded-xl border transition-colors ${cardClass}`}>
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="w-full px-3 py-2 text-left flex items-start justify-between gap-2 cursor-pointer"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-stone-900">{displayLabel}</span>
              <code className="px-1.5 py-0.5 rounded bg-stone-100 border border-stone-200 text-[10px] font-mono text-stone-600">
                {item.step || index + 1}. {item.tool}
              </code>
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${badgeClass}`}>
                {badgeText}
              </span>
            </div>
            <p className="text-[11px] text-stone-600 mt-0.5 truncate">
              {status === 'running' ? 'Checking live data...' : item.summary}
            </p>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-stone-400 shrink-0 mt-0.5">
            {status !== 'running' && <span>{item.duration_ms}ms</span>}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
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
  elapsedMs?: number;
  streaming?: boolean;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function ExecutionTimeline({ activity, toolCalls, elapsedMs, streaming }: ExecutionTimelineProps) {
  const [traceOpen, setTraceOpen] = useState(false);
  const runningTool = [...toolCalls].reverse().find((t) => t.status === 'running');
  const hasRunning = Boolean(streaming || runningTool);
  const hasTools = toolCalls.length > 0;
  const toolMs = toolCalls.reduce((sum, t) => sum + (t.duration_ms || 0), 0);
  const displayMs = elapsedMs && elapsedMs > 0 ? elapsedMs : toolMs;

  if (!hasRunning && !hasTools && !activity) return null;

  return (
    <div className="w-full mb-1">
      {/* Compact ChatGPT-style clickable status line, centered with the 40px genie avatar */}
      <div className="min-h-10 flex items-center">
        <button
          type="button"
          onClick={() => hasTools && setTraceOpen((o) => !o)}
          className={`group inline-flex items-center gap-1.5 rounded-lg py-1.5 px-2 -ml-2 text-[13.5px] leading-none transition-colors ${
            hasTools ? 'cursor-pointer hover:bg-stone-100/90' : 'cursor-default'
          }`}
        >
          {hasRunning ? (
            <ThinkingStatus
              liveTool={runningTool?.tool}
              liveLabel={runningTool?.label ? `${runningTool.label}...` : activity?.title}
              hideIcon
            />
          ) : (
            <span className="font-semibold text-stone-500 group-hover:text-stone-800 transition-colors animate-status-push">
              {hasTools
                ? `Done in ${toolCalls.length} step${toolCalls.length === 1 ? '' : 's'}${displayMs > 0 ? ` · ${formatDuration(displayMs)}` : ''}`
                : `Answered directly${displayMs > 0 ? ` · ${formatDuration(displayMs)}` : ''}`}
            </span>
          )}
          {hasTools && (
            <ChevronRight
              className={`h-4 w-4 text-stone-400 group-hover:text-stone-700 shrink-0 transition-transform duration-200 ${
                traceOpen ? 'rotate-90' : ''
              }`}
            />
          )}
        </button>
      </div>

      {/* Collapsible vertical tool trace (smooth grid-row accordion) */}
      <div className="tw-accordion" data-open={traceOpen && hasTools}>
        <div>
          <div className="mt-1.5 pl-2.5 border-l-2 border-stone-200/90 space-y-0.5 pt-1 pb-1">
            {activity?.detail && (
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200/80 bg-stone-50/90 px-2.5 py-1.5 text-[11px] text-stone-600">
                <span>
                  <span className="font-semibold text-stone-800">Profile context:</span> {activity.detail}
                </span>
                {toolMs > 0 && (
                  <span className="text-[10px] font-mono text-stone-500">
                    MCP tools: {formatDuration(toolMs)}
                  </span>
                )}
              </div>
            )}
            {toolCalls.map((tc, i) => (
              <TraceStep key={tc.call_id || `${tc.tool}_${i}`} item={tc} index={i} isLast={i === toolCalls.length - 1} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
