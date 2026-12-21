import { MapPin, RefreshCw, Receipt, X } from 'lucide-react';
import { OrderRecord } from '../types';
import { AnimatedModal } from './SkinnedControls';

const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

interface OrderDetailModalProps {
  order: OrderRecord;
  onClose: () => void;
  onReorder: (order: OrderRecord) => void;
}

export function OrderDetailModal({ order, onClose, onReorder }: OrderDetailModalProps) {
  const stepIdx = ORDER_STEPS.indexOf(order.status as (typeof ORDER_STEPS)[number]);
  const isCancelled = order.status === 'CANCELLED';

  return (
    <AnimatedModal onClose={onClose} maxWidth="max-w-md">
      {(requestClose) => (
        <div className="overflow-hidden rounded-3xl">
          <div className="bg-gradient-to-br from-orange-50 via-amber-50/70 to-white px-5 pt-5 pb-4 border-b border-orange-100/80 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-orange-600">
                <Receipt className="h-3.5 w-3.5" /> Order Details
              </div>
              <h2 className="text-lg font-black text-stone-900 mt-0.5 truncate">{order.restaurant_name}</h2>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <code className="text-[11px] font-mono text-stone-600 bg-white border border-stone-200 px-2 py-0.5 rounded-md">
                  {order.order_id}
                </code>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    isCancelled
                      ? 'bg-red-100 text-red-700'
                      : order.status === 'DELIVERED'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-orange-100 text-orange-700'
                  }`}
                >
                  {order.status.replace(/_/g, ' ')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="tw-press h-8 w-8 rounded-full bg-white border border-stone-200 hover:border-orange-300 flex items-center justify-center text-stone-500 hover:text-stone-900 cursor-pointer shrink-0"
              aria-label="Close order details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {/* Status Progress */}
            {!isCancelled && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-5 gap-1.5">
                  {ORDER_STEPS.map((s, idx) => (
                    <div
                      key={s}
                      className={`h-2 rounded-full transition-colors ${
                        idx <= stepIdx ? 'bg-emerald-500' : 'bg-stone-200'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex justify-between text-[9px] font-bold uppercase tracking-wider text-stone-400">
                  <span>Placed</span>
                  <span>Prep</span>
                  <span>On way</span>
                  <span>Delivered</span>
                </div>
              </div>
            )}

            {/* Delivery Address */}
            <div className="flex items-start gap-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-3">
              <MapPin className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-stone-400">Delivered To</div>
                <div className="text-xs font-medium text-stone-800 leading-snug mt-0.5">
                  {order.delivery_address}
                </div>
              </div>
            </div>

            {/* Items */}
            <div className="rounded-2xl border border-stone-200 overflow-hidden">
              <div className="px-3.5 py-2 bg-stone-50 border-b border-stone-200 text-[10px] font-extrabold uppercase tracking-wider text-stone-500">
                Items ({order.items.reduce((s, i) => s + i.quantity, 0)})
              </div>
              <div className="divide-y divide-stone-100 bg-white">
                {order.items.map((item) => (
                  <div key={`${item.dish_id}_${item.dish_name}`} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-stone-900 truncate">
                        {item.quantity}x {item.dish_name}
                      </div>
                      <div className="text-[11px] text-stone-500">₹{item.unit_price} each</div>
                    </div>
                    <span className="font-bold text-stone-900 shrink-0">₹{item.line_total}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Totals */}
            <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span>₹{order.subtotal}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Delivery fee</span>
                <span>₹{order.delivery_fee}</span>
              </div>
              <div className="flex justify-between text-sm font-black text-stone-900 pt-1.5 border-t border-stone-200">
                <span>Total Paid</span>
                <span>₹{order.total}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                requestClose();
                onReorder(order);
              }}
              className="tw-btn-primary w-full rounded-2xl py-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Reorder from {order.restaurant_name}
            </button>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
}
