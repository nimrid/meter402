import {
  AlertCircle,
  Car,
  CheckCircle2,
  GraduationCap,
  Phone,
  ShieldCheck,
  Smartphone,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  FxQuote,
  MeterVerificationResult,
  PaymentAsset,
  ServiceOption,
  ServiceVariation,
  VendExtraFields,
  VendKind,
} from '../lib/api';

const QUICK_AMOUNTS: Record<VendKind, number[]> = {
  electricity: [500, 1000, 2500, 5000, 10000],
  airtime: [100, 200, 500, 1000, 2000],
  data: [100, 200, 500, 1000, 2000],
  tv: [1850, 2565, 3600, 6200, 10500],
  education: [900, 6200, 7700],
  insurance: [3000, 5000],
};

const CATEGORY_TABS: Array<{ id: VendKind; label: string; icon: typeof Zap }> = [
  { id: 'electricity', label: 'Power', icon: Zap },
  { id: 'airtime', label: 'Airtime', icon: Smartphone },
  { id: 'data', label: 'Data', icon: Wifi },
  { id: 'tv', label: 'Cable TV', icon: Tv },
  { id: 'education', label: 'Education', icon: GraduationCap },
  { id: 'insurance', label: 'Insurance', icon: Car },
];

interface VendingFormProps {
  kind: VendKind;
  onKindChange: (kind: VendKind) => void;
  services: ServiceOption[];
  selectedServiceId: string;
  onServiceChange: (id: string) => void;
  variations: ServiceVariation[];
  variationsLoading: boolean;
  selectedVariationCode: string;
  onVariationChange: (v: ServiceVariation) => void;
  target: string;
  onTargetChange: (val: string) => void;
  phone: string;
  onPhoneChange: (val: string) => void;
  extra: VendExtraFields;
  onExtraChange: (patch: Partial<VendExtraFields>) => void;
  amount: string;
  onAmountChange: (val: string) => void;
  paymentAsset: PaymentAsset;
  onPaymentAssetChange: (asset: PaymentAsset) => void;
  fx?: FxQuote;
  eurcBalance?: string;
  verification: MeterVerificationResult | null;
  verifying: boolean;
  onVerifyMeter: () => void;
  submitting: boolean;
  submitLabel: string;
  formError: string | null;
  onSubmit: (e: React.FormEvent) => void;
}

