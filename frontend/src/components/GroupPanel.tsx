import { useEffect, useState } from 'react';
import { Check, Copy, EyeOff, Lock, Minus, Plus, Trash2, Unlock, UserMinus, Users, X } from 'lucide-react';
import { apiFetch, subscribeSSE } from '../api';
import { GroupView, UserProfile } from '../types';

interface GroupPanelProps {
  token: string;
  user: UserProfile;
  onClose: () => void;
  onOrderPlaced: () => void;
}

export function GroupPanel({ token, user, onClose, onOrderPlaced }: GroupPanelProps) {
  const [group, setGroup] = useState<GroupView | null>(null);
  const [title, setTitle] = useState('Team Lunch');
  const [hidePrices, setHidePrices] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [dishId, setDishId] = useState('D0001');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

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

  const run = async (fn: () => Promise<GroupView | void>) => {
    setError('');
    try {
      const res = await fn();
      if (res) setGroup(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const createGroup = () =>
    run(() =>
      apiFetch<GroupView>(
        '/api/groups',
        { method: 'POST', body: JSON.stringify({ title, hide_prices: hidePrices, ttl_minutes: 120 }) },
        token,
      ),
    );

  const joinGroup = () =>
    run(() => apiFetch<GroupView>(`/api/groups/${joinCode.trim().toUpperCase()}/join`, { method: 'POST' }, token));

  const addDish = () =>
    group &&
    run(() =>
      apiFetch<GroupView>(
        `/api/groups/${group.invite_code}/items`,
        { method: 'POST', body: JSON.stringify({ dish_id: dishId.trim().toUpperCase(), quantity: 1 }) },
        token,
      ),
    );

  const updateQty = (itemId: number, quantity: number) =>
    group &&
    run(() =>
      apiFetch<GroupView>(
        `/api/groups/${group.invite_code}/items/${itemId}`,
        { method: 'PATCH', body: JSON.stringify({ quantity }) },
        token,
      ),
    );

  const checkout = () =>
    group &&
    run(async () => {
      await apiFetch(
        `/api/groups/${group.invite_code}/checkout`,
        { method: 'POST', body: JSON.stringify({ confirm_high_value: Boolean(group.requires_high_value_confirm) }) },
        token,
      );
      onOrderPlaced();
      return apiFetch<GroupView>(`/api/groups/${group.invite_code}`, {}, token);
    });

  const isHost = group?.host_user_id === user.id;

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-orange-500" />
            <h2 className="text-base font-bold text-stone-900">Friends / Group Order</h2>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        {!group ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-3">
              <div className="text-sm font-semibold text-stone-900">Start a new group basket</div>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                placeholder="Group title"
              />
              <label className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
                <input type="checkbox" checked={hidePrices} onChange={(e) => setHidePrices(e.target.checked)} />
                <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                Enable <strong>No Money Mode</strong> (hides all prices from friends on the server)
              </label>
              <button
                onClick={createGroup}
                className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 py-2 text-sm font-semibold text-white"
              >
                Create Group Order
              </button>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-3">
              <div className="text-sm font-semibold text-stone-900">Join a friend's group</div>
              <div className="flex gap-2">
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 uppercase"
                  placeholder="GRP-XXXXXX"
                />
                <button
                  onClick={joinGroup}
                  className="rounded-xl bg-stone-900 hover:bg-stone-800 px-4 py-2 text-sm font-medium text-white"
                >
                  Join
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 p-3">
              <div>
                <div className="text-sm font-bold text-stone-900 flex items-center gap-2">
                  {group.title}
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
                    {group.status}
                  </span>
                  {group.view_mode === 'participant_no_money' && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 inline-flex items-center gap-1">
                      <EyeOff className="h-2.5 w-2.5" /> No Money Mode
                    </span>
                  )}
                </div>
                <div className="text-xs text-stone-500 mt-0.5">
                  Code: <code className="text-emerald-700 font-semibold">{group.invite_code}</code>
                  {group.restaurant_name ? ` · ${group.restaurant_name}` : ''}
                </div>
              </div>
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(group.invite_code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 px-2.5 py-1.5 text-xs font-medium text-stone-800"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
            </div>

            <div className="flex gap-2">
              <input
                value={dishId}
                onChange={(e) => setDishId(e.target.value)}
                className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs text-stone-900 uppercase"
                placeholder="Dish ID (e.g. D0001)"
              />
              <button
                onClick={addDish}
                className="rounded-lg bg-orange-500 hover:bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white"
              >
                Add Dish
              </button>
            </div>

            <div className="space-y-2">
              {group.items.length === 0 ? (
                <div className="text-xs text-stone-500 text-center py-4">No dishes added yet.</div>
              ) : (
                group.items.map((item) => {
                  const canEdit = isHost || item.user_id === user.id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3 py-2"
                    >
                      <div>
                        <div className="text-xs font-semibold text-stone-900">{item.dish_name}</div>
                        <div className="text-[11px] text-stone-500">
                          {item.user_name} · {item.dish_id}
                          {typeof item.line_total === 'number' ? ` · Rs.${item.line_total}` : ''}
                        </div>
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => updateQty(item.id, item.quantity - 1)}
                            className="p-1 rounded border border-stone-300 bg-white hover:bg-stone-100 text-stone-700"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="text-xs w-5 text-center font-medium text-stone-900">{item.quantity}</span>
                          <button
                            onClick={() => updateQty(item.id, item.quantity + 1)}
                            className="p-1 rounded border border-stone-300 bg-white hover:bg-stone-100 text-stone-700"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => updateQty(item.id, 0)}
                            className="p-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 ml-1"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {isHost && group.members.some((m) => m.role === 'participant' && m.status === 'active') && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Participants</div>
                <div className="flex flex-wrap gap-1.5">
                  {group.members
                    .filter((m) => m.role === 'participant' && m.status === 'active')
                    .map((m) => (
                      <span
                        key={m.user_id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs text-stone-700"
                      >
                        {m.user_name}
                        <button
                          onClick={() =>
                            run(() =>
                              apiFetch<GroupView>(
                                `/api/groups/${group.invite_code}/members/${m.user_id}`,
                                { method: 'DELETE' },
                                token,
                              ),
                            )
                          }
                          className="text-red-500 hover:text-red-700"
                          title="Remove participant"
                        >
                          <UserMinus className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                </div>
              </div>
            )}

            {isHost && typeof group.total === 'number' && (
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs space-y-1">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span>Rs.{group.subtotal}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Delivery fee</span>
                  <span>Rs.{group.delivery_fee}</span>
                </div>
                <div className="flex justify-between font-bold text-stone-900 pt-1 border-t border-stone-200">
                  <span>Host Total</span>
                  <span>Rs.{group.total}</span>
                </div>
              </div>
            )}

            {isHost && group.status !== 'ORDERED' && (
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    run(() =>
                      apiFetch<GroupView>(
                        `/api/groups/${group.invite_code}/${group.status === 'LOCKED' ? 'unlock' : 'lock'}`,
                        { method: 'POST' },
                        token,
                      ),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 px-3 py-2 text-xs font-medium text-stone-800"
                >
                  {group.status === 'LOCKED' ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  {group.status === 'LOCKED' ? 'Unlock' : 'Lock Basket'}
                </button>
                <button
                  onClick={() =>
                    run(() => apiFetch<GroupView>(`/api/groups/${group.invite_code}/revoke`, { method: 'POST' }, token))
                  }
                  className="rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-medium text-red-700"
                >
                  Revoke Invite
                </button>
                <button
                  onClick={checkout}
                  disabled={group.items.length === 0}
                  className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white"
                >
                  {group.requires_high_value_confirm ? 'Confirm >Rs.2000 & Place' : 'Checkout Group Order'}
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
