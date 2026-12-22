import { useState } from 'react';
import { Mic, MicOff, PhoneOff, Square } from 'lucide-react';
import type { CallPhase } from '../hooks/useVoiceCall';

interface VoiceCallOverlayProps {
  isOpen: boolean;
  phase: CallPhase;
  muted: boolean;
  durationSec: number;
  inputLevel: number;
  liveUserText: string;
  genieCaption: string;
  fillerCaption: string;
  activeToolLabel: string;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onEndCall: () => void;
}

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function VoiceCallOverlay({
  isOpen,
  phase,
  muted,
  durationSec,
  inputLevel,
  fillerCaption,
  activeToolLabel,
  onToggleMute,
  onInterrupt,
  onEndCall,
}: VoiceCallOverlayProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!isOpen) return null;

  const statusText =
    phase === 'connecting'
      ? 'Connecting...'
      : phase === 'muted'
        ? 'Muted'
        : phase === 'user_speaking'
          ? 'Listening...'
          : phase === 'thinking'
            ? fillerCaption || activeToolLabel || 'Hmm, checking...'
            : phase === 'speaking'
              ? 'Speaking'
              : 'Live';

  const haloGradient =
    phase === 'speaking'
      ? 'from-orange-400 via-amber-300 to-rose-400'
      : phase === 'thinking'
        ? 'from-amber-300 via-orange-300 to-sky-300'
        : phase === 'user_speaking'
          ? 'from-emerald-400 via-teal-300 to-sky-400'
          : phase === 'muted'
            ? 'from-stone-300 via-stone-200 to-stone-300'
            : 'from-sky-400 via-cyan-300 to-orange-300';

  const ringScale =
    phase === 'user_speaking'
      ? 1 + Math.min(0.28, inputLevel * 0.35)
      : phase === 'speaking'
        ? 1.07
        : 1;

  const mascotSrc = imgFailed ? '/assets/genie-wave.png' : '/assets/genie-phone.png';

  return (
    <div
      className="pointer-events-none flex flex-col items-center justify-center mb-3 tw-voice-pop select-none"
      aria-live="polite"
    >
      {/* Floating transparent Genie over organic breathing glow (chat stays live & scrollable behind!) */}
      <div className="pointer-events-auto relative flex items-center justify-center h-32 w-32">
        {/* Soft outer organic breathing blob */}
        <div
          className={`absolute inset-2 bg-gradient-to-tr ${haloGradient} opacity-45 blur-xl tw-voice-blob transition-transform duration-100`}
          style={{ transform: `scale(${ringScale + 0.1})` }}
          aria-hidden="true"
        />
        {/* Subtle translucent halo ring */}
        <div
          className={`absolute inset-3 rounded-full bg-gradient-to-tr ${haloGradient} opacity-25 transition-transform duration-100`}
          style={{ transform: `scale(${ringScale})` }}
          aria-hidden="true"
        />
        {/* Transparent floating Genie mascot */}
        <img
          src={mascotSrc}
          alt="Genie on live voice call"
          onError={() => setImgFailed(true)}
          className={`relative z-10 h-28 w-28 object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.22)] tw-genie-phone-loop ${
            phase === 'muted' ? 'grayscale opacity-70' : ''
          }`}
        />

        {/* Tiny floating status dot + timer badge */}
        <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap inline-flex items-center gap-1.5 rounded-full border border-stone-200/90 bg-white/95 backdrop-blur px-2.5 py-0.5 text-[10.5px] font-bold text-stone-700 shadow-sm">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              phase === 'muted'
                ? 'bg-red-500'
                : phase === 'user_speaking'
                  ? 'bg-emerald-500 animate-pulse'
                  : phase === 'speaking'
                    ? 'bg-orange-500 animate-pulse'
                    : phase === 'thinking'
                      ? 'bg-amber-500 animate-pulse'
                      : 'bg-sky-500'
            }`}
          />
          <span className="max-w-[140px] truncate">{statusText}</span>
          <span className="font-mono text-[10px] text-stone-400">{formatTimer(durationSec)}</span>
        </div>
      </div>

      {/* Subtle mini call controls pill right beneath the blob */}
      <div className="pointer-events-auto mt-3 inline-flex items-center gap-1.5 rounded-full border border-stone-200/80 bg-white/90 backdrop-blur px-2 py-1 shadow-sm">
        <button
          type="button"
          onClick={onToggleMute}
          className={`h-7 w-7 rounded-full flex items-center justify-center transition cursor-pointer ${
            muted ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'
          }`}
          title={muted ? 'Unmute mic' : 'Mute mic'}
          aria-label={muted ? 'Unmute mic' : 'Mute mic'}
        >
          {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
        </button>

        {(phase === 'speaking' || phase === 'thinking') && (
          <button
            type="button"
            onClick={onInterrupt}
            className="h-7 w-7 rounded-full bg-orange-100 text-orange-700 hover:bg-orange-200 flex items-center justify-center transition cursor-pointer"
            title="Interrupt Genie"
            aria-label="Interrupt Genie"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        )}

        <button
          type="button"
          onClick={onEndCall}
          className="h-7 px-2.5 rounded-full bg-red-500 hover:bg-red-600 text-white inline-flex items-center gap-1 text-[11px] font-bold transition cursor-pointer"
          title="End voice mode"
          aria-label="End voice mode"
        >
          <PhoneOff className="h-3 w-3" /> End
        </button>
      </div>
    </div>
  );
}
