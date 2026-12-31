import cors from 'cors';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config } from './config.js';
import { createMeter402McpServer } from './mcp.js';
import {
  OFFICIAL_EURC_TESTNET_ISSUER,
  amountToStroops,
  fundPasskeySmartAccount,
  getActiveCngnConfig,
  getLatestLedger,
  getPublicWalletSnapshot,
  getSacCngnBalance,
  getSdexOrderbookSummary,
  getTestnetState,
  inspectAuthEntryKind,
  lockMeterEscrowX402,
  mintTestnetEurcToAddress,
  refundAtomicCngnToEurc,
  refundCngnOnFailure,
  refundMeterEscrow,
  relayHostFunction,
  settleAtomicPathPayment,
  settleMeterEscrow,
  settleX402AuthEntry,
  topUpDemoBuyer,
} from './stellar.js';
import { getEurNgnRate, ngnToEurc } from './fx.js';
import { findReceiptByRequestId, loadReceipts, saveReceipt } from './store.js';
import {
  appendAuditEntry,
  clearAgentDelegation,
  evaluateAgentPolicy,
  getPublicPolicySnapshot,
  isAuthEntryReplayed,
  markAuthEntryConsumed,
  setAgentDelegation,
  updateAgentPolicy,
} from './policy.js';
import { executeAgentX402Purchase } from './agent.js';
import { SERVICE_CATALOG, type PaymentAsset, type ReceiptRecord, type VendKind, type X402PaymentRequirements } from './types.js';
import { checkVtpassStatus, fetchServiceVariations, generateVtpassRequestId, vendUtility, verifyMeter } from './vtpass.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Machine-readable x402 discovery manifest for AI agents & IoT clients
app.get('/.well-known/x402.json', async (_req, res) => {
  try {
    const state = await getTestnetState();
    const activeCngn = getActiveCngnConfig(state);
    res.json({
      x402Version: 1,
      name: 'Meter402',
      description:
        'Refund-safe diaspora-to-meter Nigerian bills & utility clearing rail on Stellar using cNGN, atomic SDEX EURC→cNGN, Soroban MeterEscrow, and Passkey Smart Accounts.',
      network: config.stellar.network === 'mainnet' ? 'stellar:pubnet' : 'stellar:testnet',
      scheme: 'exact',
      asset: {
        code: activeCngn.assetCode,
        issuer: activeCngn.issuerPublic,
        contractId: activeCngn.sacContractId,
        officialTestnetIssuer: config.stellar.officialTestnetIssuer,
        officialMainnetIssuer: config.stellar.officialMainnetIssuer,
        demoAsset: activeCngn.demoAsset,
      },
      payTo: state.merchantPublic,
      escrowContract: {
        contractId: config.stellar.meterEscrowContractId,
        network: config.stellar.network === 'mainnet' ? 'stellar:pubnet' : 'stellar:testnet',
        methods: ['lock', 'settle', 'refund_by_merchant', 'claim_expired_refund', 'get_order'],
        wasmHash: 'adf10850bb9ca85bcaa04db13aea409b7926c88b29580d1a6de4eadc8f4cd547',
      },
      bazaarMetadata: {
        discoverable: true,
        category: 'utilities-nigeria',
        paymentScheme: 'exact',
        network: config.stellar.network === 'mainnet' ? 'stellar:pubnet' : 'stellar:testnet',
        mcpCommand: 'npm run mcp',
        policyProtected: true,
      },
      mcp: {
        transport: ['streamable-http', 'stdio'],
        remoteUrl: '/mcp',
        command: 'npx',
        args: ['tsx', 'server/mcp.ts'],
        tools: ['list_utilities', 'get_service_plans', 'get_agent_policy', 'verify_meter', 'vend_electricity', 'vend_airtime', 'vend_bill', 'get_recent_receipts'],
      },
      endpoints: [
        {
          method: 'GET',
          path: '/api/services/:serviceId/variations',
          paymentRequired: false,
        },
        {
          method: 'POST',
          path: '/api/verify-meter',
          paymentRequired: false,
          body: { serviceId: 'string', meterNumber: 'string', variationCode: 'string (optional)' },
        },
        {
          method: 'POST',
          path: '/api/vend/electricity',
          paymentRequired: true,
          body: { serviceId: 'string', target: 'string (meter number)', amount: 'number (cNGN)', phone: 'string (optional)' },
        },
        {
          method: 'POST',
          path: '/api/vend/airtime',
          paymentRequired: true,
          body: { serviceId: 'string', target: 'string (phone number)', amount: 'number (cNGN)' },
        },
        {
          method: 'POST',
          path: '/api/vend/data',
          paymentRequired: true,
          body: { serviceId: 'string', target: 'string (phone number)', variationCode: 'string', amount: 'number (cNGN)' },
        },
        {
          method: 'POST',
          path: '/api/vend/tv',
          paymentRequired: true,
          body: { serviceId: 'string', target: 'string (smartcard/IUC)', variationCode: 'string', amount: 'number (cNGN)', phone: 'string' },
        },
        {
          method: 'POST',
          path: '/api/vend/education',
          paymentRequired: true,
          body: { serviceId: 'string', target: 'string (phone or JAMB profile ID)', variationCode: 'string', amount: 'number (cNGN)' },
        },
        {
          method: 'POST',
          path: '/api/vend/insurance',
          paymentRequired: true,
          body: { serviceId: 'ui-insure', target: 'string (plate number)', variationCode: 'string', amount: 'number (cNGN)' },
        },
      ],
      services: SERVICE_CATALOG,
      refundPolicy:
        'Automatic on-chain cNGN refund if utility delivery fails or does not return delivered status after settlement.',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to build x402 manifest' });
  }
});

// Health & runtime config
app.get('/api/status', async (_req, res) => {
  try {
    const [wallet, vtpass, latestLedger, fx, sdex] = await Promise.all([
      getPublicWalletSnapshot(),
      checkVtpassStatus(),
      getLatestLedger().catch(() => 0),
      getEurNgnRate(),
      getSdexOrderbookSummary().catch(() => ({ bids: [], asks: [] })),
    ]);
    res.json({
      ok: true,
      latestLedger,
      wallet,
      vtpass,
      fx,
      sdex,
      escrow: {
        contractId: config.stellar.meterEscrowContractId,
        wasmHash: 'adf10850bb9ca85bcaa04db13aea409b7926c88b29580d1a6de4eadc8f4cd547',
        explorerUrl: `https://lab.stellar.org/r/testnet/contract/${config.stellar.meterEscrowContractId}`,
      },
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to initialize testnet state',
    });
  }
});

app.get('/api/services', (_req, res) => {
  res.json({ services: SERVICE_CATALOG });
});

app.get('/api/services/:serviceId/variations', async (req, res) => {
  const { serviceId } = req.params;
  const service = SERVICE_CATALOG.find((s) => s.id === serviceId);
  if (!service) {
    res.status(404).json({ error: `Unsupported serviceId: ${serviceId}` });
    return;
  }
  try {
    const variations = await fetchServiceVariations(serviceId);
    res.json({ serviceId, variations });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to fetch VTpass variations',
      variations: [],
    });
  }
});

