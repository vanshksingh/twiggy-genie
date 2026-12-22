const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const GENIE_BASE = (import.meta.env.VITE_GENIE_BASE_URL || '').replace(/\/$/, '');

export const MCP_PUBLIC_URL =
  import.meta.env.VITE_MCP_URL || `${window.location.origin}/mcp`;

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = (data && (data.message || data.detail)) || `Request failed (${resp.status})`;
    const err = new Error(msg) as Error & { code?: string; status?: number; details?: Record<string, unknown> };
    err.code = data?.error;
    err.status = resp.status;
    err.details = data?.details;
    throw err;
  }
  return data as T;
}

export interface StreamCallbacks {
  onActivity: (item: Record<string, unknown>) => void;
  onToolStart: (item: Record<string, unknown>) => void;
  onToolCall: (item: Record<string, unknown>) => void;
  onCards: (item: Record<string, unknown>) => void;
  onElicitation: (item: Record<string, unknown>) => void;
  onToken: (text: string) => void;
  onCartSync: () => void;
  onOrderUpdate: (order: Record<string, unknown>) => void;
  onError: (message: string) => void;
  onDone: (elapsedMs?: number) => void;
}

export async function streamGenieChat(
  token: string,
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  cb: StreamCallbacks,
  conversationId: string = 'default',
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetch(`${GENIE_BASE}/api/genie/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message, history, conversation_id: conversationId }),
    signal,
  });

  if (!resp.ok || !resp.body) {
    const txt = await resp.text().catch(() => 'Genie service unreachable');
    cb.onError(txt || `HTTP ${resp.status}`);
    cb.onDone();
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';

    for (const frame of frames) {
      let event = 'message';
      let dataStr = '';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }
      if (event === 'activity') cb.onActivity(parsed);
      else if (event === 'tool_start') cb.onToolStart(parsed);
      else if (event === 'tool_call') cb.onToolCall(parsed);
      else if (event === 'cards') cb.onCards(parsed);
      else if (event === 'elicitation') cb.onElicitation(parsed);
      else if (event === 'token') cb.onToken(String(parsed.text || ''));
      else if (event === 'cart_sync') cb.onCartSync();
      else if (event === 'order_update') cb.onOrderUpdate(parsed);
      else if (event === 'error') cb.onError(String(parsed.message || 'Error'));
      else if (event === 'done') cb.onDone(typeof parsed.elapsed_ms === 'number' ? parsed.elapsed_ms : undefined);
    }
  }
}

export async function transcribeAudio(token: string, blob: Blob, filename = 'speech.webm'): Promise<string> {
  const form = new FormData();
  form.append('file', blob, filename);
  const resp = await fetch(`${GENIE_BASE}/api/genie/transcribe`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error((data && (data.detail || data.message)) || `Transcription failed (${resp.status})`);
  }
  return String(data.text || '').trim();
}

export async function speakGenieText(
  token: string,
  text: string,
  voice?: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const resp = await fetch(`${GENIE_BASE}/api/genie/speak`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text, ...(voice ? { voice } : {}) }),
    signal,
  });
  if (!resp.ok) {
    throw new Error(`TTS failed (${resp.status})`);
  }
  return resp.blob();
}

export interface RealtimeSessionToken {
  value: string;
  expires_at?: number;
  model: string;
  voice: string;
  tools?: string[];
}

export interface McpProxyResponse {
  tool: string;
  label: string;
  args: Record<string, unknown>;
  status: 'completed' | 'failed';
  is_error: boolean;
  error_code?: string | null;
  phase?: 'tool' | 'elicitation' | 'confirming' | 'retrying';
  elicitation_mode?: 'form' | 'url';
  duration_ms: number;
  summary: string;
  result: Record<string, unknown>;
  model_output?: Record<string, unknown>;
  cards?: Record<string, unknown> | null;
  elicitation?: Record<string, unknown> | null;
}

export async function callGenieMcpTool(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<McpProxyResponse> {
  const resp = await fetch(`${GENIE_BASE}/api/genie/mcp-call`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, arguments: args }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error((data && (data.detail || data.message)) || `MCP call failed (${resp.status})`);
  }
  return data as McpProxyResponse;
}

export async function createRealtimeSession(
  token: string,
  voice?: string,
): Promise<RealtimeSessionToken> {
  const resp = await fetch(`${GENIE_BASE}/api/genie/realtime/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ ...(voice ? { voice } : {}) }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.value) {
    throw new Error((data && (data.detail || data.message)) || `Realtime session failed (${resp.status})`);
  }
  return data as RealtimeSessionToken;
}

export async function subscribeSSE(
  path: string,
  token: string,
  onEvent: (event: string, data: Record<string, unknown>) => void,
  signal: AbortSignal,
): Promise<void> {
  const resp = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
    signal,
  });
  if (!resp.ok || !resp.body) return;

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      let event = 'message';
      let dataStr = '';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        onEvent(event, JSON.parse(dataStr));
      } catch {
        // ignore malformed frame
      }
    }
  }
}
