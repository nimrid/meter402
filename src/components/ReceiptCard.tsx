import { useState } from 'react';
import { Check, Copy, ExternalLink, RotateCcw, Zap } from 'lucide-react';
import type { ReceiptRecord } from '../lib/api';

interface ReceiptCardProps {
  receipt: ReceiptRecord | null;
}

export function ReceiptCard({ receipt }: ReceiptCardProps) {
  const [copied, setCopied] = useState(false);

  if (!receipt) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--receipt)]/70 px-6 py-10 text-center">
        <div
          className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-subtle)]"
          aria-hidden="true"
        >
          <Zap className="h-4.5 w-4.5" />
        </div>
        <p className="text-sm font-medium text-[var(--ink)]">No receipt printed yet</p>
        <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-[var(--ink-subtle)]">
          Submit a prepaid power or airtime request to execute a live cNGN x402 settlement on Stellar Testnet.
        </p>
      </div>
    );
  }

  const copyToken = async () => {
    const text = receipt.token ?? receipt.requestId;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const isRefunded = receipt.status === 'refunded';
  const isFailed = receipt.status === 'failed';

  return (
    <article
      className="receipt-edge fade-in-up rounded-t-2xl border border-[var(--border)] bg-[var(--receipt)] p-5 shadow-[0_8px_24px_-12px_rgba(20,24,22,0.12)]"
      aria-label="Latest utility receipt"
    >
      <div className="flex items-start justify-between gap-3 border-b border-dashed border-[var(--border-strong)] pb-4">
        <div>
          <p className="font-mono-tech text-[11px] uppercase tracking-widest text-[var(--ink-subtle)]">
            Meter402 · Latest Receipt
          </p>
          <h3 className="mt-0.5 text-base font-semibold text-[var(--ink)]">{receipt.serviceName}</h3>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
            isRefunded
              ? 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]'
              : isFailed
                ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
                : 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
          }`}
        >
          {isRefunded ? (
            <>
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Auto-Refunded
            </>
          ) : isFailed ? (
            'Failed'
          ) : (
            'Settled'
          )}
        </span>
      </div>

      {receipt.token && !isRefunded && (
        <div className="my-4 rounded-xl border border-[var(--emerald-border)] bg-[var(--emerald-soft)]/70 p-3.5 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--emerald)]">
            {receipt.kind === 'electricity'
              ? '20-Digit STS Token'
              : receipt.kind === 'education'
                ? 'Exam PIN / Voucher'
                : receipt.kind === 'insurance'
                  ? 'Policy / Certificate Ref'
                  : 'Delivery Code'}
          </p>
          <p className="font-mono-tech mt-1 break-all text-base font-bold tracking-normal text-[var(--ink)] sm:text-lg sm:tracking-wide">
            {receipt.token}
          </p>
          <button
            type="button"
            onClick={copyToken}
            className="mt-2.5 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--emerald-border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--emerald)] transition-colors hover:bg-[var(--emerald)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Copied token
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy token
              </>
            )}
          </button>
        </div>
      )}

      {isRefunded && (
        <div className="my-4 rounded-xl border border-[var(--amber-border)] bg-[var(--amber-soft)] p-3.5 text-xs leading-relaxed text-[var(--amber)]">
          <p className="font-semibold">Vending failed — buyer protected.</p>
          <p className="mt-1">
            ₦{Number(receipt.amountCngn).toLocaleString('en-NG')} cNGN was automatically refunded back to your wallet on Stellar Testnet.
          </p>
        </div>
      )}

      <dl className="mt-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[var(--ink-subtle)]">
            {receipt.kind === 'electricity'
              ? 'Meter'
              : receipt.kind === 'tv'
                ? 'Smartcard / IUC'
                : receipt.kind === 'insurance'
                  ? 'Plate Number'
                  : receipt.kind === 'education'
                    ? 'Profile / Phone'
                    : 'Phone'}
          </dt>
          <dd className="font-mono-tech font-medium text-[var(--ink)]">{receipt.target}</dd>
        </div>
        {receipt.variationName && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--ink-subtle)]">Plan</dt>
            <dd className="truncate font-medium text-[var(--ink)]">{receipt.variationName}</dd>
          </div>
        )}
        {receipt.customerName && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--ink-subtle)]">Customer</dt>
            <dd className="truncate font-medium text-[var(--ink)]">{receipt.customerName}</dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[var(--ink-subtle)]">Utility Value</dt>
          <dd className="font-mono-tech font-semibold text-[var(--ink)]">
            ₦{Number(receipt.amountCngn).toLocaleString('en-NG', { minimumFractionDigits: 2 })} NGN
          </dd>
        </div>
        {receipt.paymentAsset === 'EURC' && receipt.paidAmount && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--ink-subtle)]">
              {receipt.settlementScheme === 'sdex-path-payment' ? 'Atomic SDEX Swap' : 'Paid in EURC'}
            </dt>
            <dd className="font-mono-tech font-semibold text-[var(--emerald)]">
              €{receipt.paidAmount} EURC → ₦{Number(receipt.amountCngn).toLocaleString()} cNGN
            </dd>
          </div>
        )}
        {receipt.units && !isRefunded && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--ink-subtle)]">Estimated Units</dt>
            <dd className="font-mono-tech font-medium text-[var(--emerald)]">{receipt.units}</dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[var(--ink-subtle)]">Provider Mode</dt>
          <dd className="font-mono-tech text-[11px] text-[var(--ink-muted)]">
            VTpass Sandbox
          </dd>
        </div>
        {receipt.escrowLockExplorerUrl && receipt.escrowLockTxHash && (
          <div className="flex items-center justify-between gap-2 border-t border-dashed border-[var(--border)] pt-2">
            <dt className="text-[var(--ink-subtle)]">Escrow Lock</dt>
            <dd>
              <a
                href={receipt.escrowLockExplorerUrl}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tech inline-flex items-center gap-1 font-medium text-[var(--ink)] hover:underline"
              >
                {receipt.escrowLockTxHash.slice(0, 8)}…{receipt.escrowLockTxHash.slice(-6)}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </dd>
          </div>
        )}
        {(!receipt.escrowLockTxHash || (!isRefunded && receipt.txHash !== receipt.escrowLockTxHash)) && (
          <div
            className={`flex items-center justify-between gap-2 ${
              receipt.escrowLockTxHash ? '' : 'border-t border-dashed border-[var(--border)] pt-2'
            }`}
          >
            <dt className="text-[var(--ink-subtle)]">
              {receipt.escrowLockTxHash ? 'Escrow Settle' : 'x402 Settlement'}
            </dt>
            <dd>
              <a
                href={receipt.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tech inline-flex items-center gap-1 font-medium text-[var(--emerald)] hover:underline"
              >
                {receipt.txHash.slice(0, 8)}…{receipt.txHash.slice(-6)}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </dd>
          </div>
        )}
        {receipt.escrowReceiptHash && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--ink-subtle)]">On-Chain Proof</dt>
            <dd className="font-mono-tech text-[11px] text-[var(--ink-muted)]" title={receipt.escrowReceiptHash}>
              sha256:{receipt.escrowReceiptHash.slice(0, 10)}…
            </dd>
          </div>
        )}
        {receipt.refundExplorerUrl && receipt.refundTxHash && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--ink-subtle)]">Refund Tx</dt>
            <dd>
              <a
                href={receipt.refundExplorerUrl}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tech inline-flex items-center gap-1 font-medium text-[var(--amber)] hover:underline"
              >
                {receipt.refundTxHash.slice(0, 8)}…{receipt.refundTxHash.slice(-6)}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </dd>
          </div>
        )}
      </dl>
    </article>
  );
}