app.get('/api/receipts', (_req, res) => {
  res.json({ receipts: loadReceipts() });
});

// Agent Policy Firewall & Protocol 27 Delegation
app.get('/api/agent/policy', (_req, res) => {
  res.json({
    policy: getPublicPolicySnapshot(),
  });
});

const policyUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  maxPerCallCngn: z.coerce.number().min(0).max(500000).optional(),
  dailyCapCngn: z.coerce.number().min(0).max(2000000).optional(),
  maxRequestsPerMinute: z.coerce.number().int().min(1).max(60).optional(),
  allowedServices: z.array(z.string()).optional(),
  allowedTargets: z.array(z.string()).optional(),
});

app.put('/api/agent/policy', (req, res) => {
  const parsed = policyUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid policy update', details: parsed.error.flatten() });
    return;
  }
  const updated = updateAgentPolicy(parsed.data);
  res.json({ ok: true, policy: updated });
});

const policyTestSchema = z.object({
  serviceId: z.string().default('ikeja-electric'),
  target: z.string().default('1111111111111'),
  amountCngn: z.coerce.number().positive(),
});

app.post('/api/agent/policy-test', (req, res) => {
  const parsed = policyTestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid policy test payload' });
    return;
  }
  const evaluation = evaluateAgentPolicy({
    serviceId: parsed.data.serviceId,
    target: parsed.data.target,
    amountCngn: parsed.data.amountCngn,
    consumeRateSlot: false,
  });
  appendAuditEntry({
    actor: 'agent-policy-test',
    action: 'policy_dry_run',
    serviceId: parsed.data.serviceId,
    target: parsed.data.target,
    amountCngn: parsed.data.amountCngn,
    decision: evaluation.code,
    reason: evaluation.reason,
  });
  res.status(evaluation.allowed ? 200 : 403).json({
    ...evaluation,
    policy: getPublicPolicySnapshot(),
  });
});

