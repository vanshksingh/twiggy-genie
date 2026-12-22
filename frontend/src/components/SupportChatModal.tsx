import React, { useEffect, useRef, useState } from 'react';
import { Headphones, Loader2, Send, X } from 'lucide-react';
import { OrderRecord } from '../types';
import { AnimatedModal } from './SkinnedControls';

const GENIE_BASE = import.meta.env.VITE_GENIE_BASE_URL || '';

interface SupportMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

function formatSupportTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

const QUICK_ISSUES = [
  'Where is my order?',
  'Item missing or wrong',
  'Change delivery instructions',
  'How do refunds work?',
];

interface SupportChatModalProps {
  token: string;
  order: OrderRecord;
  onClose: () => void;
}

export function SupportChatModal({ token, order, onClose }: SupportChatModalProps) {
  const [messages, setMessages] = useState<SupportMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: `Hi! I'm Twiggy Care for ${order.order_id} from ${order.restaurant_name}. What can I help with?`,
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const itemsSummary = order.items.map((i) => `${i.quantity}x ${i.dish_name}`).join(', ');

  const sendHelp = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) return;
    const userMsg: SupportMsg = { id: `u_${Date.now()}`, role: 'user', content: clean, timestamp: Date.now() };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    try {
      const resp = await fetch(`${GENIE_BASE}/api/genie/support`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: clean,
          order_id: order.order_id,
          restaurant_name: order.restaurant_name,
          status: order.status,
          total: order.total,
          items_summary: itemsSummary,
          history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { reply?: string };
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: data.reply || `Noted for ${order.order_id}! This is a demo support placeholder.`,
          timestamp: Date.now(),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: `Thanks! I logged "${clean}" for ${order.order_id} (demo support placeholder, no real ticket created).`,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendHelp(input);
  };

  return (
    <AnimatedModal onClose={onClose} maxWidth="max-w-md">
      {(requestClose) => (
        <div className="flex flex-col h-[520px] max-h-[82dvh] overflow-hidden rounded-3xl">
          {/* Header */}
          <div className="shrink-0 bg-gradient-to-br from-sky-50 via-white to-orange-50/60 px-5 py-4 border-b border-stone-200/80 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-sky-700">
                <Headphones className="h-3.5 w-3.5" /> Order Help · Demo
              </div>
              <h2 className="text-base font-black text-stone-900 mt-0.5 truncate">{order.restaurant_name}</h2>
              <div className="flex items-center gap-2 mt-1 text-[10px] text-stone-500">
                <code className="font-mono bg-white border border-stone-200 px-1.5 py-0.5 rounded">{order.order_id}</code>
                <span className="font-bold text-stone-600">{order.status.replace(/_/g, ' ')}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              aria-label="Close support chat"
              className="tw-press h-8 w-8 rounded-full bg-white border border-stone-200 hover:border-orange-300 flex items-center justify-center text-stone-500 hover:text-stone-900 cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Chat body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-stone-50/70">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs ${
                    m.role === 'user'
                      ? 'bg-orange-500 text-white rounded-br-sm font-medium'
                      : 'bg-white border border-stone-200 text-stone-800 rounded-bl-sm'
                  }`}
                >
                  {m.content}
                </div>
                <span className="mt-1 px-1 text-[10px] text-stone-400">
                  {formatSupportTime(m.timestamp)}
                </span>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-1.5 rounded-2xl bg-white border border-stone-200 px-3 py-2 text-[11px] text-stone-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" /> Typing...
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick chips */}
          <div className="shrink-0 px-3 pt-2 pb-1 bg-white border-t border-stone-100 flex flex-wrap gap-1.5">
            {QUICK_ISSUES.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => sendHelp(q)}
                className="tw-press text-[10px] font-semibold px-2.5 py-1 rounded-full border border-stone-200 bg-stone-50 hover:border-sky-300 hover:bg-sky-50 text-stone-700 cursor-pointer disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form onSubmit={handleSubmit} className="shrink-0 p-3 bg-white flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about this order (placeholder chat)..."
              className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="tw-press h-8 w-8 rounded-xl bg-sky-600 hover:bg-sky-700 text-white flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
              aria-label="Send support message"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </AnimatedModal>
  );
}
