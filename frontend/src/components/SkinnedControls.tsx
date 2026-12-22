import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ShieldAlert } from 'lucide-react';
import { DietType } from '../types';

export interface SelectOption {
  value: string;
  label: string;
  badge?: string;
  icon?: React.ReactNode;
}

interface SkinnedSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  icon?: React.ReactNode;
  placeholder?: string;
  className?: string;
  compact?: boolean;
}

export function SkinnedSelect({
  value,
  onChange,
  options,
  icon,
  placeholder = 'Select...',
  className = '',
  compact = false,
}: SkinnedSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`tw-input tw-press flex items-center justify-between gap-2 text-left cursor-pointer ${compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5 text-xs sm:text-sm'
          } ${open ? 'border-orange-500 ring-4 ring-orange-500/15 bg-white' : ''}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {(selected?.icon || icon) && (
            <span className="text-orange-500 shrink-0">{selected?.icon || icon}</span>
          )}
          <span className={`font-semibold truncate ${selected ? 'text-stone-900' : 'text-stone-400'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-stone-400 shrink-0 transition-transform duration-200 ${open ? 'rotate-180 text-orange-500' : ''
            }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-stone-200/90 bg-white/95 backdrop-blur-md p-1.5 shadow-xl shadow-stone-900/10 animate-dropdown-in"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`tw-press w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs ${active
                  ? 'bg-orange-50 text-orange-700 font-bold'
                  : 'text-stone-700 hover:bg-stone-100/90 font-medium'
                  }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {opt.icon && (
                    <span className={`shrink-0 ${active ? 'text-orange-600' : 'text-stone-400'}`}>
                      {opt.icon}
                    </span>
                  )}
                  <span className="truncate">{opt.label}</span>
                  {opt.badge && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-stone-100 text-stone-500">
                      {opt.badge}
                    </span>
                  )}
                </span>
                {active && <Check className="h-3.5 w-3.5 text-orange-500 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const DIET_META: Array<{ value: DietType; label: string; dot: string; activeCls: string }> = [
  { value: 'veg', label: 'Veg', dot: 'bg-emerald-500', activeCls: 'border-emerald-400 bg-emerald-50 text-emerald-800 shadow-xs shadow-emerald-200/60' },
  { value: 'jain', label: 'Jain', dot: 'bg-sky-500', activeCls: 'border-sky-400 bg-sky-50 text-sky-800 shadow-xs shadow-sky-200/60' },
  { value: 'eggetarian', label: 'Egg', dot: 'bg-amber-400', activeCls: 'border-amber-400 bg-amber-50 text-amber-800 shadow-xs shadow-amber-200/60' },
  { value: 'nonveg', label: 'Non-Veg', dot: 'bg-red-500', activeCls: 'border-red-400 bg-red-50 text-red-800 shadow-xs shadow-red-200/60' },
];

export function DietSegment({
  value,
  onChange,
}: {
  value: DietType;
  onChange: (d: DietType) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {DIET_META.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`tw-press flex items-center justify-center gap-1.5 rounded-xl border-[1.5px] py-2 px-1 text-[11px] font-bold cursor-pointer ${active
              ? `${opt.activeCls} animate-chip-pop`
              : 'border-stone-200 bg-white/80 text-stone-600 hover:border-stone-300 hover:bg-stone-50'
              }`}
          >
            <span className={`h-2 w-2 rounded-full shrink-0 ${opt.dot} ${active ? 'ring-2 ring-white' : 'opacity-70'}`} />
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function AllergenChip({
  label,
  active,
  onToggle,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`tw-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border-[1.5px] cursor-pointer ${active
        ? 'bg-gradient-to-r from-red-50 to-rose-50 border-red-400 text-red-700 shadow-xs shadow-red-200/60 animate-chip-pop'
        : 'bg-white border-stone-200 text-stone-600 hover:border-orange-300 hover:text-stone-900 hover:bg-orange-50/40'
        }`}
    >
      {active ? (
        <ShieldAlert className="h-3 w-3 text-red-500 shrink-0" />
      ) : (
        <span className="h-1.5 w-1.5 rounded-full bg-stone-300 shrink-0" />
      )}
      <span className="capitalize">{label.replace('_', ' ')}</span>
    </button>
  );
}

export function SkinnedToggle({
  checked,
  onChange,
  label,
  sublabel,
  icon,
  tone = 'amber',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: React.ReactNode;
  sublabel?: string;
  icon?: React.ReactNode;
  tone?: 'amber' | 'emerald' | 'orange';
}) {
  const trackActive =
    tone === 'emerald' ? 'bg-emerald-500' : tone === 'orange' ? 'bg-orange-500' : 'bg-amber-500';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`tw-press w-full flex items-center justify-between gap-3 rounded-xl border-[1.5px] px-3 py-2.5 text-left cursor-pointer ${checked
        ? tone === 'emerald'
          ? 'border-emerald-300 bg-emerald-50/70'
          : tone === 'orange'
            ? 'border-orange-300 bg-orange-50/70'
            : 'border-amber-300 bg-amber-50/80'
        : 'border-stone-200 bg-white hover:border-stone-300'
        }`}
    >
      <div className="flex items-start gap-2 min-w-0">
        {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
        <div className="min-w-0">
          <div className="text-xs font-semibold text-stone-800 leading-snug">{label}</div>
          {sublabel && <div className="text-[11px] text-stone-500 mt-0.5 leading-snug">{sublabel}</div>}
        </div>
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${checked ? trackActive : 'bg-stone-300'
          }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${checked ? 'translate-x-4.5' : 'translate-x-1'
            }`}
        />
      </span>
    </button>
  );
}

export function AnimatedModal({
  onClose,
  children,
  maxWidth = 'max-w-md',
}: {
  onClose: () => void;
  children: (requestClose: () => void) => React.ReactNode;
  maxWidth?: string;
}) {
  const [closing, setClosing] = useState(false);

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, 180);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closing]);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain p-3 sm:p-4 bg-stone-900/45 backdrop-blur-sm ${closing ? 'animate-backdrop-out' : 'animate-backdrop-in'
        }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        className={`relative my-auto w-full ${maxWidth} rounded-3xl border border-white/80 bg-white/95 backdrop-blur-xl shadow-2xl shadow-stone-900/20 overflow-visible ${closing ? 'animate-modal-out' : 'animate-modal-in'
          }`}
      >
        {children(requestClose)}
      </div>
    </div>
  );
}

export function AnimatedDrawer({
  onClose,
  children,
}: {
  onClose: () => void;
  children: (requestClose: () => void) => React.ReactNode;
}) {
  const [closing, setClosing] = useState(false);

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, 195);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closing]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className={`fixed inset-0 bg-stone-900/40 backdrop-blur-xs ${closing ? 'animate-backdrop-out' : 'animate-backdrop-in'
          }`}
        onClick={requestClose}
      />
      <aside
        className={`relative z-10 w-full max-w-md h-full bg-white/95 backdrop-blur-xl border-l border-stone-200 shadow-2xl flex flex-col ${closing ? 'animate-drawer-out' : 'animate-drawer-in'
          }`}
      >
        {children(requestClose)}
      </aside>
    </div>
  );
}
