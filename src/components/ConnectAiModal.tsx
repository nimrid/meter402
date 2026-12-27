import { useEffect, useState } from 'react';
import { Check, Copy, Plug, Terminal, X } from 'lucide-react';

interface ConnectAiModalProps {
  open: boolean;
  onClose: () => void;
}

type ClientTab = 'claude' | 'chatgpt' | 'cursor';

const EXPOSED_TOOLS = [
  { name: 'list_utilities', desc: 'List all 23 Nigerian billers across 6 categories' },
  { name: 'get_service_plans', desc: 'Fetch live VTpass data plans, TV bouquets & exam PINs' },
  { name: 'get_agent_policy', desc: 'Inspect active spend caps & remaining 24h budget' },
  { name: 'verify_meter', desc: 'Verify meter, TV smartcard/IUC, or JAMB Profile ID' },
  { name: 'vend_electricity', desc: 'Buy prepaid power via MeterEscrow + cNGN x402' },
  { name: 'vend_airtime', desc: 'Buy MTN/Airtel/Glo/9mobile airtime via x402' },
  { name: 'vend_bill', desc: 'Pay Data, Cable TV, Education PINs, or Motor Insurance' },
  { name: 'get_recent_receipts', desc: 'Read settled & auto-refunded Stellar receipts' },
];

export function ConnectAiModal({ open, onClose }: ConnectAiModalProps) {
  const [tab, setTab] = useState<ClientTab>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const mcpUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'http://127.0.0.1:4020/mcp';
  const isLocalhost = mcpUrl.includes('localhost') || mcpUrl.includes('127.0.0.1');

  const cursorRemoteSnippet = JSON.stringify(
    {
      mcpServers: {
        meter402: {
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  );

  const stdioSnippet = JSON.stringify(
    {
      mcpServers: {
        meter402: {
          command: 'npm',
          args: ['run', 'mcp'],
          cwd: '/path/to/meter402',
        },
      },
    },
    null,
    2,
  );

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-ai-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
              aria-hidden="true"
            >
              <Plug className="h-4 w-4" />
            </div>
            <div>
              <h3 id="connect-ai-title" className="text-sm font-semibold text-[var(--ink)]">
                Connect Meter402 to Claude, ChatGPT &amp; Cursor
              </h3>
              <p className="text-xs text-[var(--ink-subtle)]">
                Remote Streamable HTTP MCP (<code className="font-mono-tech">/mcp</code>) + local stdio
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Connect AI dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-subtle)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          {/* Remote MCP URL copy bar */}
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              Remote MCP Server URL
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="font-mono-tech flex-1 truncate rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]">
                {mcpUrl}
              </code>
              <button
                type="button"
                onClick={() => void copyText('url', mcpUrl)}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
              >
                {copiedKey === 'url' ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy URL
                  </>
                )}
              </button>
            </div>
            {isLocalhost && (
              <p className="mt-1.5 text-[11px] text-[var(--amber)]">
                Running locally: Claude.ai / ChatGPT cloud connectors need a public HTTPS URL (e.g. Cloudflare Tunnel, ngrok, or deployed domain). Cursor &amp; Claude Desktop work locally right now.
              </p>
            )}
          </div>

          {/* Client Tabs */}
          <div className="flex gap-1.5 rounded-xl bg-[var(--bg)] p-1" role="tablist">
            {(
              [
                { id: 'claude', label: 'Claude' },
                { id: 'chatgpt', label: 'ChatGPT' },
                { id: 'cursor', label: 'Cursor / Claude Code' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
                  tab === item.id
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-subtle)] hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          {tab === 'claude' && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              <p className="font-semibold text-[var(--ink)]">Claude.ai (Web / Mobile / Desktop)</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                <li>
                  Open <strong className="text-[var(--ink)]">Settings → Connectors</strong> and click{' '}
                  <strong className="text-[var(--ink)]">Add custom connector</strong>.
                </li>
                <li>
                  Name it <code className="font-mono-tech text-[var(--ink)]">Meter402</code> and paste the Remote MCP URL above.
                </li>
                <li>
                  Ask Claude: <em className="text-[var(--ink)]">"Verify IKEDC meter 1111111111111 and buy ₦500 power if it's within my daily cap."</em>
                </li>
              </ol>
            </div>
          )}

          {tab === 'chatgpt' && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              <p className="font-semibold text-[var(--ink)]">ChatGPT (Apps &amp; Connectors / Developer Mode)</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                <li>
                  Open <strong className="text-[var(--ink)]">Settings → Apps &amp; Connectors → Advanced → Developer Mode</strong>.
                </li>
                <li>
                  Click <strong className="text-[var(--ink)]">Create</strong>, select <strong className="text-[var(--ink)]">MCP Server</strong>, and paste the Remote MCP URL above.
                </li>
                <li>
                  Ask ChatGPT: <em className="text-[var(--ink)]">"Check my Meter402 spending policy and send ₦100 MTN airtime to 08011111111."</em>
                </li>
              </ol>
            </div>
          )}

          {tab === 'cursor' && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
                    <Terminal className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                    Remote HTTP Config (mcp.json)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('remote', cursorRemoteSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--emerald)] hover:underline"
                  >
                    {copiedKey === 'remote' ? 'Copied!' : 'Copy JSON'}
                  </button>
                </div>
                <pre className="font-mono-tech mt-2 overflow-x-auto text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {cursorRemoteSnippet}
                </pre>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
                    <Terminal className="h-3.5 w-3.5 text-[var(--ink-subtle)]" aria-hidden="true" />
                    Local Stdio Config (Claude Desktop / Claude Code)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('stdio', stdioSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--emerald)] hover:underline"
                  >
                    {copiedKey === 'stdio' ? 'Copied!' : 'Copy JSON'}
                  </button>
                </div>
                <pre className="font-mono-tech mt-2 overflow-x-auto text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {stdioSnippet}
                </pre>
              </div>
            </div>
          )}

          {/* Exposed Tools */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              8 Tools Exposed (All Gated by Your Policy Firewall &amp; On-Chain Cap)
            </p>
            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {EXPOSED_TOOLS.map((t) => (
                <div
                  key={t.name}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 px-2.5 py-1.5"
                >
                  <p className="font-mono-tech text-[11px] font-semibold text-[var(--emerald)]">
                    {t.name}
                  </p>
                  <p className="text-[11px] text-[var(--ink-subtle)]">{t.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

