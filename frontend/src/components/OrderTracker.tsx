import { useEffect } from 'react';
import { CheckCircle2, FastForward, XCircle } from 'lucide-react';
import { apiFetch, subscribeSSE } from '../api';
import { OrderRecord } from '../types';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

interface OrderTrackerProps {
  token: string;
  order: OrderRecord;
  onUpdate: (o: OrderRecord) => void;
}

export function OrderTracker({ token, order, onUpdate }: OrderTrackerProps) {
  useEffect(() => {
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;
    const ctrl = new AbortController();
    subscribeSSE(
      `/api/orders/${order.order_id}/events?interval_seconds=2&max_events=30`,
      token,
      (event, data) => {
        if (event === 'status') onUpdate(data as unknown as OrderRecord);
      },
      ctrl.signal,
    ).catch(() => undefined);
    return () => ctrl.abort();
  }, [order.order_id, order.status, token]);

  const currentIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);

  const advance = async () => {
    const updated = await apiFetch<OrderRecord>(`/api/orders/${order.order_id}/advance`, { method: 'POST' }, token);
    onUpdate(updated);
  };

  const cancel = async () => {
    const updated = await apiFetch<OrderRecord>(`/api/orders/${order.order_id}/cancel`, { method: 'POST' }, token);
    onUpdate(updated);
  };

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
      <div className="flex items-center justify-between mb-2">
        <div>
          <div className="text-xs font-bold text-stone-900">{order.restaurant_name}</div>
          <div className="text-[11px] text-stone-500">
            {order.order_id} · Rs.{order.total} · ETA {order.eta_minutes}m
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
            order.status === 'CANCELLED'
              ? 'bg-red-100 text-red-700'
              : order.status === 'DELIVERED'
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-orange-100 text-orange-700'
          }`}
        >
          {order.status.replace(/_/g, ' ')}
        </span>
      </div>

      {order.status !== 'CANCELLED' && (
        <div className="grid grid-cols-5 gap-1 my-3">
          {STEPS.map((s, idx) => (
            <div key={s} className="flex flex-col items-center gap-1">
              <div
                className={`h-1.5 w-full rounded-full transition-colors ${
                  idx <= currentIdx ? 'bg-emerald-500' : 'bg-stone-200'
                }`}
              />
              <span className="text-[9px] font-medium text-stone-500 text-center leading-tight">
                {s.replace('OUT_FOR_DELIVERY', 'ON WAY')}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 mt-2">
        {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
          <button
            onClick={advance}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-700"
          >
            <FastForward className="h-3 w-3" /> Advance
          </button>
        )}
        {order.can_cancel && (
          <button
            onClick={cancel}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 px-2.5 py-1 text-[11px] font-medium text-red-700"
          >
            <XCircle className="h-3 w-3" /> Cancel
          </button>
        )}
        {order.status === 'DELIVERED' && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Delivered
          </span>
        )}
      </div>
    </div>
  );
}
