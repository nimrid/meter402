import { useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  Fingerprint,
  Loader2,
  Play,
  Plug,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  ZapOff,
} from 'lucide-react';
import {
  clearAgentDelegationApi,
  testAgentVendApi,
  updateAgentPolicyApi,
  type AgentPolicySnapshot,
  type ReceiptRecord,
  type SystemStatus,
} from '../lib/api';

interface AgentControlPanelProps {
  status: SystemStatus | null;
  policy: AgentPolicySnapshot | null;
  passkeyAccount: { contractId: string; balance: string } | null;
  delegating: boolean;
  onDelegateAgent: (limitCngn: number) => void;
  onUpdatePolicy: (p: AgentPolicySnapshot) => void;
  onNewReceipt: (r: ReceiptRecord) => void;
}

type ClientTab = 'claude' | 'chatgpt' | 'cursor';

const EXPOSED_TOOLS = [
  { name: 'list_utilities', desc: 'List all 23 Nigerian billers across 6 categories' },
  { name: 'get_service_plans', desc: 'Fetch live VTpass data plans, TV bouquets, exam PINs & insurance' },
  { name: 'get_agent_policy', desc: 'Inspect active spend caps & remaining 24h budget' },
  { name: 'verify_meter', desc: 'Verify prepaid meter, TV smartcard/IUC, or JAMB Profile ID' },
  { name: 'vend_electricity', desc: 'Buy prepaid power via x402 + cNGN on Stellar Testnet' },
  { name: 'vend_airtime', desc: 'Buy MTN/Airtel/Glo/9mobile airtime via x402' },
  { name: 'vend_bill', desc: 'Pay Data, Cable TV, Education PINs, or Motor Insurance' },
  { name: 'get_recent_receipts', desc: 'Read settled & auto-refunded Stellar receipts' },
];

