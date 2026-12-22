import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Flame, Loader2, Plus, Search, ShieldCheck, Star, Store } from 'lucide-react';
import { apiFetch } from '../api';
import { UserProfile } from '../types';

interface PickerRestaurant {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
  safe_dish_count?: number | null;
}

interface PickerDish {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  rating: number;
  safe_for_user: boolean;
}

interface SearchRestaurantsResponse {
  restaurants: PickerRestaurant[];
}

interface MenuResponse {
  restaurant: { id: string; name: string };
  dishes: PickerDish[];
}

interface GroupDishPickerProps {
  token: string;
  user: UserProfile;
  lockedRestaurantId: string | null;
  lockedRestaurantName: string | null;
  hidePrices: boolean;
  disabled?: boolean;
  onAddDish: (dishId: string) => Promise<void>;
}

export function GroupDishPicker({
  token,
  user,
  lockedRestaurantId,
  lockedRestaurantName,
  hidePrices,
  disabled = false,
  onAddDish,
}: GroupDishPickerProps) {
  const [query, setQuery] = useState('');
  const [selectedRestId, setSelectedRestId] = useState<string | null>(lockedRestaurantId);
  const [selectedRestName, setSelectedRestName] = useState<string | null>(lockedRestaurantName);
  const [restaurants, setRestaurants] = useState<PickerRestaurant[]>([]);
  const [dishes, setDishes] = useState<PickerDish[]>([]);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');

  // Keep picker synced when the group locks onto a restaurant
  useEffect(() => {
    if (lockedRestaurantId) {
      setSelectedRestId(lockedRestaurantId);
      setSelectedRestName(lockedRestaurantName);
    }
  }, [lockedRestaurantId, lockedRestaurantName]);

  // Fetch safe restaurants when no restaurant is chosen yet
  useEffect(() => {
    if (disabled || selectedRestId) return;
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setLoadError('');
      try {
        const params = new URLSearchParams({
          city: user.city || 'Bengaluru',
          open_only: 'true',
          limit: '12',
        });
        if (user.diet === 'veg') params.set('veg_only', 'true');
        if (user.diet === 'jain') {
          params.set('veg_only', 'true');
          params.set('jain_only', 'true');
        }
        if (query.trim()) params.set('query', query.trim());
        const res = await apiFetch<SearchRestaurantsResponse>(`/api/restaurants?${params.toString()}`, {}, token);
        if (active) {
          // Only show open restaurants that actually have safe dishes for this user
          setRestaurants(res.restaurants.filter((r) => (r.safe_dish_count ?? 1) > 0));
        }
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'Could not load restaurants');
      } finally {
        if (active) setLoading(false);
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [disabled, selectedRestId, query, token, user.city, user.diet]);

  // Fetch ONLY safe dishes for the selected/locked restaurant
  useEffect(() => {
    if (disabled || !selectedRestId) return;
    let active = true;
    (async () => {
      setLoading(true);
      setLoadError('');
      try {
        const res = await apiFetch<MenuResponse>(
          `/api/restaurants/${selectedRestId}/menu?safe_only=true`,
          {},
          token,
        );
        if (active) {
          setSelectedRestName(res.restaurant.name);
          setDishes(res.dishes.filter((d) => d.safe_for_user));
        }
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'Could not load menu');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [disabled, selectedRestId, token]);

  const filteredDishes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return dishes;
    return dishes.filter((d) => d.name.toLowerCase().includes(q));
  }, [dishes, query]);

  if (disabled) return null;

  const dietLabel =
    user.diet === 'jain'
      ? 'Jain-safe'
      : user.diet === 'veg'
        ? 'Veg-safe'
        : user.diet === 'eggetarian'
          ? 'Egg/Veg-safe'
          : 'Safe for you';

  const handleAdd = async (id: string) => {
    setAddingId(id);
    try {
      await onAddDish(id);
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-3 space-y-2.5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {selectedRestId ? (
            <div className="flex items-center gap-1.5">
              {!lockedRestaurantId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRestId(null);
                    setSelectedRestName(null);
                    setQuery('');
                  }}
                  className="p-1 rounded-lg hover:bg-stone-100 text-stone-600 cursor-pointer"
                  title="Change restaurant"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              )}
              <span className="text-xs font-extrabold text-stone-900 truncate">
                {selectedRestName || 'Menu'}
              </span>
            </div>
          ) : (
            <span className="text-xs font-extrabold text-stone-900 inline-flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5 text-orange-500" /> Pick a restaurant to add dishes
            </span>
          )}
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
          <ShieldCheck className="h-3 w-3" /> {dietLabel}
        </span>
      </div>

      <div className="relative">
        <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={selectedRestId ? 'Search dishes on this menu...' : 'Search restaurants or dishes...'}
          className="tw-input w-full pl-8 pr-3 py-2 text-xs font-medium"
        />
      </div>

      {loadError && (
        <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
          {loadError}
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-stone-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />
          Loading safe options...
        </div>
      ) : !selectedRestId ? (
        restaurants.length === 0 ? (
          <p className="text-[11px] text-stone-500 text-center py-5">
            No open restaurants with {dietLabel.toLowerCase()} dishes matched that search.
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedRestId(r.id);
                  setSelectedRestName(r.name);
                  setQuery('');
                }}
                className="w-full text-left rounded-xl border border-stone-200 hover:border-orange-300 bg-stone-50/70 hover:bg-orange-50/40 px-3 py-2 flex items-center justify-between gap-2 transition cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-stone-900 truncate">{r.name}</div>
                  <div className="text-[10px] text-stone-500 truncate">
                    {r.cuisine} · ~{r.eta_minutes}m · {r.safe_dish_count ?? 0} safe dish{(r.safe_dish_count ?? 0) === 1 ? '' : 'es'}
                  </div>
                </div>
                <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-1.5 py-0.5">
                  <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" /> {r.rating.toFixed(1)}
                </span>
              </button>
            ))}
          </div>
        )
      ) : filteredDishes.length === 0 ? (
        <p className="text-[11px] text-stone-500 text-center py-5">
          No {dietLabel.toLowerCase()} dishes matched your search at this restaurant.
        </p>
      ) : (
        <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
          {filteredDishes.map((d) => {
            const isAdding = addingId === d.id;
            return (
              <div
                key={d.id}
                className="rounded-xl border border-stone-200 bg-stone-50/60 hover:bg-white px-3 py-2 flex items-center justify-between gap-2 transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-stone-900 truncate">{d.name}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-stone-500">
                    <span
                      className={`font-bold px-1.5 py-0.2 rounded ${
                        d.veg_type === 'veg'
                          ? 'bg-emerald-100 text-emerald-800'
                          : d.veg_type === 'egg'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {d.jain_friendly ? 'JAIN' : d.veg_type.toUpperCase()}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-stone-600">
                      <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" /> {d.rating.toFixed(1)}
                    </span>
                    {d.spice_level >= 3 && (
                      <span className="inline-flex items-center gap-0.5 text-orange-600 font-semibold">
                        <Flame className="h-2.5 w-2.5" /> Spicy
                      </span>
                    )}
                    {!hidePrices && <span className="font-bold text-stone-800">₹{d.price}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isAdding}
                  onClick={() => handleAdd(d.id)}
                  className="tw-press shrink-0 inline-flex items-center gap-1 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  {isAdding ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                  Add
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
