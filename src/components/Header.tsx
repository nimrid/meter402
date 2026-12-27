import {
  Bot,
  ExternalLink,
  Fingerprint,
  LogOut,
  Plug,
  Plus,
  ReceiptText,
  RefreshCw,
  Zap,
} from 'lucide-react';
import type { SystemStatus } from '../lib/api';

export type AppTab = 'pay' | 'agent' | 'receipts' | 'connect';

interface HeaderProps {
  status: SystemStatus | null;
  loading: boolean;
  toppingUp: boolean;
  activeTab: AppTab;
  receiptCount: number;
  passkeyAccount: { contractId: string; balance: string } | null;
  passkeyBusy: boolean;
  hasExistingPasskey: boolean;
  onTabChange: (tab: AppTab) => void;
  onGoHome: () => void;
  onCreatePasskey: () => void;
  onDisconnectPasskey: () => void;
  onTopUp: () => void;
  onRefresh: () => void;
}

export function Header({
  status,
  loading,
  toppingUp,
  activeTab,
  receiptCount,
  passkeyAccount,
  passkeyBusy,
  hasExistingPasskey,
  onTabChange,
  onGoHome,
  onCreatePasskey,
  onDisconnectPasskey,
  onTopUp,
  onRefresh,
}: HeaderProps) {
  const vtpassLive = status?.vtpass.mode === 'vtpass-sandbox';
  const rawBalance = passkeyAccount
    ? Number(passkeyAccount.balance)
    : status
      ? Number(status.wallet.demoBuyer.cngnBalance)
      : null;
  const cngnBalance =
    rawBalance !== null
      ? rawBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '—';

  const navItems: Array<{ id: AppTab; label: string; icon: typeof Zap; badge?: number }> = [
    { id: 'pay', label: 'Pay Bills', icon: Zap },
    { id: 'agent', label: 'AI Agent', icon: Bot },
    { id: 'receipts', label: 'Receipts', icon: ReceiptText, badge: receiptCount > 0 ? receiptCount : undefined },
    { id: 'connect', label: 'Connect AI', icon: Plug },
  ];

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand (click returns to Landing Page) */}
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
          title="Back to Meter402 overview"
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--emerald)] text-white shadow-sm"
            aria-hidden="true"
          >
            <Zap className="h-4.5 w-4.5 fill-current" />
          </div>
          <span className="font-display text-2xl leading-none tracking-tight text-[var(--ink)]">
            Meter402
          </span>
        </button>

        {/* Center Desktop Navigation Tabs */}
        <nav
          aria-label="Primary application navigation"
          className="hidden items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1 md:flex"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
                  active
                    ? 'bg-[var(--emerald)] text-white shadow-sm'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono-tech text-[10px] leading-none ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--bg)] text-[var(--ink-subtle)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Wallet & Status Controls */}
        <div className="flex items-center gap-2">
          {status && (
            <div
              className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium xl:flex ${
                vtpassLive
                  ? 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                  : 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]'
              }`}
              title={status.vtpass.note}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  vtpassLive ? 'bg-[var(--emerald)]' : 'bg-[var(--amber)]'
                }`}
                aria-hidden="true"
              />
              {vtpassLive ? 'VTpass Sandbox' : 'VTpass Offline'}
            </div>
          )}

          {passkeyAccount ? (
            <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--emerald-border)] bg-[var(--emerald-soft)] py-1 pl-2.5 pr-1 text-xs font-medium text-[var(--emerald)]">
              <Fingerprint className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono-tech hidden sm:inline">
                {passkeyAccount.contractId.slice(0, 5)}…{passkeyAccount.contractId.slice(-4)}
              </span>
              <button
                type="button"
                onClick={onDisconnectPasskey}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--emerald)] transition-colors hover:bg-[var(--emerald)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
                aria-label="Disconnect Passkey Smart Account"
                title="Disconnect Passkey Smart Account"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onCreatePasskey}
              disabled={passkeyBusy || !status}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--emerald)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2 disabled:opacity-50"
              title="Deploy or sign in to your seedless OpenZeppelin v0.8.0 Passkey Smart Account"
            >
              <Fingerprint className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
              <span>
                {passkeyBusy
                  ? hasExistingPasskey
                    ? 'Signing in…'
                    : 'Deploying…'
                  : hasExistingPasskey
                    ? 'Sign in'
                    : 'Passkey'}
              </span>
            </button>
          )}

          <div className="flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[0_1px_2px_rgba(20,24,22,0.04)]">
            <div className="flex items-center gap-1.5 pl-2.5 pr-2">
              <span className="hidden text-[11px] font-medium uppercase tracking-wider text-[var(--ink-subtle)] sm:inline">
                cNGN
              </span>
              <span className="font-mono-tech text-xs font-semibold text-[var(--ink)] sm:text-sm">
                {loading && !status ? '…' : `₦${cngnBalance}`}
              </span>
            </div>
            {status && !status.wallet.demoAsset ? (
              <a
                href="https://cngn.co/faucet"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center justify-center gap-1 rounded-full bg-[var(--emerald)] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
                aria-label="Claim official test cNGN from cngn.co/faucet"
              >
                <span className="hidden sm:inline">Faucet</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : (
              <button
                type="button"
                onClick={onTopUp}
                disabled={toppingUp || !status}
                className="inline-flex h-8 min-w-[36px] items-center justify-center gap-1 rounded-full bg-[var(--emerald)] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2 disabled:opacity-50"
                aria-label="Mint 25,000 test cNGN to demo buyer wallet"
              >
                {toppingUp ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">25k</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2 disabled:opacity-50"
            aria-label="Refresh Stellar balance and ledger status"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
