import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  EyeOff,
  Lock,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Unlock,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, subscribeSSE } from '../api';
import { getSavedPaymentMethod, PAYMENT_METHODS, PaymentMethodId, setSavedPaymentMethod } from '../payment';
import { Cart, GroupView, OrderPreview, UserProfile } from '../types';
import { AnimatedDrawer, SkinnedToggle } from './SkinnedControls';
import { GroupDishPicker } from './GroupDishPicker';

interface CartGroupDrawerProps {
  token: string;
  user: UserProfile;
  cart: Cart | null;
  preview: OrderPreview | null;
  initialTab?: 'cart' | 'group';
  initialJoinCode?: string;
  onClose: () => void;
  onUpdateQty: (dishId: string, qty: number) => void;
  onPreview: () => void;
  onPlaceOrder: (hvConfirm: boolean) => void;
  onOrderPlaced: () => void;
  cartError: string;
}

export function CartGroupDrawer({
  token,
  user,
  cart,
  preview,
  initialTab = 'cart',
  initialJoinCode = '',
  onClose,
  onUpdateQty,
  onPreview,
  onPlaceOrder,
  onOrderPlaced,
  cartError,
}: CartGroupDrawerProps) {
  const [tab, setTab] = useState<'cart' | 'group'>(initialTab);
  const [hvChecked, setHvChecked] = useState(false);
  const [groupHvChecked, setGroupHvChecked] = useState(false);
  const [payMethod, setPayMethod] = useState<PaymentMethodId>(() => getSavedPaymentMethod());

  // Group Order state
  const [group, setGroup] = useState<GroupView | null>(null);
  const [title, setTitle] = useState('Team Lunch');
  const [hidePrices, setHidePrices] = useState(false);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [groupError, setGroupError] = useState('');
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialJoinCode) setJoinCode(initialJoinCode);
  }, [initialJoinCode]);

  useEffect(() => {
    if (!group) return;
    const ctrl = new AbortController();
    subscribeSSE(
      `/api/groups/${group.invite_code}/events?interval_seconds=1.5&max_events=40`,
      token,
      (event, data) => {
        if (event === 'basket') setGroup(data as unknown as GroupView);
      },
      ctrl.signal,
    ).catch(() => undefined);
    return () => ctrl.abort();
  }, [group?.invite_code, token]);

  const runGroup = async (fn: () => Promise<GroupView | void>) => {
    setGroupError('');
    try {
      const res = await fn();
      if (res) setGroup(res);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const isHost = group?.host_user_id === user.id;

  // Group basket items cleanly BY PARTICIPANT
  const groupedItems = (group?.items || []).reduce<Record<string, GroupView['items']>>((acc, item) => {
    const k = item.user_id;
    if (!acc[k]) acc[k] = [];
    acc[k].push(item);
    return acc;
  }, {});

  return (
    <AnimatedDrawer onClose={onClose}>
      {(requestClose) => (
        <>
        {/* Drawer header */}
        <div className="px-4 py-3.5 bg-gradient-to-r from-orange-50/80 via-white to-white border-b border-stone-200/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <h2 className="text-base font-black text-stone-900">Basket & Group Order</h2>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="tw-press h-8 w-8 rounded-full bg-white border border-stone-200 hover:border-orange-300 flex items-center justify-center text-stone-500 hover:text-stone-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200">
            <button
              type="button"
              onClick={() => setTab('cart')}
              className={`py-1.5 rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 ${
                tab === 'cart' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" /> Your Cart ({cart?.item_count || 0})
            </button>
            <button
              type="button"
              onClick={() => setTab('group')}
              className={`py-1.5 rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 ${
                tab === 'group' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Users className="h-3.5 w-3.5" /> Group Order
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'cart' ? (
            !cart || cart.items.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-10">
                <img src="/assets/genie-biryani.png" alt="Empty basket" className="h-28 w-28 object-contain animate-float" />
                <p className="text-sm font-semibold text-stone-800 mt-2">Your basket is empty</p>
                <p className="text-xs text-stone-500 mt-1">Ask Genie for cravings or start a Group Order with friends!</p>
              </div>
            ) : (
              <>
                <div className="text-xs font-bold text-orange-600">{cart.restaurant_name}</div>
                <div className="space-y-2">
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-stone-900 truncate">{item.dish_name}</div>
                        <div className="text-[11px] text-stone-500">₹{item.unit_price} · {item.veg_type}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)} className="p-1 rounded border border-stone-300 bg-white hover:bg-stone-100">
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="text-xs font-bold w-5 text-center">{item.quantity}</span>
                        <button onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)} className="p-1 rounded border border-stone-300 bg-white hover:bg-stone-100">
                          <Plus className="h-3 w-3" />
                        </button>
                        <button onClick={() => onUpdateQty(item.dish_id, 0)} className="p-1 rounded border border-red-200 bg-red-50 text-red-600 ml-0.5">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs space-y-1">
                  <div className="flex justify-between text-stone-600"><span>Subtotal</span><span>₹{cart.subtotal}</span></div>
                  <div className="flex justify-between text-stone-600"><span>Delivery fee</span><span>₹{cart.delivery_fee}</span></div>
                  <div className="flex justify-between font-bold text-stone-900 text-sm pt-1.5 border-t border-stone-200">
                    <span>Total</span><span>₹{cart.total}</span>
                  </div>
                  {cart.eta_minutes && <div className="text-[11px] font-medium text-emerald-700">Estimated arrival ~{cart.eta_minutes} mins</div>}
                </div>

                {!preview ? (
                  <button
                    onClick={onPreview}
                    className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 py-2.5 text-sm font-bold text-white shadow-sm transition"
                  >
                    Review & Order
                  </button>
                ) : (
                  <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                      <ShieldCheck className="h-4 w-4" /> Ready to Confirm
                    </div>
                    <div className="text-[11px] text-stone-700">
                      ID: <code className="font-semibold text-emerald-800">{preview.confirmation_id}</code><br />
                      Deliver to: {preview.delivery_address}
                    </div>
                    {preview.requires_high_value_confirm && (
                      <SkinnedToggle
                        checked={hvChecked}
                        onChange={setHvChecked}
                        tone="amber"
                        icon={<ShieldAlert className="h-4 w-4 text-amber-600" />}
                        label={`Confirm high-value order (₹${preview.total})`}
                        sublabel="Total exceeds ₹2,000. Flip to explicitly re-confirm."
                      />
                    )}
                    {preview.approval_url && (
                      <a href={preview.approval_url} target="_blank" rel="noreferrer" className="block text-[11px] font-semibold text-orange-700 underline">
                        Open human approval page
                      </a>
                    )}
                    <div className="rounded-xl border border-stone-200 bg-white p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-stone-500">
                        <span className="inline-flex items-center gap-1"><CreditCard className="h-3 w-3 text-orange-500" /> Payment</span>
                        <span className="text-amber-700">Demo</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {PAYMENT_METHODS.map((pm) => {
                          const active = payMethod === pm.id;
                          return (
                            <button
                              key={pm.id}
                              type="button"
                              onClick={() => {
                                setPayMethod(pm.id);
                                setSavedPaymentMethod(pm.id);
                              }}
                              className={`tw-press rounded-lg border px-1.5 py-1.5 text-[10px] font-bold cursor-pointer truncate ${
                                active
                                  ? 'border-orange-400 bg-orange-50 text-orange-800'
                                  : 'border-stone-200 bg-stone-50 text-stone-600'
                              }`}
                            >
                              {pm.label.replace(' (Demo)', '')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      onClick={() => onPlaceOrder(hvChecked)}
                      disabled={preview.requires_high_value_confirm && !hvChecked}
                      className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 py-2.5 text-xs font-bold text-white"
                    >
                      Confirm & Place Order (₹{preview.total})
                    </button>
                  </div>
                )}
                {cartError && <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">{cartError}</p>}
              </>
            )
          ) : !group ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-50 to-orange-50/30 p-4 space-y-3 animate-step-in">
                <div className="text-sm font-black text-stone-900">Start a Group Order</div>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="tw-input px-3 py-2.5 text-sm font-medium"
                  placeholder="Group title"
                />
                <SkinnedToggle
                  checked={hidePrices}
                  onChange={setHidePrices}
                  tone="amber"
                  icon={<EyeOff className="h-4 w-4 text-amber-600" />}
                  label="Host Mode"
                  sublabel="Off by default. When on, only host sees prices (hidden from guests at the API level)."
                />
                <button
                  onClick={() =>
                    runGroup(() =>
                      apiFetch<GroupView>(
                        '/api/groups',
                        { method: 'POST', body: JSON.stringify({ title, hide_prices: hidePrices, ttl_minutes: 120 }) },
                        token,
                      ),
                    )
                  }
                  className="tw-btn-primary w-full rounded-xl py-2.5 text-sm font-extrabold cursor-pointer"
                >
                  Create Group Order
                </button>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-stone-50/80 p-4 space-y-3 animate-step-in">
                <div className="text-sm font-black text-stone-900">Join with invite code</div>
                <div className="flex gap-2">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    className="tw-input flex-1 px-3 py-2 text-sm uppercase font-semibold"
                    placeholder="GRP-XXXXXX"
                  />
                  <button
                    onClick={() =>
                      runGroup(() =>
                        apiFetch<GroupView>(`/api/groups/${joinCode.trim().toUpperCase()}/join`, { method: 'POST' }, token),
                      )
                    }
                    className="tw-press rounded-xl bg-stone-900 hover:bg-orange-500 px-4 py-2 text-sm font-bold text-white cursor-pointer"
                  >
                    Join
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-50 to-orange-50/30 p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-black text-stone-900 flex flex-wrap items-center gap-1.5">
                      {group.title}
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-bold">{group.status}</span>
                      {(group.hide_prices || group.view_mode === 'participant_no_money') && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 inline-flex items-center gap-1 font-bold">
                          <EyeOff className="h-2.5 w-2.5" /> Host Mode
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stone-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span>Code:</span>
                      <code className="text-[11px] text-emerald-700 font-bold break-all bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                        {group.invite_code}
                      </code>
                      {group.restaurant_name && <span className="font-semibold text-stone-700">· {group.restaurant_name}</span>}
                    </div>
                  </div>
                </div>

                {/* Share link + code buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const shareUrl = `${window.location.origin}/?group=${group.invite_code}`;
                      await navigator.clipboard.writeText(shareUrl);
                      setCopiedKey('link');
                      setTimeout(() => setCopiedKey(null), 1600);
                    }}
                    className={`tw-press inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                      copiedKey === 'link'
                        ? 'bg-emerald-500 text-white'
                        : 'bg-stone-900 hover:bg-orange-500 text-white'
                    }`}
                  >
                    {copiedKey === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'link' ? 'Link Copied' : 'Copy Invite Link'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(group.invite_code);
                      setCopiedKey('code');
                      setTimeout(() => setCopiedKey(null), 1600);
                    }}
                    className={`tw-press inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                      copiedKey === 'code'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-stone-200 bg-white hover:border-orange-300 text-stone-800'
                    }`}
                  >
                    {copiedKey === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'code' ? 'Code Copied' : 'Copy Code'}
                  </button>
                </div>

                {/* Live Host Toggle for Hidden Prices / No Money Mode */}
                {isHost && group.status !== 'ORDERED' && group.status !== 'REVOKED' && (
                  <SkinnedToggle
                    checked={Boolean(group.hide_prices)}
                    onChange={(next) =>
                      runGroup(() =>
                        apiFetch<GroupView>(
                          `/api/groups/${group.invite_code}`,
                          { method: 'PATCH', body: JSON.stringify({ hide_prices: next }) },
                          token,
                        ),
                      )
                    }
                    tone="amber"
                    icon={<EyeOff className="h-4 w-4 text-amber-600" />}
                    label="Host Mode (hide prices from guests)"
                    sublabel="Strips all price and total fields from participant views."
                  />
                )}
              </div>

              <GroupDishPicker
                token={token}
                user={user}
                lockedRestaurantId={group.restaurant_id}
                lockedRestaurantName={group.restaurant_name}
                hidePrices={group.view_mode === 'participant_no_money' || (Boolean(group.hide_prices) && !isHost)}
                disabled={group.status !== 'OPEN'}
                onAddDish={async (selectedDishId) => {
                  await runGroup(() =>
                    apiFetch<GroupView>(
                      `/api/groups/${group.invite_code}/items`,
                      { method: 'POST', body: JSON.stringify({ dish_id: selectedDishId, quantity: 1 }) },
                      token,
                    ),
                  );
                }}
              />

              {/* Items GROUPED BY PARTICIPANT */}
              {Object.keys(groupedItems).length === 0 ? (
                <p className="text-xs text-stone-500 text-center py-6">No items added yet. Share the code to build the basket!</p>
              ) : (
                <div className="space-y-3">
                  {Object.entries(groupedItems).map(([uid, items]) => {
                    const pSummary = group.participants.find((p) => p.user_id === uid);
                    const isMe = uid === user.id;
                    return (
                      <div key={uid} className="rounded-xl border border-stone-200 bg-stone-50 overflow-hidden">
                        <div className="px-3 py-2 bg-stone-100/80 border-b border-stone-200 flex items-center justify-between text-xs">
                          <span className="font-bold text-stone-900 inline-flex items-center gap-1.5">
                            {items[0].user_name} {isMe && <span className="text-[10px] text-orange-600 font-semibold">(You)</span>}
                          </span>
                          <div className="flex items-center gap-2">
                            {isHost && typeof pSummary?.subtotal === 'number' && (
                              <span className="font-bold text-stone-800">₹{pSummary.subtotal}</span>
                            )}
                            {isHost && uid !== group.host_user_id && (
                              <button
                                onClick={() =>
                                  runGroup(() =>
                                    apiFetch<GroupView>(`/api/groups/${group.invite_code}/members/${uid}`, { method: 'DELETE' }, token),
                                  )
                                }
                                className="text-red-500 hover:text-red-700"
                                title="Remove participant"
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="divide-y divide-stone-200/70">
                          {items.map((item) => {
                            const canEdit = isHost || isMe;
                            return (
                              <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2 bg-white">
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-stone-900 truncate">{item.dish_name}</div>
                                  <div className="text-[10px] text-stone-500">
                                    Qty {item.quantity}
                                    {typeof item.line_total === 'number' ? ` · ₹${item.line_total}` : ''}
                                  </div>
                                </div>
                                {canEdit && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      onClick={() =>
                                        runGroup(() =>
                                          apiFetch<GroupView>(
                                            `/api/groups/${group.invite_code}/items/${item.id}`,
                                            { method: 'PATCH', body: JSON.stringify({ quantity: item.quantity - 1 }) },
                                            token,
                                          ),
                                        )
                                      }
                                      className="p-1 rounded border border-stone-300 bg-white hover:bg-stone-100"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <span className="text-xs w-5 text-center font-bold">{item.quantity}</span>
                                    <button
                                      onClick={() =>
                                        runGroup(() =>
                                          apiFetch<GroupView>(
                                            `/api/groups/${group.invite_code}/items/${item.id}`,
                                            { method: 'PATCH', body: JSON.stringify({ quantity: item.quantity + 1 }) },
                                            token,
                                          ),
                                        )
                                      }
                                      className="p-1 rounded border border-stone-300 bg-white hover:bg-stone-100"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                    <button
                                      onClick={() =>
                                        runGroup(() =>
                                          apiFetch<GroupView>(`/api/groups/${group.invite_code}/items/${item.id}`, { method: 'DELETE' }, token),
                                        )
                                      }
                                      className="p-1 rounded border border-red-200 bg-red-50 text-red-600 ml-0.5"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {isHost && typeof group.total === 'number' && (
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs space-y-1">
                  <div className="flex justify-between text-stone-600"><span>Subtotal</span><span>₹{group.subtotal}</span></div>
                  <div className="flex justify-between text-stone-600"><span>Delivery fee</span><span>₹{group.delivery_fee}</span></div>
                  <div className="flex justify-between font-bold text-stone-900 pt-1 border-t border-stone-200">
                    <span>Host Total</span><span>₹{group.total}</span>
                  </div>
                </div>
              )}

              {isHost && group.status !== 'ORDERED' && group.requires_high_value_confirm && (
                <SkinnedToggle
                  checked={groupHvChecked}
                  onChange={setGroupHvChecked}
                  tone="amber"
                  icon={<ShieldAlert className="h-4 w-4 text-amber-600" />}
                  label={`Confirm high-value group order (₹${group.total})`}
                  sublabel="Total exceeds ₹2,000. Flip to explicitly re-confirm checkout."
                />
              )}

              {isHost && group.status !== 'ORDERED' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() =>
                      runGroup(() =>
                        apiFetch<GroupView>(
                          `/api/groups/${group.invite_code}/${group.status === 'LOCKED' ? 'unlock' : 'lock'}`,
                          { method: 'POST' },
                          token,
                        ),
                      )
                    }
                    className="tw-press inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 px-3 py-2 text-xs font-semibold text-stone-800 cursor-pointer"
                  >
                    {group.status === 'LOCKED' ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    {group.status === 'LOCKED' ? 'Unlock' : 'Lock'}
                  </button>
                  <button
                    onClick={() =>
                      runGroup(() => apiFetch<GroupView>(`/api/groups/${group.invite_code}/revoke`, { method: 'POST' }, token))
                    }
                    className="tw-press rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-semibold text-red-700 cursor-pointer"
                  >
                    Revoke
                  </button>
                  <button
                    onClick={() =>
                      runGroup(async () => {
                        await apiFetch(
                          `/api/groups/${group.invite_code}/checkout`,
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              confirm_high_value: Boolean(group.requires_high_value_confirm && groupHvChecked),
                            }),
                          },
                          token,
                        );
                        setGroupHvChecked(false);
                        onOrderPlaced();
                        return apiFetch<GroupView>(`/api/groups/${group.invite_code}`, {}, token);
                      })
                    }
                    disabled={group.items.length === 0 || Boolean(group.requires_high_value_confirm && !groupHvChecked)}
                    className="tw-press flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    Checkout Group
                  </button>
                </div>
              )}
              {groupError && <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">{groupError}</p>}
            </div>
          )}
        </div>
        </>
      )}
    </AnimatedDrawer>
  );
}
