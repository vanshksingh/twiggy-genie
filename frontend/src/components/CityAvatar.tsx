import { Building2, Coffee, Compass, Flame, Landmark, Palmtree } from 'lucide-react';

const CITY_META: Record<string, { code: string; Icon: typeof Building2 }> = {
  bengaluru: { code: 'BLR', Icon: Coffee },
  mumbai: { code: 'MUM', Icon: Palmtree },
  delhi: { code: 'DEL', Icon: Landmark },
  hyderabad: { code: 'HYD', Icon: Flame },
  chennai: { code: 'CHN', Icon: Compass },
  pune: { code: 'PNQ', Icon: Building2 },
};

const DIET_PALETTE: Record<string, string> = {
  veg: 'from-emerald-500 to-green-600 text-white',
  jain: 'from-sky-500 to-blue-600 text-white',
  eggetarian: 'from-amber-400 to-yellow-500 text-stone-900',
  nonveg: 'from-rose-500 to-red-600 text-white',
};

export const DIET_TEXT_COLOR: Record<string, string> = {
  veg: 'text-emerald-700',
  jain: 'text-sky-700',
  eggetarian: 'text-amber-700',
  egg: 'text-amber-700',
  nonveg: 'text-red-700',
};

export function getCityMeta(city: string): { code: string; Icon: typeof Building2 } {
  return CITY_META[city.trim().toLowerCase()] || { code: city.slice(0, 3).toUpperCase() || 'TWG', Icon: Building2 };
}

export function CityAvatar({ city, diet, name, size = 'md' }: { city: string; diet: string; name: string; size?: 'sm' | 'md' }) {
  const meta = getCityMeta(city);
  const palette = DIET_PALETTE[diet.trim().toLowerCase()] || 'from-orange-400 to-amber-500 text-white';
  const Icon = meta.Icon;

  return (
    <div
      className={`rounded-2xl bg-gradient-to-br ${palette} shadow-sm border-2 border-white/70 flex flex-col items-center justify-center shrink-0 select-none ${
        size === 'sm' ? 'h-8 w-8' : 'h-10 w-10'
      }`}
      title={`${name} · ${city} (${diet})`}
    >
      <Icon className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      <span className={`font-black leading-none tracking-tight ${size === 'sm' ? 'text-[8px]' : 'text-[9px]'}`}>
        {meta.code}
      </span>
    </div>
  );
}
