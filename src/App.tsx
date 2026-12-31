import { useCallback, useEffect, useState } from 'react';
import { Bot, ExternalLink, Info, ReceiptText, Zap } from 'lucide-react';
import {
  fetchAgentState,
  fetchPasskeyBalance,
  fetchReceipts,
  fetchServiceVariationsApi,
  fetchServices,
  fetchStatus,
  registerAgentDelegationApi,
  requestX402Challenge,
  submitX402Payment,
  topUpWallet,
  verifyMeterApi,
  type AgentPolicySnapshot,
  type MeterVerificationResult,
  type PaymentAsset,
  type ReceiptRecord,
  type ServiceOption,
  type ServiceVariation,
  type SystemStatus,
  type VendExtraFields,
  type VendKind,
  type X402PaymentRequirements,
} from './lib/api';
import {
  addCngnTrustlineWithExtension,
  addEurcTrustlineWithExtension,
  bridgeExtensionWalletToPasskey,
  connectExtensionWallet,
  fetchExtensionWalletState,
  restoreExtensionWalletSession,
  signAtomicPathPaymentWithExtension,
  signX402AuthEntryWithExtension,
  type ExtensionWalletState,
} from './lib/stellarWallet';
import {
  connectOrCreatePasskeyWallet,
  delegateAgentOnPasskeyWallet,
  disconnectPasskeyWallet,
  hasSavedPasskey,
  restorePasskeySession,
  signX402AuthEntryWithPasskey,
} from './lib/passkeyClient';
import { Header, type AppTab } from './components/Header';
import { LandingPage } from './components/LandingPage';
import { VendingForm } from './components/VendingForm';
import { ProtocolTrace, type ProtocolStep } from './components/ProtocolTrace';
import { ReceiptCard } from './components/ReceiptCard';
import { HistoryList } from './components/HistoryList';
import { AgentControlPanel } from './components/AgentControlPanel';

const DEFAULT_STEPS: ProtocolStep[] = [
  {
    id: 'challenge',
    title: '1. HTTP 402 Challenge',
    subtitle: 'Server quotes exact cNGN / EURC amount + MeterEscrow contract.',
    state: 'idle',
  },
  {
    id: 'sign',
    title: '2. Sign MeterEscrow Lock',
    subtitle: 'Buyer signs single-use Soroban auth entry (Touch ID or wallet).',
    state: 'idle',
  },
  {
    id: 'settle',
    title: '3. Lock in Soroban Escrow',
    subtitle: 'Facilitator sponsors gas and locks cNGN in MeterEscrow.',
    state: 'idle',
  },
  {
    id: 'vend',
    title: '4. VTpass Delivery → Settle / Refund',
    subtitle: 'Commits sha256(receipt) on delivery or auto-refunds on failure.',
    state: 'idle',
  },
];

