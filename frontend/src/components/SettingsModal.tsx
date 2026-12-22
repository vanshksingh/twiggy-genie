import { useState } from 'react';
import {
  Check,
  ChevronDown,
  CreditCard,
  IndianRupee,
  LogOut,
  MapPin,
  Plug,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { getSavedPaymentMethod, PAYMENT_METHODS, PaymentMethodId, setSavedPaymentMethod } from '../payment';
import { getSavedVoice, setSavedVoice, VOICE_OPTIONS } from '../voice';
import { ALL_ALLERGENS, CITIES, DietType, UserProfile } from '../types';
import { CityAvatar, getCityMeta } from './CityAvatar';
import { AllergenChip, AnimatedModal, DietSegment, SkinnedSelect } from './SkinnedControls';

interface SettingsModalProps {
  token: string;
  user: UserProfile;
  chatCount: number;
  orderCount: number;
  onUpdated: (u: UserProfile) => void;
  onOpenMcp: () => void;
  onClearChats: () => void;
  onClearOrders: () => void;
  onLogout: () => void;
  onClose: () => void;
}

const BUDGET_PRESETS = [250, 400, 600, 1000];

export function SettingsModal({
  token,
  user,
  chatCount,
  orderCount,
  onUpdated,
  onOpenMcp,
  onClearChats,
  onClearOrders,
  onLogout,
  onClose,
}: SettingsModalProps) {
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budgetText, setBudgetText] = useState(String(user.default_budget ?? 1000));
  const parsedBudget = Number.parseInt(budgetText, 10);
  const budget = Number.isFinite(parsedBudget) ? parsedBudget : 0;
  const [payMethod, setPayMethod] = useState<PaymentMethodId>(() => getSavedPaymentMethod());
  const [voiceId, setVoiceId] = useState<string>(() => getSavedVoice());
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [errMsg, setErrMsg] = useState('');
  const [confirmClear, setConfirmClear] = useState<'chats' | 'orders' | null>(null);
  const [showDelete, setShowDelete] = useState(false);

  const toggle = (a: string) => {
    setStatus('idle');
    setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));
  };

  const save = async () => {
    setSaving(true);
    setStatus('idle');
    setErrMsg('');
    const nextBudget = Number.parseInt(budgetText.trim(), 10);
    if (!Number.isFinite(nextBudget) || nextBudget < 0) {
      setStatus('error');
      setErrMsg('Enter a valid budget amount (0 or higher).');
      setSaving(false);
      return;
    }
    try {
      const updated = await apiFetch<UserProfile>(
        '/api/auth/profile',
        { method: 'PUT', body: JSON.stringify({ city, address, diet, allergens, default_budget: nextBudget }) },
        token,
      );
      setBudgetText(String(updated.default_budget));
      onUpdated(updated);
      setSavedPaymentMethod(payMethod);
      setSavedVoice(voiceId);
      setStatus('saved');
      setTimeout(() => setStatus((s) => (s === 'saved' ? 'idle' : s)), 2400);
    } catch (e) {
      setStatus('error');
      setErrMsg(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatedModal onClose={onClose} maxWidth="max-w-md">
      {(requestClose) => (
        <div className="overflow-visible">
          {/* Warm sculpted header banner */}
          <div className="relative rounded-t-3xl bg-gradient-to-br from-orange-50 via-amber-50/70 to-white px-5 pt-5 pb-4 border-b border-orange-100/80">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="ring-2 ring-white rounded-2xl shadow-md shadow-orange-200/50 transition-transform duration-200 hover:scale-105">
                  <CityAvatar city={city} diet={diet} name={user.name} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-black tracking-tight text-stone-900 truncate">{user.name}</h2>
                  <p className="text-xs text-stone-500 truncate">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={requestClose}
                className="tw-press h-8 w-8 rounded-full bg-white/90 border border-stone-200 hover:border-orange-300 flex items-center justify-center text-stone-500 hover:text-stone-900 shadow-xs cursor-pointer"
                aria-label="Close settings"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5 sm:space-y-4">
            {/* City (skinned dropdown) */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-wider font-extrabold text-stone-500 px-0.5">
                City
              </label>
              <SkinnedSelect
                value={city}
                onChange={(v) => { setCity(v); setStatus('idle'); }}
                options={CITIES.map((c) => {
                  const meta = getCityMeta(c);
                  const CIcon = meta.Icon;
                  return {
                    value: c,
                    label: c,
                    badge: meta.code,
                    icon: <CIcon className="h-3.5 w-3.5" />,
                  };
                })}
                compact
              />
            </div>

            {/* Diet (tactile pill segment) */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-wider font-extrabold text-stone-500 px-0.5">
                Diet Preference
              </label>
              <DietSegment value={diet} onChange={(d) => { setDiet(d); setStatus('idle'); }} />
            </div>

            {/* Delivery Address */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-wider font-extrabold text-stone-500 px-0.5">
                Delivery Address
              </label>
              <div className="relative">
                <MapPin className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={address}
                  onChange={(e) => { setAddress(e.target.value); setStatus('idle'); }}
                  placeholder="Enter delivery address"
                  className="tw-input pl-9 pr-3 py-2.5 text-base sm:text-xs font-medium"
                />
              </div>
            </div>

            {/* Default Budget with quick presets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <label className="text-[10px] uppercase tracking-wider font-extrabold text-stone-500">
                  Default Budget
                </label>
                <div className="flex items-center gap-1">
                  {BUDGET_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => { setBudgetText(String(p)); setStatus('idle'); }}
                      className={`tw-press px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                        budget === p
                          ? 'bg-orange-500 border-orange-500 text-white shadow-xs'
                          : 'bg-stone-100 border-stone-200 text-stone-600 hover:border-orange-300'
                      }`}
                    >
                      ₹{p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <IndianRupee className="h-3.5 w-3.5 text-orange-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={budgetText}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
                    setBudgetText(digitsOnly);
                    setStatus('idle');
                  }}
                  placeholder="e.g. 1000"
                  className="tw-input pl-9 pr-3 py-2.5 text-base sm:text-xs font-bold"
                />
              </div>
              <p className="text-[11px] text-stone-500 px-0.5">
                Used by Genie as your preferred price cap when you don&apos;t mention one.
              </p>
            </div>

            {/* Demo Payment Method */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <label className="text-[10px] uppercase tracking-wider font-extrabold text-stone-500 inline-flex items-center gap-1">
                  <CreditCard className="h-3 w-3 text-orange-500" /> Payment Method
                </label>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700">
                  Demo Only
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {PAYMENT_METHODS.map((pm) => {
                  const active = payMethod === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => {
                        setPayMethod(pm.id);
                        setSavedPaymentMethod(pm.id);
                        setStatus('idle');
                      }}
                      className={`tw-press rounded-xl border-[1.5px] px-2 py-2 text-left cursor-pointer ${
                        active
                          ? 'border-orange-400 bg-orange-50 text-orange-900 shadow-xs'
                          : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                      }`}
                    >
                      <div className="text-[11px] font-bold truncate">{pm.label.replace(' (Demo)', '')}</div>
                      <div className="text-[10px] text-stone-500 truncate">{pm.sublabel}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Genie Voice Preference */}
            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-wider font-extrabold text-stone-500 px-0.5 inline-flex items-center gap-1">
                <Volume2 className="h-3 w-3 text-orange-500" /> Genie Voice
              </label>
              <SkinnedSelect
                value={voiceId}
                onChange={(v) => {
                  setVoiceId(v);
                  setSavedVoice(v);
                  setStatus('idle');
                }}
                options={VOICE_OPTIONS.map((v) => ({
                  value: v.id,
                  label: v.label,
                  badge: v.hint,
                }))}
                compact
              />
            </div>

            {/* Food Allergies */}
            <div className="rounded-2xl border border-stone-200/90 bg-gradient-to-br from-stone-50 to-orange-50/30 p-3.5">
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>Food Allergies</span>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-stone-200 text-stone-500">
                  {allergens.length === 0 ? 'None selected' : `${allergens.length} blocked`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ALLERGENS.map((a) => (
                  <AllergenChip
                    key={a}
                    label={a}
                    active={allergens.includes(a)}
                    onToggle={() => toggle(a)}
                  />
                ))}
              </div>
            </div>

            {status === 'error' && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 animate-step-in">
                {errMsg}
              </p>
            )}

            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="tw-press w-full rounded-2xl py-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-105 text-white shadow-md shadow-emerald-200/70 transition-all duration-200"
            >
              {status === 'saved' ? (
                <>
                  <Check className="h-4 w-4" /> Preferences Saved
                </>
              ) : saving ? (
                <>
                  <Sparkles className="h-4 w-4 animate-spin" /> Saving...
                </>
              ) : (
                'Save Preferences'
              )}
            </button>

            {/* Collapsible Delete History Dropdown */}
            <div className="rounded-2xl border border-stone-200/90 bg-stone-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setShowDelete((v) => !v);
                  setConfirmClear(null);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-red-50/50 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-stone-600">
                  <Trash2 className="h-3.5 w-3.5 text-red-500" /> Manage / Delete History
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-stone-400 transition-transform duration-200 ${
                    showDelete ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <div className="tw-accordion" data-open={showDelete}>
                <div>
                  <div className="px-3 pb-3 pt-1 grid grid-cols-2 gap-2 border-t border-stone-200/70 bg-red-50/30">
                    <button
                      type="button"
                      disabled={chatCount === 0}
                      onClick={() => {
                        if (confirmClear === 'chats') {
                          onClearChats();
                          setConfirmClear(null);
                        } else {
                          setConfirmClear('chats');
                        }
                      }}
                      className={`tw-press rounded-xl border px-2.5 py-2 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${
                        confirmClear === 'chats'
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white border-red-200 text-red-700 hover:bg-red-50'
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                      {confirmClear === 'chats' ? 'Confirm Delete' : `Clear Chats (${chatCount})`}
                    </button>
                    <button
                      type="button"
                      disabled={orderCount === 0}
                      onClick={() => {
                        if (confirmClear === 'orders') {
                          onClearOrders();
                          setConfirmClear(null);
                        } else {
                          setConfirmClear('orders');
                        }
                      }}
                      className={`tw-press rounded-xl border px-2.5 py-2 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${
                        confirmClear === 'orders'
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white border-red-200 text-red-700 hover:bg-red-50'
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                      {confirmClear === 'orders' ? 'Confirm Delete' : `Clear Orders (${orderCount})`}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-stone-200/80 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  requestClose();
                  setTimeout(onOpenMcp, 190);
                }}
                className="tw-press inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/90 hover:bg-orange-100 px-3.5 py-2 text-xs font-bold text-orange-700 cursor-pointer"
              >
                <Plug className="h-3.5 w-3.5" /> Copy MCP Setup
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="tw-press inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 px-3.5 py-2 text-xs font-bold text-stone-700 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
}
