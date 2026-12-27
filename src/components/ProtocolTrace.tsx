import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Circle, ExternalLink, Loader2, RotateCcw, X } from 'lucide-react';
import type { X402PaymentRequirements } from '../lib/api';

export type StepState = 'idle' | 'active' | 'done' | 'refunded' | 'error';

export interface ProtocolStep {
  id: 'challenge' | 'sign' | 'settle' | 'vend';
  title: string;
  subtitle: string;
  state: StepState;
  meta?: string;
  href?: string;
}

interface ProtocolTraceProps {
  steps: ProtocolStep[];
  challenge: X402PaymentRequirements | null;
}

export function ProtocolTrace({ steps, challenge }: ProtocolTraceProps) {
  const [showRaw, setShowRaw] = useState(false);

  return (
    <section
      aria-label="x402 protocol trace"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)]"
    >
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
            Live x402 Handshake
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            HTTP 402 → Soroban auth-entry → Stellar Testnet → Utility
          </p>
        </div>
        {challenge && (
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="inline-flex min-h-[34px] shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
          >
            402 JSON
            {showRaw ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      <ol className="space-y-3">
        {steps.map((step, idx) => (
          <li key={step.id} className="flex items-start gap-3">
            <div className="mt-0.5 flex flex-col items-center">
              <div
                className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs transition-colors ${
                  step.state === 'done'
                    ? 'border-[var(--emerald)] bg-[var(--emerald)] text-white'
                    : step.state === 'active'
                      ? 'step-pulse border-[var(--emerald)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                      : step.state === 'refunded'
                        ? 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber)]'
                        : step.state === 'error'
                          ? 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]'
                          : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-subtle)]'
                }`}
              >
                {step.state === 'done' ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : step.state === 'active' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : step.state === 'refunded' ? (
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                ) : step.state === 'error' ? (
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Circle className="h-2 w-2 fill-current" aria-hidden="true" />
                )}
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={`mt-1 h-5 w-px ${
                    step.state === 'done' ? 'bg-[var(--emerald)]/40' : 'bg-[var(--border)]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </div>

            <div className="min-w-0 flex-1 pb-1">
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-sm font-medium ${
                    step.state === 'idle' ? 'text-[var(--ink-subtle)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {step.title}
                </p>
                {step.href && step.meta && (
                  <a
                    href={step.href}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tech inline-flex items-center gap-1 text-[11px] font-medium text-[var(--emerald)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
                  >
                    {step.meta}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
              <p className="truncate text-xs text-[var(--ink-muted)]">{step.subtitle}</p>
            </div>
          </li>
        ))}
      </ol>

      {showRaw && challenge && (
        <pre className="font-mono-tech fade-in-up mt-4 max-h-56 overflow-auto rounded-xl border border-[var(--border)] bg-[#141816] p-3 text-[11px] leading-relaxed text-[#d9efe6]">
          {JSON.stringify(challenge, null, 2)}
        </pre>
      )}
    </section>
  );
}

