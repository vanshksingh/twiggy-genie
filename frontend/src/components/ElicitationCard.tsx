import { useState } from 'react';
import { ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { ElicitationPrompt, UserProfile } from '../types';
import { AllergenChip } from './SkinnedControls';

interface ElicitationCardProps {
  token: string;
  prompt: ElicitationPrompt;
  onProfileUpdated: (u: UserProfile) => void;
  onRetryConfirm: (prompt: ElicitationPrompt) => void;
}

export function ElicitationCard({
  token,
  prompt,
  onProfileUpdated,
  onRetryConfirm,
}: ElicitationCardProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState('');

  if (prompt.kind === 'allergens') {
    const list = prompt.supported_allergens || ['peanut', 'dairy', 'gluten', 'soy', 'shellfish', 'tree_nut', 'egg'];
    const toggle = (a: string) => setSelected((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));
    const save = async () => {
      setSaving(true);
      setErr('');
      try {
        const updated = await apiFetch<UserProfile>(
          '/api/auth/profile',
          { method: 'PUT', body: JSON.stringify({ allergens: selected }) },
          token,
        );
        setSaved(true);
        onProfileUpdated(updated);
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not save allergies');
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="mt-2 max-w-md rounded-2xl border-[1.5px] border-amber-300 bg-gradient-to-br from-amber-50/90 to-white p-4 shadow-md shadow-amber-200/40 space-y-3 animate-step-in">
        <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
          <div className="h-6 w-6 rounded-lg bg-amber-100 flex items-center justify-center">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
          </div>
          Confirm Food Allergies
        </div>
        <p className="text-[11px] text-stone-700 leading-relaxed">{prompt.message}</p>
        {saved ? (
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 animate-bubble-pop">
            <ShieldCheck className="h-4 w-4" /> Saved! Try adding your dish again.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {list.map((a) => (
                <AllergenChip key={a} label={a} active={selected.includes(a)} onToggle={() => toggle(a)} />
              ))}
            </div>
            {err && <p className="text-[11px] text-red-700 font-medium">{err}</p>}
            <button
              type="button"
              disabled={saving}
              onClick={save}
              className="tw-btn-primary w-full rounded-xl py-2.5 text-xs font-extrabold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : selected.length === 0 ? 'Confirm No Allergies' : 'Save & Confirm Allergies'}
            </button>
          </>
        )}
      </div>
    );
  }

  // URL-mode Human Approval Card
  return (
    <div className="mt-2 max-w-md rounded-2xl border-[1.5px] border-orange-300 bg-gradient-to-br from-orange-50/90 to-white p-4 shadow-md shadow-orange-200/40 space-y-3 animate-step-in">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs font-extrabold text-orange-900">
          <div className="h-6 w-6 rounded-lg bg-orange-100 flex items-center justify-center">
            <ShieldAlert className="h-3.5 w-3.5 text-orange-600" />
          </div>
          Human Approval Required
        </span>
        {typeof prompt.total === 'number' && (
          <span className="text-sm font-black text-stone-900">₹{prompt.total}</span>
        )}
      </div>
      <p className="text-[11px] text-stone-700 leading-relaxed">{prompt.message}</p>
      <div className="flex flex-wrap gap-2">
        {prompt.approval_url && (
          <a
            href={prompt.approval_url}
            target="_blank"
            rel="noreferrer"
            className="tw-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open Approval Page
          </a>
        )}
        <button
          type="button"
          onClick={() => onRetryConfirm(prompt)}
          className="tw-press rounded-xl border border-stone-200 bg-white hover:border-orange-300 hover:bg-orange-50/50 px-3.5 py-2 text-xs font-bold text-stone-800 cursor-pointer"
        >
          I Approved, Retry Order
        </button>
      </div>
    </div>
  );
}
