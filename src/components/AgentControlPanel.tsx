import { useState } from 'react';
import {
  Activity,
  Bot,
  ExternalLink,
  Fingerprint,
  Gauge,
  Loader2,
  Plug,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ZapOff,
} from 'lucide-react';
import { ConnectAiModal } from './ConnectAiModal';
import {
  drainMeterApi,
  runWatchdogApi,
  sendAgentChatApi,
  toggleAutoWatchdogApi,
  updateAgentPolicyApi,
  type AgentChatToolTrace,
  type AgentPolicySnapshot,
  type ReceiptRecord,
  type SmartMeterState,
} from '../lib/api';

interface AgentControlPanelProps {
  policy: AgentPolicySnapshot | null;
  meter: SmartMeterState | null;
  passkeyAccount: { contractId: string; balance: string } | null;
  delegating: boolean;
  onDelegateAgent: (limitCngn: number) => void;
  onUpdatePolicy: (p: AgentPolicySnapshot) => void;
  onUpdateMeter: (m: SmartMeterState) => void;
  onNewReceipt: (r: ReceiptRecord) => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'agent';
  text: string;
  tools?: AgentChatToolTrace[];
  txHash?: string;
  explorerUrl?: string;
  token?: string;
}

const PROMPT_CHIPS = [
  'Buy ₦500 IKEDC power for 1111111111111',
  'Send ₦100 MTN airtime to 08011111111',
  'Try ₦5000 power',
  'Verify meter 1111111111111',
  'Check budget & kWh',
];

