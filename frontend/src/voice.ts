export const VOICE_STORAGE_KEY = 'twiggy_voice';
export const DEFAULT_VOICE_ID = 'cedar';

export interface VoiceOption {
  id: string;
  label: string;
  hint: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  { id: 'cedar', label: 'Cedar', hint: 'Default · Warm' },
  { id: 'marin', label: 'Marin', hint: 'Bright · Crisp' },
  { id: 'coral', label: 'Coral', hint: 'Friendly' },
  { id: 'alloy', label: 'Alloy', hint: 'Balanced' },
  { id: 'ash', label: 'Ash', hint: 'Steady' },
  { id: 'ballad', label: 'Ballad', hint: 'Smooth' },
  { id: 'echo', label: 'Echo', hint: 'Calm' },
  { id: 'fable', label: 'Fable', hint: 'Expressive' },
  { id: 'nova', label: 'Nova', hint: 'Upbeat' },
  { id: 'onyx', label: 'Onyx', hint: 'Deep' },
  { id: 'sage', label: 'Sage', hint: 'Soft' },
  { id: 'shimmer', label: 'Shimmer', hint: 'Light' },
  { id: 'verse', label: 'Verse', hint: 'Dynamic' },
];

export function getSavedVoice(): string {
  try {
    const saved = (localStorage.getItem(VOICE_STORAGE_KEY) || '').trim().toLowerCase();
    if (saved && VOICE_OPTIONS.some((v) => v.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_VOICE_ID;
}

export function setSavedVoice(voiceId: string): void {
  try {
    const normalized = voiceId.trim().toLowerCase();
    if (VOICE_OPTIONS.some((v) => v.id === normalized)) {
      localStorage.setItem(VOICE_STORAGE_KEY, normalized);
    }
  } catch {
    // ignore storage errors
  }
}
