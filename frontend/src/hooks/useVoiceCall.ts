import { useCallback, useEffect, useRef, useState } from 'react';
import { speakGenieText, transcribeAudio } from '../api';
import { getSavedVoice } from '../voice';

export type CallPhase =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'user_speaking'
  | 'thinking'
  | 'speaking'
  | 'muted';

export interface VoiceCallOptions {
  token: string | null;
  onUserUtterance: (text: string) => void;
  onInterruptAgent?: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function stripForSpeech(text: string): string {
  return text
    .replace(/[*_`~#]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[—–]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ACK_FILLERS = [
  'Hmm hmm, one sec.',
  'Got it, let me check.',
  'Okay, on it.',
  'Alright, give me a second.',
];

const SILENCE_FILLERS = [
  'Hmm, still looking...',
  'Just checking the best options for you...',
  'Almost got it...',
];

const FOUND_FILLERS = [
  'Aha, found it!',
  'Ooh, found some nice picks!',
  'Nice, I see a few good options!',
];

const TOOL_FILLERS: Record<string, string[]> = {
  search_restaurants: [
    'Going through the restaurants nearby...',
    'Checking what is open around you...',
    'Scanning a few good spots...',
  ],
  get_menu: [
    'Flipping through the menu...',
    'Let me peek at their dishes...',
    'Checking prices and spice levels...',
  ],
  add_to_cart: [
    'Adding that to your basket...',
    'Popping that into your cart...',
  ],
  view_cart: [
    'Checking your basket...',
    'Taking a quick look at your cart...',
  ],
  preview_order: [
    'Putting together your order summary...',
    'Checking the final total and ETA...',
  ],
  place_order: [
    'Placing your order now...',
  ],
  track_order: [
    'Checking where your order is...',
  ],
  cancel_order: [
    'Cancelling that order for you...',
  ],
};

function pickRandom(items: string[], last?: string): string {
  if (items.length <= 1) return items[0] || '';
  const candidates = last ? items.filter((i) => i !== last) : items;
  return candidates[Math.floor(Math.random() * candidates.length)] || items[0];
}

// Session-scoped cache so each filler phrase is synthesized with the chosen voice at most once.
const fillerAudioCache = new Map<string, string>();

const SPEECH_HOLD_MS = 180;
const SILENCE_HANG_MS = 1150;
const MIN_UTTERANCE_MS = 350;
const NOISE_FLOOR_MULTIPLIER = 2.6;
const MIN_SPEECH_RMS = 0.022;
const BARGE_IN_MULTIPLIER = 3.4;
const BARGE_IN_MIN_RMS = 0.045;

export function useVoiceCall({ token, onUserUtterance, onInterruptAgent }: VoiceCallOptions) {
  const [isOpen, setIsOpen] = useState(false);
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [inputLevel, setInputLevel] = useState(0);
  const [liveUserText, setLiveUserText] = useState('');
  const [genieCaption, setGenieCaption] = useState('');
  const [fillerCaption, setFillerCaption] = useState('');
  const [activeToolLabel, setActiveToolLabel] = useState('');
  const [error, setError] = useState('');

  const isOpenRef = useRef(false);
  const phaseRef = useRef<CallPhase>('idle');
  const mutedRef = useRef(false);
  const tokenRef = useRef(token);
  const onUtteranceRef = useRef(onUserUtterance);
  const onInterruptRef = useRef(onInterruptAgent);
  tokenRef.current = token;
  onUtteranceRef.current = onUserUtterance;
  onInterruptRef.current = onInterruptAgent;

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const callTimerRef = useRef<number | null>(null);
  const silenceFillerTimerRef = useRef<number | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const speechTranscriptRef = useRef('');
  const speechInterimRef = useRef('');
  const finalStopDiscardRef = useRef(false);

  const noiseFloorRef = useRef(0.008);
  const calibrationSamplesRef = useRef<number[]>([]);
  const speechStartAtRef = useRef<number | null>(null);
  const lastVoiceAtRef = useRef<number>(0);
  const candidateSpeechAtRef = useRef<number | null>(null);
  const utteranceTurnIdRef = useRef(0);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const fillerPlayingRef = useRef(false);
  const lastFillerRef = useRef('');
  const lastFillerAtRef = useRef(0);
  const hasPlayedFoundRef = useRef(false);
  const mimeTypeRef = useRef('');

  const setPhaseSync = useCallback((next: CallPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceFillerTimerRef.current !== null) {
      window.clearTimeout(silenceFillerTimerRef.current);
      silenceFillerTimerRef.current = null;
    }
  }, []);

  const stopAudioPlayback = useCallback((keepPhase = false) => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    fillerPlayingRef.current = false;
    if (!keepPhase && isOpenRef.current) {
      setPhaseSync(mutedRef.current ? 'muted' : 'listening');
    }
  }, [setPhaseSync]);

  const stopCapture = useCallback((discard: boolean) => {
    finalStopDiscardRef.current = discard;
    if (recognitionRef.current) {
      try {
        if (discard) recognitionRef.current.abort();
        else recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const playCachedFiller = useCallback(async (phrase: string) => {
    if (!isOpenRef.current || !phrase) return;
    if (phaseRef.current === 'speaking' || phaseRef.current === 'user_speaking') return;

    const now = Date.now();
    // Throttle fillers slightly so they sound natural, never spammy.
    if (now - lastFillerAtRef.current < 1600 && fillerPlayingRef.current) return;

    lastFillerRef.current = phrase;
    lastFillerAtRef.current = now;
    setFillerCaption(phrase);

    // Cancel any previous filler only (do not interrupt real Genie reply).
    if (fillerPlayingRef.current) {
      stopAudioPlayback(true);
    }

    const voice = getSavedVoice();
    const cacheKey = `${voice}:${phrase}`;
    fillerPlayingRef.current = true;

    const playBlobUrl = (url: string) => {
      if (!isOpenRef.current || phaseRef.current !== 'thinking') {
        fillerPlayingRef.current = false;
        return;
      }
      const audio = new Audio(url);
      audioElRef.current = audio;
      audio.onended = () => {
        if (audioElRef.current === audio) audioElRef.current = null;
        fillerPlayingRef.current = false;
      };
      audio.onerror = () => {
        if (audioElRef.current === audio) audioElRef.current = null;
        fillerPlayingRef.current = false;
      };
      void audio.play().catch(() => {
        fillerPlayingRef.current = false;
      });
    };

    const cached = fillerAudioCache.get(cacheKey);
    if (cached) {
      playBlobUrl(cached);
      return;
    }

    const fallbackSpeechSynth = () => {
      // Skip robotic browser speechSynthesis for short fillers; keep the caption instead.
      fillerPlayingRef.current = false;
    };

    const t = tokenRef.current;
    if (!t) {
      fallbackSpeechSynth();
      return;
    }

    const ctrl = new AbortController();
    ttsAbortRef.current = ctrl;
    try {
      const blob = await speakGenieText(t, phrase, voice, ctrl.signal);
      if (ctrl.signal.aborted) {
        fillerPlayingRef.current = false;
        return;
      }
      const url = URL.createObjectURL(blob);
      fillerAudioCache.set(cacheKey, url);
      playBlobUrl(url);
    } catch {
      if (!ctrl.signal.aborted) {
        fallbackSpeechSynth();
      } else {
        fillerPlayingRef.current = false;
      }
    }
  }, [stopAudioPlayback]);

  const scheduleSilenceFiller = useCallback(() => {
    clearSilenceTimer();
    silenceFillerTimerRef.current = window.setTimeout(() => {
      if (!isOpenRef.current || phaseRef.current !== 'thinking') return;
      if (!fillerPlayingRef.current) {
        void playCachedFiller(pickRandom(SILENCE_FILLERS, lastFillerRef.current));
      }
      scheduleSilenceFiller();
    }, 3800);
  }, [clearSilenceTimer, playCachedFiller]);

  const submitTranscript = useCallback((text: string) => {
    const cleaned = text.trim();
    if (!cleaned || !isOpenRef.current) {
      if (isOpenRef.current && !mutedRef.current) {
        setPhaseSync('listening');
      }
      return;
    }
    setLiveUserText(cleaned);
    setGenieCaption('');
    setActiveToolLabel('');
    hasPlayedFoundRef.current = false;
    setPhaseSync('thinking');

    // Quick natural backchannel while Genie spins up.
    void playCachedFiller(pickRandom(ACK_FILLERS, lastFillerRef.current));
    scheduleSilenceFiller();

    onUtteranceRef.current(cleaned);
  }, [playCachedFiller, scheduleSilenceFiller, setPhaseSync]);

  const startUtteranceCapture = useCallback(() => {
    const turnId = ++utteranceTurnIdRef.current;
    speechTranscriptRef.current = '';
    speechInterimRef.current = '';
    recChunksRef.current = [];
    finalStopDiscardRef.current = false;

    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (SpeechRecognitionCtor) {
      try {
        const rec = new SpeechRecognitionCtor();
        rec.lang = 'en-IN';
        rec.interimResults = true;
        rec.continuous = true;
        rec.maxAlternatives = 1;
        recognitionRef.current = rec;
        rec.onresult = (event) => {
          let committed = speechTranscriptRef.current;
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const txt = res[0]?.transcript || '';
            if (res.isFinal) committed = `${committed} ${txt}`.trim();
            else interim += txt;
          }
          speechTranscriptRef.current = committed;
          speechInterimRef.current = interim.trim();
          setLiveUserText(`${committed} ${interim}`.trim());
        };
        rec.onerror = () => {
          // Recorder fallback below will handle transcription if needed.
        };
        rec.start();
      } catch {
        recognitionRef.current = null;
      }
    }

    const stream = streamRef.current;
    if (stream && typeof MediaRecorder !== 'undefined') {
      try {
        const mimeType = mimeTypeRef.current;
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        recorderRef.current = recorder;
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
        };
        recorder.onstop = async () => {
          if (turnId !== utteranceTurnIdRef.current) return;
          const discard = finalStopDiscardRef.current;
          const blobs = [...recChunksRef.current];
          recChunksRef.current = [];
          const webSpeechText = `${speechTranscriptRef.current} ${speechInterimRef.current}`.trim();
          if (discard || !isOpenRef.current) return;

          if (webSpeechText) {
            submitTranscript(webSpeechText);
            return;
          }

          if (blobs.length > 0 && tokenRef.current) {
            setPhaseSync('thinking');
            setFillerCaption('Hmm, listening closely...');
            try {
              const blob = new Blob(blobs, { type: mimeType || 'audio/webm' });
              const ext = mimeType.includes('mp4') ? 'speech.mp4' : 'speech.webm';
              const text = await transcribeAudio(tokenRef.current, blob, ext);
              if (turnId !== utteranceTurnIdRef.current || !isOpenRef.current) return;
              if (text) {
                submitTranscript(text);
              } else {
                setFillerCaption('');
                setPhaseSync(mutedRef.current ? 'muted' : 'listening');
              }
            } catch {
              if (isOpenRef.current && !mutedRef.current) {
                setFillerCaption('');
                setPhaseSync('listening');
              }
            }
          } else if (isOpenRef.current && !mutedRef.current) {
            setPhaseSync('listening');
          }
        };
        recorder.start(250);
      } catch {
        recorderRef.current = null;
      }
    }
  }, [setPhaseSync, submitTranscript]);

  const handleBargeIn = useCallback(() => {
    clearSilenceTimer();
    stopAudioPlayback(true);
    setFillerCaption('');
    onInterruptRef.current?.();
  }, [clearSilenceTimer, stopAudioPlayback]);

  const startVadLoop = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Float32Array(analyser.fftSize);

    const tick = () => {
      if (!isOpenRef.current) return;
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        sum += data[i] * data[i];
      }
      const rms = Math.sqrt(sum / data.length);
      const normalized = Math.min(1, rms * 10);
      setInputLevel(mutedRef.current ? 0 : normalized);

      const now = performance.now();
      if (calibrationSamplesRef.current.length < 24) {
        calibrationSamplesRef.current.push(rms);
        if (calibrationSamplesRef.current.length === 24) {
          const sorted = [...calibrationSamplesRef.current].sort((a, b) => a - b);
          const median = sorted[Math.floor(sorted.length / 2)] || 0.006;
          noiseFloorRef.current = Math.max(0.004, Math.min(0.02, median));
          if (phaseRef.current === 'connecting') {
            setPhaseSync(mutedRef.current ? 'muted' : 'listening');
          }
        }
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      if (!mutedRef.current) {
        const speechThresh = Math.max(MIN_SPEECH_RMS, noiseFloorRef.current * NOISE_FLOOR_MULTIPLIER);
        const bargeThresh = Math.max(BARGE_IN_MIN_RMS, noiseFloorRef.current * BARGE_IN_MULTIPLIER);
        const currentPhase = phaseRef.current;

        if (currentPhase === 'listening') {
          if (rms > speechThresh) {
            if (candidateSpeechAtRef.current === null) candidateSpeechAtRef.current = now;
            if (now - candidateSpeechAtRef.current >= SPEECH_HOLD_MS) {
              candidateSpeechAtRef.current = null;
              speechStartAtRef.current = now;
              lastVoiceAtRef.current = now;
              setLiveUserText('');
              setFillerCaption('');
              setPhaseSync('user_speaking');
              startUtteranceCapture();
            }
          } else {
            candidateSpeechAtRef.current = null;
            // Gently adapt noise floor downward when quiet
            noiseFloorRef.current = noiseFloorRef.current * 0.995 + rms * 0.005;
          }
        } else if (currentPhase === 'speaking' || currentPhase === 'thinking') {
          // Allow user barge-in when speaking clearly over Genie or filler.
          if (rms > bargeThresh) {
            if (candidateSpeechAtRef.current === null) candidateSpeechAtRef.current = now;
            if (now - candidateSpeechAtRef.current >= SPEECH_HOLD_MS + 120) {
              candidateSpeechAtRef.current = null;
              handleBargeIn();
              speechStartAtRef.current = now;
              lastVoiceAtRef.current = now;
              setLiveUserText('');
              setPhaseSync('user_speaking');
              startUtteranceCapture();
            }
          } else {
            candidateSpeechAtRef.current = null;
          }
        } else if (currentPhase === 'user_speaking') {
          if (rms > speechThresh * 0.85) {
            lastVoiceAtRef.current = now;
          } else if (now - lastVoiceAtRef.current >= SILENCE_HANG_MS) {
            const dur = now - (speechStartAtRef.current || now);
            speechStartAtRef.current = null;
            const discard = dur < MIN_UTTERANCE_MS;
            stopCapture(discard);
            if (discard) {
              setPhaseSync(mutedRef.current ? 'muted' : 'listening');
            }
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [handleBargeIn, setPhaseSync, startUtteranceCapture, stopCapture]);

  const endCall = useCallback(() => {
    isOpenRef.current = false;
    setIsOpen(false);
    clearSilenceTimer();
    stopCapture(true);
    stopAudioPlayback(true);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setPhaseSync('idle');
    setInputLevel(0);
    setLiveUserText('');
    setGenieCaption('');
    setFillerCaption('');
    setActiveToolLabel('');
    setMuted(false);
    mutedRef.current = false;
    setDurationSec(0);
  }, [clearSilenceTimer, setPhaseSync, stopAudioPlayback, stopCapture]);

  const startCall = useCallback(async () => {
    if (!tokenRef.current) {
      setError('Please sign in to start a voice call with Genie.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is not supported in this browser.');
      return;
    }
    setError('');
    setDurationSec(0);
    setLiveUserText('');
    setGenieCaption('');
    setFillerCaption('');
    setActiveToolLabel('');
    setMuted(false);
    mutedRef.current = false;
    calibrationSamplesRef.current = [];
    isOpenRef.current = true;
    setIsOpen(true);
    setPhaseSync('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!isOpenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      if (typeof MediaRecorder !== 'undefined') {
        mimeTypeRef.current = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : '';
      }

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      analyserRef.current = analyser;

      callTimerRef.current = window.setInterval(() => {
        setDurationSec((s) => s + 1);
      }, 1000);

      // Silently pre-warm top fillers once per session with the real TTS voice (zero robotic fallback).
      const t = tokenRef.current;
      if (t) {
        const voice = getSavedVoice();
        const warmPhrases = [
          'Hmm hmm, one sec.',
          'Going through the restaurants nearby...',
          'Aha, found it!',
        ];
        warmPhrases.forEach((p) => {
          const key = `${voice}:${p}`;
          if (!fillerAudioCache.has(key)) {
            void speakGenieText(t, p, voice)
              .then((blob) => {
                if (!fillerAudioCache.has(key)) {
                  fillerAudioCache.set(key, URL.createObjectURL(blob));
                }
              })
              .catch(() => undefined);
          }
        });
      }

      startVadLoop();
    } catch {
      setError('Microphone permission denied. Allow mic access to start a voice call.');
      endCall();
    }
  }, [endCall, setPhaseSync, startVadLoop]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    if (next && phaseRef.current === 'user_speaking') {
      stopCapture(true);
      setPhaseSync('muted');
    } else if (next && phaseRef.current === 'listening') {
      setPhaseSync('muted');
    } else if (!next && phaseRef.current === 'muted') {
      setPhaseSync('listening');
    }
  }, [setPhaseSync, stopCapture]);

  const notifyToolStart = useCallback((toolName: string, label?: string) => {
    if (!isOpenRef.current || phaseRef.current !== 'thinking') return;
    setActiveToolLabel(label || toolName.replace(/_/g, ' '));
    const options = TOOL_FILLERS[toolName];
    if (options && options.length > 0 && !fillerPlayingRef.current) {
      void playCachedFiller(pickRandom(options, lastFillerRef.current));
    }
    scheduleSilenceFiller();
  }, [playCachedFiller, scheduleSilenceFiller]);

  const notifyCardsFound = useCallback(() => {
    if (!isOpenRef.current || phaseRef.current !== 'thinking' || hasPlayedFoundRef.current) return;
    hasPlayedFoundRef.current = true;
    if (!fillerPlayingRef.current) {
      void playCachedFiller(pickRandom(FOUND_FILLERS, lastFillerRef.current));
    }
  }, [playCachedFiller]);

  const speakReply = useCallback(async (text: string) => {
    if (!isOpenRef.current) return;
    clearSilenceTimer();
    const cleaned = stripForSpeech(text);
    if (!cleaned) {
      setFillerCaption('');
      setPhaseSync(mutedRef.current ? 'muted' : 'listening');
      return;
    }

    stopAudioPlayback(true);
    setFillerCaption('');
    setActiveToolLabel('');
    setGenieCaption(cleaned);
    setPhaseSync('speaking');

    const finishSpeaking = () => {
      if (!isOpenRef.current) return;
      setPhaseSync(mutedRef.current ? 'muted' : 'listening');
    };

    const fallbackBrowserTts = () => {
      if (!isOpenRef.current) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        finishSpeaking();
        return;
      }
      const utter = new SpeechSynthesisUtterance(cleaned);
      utter.lang = 'en-IN';
      utter.rate = 1.05;
      utter.onend = finishSpeaking;
      utter.onerror = finishSpeaking;
      window.speechSynthesis.speak(utter);
    };

    const t = tokenRef.current;
    if (!t) {
      fallbackBrowserTts();
      return;
    }

    const ctrl = new AbortController();
    ttsAbortRef.current = ctrl;
    try {
      const blob = await speakGenieText(t, cleaned, getSavedVoice(), ctrl.signal);
      if (ctrl.signal.aborted || !isOpenRef.current) return;
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioElRef.current = audio;
      audio.onended = () => {
        if (audioUrlRef.current === url) {
          URL.revokeObjectURL(url);
          audioUrlRef.current = null;
        }
        if (audioElRef.current === audio) audioElRef.current = null;
        finishSpeaking();
      };
      audio.onerror = () => fallbackBrowserTts();
      await audio.play();
    } catch {
      if (!ctrl.signal.aborted) fallbackBrowserTts();
    }
  }, [clearSilenceTimer, setPhaseSync, stopAudioPlayback]);

  useEffect(() => {
    return () => {
      endCall();
    };
  }, [endCall]);

  return {
    isOpen,
    phase,
    muted,
    durationSec,
    inputLevel,
    liveUserText,
    genieCaption,
    fillerCaption,
    activeToolLabel,
    error,
    setError,
    startCall,
    endCall,
    toggleMute,
    interrupt: handleBargeIn,
    notifyToolStart,
    notifyCardsFound,
    speakReply,
  };
}