const agentTestVendSchema = z.object({
  kind: z.enum(['electricity', 'airtime', 'data', 'tv', 'education', 'insurance']).default('airtime'),
  serviceId: z.string().default('mtn'),
  target: z.string().min(5).default('08011111111'),
  amountCngn: z.coerce.number().positive(),
});

app.post('/api/agent/test-vend', async (req, res) => {
  const parsed = agentTestVendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid test vend payload', details: parsed.error.flatten() });
    return;
  }
  try {
    const result = await executeAgentX402Purchase({
      actor: 'agent-policy-test',
      kind: parsed.data.kind,
      serviceId: parsed.data.serviceId,
      target: parsed.data.target,
      amountCngn: parsed.data.amountCngn,
    });
    res.status(result.allowed ? (result.httpStatus ?? 200) : 403).json({
      ...result,
      policy: getPublicPolicySnapshot(),
    });
  } catch (err) {
    res.status(400).json({
      allowed: false,
      error: err instanceof Error ? err.message : 'Agent test purchase failed',
      policy: getPublicPolicySnapshot(),
    });
  }
});

const delegationSchema = z.object({
  smartAccountId: z.string().startsWith('C').length(56),
  contextRuleId: z.coerce.number().int().min(0),
  escrowContextRuleId: z.coerce.number().int().min(0).optional(),
  onChainLimitCngn: z.coerce.number().positive(),
  txHash: z.string().optional(),
});

app.post('/api/agent/delegate', async (req, res) => {
  const parsed = delegationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid delegation payload', details: parsed.error.flatten() });
    return;
  }
  const state = await getTestnetState();
  const policy = setAgentDelegation({
    smartAccountId: parsed.data.smartAccountId,
    contextRuleId: parsed.data.contextRuleId,
    escrowContextRuleId: parsed.data.escrowContextRuleId,
    onChainLimitCngn: parsed.data.onChainLimitCngn,
    policyContractId: 'CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5',
    agentPublicKey: state.agentPublic ?? '',
    txHash: parsed.data.txHash,
    delegatedAt: new Date().toISOString(),
  });
  res.json({ ok: true, policy });
});

app.delete('/api/agent/delegate', (_req, res) => {
  res.json({ ok: true, policy: clearAgentDelegation() });
});

// Sliding-window IP rate limiter for gas-sponsored /api/relayer (prevents XLM Sybil drain)
const relayerRateMap = new Map<string, number[]>();
const RELAYER_WINDOW_MS = 10 * 60 * 1000;
const RELAYER_MAX_PER_WINDOW = 12;

function isRelayerRateLimited(ip: string): boolean {
  const now = Date.now();
  const prev = (relayerRateMap.get(ip) ?? []).filter((ts) => now - ts < RELAYER_WINDOW_MS);
  if (prev.length >= RELAYER_MAX_PER_WINDOW) {
    relayerRateMap.set(ip, prev);
    return true;
  }
  prev.push(now);
  relayerRateMap.set(ip, prev);
  return false;
}

