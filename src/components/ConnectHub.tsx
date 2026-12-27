import { useState } from 'react';
import { Check, Copy, ExternalLink, Plug, Terminal } from 'lucide-react';
import type { SystemStatus } from '../lib/api';

interface ConnectHubProps {
  status: SystemStatus | null;
}

type ClientTab = 'claude' | 'chatgpt' | 'cursor';

const EXPOSED_TOOLS = [
  { name: 'list_utilities', desc: 'List all 23 Nigerian billers (Power, Airtime, Data, TV, Education, Insurance)' },
  { name: 'get_service_plans', desc: 'Fetch live VTpass data plans, TV bouquets, exam PINs & insurance tiers' },
  { name: 'get_agent_policy', desc: 'Inspect active spend caps & remaining 24h budget' },
  { name: 'verify_meter', desc: 'Verify prepaid meter, TV smartcard/IUC, or JAMB Profile ID' },
  { name: 'vend_electricity', desc: 'Buy prepaid power via MeterEscrow + cNGN x402' },
  { name: 'vend_airtime', desc: 'Buy MTN/Airtel/Glo/9mobile airtime via x402' },
  { name: 'vend_bill', desc: 'Pay Data, DStv/GOtv/StarTimes, WAEC/JAMB, or Motor Insurance' },
  { name: 'get_recent_receipts', desc: 'Read settled & auto-refunded Stellar receipts' },
];

