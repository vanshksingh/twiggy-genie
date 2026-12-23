import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  CloudSun,
  History,
  Loader2,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  PhoneOff,
  Plug,
  PlusCircle,
  Send,
  Settings,
  ShoppingBag,
  Sparkles,
  Square,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch, streamGenieChat, subscribeSSE } from './api';
import { getDemoSeedThreads } from './demoChats';
import { PendingApprovalPill } from './components/PendingApprovalPill';
import { useRealtimeVoiceCall } from './hooks/useRealtimeVoiceCall';
import { useVoiceMode } from './hooks/useVoiceMode';
import { AuthModal } from './components/AuthModal';
import { CardCarousels } from './components/CardCarousels';
import { CartGroupDrawer } from './components/CartGroupDrawer';
import { CityAvatar, DIET_TEXT_COLOR } from './components/CityAvatar';
import { DeliveryProgressBar, RunningGenieIcon } from './components/DeliveryProgressBar';
import { ElicitationCard } from './components/ElicitationCard';
import { ExecutionTimeline } from './components/ExecutionTimeline';
import { McpSetupModal } from './components/McpSetupModal';
import { OrderDetailModal } from './components/OrderDetailModal';
import { TypewriterRichText } from './components/RichText';
import { SettingsModal } from './components/SettingsModal';
import { SupportChatModal } from './components/SupportChatModal';
import { VoiceCallOverlay } from './components/VoiceCallOverlay';
import {
  ActivityUpdate,
  CardBundle,
  Cart,
  ChatMessage,
  ChatThread,
  DishCard,
  ElicitationPrompt,
  OrderPreview,
  OrderRecord,
  PreferenceSummary,
  RestaurantCard,
  SuggestionsResponse,
  ToolTraceItem,
  UserProfile,
} from './types';

const LONG_GAP_MS = 30 * 60 * 1000;