app.post('/api/wallet/topup', async (_req, res) => {
  if (!config.stellar.demoMode) {
    res.status(403).json({
      ok: false,
      error: 'Minting is disabled in official cNGN mode. Claim official test cNGN at https://cngn.co/faucet.',
    });
    return;
  }
  try {
    const txHash = await topUpDemoBuyer(25000);
    const wallet = await getPublicWalletSnapshot();
    res.json({ ok: true, txHash, wallet });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Top-up failed',
    });
  }
});

// Self-hosted relayer proxy for smart-account-kit Passkey Smart Accounts (gasless deploy & ops)
app.post('/api/relayer', async (req, res) => {
  const clientIp = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'unknown')
    .split(',')[0]
    .trim();
  if (isRelayerRateLimited(clientIp)) {
    res.status(429).json({
      success: false,
      error: 'Relayer rate limit exceeded. Please wait a few minutes before deploying or updating another Passkey wallet.',
    });
    return;
  }
  const { func, auth } = (req.body ?? {}) as { func?: string; auth?: string[] };
  if (!func || typeof func !== 'string') {
    res.status(400).json({ success: false, error: 'Missing base64 HostFunction "func"' });
    return;
  }
  const result = await relayHostFunction({
    func,
    auth: Array.isArray(auth) ? auth : [],
  });
  res.status(result.success ? 200 : 400).json(result);
});

app.post('/api/eurc/faucet', async (req, res) => {
  const clientIp = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'unknown')
    .split(',')[0]
    .trim();
  if (isRelayerRateLimited(clientIp)) {
    res.status(429).json({ ok: false, error: 'Rate limit exceeded. Please wait a few minutes.' });
    return;
  }
  const address = String((req.body as { address?: string })?.address ?? '').trim();
  if (!address.startsWith('G') || address.length !== 56) {
    res.status(400).json({ ok: false, error: 'Provide a valid 56-character Stellar G… wallet address.' });
    return;
  }
  try {
    const result = await mintTestnetEurcToAddress(address, 50);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to send Testnet EURC (add EURC trustline first).',
    });
  }
});

app.get('/api/passkey/balance/:contractId', async (req, res) => {
  const { contractId } = req.params;
  if (!contractId || !contractId.startsWith('C')) {
    res.status(400).json({ error: 'Invalid smart account contract ID' });
    return;
  }
  const balance = await getSacCngnBalance(contractId);
  res.json({ contractId, balance });
});

app.post('/api/passkey/fund', async (req, res) => {
  if (!config.stellar.demoMode) {
    res.status(403).json({
      ok: false,
      error:
        'Server-side Passkey funding is disabled in official cNGN mode. Bridge client-side from your own G-wallet or fund directly via any Stellar wallet.',
    });
    return;
  }
  const { contractId, amount } = (req.body ?? {}) as { contractId?: string; amount?: number };
  if (!contractId) {
    res.status(400).json({ error: 'Missing contractId' });
    return;
  }
  try {
    const funded = await fundPasskeySmartAccount(contractId, Number(amount) || 1500);
    res.json({ ok: true, ...funded });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to fund Passkey Smart Account',
    });
  }
});

const verifySchema = z.object({
  serviceId: z.string().min(1),
  meterNumber: z.string().min(6),
  variationCode: z.string().optional(),
});

app.post('/api/verify-meter', async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid verification request', details: parsed.error.flatten() });
    return;
  }
  const service = SERVICE_CATALOG.find(
    (s) =>
      s.id === parsed.data.serviceId &&
      (s.kind === 'electricity' || s.kind === 'tv' || s.id === 'jamb'),
  );
  if (!service) {
    res.status(404).json({ error: 'Verification is supported for electricity meters, TV smartcards, and JAMB Profile IDs' });
    return;
  }

  const result = await verifyMeter(service, parsed.data.meterNumber, parsed.data.variationCode);
  res.json(result);
});

const vendSchema = z.object({
  serviceId: z.string().min(1),
  target: z.string().min(5),
  amount: z.coerce.number().positive(),
  paymentAsset: z.enum(['CNGN', 'EURC']).optional().default('CNGN'),
  phone: z.string().optional(),
  customerName: z.string().optional(),
  variationCode: z.string().optional(),
  variationName: z.string().optional(),
  extra: z
    .object({
      insuredName: z.string().optional(),
      vehicleMake: z.string().optional(),
      vehicleModel: z.string().optional(),
      vehicleColor: z.string().optional(),
      chassisNumber: z.string().optional(),
      email: z.string().optional(),
    })
    .optional(),
  receiptRef: z.string().optional(),
});