export function AgentControlPanel({
  policy,
  meter,
  passkeyAccount,
  delegating,
  onDelegateAgent,
  onUpdatePolicy,
  onUpdateMeter,
  onNewReceipt,
}: AgentControlPanelProps) {
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'agent',
      text: 'Tell me what to pay in plain English — e.g. "Buy ₦500 IKEDC power" or "Send ₦100 MTN airtime". Every payment is gated by your spending guardrails.',
    },
  ]);

  const [maxPerCallInput, setMaxPerCallInput] = useState('');
  const [dailyCapInput, setDailyCapInput] = useState('');
  const [busyAction, setBusyAction] = useState<'drain' | 'watchdog' | 'toggle' | 'save-policy' | 'auto-toggle' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [connectAiOpen, setConnectAiOpen] = useState(false);

  if (!policy || !meter) return null;

  const displayedPerCall = maxPerCallInput !== '' ? maxPerCallInput : String(policy.maxPerCallCngn);
  const displayedDailyCap = dailyCapInput !== '' ? dailyCapInput : String(policy.dailyCapCngn);

  const pctUsed =
    policy.dailyCapCngn > 0
      ? Math.min(100, Math.round((policy.spentLast24hCngn / policy.dailyCapCngn) * 100))
      : 100;
  const isLow = meter.remainingKwh <= meter.lowThresholdKwh;

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || chatBusy) return;
    setChatInput('');
    setChatBusy(true);
    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: clean }]);

    try {
      const res = await sendAgentChatApi(clean);
      onUpdatePolicy(res.policy);
      onUpdateMeter(res.meter);
      if (res.receipt) {
        onNewReceipt(res.receipt);
      }
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'agent',
          text: res.reply,
          tools: res.toolCalls,
          txHash: res.receipt?.txHash,
          explorerUrl: res.receipt?.explorerUrl,
          token: res.receipt?.token,
        },
      ]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'agent',
          text: err instanceof Error ? err.message : 'Unable to execute agent request.',
          tools: [{ tool: 'agent_runtime', status: 'error', summary: 'Execution error' }],
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('save-policy');
    setFeedback(null);
    try {
      const next = await updateAgentPolicyApi({
        maxPerCallCngn: Number(displayedPerCall),
        dailyCapCngn: Number(displayedDailyCap),
      });
      onUpdatePolicy(next);
      setMaxPerCallInput('');
      setDailyCapInput('');
      setFeedback({ tone: 'ok', text: `Guardrails saved: max ₦${next.maxPerCallCngn.toLocaleString()}/call · ₦${next.dailyCapCngn.toLocaleString()}/24h.` });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Failed to save guardrails' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleKillSwitch = async () => {
    setBusyAction('toggle');
    setFeedback(null);
    try {
      const next = await updateAgentPolicyApi({ enabled: !policy.enabled });
      onUpdatePolicy(next);
      setFeedback({
        tone: next.enabled ? 'ok' : 'warn',
        text: next.enabled ? 'Agent spending enabled.' : 'Kill switch ON — all autonomous spending blocked.',
      });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDrain = async () => {
    setBusyAction('drain');
    setFeedback(null);
    try {
      const m = await drainMeterApi();
      onUpdateMeter(m);
      setFeedback({ tone: m.remainingKwh <= m.lowThresholdKwh ? 'warn' : 'ok', text: m.lastAction });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAuto = async () => {
    setBusyAction('auto-toggle');
    setFeedback(null);
    try {
      const m = await toggleAutoWatchdogApi(!meter.autoWatchdogEnabled);
      onUpdateMeter(m);
      setFeedback({ tone: m.autoWatchdogEnabled ? 'ok' : 'warn', text: m.lastAction });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunWatchdog = async () => {
    setBusyAction('watchdog');
    setFeedback(null);
    try {
      const res = await runWatchdogApi();
      onUpdateMeter(res.meter);
      onUpdatePolicy(res.policy);
      if (res.purchase?.receipt) {
        onNewReceipt(res.purchase.receipt);
      }
      setFeedback({
        tone: res.triggered && res.purchase?.receipt?.status === 'settled' ? 'ok' : 'warn',
        text: res.reason,
      });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Watchdog failed' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-label="Meter402 AI Assistant and Spending Guardrails"
      className="mt-10 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_1px_3px_rgba(20,24,22,0.04)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]"
            aria-hidden="true"
          >
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Meter402 Agent &amp; Spending Guardrails
            </h2>
            <p className="text-xs text-[var(--ink-subtle)]">
              Everyday conversational payments + fail-closed policy firewall + autonomous meter watchdog
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConnectAiOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--emerald-border)] hover:bg-[var(--emerald-soft)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
          >
            <Plug className="h-3.5 w-3.5" aria-hidden="true" />
            Connect AI
          </button>

          <button
            type="button"
          onClick={handleToggleKillSwitch}
          disabled={busyAction !== null}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] disabled:opacity-50 ${
            policy.enabled
              ? 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)] hover:bg-[var(--emerald)] hover:text-white'
              : 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white'
          }`}
        >
          {policy.enabled ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Guardrails Active
            </>
          ) : (
            <>
              <ZapOff className="h-3.5 w-3.5" aria-hidden="true" />
              Kill Switch ON
            </>
          )}
        </button>
        </div>
      </div>

      <ConnectAiModal open={connectAiOpen} onClose={() => setConnectAiOpen(false)} />

      {/* Main Responsive Workspace: Chat (left 7 cols) + Guardrails & Watchdog (right 5 cols) */}
      <div className="grid gap-5 p-5 md:grid-cols-12">
        {/* Built-In Consumer Agent Chat */}
        <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4 md:col-span-7">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                <Bot className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Pay by Chat (No Extensions Needed)
              </span>
              <span className="font-mono-tech text-[10px] text-[var(--ink-subtle)]">
                @x402/stellar · exact
              </span>
            </div>

            {/* Chat Transcript */}
            <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
              {turns.map((t) => (
                <div
                  key={t.id}
                  className={`flex flex-col ${t.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      t.role === 'user'
                        ? 'bg-[var(--emerald)] text-white'
                        : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                    }`}
                  >
                    <p>{t.text}</p>

                    {t.token && (
                      <p className="font-mono-tech mt-2 rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--emerald)]">
                        STS Token: {t.token}
                      </p>
                    )}

                    {t.tools && t.tools.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {t.tools.map((tc, i) => (
                          <span
                            key={`${tc.tool}-${i}`}
                            className={`font-mono-tech inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              tc.status === 'ok'
                                ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                                : tc.status === 'blocked'
                                  ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                                  : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                            }`}
                          >
                            {tc.tool}: {tc.summary}
                          </span>
                        ))}
                      </div>
                    )}

                    {t.explorerUrl && t.txHash && (
                      <a
                        href={t.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono-tech mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--emerald)] hover:underline"
                      >
                        Verify on Stellar ({t.txHash.slice(0, 7)}…{t.txHash.slice(-5)})
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
              {chatBusy && (
                <div className="flex items-center gap-2 text-xs text-[var(--ink-subtle)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--emerald)]" aria-hidden="true" />
                  Checking policy firewall &amp; settling over Stellar Testnet…
                </div>
              )}
            </div>
          </div>

          <div className="mt-4">
            {/* 1-Click Prompt Chips */}
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={chatBusy}
                  onClick={() => void sendPrompt(chip)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--emerald)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(chatInput);
              }}
              className="flex gap-2"
            >
              <label htmlFor="agent-chat-input" className="sr-only">
                Ask Meter402 Agent
              </label>
              <input
                id="agent-chat-input"
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder='Try "Buy ₦500 IKEDC power" or "Set max cap to ₦2000"'
                className="min-h-[42px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)]/70 focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
              />
              <button
                type="submit"
                disabled={chatBusy || !chatInput.trim()}
                className="inline-flex min-h-[42px] min-w-[44px] items-center justify-center rounded-xl bg-[var(--emerald)] px-3.5 text-white transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] disabled:opacity-50"
                aria-label="Send message to Meter402 Agent"
              >
                {chatBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Editable Policy Guardrails + Persistent Watchdog */}
        <div className="space-y-4 md:col-span-5">
          {/* Editable Policy Firewall */}
          <form
            onSubmit={handleSavePolicy}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                24h Spend Cap
              </span>
              <span className="font-mono-tech font-medium text-[var(--ink)]">
                ₦{policy.spentLast24hCngn.toLocaleString()} / ₦{policy.dailyCapCngn.toLocaleString()}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--border)]">
              <div
                className={`h-full rounded-full transition-all ${
                  pctUsed >= 90 ? 'bg-[var(--danger)]' : pctUsed >= 70 ? 'bg-[var(--amber)]' : 'bg-[var(--emerald)]'
                }`}
                style={{ width: `${pctUsed}%` }}
              />
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="policy-max-call"
                  className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
                >
                  Max / Call (₦)
                </label>
                <input
                  id="policy-max-call"
                  type="number"
                  min={0}
                  step={100}
                  value={displayedPerCall}
                  onChange={(e) => setMaxPerCallInput(e.target.value)}
                  className="font-mono-tech min-h-[38px] w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="policy-daily-cap"
                  className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
                >
                  24h Cap (₦)
                </label>
                <input
                  id="policy-daily-cap"
                  type="number"
                  min={0}
                  step={500}
                  value={displayedDailyCap}
                  onChange={(e) => setDailyCapInput(e.target.value)}
                  className="font-mono-tech min-h-[38px] w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[var(--ink-subtle)]">
              <span>
                Anti-replay: <strong className="font-mono-tech text-[var(--ink)]">{policy.consumedAuthCount}</strong> · {policy.maxRequestsPerMinute}/min
              </span>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="min-h-[34px] rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-3 text-xs font-semibold text-[var(--emerald)] transition-colors hover:bg-[var(--emerald)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] disabled:opacity-50"
              >
                {busyAction === 'save-policy' ? 'Saving…' : 'Save Caps'}
              </button>
            </div>

            {/* On-Chain Protocol 27 Delegation Status */}
            <div className="mt-3 border-t border-[var(--border)] pt-3">
              {policy.delegation ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2.5 py-2 text-[11px] text-[var(--emerald)]">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Fingerprint className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    On-Chain Rule #{policy.delegation.contextRuleId} · ₦{policy.delegation.onChainLimitCngn.toLocaleString()}/24h
                  </span>
                  <span className="font-mono-tech text-[10px]">
                    {policy.delegation.smartAccountId.slice(0, 5)}…{policy.delegation.smartAccountId.slice(-4)}
                  </span>
                </div>
              ) : passkeyAccount ? (
                <button
                  type="button"
                  onClick={() => onDelegateAgent(Number(displayedPerCall) || policy.maxPerCallCngn)}
                  disabled={delegating}
                  className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] disabled:opacity-50"
                >
                  {delegating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {delegating
                    ? 'Approving on-chain rule…'
                    : `Delegate Agent on Passkey (₦${Number(displayedPerCall).toLocaleString()} cap)`}
                </button>
              ) : (
                <p className="text-[11px] text-[var(--ink-subtle)]">
                  Connect a <strong>Passkey</strong> in the top bar to enforce your spending cap <strong>on-chain</strong> via OpenZeppelin SpendingLimitPolicy.
                </p>
              )}
            </div>
          </form>

          {/* Persistent Smart-Meter Watchdog */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                <Gauge className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Meter Watchdog
              </span>
              <button
                type="button"
                onClick={handleToggleAuto}
                disabled={busyAction !== null}
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase transition-colors ${
                  meter.autoWatchdogEnabled
                    ? 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                    : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)]'
                }`}
              >
                Auto: {meter.autoWatchdogEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono-tech text-2xl font-bold text-[var(--ink)]">
                  {meter.remainingKwh.toFixed(1)}
                </span>
                <span className="text-xs text-[var(--ink-subtle)]">
                  kWh (min {meter.lowThresholdKwh.toFixed(1)})
                </span>
              </div>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  isLow
                    ? 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]'
                    : 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                }`}
              >
                {isLow ? 'Low kWh' : 'Healthy'}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
              {meter.lastAction}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDrain}
                disabled={busyAction !== null}
                className="flex min-h-[38px] items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:opacity-50"
              >
                Simulate Drain
              </button>
              <button
                type="button"
                onClick={handleRunWatchdog}
                disabled={busyAction !== null}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[var(--emerald)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] disabled:opacity-50"
              >
                {busyAction === 'watchdog' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Top Up Now
              </button>
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mx-5 mb-4 rounded-xl border px-3.5 py-2 text-xs font-medium ${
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

      {/* Compact Audit Log + Subtle External Agent Note */}
      <div className="border-t border-[var(--border)] px-5 py-3.5">
        {policy.auditLog.length > 0 && (
          <div className="mb-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Recent Policy Decisions
            </div>
            <ul className="space-y-1.5 text-xs">
              {policy.auditLog.slice(0, 4).map((entry) => {
                const allowed = entry.decision === 'ALLOWED';
                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-muted)]/60 px-3 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`font-mono-tech shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          allowed
                            ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                            : 'bg-[var(--amber-soft)] text-[var(--amber)]'
                        }`}
                      >
                        {entry.decision}
                      </span>
                      <span className="truncate text-[var(--ink-muted)]">
                        <span className="font-mono-tech text-[var(--ink)]">{entry.actor}</span> · ₦
                        {entry.amountCngn.toLocaleString()} · {entry.reason}
                      </span>
                    </div>
                    <span className="font-mono-tech text-[10px] text-[var(--ink-subtle)]">
                      {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-[var(--ink-subtle)]">
          External bots &amp; AI runtimes can also discover Meter402 via{' '}
          <code className="font-mono-tech text-[var(--ink-muted)]">GET /.well-known/x402.json</code> or connect over stdio MCP (<code className="font-mono-tech text-[var(--ink-muted)]">npm run mcp</code>).
        </p>
      </div>
    </section>
  );
}
