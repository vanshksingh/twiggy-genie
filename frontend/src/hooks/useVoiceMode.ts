import { useCallback, useEffect, useRef, useState } from 'react';
import { speakGenieText, transcribeAudio } from '../api';
import { getSavedVoice } from '../voice';

export type VoiceState = 'idle' | 'listening' | 'transcribing' | 'speaking';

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
    .replace(/\s+/g, ' ')
    .trim();
}

export function useVoiceMode(
  token: string | null,
  onFinalTranscript: (text: string) => void,
) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const finalTextRef = useRef('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const releaseMedia = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  const stopSpeaking = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
    setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, []);

  const cancelListening = useCallback(() => {
    cancelledRef.current = true;
    finalTextRef.current = '';
    setLiveTranscript('');
    setVoiceError('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    releaseMedia();
    setVoiceState('idle');
  }, []);

  const finishListening = useCallback(() => {
    cancelledRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const startMediaRecorderFallback = useCallback(async () => {
    if (!token) {
      setVoiceError('Please sign in to use voice mode.');
      setVoiceState('idle');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Microphone recording is not supported in this browser.');
      setVoiceState('idle');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        const blobs = [...chunksRef.current];
        chunksRef.current = [];
        releaseMedia();
        if (wasCancelled || blobs.length === 0) {
          setVoiceState('idle');
          return;
        }
        setVoiceState('transcribing');
        try {
          const blob = new Blob(blobs, { type: mimeType || 'audio/webm' });
          const text = await transcribeAudio(token, blob, mimeType.includes('mp4') ? 'speech.mp4' : 'speech.webm');
          if (text) {
            setLiveTranscript('');
            setAutoSpeakReplies(true);
            setVoiceState('idle');
            onFinalRef.current(text);
          } else {
            setVoiceError("I didn't catch that. Try speaking a bit closer.");
            setVoiceState('idle');
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Could not transcribe audio.');
          setVoiceState('idle');
        }
      };

      recorder.start();
      setVoiceState('listening');
    } catch {
      releaseMedia();
      setVoiceError('Microphone permission denied. Allow mic access to speak.');
      setVoiceState('idle');
    }
  }, [token]);

  const startListening = useCallback(() => {
    stopSpeaking();
    setVoiceError('');
    setLiveTranscript('');
    finalTextRef.current = '';
    cancelledRef.current = false;

    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      rec.onresult = (event) => {
        let interim = '';
        let committed = finalTextRef.current;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const txt = res[0]?.transcript || '';
          if (res.isFinal) {
            committed = `${committed} ${txt}`.trim();
          } else {
            interim += txt;
          }
        }
        finalTextRef.current = committed;
        setLiveTranscript(`${committed} ${interim}`.trim());
      };

      rec.onerror = (event) => {
        if (cancelledRef.current) return;
        recognitionRef.current = null;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError('Microphone permission denied. Allow mic access to speak.');
          setVoiceState('idle');
        } else if (event.error === 'no-speech') {
          setVoiceError("I didn't hear anything. Tap Speak to try again.");
          setVoiceState('idle');
        } else {
          // Gracefully fall back to server OpenAI STT if Web Speech fails.
          void startMediaRecorderFallback();
        }
      };

      rec.onend = () => {
        const text = (finalTextRef.current || '').trim();
        const wasCancelled = cancelledRef.current;
        recognitionRef.current = null;
        if (wasCancelled) {
          setVoiceState('idle');
          return;
        }
        if (text) {
          setLiveTranscript('');
          finalTextRef.current = '';
          setAutoSpeakReplies(true);
          setVoiceState('idle');
          onFinalRef.current(text);
        } else {
          setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
        }
      };

      rec.start();
      setVoiceState('listening');
    } catch {
      recognitionRef.current = null;
      void startMediaRecorderFallback();
    }
  }, [startMediaRecorderFallback, stopSpeaking]);

  const speak = useCallback(
    async (text: string, msgId?: string) => {
      const cleaned = stripForSpeech(text);
      if (!cleaned) return;
      stopSpeaking();
      setVoiceState('speaking');
      setSpeakingMsgId(msgId || null);

      const fallbackBrowserTts = () => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          setSpeakingMsgId(null);
          setVoiceState('idle');
          return;
        }
        const utter = new SpeechSynthesisUtterance(cleaned);
        utter.lang = 'en-IN';
        utter.rate = 1.03;
        utter.onend = () => {
          setSpeakingMsgId(null);
          setVoiceState('idle');
        };
        utter.onerror = () => {
          setSpeakingMsgId(null);
          setVoiceState('idle');
        };
        window.speechSynthesis.speak(utter);
      };

      if (!token) {
        fallbackBrowserTts();
        return;
      }

      const ctrl = new AbortController();
      ttsAbortRef.current = ctrl;
      try {
        const blob = await speakGenieText(token, cleaned, getSavedVoice(), ctrl.signal);
        if (ctrl.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          if (audioUrlRef.current) {
            URL.revokeObjectURL(audioUrlRef.current);
            audioUrlRef.current = null;
          }
          audioRef.current = null;
          setSpeakingMsgId(null);
          setVoiceState('idle');
        };
        audio.onerror = () => {
          fallbackBrowserTts();
        };
        await audio.play();
      } catch {
        if (ctrl.signal.aborted) return;
        fallbackBrowserTts();
      }
    },
    [stopSpeaking, token],
  );

  useEffect(() => {
    return () => {
      cancelListening();
      stopSpeaking();
    };
  }, [cancelListening, stopSpeaking]);

  return {
    voiceState,
    liveTranscript,
    voiceError,
    setVoiceError,
    speakingMsgId,
    autoSpeakReplies,
    setAutoSpeakReplies,
    startListening,
    finishListening,
    cancelListening,
    speak,
    stopSpeaking,
  };
}