export function ConnectHub({ status }: ConnectHubProps) {
  const [tab, setTab] = useState<ClientTab>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4020';
  const mcpUrl = `${origin}/mcp`;
  const manifestUrl = `${origin}/.well-known/x402.json`;
  const isLocalhost = mcpUrl.includes('localhost') || mcpUrl.includes('127.0.0.1');

  const cursorRemoteSnippet = JSON.stringify(
    { mcpServers: { meter402: { url: mcpUrl } } },
    null,
    2,
  );
  const stdioSnippet = JSON.stringify(
    { mcpServers: { meter402: { command: 'npm', args: ['run', 'mcp'], cwd: '/path/to/meter402' } } },
    null,
    2,
  );

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const escrowId =
    status?.escrow?.contractId ?? 'CC2GA76PXR6362PZBVVZWP3DF6BFVAWORI7FBVBMOFL7ME2PS2UYULJ4';

  return (
    <div className="grid gap-6 md:grid-cols-12">
      {/* Left: Connect to Claude / ChatGPT / Cursor */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)] md:col-span-7 sm:p-6">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
            aria-hidden="true"
          >
            <Plug className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Connect Meter402 to Your AI
            </h2>
            <p className="text-xs text-[var(--ink-subtle)]">
              Standard Streamable HTTP MCP (<code className="font-mono-tech">/mcp</code>) + local stdio
            </p>
          </div>
        </div>

        {/* Copy URL */}
        <div className="mt-5">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
            Remote MCP Server URL
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="font-mono-tech flex-1 truncate rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-xs text-[var(--ink)]">
              {mcpUrl}
            </code>
            <button
              type="button"
              onClick={() => void copyText('url', mcpUrl)}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--emerald)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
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
            <p className="mt-2 rounded-lg border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 text-xs text-[var(--amber)]">
              Running on localhost: cloud connectors (Claude.ai / ChatGPT) need a public HTTPS URL (e.g. Cloudflare Tunnel, ngrok, or deployed domain). Cursor &amp; Claude Desktop work locally right now.
            </p>
          )}
        </div>

        {/* Client Tabs */}
        <div className="mt-5 flex gap-1.5 rounded-xl bg-[var(--bg)] p-1" role="tablist">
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
              className={`min-h-[38px] flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
                tab === item.id
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-subtle)] hover:text-[var(--ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-4">
          {tab === 'claude' && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4 text-xs leading-relaxed text-[var(--ink-muted)]">
              <p className="font-semibold text-[var(--ink)]">Claude.ai (Web / Mobile / Desktop)</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                <li>
                  Go to <strong className="text-[var(--ink)]">Settings → Connectors</strong> and click{' '}
                  <strong className="text-[var(--ink)]">Add custom connector</strong>.
                </li>
                <li>
                  Name it <code className="font-mono-tech text-[var(--ink)]">Meter402</code> and paste the Remote MCP URL above.
                </li>
                <li>
                  Try asking: <em className="text-[var(--ink)]">"Verify IKEDC meter 1111111111111 and buy ₦500 power if it's within my daily cap."</em>
                </li>
              </ol>
            </div>
          )}

          {tab === 'chatgpt' && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4 text-xs leading-relaxed text-[var(--ink-muted)]">
              <p className="font-semibold text-[var(--ink)]">ChatGPT (Apps &amp; Connectors / Developer Mode)</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                <li>
                  Open <strong className="text-[var(--ink)]">Settings → Apps &amp; Connectors → Advanced → Developer Mode</strong>.
                </li>
                <li>
                  Click <strong className="text-[var(--ink)]">Create</strong>, pick <strong className="text-[var(--ink)]">MCP Server</strong>, and paste the Remote MCP URL above.
                </li>
                <li>
                  Try asking: <em className="text-[var(--ink)]">"Check my Meter402 spending cap and send ₦100 MTN airtime to 08011111111."</em>
                </li>
              </ol>
            </div>
          )}

          {tab === 'cursor' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                    <Terminal className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                    Remote HTTP Config (mcp.json)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('remote', cursorRemoteSnippet)}
                    className="text-xs font-semibold text-[var(--emerald)] hover:underline"
                  >
                    {copiedKey === 'remote' ? 'Copied!' : 'Copy JSON'}
                  </button>
                </div>
                <pre className="font-mono-tech mt-2 overflow-x-auto text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {cursorRemoteSnippet}
                </pre>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                    <Terminal className="h-3.5 w-3.5 text-[var(--ink-subtle)]" aria-hidden="true" />
                    Local Stdio Config (Claude Desktop / Claude Code)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('stdio', stdioSnippet)}
                    className="text-xs font-semibold text-[var(--emerald)] hover:underline"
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
        </div>
      </section>

      {/* Right: Exposed Tools & Deployed Contracts */}
      <div className="space-y-6 md:col-span-5">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)]">
          <h3 className="text-sm font-semibold text-[var(--ink)]">8 Policy-Gated MCP Tools</h3>
          <p className="mt-1 text-xs text-[var(--ink-subtle)]">
            Every external AI call passes through your Policy Firewall and on-chain spending cap before signing.
          </p>
          <div className="mt-3 space-y-2">
            {EXPOSED_TOOLS.map((t) => (
              <div
                key={t.name}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/50 px-3 py-2"
              >
                <p className="font-mono-tech text-xs font-semibold text-[var(--emerald)]">{t.name}</p>
                <p className="mt-0.5 text-xs text-[var(--ink-subtle)]">{t.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)]">
          <h3 className="text-sm font-semibold text-[var(--ink)]">Discovery &amp; Deployed Contracts</h3>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-subtle)]">x402 Manifest</dt>
              <dd>
                <a
                  href={manifestUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tech inline-flex items-center gap-1 font-medium text-[var(--emerald)] hover:underline"
                >
                  /.well-known/x402.json
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-subtle)]">MeterEscrow</dt>
              <dd>
                <a
                  href={`https://lab.stellar.org/r/testnet/contract/${escrowId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tech inline-flex items-center gap-1 font-medium text-[var(--emerald)] hover:underline"
                >
                  {escrowId.slice(0, 8)}…{escrowId.slice(-6)}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </dd>
            </div>
            {status && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[var(--ink-subtle)]">cNGN SAC</dt>
                <dd>
                  <a
                    href={status.wallet.contractExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tech inline-flex items-center gap-1 font-medium text-[var(--emerald)] hover:underline"
                  >
                    {status.wallet.sacContractId.slice(0, 8)}…{status.wallet.sacContractId.slice(-6)}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>
    </div>
  );
}