function buildPaymentHeader(req: express.Request): {
  authEntryXdr?: string;
  innerTxXdr?: string;
  scheme?: string;
  receiptRef?: string;
} {
  const raw = req.header('X-PAYMENT') ?? req.header('PAYMENT-SIGNATURE');
  if (!raw) return {};
  try {
    return JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as {
      authEntryXdr?: string;
      innerTxXdr?: string;
      scheme?: string;
      receiptRef?: string;
    };
  } catch {
    try {
      return JSON.parse(raw) as {
        authEntryXdr?: string;
        innerTxXdr?: string;
        scheme?: string;
        receiptRef?: string;
      };
    } catch {
      return {};
    }
  }
}

const inFlightReplayKeys = new Set<string>();

async function handleVendWithX402(req: express.Request, res: express.Response, kind: VendKind) {
  const parsed = vendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid vending request', details: parsed.error.flatten() });
    return;
  }

  const { serviceId, target, amount, paymentAsset, phone, customerName, variationCode, variationName, extra } = parsed.data;
  const asset: PaymentAsset = paymentAsset === 'EURC' ? 'EURC' : 'CNGN';
  const service = SERVICE_CATALOG.find((s) => s.id === serviceId && s.kind === kind);
  if (!service) {
    res.status(404).json({ error: `Unsupported ${kind} service: ${serviceId}` });
    return;
  }
  if (amount < service.minAmount || amount > service.maxAmount) {
    res.status(400).json({
      error: `Amount must be between ₦${service.minAmount.toLocaleString()} and ₦${service.maxAmount.toLocaleString()}`,
    });
    return;
  }

  const payment = buildPaymentHeader(req);
  const fx = await getEurNgnRate();
  const isAtomicSwap = asset === 'EURC';
  const stateForQuote = isAtomicSwap ? await getTestnetState() : null;
  const effectiveRate =
    stateForQuote?.sdexRateEurNgn && stateForQuote.sdexRateEurNgn > 0
      ? Math.min(fx.rate, stateForQuote.sdexRateEurNgn)
      : fx.rate;
  const eurcEstimate = ngnToEurc(amount, effectiveRate);
  // 3% slippage bound (4 decimals, min €0.01 cushion) enforced atomically on Stellar L1 SDEX
  const sendMaxEurc = Math.max(Number(eurcEstimate) * 1.03, Number(eurcEstimate) + 0.01).toFixed(4);
  const chargeAmountDecimal = isAtomicSwap ? eurcEstimate : amount.toFixed(2);

  // Step 1: No payment proof header yet -> return genuine HTTP 402 Payment Required challenge!
  if (!payment.authEntryXdr && !payment.innerTxXdr) {
    const state = await getTestnetState();
    const activeCngn = getActiveCngnConfig(state);
    const latestLedger = await getLatestLedger();
    const receiptRef = generateVtpassRequestId();
    const amountStroops = amountToStroops(chargeAmountDecimal);

    const requirements: X402PaymentRequirements = {
      x402Version: 1,
      scheme: isAtomicSwap ? 'sdex-path-payment' : 'exact',
      settlementMode: isAtomicSwap ? 'sdex-path-payment' : 'soroban-auth-entry',
      network: config.stellar.network === 'mainnet' ? 'stellar:pubnet' : 'stellar:testnet',
      asset: isAtomicSwap ? state.eurcSacContractId ?? '' : activeCngn.sacContractId,
      maxAmountRequired: amountStroops.toString(),
      assetCode: asset,
      assetIssuer: isAtomicSwap ? state.eurcIssuerPublic ?? '' : activeCngn.issuerPublic,
      assetContractId: isAtomicSwap ? state.eurcSacContractId ?? '' : activeCngn.sacContractId,
      destAssetCode: isAtomicSwap ? state.assetCode : undefined,
      destAssetIssuer: isAtomicSwap ? state.issuerPublic : undefined,
      sendMax: isAtomicSwap ? sendMaxEurc : undefined,
      payTo: state.merchantPublic,
      escrowContractId: isAtomicSwap ? undefined : config.stellar.meterEscrowContractId,
      escrowTtlLedgers: isAtomicSwap ? undefined : 60,
      amount: chargeAmountDecimal,
      amountStroops: amountStroops.toString(),
      amountNgn: amount.toFixed(2),
      fxRateEurNgn: isAtomicSwap ? fx.rate : undefined,
      fxSource: isAtomicSwap ? fx.source : undefined,
      receiptRef,
      resource: `/api/vend/${kind}`,
      description: isAtomicSwap
        ? `${service.shortName}: Atomic SDEX swap EURC → exact ₦${amount.toLocaleString()} ${state.assetCode} (max €${sendMaxEurc})`
        : `${service.shortName} for ${target} (₦${amount.toLocaleString()} ${activeCngn.assetCode})`,
      maxTimeoutSeconds: 120,
      validUntilLedger: latestLedger + 24,
      officialCngnTestnetIssuer: config.stellar.officialTestnetIssuer,
      officialCngnMainnetIssuer: config.stellar.officialMainnetIssuer,
      officialEurcTestnetIssuer: OFFICIAL_EURC_TESTNET_ISSUER,
      demoAsset: isAtomicSwap ? true : activeCngn.demoAsset,
    };

    const encodedReq = Buffer.from(JSON.stringify(requirements)).toString('base64');
    res.setHeader('PAYMENT-REQUIRED', encodedReq);
    res.setHeader('X-PAYMENT-REQUIRED', encodedReq);
    res.status(402).json({
      error: 'Payment Required',
      message: isAtomicSwap
        ? `Sign an atomic pathPaymentStrictReceive swapping up to ${sendMaxEurc} EURC -> exact ${amount.toFixed(2)} ${state.assetCode}.`
        : `Sign a Soroban auth entry transferring ${requirements.amount} ${asset} to settle this request.`,
      accepts: [requirements],
    });
    return;
  }

  const requestId = payment.receiptRef || parsed.data.receiptRef || generateVtpassRequestId();
  const replayKey = payment.innerTxXdr ?? payment.authEntryXdr!;

  // Anti-replay firewall (in-flight TOCTOU lock + persisted SHA-256 cache)
  if (inFlightReplayKeys.has(replayKey) || isAuthEntryReplayed(replayKey)) {
    appendAuditEntry({
      actor: 'x402-gateway',
      action: `vend_${kind}`,
      serviceId,
      target: target.trim(),
      amountCngn: amount,
      decision: 'REPLAY_BLOCKED',
      reason: 'Duplicate or concurrent signed payment payload rejected before settlement.',
    });
    res.status(409).json({
      error: 'Replay blocked',
      message: 'This signed payment payload has already been consumed or is currently settling.',
    });
    return;
  }

  // Enforce strict asset-to-scheme matching before touching RPC/Horizon or idempotency cache
  if (isAtomicSwap && !payment.innerTxXdr) {
    res.status(402).json({
      error: 'Scheme mismatch',
      message: 'EURC settlement requires an sdex-path-payment innerTxXdr payload.',
    });
    return;
  }
  if (!isAtomicSwap && !payment.authEntryXdr) {
    res.status(402).json({
      error: 'Scheme mismatch',
      message: 'CNGN settlement requires a soroban-auth-entry authEntryXdr payload.',
    });
    return;
  }

  // Prevent duplicate request_id collisions without leaking prior receipt data to unauthenticated callers
  const existing = findReceiptByRequestId(requestId);
  if (existing) {
    res.status(409).json({
      error: 'Duplicate request_id',
      message: 'This receiptRef has already been processed. Request a fresh HTTP 402 challenge.',
    });
    return;
  }

  inFlightReplayKeys.add(replayKey);

  // Step 2: Lock in MeterEscrow (trustless BRIJ-style escrow) OR settle atomically on Stellar Testnet
  let settlement: { txHash: string; buyerAddress: string; explorerUrl: string };
  let actualPaidAmount = chargeAmountDecimal;
  const settlementScheme: 'soroban-auth-entry' | 'sdex-path-payment' =
    isAtomicSwap ? 'sdex-path-payment' : 'soroban-auth-entry';
  const isEscrowLock = !payment.innerTxXdr && Boolean(payment.authEntryXdr) && inspectAuthEntryKind(payment.authEntryXdr!) === 'escrow-lock';
  let escrowLockTxHash: string | undefined;
  let escrowLockExplorerUrl: string | undefined;
  let escrowReceiptHash: string | undefined;

  try {
    if (payment.innerTxXdr) {
      const swapRes = await settleAtomicPathPayment({
        innerTxXdr: payment.innerTxXdr,
        expectedDestAmount: amount.toFixed(2),
        expectedSendMax: sendMaxEurc,
      });
      settlement = swapRes;
      actualPaidAmount = swapRes.sourceAmountPaid;
    } else if (isEscrowLock) {
      const lockRes = await lockMeterEscrowX402({
        authEntryXdr: payment.authEntryXdr!,
        orderId: requestId,
        amountStroops: amountToStroops(chargeAmountDecimal),
        ttlLedgers: 60,
      });
      settlement = lockRes;
      escrowLockTxHash = lockRes.txHash;
      escrowLockExplorerUrl = lockRes.explorerUrl;
    } else {
      settlement = await settleX402AuthEntry({
        authEntryXdr: payment.authEntryXdr!,
        amountStroops: amountToStroops(chargeAmountDecimal),
        paymentAsset: asset,
      });
    }
    markAuthEntryConsumed(replayKey);
  } catch (err) {
    res.status(402).json({
      error: 'Payment verification or settlement failed',
      message: err instanceof Error ? err.message : 'Unable to settle payment on Stellar',
    });
    return;
  } finally {
    inFlightReplayKeys.delete(replayKey);
  }

  // Step 3: Call VTpass Sandbox (no simulator fallback)
  const vend = await vendUtility({
    requestId,
    kind,
    service,
    target: target.trim(),
    amount,
    phone,
    variationCode,
    extra,
  });

  // Step 4: Finalize Escrow OR auto-refund back to buyer on failure!
  let refundTxHash: string | undefined;
  let refundExplorerUrl: string | undefined;
  let status: ReceiptRecord['status'] = 'settled';

  if (isEscrowLock) {
    if (vend.success) {
      const receiptHashHex = crypto
        .createHash('sha256')
        .update(`${requestId}:${service.id}:${target.trim()}:${vend.token ?? ''}:${vend.units ?? ''}:${vend.providerCode}`)
        .digest('hex');
      let settledOk = false;
      for (let attempt = 0; attempt < 2 && !settledOk; attempt++) {
        try {
          const settled = await settleMeterEscrow({
            orderId: requestId,
            receiptHashHex,
          });
          settlement = {
            ...settlement,
            txHash: settled.settleTxHash,
            explorerUrl: settled.settleExplorerUrl,
          };
          escrowReceiptHash = settled.receiptHashHex;
          settledOk = true;
        } catch (err) {
          console.error(`[meter402] MeterEscrow.settle attempt ${attempt + 1} failed:`, err);
          if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (!settledOk) {
        console.error(`[meter402] CRITICAL: Utility delivered for ${requestId}, but MeterEscrow.settle failed after retry.`);
      }
    } else {
      try {
        const refund = await refundMeterEscrow({ orderId: requestId });
        refundTxHash = refund.refundTxHash;
        refundExplorerUrl = refund.refundExplorerUrl;
        status = 'refunded';
      } catch {
        status = 'failed';
      }
    }
  } else if (!vend.success) {
    try {
      const refund =
        settlementScheme === 'sdex-path-payment'
          ? await refundAtomicCngnToEurc({
              buyerAddress: settlement.buyerAddress,
              cngnAmount: amount.toFixed(2),
            })
          : await refundCngnOnFailure({
              buyerAddress: settlement.buyerAddress,
              amountDecimal: chargeAmountDecimal,
              paymentAsset: asset,
            });
      refundTxHash = refund.refundTxHash;
      refundExplorerUrl = refund.refundExplorerUrl;
      status = 'refunded';
    } catch {
      status = 'failed';
    }
  }

  const state = await getTestnetState();
  const record: ReceiptRecord = {
    id: crypto.randomUUID(),
    requestId,
    kind,
    serviceId: service.id,
    serviceName: service.name,
    variationCode,
    variationName,
    target: target.trim(),
    customerName,
    amountCngn: amount.toFixed(2),
    paymentAsset: asset,
    paidAmount: actualPaidAmount,
    settlementScheme,
    fxRateEurNgn: isAtomicSwap ? fx.rate : undefined,
    fxSource: isAtomicSwap ? fx.source : undefined,
    status,
    providerMode: vend.providerMode,
    providerCode: vend.providerCode,
    providerMessage: vend.providerMessage,
    token: vend.token,
    units: vend.units,
    buyerAddress: settlement.buyerAddress,
    merchantAddress: state.merchantPublic,
    txHash: settlement.txHash,
    refundTxHash,
    explorerUrl: settlement.explorerUrl,
    refundExplorerUrl,
    escrowContractId: isEscrowLock ? config.stellar.meterEscrowContractId : undefined,
    escrowOrderId: isEscrowLock ? requestId : undefined,
    escrowLockTxHash,
    escrowLockExplorerUrl,
    escrowReceiptHash,
    createdAt: new Date().toISOString(),
  };

  saveReceipt(record);

  const paymentResp = Buffer.from(
    JSON.stringify({
      success: status === 'settled',
      status,
      txHash: settlement.txHash,
      refundTxHash,
      network: config.stellar.network === 'mainnet' ? 'stellar:pubnet' : 'stellar:testnet',
    }),
  ).toString('base64');
  res.setHeader('PAYMENT-RESPONSE', paymentResp);
  res.setHeader('X-PAYMENT-RESPONSE', paymentResp);

  res.status(status === 'settled' ? 200 : 502).json({
    ok: status === 'settled',
    refunded: status === 'refunded',
    receipt: record,
  });
}

app.post('/api/vend/electricity', (req, res) => {
  void handleVendWithX402(req, res, 'electricity');
});

app.post('/api/vend/airtime', (req, res) => {
  void handleVendWithX402(req, res, 'airtime');
});

app.post('/api/vend/data', (req, res) => {
  void handleVendWithX402(req, res, 'data');
});

app.post('/api/vend/tv', (req, res) => {
  void handleVendWithX402(req, res, 'tv');
});

app.post('/api/vend/education', (req, res) => {
  void handleVendWithX402(req, res, 'education');
});

app.post('/api/vend/insurance', (req, res) => {
  void handleVendWithX402(req, res, 'insurance');
});

// Remote Streamable HTTP MCP Endpoint for Claude.ai, ChatGPT Connectors, Cursor, and Claude Code
app.get('/mcp', (_req, res) => {
  res.json({
    name: 'meter402',
    protocol: 'mcp-streamable-http',
    endpoint: '/mcp',
    method: 'POST',
    tools: [
      'list_utilities',
      'get_service_plans',
      'get_agent_policy',
      'verify_meter',
      'vend_electricity',
      'vend_airtime',
      'vend_bill',
      'get_recent_receipts',
    ],
    usage: 'Add this URL as a Custom Connector in Claude (Settings → Connectors) or ChatGPT (Settings → Apps & Connectors).',
  });
});

app.post('/mcp', async (req, res) => {
  const mcpServer = createMeter402McpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on('close', () => {
    void transport.close();
    void mcpServer.close();
  });
  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'MCP request failed',
        },
        id: null,
      });
    }
  }
});

// Serve built frontend in production (`npm run build && npm start`)
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(config.port, () => {
  console.log(`[meter402] API listening on http://127.0.0.1:${config.port}`);
  // Warm testnet accounts asynchronously so first click is instant
  void getTestnetState().catch((err) => {
    console.error('[meter402] Background testnet bootstrap warning:', err.message);
  });
});

