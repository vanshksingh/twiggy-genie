import { Building2, Coffee, Compass, Flame, Landmark, Palmtree } from 'lucide-react';

const CITY_META: Record<string, { code: string; Icon: typeof Building2 }> = {
  bengaluru: { code: 'BLR', Icon: Coffee },
  mumbai: { code: 'MUM', Icon: Palmtree },
  delhi: { code: 'DEL', Icon: Landmark },
  hyderabad: { code: 'HYD', Icon: Flame },
  chennai: { code: 'CHN', Icon: Compass },
  pune: { code: 'PNQ', Icon: Building2 },
};

const PALETTES = [
  'from-orange-400 to-amber-500 text-white',
  'from-teal-500 to-emerald-500 text-white',
  'from-sky-500 to-indigo-500 text-white',
  'from-rose-400 to-orange-500 text-white',
  'from-emerald-500 to-lime-500 text-stone-900',
  'from-amber-400 to-orange-500 text-stone-900',
];

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function CityAvatar({ city, diet, name, size = 'md' }: { city: string; diet: string; name: string; size?: 'sm' | 'md' }) {
  const meta = CITY_META[city.trim().toLowerCase()] || { code: city.slice(0, 3).toUpperCase() || 'TWG', Icon: Building2 };
  const palette = PALETTES[hashString(`${diet}:${name}`) % PALETTES.length];
  const Icon = meta.Icon;

  return (
    <div
      className={`rounded-2xl bg-gradient-to-br ${palette} shadow-sm border-2 border-stone-900/10 flex flex-col items-center justify-center shrink-0 select-none ${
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