export function AgentControlPanel({
  status,
  policy,
  passkeyAccount,
  delegating,
  onDelegateAgent,
  onUpdatePolicy,
  onNewReceipt,
}: AgentControlPanelProps) {
  const [clientTab, setClientTab] = useState<ClientTab>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [maxPerCallInput, setMaxPerCallInput] = useState('');
  const [dailyCapInput, setDailyCapInput] = useState('');
  const [busyAction, setBusyAction] = useState<
    'toggle' | 'save-policy' | 'test-allow' | 'test-block' | null
  >(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(
    null,
  );

  if (!policy) return null;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:4020';
  const mcpUrl = `${origin}/mcp`;
  const manifestUrl = `${origin}/.well-known/x402.json`;
  const isLocalhost = mcpUrl.includes('localhost') || mcpUrl.includes('127.0.0.1');
  const escrowId =
    status?.escrow?.contractId ?? 'CC2GA76PXR6362PZBVVZWP3DF6BFVAWORI7FBVBMOFL7ME2PS2UYULJ4';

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

  const displayedPerCall = maxPerCallInput !== '' ? maxPerCallInput : String(policy.maxPerCallCngn);
  const displayedDailyCap = dailyCapInput !== '' ? dailyCapInput : String(policy.dailyCapCngn);
  const pctUsed =
    policy.dailyCapCngn > 0
      ? Math.min(100, Math.round((policy.spentLast24hCngn / policy.dailyCapCngn) * 100))
      : 100;

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleToggleKillSwitch = async () => {
    setBusyAction('toggle');
    setFeedback(null);
    try {
      const updated = await updateAgentPolicyApi({ enabled: !policy.enabled });
      onUpdatePolicy(updated);
      setFeedback({
        tone: updated.enabled ? 'ok' : 'warn',
        text: updated.enabled
          ? 'Agent spending guardrails active.'
          : 'Kill switch ON — all autonomous MCP & agent calls are now blocked.',
      });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxPerCallCngn = Number(displayedPerCall);
    const dailyCapCngn = Number(displayedDailyCap);
    if (!Number.isFinite(maxPerCallCngn) || !Number.isFinite(dailyCapCngn)) return;
    setBusyAction('save-policy');
    setFeedback(null);
    try {
      const updated = await updateAgentPolicyApi({ maxPerCallCngn, dailyCapCngn });
      onUpdatePolicy(updated);
      setMaxPerCallInput('');
      setDailyCapInput('');
      setFeedback({
        tone: 'ok',
        text: `Saved guardrails: max ₦${updated.maxPerCallCngn.toLocaleString()}/call · ₦${updated.dailyCapCngn.toLocaleString()}/24h.`,
      });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Failed to save caps' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeDelegation = async () => {
    setBusyAction('toggle');
    setFeedback(null);
    try {
      const updated = await clearAgentDelegationApi();
      onUpdatePolicy(updated);
      setFeedback({ tone: 'warn', text: 'Agent Passkey delegation revoked.' });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Failed to revoke delegation' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleFirewallTest = async (mode: 'allow' | 'block') => {
    setBusyAction(mode === 'allow' ? 'test-allow' : 'test-block');
    setFeedback(null);
    try {
      const amountCngn = mode === 'allow' ? 100 : Math.max(5000, policy.maxPerCallCngn + 1000);
      const res = await testAgentVendApi({
        kind: 'airtime',
        serviceId: 'mtn',
        target: '08011111111',
        amountCngn,
      });
      onUpdatePolicy(res.policy);
      if (res.receipt) {
        onNewReceipt(res.receipt);
      }
      if (!res.allowed) {
        setFeedback({
          tone: mode === 'block' ? 'warn' : 'err',
          text: res.policyCode
            ? `Blocked by Policy Firewall (${res.policyCode}): ${res.policyReason}`
            : res.error || 'Agent purchase rejected.',
        });
      } else {
        setFeedback({
          tone: res.receipt?.status === 'settled' ? 'ok' : 'warn',
          text:
            res.receipt?.status === 'settled'
              ? `Live x402 agent call settled: ₦${amountCngn} MTN airtime (tx ${res.receipt.txHash.slice(0, 8)}…).`
              : `x402 settled & auto-refunded (${res.receipt?.providerMessage ?? 'VTpass failed'}).`,
        });
      }
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Agent test failed' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-12">
      {/* LEFT (7 cols): Remote MCP Connection + 8 Tools + Honest 2-Button Firewall Test */}
      <div className="space-y-6 md:col-span-7">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)] sm:p-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
              aria-hidden="true"
            >
              <Plug className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Connect Claude, ChatGPT &amp; Cursor
              </h2>
              <p className="text-xs text-[var(--ink-subtle)]">
                Remote Streamable HTTP MCP (<code className="font-mono-tech">POST /mcp</code>) + local stdio
              </p>
            </div>
          </div>

          {/* Copy Remote MCP URL */}
          <div className="mt-4">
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
                Running locally: Claude.ai &amp; ChatGPT cloud connectors need a public HTTPS URL. Cursor &amp; Claude Desktop work locally right now.
              </p>
            )}
          </div>

          {/* Client Setup Tabs */}
          <div className="mt-4 flex gap-1.5 rounded-xl bg-[var(--bg)] p-1" role="tablist">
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
                aria-selected={clientTab === item.id}
                onClick={() => setClientTab(item.id)}
                className={`min-h-[36px] flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
                  clientTab === item.id
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-subtle)] hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="mt-3">
            {clientTab === 'claude' && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                <ol className="list-decimal space-y-1 pl-4">
                  <li>
                    Open <strong className="text-[var(--ink)]">Settings → Connectors</strong> and click{' '}
                    <strong className="text-[var(--ink)]">Add custom connector</strong>.
                  </li>
                  <li>
                    Name it <code className="font-mono-tech text-[var(--ink)]">Meter402</code> and paste the Remote MCP URL above.
                  </li>
                  <li>
                    Delegate your Passkey on the right, then ask Claude:{' '}
                    <em className="text-[var(--ink)]">"Buy ₦100 MTN airtime for 08011111111."</em>
                  </li>
                </ol>
              </div>
            )}

            {clientTab === 'chatgpt' && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                <ol className="list-decimal space-y-1 pl-4">
                  <li>
                    Open <strong className="text-[var(--ink)]">Settings → Apps &amp; Connectors → Developer Mode</strong>.
                  </li>
                  <li>
                    Click <strong className="text-[var(--ink)]">Create</strong> → <strong className="text-[var(--ink)]">MCP Server</strong> and paste the Remote MCP URL above.
                  </li>
                  <li>
                    Delegate your Passkey on the right, then ask ChatGPT:{' '}
                    <em className="text-[var(--ink)]">"Check my Meter402 spending cap and buy ₦100 MTN airtime for 08011111111."</em>
                  </li>
                </ol>
              </div>
            )}

            {clientTab === 'cursor' && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink)]">
                      <Terminal className="h-3 w-3 text-[var(--emerald)]" aria-hidden="true" />
                      Remote HTTP
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText('remote', cursorRemoteSnippet)}
                      className="text-[11px] font-semibold text-[var(--emerald)] hover:underline"
                    >
                      {copiedKey === 'remote' ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <pre className="font-mono-tech mt-1.5 overflow-x-auto text-[10px] leading-relaxed text-[var(--ink-muted)]">
                    {cursorRemoteSnippet}
                  </pre>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink)]">
                      <Terminal className="h-3 w-3 text-[var(--ink-subtle)]" aria-hidden="true" />
                      Local Stdio
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText('stdio', stdioSnippet)}
                      className="text-[11px] font-semibold text-[var(--emerald)] hover:underline"
                    >
                      {copiedKey === 'stdio' ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <pre className="font-mono-tech mt-1.5 overflow-x-auto text-[10px] leading-relaxed text-[var(--ink-muted)]">
                    {stdioSnippet}
                  </pre>
                </div>
              </div>
            )}
          </div>

          {/* Honest 2-Button Live Firewall & x402 Test Bar */}
          <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[var(--ink)]">
                  Live Agent Firewall &amp; x402 Test
                </p>
                <p className="text-[11px] text-[var(--ink-subtle)]">
                  Fires the exact same MCP pipeline without needing Claude/ChatGPT open.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleFirewallTest('allow')}
                  disabled={busyAction !== null}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] disabled:opacity-50"
                >
                  {busyAction === 'test-allow' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-3 w-3" aria-hidden="true" />
                  )}
                  Test Allowed (₦100)
                </button>
                <button
                  type="button"
                  onClick={() => void handleFirewallTest('block')}
                  disabled={busyAction !== null}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 text-xs font-semibold text-[var(--amber)] transition-colors hover:bg-[var(--amber)] hover:text-white disabled:opacity-50"
                >
                  {busyAction === 'test-block' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Test Blocked (₦{Math.max(5000, policy.maxPerCallCngn + 1000).toLocaleString()})
                </button>
              </div>
            </div>
          </div>

          {/* 8 Exposed Tools */}
          <div className="mt-5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                8 Policy-Gated MCP Tools
              </p>
              <div className="flex items-center gap-3 text-[11px]">
                <a
                  href={manifestUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tech inline-flex items-center gap-1 text-[var(--emerald)] hover:underline"
                >
                  x402.json
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                <a
                  href={`https://lab.stellar.org/r/testnet/contract/${escrowId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono-tech inline-flex items-center gap-1 text-[var(--emerald)] hover:underline"
                >
                  MeterEscrow
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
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
        </section>
      </div>

      {/* RIGHT (5 cols): Policy Firewall + On-Chain Passkey Delegation + Live Audit Log */}
      <div className="space-y-4 md:col-span-5">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Spending Guardrails</h2>
              <p className="text-[11px] text-[var(--ink-subtle)]">
                Fail-closed Policy Firewall + OpenZeppelin SpendingLimitPolicy
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleKillSwitch}
              disabled={busyAction !== null}
              className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                policy.enabled
                  ? 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)] hover:bg-[var(--emerald)] hover:text-white'
                  : 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white'
              }`}
            >
              {policy.enabled ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Active
                </>
              ) : (
                <>
                  <ZapOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Paused
                </>
              )}
            </button>
          </div>

          <form onSubmit={handleSavePolicy} className="mt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                24h Spend Cap
              </span>
              <span className="font-mono-tech text-[11px] text-[var(--ink-muted)]">
                ₦{policy.spentLast24hCngn.toLocaleString()} / ₦{policy.dailyCapCngn.toLocaleString()}
              </span>
            </div>

            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--border)]">
              <div
                className="h-full rounded-full bg-[var(--emerald)] transition-all"
                style={{ width: `${pctUsed}%` }}
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="text-[11px] text-[var(--ink-subtle)]">
                <span className="font-semibold uppercase tracking-wider">Max / Call (₦)</span>
                <input
                  type="number"
                  min={50}
                  max={500000}
                  value={displayedPerCall}
                  onChange={(e) => setMaxPerCallInput(e.target.value)}
                  className="font-mono-tech mt-1 min-h-[36px] w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none"
                />
              </label>
              <label className="text-[11px] text-[var(--ink-subtle)]">
                <span className="font-semibold uppercase tracking-wider">24h Cap (₦)</span>
                <input
                  type="number"
                  min={100}
                  max={2000000}
                  value={displayedDailyCap}
                  onChange={(e) => setDailyCapInput(e.target.value)}
                  className="font-mono-tech mt-1 min-h-[36px] w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busyAction !== null}
              className="mt-2.5 flex min-h-[36px] w-full items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--emerald)] hover:text-[var(--emerald)] disabled:opacity-50"
            >
              {busyAction === 'save-policy' ? 'Saving…' : 'Save Caps'}
            </button>

            {/* On-Chain Passkey Smart Account Delegation */}
            <div className="mt-3 border-t border-[var(--border)] pt-3">
              {policy.delegation ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2.5 py-2 text-[11px] text-[var(--emerald)]">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Fingerprint className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {policy.delegation.escrowContextRuleId !== undefined
                      ? `Escrow + Cap (#${policy.delegation.escrowContextRuleId}/#${policy.delegation.contextRuleId})`
                      : `Rule #${policy.delegation.contextRuleId}`}{' '}
                    · ₦{policy.delegation.onChainLimitCngn.toLocaleString()}/24h
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tech text-[10px]">
                      {policy.delegation.smartAccountId.slice(0, 5)}…
                      {policy.delegation.smartAccountId.slice(-4)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRevokeDelegation()}
                      disabled={busyAction !== null}
                      className="rounded border border-[var(--emerald-border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger)] hover:border-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-50"
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              ) : passkeyAccount ? (
                <button
                  type="button"
                  onClick={() => onDelegateAgent(Number(displayedDailyCap) || policy.dailyCapCngn)}
                  disabled={delegating}
                  className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] disabled:opacity-50"
                >
                  {delegating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {delegating
                    ? 'Approving on-chain rule…'
                    : `Delegate Agent on Passkey (₦${Number(displayedDailyCap).toLocaleString()}/24h cap)`}
                </button>
              ) : (
                <p className="text-[11px] text-[var(--ink-subtle)]">
                  Connect a <strong>Passkey</strong> in the top bar to enforce your 24h cap{' '}
                  <strong>on-chain</strong> via OpenZeppelin SpendingLimitPolicy.
                </p>
              )}
            </div>
          </form>

          {feedback && (
            <div
              role="status"
              className={`mt-3 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                feedback.tone === 'ok'
                  ? 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                  : feedback.tone === 'warn'
                    ? 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]'
                    : 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </section>

        {/* Live Policy & MCP Audit Log */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)]">
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              <Activity className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
              Live MCP &amp; Policy Audit Log
            </span>
            <span className="font-mono-tech text-[11px] text-[var(--ink-subtle)]">
              {policy.auditLog.length} events
            </span>
          </div>

          {policy.auditLog.length === 0 ? (
            <p className="text-xs text-[var(--ink-subtle)]">
              No agent decisions yet. Connect Claude/ChatGPT to <code className="font-mono-tech">/mcp</code> or click a test button on the left.
            </p>
          ) : (
            <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {policy.auditLog.slice(0, 12).map((entry) => {
                const ok = entry.decision === 'ALLOWED';
                return (
                  <li
                    key={entry.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <span
                        className={`font-mono-tech mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          ok
                            ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                            : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                        }`}
                      >
                        {entry.decision}
                      </span>
                      <span className="text-[11px] text-[var(--ink-muted)]">{entry.reason}</span>
                    </div>
                    <span className="font-mono-tech shrink-0 text-[10px] text-[var(--ink-subtle)]">
                      ₦{entry.amountCngn.toLocaleString()}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
