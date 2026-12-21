import { useEffect, useState } from 'react';
import {
  Bike,
  Check,
  Clock,
  Headphones,
  MapPin,
  Phone,
  Receipt,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import { OrderRecord } from '../types';
import { DeliveryProgressBar } from './DeliveryProgressBar';
import { AnimatedModal } from './SkinnedControls';

const STATUS_HEADLINE: Record<string, string> = {
  PLACED: 'Order confirmed! Waiting for kitchen acceptance.',
  ACCEPTED: 'Kitchen accepted your order and is warming up.',
  PREPARING: 'Chefs are preparing your food fresh right now.',
  OUT_FOR_DELIVERY: 'Genie courier is zooming to your doorstep!',
  DELIVERED: 'Delivered! Hope you enjoyed your meal.',
  CANCELLED: 'This order was cancelled.',
};

const COURIERS = [
  { name: 'Ravi K.', rating: '4.9', vehicle: 'Electric Scooter', phone: '+91 98XXX 42108' },
  { name: 'Arjun M.', rating: '4.8', vehicle: 'Bike Courier', phone: '+91 97XXX 81542' },
  { name: 'Karthik S.', rating: '4.9', vehicle: 'E-Bike', phone: '+91 99XXX 60319' },
  { name: 'Neha R.', rating: '5.0', vehicle: 'Electric Scooter', phone: '+91 96XXX 27491' },
];

const RATING_TAGS = ['Hot & fresh', 'Fast delivery', 'Great packaging', 'Tasty!', 'Accurate items'];
const RATINGS_KEY = 'twiggy_order_ratings_v1';

interface SavedRating {
  stars: number;
  tags: string[];
  note: string;
}

function loadRatings(): Record<string, SavedRating> {
  try {
    return JSON.parse(localStorage.getItem(RATINGS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveRating(orderId: string, rating: SavedRating) {
  try {
    const all = loadRatings();
    all[orderId] = rating;
    localStorage.setItem(RATINGS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

function pickCourier(orderId: string) {
  let sum = 0;
  for (let i = 0; i < orderId.length; i++) sum += orderId.charCodeAt(i);
  return COURIERS[sum % COURIERS.length];
}

interface OrderDetailModalProps {
  order: OrderRecord;
  onClose: () => void;
  onReorder: (order: OrderRecord) => void;
  onOpenHelp?: (order: OrderRecord) => void;
}

export function OrderDetailModal({ order, onClose, onReorder, onOpenHelp }: OrderDetailModalProps) {
  const isCancelled = order.status === 'CANCELLED';
  const isDelivered = order.status === 'DELIVERED';
  const isOngoing = !isCancelled && !isDelivered;
  const courier = pickCourier(order.order_id);

  const [stars, setStars] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [ratingSaved, setRatingSaved] = useState(false);
  const [callToast, setCallToast] = useState(false);
  const [leaveAtDoor, setLeaveAtDoor] = useState(false);

  useEffect(() => {
    const existing = loadRatings()[order.order_id];
    if (existing) {
      setStars(existing.stars);
      setSelectedTags(existing.tags);
      setNote(existing.note);
      setRatingSaved(true);
    } else {
      setStars(0);
      setSelectedTags([]);
      setNote('');
      setRatingSaved(false);
    }
    setCallToast(false);
  }, [order.order_id]);

  const toggleTag = (tag: string) => {
    setRatingSaved(false);
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleSubmitRating = () => {
    if (stars <= 0) return;
    saveRating(order.order_id, { stars, tags: selectedTags, note: note.trim() });
    setRatingSaved(true);
  };

  return (
    <AnimatedModal onClose={onClose} maxWidth="max-w-md">
      {(requestClose) => (
        <div className="overflow-hidden rounded-3xl max-h-[88vh] flex flex-col">
          {/* Header */}
          <div className="shrink-0 bg-gradient-to-br from-orange-50 via-amber-50/70 to-white px-5 pt-5 pb-4 border-b border-orange-100/80 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-orange-600">
                <Receipt className="h-3.5 w-3.5" /> {isOngoing ? 'Live Delivery Tracker' : 'Order Details'}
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
                      : isDelivered
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-orange-100 text-orange-700'
                  }`}
                >
                  {order.status.replace(/_/g, ' ')}
                </span>
                {isOngoing && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    <Clock className="h-3 w-3" /> ETA ~{order.eta_minutes}m
                  </span>
                )}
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

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Live Animated Progress + Running Genie */}
            {!isCancelled && (
              <div className="rounded-2xl border border-orange-100 bg-gradient-to-b from-orange-50/50 to-white p-3.5 space-y-2">
                <p className="text-xs font-bold text-stone-800">
                  {STATUS_HEADLINE[order.status] || 'Tracking your order...'}
                </p>
                <DeliveryProgressBar status={order.status} showLabels />
              </div>
            )}

            {/* Demo Courier Card for Ongoing Orders */}
            {isOngoing && (
              <div className="rounded-2xl border border-stone-200 bg-white p-3 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-9 w-9 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                    <Bike className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                      <span className="truncate">{courier.name}</span>
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded-full">
                        <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" /> {courier.rating}
                      </span>
                    </div>
                    <div className="text-[10px] text-stone-500 truncate">
                      {courier.vehicle} · Demo partner · {courier.phone}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLeaveAtDoor((v) => !v)}
                    className={`tw-press text-[10px] font-bold px-2 py-1 rounded-lg border cursor-pointer ${
                      leaveAtDoor
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-stone-50 border-stone-200 text-stone-600 hover:border-orange-300'
                    }`}
                  >
                    {leaveAtDoor ? 'Door drop ON' : 'Leave at door'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCallToast(true);
                      setTimeout(() => setCallToast(false), 2400);
                    }}
                    className="tw-press h-7 w-7 rounded-lg border border-stone-200 bg-stone-50 hover:border-orange-300 hover:bg-orange-50 text-stone-700 flex items-center justify-center cursor-pointer"
                    aria-label="Call delivery partner (demo)"
                  >
                    <Phone className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
            {callToast && (
              <div className="text-[11px] font-semibold text-orange-800 bg-orange-50 border border-orange-200 rounded-xl px-3 py-1.5 animate-step-in">
                Demo fixture: masking number to call {courier.name}...
              </div>
            )}

            {/* Delivery Address */}
            <div className="flex items-start gap-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-3">
              <MapPin className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-stone-400">
                  {isOngoing ? 'Delivering To' : 'Delivered To'}
                </div>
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

            {/* Rate Order Fixture (available on delivered & ongoing orders) */}
            {!isCancelled && (
              <div className="rounded-2xl border border-stone-200 bg-white p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-600">
                    Rate this order
                  </span>
                  {ratingSaved && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      <Check className="h-3 w-3" /> Saved (demo)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setStars(n);
                        setRatingSaved(false);
                      }}
                      className="tw-press p-1 cursor-pointer"
                      aria-label={`Rate ${n} star${n === 1 ? '' : 's'}`}
                    >
                      <Star
                        className={`h-6 w-6 transition-colors ${
                          n <= stars
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-stone-300 hover:text-amber-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                {stars > 0 && (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {RATING_TAGS.map((tag) => {
                        const active = selectedTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(tag)}
                            className={`tw-press text-[10px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer ${
                              active
                                ? 'bg-orange-500 border-orange-500 text-white'
                                : 'bg-stone-50 border-stone-200 text-stone-600 hover:border-orange-300'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) => {
                        setNote(e.target.value);
                        setRatingSaved(false);
                      }}
                      placeholder="Quick note (optional)..."
                      className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-400"
                    />
                    <button
                      type="button"
                      onClick={handleSubmitRating}
                      className="tw-press w-full rounded-xl bg-stone-900 hover:bg-orange-500 text-white py-2 text-[11px] font-bold cursor-pointer"
                    >
                      {ratingSaved ? 'Rating submitted' : 'Submit rating'}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Action buttons */}
            <div className="flex items-center gap-2 pt-1">
              {onOpenHelp && (
                <button
                  type="button"
                  onClick={() => {
                    requestClose();
                    onOpenHelp(order);
                  }}
                  className="tw-press flex-1 rounded-2xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 py-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Headphones className="h-3.5 w-3.5" /> Help with order
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  requestClose();
                  onReorder(order);
                }}
                className="tw-btn-primary flex-1 rounded-2xl py-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reorder
              </button>
            </div>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
}
