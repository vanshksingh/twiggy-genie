import React, { useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, IndianRupee, Mail, Lock, User } from 'lucide-react';
import { apiFetch } from '../api';
import { ALL_ALLERGENS, CITIES, DietType, UserProfile } from '../types';
import { getCityMeta } from './CityAvatar';
import { AllergenChip, DietSegment, SkinnedSelect } from './SkinnedControls';

const SLIDES = [
  { img: '/assets/genie-wave.png', title: 'Meet your food Genie', caption: 'Ask in plain English or Hinglish. Watch every menu search and basket step live.' },
  { img: '/assets/genie-biryani.png', title: 'Hot picks, zero surprises', caption: 'Smart diet, allergen, and budget guardrails enforced right on the server.' },
  { img: '/assets/genie-dosa.png', title: 'Fast orders & Group Host Mode', caption: 'Build shared baskets with friends and track every step from kitchen to door.' },
];

interface AuthModalProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

export function AuthModal({ onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(400);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setSlideIdx((i) => (i + 1) % SLIDES.length), 3600);
    return () => clearInterval(id);
  }, []);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body =
        mode === 'login'
          ? { email, password }
          : { email, password, name: name || 'Twiggy User', city, diet, allergens, default_budget: budget };
      const res = await apiFetch<{ token: string; user: UserProfile }>(path, { method: 'POST', body: JSON.stringify(body) });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const demoLogin = async (demoEmail: string) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: 'password123' }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  const activeSlide = SLIDES[slideIdx];

  return (
    <div className="min-h-dvh flex flex-col lg:grid lg:grid-cols-12 bg-gradient-to-br from-orange-50 via-white to-amber-50">
      {/* Left: Animated Genie Misadventures Showcase (compact on mobile so login fits without scrolling) */}
      <div className="lg:col-span-7 flex flex-col items-center justify-center px-4 pt-4 pb-3 lg:p-10 relative overflow-hidden bg-white lg:border-r lg:border-stone-200">
        <div className="w-full max-w-lg flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-2 mb-2 lg:mb-4">
            <img src="/assets/twiggy-logo.svg" alt="Twiggy" className="h-8 w-8 lg:h-10 lg:w-10 object-contain" />
            <span className="text-xl lg:text-2xl font-black tracking-tight text-stone-900">Twiggy <span className="text-orange-500">Genie</span></span>
          </div>

          <div key={slideIdx} className="w-full flex flex-col items-center animate-slide-zoom">
            <div className="h-28 sm:h-40 lg:h-80 w-full flex items-center justify-center">
              <img
                src={activeSlide.img}
                alt={activeSlide.title}
                className="max-h-full max-w-full object-contain animate-float"
              />
            </div>
            <h2 className="mt-1.5 lg:mt-3 text-base sm:text-lg lg:text-xl font-black text-stone-900">{activeSlide.title}</h2>
            <p className="hidden sm:block text-xs sm:text-sm text-stone-600 mt-1 max-w-sm">{activeSlide.caption}</p>
          </div>

          {/* Slide dots */}
          <div className="flex items-center gap-2 mt-2 lg:mt-5">
            {SLIDES.map((s, i) => (
              <button
                key={s.img}
                type="button"
                onClick={() => setSlideIdx(i)}
                aria-label={`Show slide ${i + 1}`}
                className={`h-2 rounded-full transition-all ${
                  i === slideIdx ? 'w-7 bg-orange-500' : 'w-2 bg-stone-300 hover:bg-stone-400'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Right: Auth Card */}
      <div className="lg:col-span-5 flex-1 flex items-start lg:items-center justify-center px-4 pb-5 pt-2 lg:p-10">
        <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-4 sm:p-6 shadow-xl">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200 mb-3.5 sm:mb-5">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`py-2 text-sm font-bold rounded-lg transition ${
                mode === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`py-2 text-sm font-bold rounded-lg transition ${
                mode === 'signup' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && (
              <div className="relative animate-step-in">
                <User className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  className="tw-input pl-10 pr-3.5 py-2.5 text-sm placeholder-stone-400"
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}
            <div className="relative">
              <Mail className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                required
                className="tw-input pl-10 pr-3.5 py-2.5 text-base sm:text-sm placeholder-stone-400"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="relative">
              <Lock className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                required
                minLength={6}
                className="tw-input pl-10 pr-3.5 py-2.5 text-base sm:text-sm placeholder-stone-400"
                placeholder="Password (min 6 chars)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {mode === 'signup' && (
              <div className="space-y-3 animate-step-in">
                <div className="grid grid-cols-2 gap-2">
                  <SkinnedSelect
                    value={city}
                    onChange={setCity}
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
                  <div className="relative">
                    <IndianRupee className="h-3.5 w-3.5 text-orange-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="number"
                      min={50}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="tw-input pl-8 pr-3 py-2 text-xs font-bold"
                      placeholder="Budget"
                    />
                  </div>
                </div>

                <DietSegment value={diet} onChange={setDiet} />

                <div className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-50 to-orange-50/30 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-stone-700 mb-2">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Food allergies (leave unchecked for None)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_ALLERGENS.map((a) => (
                      <AllergenChip
                        key={a}
                        label={a}
                        active={allergens.includes(a)}
                        onToggle={() => toggleAllergen(a)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {error && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 animate-step-in">{error}</p>}

            <button
              disabled={loading}
              className="tw-btn-primary w-full rounded-2xl disabled:opacity-60 py-2.5 text-sm font-extrabold cursor-pointer"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="mt-3.5 sm:mt-5 pt-3 sm:pt-4 border-t border-stone-200">
            <p className="text-[11px] uppercase tracking-wider font-bold text-stone-500 mb-2 flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-orange-500" /> Instant Demo Accounts
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => demoLogin('demo.veg@twiggy.local')}
                className="rounded-xl border border-stone-200 bg-stone-50 hover:border-orange-400 hover:bg-orange-50/50 px-2.5 py-2 text-left transition cursor-pointer"
              >
                <div className="text-xs font-bold text-stone-900">Aarav (Veg)</div>
                <div className="text-[10px] text-stone-500">BLR · No peanut</div>
              </button>
              <button
                type="button"
                onClick={() => demoLogin('demo.jain@twiggy.local')}
                className="rounded-xl border border-stone-200 bg-stone-50 hover:border-orange-400 hover:bg-orange-50/50 px-2.5 py-2 text-left transition cursor-pointer"
              >
                <div className="text-xs font-bold text-stone-900">Diya (Jain)</div>
                <div className="text-[10px] text-stone-500">MUM · No gluten</div>
              </button>
              <button
                type="button"
                onClick={() => demoLogin('demo.nonveg@twiggy.local')}
                className="rounded-xl border border-stone-200 bg-stone-50 hover:border-orange-400 hover:bg-orange-50/50 px-2.5 py-2 text-left transition cursor-pointer"
              >
                <div className="text-xs font-bold text-stone-900">Kabir (Non-Veg)</div>
                <div className="text-[10px] text-stone-500">HYD · No shellfish</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
