import { useState } from 'react';
import { Check, Copy, Eye, EyeOff, Plug, X } from 'lucide-react';
import { MCP_PUBLIC_URL } from '../api';
import { AnimatedModal } from './SkinnedControls';

interface McpSetupModalProps {
  token: string;
  onClose: () => void;
}

export function McpSetupModal({ token, onClose }: McpSetupModalProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: MCP_PUBLIC_URL,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <AnimatedModal onClose={onClose} maxWidth="max-w-lg">
      {(requestClose) => (
        <div className="overflow-hidden rounded-3xl">
          <div className="bg-gradient-to-br from-orange-50 via-amber-50/60 to-white px-5 pt-5 pb-4 border-b border-orange-100/80 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-2xl bg-orange-500 text-white flex items-center justify-center shadow-md shadow-orange-200/70">
                <Plug className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-base font-black text-stone-900">Connect Any AI Assistant via MCP</h2>
                <p className="text-[11px] text-stone-500">Claude Desktop, Cursor, or MCP Inspector</p>
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="tw-press h-8 w-8 rounded-full bg-white border border-stone-200 hover:border-orange-300 flex items-center justify-center text-stone-500 hover:text-stone-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <p className="text-xs text-stone-600 leading-relaxed">
              Use this URL and token in any MCP client. They share the same account, basket, and safety guardrails as Genie.
            </p>

            <div className="space-y-1.5">
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500">MCP Endpoint URL</label>
              <div className="flex items-center gap-2 min-w-0">
                <code className="flex-1 min-w-0 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs text-emerald-700 font-semibold truncate">
                  {MCP_PUBLIC_URL}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('url', MCP_PUBLIC_URL)}
                  className={`tw-press inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer ${
                    copied === 'url' ? 'bg-emerald-500 text-white' : 'bg-stone-900 hover:bg-orange-500 text-white'
                  }`}
                >
                  {copied === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'url' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500">Your Bearer Token</label>
              <div className="flex items-center gap-2 min-w-0">
                <code className="flex-1 min-w-0 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs text-stone-800 truncate">
                  {showToken ? token : `${token.slice(0, 10)}${'•'.repeat(24)}`}
                </code>
                <button
                  type="button"
                  onClick={() => setShowToken((s) => !s)}
                  className="tw-press rounded-xl border border-stone-200 bg-white hover:bg-stone-50 p-2.5 text-stone-600 cursor-pointer"
                  title={showToken ? 'Hide token' : 'Reveal token'}
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('token', token)}
                  className={`tw-press inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer ${
                    copied === 'token' ? 'bg-emerald-500 text-white' : 'bg-stone-900 hover:bg-orange-500 text-white'
                  }`}
                >
                  {copied === 'token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'token' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500">Claude Desktop / Cursor Config</label>
                <button
                  type="button"
                  onClick={() => copyText('config', claudeConfig)}
                  className="tw-press inline-flex items-center gap-1 text-xs font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                >
                  {copied === 'config' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'config' ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>
              <pre className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-50 to-orange-50/30 p-3.5 text-[11px] font-mono text-stone-800 overflow-x-auto shadow-xs leading-relaxed">
                {claudeConfig}
              </pre>
            </div>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
}