export function VendingForm({
  kind,
  onKindChange,
  services,
  selectedServiceId,
  onServiceChange,
  variations,
  variationsLoading,
  selectedVariationCode,
  onVariationChange,
  target,
  onTargetChange,
  phone,
  onPhoneChange,
  extra,
  onExtraChange,
  amount,
  onAmountChange,
  paymentAsset,
  onPaymentAssetChange,
  fx,
  eurcBalance,
  verification,
  verifying,
  onVerifyMeter,
  submitting,
  submitLabel,
  formError,
  onSubmit,
}: VendingFormProps) {
  const filteredServices = services.filter((s) => s.kind === kind);
  const activeService = filteredServices.find((s) => s.id === selectedServiceId) ?? filteredServices[0];
  const parsedAmount = Number(amount) || 0;
  const eurcEstimate =
    fx && parsedAmount > 0 ? Math.max(0.01, parsedAmount / fx.rate).toFixed(2) : null;
  const estKwh =
    kind === 'electricity' && parsedAmount > 0
      ? (parsedAmount / (activeService?.id === 'abuja-electric' ? 206.8 : 209.5)).toFixed(1)
      : null;

  const needsVariation = kind === 'data' || kind === 'tv' || kind === 'education' || kind === 'insurance';
  const canVerify =
    kind === 'electricity' ||
    (kind === 'tv' && activeService?.id !== 'showmax') ||
    activeService?.id === 'jamb';
  const needsReceiptPhone =
    kind === 'electricity' || kind === 'tv' || kind === 'education' || kind === 'insurance';

  const serviceLegend: Record<VendKind, string> = {
    electricity: 'Electricity Distribution Company',
    airtime: 'Mobile Network',
    data: 'Data Provider',
    tv: 'TV / Streaming Provider',
    education: 'Examination Board',
    insurance: 'Insurance Underwriter',
  };

  const targetLabel =
    kind === 'electricity'
      ? 'Prepaid Meter Number'
      : kind === 'tv'
        ? activeService?.id === 'showmax'
          ? 'Showmax Account Phone'
          : 'Smartcard / IUC Number'
        : kind === 'education'
          ? activeService?.id === 'jamb'
            ? 'JAMB Profile ID'
            : 'Recipient Phone Number'
          : kind === 'insurance'
            ? 'Vehicle Plate Number'
            : 'Recipient Phone Number';

  const validTestTarget = activeService?.sandboxTestId ?? '08011111111';
  const refundTestTarget =
    kind === 'electricity' ? '0000000000000' : kind === 'insurance' ? 'FAIL000' : '201000000000';

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(20,24,22,0.04)] sm:p-6"
    >
      {/* 6-Category Utility Selector */}
      <div
        className="mb-6 grid grid-cols-3 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-1 sm:grid-cols-6"
        role="tablist"
        aria-label="Utility category"
      >
        {CATEGORY_TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = kind === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onKindChange(tab.id)}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-1 ${
                selected
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Service Grid */}
      <fieldset className="mb-5">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
          {serviceLegend[kind]}
        </legend>
        <div
          className={`grid gap-2 ${
            filteredServices.length === 1
              ? 'grid-cols-1'
              : filteredServices.length <= 3
                ? 'grid-cols-2 sm:grid-cols-3'
                : 'grid-cols-2 sm:grid-cols-3'
          }`}
        >
          {filteredServices.map((svc) => {
            const selected = svc.id === activeService?.id;
            return (
              <button
                key={svc.id}
                type="button"
                onClick={() => onServiceChange(svc.id)}
                aria-pressed={selected}
                className={`flex min-h-[54px] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-1 ${
                  selected
                    ? 'border-[var(--emerald)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/50'
                }`}
              >
                <span className="text-sm font-semibold">{svc.shortName}</span>
                <span
                  className={`text-[11px] leading-tight ${
                    selected ? 'text-[var(--emerald)]/80' : 'text-[var(--ink-subtle)]'
                  }`}
                >
                  {svc.tariffNote.split('·')[0].trim()}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Live VTpass Plan / Bouquet / Tier Selector (Data, TV, Education, Insurance) */}
      {needsVariation && (
        <div className="mb-5">
          <label
            htmlFor="service-variation"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
          >
            {kind === 'tv'
              ? 'Live VTpass Bouquet / Package'
              : kind === 'data'
                ? 'Live VTpass Data Plan'
                : kind === 'education'
                  ? 'Exam PIN Package'
                  : 'Vehicle Cover Type'}
          </label>
          <select
            id="service-variation"
            value={selectedVariationCode}
            disabled={variationsLoading || variations.length === 0}
            onChange={(e) => {
              const found = variations.find((v) => v.variationCode === e.target.value);
              if (found) onVariationChange(found);
            }}
            className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20 disabled:opacity-60"
          >
            {variationsLoading ? (
              <option value="">Loading live plans from VTpass Sandbox…</option>
            ) : variations.length === 0 ? (
              <option value="">No live plans returned (check VTpass Sandbox status)</option>
            ) : (
              variations.map((v) => (
                <option key={v.variationCode} value={v.variationCode}>
                  {v.name} — ₦{v.amount.toLocaleString('en-NG')}
                </option>
              ))
            )}
          </select>
        </div>
      )}

      {/* Target Input */}
      <div className="mb-5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="meter-target"
            className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
          >
            {targetLabel}
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onTargetChange(validTestTarget)}
              className="rounded-md border border-[var(--emerald-border)] bg-[var(--emerald-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--emerald)] transition-colors hover:bg-[var(--emerald)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)]"
            >
              Fill valid test
            </button>
            <button
              type="button"
              onClick={() => onTargetChange(refundTestTarget)}
              className="rounded-md border border-[var(--amber-border)] bg-[var(--amber-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--amber)] transition-colors hover:bg-[var(--amber)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--amber)]"
            >
              Test refund
            </button>
          </div>
        </div>

        <div className="flex min-w-0 gap-2">
          <input
            id="meter-target"
            type="text"
            inputMode={kind === 'insurance' ? 'text' : 'numeric'}
            autoComplete="off"
            value={target}
            onChange={(e) => onTargetChange(e.target.value)}
            placeholder={validTestTarget}
            className="font-mono-tech min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)]/60 focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
            required
          />
          {canVerify && (
            <button
              type="button"
              onClick={onVerifyMeter}
              disabled={verifying || target.trim().length < 6}
              className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--border)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] disabled:opacity-50"
            >
              {verifying ? 'Checking…' : 'Verify'}
            </button>
          )}
        </div>

        {/* Inline Verification Feedback */}
        {canVerify && verification && (
          <div
            className={`mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
              verification.valid
                ? 'border-[var(--emerald-border)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                : 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
            }`}
          >
            {verification.valid ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              {verification.valid ? (
                <>
                  <p className="font-semibold text-[var(--ink)]">{verification.customerName}</p>
                  <p className="text-[var(--ink-muted)]">{verification.address}</p>
                </>
              ) : (
                <p>{verification.notice || 'Unable to verify account.'}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Vehicle / Insurant Fields for Motor Insurance */}
      {kind === 'insurance' && (
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="insurant-name"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
            >
              Insurant Name
            </label>
            <input
              id="insurant-name"
              type="text"
              value={extra.insuredName ?? ''}
              onChange={(e) => onExtraChange({ insuredName: e.target.value })}
              placeholder="Adebayo Okonkwo"
              className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
            />
          </div>
          <div>
            <label
              htmlFor="vehicle-make"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
            >
              Vehicle Make
            </label>
            <input
              id="vehicle-make"
              type="text"
              value={extra.vehicleMake ?? ''}
              onChange={(e) => onExtraChange({ vehicleMake: e.target.value })}
              placeholder="Toyota"
              className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
            />
          </div>
          <div>
            <label
              htmlFor="vehicle-model"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
            >
              Vehicle Model
            </label>
            <input
              id="vehicle-model"
              type="text"
              value={extra.vehicleModel ?? ''}
              onChange={(e) => onExtraChange({ vehicleModel: e.target.value })}
              placeholder="Corolla"
              className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
            />
          </div>
        </div>
      )}

      {/* Receipt Phone for Electricity / TV / Education / Insurance */}
      {needsReceiptPhone && (
        <div className="mb-5">
          <label
            htmlFor="receipt-phone"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
          >
            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            Receipt Phone
          </label>
          <input
            id="receipt-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => onPhoneChange(e.target.value)}
            placeholder="08011111111"
            className="font-mono-tech min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)]/60 focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
          />
        </div>
      )}

      {/* Amount Selection */}
      <div className="mb-6">
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="vend-amount"
            className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
          >
            Amount (cNGN · 1:1 ₦)
          </label>
          {estKwh && (
            <span className="font-mono-tech text-xs font-medium text-[var(--emerald)]">
              ≈ {estKwh} kWh est.
            </span>
          )}
        </div>

        <div className="relative mb-2.5">
          <span
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono-tech text-base font-semibold text-[var(--ink-muted)]"
            aria-hidden="true"
          >
            ₦
          </span>
          <input
            id="vend-amount"
            type="number"
            min={activeService?.minAmount ?? 50}
            max={activeService?.maxAmount ?? 100000}
            step="50"
            value={amount}
            onChange={(e) => onAmountChange(e.target.value)}
            className="font-mono-tech min-h-[48px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-8 pr-16 text-lg font-semibold text-[var(--ink)] focus:border-[var(--emerald)] focus:outline-none focus:ring-2 focus:ring-[var(--emerald)]/20"
            required
          />
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono-tech text-xs font-medium text-[var(--ink-subtle)]">
            cNGN
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_AMOUNTS[kind].map((preset) => {
            const active = Number(amount) === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onAmountChange(String(preset))}
                className={`font-mono-tech min-h-[36px] rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
                  active
                    ? 'border-[var(--emerald)] bg-[var(--emerald)] text-white'
                    : 'border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
                }`}
              >
                ₦{preset.toLocaleString('en-NG')}
              </button>
            );
          })}
        </div>
      </div>

      {/* Payment Currency Toggle: Local cNGN vs Diaspora EURC */}
      <div className="mb-5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
            Pay With
          </span>
          {paymentAsset === 'EURC' && fx && (
            <span className="font-mono-tech text-[11px] text-[var(--emerald)]">
              1 EUR = ₦{fx.rate.toLocaleString('en-NG')} ({fx.source === 'open.er-api.com' ? 'live' : 'est.'})
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onPaymentAssetChange('CNGN')}
            aria-pressed={paymentAsset === 'CNGN'}
            className={`flex min-h-[42px] items-center justify-between rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
              paymentAsset === 'CNGN'
                ? 'border-[var(--emerald)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--border-strong)]'
            }`}
          >
            <span>cNGN (Nigeria)</span>
            <span className="font-mono-tech">₦</span>
          </button>
          <button
            type="button"
            onClick={() => onPaymentAssetChange('EURC')}
            aria-pressed={paymentAsset === 'EURC'}
            className={`flex min-h-[42px] items-center justify-between rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] ${
              paymentAsset === 'EURC'
                ? 'border-[var(--emerald)] bg-[var(--emerald-soft)] text-[var(--emerald)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--border-strong)]'
            }`}
          >
            <span>EURC (Diaspora)</span>
            <span className="font-mono-tech">€{eurcBalance ?? '—'}</span>
          </button>
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={submitting || parsedAmount <= 0}
        className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--emerald)] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--emerald-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--emerald)] focus-visible:ring-offset-2 disabled:opacity-60"
      >
        <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
        {submitting
          ? submitLabel
          : paymentAsset === 'EURC' && eurcEstimate
            ? `Send €${eurcEstimate} EURC → Vend ₦${parsedAmount.toLocaleString('en-NG')}`
            : `Pay ₦${parsedAmount.toLocaleString('en-NG')} in cNGN`}
      </button>

      <p className="mt-3 text-center text-balance text-[11px] leading-relaxed text-[var(--ink-subtle)]">
        {paymentAsset === 'EURC' ? (
          <>
            Signs an atomic SDEX <span className="font-mono-tech text-[var(--ink-muted)]">pathPaymentStrictReceive</span> (fee-bumped, 0 XLM gas). If vending fails, <span className="font-mono-tech text-[var(--ink-muted)]">EURC</span> auto-refunds on&#8209;chain.
          </>
        ) : (
          <>
            Signs a single-use <span className="font-mono-tech text-[var(--ink-muted)]">SorobanAuthorizationEntry</span> in your browser. If vending fails, <span className="font-mono-tech text-[var(--ink-muted)]">cNGN</span> auto-refunds on&#8209;chain.
          </>
        )}
      </p>
    </form>
  );
}

