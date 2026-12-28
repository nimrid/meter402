import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Fingerprint,
  LogOut,
  Plus,
  ReceiptText,
  RefreshCw,
  Wallet,
  Zap,
} from 'lucide-react';
import type { SystemStatus } from '../lib/api';

import type { ExtensionWalletState } from '../lib/stellarWallet';

export type AppTab = 'pay' | 'agent' | 'receipts';

interface HeaderProps {
  status: SystemStatus | null;
  loading: boolean;
  toppingUp: boolean;
  fundingPasskey?: boolean;
  addingTrustline?: boolean;
  gettingEurc?: boolean;
  activeTab: AppTab;
  receiptCount: number;
  passkeyAccount: { contractId: string; balance: string } | null;
  extensionWallet: ExtensionWalletState | null;
  extensionBusy?: boolean;
  passkeyBusy: boolean;
  hasExistingPasskey: boolean;
  onTabChange: (tab: AppTab) => void;
  onGoHome: () => void;
  onCreatePasskey: () => void;
  onDisconnectPasskey: () => void;
  onConnectExtension: () => void;
  onDisconnectExtension: () => void;
  onAddTrustline: () => void;
  onGetTestnetEurc?: () => void;
  onFundPasskey?: () => void;
  onTopUp: () => void;
  onRefresh: () => void;
}

