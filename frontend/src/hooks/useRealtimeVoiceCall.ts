import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, callGenieMcpTool, createRealtimeSession, type McpProxyResponse } from '../api';
import { getSavedVoice } from '../voice';
import type { CallPhase } from './useVoiceCall';

export interface RealtimeVoiceCallOptions {
  token: string | null;
  onUserItemCommitted?: (itemId: string, previousItemId: string | null) => void;
  onUserTranscriptDelta?: (itemId: string, delta: string) => void;
  onUserTranscript?: (text: string, itemId?: string) => void;
  onToolStart?: (toolName: string, callId: string, args: Record<string, unknown>) => void;
  onToolResult?: (callId: string, res: McpProxyResponse) => void;
  onAssistantDelta?: (delta: string) => void;
  onAssistantDone?: (text: string) => void;
  onRemoteEndCall?: () => void;
}

function stripForSpeech(text: string): string {
  return text
    .replace(/[*_`~#]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[—–]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function playReadyChime(ctx: AudioContext | null) {
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0, dur: 0.14 }, // C5
      { freq: 783.99, start: 0.1, dur: 0.22 }, // G5
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.08, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    // ignore audio playback errors
  }
}

export function useRealtimeVoiceCall({
  token,
  onUserItemCommitted,
  onUserTranscriptDelta,
  onUserTranscript,
  onToolStart,
  onToolResult,
  onAssistantDelta,
  onAssistantDone,
  onRemoteEndCall,
}: RealtimeVoiceCallOptions) {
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
  const mutedRef = useRef(false);
  const phaseRef = useRef<CallPhase>('idle');
  const tokenRef = useRef(token);
  const cbRefs = useRef({
    onUserItemCommitted,
    onUserTranscriptDelta,
    onUserTranscript,
    onToolStart,
    onToolResult,
    onAssistantDelta,
    onAssistantDone,
    onRemoteEndCall,
  });
  tokenRef.current = token;
  cbRefs.current = {
    onUserItemCommitted,
    onUserTranscriptDelta,
    onUserTranscript,
    onToolStart,
    onToolResult,
    onAssistantDelta,
    onAssistantDone,
    onRemoteEndCall,
  };

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const pendingCallsRef = useRef<Set<string>>(new Set());
  const remoteHangupTimerRef = useRef<number | null>(null);
  const pendingRemoteHangupRef = useRef(false);
  const currentReplyTextRef = useRef('');
  const lastUserTranscriptRef = useRef('');

  const setPhaseSync = useCallback((next: CallPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const sendEvent = useCallback((event: Record<string, unknown>) => {
    const dc = dcRef.current;
    if (dc && dc.readyState === 'open') {
      dc.send(JSON.stringify(event));
    }
  }, []);

  const cleanup = useCallback(() => {
    isOpenRef.current = false;
    setIsOpen(false);
    pendingCallsRef.current.clear();

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (remoteHangupTimerRef.current !== null) {
      window.clearTimeout(remoteHangupTimerRef.current);
      remoteHangupTimerRef.current = null;
    }
    pendingRemoteHangupRef.current = false;
    currentReplyTextRef.current = '';
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        // ignore
      }
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause();
      remoteAudioRef.current.srcObject = null;
      remoteAudioRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }

    setPhaseSync('idle');
    setMuted(false);
    mutedRef.current = false;
    setDurationSec(0);
    setInputLevel(0);
    setLiveUserText('');
    setGenieCaption('');
    setFillerCaption('');
    setActiveToolLabel('');
  }, [setPhaseSync]);

  const endCall = useCallback(() => {
    cleanup();
  }, [cleanup]);

  const handleServerEvent = useCallback(
    async (raw: string) => {
      if (!isOpenRef.current) return;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(ev.type || '');

      if (type === 'input_audio_buffer.speech_started') {
        setLiveUserText('');
        setFillerCaption('');
        setPhaseSync('user_speaking');
        return;
      }

      if (type === 'input_audio_buffer.speech_stopped') {
        if (!mutedRef.current && phaseRef.current !== 'speaking') {
          setPhaseSync('thinking');
          setFillerCaption('Hmm...');
        }
        return;
      }

      // Official OpenAI Realtime ordering: anchor user message by server item_id + previous_item_id.
      if (type === 'input_audio_buffer.committed') {
        const itemId = String(ev.item_id || '').trim();
        const prevItemId = ev.previous_item_id ? String(ev.previous_item_id) : null;
        if (itemId) {
          cbRefs.current.onUserItemCommitted?.(itemId, prevItemId);
        }
        return;
      }

      if (type === 'conversation.item.input_audio_transcription.delta') {
        const itemId = String(ev.item_id || '').trim();
        const delta = String(ev.delta || '');
        if (itemId && delta) {
          cbRefs.current.onUserTranscriptDelta?.(itemId, delta);
        }
        return;
      }

      if (type === 'conversation.item.input_audio_transcription.completed') {
        const itemId = String(ev.item_id || '').trim();
        const transcript = String(ev.transcript || '').trim();
        if (transcript) {
          lastUserTranscriptRef.current = transcript;
          setLiveUserText(transcript);
        }
        cbRefs.current.onUserTranscript?.(transcript, itemId || undefined);
        return;
      }

      if (type === 'output_audio_buffer.started') {
        setPhaseSync('speaking');
        return;
      }

      if (type === 'output_audio_buffer.stopped' || type === 'output_audio_buffer.cleared') {
        if (pendingRemoteHangupRef.current && isOpenRef.current) {
          pendingRemoteHangupRef.current = false;
          if (remoteHangupTimerRef.current !== null) {
            window.clearTimeout(remoteHangupTimerRef.current);
          }
          remoteHangupTimerRef.current = window.setTimeout(() => {
            remoteHangupTimerRef.current = null;
            if (isOpenRef.current) {
              if (cbRefs.current.onRemoteEndCall) {
                cbRefs.current.onRemoteEndCall();
              } else {
                cleanup();
              }
            }
          }, 600);
          return;
        }
        if (isOpenRef.current && pendingCallsRef.current.size === 0) {
          setPhaseSync(mutedRef.current ? 'muted' : 'listening');
        }
        return;
      }

      if (type === 'response.audio_transcript.delta' || type === 'response.output_audio_transcript.delta') {
        const delta = String(ev.delta || '');
        if (delta) {
          currentReplyTextRef.current += delta;
          setGenieCaption((prev) => (prev + delta).slice(-320));
          cbRefs.current.onAssistantDelta?.(delta);
        }
        return;
      }

      if (type === 'response.audio_transcript.done' || type === 'response.output_audio_transcript.done') {
        const txt = String(ev.transcript || currentReplyTextRef.current || '').trim();
        if (txt) {
          const cleaned = stripForSpeech(txt);
          setGenieCaption(cleaned);
          cbRefs.current.onAssistantDone?.(cleaned);
          // Safety-net auto hangup if Genie says goodbye after the user signalled done/no thanks/bye.
          const userSaidDone = /\b(no\s*(thank|thanks)|nothing\s*else|that'?s\s*(all|it)|goodbye|bye|cut\s*the\s*call|hang\s*up)\b/i.test(
            lastUserTranscriptRef.current,
          );
          const genieSaidBye = /\b(goodbye|bye|have a great day|enjoy your meal|take care)\b/i.test(cleaned);
          if (userSaidDone && genieSaidBye && remoteHangupTimerRef.current === null) {
            remoteHangupTimerRef.current = window.setTimeout(() => {
              remoteHangupTimerRef.current = null;
              if (isOpenRef.current) {
                if (cbRefs.current.onRemoteEndCall) cbRefs.current.onRemoteEndCall();
                else cleanup();
              }
            }, 1800);
          }
        }
        currentReplyTextRef.current = '';
        return;
      }

      if (type === 'response.done') {
        // Ensure UI never gets stuck in streaming/thinking state after a turn completes.
        if (pendingCallsRef.current.size === 0) {
          const txt = currentReplyTextRef.current.trim();
          cbRefs.current.onAssistantDone?.(txt ? stripForSpeech(txt) : '');
          currentReplyTextRef.current = '';
        }
        return;
      }

      if (type === 'response.function_call_arguments.done') {
        const toolName = String(ev.name || '').trim();
        const callId = String(ev.call_id || '').trim();
        if (!toolName || !callId) return;

        // Client-side control tool: let Genie hang up gracefully after its spoken note finishes playing.
        if (toolName === 'end_voice_call') {
          sendEvent({
            type: 'conversation.item.create',
            item: {
              type: 'function_call_output',
              call_id: callId,
              output: JSON.stringify({ ok: true, status: 'ending_call' }),
            },
          });
          pendingRemoteHangupRef.current = true;
          if (remoteHangupTimerRef.current === null) {
            remoteHangupTimerRef.current = window.setTimeout(() => {
              remoteHangupTimerRef.current = null;
              pendingRemoteHangupRef.current = false;
              if (isOpenRef.current) {
                if (cbRefs.current.onRemoteEndCall) {
                  cbRefs.current.onRemoteEndCall();
                } else {
                  cleanup();
                }
              }
            }, 6500);
          }
          return;
        }

        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(String(ev.arguments || '{}')) as Record<string, unknown>;
        } catch {
          args = {};
        }

        // Client-side helper tool: fetch real order history without altering the 8 MCP tools on /mcp.
        if (toolName === 'get_order_history') {
          const t = tokenRef.current;
          if (!t) return;
          if (pendingCallsRef.current.has(callId)) return;
          pendingCallsRef.current.add(callId);
          setPhaseSync('thinking');
          setActiveToolLabel('Checking order history');
          setFillerCaption('Looking up your past orders...');
          cbRefs.current.onToolStart?.(toolName, callId, args);
          const t0 = performance.now();
          try {
            const limit = Math.min(10, Math.max(1, Number(args.limit) || 5));
            const resp = await apiFetch<Array<Record<string, unknown>> | { orders?: Array<Record<string, unknown>> }>(
              '/api/orders',
              {},
              t,
            );
            const list = Array.isArray(resp) ? resp : resp?.orders || [];
            const recent = list.slice(0, limit).map((o) => {
              const items = Array.isArray(o.items) ? (o.items as Array<Record<string, unknown>>) : [];
              return {
                order_id: o.order_id,
                restaurant_name: o.restaurant_name,
                status: o.status,
                total: o.total,
                eta_minutes: o.eta_minutes,
                placed_at: o.placed_at,
                can_cancel: o.can_cancel,
                items: items.map((it) => `${it.quantity || 1}x ${it.dish_name || ''}`).join(', '),
              };
            });
            const dur = Math.round(performance.now() - t0);
            const latestOrder = list[0];
            cbRefs.current.onToolResult?.(callId, {
              tool: 'get_order_history',
              label: 'Checking order history',
              args,
              status: 'completed',
              is_error: false,
              phase: 'tool',
              duration_ms: dur,
              summary:
                recent.length > 0
                  ? `Found ${recent.length} recent order${recent.length === 1 ? '' : 's'} (latest: ${recent[0].restaurant_name})`
                  : 'No past orders yet',
              result: { count: recent.length, orders: recent },
              cards: latestOrder ? { order: latestOrder } : null,
            });
            sendEvent({
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: callId,
                output: JSON.stringify({ count: recent.length, orders: recent }),
              },
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to fetch order history';
            sendEvent({
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: callId,
                output: JSON.stringify({ ok: false, error: msg }),
              },
            });
          } finally {
            pendingCallsRef.current.delete(callId);
            if (isOpenRef.current && pendingCallsRef.current.size === 0) {
              sendEvent({ type: 'response.create' });
            }
          }
          return;
        }

        if (pendingCallsRef.current.has(callId)) return;
        pendingCallsRef.current.add(callId);

        const t = tokenRef.current;
        if (!t) {
          pendingCallsRef.current.delete(callId);
          return;
        }

        setPhaseSync('thinking');
        setActiveToolLabel(toolName.replace(/_/g, ' '));
        setFillerCaption(`Calling ${toolName.replace(/_/g, ' ')}...`);
        cbRefs.current.onToolStart?.(toolName, callId, args);

        try {
          const res = await callGenieMcpTool(t, toolName, args);
          if (!isOpenRef.current) return;
          cbRefs.current.onToolResult?.(callId, res);
          setActiveToolLabel(res.label || '');
          setFillerCaption(res.summary || '');

          sendEvent({
            type: 'conversation.item.create',
            item: {
              type: 'function_call_output',
              call_id: callId,
              output: JSON.stringify(res.model_output || res.result),
            },
          });
        } catch (err) {
          if (!isOpenRef.current) return;
          const msg = err instanceof Error ? err.message : 'MCP tool call failed';
          sendEvent({
            type: 'conversation.item.create',
            item: {
              type: 'function_call_output',
              call_id: callId,
              output: JSON.stringify({ ok: false, error: msg }),
            },
          });
        } finally {
          pendingCallsRef.current.delete(callId);
          // Only trigger model reply once all parallel tool calls in this turn have returned.
          if (isOpenRef.current && pendingCallsRef.current.size === 0) {
            sendEvent({ type: 'response.create' });
          }
        }
        return;
      }

      if (type === 'error') {
        const errObj = (ev.error || {}) as { message?: string };
        if (errObj.message && !String(errObj.message).toLowerCase().includes('cancel')) {
          setError(String(errObj.message));
        }
      }
    },
    [cleanup, sendEvent, setPhaseSync],
  );

  const startCall = useCallback(async () => {
    const t = tokenRef.current;
    if (!t) {
      setError('Please sign in to start a voice call with Genie.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      setError('Live WebRTC voice is not supported in this browser.');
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
    isOpenRef.current = true;
    setIsOpen(true);
    setPhaseSync('connecting');

    try {
      const [session, stream] = await Promise.all([
        createRealtimeSession(t, getSavedVoice()),
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }),
      ]);

      if (!isOpenRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      localStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.25;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const meterTick = () => {
        if (!isOpenRef.current) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        setInputLevel(mutedRef.current ? 0 : Math.min(1, rms * 9));
        rafRef.current = requestAnimationFrame(meterTick);
      };
      rafRef.current = requestAnimationFrame(meterTick);

      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      remoteAudioRef.current = audioEl;
      pc.ontrack = (e) => {
        if (e.streams[0]) {
          audioEl.srcObject = e.streams[0];
          void audioEl.play().catch(() => undefined);
        }
      };

      pc.onconnectionstatechange = () => {
        if (!isOpenRef.current) return;
        if (pc.connectionState === 'connected') {
          setPhaseSync(mutedRef.current ? 'muted' : 'listening');
        } else if (pc.connectionState === 'failed') {
          setError('Live voice connection dropped. Please try again.');
          cleanup();
        }
      };

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const dc = pc.createDataChannel('oai-events');
      dcRef.current = dc;
      dc.onopen = () => {
        if (isOpenRef.current) {
          setPhaseSync(mutedRef.current ? 'muted' : 'listening');
          playReadyChime(audioCtxRef.current);
          timerRef.current = window.setInterval(() => {
            setDurationSec((s) => s + 1);
          }, 1000);
        }
      };
      dc.onmessage = (e) => {
        void handleServerEvent(String(e.data || ''));
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const sdpResp = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.value}`,
          'Content-Type': 'application/sdp',
        },
        body: offer.sdp,
      });

      if (!sdpResp.ok) {
        const errTxt = await sdpResp.text().catch(() => '');
        throw new Error(`Realtime WebRTC connect failed (${sdpResp.status}) ${errTxt.slice(0, 120)}`);
      }

      const answerSdp = await sdpResp.text();
      if (!isOpenRef.current) return;
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start live voice call.');
      cleanup();
    }
  }, [cleanup, handleServerEvent, setPhaseSync]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    if (next) {
      setPhaseSync('muted');
    } else if (phaseRef.current === 'muted') {
      setPhaseSync('listening');
    }
  }, [setPhaseSync]);

  const interrupt = useCallback(() => {
    sendEvent({ type: 'response.cancel' });
    sendEvent({ type: 'output_audio_buffer.clear' });
    setActiveToolLabel('');
    setFillerCaption('');
    if (isOpenRef.current) {
      setPhaseSync(mutedRef.current ? 'muted' : 'listening');
    }
  }, [sendEvent, setPhaseSync]);

  // Tear down any active WebRTC voice call immediately when signing out or switching accounts.
  const prevTokenRef = useRef<string | null>(token);
  useEffect(() => {
    if (prevTokenRef.current !== token && isOpenRef.current) {
      cleanup();
    }
    prevTokenRef.current = token;
  }, [token, cleanup]);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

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
    interrupt,
  };
}