function formatRelativeTime(ts?: number): string {
  if (!ts) return '';
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  const d = new Date(ts);
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function formatDividerTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const timeStr = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today, ${timeStr}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${timeStr}`;
  const dateStr = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

function makeThread(title = 'New Chat'): ChatThread {
  return {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    createdAt: Date.now(),
    messages: [],
  };
}

const HERO_GREETINGS: Array<(first: string) => React.ReactNode> = [
  (first) => <>What are we eating, <span className="text-orange-500">{first}</span>?</>,
  (first) => <>Craving something good, <span className="text-orange-500">{first}</span>?</>,
  (first) => <>Ready to feast, <span className="text-orange-500">{first}</span>?</>,
  (first) => <>Hungry yet, <span className="text-orange-500">{first}</span>?</>,
  (first) => <>What hits the spot, <span className="text-orange-500">{first}</span>?</>,
  (first) => <>Time for a bite, <span className="text-orange-500">{first}</span>?</>,
  (first) => <>Pick your craving, <span className="text-orange-500">{first}</span>!</>,
  (first) => <>Let&apos;s find something tasty, <span className="text-orange-500">{first}</span></>,
];

const HINGLISH_PROMPTS: Record<string, string[]> = {
  veg: [
    'teekha shakahari khana 300 ke andar jaldi',
    'garma garam paneer curry 350 ke andar',
    'crispy masala dosa jaldi laao',
  ],
  jain: [
    'bina pyaaz lahsun jain thali 300 ke andar',
    'halka jain lunch jaldi chahiye',
    'tasty jain South Indian under 350',
  ],
  eggetarian: [
    'spicy egg curry 300 ke andar jaldi',
    'garma garam egg fried rice under 300',
    'quick anda masala with rice',
  ],
  nonveg: [
    'teekha biryani 350 ke andar jaldi',
    'spicy non-veg curry under 400',
    'garma garam tandoori starter jaldi',
  ],
};

const DISCOVERY_PROMPTS: Record<string, string[]> = {
  veg: [
    'Show me popular veg dosas',
    'Best rated paneer dishes under 350',
    'Quick veg dessert under 200',
    'Top spicy North Indian picks',
  ],
  jain: [
    'Show me light Jain lunch picks',
    'Top rated Jain friendly curries',
    'Quick Jain snacks under 250',
    'Best sweet treat under 200',
  ],
  eggetarian: [
    'Best egg biryani near me',
    'Top rated quick egg dishes',
    'Something crispy under 300',
    'Quick dessert under 200',
  ],
  nonveg: [
    'Best rated biryani near me',
    'Top spicy chicken dishes under 400',
    'Quick crispy starters under 300',
    'Show me popular South Indian picks',
  ],
};

const OPEN_PROMPTS = [
  'something nice',
  'surprise me with a safe pick',
  'something warm and comforting',
  'fast meal under 350',
];

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('twiggy_token'));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [prefs, setPrefs] = useState<PreferenceSummary | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionsResponse | null>(null);

  const [threads, setThreads] = useState<ChatThread[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('twiggy_threads') || '[]');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {
      // ignore
    }
    return [makeThread()];
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0].id);
  const [hiddenOrderIds, setHiddenOrderIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('twiggy_hidden_orders') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const [sidebarOpen, setSidebarOpen] = useState(false); // mobile slide-over
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false); // desktop icon rail
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'orders'>('chats');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'cart' | 'group'>('cart');
  const [initialJoinCode, setInitialJoinCode] = useState('');
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [supportOrder, setSupportOrder] = useState<OrderRecord | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<Array<{
    approval_id: string;
    total: number;
    expires_at?: string;
    restaurant_name?: string;
    delivery_address?: string;
    items?: Array<{ dish_name?: string; dish_id?: string; quantity?: number }>;
  }>>([]);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [bannerExpandedManual, setBannerExpandedManual] = useState(false);
  const [newChatSeed, setNewChatSeed] = useState(() => Math.floor(Math.random() * 1000));

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cartError, setCartError] = useState('');
  const [liveMsgIds, setLiveMsgIds] = useState<Record<string, boolean>>({});
  const [typedDoneIds, setTypedDoneIds] = useState<Record<string, boolean>>({});
  const chatEndRef = useRef<HTMLDivElement>(null);
  const activeOrderRef = useRef<string | null>(null);
  const voiceBotIdRef = useRef<string | null>(null);
  const voiceThreadIdRef = useRef<string | null>(null);

  const finalizeCurrentVoiceBot = (finalText?: string) => {
    const botId = voiceBotIdRef.current;
    const tid = voiceThreadIdRef.current;
    if (botId && tid) {
      mutateThreadMessages(tid, (prev) =>
        prev.map((m) => {
          if (m.id !== botId) return m;
          const settledTools = (m.toolCalls || []).map((t) =>
            t.status === 'running' ? { ...t, status: 'completed' as const } : t,
          );
          return {
            ...m,
            streaming: false,
            toolCalls: settledTools,
            ...(finalText ? { content: finalText } : {}),
          };
        }),
      );
    }
    voiceBotIdRef.current = null;
  };

  const ensureVoiceBotMsg = (threadId: string) => {
    if (voiceBotIdRef.current && voiceThreadIdRef.current === threadId) {
      return voiceBotIdRef.current;
    }
    const botId = `va_${Date.now()}`;
    voiceBotIdRef.current = botId;
    voiceThreadIdRef.current = threadId;
    const botMsg: ChatMessage = {
      id: botId,
      role: 'assistant',
      content: '',
      toolCalls: [],
      streaming: true,
    };
    setLiveMsgIds((prev) => ({ ...prev, [botId]: true }));
    mutateThreadMessages(threadId, (prev) => [...prev, botMsg]);
    return botId;
  };

  // Dictation mic: transcribes straight into the composer text input field only.
  const voice = useVoiceMode(token, (spokenText) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${spokenText}` : spokenText));
  });

  const appendVoiceMarker = (kind: 'voice_started' | 'voice_stopped', threadIdOverride?: string) => {
    const tid = threadIdOverride || activeThreadId;
    const marker: ChatMessage = {
      id: `${kind}_${Date.now()}`,
      role: 'assistant',
      kind,
      content: kind === 'voice_started' ? 'Voice mode started' : 'Voice mode stopped',
      timestamp: Date.now(),
    };
    mutateThreadMessages(tid, (prev) => [...prev, marker]);
  };

  // Full-duplex OpenAI Realtime (WebRTC) calling all 8 Twiggy MCP tools directly (no Luna hop).
  const voiceCall = useRealtimeVoiceCall({
    token,
    onUserItemCommitted: (itemId, previousItemId) => {
      // Official OpenAI Realtime linked-list anchor using server item_id + previous_item_id.
      finalizeCurrentVoiceBot();
      const tid = voiceThreadIdRef.current || activeThreadId;
      voiceThreadIdRef.current = tid;
      mutateThreadMessages(tid, (prev) => {
        if (prev.some((m) => m.id === itemId)) return prev;
        const msg: ChatMessage = { id: itemId, role: 'user', content: '' };
        if (previousItemId) {
          const idx = prev.findIndex((m) => m.id === previousItemId);
          if (idx >= 0) {
            const next = [...prev];
            next.splice(idx + 1, 0, msg);
            return next;
          }
        }
        return [...prev, msg];
      });
    },
    onUserTranscriptDelta: (itemId, delta) => {
      const tid = voiceThreadIdRef.current || activeThreadId;
      mutateThreadMessages(tid, (prev) =>
        prev.map((m) => (m.id === itemId ? { ...m, content: m.content + delta } : m)),
      );
    },
    onUserTranscript: (text, itemId) => {
      const tid = voiceThreadIdRef.current || activeThreadId;
      voiceThreadIdRef.current = tid;
      if (itemId) {
        if (!text) {
          mutateThreadMessages(tid, (prev) => prev.filter((m) => m.id !== itemId));
          return;
        }
        mutateThreadMessages(
          tid,
          (prev) => {
            if (prev.some((m) => m.id === itemId)) {
              return prev.map((m) => (m.id === itemId ? { ...m, content: text } : m));
            }
            return [...prev, { id: itemId, role: 'user', content: text }];
          },
          text,
        );
        return;
      }
      if (!text) return;
      const userMsg: ChatMessage = { id: `vu_${Date.now()}`, role: 'user', content: text };
      mutateThreadMessages(tid, (prev) => [...prev, userMsg], text);
    },
    onToolStart: (toolName, callId, args) => {
      const tid = voiceThreadIdRef.current || activeThreadId;
      const botId = ensureVoiceBotMsg(tid);
      const started: ToolTraceItem = {
        call_id: callId,
        tool: toolName,
        args,
        status: 'running',
        is_error: false,
        duration_ms: 0,
        summary: '',
        result: null,
      };
      mutateThreadMessages(tid, (prev) =>
        prev.map((m) => (m.id === botId ? { ...m, toolCalls: [...(m.toolCalls || []), started] } : m)),
      );
    },
    onToolResult: (callId, res) => {
      const tid = voiceThreadIdRef.current || activeThreadId;
      const botId = ensureVoiceBotMsg(tid);
      const finished: ToolTraceItem = {
        call_id: callId,
        tool: res.tool,
        label: res.label,
        args: res.args,
        status: res.status,
        is_error: res.is_error,
        error_code: res.error_code,
        phase: res.phase,
        elicitation_mode: res.elicitation_mode,
        duration_ms: res.duration_ms,
        summary: res.summary,
        result: res.result,
      };
      mutateThreadMessages(tid, (prev) =>
        prev.map((m) => {
          if (m.id !== botId) return m;
          const list = m.toolCalls || [];
          const idx = list.findIndex((t) => t.call_id === callId);
          const nextTools = idx >= 0 ? list.map((t, i) => (i === idx ? finished : t)) : [...list, finished];
          return {
            ...m,
            toolCalls: nextTools,
            ...(res.cards ? { cards: res.cards as unknown as CardBundle } : {}),
            ...(res.elicitation ? { elicitation: res.elicitation as unknown as ElicitationPrompt } : {}),
          };
        }),
      );
      if (token && !res.is_error) {
        if (res.tool === 'add_to_cart' || res.tool === 'view_cart') {
          void apiFetch<Cart>('/api/cart', {}, token).then((c) => setCart(c)).catch(() => undefined);
        } else if (res.tool === 'place_order' || res.tool === 'cancel_order') {
          void refreshAll(token);
          setPreview(null);
          if (res.tool === 'place_order' && res.result?.order_id) {
            setSelectedOrder(res.result as unknown as OrderRecord);
          }
        }
      }
    },
    onAssistantDelta: (delta) => {
      const tid = voiceThreadIdRef.current || activeThreadId;
      const botId = ensureVoiceBotMsg(tid);
      mutateThreadMessages(tid, (prev) =>
        prev.map((m) => (m.id === botId ? { ...m, content: m.content + delta } : m)),
      );
    },
    onAssistantDone: (text) => {
      finalizeCurrentVoiceBot(text || undefined);
    },
    onRemoteEndCall: () => {
      const tid = voiceThreadIdRef.current || activeThreadId;
      finalizeCurrentVoiceBot();
      voiceCall.endCall();
      appendVoiceMarker('voice_stopped', tid);
    },
  });

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const messages = activeThread?.messages || [];
  const isNewChat = messages.length === 0;

  useEffect(() => {
    const withHistory = threads.filter((t) => t.messages.length > 0).slice(0, 20);
    localStorage.setItem('twiggy_threads', JSON.stringify(withHistory));
  }, [threads]);

  useEffect(() => {
    localStorage.setItem('twiggy_hidden_orders', JSON.stringify(hiddenOrderIds));
  }, [hiddenOrderIds]);

  const visibleOrders = orders.filter((o) => !hiddenOrderIds.includes(o.order_id));

  const deleteThread = (id: string) => {
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = makeThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === id) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const hideOrder = (orderId: string) => {
    setHiddenOrderIds((prev) => (prev.includes(orderId) ? prev : [...prev, orderId]));
    if (selectedOrder?.order_id === orderId) setSelectedOrder(null);
  };

  const clearAllChats = () => {
    const fresh = makeThread();
    setThreads([fresh]);
    setActiveThreadId(fresh.id);
    setLiveMsgIds({});
    setTypedDoneIds({});
  };

  const clearOrderHistory = () => {
    setHiddenOrderIds((prev) => Array.from(new Set([...prev, ...orders.map((o) => o.order_id)])));
    setSelectedOrder(null);
  };

  const refreshAll = async (tok: string) => {
    try {
      const me = await apiFetch<UserProfile>('/api/auth/me', {}, tok);
      setUser(me);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // Only invalidate the session on explicit auth failures (401/403), never on transient network errors.
      if (/\b(401|403|unauthorized|expired|invalid token)\b/i.test(msg)) {
        if (voiceCall.isOpen) voiceCall.endCall();
        voice.cancelListening();
        voice.stopSpeaking();
        voiceBotIdRef.current = null;
        voiceThreadIdRef.current = null;
        localStorage.removeItem('twiggy_token');
        setToken(null);
        setUser(null);
      }
      return;
    }

    const [cRes, oRes, pRes, sRes] = await Promise.allSettled([
      apiFetch<Cart>('/api/cart', {}, tok),
      apiFetch<OrderRecord[]>('/api/orders', {}, tok),
      apiFetch<PreferenceSummary>('/api/preferences/summary', {}, tok),
      apiFetch<SuggestionsResponse>('/api/suggestions', {}, tok),
    ]);
    if (cRes.status === 'fulfilled') setCart(cRes.value);
    if (oRes.status === 'fulfilled') setOrders(oRes.value);
    if (pRes.status === 'fulfilled') setPrefs(pRes.value);
    if (sRes.status === 'fulfilled') setSuggestions(sRes.value);
  };

  useEffect(() => {
    if (token) refreshAll(token);
  }, [token]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('group');
    if (code) {
      setInitialJoinCode(code.trim().toUpperCase());
      setDrawerTab('group');
      setDrawerOpen(true);
    }
  }, []);

  const activeOrder = orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') || null;
  const isBannerCompact = (composerFocused || input.trim().length > 0) && !bannerExpandedManual;

  useEffect(() => {
    if (!token || !activeOrder) return;
    if (activeOrderRef.current === `${activeOrder.order_id}:${activeOrder.status}`) return;
    activeOrderRef.current = `${activeOrder.order_id}:${activeOrder.status}`;
    const ctrl = new AbortController();
    subscribeSSE(
      `/api/orders/${activeOrder.order_id}/events?interval_seconds=2&max_events=30`,
      token,
      (event, data) => {
        if (event === 'status') {
          const updated = data as unknown as OrderRecord;
          setOrders((prev) => prev.map((o) => (o.order_id === updated.order_id ? updated : o)));
        }
      },
      ctrl.signal,
    ).catch(() => undefined);
    return () => ctrl.abort();
  }, [activeOrder?.order_id, activeOrder?.status, token]);

  useEffect(() => {
    if (!token || !user) {
      setPendingApprovals([]);
      return;
    }
    let cancelled = false;
    const loadApprovals = async () => {
      try {
        const list = await apiFetch<typeof pendingApprovals>('/api/approvals', {}, token);
        if (!cancelled) setPendingApprovals(Array.isArray(list) ? list : []);
      } catch {
        // Ignore transient polling failures
      }
    };
    void loadApprovals();
    const timer = window.setInterval(loadApprovals, 10000);
    window.addEventListener('focus', loadApprovals);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', loadApprovals);
    };
  }, [token, user?.id]);

  const handleApprovalDecision = async (approvalId: string, decision: 'approve' | 'reject') => {
    if (!token) return;
    setApprovalBusyId(approvalId);
    try {
      await apiFetch(`/api/approvals/${approvalId}/${decision}`, { method: 'POST' }, token);
      setPendingApprovals((prev) => prev.filter((a) => a.approval_id !== approvalId));
    } catch {
      const list = await apiFetch<typeof pendingApprovals>('/api/approvals', {}, token).catch(() => []);
      setPendingApprovals(Array.isArray(list) ? list : []);
    } finally {
      setApprovalBusyId(null);
    }
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeThreadId]);

  const mutateThreadMessages = (
    threadId: string,
    updater: (prev: ChatMessage[]) => ChatMessage[],
    titleHint?: string,
  ) => {
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        const nextMsgs = updater(t.messages);
        const nextTitle = t.title === 'New Chat' && titleHint ? titleHint.slice(0, 32) : t.title;
        return { ...t, title: nextTitle, messages: nextMsgs };
      }),
    );
  };

  const handleAuth = (newToken: string, newUser: UserProfile) => {
    localStorage.setItem('twiggy_token', newToken);
    setToken(newToken);
    setUser(newUser);
    const seedThreads = getDemoSeedThreads(newUser.email);
    if (seedThreads.length > 0) {
      const freshThreadId = `chat_${Date.now()}`;
      const freshThread: ChatThread = {
        id: freshThreadId,
        title: 'New chat',
        createdAt: Date.now(),
        messages: [],
      };
      setThreads((prev) => {
        const nonSeed = prev.filter((t) => !t.id.startsWith('seed_') && t.messages.length > 0);
        return [freshThread, ...seedThreads, ...nonSeed].slice(0, 20);
      });
      setActiveThreadId(freshThreadId);
    }
  };

  const handleLogout = () => {
    if (voiceCall.isOpen) {
      voiceCall.endCall();
    }
    voice.cancelListening();
    voice.stopSpeaking();
    voiceBotIdRef.current = null;
    voiceThreadIdRef.current = null;
    localStorage.removeItem('twiggy_token');
    setToken(null);
    setUser(null);
    setCart(null);
    setPreview(null);
    setOrders([]);
    setPendingApprovals([]);
    setShowSettings(false);
  };

  const sendMessage = async (textOverride?: string): Promise<string> => {
    const text = (textOverride ?? input).trim();
    if (!text || !token || sending) return '';
    setInput('');
    setBannerExpandedManual(false);
    setSending(true);
    let streamedReply = '';

    // Bind every stream callback to the originating thread so switching chats never corrupts another thread.
    const originThreadId = activeThread.id;
    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', content: text };
    const botId = `a_${Date.now()}`;
    const botMsg: ChatMessage = { id: botId, role: 'assistant', content: '', toolCalls: [], streaming: true };
    const history = messages
      .filter((m) => !m.kind)
      .map((m) => ({ role: m.role, content: m.content }));
    setLiveMsgIds((prev) => ({ ...prev, [botId]: true }));

    mutateThreadMessages(originThreadId, (prev) => [...prev, userMsg, botMsg], text);

    const ctrl = new AbortController();
    try {
      await streamGenieChat(
        token,
        text,
        history,
        {
          onActivity: (item) => {
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, activity: item as unknown as ActivityUpdate } : m)),
            );
          },
          onToolStart: (item) => {
            const started = item as unknown as ToolTraceItem;
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, toolCalls: [...(m.toolCalls || []), started] } : m)),
            );
          },
          onToolCall: (item) => {
            const finished = item as unknown as ToolTraceItem;
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => {
                if (m.id !== botId) return m;
                const list = m.toolCalls || [];
                const idx = finished.call_id ? list.findIndex((t) => t.call_id === finished.call_id) : -1;
                if (idx >= 0) {
                  const next = [...list];
                  next[idx] = finished;
                  return { ...m, toolCalls: next };
                }
                return { ...m, toolCalls: [...list, finished] };
              }),
            );
          },
          onCards: (item) => {
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, cards: item as unknown as CardBundle } : m)),
            );
          },
          onElicitation: (item) => {
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, elicitation: item as unknown as ElicitationPrompt } : m)),
            );
          },
          onToken: (chunk) => {
            streamedReply += chunk;
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, content: m.content + chunk } : m)),
            );
          },
          onCartSync: async () => {
            const c = await apiFetch<Cart>('/api/cart', {}, token).catch(() => null);
            if (c) setCart(c);
          },
          onOrderUpdate: async () => {
            await refreshAll(token);
            setPreview(null);
          },
          onError: (errMsg) => {
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, content: `Oops: ${errMsg}`, streaming: false } : m)),
            );
          },
          onDone: (elapsedMs) => {
            mutateThreadMessages(originThreadId, (prev) =>
              prev.map((m) => (m.id === botId ? { ...m, streaming: false, ...(elapsedMs !== undefined ? { elapsedMs } : {}) } : m)),
            );
            setSending(false);
          },
        },
        originThreadId,
        ctrl.signal,
      );
    } catch (err) {
      if (ctrl.signal.aborted) {
        mutateThreadMessages(originThreadId, (prev) =>
          prev.map((m) => (m.id === botId ? { ...m, streaming: false } : m)),
        );
        return '';
      }
      const msg = err instanceof Error ? err.message : 'Connection interrupted';
      mutateThreadMessages(originThreadId, (prev) =>
        prev.map((m) =>
          m.id === botId ? { ...m, content: m.content || `Stream interrupted: ${msg}`, streaming: false } : m,
        ),
      );
    } finally {
      mutateThreadMessages(originThreadId, (prev) =>
        prev.map((m) => (m.id === botId && m.streaming ? { ...m, streaming: false } : m)),
      );
      setSending(false);
    }
    return streamedReply.trim();
  };

  const updateQty = async (dishId: string, qty: number) => {
    if (!token) return;
    setCartError('');
    try {
      const updated = await apiFetch<Cart>(
        `/api/cart/items/${dishId}`,
        { method: 'PATCH', body: JSON.stringify({ quantity: qty }) },
        token,
      );
      setCart(updated);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not update basket');
    }
  };

  const handleQuickAddDish = async (d: DishCard) => {
    if (!token) return;
    setCartError('');
    try {
      const updated = await apiFetch<Cart>(
        '/api/cart/items',
        { method: 'POST', body: JSON.stringify({ dish_id: d.id, quantity: 1 }) },
        token,
      );
      setCart(updated);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not add dish');
      setDrawerTab('cart');
      setDrawerOpen(true);
    }
  };

  const handleUpdateDishQty = async (d: DishCard, nextQty: number) => {
    if (!token) return;
    setCartError('');
    try {
      const updated =
        nextQty <= 0
          ? await apiFetch<Cart>(`/api/cart/items/${d.id}`, { method: 'DELETE' }, token)
          : await apiFetch<Cart>(
            `/api/cart/items/${d.id}`,
            { method: 'PATCH', body: JSON.stringify({ quantity: nextQty }) },
            token,
          );
      setCart(updated);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not update cart');
      setDrawerTab('cart');
      setDrawerOpen(true);
    }
  };

  const handleUpdatePreviewQty = async (messageId: string, dishId: string, nextQty: number) => {
    if (!token) return;
    setCartError('');
    try {
      const updated =
        nextQty <= 0
          ? await apiFetch<Cart>(`/api/cart/items/${dishId}`, { method: 'DELETE' }, token)
          : await apiFetch<Cart>(
              `/api/cart/items/${dishId}`,
              { method: 'PATCH', body: JSON.stringify({ quantity: nextQty }) },
              token,
            );
      setCart(updated);
      if ((updated.item_count || 0) <= 0) {
        setPreview(null);
        mutateThreadMessages(activeThreadId, (prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.cards ? { ...msg, cards: { ...msg.cards, preview: null } } : msg,
          ),
        );
        return;
      }
      const refreshed = await apiFetch<OrderPreview>(
        '/api/orders/preview',
        { method: 'POST', body: JSON.stringify({}) },
        token,
      );
      setPreview(refreshed);
      mutateThreadMessages(activeThreadId, (prev) =>
        prev.map((msg) =>
          msg.id === messageId && msg.cards ? { ...msg, cards: { ...msg.cards, preview: refreshed } } : msg,
        ),
      );
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not update order');
      setDrawerTab('cart');
      setDrawerOpen(true);
    }
  };

  const cartQuantities: Record<string, number> = {};
  for (const it of cart?.items || []) {
    cartQuantities[it.dish_id] = it.quantity;
  }

  let latestPreviewMsgId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const placedHere =
      Boolean(msg?.cards?.order) ||
      Boolean((msg?.toolCalls || []).some((t) => t.tool === 'place_order' && !t.is_error && t.status === 'completed'));
    if (placedHere) {
      // An order was already placed after any earlier preview; grey out all older checkout cards.
      latestPreviewMsgId = null;
      break;
    }
    if (msg?.cards?.preview) {
      latestPreviewMsgId = msg.id;
      break;
    }
  }

  const handleExploreRestaurant = (r: RestaurantCard) => {
    sendMessage(`Show me the menu for ${r.name} (${r.id})`);
  };

  const handlePreview = async () => {
    if (!token) return;
    setCartError('');
    try {
      const p = await apiFetch<OrderPreview>('/api/orders/preview', { method: 'POST', body: JSON.stringify({}) }, token);
      setPreview(p);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const handlePlaceOrder = async (targetPreview: OrderPreview | null, hvConfirm: boolean) => {
    if (!token || !targetPreview) return;
    setCartError('');
    try {
      if (targetPreview.requires_high_value_confirm && hvConfirm && targetPreview.approval_id) {
        await apiFetch(
          `/api/approvals/${targetPreview.approval_id}/approve`,
          { method: 'POST' },
          token,
        );
      }
      await apiFetch<OrderRecord>(
        '/api/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            confirmation_id: targetPreview.confirmation_id,
            confirm_high_value: targetPreview.requires_high_value_confirm ? hvConfirm : false,
          }),
        },
        token,
      );
      setPreview(null);
      setDrawerOpen(false);
      await refreshAll(token);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Order failed');
    }
  };

  const startNewChat = () => {
    if (activeThread && activeThread.messages.length === 0) {
      setNewChatSeed((s) => s + 1);
      setSidebarOpen(false);
      return;
    }
    const nt = makeThread();
    setThreads((prev) => [nt, ...prev.filter((t) => t.messages.length > 0)]);
    setActiveThreadId(nt.id);
    setNewChatSeed((s) => s + 1);
    setSidebarOpen(false);
  };

  if (!token) {
    return <AuthModal onAuthenticated={handleAuth} />;
  }

  if (!user) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center gap-3 bg-stone-50 text-stone-600">
        <Loader2 className="h-6 w-6 text-orange-500 animate-spin" />
        <p className="text-xs font-semibold tracking-wide text-stone-500">Loading Twiggy Genie...</p>
      </div>
    );
  }

  const dietKey = HINGLISH_PROMPTS[user.diet] ? user.diet : 'veg';
  const hinglishPool = HINGLISH_PROMPTS[dietKey];
  const discoveryPool = DISCOVERY_PROMPTS[dietKey];
  const favDishes = prefs?.favorite_dishes || [];
  const usualTemplates = [
    (dish: string, rest: string) => `Order ${dish} from ${rest}`,
    (dish: string, rest: string) => `Run back ${dish} from ${rest}`,
    (dish: string, rest: string) => `Craving ${dish} from ${rest} again`,
  ];
  const usualPrompt = (() => {
    if (favDishes.length > 0) {
      const d = favDishes[newChatSeed % favDishes.length];
      const tpl = usualTemplates[newChatSeed % usualTemplates.length];
      return tpl(d.dish_name, d.restaurant_name);
    }
    return `Order something spicy under ${Math.min(user.default_budget || 350, 400)}`;
  })();

  const quickPrompts = [
    usualPrompt,
    hinglishPool[newChatSeed % hinglishPool.length],
    discoveryPool[(newChatSeed + 1) % discoveryPool.length],
    OPEN_PROMPTS[(newChatSeed + 2) % OPEN_PROMPTS.length],
  ];
  const heroGreeting = HERO_GREETINGS[newChatSeed % HERO_GREETINGS.length](user.name.split(' ')[0]);

  const formatReorderPrompt = (o: OrderRecord): string => {
    const valid = (o.items || []).filter((it) => it && it.dish_name);
    if (!valid.length) return `Reorder my last order from ${o.restaurant_name}`;
    const list = valid
      .map((it) => (it.quantity && it.quantity > 1 ? `${it.quantity}x ${it.dish_name}` : it.dish_name))
      .join(', ');
    return `Reorder - ${list} from ${o.restaurant_name}`;
  };

  const handleStartVoiceCall = () => {
    if (voiceCall.isOpen) return;
    appendVoiceMarker('voice_started');
    void voiceCall.startCall();
  };

  const handleEndVoiceCall = () => {
    if (!voiceCall.isOpen) return;
    const tid = voiceThreadIdRef.current || activeThreadId;
    finalizeCurrentVoiceBot();
    voiceCall.endCall();
    appendVoiceMarker('voice_stopped', tid);
  };

  const hasText = input.trim().length > 0;
  const isListening = voice.voiceState === 'listening';
  const isTranscribing = voice.voiceState === 'transcribing';
  const isSpeaking = voice.voiceState === 'speaking';
  const isVoiceCallOpen = voiceCall.isOpen;

  const composerForm = (
    <div className="relative w-full max-w-3xl mx-auto space-y-2">
      {/* ChatGPT-style floating transparent Genie hovering ABOVE the composer directly over chat */}
      <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-30">
        <VoiceCallOverlay
          isOpen={isVoiceCallOpen}
          phase={voiceCall.phase}
          muted={voiceCall.muted}
          durationSec={voiceCall.durationSec}
          inputLevel={voiceCall.inputLevel}
          liveUserText={voiceCall.liveUserText}
          genieCaption={voiceCall.genieCaption}
          fillerCaption={voiceCall.fillerCaption}
          activeToolLabel={voiceCall.activeToolLabel}
          onToggleMute={voiceCall.toggleMute}
          onInterrupt={voiceCall.interrupt}
          onEndCall={handleEndVoiceCall}
        />
      </div>

      {(isSpeaking || voice.voiceError || voiceCall.error) && (
        <div className="flex items-center justify-center">
          {isSpeaking ? (
            <button
              type="button"
              onClick={voice.stopSpeaking}
              className="tw-press inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50/95 backdrop-blur px-3.5 py-1.5 text-xs font-bold text-orange-700 shadow-sm cursor-pointer"
            >
              <span className="inline-flex items-end gap-0.5 h-3">
                <span className="w-0.5 h-2 rounded-full bg-orange-500 animate-pulse" />
                <span className="w-0.5 h-3 rounded-full bg-orange-500 animate-pulse [animation-delay:120ms]" />
                <span className="w-0.5 h-1.5 rounded-full bg-orange-500 animate-pulse [animation-delay:240ms]" />
              </span>
              Genie is speaking
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3.5 py-1 text-xs font-medium text-red-700">
              <span>{voice.voiceError || voiceCall.error}</span>
              <button
                type="button"
                onClick={() => {
                  voice.setVoiceError('');
                  voiceCall.setError('');
                }}
                className="text-red-500 hover:text-red-800 cursor-pointer"
                aria-label="Dismiss voice notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (isVoiceCallOpen) {
            return;
          }
          if (isListening) {
            voice.finishListening();
            return;
          }
          if (hasText && !sending) {
            sendMessage();
          }
        }}
        className={`w-full flex items-center gap-2 rounded-2xl border-[1.5px] bg-white/95 backdrop-blur-md p-2 pl-4 shadow-lg shadow-stone-900/5 transition-all duration-200 ${
          isListening || isVoiceCallOpen
            ? 'border-orange-500 ring-4 ring-orange-500/15 shadow-orange-200/50'
            : 'border-stone-200/90 hover:border-stone-300 focus-within:border-orange-500 focus-within:ring-4 focus-within:ring-orange-500/12 focus-within:shadow-orange-200/40'
        }`}
      >
        {isVoiceCallOpen ? (
          <>
            {/* Animated voice lines inside the composer text box */}
            <div className="flex items-center gap-[3px] h-6 shrink-0" aria-hidden="true">
              {[0.45, 0.85, 1, 0.7, 0.5, 0.9, 0.6].map((weight, i) => {
                const isUser = voiceCall.phase === 'user_speaking';
                const isGenie = voiceCall.phase === 'speaking';
                const isThink = voiceCall.phase === 'thinking';
                const barColor = voiceCall.muted
                  ? 'bg-stone-300'
                  : isUser
                    ? 'bg-emerald-500'
                    : isGenie
                      ? 'bg-orange-500'
                      : isThink
                        ? 'bg-amber-500'
                        : 'bg-sky-500';
                const dynHeight = isUser
                  ? `${Math.max(22, Math.min(100, Math.round((0.18 + voiceCall.inputLevel * 1.15 * weight) * 100)))}%`
                  : undefined;
                return (
                  <span
                    key={i}
                    className={`w-[3px] rounded-full transition-[height] duration-75 ${barColor} ${
                      voiceCall.muted
                        ? 'h-1.5'
                        : isUser
                          ? ''
                          : 'h-full tw-voice-bar'
                    }`}
                    style={
                      isUser
                        ? { height: dynHeight }
                        : !voiceCall.muted
                          ? { animationDelay: `${i * 110}ms`, animationDuration: isGenie ? '0.65s' : isThink ? '1.3s' : '1.7s' }
                          : undefined
                    }
                  />
                );
              })}
            </div>
            <div className="flex-1 min-w-0 text-[15px] text-stone-700 truncate pl-1">
              {voiceCall.phase === 'user_speaking' && voiceCall.liveUserText ? (
                <span className="text-stone-900">{voiceCall.liveUserText}</span>
              ) : voiceCall.phase === 'thinking' ? (
                <span className="text-amber-700 font-medium">
                  {voiceCall.fillerCaption || voiceCall.activeToolLabel || 'Hmm, checking...'}
                </span>
              ) : voiceCall.phase === 'speaking' ? (
                <span className="text-orange-700 font-medium">Genie is speaking...</span>
              ) : voiceCall.muted ? (
                <span className="text-stone-400">Microphone muted</span>
              ) : (
                <span className="text-stone-400">Speak naturally in English or Hinglish...</span>
              )}
            </div>
            <button
              type="button"
              onClick={voiceCall.toggleMute}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition cursor-pointer shrink-0 ${
                voiceCall.muted
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
              aria-label={voiceCall.muted ? 'Unmute microphone' : 'Mute microphone'}
              title={voiceCall.muted ? 'Unmute' : 'Mute'}
            >
              {voiceCall.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleEndVoiceCall}
              className="inline-flex w-[96px] h-9 items-center justify-center gap-1.5 rounded-xl bg-red-500 hover:bg-red-600 text-white text-sm font-extrabold transition cursor-pointer shrink-0 shadow-xs"
              aria-label="Stop voice mode"
              title="Stop voice mode"
            >
              <PhoneOff className="h-4 w-4 shrink-0" /> End
            </button>
          </>
        ) : isListening ? (
          <>
            <span className="inline-flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
              <span className="w-1 h-2.5 rounded-full bg-orange-500 animate-pulse" />
              <span className="w-1 h-4 rounded-full bg-orange-500 animate-pulse [animation-delay:100ms]" />
              <span className="w-1 h-3 rounded-full bg-orange-500 animate-pulse [animation-delay:200ms]" />
            </span>
            <div className="flex-1 min-w-0 text-[15px] text-stone-800 truncate">
              {voice.liveTranscript || <span className="text-stone-400">Listening... speak your craving</span>}
            </div>
            <button
              type="button"
              onClick={voice.cancelListening}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-800 transition cursor-pointer shrink-0"
              aria-label="Cancel voice input"
              title="Cancel"
            >
              <X className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={voice.finishListening}
              className="tw-btn-primary inline-flex w-[96px] h-9 items-center justify-center gap-1.5 rounded-xl text-sm font-extrabold cursor-pointer shrink-0"
              aria-label="Insert dictated text"
              title="Done dictating"
            >
              <Check className="h-4 w-4 shrink-0" /> Done
            </button>
          </>
        ) : isTranscribing ? (
          <>
            <Loader2 className="h-4 w-4 text-orange-500 animate-spin shrink-0" />
            <div className="flex-1 text-[15px] text-stone-500">Transcribing your voice...</div>
            <button
              type="button"
              onClick={voice.cancelListening}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 cursor-pointer shrink-0"
              aria-label="Cancel transcription"
            >
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onFocus={() => setComposerFocused(true)}
              onBlur={() => setComposerFocused(false)}
              disabled={sending}
              placeholder="Ask Genie in English or Hinglish..."
              className="flex-1 bg-transparent text-[15px] text-stone-900 placeholder-stone-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={voice.startListening}
              disabled={sending}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-40 transition cursor-pointer shrink-0"
              aria-label="Dictate message into input"
              title="Dictate to text"
            >
              <Mic className="h-4 w-4" />
            </button>
            {hasText ? (
              <button
                type="submit"
                disabled={sending}
                className="tw-btn-primary inline-flex w-[96px] h-9 items-center justify-center gap-1.5 rounded-xl disabled:opacity-40 text-sm font-extrabold cursor-pointer shrink-0"
                aria-label="Send message"
              >
                <Send className="h-4 w-4 shrink-0" /> Send
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartVoiceCall}
                disabled={sending || isTranscribing}
                className="inline-flex w-[96px] h-9 items-center justify-center gap-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white disabled:opacity-40 text-sm font-extrabold transition cursor-pointer shrink-0 shadow-xs"
                aria-label="Start live voice call with Genie"
                title="Live voice call"
              >
                <AudioLines className="h-4 w-4 shrink-0" /> Speak
              </button>
            )}
          </>
        )}
      </form>
    </div>
  );

  return (
    <div className="h-dvh w-full overflow-hidden flex bg-stone-50 text-stone-900">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-stone-900/40 backdrop-blur-xs lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Collapsible Left Sidebar (desktop w-72 <-> w-16 icon rail) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 shrink-0 bg-white border-r border-stone-200 flex flex-col transition-all duration-200 lg:translate-x-0 ${sidebarOpen ? 'translate-x-0 w-72' : '-translate-x-full'
          } ${sidebarCollapsed ? 'lg:w-16' : 'lg:w-72'}`}
      >
        {/* Top brand + collapse toggle (logo swaps to expand icon on hover when minimized) */}
        <div className={`p-3 border-b border-stone-100 flex items-center ${sidebarCollapsed ? 'lg:justify-center' : 'justify-between'}`}>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="group relative flex items-center gap-2 min-w-0 cursor-pointer"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Twiggy Genie'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Twiggy Genie'}
          >
            {sidebarCollapsed ? (
              <div className="relative h-10 w-10 rounded-xl hover:bg-orange-50 flex items-center justify-center transition-colors">
                <img
                  src="/assets/twiggy-logo.svg"
                  alt="Twiggy"
                  className="h-9 w-9 object-contain transition-all duration-200 group-hover:opacity-0 group-hover:scale-75"
                />
                <PanelLeftOpen className="h-5 w-5 text-orange-600 absolute opacity-0 scale-75 transition-all duration-200 group-hover:opacity-100 group-hover:scale-100" />
              </div>
            ) : (
              <>
                <img src="/assets/twiggy-logo.svg" alt="Twiggy" className="h-8 w-8 object-contain shrink-0" />
                <span className="font-black text-base tracking-tight text-stone-900 truncate">
                  Twiggy <span className="text-orange-500">Genie</span>
                </span>
              </>
            )}
          </button>

          {!sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(true)}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="h-4.5 w-4.5" />
            </button>
          )}
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden p-1.5 text-stone-400 hover:text-stone-700 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Minimized Desktop Icon Rail (larger touch-friendly icons, no separate expand button) */}
        {sidebarCollapsed ? (
          <div className="hidden lg:flex flex-col items-center gap-2.5 py-4 flex-1">
            <button
              onClick={startNewChat}
              className="tw-press h-11 w-11 rounded-2xl bg-stone-900 hover:bg-orange-500 text-white shadow-sm flex items-center justify-center cursor-pointer"
              title="New Chat"
            >
              <PlusCircle className="h-5.5 w-5.5" />
            </button>
            <button
              onClick={() => { setSidebarTab('chats'); setSidebarCollapsed(false); }}
              className="tw-press h-11 w-11 rounded-2xl text-stone-600 hover:bg-stone-100 hover:text-stone-900 flex items-center justify-center cursor-pointer"
              title="Chats"
            >
              <MessageSquare className="h-5.5 w-5.5" />
            </button>
            <button
              onClick={() => { setSidebarTab('orders'); setSidebarCollapsed(false); }}
              className="tw-press h-11 w-11 rounded-2xl text-stone-600 hover:bg-stone-100 hover:text-stone-900 flex items-center justify-center cursor-pointer"
              title="Orders"
            >
              <History className="h-5.5 w-5.5" />
            </button>
            <button
              onClick={() => { setDrawerTab('group'); setDrawerOpen(true); }}
              className="tw-press h-11 w-11 rounded-2xl text-stone-600 hover:bg-orange-50 hover:text-orange-600 flex items-center justify-center cursor-pointer"
              title="Group Order"
            >
              <Users className="h-5.5 w-5.5" />
            </button>
            <button
              onClick={() => setShowMcpModal(true)}
              className="tw-press h-11 w-11 rounded-2xl text-orange-600 hover:bg-orange-50 flex items-center justify-center cursor-pointer"
              title="Copy MCP Setup"
            >
              <Plug className="h-5.5 w-5.5" />
            </button>
            <div className="mt-auto">
              <button onClick={() => setShowSettings(true)} title="Settings & Profile" className="tw-press cursor-pointer">
                <CityAvatar city={user.city} diet={user.diet} name={user.name} size="md" />
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="p-3">
              <button
                onClick={startNewChat}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-stone-900 hover:bg-orange-500 text-white py-2 text-xs font-bold transition shadow-xs"
              >
                <PlusCircle className="h-3.5 w-3.5" /> New Chat
              </button>
            </div>

            <div className="px-3 pb-2">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200">
                <button
                  onClick={() => setSidebarTab('chats')}
                  className={`py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition ${sidebarTab === 'chats' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
                    }`}
                >
                  <MessageSquare className="h-3 w-3" /> Chats
                </button>
                <button
                  onClick={() => setSidebarTab('orders')}
                  className={`py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition ${sidebarTab === 'orders' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
                    }`}
                >
                  <History className="h-3 w-3" /> Orders
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
              {sidebarTab === 'chats' ? (
                threads.filter((t) => t.messages.length > 0).length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-stone-400">No chats yet. Start a conversation!</p>
                ) : threads.filter((t) => t.messages.length > 0).map((t) => (
                  <div
                    key={t.id}
                    className={`group flex items-center gap-1 rounded-xl px-3 py-2 transition ${t.id === activeThread.id
                      ? 'bg-orange-50 text-orange-800 border border-orange-200 font-semibold shadow-xs'
                      : 'bg-white/70 text-stone-700 hover:bg-white hover:border-stone-300 border border-stone-200/80'
                      }`}
                  >
                    <button
                      type="button"
                      onClick={() => { setActiveThreadId(t.id); setSidebarOpen(false); }}
                      className="flex-1 min-w-0 text-left text-xs truncate cursor-pointer"
                    >
                      {t.title}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteThread(t.id);
                      }}
                      className="p-1 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 transition shrink-0 cursor-pointer"
                      aria-label={`Delete chat ${t.title}`}
                      title="Delete chat"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              ) : visibleOrders.length === 0 ? (
                <p className="text-xs text-stone-400 text-center py-8">No past orders yet.</p>
              ) : (
                visibleOrders.map((o) => {
                  const itemCount = o.items.reduce((sum, it) => sum + (it.quantity || 1), 0);
                  const placedMs = Date.parse(o.placed_at);
                  const timeLabel = Number.isFinite(placedMs) ? formatRelativeTime(placedMs) : '';
                  return (
                  <div
                    key={o.order_id}
                    onClick={() => setSelectedOrder(o)}
                    role="button"
                    tabIndex={0}
                    title="Tap for order details"
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedOrder(o); }}
                    className="group tw-press rounded-xl border border-stone-200 bg-stone-50 hover:border-orange-300 hover:bg-orange-50/40 p-2.5 space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-bold text-stone-900 truncate">{o.restaurant_name}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          hideOrder(o.order_id);
                        }}
                        className="p-0.5 rounded-md text-stone-400 hover:text-red-600 hover:bg-red-50 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 transition shrink-0 cursor-pointer"
                        aria-label={`Delete order ${o.order_id}`}
                        title="Remove from history"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                      <span>₹{o.total} · {itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
                      {timeLabel && <span className="text-[10px] text-stone-400 shrink-0">{timeLabel}</span>}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSidebarOpen(false);
                          sendMessage(formatReorderPrompt(o));
                        }}
                        className="text-[10px] font-bold text-orange-600 hover:underline cursor-pointer"
                      >
                        Order again
                      </button>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${o.status === 'CANCELLED' ? 'bg-red-100 text-red-700' : o.status === 'DELIVERED' ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'
                        }`}>
                        {o.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-stone-200 bg-stone-50/70 space-y-2">
              <button
                onClick={() => { setDrawerTab('group'); setDrawerOpen(true); }}
                className="tw-press w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:border-orange-300 hover:bg-orange-50/60 py-1.5 text-xs font-bold text-stone-800 cursor-pointer"
              >
                <Users className="h-3.5 w-3.5 text-orange-500" /> Group Order
              </button>
              <button
                onClick={() => setShowMcpModal(true)}
                className="tw-press w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 py-1.5 text-xs font-bold text-orange-700 cursor-pointer"
              >
                <Plug className="h-3.5 w-3.5" /> Copy MCP Setup
              </button>
              <button
                onClick={() => setShowSettings(true)}
                className="w-full flex items-center gap-2.5 rounded-xl p-2 hover:bg-white border border-transparent hover:border-stone-200 transition text-left"
              >
                <CityAvatar city={user.city} diet={user.diet} name={user.name} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-stone-900 truncate">{user.name}</div>
                  <div className="text-[10px] text-stone-500 truncate">
                    <span className={`font-bold ${DIET_TEXT_COLOR[user.diet] || 'text-stone-700'}`}>
                      {user.diet.toUpperCase()}
                    </span>{' '}
                    · {user.allergens.length ? `No ${user.allergens.join(', ')}` : 'No allergies'}
                  </div>
                </div>
                <Settings className="h-4 w-4 text-stone-400 shrink-0" />
              </button>
            </div>
          </>
        )}
      </aside>

      {/* Main Column: ZERO top bar, subtle drifting ambient background, floating icons + scrollable chat */}
      <div className="relative flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Subtle GPU-composited moving ambient background */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <div className="tw-ambient-a absolute -top-24 -left-16 h-80 w-80 sm:h-[26rem] sm:w-[26rem] rounded-full bg-orange-200/35 blur-3xl" />
          <div className="tw-ambient-b absolute top-1/3 -right-24 h-72 w-72 sm:h-[24rem] sm:w-[24rem] rounded-full bg-amber-200/30 blur-3xl" />
          <div className="tw-ambient-c absolute -bottom-24 left-1/3 h-64 w-64 sm:h-[22rem] sm:w-[22rem] rounded-full bg-emerald-100/35 blur-3xl" />
        </div>
        {/* Floating Corner Icons */}
        <button
          onClick={() => setSidebarOpen(true)}
          className="tw-press lg:hidden fixed top-3 left-3 z-30 h-10 w-10 rounded-full bg-white/95 backdrop-blur-md border border-stone-200/90 hover:border-orange-300 shadow-md flex items-center justify-center text-stone-700 cursor-pointer"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="fixed top-3 right-3 sm:right-5 z-30 flex items-center gap-2">
          <button
            onClick={() => { setDrawerTab('group'); setDrawerOpen(true); }}
            className="tw-press inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md border border-stone-200/90 hover:border-orange-400 shadow-md hover:shadow-lg px-3.5 h-10 text-xs font-bold text-stone-900 cursor-pointer"
            aria-label="Open group order"
          >
            <Users className="h-4 w-4 text-orange-500" />
            <span className="hidden sm:inline">Group Order</span>
          </button>

          <button
            onClick={() => { setDrawerTab('cart'); setDrawerOpen(true); }}
            className="tw-press inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md border border-stone-200/90 hover:border-orange-400 shadow-md hover:shadow-lg px-3.5 h-10 text-xs font-bold text-stone-900 cursor-pointer"
            aria-label="Open basket"
          >
            <ShoppingBag className="h-4 w-4 text-orange-500" />
            <span className="hidden sm:inline">Basket</span>
            {(cart?.item_count || 0) > 0 && (
              <span className="h-5 min-w-5 px-1 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center animate-bubble-pop">
                {cart?.item_count}
              </span>
            )}
          </button>
        </div>

        {/* Floating Dynamic Active Order Delivery Pill (auto-minimizes while typing; click opens live tracker) */}
        {activeOrder && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-20 w-[calc(100%-8.5rem)] max-w-md pointer-events-auto">
            <button
              type="button"
              onClick={() => setSelectedOrder(activeOrder)}
              title="Open live delivery tracker"
              className={`tw-press w-full border border-orange-200 bg-white/95 hover:border-orange-400 backdrop-blur shadow-lg text-left transition-all cursor-pointer ${
                isBannerCompact
                  ? 'rounded-full px-3 py-1.5 flex items-center justify-between gap-2'
                  : 'rounded-2xl px-3.5 py-2.5'
              }`}
            >
              {isBannerCompact ? (
                <>
                  <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
                    <div className="scale-75 origin-left -mr-1.5 shrink-0">
                      <RunningGenieIcon active={activeOrder.status !== 'DELIVERED'} />
                    </div>
                    <span className="font-bold text-stone-900 truncate">{activeOrder.restaurant_name}</span>
                    <span className="text-orange-600 font-semibold shrink-0">{activeOrder.status.replace(/_/g, ' ')}</span>
                  </div>
                  <span className="text-[10px] font-bold text-stone-500 shrink-0">~{activeOrder.eta_minutes}m</span>
                </>
              ) : (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      <span className="font-bold text-stone-900 truncate">{activeOrder.restaurant_name}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 shrink-0">
                        {activeOrder.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-500 shrink-0">
                      <span>~{activeOrder.eta_minutes}m</span>
                      <span className="text-[10px] text-orange-600 font-bold">Track</span>
                    </div>
                  </div>
                  <DeliveryProgressBar status={activeOrder.status} />
                </div>
              )}
            </button>
          </div>
        )}

        {/* Unconfirmed Allergens Notice */}
        {!user.allergens_confirmed && (
          <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-800 flex items-center justify-center gap-2 z-10">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Please confirm your food allergies before ordering.</span>
            <a href="/onboarding/allergens" className="underline font-bold text-amber-900">Confirm</a>
          </div>
        )}

        {/* Pending External MCP High-Value Order Approvals (always floats cleanly above composer) */}
        <PendingApprovalPill
          approvals={pendingApprovals}
          busyId={approvalBusyId}
          onDecision={handleApprovalDecision}
        />

        {/* Unified animated chat shell: hero collapses smoothly & SAME composer glides to bottom */}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col">
          {/* Scrollable Messages Area (smoothly takes full height after first message) */}
          <main
            className={`min-h-0 overflow-y-auto px-3 sm:px-5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isNewChat
              ? 'flex-[0.0001] opacity-0 pointer-events-none pt-0 pb-0'
              : 'flex-1 opacity-100 pt-16 pb-4'
              }`}
          >
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.map((m, idx) => {
                const prevTs = idx > 0 ? messages[idx - 1].timestamp : undefined;
                const curTs = m.timestamp || (idx === 0 ? activeThread?.createdAt : undefined);
                const showTimeDivider =
                  Boolean(curTs) && (idx === 0 || (prevTs !== undefined && (curTs as number) - prevTs >= LONG_GAP_MS));
                const divider = showTimeDivider ? (
                  <div className="flex justify-center py-1 select-none">
                    <span className="rounded-full bg-stone-100/90 border border-stone-200/70 px-2.5 py-0.5 text-[10px] font-semibold text-stone-500">
                      {formatDividerTime(curTs as number)}
                    </span>
                  </div>
                ) : null;
                const itemNode =
                m.kind === 'voice_started' || m.kind === 'voice_stopped' ? (
                  <div key={m.id} className="flex items-center gap-3 py-1 select-none animate-step-in">
                    <div className="flex-1 h-px bg-stone-200/80" />
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                        m.kind === 'voice_started'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-stone-200 bg-stone-100 text-stone-500'
                      }`}
                    >
                      {m.kind === 'voice_started' ? (
                        <Phone className="h-3 w-3" />
                      ) : (
                        <PhoneOff className="h-3 w-3" />
                      )}
                      {m.content}
                    </span>
                    <div className="flex-1 h-px bg-stone-200/80" />
                  </div>
                ) : m.role === 'user' ? (
                  m.content ? (
                    <div key={m.id} className="flex flex-col items-end">
                      <div className="max-w-[90%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed shadow-xs animate-bubble-pop bg-orange-500 text-white font-medium rounded-br-sm whitespace-pre-wrap">
                        {m.content}
                      </div>
                    </div>
                  ) : null
                ) : (
                  <div key={m.id} className="flex items-start gap-3 animate-step-in">
                    {/* Goofy Genie mascot directly without a boxed frame */}
                    <img
                      src="/assets/genie-wave.png"
                      alt="Genie"
                      className={`h-11 w-11 object-contain shrink-0 -mt-0.5 select-none ${m.streaming ? 'animate-lamp-sway' : ''}`}
                    />

                    <div className="flex-1 min-w-0 flex flex-col items-start">
                      <ExecutionTimeline activity={m.activity} toolCalls={m.toolCalls || []} elapsedMs={m.elapsedMs} streaming={m.streaming} />

                      {m.content && (
                        <div className="flex flex-col items-start gap-1 max-w-[95%] sm:max-w-[92%]">
                          <div className="rounded-2xl px-4 py-3 text-[15px] leading-relaxed shadow-xs bg-white text-stone-900 border border-stone-200 rounded-tl-sm animate-bubble-pop">
                            <TypewriterRichText
                              content={m.content}
                              animate={Boolean(liveMsgIds[m.id] || m.streaming)}
                              onComplete={() => setTypedDoneIds((prev) => ({ ...prev, [m.id]: true }))}
                            />
                          </div>
                          {!m.streaming && (
                            <button
                              type="button"
                              onClick={() => {
                                if (voice.speakingMsgId === m.id) {
                                  voice.stopSpeaking();
                                } else {
                                  void voice.speak(m.content, m.id);
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
                                voice.speakingMsgId === m.id
                                  ? 'bg-orange-100 text-orange-700'
                                  : 'text-stone-400 hover:bg-stone-100 hover:text-stone-700'
                              }`}
                              title={voice.speakingMsgId === m.id ? 'Stop reading' : 'Read aloud'}
                              aria-label={voice.speakingMsgId === m.id ? 'Stop reading' : 'Read aloud'}
                            >
                              {voice.speakingMsgId === m.id ? (
                                <>
                                  <Square className="h-2.5 w-2.5 fill-current" /> Stop
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-3 w-3" /> Read
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}

                      {m.elicitation && (
                        <ElicitationCard
                          token={token}
                          prompt={m.elicitation}
                          onProfileUpdated={(u) => setUser(u)}
                          onRetryConfirm={(p) =>
                            sendMessage(
                              p.confirmation_id
                                ? `I have approved confirmation ${p.confirmation_id}. Please place the order now.`
                                : 'I have approved the order. Please place it now.',
                            )
                          }
                        />
                      )}

                      {m.cards && (!liveMsgIds[m.id] || (!m.streaming && (!m.content || typedDoneIds[m.id]))) && (
                        <CardCarousels
                          cards={m.cards}
                          cartQuantities={cartQuantities}
                          isLatestPreview={m.id === latestPreviewMsgId}
                          onExploreRestaurant={handleExploreRestaurant}
                          onQuickAddDish={handleQuickAddDish}
                          onUpdateDishQty={handleUpdateDishQty}
                          onUpdatePreviewQty={(dishId, nextQty) => handleUpdatePreviewQty(m.id, dishId, nextQty)}
                          onConfirmPreview={(p, hv) => handlePlaceOrder(p, hv)}
                        />
                      )}
                    </div>
                  </div>
                );
                return (
                  <div key={m.id} className="space-y-4">
                    {divider}
                    {itemNode}
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>
          </main>

          {/* Animated Hero Spacer above Composer on New Chat */}
          <div
            className={`flex flex-col items-center justify-end px-4 text-center overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isNewChat
              ? 'flex-1 opacity-100 translate-y-0 scale-100 pb-6'
              : 'flex-[0.0001] max-h-0 opacity-0 -translate-y-6 scale-95 pb-0 pointer-events-none'
              }`}
          >
            <img
              src="/assets/genie-wave.png"
              alt="Twiggy Genie mascot waving with takeout"
              className="h-44 sm:h-52 object-contain animate-float"
            />
            <h1 key={newChatSeed} className="text-3xl sm:text-4xl font-black tracking-tight text-stone-900 mt-1 animate-step-in">
              {heroGreeting}
            </h1>
            <p className="text-sm sm:text-base text-stone-500 mt-2 max-w-md">
              {user.city} ·{' '}
              <span className={`font-bold ${DIET_TEXT_COLOR[user.diet] || 'text-stone-700'}`}>
                {user.diet.toUpperCase()}
              </span>
              {user.allergens.length > 0 ? ` · No ${user.allergens.join(', ')}` : ' · No allergies'}
            </p>
          </div>

          {/* ONE Persistent Composer that smoothly glides from Center to Sticky Bottom */}
          <footer
            className={`shrink-0 bg-gradient-to-t from-stone-50 via-stone-50/95 to-transparent px-3 sm:px-5 pt-2 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isNewChat ? 'pb-3' : 'pb-6 sm:pb-7'
              }`}
          >
            {composerForm}
          </footer>

          {/* Animated Suggestions & Quick Prompts below Composer on New Chat */}
          <div
            className={`flex flex-col items-center px-4 sm:px-8 text-center overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isNewChat
              ? 'flex-1 opacity-100 translate-y-0 pt-3'
              : 'flex-[0.0001] max-h-0 opacity-0 translate-y-6 pt-0 pointer-events-none'
              }`}
          >
            <div className="w-full max-w-4xl flex flex-col items-center gap-2.5">
              {/* Level 1: Live weather / time suggestion */}
              {suggestions && (
                <div className="flex justify-center w-full">
                  <button
                    onClick={() => sendMessage(`Find ${suggestions.suggestions[0]?.dish_name || 'something warm'} in ${user.city}`)}
                    className="tw-press inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 hover:bg-orange-100 px-4 py-2 text-[13px] font-semibold text-orange-800 cursor-pointer"
                  >
                    <CloudSun className="h-4 w-4 shrink-0 text-orange-500" /> {suggestions.reason}
                  </button>
                </div>
              )}

              {/* Level 2: Personalized usual & Hinglish quick picks */}
              <div className="flex flex-wrap lg:flex-nowrap justify-center gap-2.5 w-full">
                {quickPrompts.slice(0, 2).map((qp, idx) => (
                  <button
                    key={qp}
                    style={{ animationDelay: `${idx * 55}ms` }}
                    onClick={() => sendMessage(qp)}
                    className="tw-press animate-step-in inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white/95 hover:border-orange-400 hover:bg-orange-50 hover:shadow-md px-4 py-2 text-[13px] font-semibold text-stone-700 shadow-xs cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-orange-500" /> {qp}
                  </button>
                ))}
              </div>

              {/* Level 3: Quick discovery & open-ended prompts */}
              <div className="flex flex-wrap lg:flex-nowrap justify-center gap-2.5 w-full">
                {quickPrompts.slice(2).map((qp, idx) => (
                  <button
                    key={qp}
                    style={{ animationDelay: `${(idx + 2) * 55}ms` }}
                    onClick={() => sendMessage(qp)}
                    className="tw-press animate-step-in inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white/95 hover:border-orange-400 hover:bg-orange-50 hover:shadow-md px-4 py-2 text-[13px] font-semibold text-stone-700 shadow-xs cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-orange-500" /> {qp}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Drawers & Modals */}
      {drawerOpen && (
        <CartGroupDrawer
          token={token}
          user={user}
          cart={cart}
          preview={preview}
          initialTab={drawerTab}
          initialJoinCode={initialJoinCode}
          onClose={() => setDrawerOpen(false)}
          onUpdateQty={updateQty}
          onPreview={handlePreview}
          onPlaceOrder={(hv) => handlePlaceOrder(preview, hv)}
          onOrderPlaced={() => refreshAll(token)}
          cartError={cartError}
        />
      )}

      {showMcpModal && <McpSetupModal token={token} onClose={() => setShowMcpModal(false)} />}
      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onReorder={(o) => {
            setSidebarOpen(false);
            sendMessage(formatReorderPrompt(o));
          }}
          onOpenHelp={(o) => setSupportOrder(o)}
        />
      )}
      {supportOrder && (
        <SupportChatModal
          token={token}
          order={supportOrder}
          onClose={() => setSupportOrder(null)}
        />
      )}
      {showSettings && (
        <SettingsModal
          token={token}
          user={user}
          chatCount={threads.length}
          orderCount={visibleOrders.length}
          onUpdated={setUser}
          onOpenMcp={() => setShowMcpModal(true)}
          onClearChats={clearAllChats}
          onClearOrders={clearOrderHistory}
          onLogout={handleLogout}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
