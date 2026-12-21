import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Flame, MapPin, Minus, Plus, ShieldAlert, ShieldCheck, Star, Store } from 'lucide-react';
import { CardBundle, DishCard, OrderPreview, RestaurantCard } from '../types';
import { SkinnedToggle } from './SkinnedControls';
import { SlideToOrder } from './SlideToOrder';

function FadedCarousel({ children }: { children: React.ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateFades = () => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateFades();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateFades);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);

  const scrollByPage = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(220, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  return (
    <div className="relative -mx-1">
      <div
        ref={scrollerRef}
        onScroll={updateFades}
        className="flex gap-2.5 overflow-x-auto px-1 pt-1.5 pb-3 snap-x snap-mandatory scroll-smooth"
      >
        {children}
      </div>

      {/* Left fade + Netflix-style arrow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 bottom-2 left-0 w-12 bg-gradient-to-r from-stone-50 via-stone-50/85 to-transparent transition-opacity duration-200 ease-out ${canLeft ? 'opacity-100' : 'opacity-0'
          }`}
      />
      <div className="pointer-events-none absolute top-0 bottom-2 left-2 z-10 flex items-center">
        <button
          type="button"
          onClick={() => scrollByPage(-1)}
          aria-label="Scroll left"
          tabIndex={canLeft ? 0 : -1}
          style={{ willChange: 'transform, opacity' }}
          className={`h-9 w-9 rounded-full bg-white/95 backdrop-blur-md border border-stone-200/90 hover:border-orange-400 hover:bg-orange-50 text-stone-700 hover:text-orange-600 shadow-md flex items-center justify-center cursor-pointer transition-[opacity,transform,background-color,border-color,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 ${canLeft ? 'opacity-95 scale-100 pointer-events-auto' : 'opacity-0 scale-75 pointer-events-none'
            }`}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      </div>

      {/* Right fade + Netflix-style arrow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 bottom-2 right-0 w-14 bg-gradient-to-l from-stone-50 via-stone-50/85 to-transparent transition-opacity duration-200 ease-out ${canRight ? 'opacity-100' : 'opacity-0'
          }`}
      />
      <div className="pointer-events-none absolute top-0 bottom-2 right-2 z-10 flex items-center">
        <button
          type="button"
          onClick={() => scrollByPage(1)}
          aria-label="Scroll right"
          tabIndex={canRight ? 0 : -1}
          style={{ willChange: 'transform, opacity' }}
          className={`h-9 w-9 rounded-full bg-white/95 backdrop-blur-md border border-stone-200/90 hover:border-orange-400 hover:bg-orange-50 text-stone-700 hover:text-orange-600 shadow-md flex items-center justify-center cursor-pointer transition-[opacity,transform,background-color,border-color,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 ${canRight ? 'opacity-95 scale-100 pointer-events-auto' : 'opacity-0 scale-75 pointer-events-none'
            }`}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

interface CardCarouselsProps {
  cards: CardBundle;
  cartQuantities?: Record<string, number>;
  isLatestPreview?: boolean;
  onExploreRestaurant: (r: RestaurantCard) => void;
  onQuickAddDish: (d: DishCard) => void;
  onUpdateDishQty?: (d: DishCard, nextQty: number) => void;
  onUpdatePreviewQty?: (dishId: string, nextQty: number) => void;
  onConfirmPreview: (preview: OrderPreview, confirmHighValue: boolean) => void;
}

function VegDot({ vegType, jain }: { vegType: string; jain?: boolean }) {
  const isNonVeg = vegType === 'nonveg';
  const isEgg = vegType === 'egg';
  const color = isNonVeg
    ? 'border-red-600 bg-red-600'
    : isEgg
      ? 'border-amber-500 bg-amber-500'
      : 'border-emerald-600 bg-emerald-600';
  const labelColor = isNonVeg
    ? 'text-red-700'
    : isEgg
      ? 'text-amber-700'
      : 'text-emerald-700';
  const labelText = isNonVeg ? 'Non-Veg' : isEgg ? 'Egg' : 'Veg';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-3.5 w-3.5 rounded-xs border flex items-center justify-center shrink-0 ${color.split(' ')[0]}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${color.split(' ')[1]}`} />
      </span>
      <span className={`text-[10px] font-bold ${labelColor}`}>{labelText}</span>
      {jain && (
        <span className="text-[9px] font-bold px-1 rounded bg-sky-50 text-sky-700 border border-sky-200">
          JAIN
        </span>
      )}
    </span>
  );
}

export function CardCarousels({
  cards,
  cartQuantities,
  isLatestPreview = true,
  onExploreRestaurant,
  onQuickAddDish,
  onUpdateDishQty,
  onUpdatePreviewQty,
  onConfirmPreview,
}: CardCarouselsProps) {
  const [hvChecked, setHvChecked] = useState(false);

  return (
    <div className="w-full space-y-2.5 mt-2 animate-carousel-pop">
      {/* Restaurant Carousel */}
      {cards.restaurants && cards.restaurants.length > 0 && (
        <FadedCarousel>
          {cards.restaurants.map((r, idx) => (
            <div
              key={r.id}
              style={{ animationDelay: `${Math.min(idx * 55, 360)}ms` }}
              className="tw-card-hover animate-carousel-pop snap-start shrink-0 w-56 rounded-2xl border border-stone-200/90 bg-white p-3.5 shadow-xs hover:border-orange-300 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-900 truncate">{r.name}</div>
                    <div className="text-[11px] text-stone-500 truncate">{r.cuisine}</div>
                  </div>
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                    <Star className="h-2.5 w-2.5 fill-emerald-600 text-emerald-600" /> {r.rating}
                  </span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                  {typeof r.min_dish_price === 'number' ? (
                    <span className="font-extrabold text-stone-900 text-[13px]">From ₹{r.min_dish_price}</span>
                  ) : (
                    <span />
                  )}
                  <span className="inline-flex items-center gap-1 font-semibold text-stone-600 shrink-0">
                    <Clock className="h-3.5 w-3.5 text-orange-500" /> {r.eta_minutes}m
                  </span>
                </div>
                {!r.is_open && (
                  <span className="mt-1.5 inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-50 text-red-600">
                    Closed
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onExploreRestaurant(r)}
                className="tw-press mt-3 w-full inline-flex items-center justify-center gap-1 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-500 hover:border-orange-500 hover:text-white text-orange-700 py-1.5 text-[11px] font-bold cursor-pointer"
              >
                <Store className="h-3 w-3" /> Browse Menu
              </button>
            </div>
          ))}
        </FadedCarousel>
      )}

      {/* Dish Carousel */}
      {cards.dishes && cards.dishes.length > 0 && (
        <FadedCarousel>
          {cards.dishes.map((d, idx) => {
            const qty = cartQuantities?.[d.id] || 0;
            return (
              <div
                key={d.id}
                style={{ animationDelay: `${Math.min(idx * 55, 360)}ms` }}
                className={`tw-card-hover animate-carousel-pop snap-start shrink-0 w-52 rounded-2xl border bg-white p-3.5 shadow-xs hover:border-orange-300 flex flex-col justify-between ${
                  qty > 0 ? 'border-orange-300 ring-1 ring-orange-200/70' : 'border-stone-200/90'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <VegDot vegType={d.veg_type} jain={d.jain_friendly} />
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-stone-600">
                      <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" /> {d.rating}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-stone-900 line-clamp-2 leading-snug">{d.name}</div>
                  {d.restaurant_name && (
                    <div className="text-[10px] text-stone-500 truncate mt-0.5">{d.restaurant_name}</div>
                  )}
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <span className="font-extrabold text-stone-900 text-sm">₹{d.price}</span>
                    <span className="inline-flex items-center gap-0.5 text-orange-600 font-medium" title={`Spice ${d.spice_level}/5`}>
                      {Array.from({ length: Math.min(Math.max(d.spice_level, 0), 3) }).map((_, i) => (
                        <Flame key={i} className="h-3 w-3 fill-orange-500 text-orange-500" />
                      ))}
                    </span>
                  </div>
                </div>
                {qty > 0 && onUpdateDishQty ? (
                  <div className="mt-2.5 w-full inline-flex items-center justify-between rounded-xl bg-orange-50 border border-orange-300 text-orange-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => onUpdateDishQty(d, qty - 1)}
                      aria-label={`Remove one ${d.name}`}
                      className="tw-press px-3 py-1.5 hover:bg-orange-100 cursor-pointer flex items-center justify-center"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="text-xs font-extrabold tabular-nums text-orange-900">{qty}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateDishQty(d, qty + 1)}
                      aria-label={`Add one more ${d.name}`}
                      className="tw-press px-3 py-1.5 hover:bg-orange-100 cursor-pointer flex items-center justify-center"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onQuickAddDish(d)}
                    className="tw-press mt-2.5 w-full inline-flex items-center justify-center gap-1 rounded-xl bg-stone-900 hover:bg-orange-500 text-white py-1.5 text-[11px] font-bold cursor-pointer"
                  >
                    <Plus className="h-3 w-3" /> Add
                  </button>
                )}
              </div>
            );
          })}
        </FadedCarousel>
      )}

      {/* Single-Step Inline Preview Confirmation Card (full span, cafe-grouped itemized receipt) */}
      {cards.preview && (() => {
        const p = cards.preview;
        const byRestaurant = p.items.reduce<Record<string, typeof p.items>>((acc, item) => {
          const key = item.restaurant_name || p.restaurant_name;
          if (!acc[key]) acc[key] = [];
          acc[key].push(item);
          return acc;
        }, {});
        const restaurantEntries = Object.entries(byRestaurant);

        return (
          <div className="w-full rounded-3xl border border-stone-200/90 bg-white shadow-lg shadow-stone-200/60 overflow-hidden animate-carousel-pop">
            {/* Top checkout header: status on left, ETA pill on right */}
            <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-stone-100">
              <div className="flex items-center gap-2 min-w-0">
                <div className="h-7 w-7 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-black text-stone-900 leading-tight">Checkout</div>
                  <div className="text-[10px] font-semibold text-stone-500 leading-tight">
                    {p.items.reduce((s, i) => s + i.quantity, 0)} item{p.items.reduce((s, i) => s + i.quantity, 0) === 1 ? '' : 's'} ready
                  </div>
                </div>
                {restaurantEntries.length > 1 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                    {restaurantEntries.length} locations
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-stone-700 shrink-0">
                <Clock className="h-3.5 w-3.5 text-emerald-600" /> ~{p.eta_minutes}m
              </span>
            </div>

            {/* Rounded restaurant & delivery destination sections */}
            <div className="p-3 space-y-2.5 bg-stone-50/60">
              {restaurantEntries.map(([rName, items]) => {
                const rSub = items.reduce((sum, it) => sum + it.line_total, 0);
                return (
                  <div key={rName} className="rounded-2xl border border-stone-200/80 bg-white overflow-hidden shadow-xs">
                    <div className="px-3.5 py-2 bg-stone-50/90 border-b border-stone-100 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-stone-900 truncate">
                        <Store className="h-3.5 w-3.5 text-orange-500 shrink-0" /> {rName}
                      </span>
                      <div className="flex items-center gap-2 min-w-0 shrink-0">
                        {restaurantEntries.length > 1 && (
                          <span className="text-[10px] font-bold text-stone-600 shrink-0">₹{rSub}</span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-stone-500 truncate max-w-[160px] sm:max-w-[230px]">
                          <MapPin className="h-3 w-3 text-stone-400 shrink-0" />
                          <span className="truncate">{p.delivery_address}</span>
                        </span>
                      </div>
                    </div>
                    <div className="divide-y divide-stone-100/80 px-3.5">
                      {items.map((item) => (
                        <div
                          key={`${item.dish_id}_${item.restaurant_id}`}
                          className="py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <VegDot vegType={item.veg_type} jain={item.jain_friendly} />
                              <span className="text-[13px] font-bold text-stone-900 truncate">{item.dish_name}</span>
                            </div>
                            <div className="text-[11px] text-stone-400 mt-0.5 pl-0.5">₹{item.unit_price} each</div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            {onUpdatePreviewQty ? (
                              <div className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => onUpdatePreviewQty(item.dish_id, item.quantity - 1)}
                                  aria-label={`Decrease quantity of ${item.dish_name}`}
                                  className="tw-press px-2 py-1 hover:bg-emerald-50 text-stone-600 hover:text-emerald-700 cursor-pointer"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="min-w-5 text-center text-[11px] font-extrabold tabular-nums text-stone-900">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdatePreviewQty(item.dish_id, item.quantity + 1)}
                                  aria-label={`Increase quantity of ${item.dish_name}`}
                                  className="tw-press px-2 py-1 hover:bg-emerald-50 text-stone-600 hover:text-emerald-700 cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] font-semibold text-stone-500">×{item.quantity}</span>
                            )}
                            <span className="text-[13px] font-extrabold text-stone-900 w-14 text-right tabular-nums">
                              ₹{item.line_total}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}

              {p.requires_high_value_confirm && (
                <SkinnedToggle
                  checked={hvChecked}
                  onChange={setHvChecked}
                  tone="amber"
                  icon={<ShieldAlert className="h-4 w-4 text-amber-600" />}
                  label={`Confirm high-value order (₹${p.total})`}
                  sublabel="Total exceeds ₹2,000. Flip to unlock Slide to Order."
                />
              )}

              {/* Rounded bill summary pill */}
              <div className="rounded-2xl border border-stone-200/80 bg-white px-3.5 py-2.5 space-y-1.5 text-xs shadow-xs">
                {p.delivery_fee > 0 && (
                  <div className="flex items-center justify-between text-stone-500">
                    <span>Items</span>
                    <span className="font-semibold text-stone-700 tabular-nums">₹{p.subtotal}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-stone-500">
                  <span>Delivery fee</span>
                  {p.delivery_fee > 0 ? (
                    <span className="font-semibold text-stone-700 tabular-nums">₹{p.delivery_fee}</span>
                  ) : (
                    <span className="font-extrabold text-emerald-600 tracking-wide">FREE</span>
                  )}
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                  <span className="text-[13px] font-extrabold text-stone-900">To Pay</span>
                  <span className="text-base font-black text-stone-900 tabular-nums">₹{p.total}</span>
                </div>
              </div>

              <div className="pt-0.5 space-y-2">
                <SlideToOrder
                  key={`${p.confirmation_id}_${p.total}`}
                  label={`Slide to order · ₹${p.total}`}
                  muted={!isLatestPreview}
                  disabled={p.requires_high_value_confirm && !hvChecked}
                  onComplete={() => onConfirmPreview(p, hvChecked)}
                />
                {p.approval_url && (
                  <a
                    href={p.approval_url}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-center text-[11px] font-bold text-stone-500 hover:text-orange-600 underline underline-offset-2"
                  >
                    Open approval page instead
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
