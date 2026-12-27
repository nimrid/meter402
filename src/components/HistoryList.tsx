import { ExternalLink, Receipt, RotateCcw } from 'lucide-react';
import type { ReceiptRecord } from '../lib/api';

interface HistoryListProps {
  receipts: ReceiptRecord[];
  loading: boolean;
  onSelect: (receipt: ReceiptRecord) => void;
}

export function HistoryList({ receipts, loading, onSelect }: HistoryListProps) {
  return (
    <section
      aria-label="Recent settlements"
      className="mt-10 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_1px_3px_rgba(20,24,22,0.04)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-[var(--emerald)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[var(--ink)]">Settlement Ledger</h2>
        </div>
        <span className="font-mono-tech text-xs text-[var(--ink-subtle)]">
          {receipts.length} {receipts.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      {loading && receipts.length === 0 ? (
        <div className="space-y-3 p-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
          ))}
        </div>
      ) : receipts.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">No settlements yet</p>
          <p className="mt-1 text-xs text-[var(--ink-subtle)]">
            Every x402 cNGN payment and refund is recorded here with its verifiable Stellar Testnet hash.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                <th className="px-5 py-2.5">Service</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">Amount</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">On-Chain Proof</th>
                <th className="px-5 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {receipts.map((item) => {
                const refunded = item.status === 'refunded';
                const failed = item.status === 'failed';
                return (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[var(--surface-muted)]/40"
                  >
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => onSelect(item)}
                        className="text-left font-medium text-[var(--ink)] hover:text-[var(--emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
                      >
                        {item.serviceName}
                      </button>
                    </td>
                    <td className="font-mono-tech px-4 py-3 text-[var(--ink-muted)]">{item.target}</td>
                    <td className="font-mono-tech px-4 py-3 font-semibold text-[var(--ink)]">
                      ₦{Number(item.amountCngn).toLocaleString('en-NG')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          refunded
                            ? 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]'
                            : failed
                              ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
                              : 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                        }`}
                      >
                        {refunded && <RotateCcw className="h-3 w-3" aria-hidden="true" />}
                        {refunded ? 'Refunded' : failed ? 'Failed' : 'Settled'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <a
                        href={item.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono-tech inline-flex items-center gap-1 text-[var(--emerald)] hover:underline"
                      >
                        {item.txHash.slice(0, 7)}…{item.txHash.slice(-5)}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </td>
                    <td className="font-mono-tech px-5 py-3 text-right text-[var(--ink-subtle)]">
                      {new Date(item.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