export default function App() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [policy, setPolicy] = useState<AgentPolicySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [toppingUp, setToppingUp] = useState(false);
  const [fundingPasskey, setFundingPasskey] = useState(false);
  const [addingTrustline, setAddingTrustline] = useState(false);
  const [gettingEurc, setGettingEurc] = useState(false);
  const [extensionBusy, setExtensionBusy] = useState(false);
  const [passkeyAccount, setPasskeyAccount] = useState<{ contractId: string; balance: string } | null>(null);
  const [extensionWallet, setExtensionWallet] = useState<ExtensionWalletState | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [hasExistingPasskey, setHasExistingPasskey] = useState(false);
  const [delegating, setDelegating] = useState(false);

  const [kind, setKind] = useState<VendKind>('electricity');
  const [selectedServiceId, setSelectedServiceId] = useState('ikeja-electric');
  const [variations, setVariations] = useState<ServiceVariation[]>([]);
  const [variationsLoading, setVariationsLoading] = useState(false);
  const [selectedVariationCode, setSelectedVariationCode] = useState('');
  const [selectedVariationName, setSelectedVariationName] = useState('');
  const [target, setTarget] = useState('1111111111111');
  const [phone, setPhone] = useState('08011111111');
  const [extra, setExtra] = useState<VendExtraFields>({
    insuredName: 'Adebayo Okonkwo',
    vehicleMake: 'Toyota',
    vehicleModel: 'Corolla',
  });
  const [amount, setAmount] = useState('1000');
  const [paymentAsset, setPaymentAsset] = useState<PaymentAsset>('CNGN');

  const [verification, setVerification] = useState<MeterVerificationResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitLabel, setSubmitLabel] = useState('Processing…');
  const [formError, setFormError] = useState<string | null>(null);

  const [steps, setSteps] = useState<ProtocolStep[]>(DEFAULT_STEPS);
  const [challenge, setChallenge] = useState<X402PaymentRequirements | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<ReceiptRecord | null>(null);

  const readRouteFromHash = (): { view: 'landing' | 'app'; tab: AppTab } => {
    const h = typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '';
    if (h === 'pay' || h === 'agent' || h === 'receipts') {
      return { view: 'app', tab: h };
    }
    if (h === 'connect') {
      return { view: 'app', tab: 'agent' };
    }
    return { view: 'landing', tab: 'pay' };
  };

  const initialRoute = readRouteFromHash();
  const [view, setView] = useState<'landing' | 'app'>(initialRoute.view);
  const [activeTab, setActiveTab] = useState<AppTab>(initialRoute.tab);

  useEffect(() => {
    const onHashChange = () => {
      const next = readRouteFromHash();
      setView(next.view);
      setActiveTab(next.tab);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const openAppTab = (tab: AppTab = 'pay') => {
    setView('app');
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.location.hash = tab;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const goHome = () => {
    setView('landing');
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', window.location.pathname);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sys, svcs, recs, agent] = await Promise.all([
        fetchStatus(),
        fetchServices(),
        fetchReceipts(),
        fetchAgentState(),
      ]);
      setStatus(sys);
      setServices(svcs);
      setReceipts(recs);
      setPolicy(agent.policy);
      setActiveReceipt((prev) => prev ?? recs[0] ?? null);
      // Silently restore an existing Passkey Smart Account session if saved in IndexedDB
      const [restored, savedExists] = await Promise.all([
        restorePasskeySession(sys.wallet),
        hasSavedPasskey(sys.wallet),
      ]);
      setHasExistingPasskey(savedExists);
      if (restored) {
        const bal = await fetchPasskeyBalance(restored.contractId).catch(() => '0.00');
        setPasskeyAccount({ contractId: restored.contractId, balance: bal });
      }
      // Silently restore Freighter / Varial wallet session if already authorized
      void restoreExtensionWalletSession({
        cngnCode: sys.wallet.assetCode,
        cngnIssuer: sys.wallet.issuerPublic,
        eurcIssuer: sys.wallet.eurcIssuerPublic,
      })
        .then((ext) => {
          if (ext) setExtensionWallet(ext);
        })
        .catch(() => undefined);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to connect to Meter402 API');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Fetch live VTpass Sandbox variations whenever Data / TV / Education / Insurance service changes
  useEffect(() => {
    const needsVars = kind === 'data' || kind === 'tv' || kind === 'education' || kind === 'insurance';
    if (!needsVars || !selectedServiceId) {
      setVariations([]);
      setSelectedVariationCode('');
      setSelectedVariationName('');
      return;
    }
    let cancelled = false;
    setVariationsLoading(true);
    void fetchServiceVariationsApi(selectedServiceId)
      .then((items) => {
        if (cancelled) return;
        setVariations(items);
        if (items[0]) {
          setSelectedVariationCode(items[0].variationCode);
          setSelectedVariationName(items[0].name);
          if (items[0].amount > 0) {
            setAmount(String(Math.round(items[0].amount)));
          }
        }
      })
      .catch(() => {
        if (!cancelled) setVariations([]);
      })
      .finally(() => {
        if (!cancelled) setVariationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, selectedServiceId]);

  const handleKindChange = (nextKind: VendKind) => {
    setKind(nextKind);
    setVerification(null);
    setFormError(null);
    const first = services.find((s) => s.kind === nextKind);
    if (first) {
      setSelectedServiceId(first.id);
      setTarget(first.sandboxTestId);
      setAmount(
        nextKind === 'electricity'
          ? '1000'
          : nextKind === 'airtime'
            ? '500'
            : String(first.minAmount),
      );
      return;
    }
    if (nextKind === 'electricity') {
      setSelectedServiceId('ikeja-electric');
      setTarget('1111111111111');
      setAmount('1000');
    } else if (nextKind === 'airtime') {
      setSelectedServiceId('mtn');
      setTarget('08011111111');
      setAmount('500');
    } else if (nextKind === 'data') {
      setSelectedServiceId('mtn-data');
      setTarget('08011111111');
      setAmount('100');
    } else if (nextKind === 'tv') {
      setSelectedServiceId('dstv');
      setTarget('1212121212');
      setAmount('1850');
    } else if (nextKind === 'education') {
      setSelectedServiceId('waec');
      setTarget('08011111111');
      setAmount('900');
    } else {
      setSelectedServiceId('ui-insure');
      setTarget('ABC123DE');
      setAmount('3000');
    }
  };

  const handleCreatePasskey = async () => {
    if (!status) return;
    setPasskeyBusy(true);
    setFormError(null);
    try {
      const result = await connectOrCreatePasskeyWallet(status.wallet);
      setHasExistingPasskey(true);
      const balance = await fetchPasskeyBalance(result.contractId).catch(() => '0.00');
      setPasskeyAccount({ contractId: result.contractId, balance });
      void fetchStatus().then(setStatus).catch(() => undefined);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Passkey sign-in failed');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleDisconnectPasskey = async () => {
    if (!status) return;
    await disconnectPasskeyWallet(status.wallet).catch(() => undefined);
    setPasskeyAccount(null);
  };

  const handleConnectExtension = async () => {
    if (!status) return;
    setExtensionBusy(true);
    setFormError(null);
    try {
      const ext = await connectExtensionWallet({
        cngnCode: status.wallet.assetCode,
        cngnIssuer: status.wallet.issuerPublic,
        eurcIssuer: status.wallet.eurcIssuerPublic,
      });
      setExtensionWallet(ext);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to connect Freighter / Varial wallet');
    } finally {
      setExtensionBusy(false);
    }
  };

  const handleDisconnectExtension = () => {
    setExtensionWallet(null);
  };

  const handleAddTrustline = async () => {
    if (!status || !extensionWallet) return;
    setAddingTrustline(true);
    setFormError(null);
    try {
      await addCngnTrustlineWithExtension({
        publicKey: extensionWallet.publicKey,
        cngnCode: status.wallet.assetCode,
        cngnIssuer: status.wallet.issuerPublic,
        passphrase: status.wallet.passphrase,
      });
      const updated = await fetchExtensionWalletState({
        publicKey: extensionWallet.publicKey,
        cngnCode: status.wallet.assetCode,
        cngnIssuer: status.wallet.issuerPublic,
        eurcIssuer: status.wallet.eurcIssuerPublic,
      });
      setExtensionWallet(updated);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to add cNGN trustline');
    } finally {
      setAddingTrustline(false);
    }
  };

  const handleGetTestnetEurc = async () => {
    if (!status || !extensionWallet || !status.wallet.eurcIssuerPublic) return;
    setGettingEurc(true);
    setFormError(null);
    try {
      if (!extensionWallet.hasEurcTrustline) {
        await addEurcTrustlineWithExtension({
          publicKey: extensionWallet.publicKey,
          eurcIssuer: status.wallet.eurcIssuerPublic,
          passphrase: status.wallet.passphrase,
        });
      }
      const res = await fetch('/api/eurc/faucet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: extensionWallet.publicKey }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to mint Testnet EURC');
      }
      const updated = await fetchExtensionWalletState({
        publicKey: extensionWallet.publicKey,
        cngnCode: status.wallet.assetCode,
        cngnIssuer: status.wallet.issuerPublic,
        eurcIssuer: status.wallet.eurcIssuerPublic,
      });
      setExtensionWallet(updated);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to fund Testnet EURC');
    } finally {
      setGettingEurc(false);
    }
  };

  const handleFundPasskey = async () => {
    if (!passkeyAccount || !status) return;
    // In local judge Demo Mode (CNGN_DEMO_MODE=true), allow 1-click demo cNGN funding via /api/passkey/fund
    if (status.wallet.demoAsset && (!extensionWallet || Number(extensionWallet.cngnBalance) <= 0)) {
      setFundingPasskey(true);
      setFormError(null);
      try {
        const res = await fetch('/api/passkey/fund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contractId: passkeyAccount.contractId, amount: 2500 }),
        });
        const data = (await res.json()) as { ok?: boolean; balance?: string; error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || 'Demo funding failed');
        setPasskeyAccount((prev) => (prev ? { ...prev, balance: data.balance ?? prev.balance } : prev));
        void fetchStatus().then(setStatus).catch(() => undefined);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Failed to fund demo Passkey wallet');
      } finally {
        setFundingPasskey(false);
      }
      return;
    }

    if (!extensionWallet) return;
    const available = Number(extensionWallet.cngnBalance);
    const bridgeAmt = Math.min(1000, available);
    if (bridgeAmt <= 0) {
      setFormError('Claim official cNGN to your Freighter wallet at cngn.co/faucet first, then click Bridge → Passkey.');
      return;
    }
    setFundingPasskey(true);
    setFormError(null);
    try {
      await bridgeExtensionWalletToPasskey({
        fromPublicKey: extensionWallet.publicKey,
        passkeyContractId: passkeyAccount.contractId,
        sacContractId: status.wallet.sacContractId,
        amountCngn: bridgeAmt,
        rpcUrl: status.wallet.rpcUrl,
        passphrase: status.wallet.passphrase,
      });
      const [newPasskeyBal, updatedExt] = await Promise.all([
        fetchPasskeyBalance(passkeyAccount.contractId),
        fetchExtensionWalletState({
          publicKey: extensionWallet.publicKey,
          cngnCode: status.wallet.assetCode,
          cngnIssuer: status.wallet.issuerPublic,
          eurcIssuer: status.wallet.eurcIssuerPublic,
        }),
      ]);
      setPasskeyAccount((prev) => (prev ? { ...prev, balance: newPasskeyBal } : prev));
      setExtensionWallet(updatedExt);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to bridge cNGN to Passkey Smart Account');
    } finally {
      setFundingPasskey(false);
    }
  };

  const handleDelegateAgent = async (limitCngn: number) => {
    if (!status || !passkeyAccount) return;
    setDelegating(true);
    setFormError(null);
    try {
      const res = await delegateAgentOnPasskeyWallet({
        wallet: status.wallet,
        limitCngn,
        escrowContractId: status.escrow?.contractId,
      });
      const updated = await registerAgentDelegationApi({
        smartAccountId: passkeyAccount.contractId,
        contextRuleId: res.contextRuleId,
        escrowContextRuleId: res.escrowContextRuleId,
        onChainLimitCngn: limitCngn,
        txHash: res.txHash,
      });
      setPolicy(updated);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'On-chain delegation failed');
    } finally {
      setDelegating(false);
    }
  };

  const handleTopUp = async () => {
    setToppingUp(true);
    setFormError(null);
    try {
      const res = await topUpWallet();
      setStatus((prev) => (prev ? { ...prev, wallet: res.wallet } : prev));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to mint test cNGN');
    } finally {
      setToppingUp(false);
    }
  };

  const handleVerifyMeter = async () => {
    setVerifying(true);
    setFormError(null);
    try {
      const res = await verifyMeterApi(
        selectedServiceId,
        target,
        selectedVariationCode || undefined,
      );
      setVerification(res);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setVerifying(false);
    }
  };

  const updateStep = (id: ProtocolStep['id'], patch: Partial<ProtocolStep>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) {
      setFormError('Still initializing Stellar Testnet state. Please wait a moment.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setChallenge(null);
    setSteps(DEFAULT_STEPS.map((s) => ({ ...s, state: 'idle' })));

    const numericAmount = Number(amount);

    try {
      // 1. Request HTTP 402 Payment Required challenge
      setSubmitLabel('Requesting HTTP 402 challenge…');
      updateStep('challenge', {
        state: 'active',
        subtitle: `POST /api/vend/${kind} (awaiting 402 Payment Required)…`,
      });
      const ch = await requestX402Challenge(kind, {
        serviceId: selectedServiceId,
        target: target.trim(),
        amount: numericAmount,
        paymentAsset,
        phone: kind !== 'airtime' && kind !== 'data' ? phone.trim() : undefined,
        customerName: verification?.valid ? verification.customerName : undefined,
        variationCode: selectedVariationCode || undefined,
        variationName: selectedVariationName || undefined,
        extra: kind === 'insurance' ? extra : undefined,
      });
      setChallenge(ch.requirements);
      updateStep('challenge', {
        state: 'done',
        subtitle: `402 received · ${ch.requirements.amount} ${ch.requirements.assetCode} · valid until ledger ${ch.requirements.validUntilLedger}`,
      });

      // 2. Client-side signature (no secret leaves browser!)
      //    - CNGN: standalone SorobanAuthorizationEntry
      //    - EURC: atomic SDEX pathPaymentStrictReceive (EURC -> exact CNGN, fee-bumped!)
      const isAtomicSwap = ch.requirements.scheme === 'sdex-path-payment';
      setSubmitLabel(
        isAtomicSwap ? 'Signing atomic EURC → cNGN swap…' : 'Signing Soroban auth entry…',
      );
      updateStep('sign', {
        state: 'active',
        subtitle: isAtomicSwap
          ? `Signing SDEX pathPaymentStrictReceive (max €${ch.requirements.sendMax} → exact ₦${ch.requirements.amountNgn} cNGN)…`
          : 'Simulating & signing cNGN SAC transfer(from, to, amount)…',
      });

      if (isAtomicSwap && !extensionWallet) {
        throw new Error('Connect Freighter / Varial wallet (top-right Wallet button) to sign atomic EURC → cNGN swaps.');
      }
      if (!isAtomicSwap && !passkeyAccount && !extensionWallet) {
        throw new Error('Sign in with Passkey or connect Freighter / Varial wallet first (top-right header).');
      }

      const proof = isAtomicSwap
        ? await signAtomicPathPaymentWithExtension({
            requirements: ch.requirements,
            publicKey: extensionWallet!.publicKey,
            passphrase: status.wallet.passphrase,
          }).then((r) => ({
            scheme: 'sdex-path-payment' as const,
            innerTxXdr: r.innerTxXdr,
            signerPublicKey: r.signerPublicKey,
          }))
        : passkeyAccount
          ? await signX402AuthEntryWithPasskey({
              wallet: status.wallet,
              contractId: passkeyAccount.contractId,
              requirements: ch.requirements,
            }).then((r) => ({
              scheme: 'soroban-auth-entry' as const,
              authEntryXdr: r.authEntryXdr,
              signerPublicKey: r.signerPublicKey,
            }))
          : await signX402AuthEntryWithExtension({
              requirements: ch.requirements,
              publicKey: extensionWallet!.publicKey,
              rpcUrl: status.wallet.rpcUrl,
              passphrase: status.wallet.passphrase,
            }).then((r) => ({
              scheme: 'soroban-auth-entry' as const,
              authEntryXdr: r.authEntryXdr,
              signerPublicKey: r.signerPublicKey,
            }));

      updateStep('sign', {
        state: 'done',
        subtitle: `Signed by ${proof.signerPublicKey.slice(0, 6)}…${proof.signerPublicKey.slice(-4)} (${proof.scheme})`,
      });

      // 3. Submit X-PAYMENT header to settle on Stellar Testnet & vend utility
      setSubmitLabel(
        isAtomicSwap ? 'Executing atomic SDEX swap on Stellar…' : 'Settling cNGN on Stellar Testnet…',
      );
      updateStep('settle', {
        state: 'active',
        subtitle: isAtomicSwap
          ? 'Fee-bump sponsoring atomic EURC → exact cNGN SDEX swap…'
          : 'Facilitator sponsoring fee & broadcasting on-chain…',
      });
      updateStep('vend', {
        state: 'active',
        subtitle: 'Waiting for on-chain finality before vending…',
      });

      const settled = await submitX402Payment(
        kind,
        {
          serviceId: selectedServiceId,
          target: target.trim(),
          amount: numericAmount,
          paymentAsset,
          phone: kind !== 'airtime' && kind !== 'data' ? phone.trim() : undefined,
          customerName: verification?.valid ? verification.customerName : undefined,
          variationCode: selectedVariationCode || undefined,
          variationName: selectedVariationName || undefined,
          extra: kind === 'insurance' ? extra : undefined,
          receiptRef: ch.requirements.receiptRef,
        },
        proof,
      );

      const rec = settled.receipt;
      updateStep('settle', {
        state: 'done',
        subtitle: `Confirmed ${rec.paidAmount ?? rec.amountCngn} ${rec.paymentAsset ?? 'CNGN'} on Stellar Testnet`,
        meta: `${rec.txHash.slice(0, 6)}…${rec.txHash.slice(-4)}`,
        href: rec.explorerUrl,
      });

      if (rec.status === 'refunded') {
        updateStep('vend', {
          state: 'refunded',
          subtitle: `Utility failed — ${rec.paymentAsset ?? 'CNGN'} auto-refunded on-chain`,
          meta: rec.refundTxHash ? `Refund ${rec.refundTxHash.slice(0, 6)}…` : undefined,
          href: rec.refundExplorerUrl,
        });
      } else if (rec.status === 'failed') {
        updateStep('vend', {
          state: 'error',
          subtitle: rec.providerMessage || 'Utility delivery failed — buyer can reclaim via MeterEscrow after expiry.',
        });
      } else {
        updateStep('vend', {
          state: 'done',
          subtitle: rec.token ? `Issued code ${rec.token}` : rec.providerMessage,
        });
      }

      setActiveReceipt(rec);
      setReceipts((prev) => [rec, ...prev.filter((r) => r.requestId !== rec.requestId)]);

      // Refresh balances & agent budget gauge silently
      void fetchStatus().then(setStatus).catch(() => undefined);
      if (extensionWallet) {
        void fetchExtensionWalletState({
          publicKey: extensionWallet.publicKey,
          cngnCode: status.wallet.assetCode,
          cngnIssuer: status.wallet.issuerPublic,
          eurcIssuer: status.wallet.eurcIssuerPublic,
        })
          .then(setExtensionWallet)
          .catch(() => undefined);
      }
      if (passkeyAccount) {
        void fetchPasskeyBalance(passkeyAccount.contractId)
          .then((bal) => setPasskeyAccount((prev) => (prev ? { ...prev, balance: bal } : prev)))
          .catch(() => undefined);
      }
      void fetchAgentState()
        .then((a) => {
          setPolicy(a.policy);
        })
        .catch(() => undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transaction failed';
      setFormError(msg);
      setSteps((prev) =>
        prev.map((s) => (s.state === 'active' ? { ...s, state: 'error', subtitle: msg } : s)),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (view === 'landing') {
    return <LandingPage status={status} onOpenApp={openAppTab} />;
  }

  const TAB_META: Record<AppTab, { title: string; subtitle: string }> = {
    pay: {
      title: 'Pay Local Naira Bills',
      subtitle:
        'Pay Nigerian power, airtime, data, cable TV, exam PINs, or motor insurance in cNGN or EURC — protected by Soroban MeterEscrow.',
    },
    agent: {
      title: 'AI Agents & Spending Guardrails',
      subtitle:
        'Connect Claude, ChatGPT, or Cursor via Remote MCP (/mcp), enforce 24h caps on-chain with your Passkey, and audit every agent call.',
    },
    receipts: {
      title: 'Settlement Ledger & Receipts',
      subtitle:
        'Inspect every live Stellar Testnet escrow lock, settlement proof, and automatic on-chain refund.',
    },
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-20 text-[var(--ink)] md:pb-0">
      <Header
        status={status}
        loading={loading}
        toppingUp={toppingUp}
        fundingPasskey={fundingPasskey}
        addingTrustline={addingTrustline}
        gettingEurc={gettingEurc}
        activeTab={activeTab}
        receiptCount={receipts.length}
        passkeyAccount={passkeyAccount}
        extensionWallet={extensionWallet}
        extensionBusy={extensionBusy}
        passkeyBusy={passkeyBusy}
        hasExistingPasskey={hasExistingPasskey}
        onTabChange={openAppTab}
        onGoHome={goHome}
        onCreatePasskey={handleCreatePasskey}
        onDisconnectPasskey={handleDisconnectPasskey}
        onConnectExtension={() => void handleConnectExtension()}
        onDisconnectExtension={handleDisconnectExtension}
        onAddTrustline={() => void handleAddTrustline()}
        onGetTestnetEurc={() => void handleGetTestnetEurc()}
        onFundPasskey={() => void handleFundPasskey()}
        onTopUp={handleTopUp}
        onRefresh={loadAll}
      />

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        {/* Focused Page Heading for Active Tab */}
        <section className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl leading-tight tracking-tight text-[var(--ink)] sm:text-4xl">
              {TAB_META[activeTab].title}
            </h1>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              {TAB_META[activeTab].subtitle}
            </p>
          </div>
        </section>

        {/* Tab 1: Pay Bills */}
        {activeTab === 'pay' && (
          <div className="grid gap-6 md:grid-cols-12">
            <div className="md:col-span-7">
              <VendingForm
                kind={kind}
                onKindChange={handleKindChange}
                services={services}
                selectedServiceId={selectedServiceId}
                onServiceChange={(id) => {
                  setSelectedServiceId(id);
                  setVerification(null);
                  const svc = services.find((s) => s.id === id);
                  if (svc) setTarget(svc.sandboxTestId);
                }}
                variations={variations}
                variationsLoading={variationsLoading}
                selectedVariationCode={selectedVariationCode}
                onVariationChange={(v) => {
                  setSelectedVariationCode(v.variationCode);
                  setSelectedVariationName(v.name);
                  if (v.amount > 0) setAmount(String(Math.round(v.amount)));
                }}
                target={target}
                onTargetChange={(v) => {
                  setTarget(v);
                  setVerification(null);
                }}
                phone={phone}
                onPhoneChange={setPhone}
                extra={extra}
                onExtraChange={(patch) => setExtra((prev) => ({ ...prev, ...patch }))}
                amount={amount}
                onAmountChange={setAmount}
                paymentAsset={paymentAsset}
                onPaymentAssetChange={setPaymentAsset}
                fx={status?.fx}
                eurcBalance={extensionWallet?.eurcBalance}
                verification={verification}
                verifying={verifying}
                onVerifyMeter={handleVerifyMeter}
                submitting={submitting}
                submitLabel={submitLabel}
                formError={formError}
                onSubmit={handleSubmit}
              />
            </div>

            <div className="space-y-6 md:col-span-5">
              <ReceiptCard receipt={activeReceipt} />
              <ProtocolTrace steps={steps} challenge={challenge} />
            </div>
          </div>
        )}

        {/* Tab 2: AI Agents (MCP + Policy Firewall + Passkey Delegation) */}
        {activeTab === 'agent' && (
          <AgentControlPanel
            status={status}
            policy={policy}
            passkeyAccount={passkeyAccount}
            delegating={delegating}
            onDelegateAgent={(limit) => void handleDelegateAgent(limit)}
            onUpdatePolicy={setPolicy}
            onNewReceipt={(rec) => {
              setActiveReceipt(rec);
              setReceipts((prev) => [rec, ...prev.filter((r) => r.requestId !== rec.requestId)]);
              void fetchStatus().then(setStatus).catch(() => undefined);
              if (passkeyAccount) {
                void fetchPasskeyBalance(passkeyAccount.contractId)
                  .then((bal) => setPasskeyAccount((prev) => (prev ? { ...prev, balance: bal } : prev)))
                  .catch(() => undefined);
              }
            }}
          />
        )}

        {/* Tab 3: Receipts & Settlement Ledger */}
        {activeTab === 'receipts' && (
          <div className="grid gap-6 md:grid-cols-12">
            <div className="md:col-span-8 [&>section]:mt-0">
              <HistoryList
                receipts={receipts}
                loading={loading}
                onSelect={(r) => setActiveReceipt(r)}
              />
            </div>
            <div className="md:col-span-4">
              <div className="sticky top-24">
                <ReceiptCard receipt={activeReceipt} />
              </div>
            </div>
          </div>
        )}

        {/* Compact Transparent Testnet Footer */}
        <footer className="mt-10 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)]/60 p-4 text-xs leading-relaxed text-[var(--ink-muted)] sm:p-5">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--emerald)]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-medium text-[var(--ink)]">Honest Testnet Disclosure</p>
              <p>
                Settlement runs live on <strong>Stellar Testnet</strong> using{' '}
                {status && !status.wallet.demoAsset ? (
                  <>
                    the <strong>official cNGN</strong> Soroban SAC{' '}
                  </>
                ) : (
                  <>a real Soroban Stellar Asset Contract (SAC) </>
                )}
                {status && (
                  <a
                    href={status.wallet.contractExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tech inline-flex items-center gap-0.5 text-[var(--emerald)] hover:underline"
                  >
                    {status.wallet.sacContractId.slice(0, 8)}…{status.wallet.sacContractId.slice(-6)}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
                . {status?.vtpass.note ?? 'Utility vending connects directly to live VTpass Sandbox with automatic MeterEscrow on-chain refunds on failure.'}
              </p>
            </div>
          </div>
        </footer>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-3">
          {(
            [
              { id: 'pay', label: 'Pay Bills', icon: Zap },
              { id: 'agent', label: 'AI Agents', icon: Bot },
              { id: 'receipts', label: 'Receipts', icon: ReceiptText },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openAppTab(item.id)}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                  active ? 'text-[var(--emerald)]' : 'text-[var(--ink-subtle)]'
                }`}
              >
                <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

