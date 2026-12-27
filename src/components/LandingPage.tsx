import {
  ArrowRight,
  Bot,
  Car,
  CheckCircle2,
  ExternalLink,
  Globe2,
  GraduationCap,
  Lock,
  Plug,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import type { SystemStatus } from '../lib/api';

interface LandingPageProps {
  status: SystemStatus | null;
  onOpenApp: (tab?: 'pay' | 'agent' | 'receipts' | 'connect') => void;
}

const LIVE_CATEGORIES = [
  { label: 'Prepaid Power (6 DISCOs)', icon: Zap },
  { label: 'Mobile Airtime', icon: Smartphone },
  { label: 'Data Bundles', icon: Wifi },
  { label: 'DStv / GOtv / StarTimes', icon: Tv },
  { label: 'WAEC & JAMB PINs', icon: GraduationCap },
  { label: 'Motor Insurance', icon: Car },
];

export function LandingPage({ status, onOpenApp }: LandingPageProps) {
  const escrowId =
    status?.escrow?.contractId ?? 'CC2GA76PXR6362PZBVVZWP3DF6BFVAWORI7FBVBMOFL7ME2PS2UYULJ4';
  const escrowUrl =
    status?.escrow?.explorerUrl ??
    `https://lab.stellar.org/r/testnet/contract/${escrowId}`;
  const sacId =
    status?.wallet.sacContractId ?? 'CDVJJY5FE36A53U7SUK6W3YBIKJYQOU46VE6W4GKTIG43LOFAZAZU4OQ';
  const sacUrl =
    status?.wallet.contractExplorerUrl ??
    `https://stellar.expert/explorer/testnet/contract/${sacId}`;
  const fxRate = status?.fx?.rate;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Landing Top Nav */}
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--emerald)] text-white shadow-sm"
              aria-hidden="true"
            >
              <Zap className="h-4.5 w-4.5 fill-current" />
            </div>
            <span className="font-display text-2xl leading-none tracking-tight text-[var(--ink)]">
              Meter402
            </span>
          </div>

          <nav
            aria-label="Landing navigation"
            className="hidden items-center gap-6 text-sm font-medium text-[var(--ink-muted)] md:flex"
          >
            <a href="#why-local-rails" className="transition-colors hover:text-[var(--ink)]">
              Why local rails
            </a>
            <a href="#on-chain-proof" className="transition-colors hover:text-[var(--ink)]">
              On-chain proofs
            </a>
            <button
              type="button"
              onClick={() => onOpenApp('connect')}
              className="rounded transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
            >
              Claude &amp; ChatGPT MCP
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onOpenApp('pay')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--emerald)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
          >
            Open App
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6 sm:pt-16">
        {/* Hero */}
        <section className="grid items-center gap-10 md:grid-cols-12">
          <div className="md:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-3 py-1 text-xs font-semibold text-[var(--emerald)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--emerald)]" aria-hidden="true" />
              Local-Currency Rail for the Agentic Economy · Stellar Testnet
            </div>

            <h1 className="font-display mt-5 text-5xl leading-[1.03] tracking-tight text-[var(--ink)] sm:text-6xl">
              Bringing local Naira businesses into the{' '}
              <span className="italic text-[var(--emerald)]">agentic economy.</span>
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--ink-muted)] sm:text-lg">
              AI agents are being wired to pay in USDC and EURC — leaving behind millions of local
              vendors, utilities, telcos, and service providers who only accept{' '}
              <strong className="text-[var(--ink)]">Naira</strong>. Meter402 bridges global
              stablecoins and AI agents to <strong className="text-[var(--ink)]">23 live Nigerian billers</strong>{' '}
              via official <strong className="text-[var(--ink)]">cNGN</strong>, Stellar SDEX atomic
              FX, and Soroban escrow.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenApp('pay')}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--emerald)] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
              >
                Open App
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenApp('connect')}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-5 py-3 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--emerald)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
              >
                <Plug className="h-4 w-4 text-[var(--emerald)]" aria-hidden="true" />
                Connect Claude / ChatGPT
              </button>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--ink-subtle)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Zero FX risk for Naira vendors
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Soroban escrow auto-refunds
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                Protocol 27 on-chain agent caps
              </span>
            </div>
          </div>

          {/* Live Bridge Preview Card */}
          <div className="md:col-span-5">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_14px_40px_-20px_rgba(20,24,22,0.18)]">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3.5">
                <div>
                  <p className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
                    Global Agent → Local Naira Vendor
                  </p>
                  <p className="text-sm font-semibold text-[var(--ink)]">How Meter402 clears every bill</p>
                </div>
                <span className="rounded-full border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2.5 py-0.5 font-mono-tech text-[11px] font-semibold text-[var(--emerald)]">
                  Testnet Live
                </span>
              </div>

              <ol className="mt-4 space-y-3">
                <li className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--emerald-soft)] text-[var(--emerald)]">
                    <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <div className="text-xs">
                    <p className="font-semibold text-[var(--ink)]">1. Agent or Diaspora Pays in EURC / cNGN</p>
                    <p className="mt-0.5 text-[var(--ink-subtle)]">
                      Stellar SDEX swaps EURC → exact 1:1 cNGN in one ledger with 0 XLM buyer gas.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--emerald-soft)] text-[var(--emerald)]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <div className="text-xs">
                    <p className="font-semibold text-[var(--ink)]">2. MeterEscrow Locks While Local Vendor Delivers</p>
                    <p className="mt-0.5 text-[var(--ink-subtle)]">
                      Local Naira rail (VTpass) pays the DISCO, telco, TV, exam board, or insurer in ₦.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--emerald-soft)] text-[var(--emerald)]">
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <div className="text-xs">
                    <p className="font-semibold text-[var(--ink)]">3. On-Chain Proof — or Automatic Refund</p>
                    <p className="mt-0.5 text-[var(--ink-subtle)]">
                      Commits <code className="font-mono-tech">sha256(receipt)</code> and settles cNGN, or auto-refunds from escrow on failure.
                    </p>
                  </div>
                </li>
              </ol>

              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3.5 text-xs">
                <div className="rounded-lg bg-[var(--bg)] px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                    Live EUR / NGN
                  </p>
                  <p className="font-mono-tech mt-0.5 font-semibold text-[var(--ink)]">
                    {fxRate ? `₦${fxRate.toLocaleString('en-NG', { maximumFractionDigits: 2 })}` : 'Loading…'}
                  </p>
                </div>
                <div className="rounded-lg bg-[var(--bg)] px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                    Escrow Contract
                  </p>
                  <a
                    href={escrowUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tech mt-0.5 inline-flex items-center gap-1 font-semibold text-[var(--emerald)] hover:underline"
                  >
                    {escrowId.slice(0, 6)}…{escrowId.slice(-4)}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Local Naira Billers Strip */}
        <section className="mt-14 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              23 Local Naira Providers Live Today
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {LIVE_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                return (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => onOpenApp('pay')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--emerald)] hover:bg-[var(--emerald-soft)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
                  >
                    <Icon className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Why Local Vendors Need Meter402 — 3 pillars */}
        <section id="why-local-rails" className="mt-16">
          <div className="max-w-2xl">
            <p className="font-mono-tech text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--emerald)]">
              Why local-currency clearing matters
            </p>
            <h2 className="font-display mt-2 text-3xl tracking-tight text-[var(--ink)] sm:text-4xl">
              The agentic economy shouldn't stop at USD-only APIs.
            </h2>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]">
                <Globe2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-[var(--ink)]">
                Zero FX Risk for Local Merchants
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                Global agents and diaspora families pay in <strong className="text-[var(--ink)]">EURC</strong> or{' '}
                <strong className="text-[var(--ink)]">cNGN</strong>. Stellar's native SDEX swaps
                atomically into exact 1:1 Naira-backed cNGN so local vendors always settle exact ₦.
              </p>
            </article>

            <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-[var(--ink)]">
                Instant AI Distribution via MCP &amp; x402
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                Local Nigerian services become discoverable and payable by Claude, ChatGPT, and
                Cursor over <code className="font-mono-tech text-xs">POST /mcp</code> and HTTP 402 —
                without rewriting existing Naira billing systems.
              </p>
            </article>

            <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-[var(--ink)]">
                Escrow Protection &amp; Protocol 27 Caps
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                Our Rust <code className="font-mono-tech text-xs">MeterEscrow</code> prevents
                debits without delivery, while OpenZeppelin Passkey Smart Accounts enforce 24h AI
                spending limits directly on Soroban.
              </p>
            </article>
          </div>
        </section>

        {/* Verifiable On-Chain Proofs */}
        <section id="on-chain-proof" className="mt-16 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono-tech text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--emerald)]">
                Verifiable on Stellar Testnet
              </p>
              <h2 className="mt-1 text-xl font-semibold text-[var(--ink)]">
                Inspect every contract live — zero mocked balances or fake tokens
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenApp('receipts')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--emerald)] hover:underline"
            >
              View live settlement ledger
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <a
              href={escrowUrl}
              target="_blank"
              rel="noreferrer"
              className="group rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 transition-colors hover:border-[var(--emerald)]"
            >
              <p className="text-[11px] font-semibold text-[var(--ink-subtle)]">Soroban MeterEscrow</p>
              <p className="font-mono-tech mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[var(--emerald)] group-hover:underline">
                {escrowId.slice(0, 8)}…{escrowId.slice(-6)}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </p>
            </a>

            <a
              href={sacUrl}
              target="_blank"
              rel="noreferrer"
              className="group rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 transition-colors hover:border-[var(--emerald)]"
            >
              <p className="text-[11px] font-semibold text-[var(--ink-subtle)]">
                {status && !status.wallet.demoAsset ? 'Official cNGN SAC' : 'cNGN Soroban SAC'}
              </p>
              <p className="font-mono-tech mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[var(--emerald)] group-hover:underline">
                {sacId.slice(0, 8)}…{sacId.slice(-6)}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </p>
            </a>

            <a
              href="https://lab.stellar.org/r/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5"
              target="_blank"
              rel="noreferrer"
              className="group rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 transition-colors hover:border-[var(--emerald)]"
            >
              <p className="text-[11px] font-semibold text-[var(--ink-subtle)]">Protocol 27 SpendingLimit</p>
              <p className="font-mono-tech mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[var(--emerald)] group-hover:underline">
                CC3CEYQA…ONYPA5
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </p>
            </a>

            <button
              type="button"
              onClick={() => onOpenApp('connect')}
              className="group rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 text-left transition-colors hover:border-[var(--emerald)]"
            >
              <p className="text-[11px] font-semibold text-[var(--ink-subtle)]">Remote MCP Endpoint</p>
              <p className="font-mono-tech mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[var(--emerald)] group-hover:underline">
                POST /mcp · 8 tools
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </p>
            </button>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mt-14 flex flex-col items-start justify-between gap-5 rounded-2xl bg-[var(--emerald)] px-6 py-8 text-white sm:flex-row sm:items-center sm:px-8">
          <div>
            <h2 className="font-display text-3xl leading-tight">
              Test local Naira agent payments live on Stellar Testnet.
            </h2>
            <p className="mt-1 text-sm text-white/80">
              Pay power, airtime, data, TV, exam PINs, or motor insurance — or connect Claude &amp; ChatGPT via /mcp.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenApp('pay')}
            className="inline-flex min-h-[46px] shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[var(--emerald)] shadow-sm transition-colors hover:bg-[var(--bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--emerald)]"
          >
            Open App
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      </main>
    </div>
  );
}