export function Header({
  status,
  loading,
  toppingUp,
  fundingPasskey = false,
  addingTrustline = false,
  gettingEurc = false,
  activeTab,
  receiptCount,
  passkeyAccount,
  extensionWallet,
  extensionBusy = false,
  passkeyBusy,
  hasExistingPasskey,
  onTabChange,
  onGoHome,
  onCreatePasskey,
  onDisconnectPasskey,
  onConnectExtension,
  onDisconnectExtension,
  onAddTrustline,
  onGetTestnetEurc,
  onFundPasskey,
  onTopUp,
  onRefresh,
}: HeaderProps) {
  const [walletOpen, setWalletOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!walletOpen) return;
    const onDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setWalletOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWalletOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [walletOpen]);

  const copyAddr = async (key: string, addr: string) => {
    await navigator.clipboard.writeText(addr);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const vtpassLive = status?.vtpass.mode === 'vtpass-sandbox';
  const rawBalance = passkeyAccount
    ? Number(passkeyAccount.balance)
    : extensionWallet
      ? Number(extensionWallet.cngnBalance)
      : null;
  const cngnBalance =
    rawBalance !== null
      ? rawBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : 'Connect';
  const gAddress = extensionWallet?.publicKey ?? '';
  const gBalance = extensionWallet ? Number(extensionWallet.cngnBalance) : 0;

  const navItems: Array<{ id: AppTab; label: string; icon: typeof Zap; badge?: number }> = [
    { id: 'pay', label: 'Pay Bills', icon: Zap },
    { id: 'agent', label: 'AI Agents', icon: Bot },
    { id: 'receipts', label: 'Receipts', icon: ReceiptText, badge: receiptCount > 0 ? receiptCount : undefined },
  ];

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand (click returns to Landing Page) */}
        <button
          type="button"
          onClick={onGoHome}
          className="flex shrink-0 items-center gap-2.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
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
            <div className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--emerald-border)] bg-[var(--emerald-soft)] py-1 pl-2.5 pr-1 text-xs font-medium text-[var(--emerald)]">
              <button
                type="button"
                onClick={() => void copyAddr('passkey-pill', passkeyAccount.contractId)}
                className="inline-flex items-center gap-1.5 rounded-full pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
                title="Click to copy Passkey Smart Account address"
              >
                <Fingerprint className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="font-mono-tech hidden sm:inline">
                  {copiedKey === 'passkey-pill'
                    ? 'Copied!'
                    : `${passkeyAccount.contractId.slice(0, 5)}…${passkeyAccount.contractId.slice(-4)}`}
                </span>
                {copiedKey === 'passkey-pill' ? (
                  <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="hidden h-3 w-3 shrink-0 opacity-70 sm:inline" aria-hidden="true" />
                )}
              </button>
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
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--emerald)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2 disabled:opacity-50"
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

          {/* Wallet Balance + Copy Addresses Popover */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setWalletOpen((v) => !v)}
              aria-expanded={walletOpen}
              aria-label="Open wallet addresses and funding options"
              className="flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 shadow-[0_1px_2px_rgba(20,24,22,0.04)] transition-colors hover:border-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2"
            >
              <Wallet className="h-3.5 w-3.5 text-[var(--emerald)]" aria-hidden="true" />
              <span className="font-mono-tech text-xs font-semibold text-[var(--ink)] sm:text-sm">
                {loading && !status ? '…' : rawBalance !== null ? `₦${cngnBalance}` : 'Wallet'}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--ink-subtle)] transition-transform ${walletOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {walletOpen && status && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xl">
                <p className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
                  Stellar Testnet Wallets
                </p>

                {/* Passkey Smart Account (C...) */}
                {passkeyAccount && (
                  <div className="mt-3 rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)]/50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--emerald)]">
                        Passkey Smart Account (C…)
                      </span>
                      <span className="font-mono-tech text-xs font-bold text-[var(--ink)]">
                        ₦{Number(passkeyAccount.balance).toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <code className="font-mono-tech flex-1 truncate rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)]">
                        {passkeyAccount.contractId}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyAddr('c-addr', passkeyAccount.contractId)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--emerald)] hover:text-[var(--emerald)]"
                      >
                        {copiedKey === 'c-addr' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === 'c-addr' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    {onFundPasskey && (
                      <button
                        type="button"
                        onClick={onFundPasskey}
                        disabled={fundingPasskey || (!status.wallet.demoAsset && (!extensionWallet || gBalance <= 0))}
                        className="mt-2 inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--emerald-hover)] disabled:opacity-50"
                      >
                        {fundingPasskey ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {fundingPasskey
                          ? status.wallet.demoAsset
                            ? 'Funding Demo cNGN…'
                            : 'Signing in Freighter…'
                          : extensionWallet && gBalance > 0
                            ? `Bridge ₦${Math.min(1000, gBalance).toLocaleString('en-NG')} from Freighter → Passkey`
                            : status.wallet.demoAsset
                              ? 'Fund Passkey (₦2,500 Demo cNGN)'
                              : 'Connect funded Freighter to bridge'}
                      </button>
                    )}
                  </div>
                )}

                {/* Standard Stellar Extension Wallet (Freighter / Varial — Non-Custodial) */}
                <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--ink)]">
                      Freighter / Varial Wallet (G…)
                    </span>
                    {extensionWallet && (
                      <span className="font-mono-tech text-xs font-bold text-[var(--ink)]">
                        ₦{gBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                      </span>
                    )}
                  </div>

                  {extensionWallet ? (
                    <>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <code className="font-mono-tech flex-1 truncate rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)]">
                          {gAddress}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyAddr('g-addr', gAddress)}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--emerald)] hover:text-[var(--emerald)]"
                        >
                          {copiedKey === 'g-addr' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === 'g-addr' ? 'Copied' : 'Copy'}
                        </button>
                      </div>

                      {!extensionWallet.hasCngnTrustline && (
                        <button
                          type="button"
                          onClick={onAddTrustline}
                          disabled={addingTrustline}
                          className="mt-2 inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white hover:bg-[var(--emerald-hover)] disabled:opacity-50"
                        >
                          {addingTrustline ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {addingTrustline ? 'Adding Trustline…' : 'Add Official cNGN Trustline'}
                        </button>
                      )}

                      {onGetTestnetEurc && status.wallet.eurcIssuerPublic && (
                        <button
                          type="button"
                          onClick={onGetTestnetEurc}
                          disabled={gettingEurc}
                          className="mt-2 inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--emerald)] hover:text-[var(--emerald)] disabled:opacity-50"
                        >
                          {gettingEurc ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {gettingEurc
                            ? 'Funding Testnet EURC…'
                            : `Get €50 Testnet EURC (€${extensionWallet.eurcBalance})`}
                        </button>
                      )}

                      <div className="mt-2 flex items-center gap-2">
                        <a
                          href="https://cngn.co/faucet"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2.5 text-xs font-semibold text-[var(--emerald)] hover:bg-[var(--emerald)] hover:text-white"
                        >
                          cngn.co/faucet
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={onDisconnectExtension}
                          className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        >
                          Disconnect
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 space-y-2">
                      <button
                        type="button"
                        onClick={onConnectExtension}
                        disabled={extensionBusy}
                        className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--emerald)] px-3 text-xs font-semibold text-white hover:bg-[var(--emerald-hover)] disabled:opacity-50"
                      >
                        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                        {extensionBusy ? 'Connecting…' : 'Connect Freighter / Varial'}
                      </button>
                      <p className="text-[11px] leading-snug text-[var(--ink-subtle)]">
                        100% non-custodial — zero keys in <code className="font-mono-tech">localStorage</code> or server. Connect Freighter to pay directly or bridge <code className="font-mono-tech">cNGN</code> from <code className="font-mono-tech">cngn.co/faucet</code> into your Passkey Smart Account.
                      </p>
                    </div>
                  )}

                  {status.wallet.demoAsset && (
                    <button
                      type="button"
                      onClick={onTopUp}
                      disabled={toppingUp}
                      className="mt-2 inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--emerald)] disabled:opacity-50"
                    >
                      {toppingUp ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Mint ₦25,000 Demo cNGN
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2 disabled:opacity-50"
            aria-label="Refresh Stellar balance and ledger status"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}

