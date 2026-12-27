import fs from 'node:fs';
import path from 'node:path';
import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import { Ed25519Signer, signAuthEntryWithSigners } from 'smart-account-kit';
import { config } from './config.js';
import {
  appendAuditEntry,
  evaluateAgentPolicy,
  getPublicPolicySnapshot,
  loadAgentPolicy,
  updateAgentPolicy,
} from './policy.js';
import {
  ED25519_VERIFIER_TESTNET,
  getCngnBalance,
  getSacCngnBalance,
  getTestnetState,
} from './stellar.js';
import { SERVICE_CATALOG, type ReceiptRecord, type VendKind } from './types.js';
import { verifyMeter } from './vtpass.js';

export interface SmartMeterState {
  meterNumber: string;
  serviceId: string;
  remainingKwh: number;
  lowThresholdKwh: number;
  rechargeAmountCngn: number;
  autoWatchdogEnabled: boolean;
  lastCheckedAt: string;
  lastAction: string;
}

export interface AgentChatToolTrace {
  tool: string;
  status: 'ok' | 'blocked' | 'error';
  summary: string;
}

export interface AgentChatResponse {
  reply: string;
  toolCalls: AgentChatToolTrace[];
  receipt?: ReceiptRecord;
  policy: ReturnType<typeof getPublicPolicySnapshot>;
  meter: SmartMeterState;
}

const METER_STATE_FILE = path.join(config.paths.dataDir, 'meter-state.json');

function defaultMeterState(): SmartMeterState {
  return {
    meterNumber: '1111111111111',
    serviceId: 'ikeja-electric',
    remainingKwh: 6.4,
    lowThresholdKwh: 10.0,
    rechargeAmountCngn: 500,
    autoWatchdogEnabled: false,
    lastCheckedAt: new Date().toISOString(),
    lastAction: 'Low balance detected (6.4 kWh ≤ 10.0 kWh threshold) — awaiting watchdog cycle.',
  };
}

function loadMeterState(): SmartMeterState {
  if (!fs.existsSync(config.paths.dataDir)) {
    fs.mkdirSync(config.paths.dataDir, { recursive: true });
  }
  if (!fs.existsSync(METER_STATE_FILE)) {
    const fresh = defaultMeterState();
    fs.writeFileSync(METER_STATE_FILE, JSON.stringify(fresh, null, 2));
    return fresh;
  }
  try {
    return { ...defaultMeterState(), ...JSON.parse(fs.readFileSync(METER_STATE_FILE, 'utf8')) };
  } catch {
    return defaultMeterState();
  }
}

function saveMeterState(next: SmartMeterState): SmartMeterState {
  if (!fs.existsSync(config.paths.dataDir)) {
    fs.mkdirSync(config.paths.dataDir, { recursive: true });
  }
  fs.writeFileSync(METER_STATE_FILE, JSON.stringify(next, null, 2));
  return next;
}

let watchdogTimer: NodeJS.Timeout | null = null;

export function getSmartMeterState(): SmartMeterState {
  return loadMeterState();
}

export function setAutoWatchdog(enabled: boolean): SmartMeterState {
  const current = loadMeterState();
  current.autoWatchdogEnabled = enabled;
  current.lastCheckedAt = new Date().toISOString();
  current.lastAction = enabled
    ? 'Autonomous watchdog armed (checks every 30s when kWh drops below threshold).'
    : 'Autonomous watchdog paused.';
  saveMeterState(current);

  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
  if (enabled) {
    watchdogTimer = setInterval(() => {
      const m = loadMeterState();
      if (m.autoWatchdogEnabled && m.remainingKwh <= m.lowThresholdKwh) {
        void runWatchdogCycle().catch(() => undefined);
      }
    }, 30_000);
  }
  return current;
}

export function simulateMeterDrain(kwhDelta = 8.0): SmartMeterState {
  const current = loadMeterState();
  current.remainingKwh = Math.max(0, Number((current.remainingKwh - kwhDelta).toFixed(1)));
  current.lastCheckedAt = new Date().toISOString();
  current.lastAction =
    current.remainingKwh <= current.lowThresholdKwh
      ? `Low balance detected (${current.remainingKwh} kWh ≤ ${current.lowThresholdKwh} kWh). Ready for autonomous recharge.`
      : `Meter healthy (${current.remainingKwh} kWh remaining).`;
  return saveMeterState(current);
}

/**
 * Executes a real end-to-end x402 purchase AS AN AGENT, gated by the fail-closed
 * spending policy firewall BEFORE any Soroban auth entry is signed or broadcast.
 */
export async function executeAgentX402Purchase(params: {
  actor: 'agent-mcp' | 'agent-watchdog' | 'agent-chat';
  kind: VendKind;
  serviceId: string;
  target: string;
  amountCngn: number;
  phone?: string;
  variationCode?: string;
  variationName?: string;
  apiBaseUrl?: string;
}): Promise<{
  allowed: boolean;
  policyCode: string;
  policyReason: string;
  httpStatus?: number;
  receipt?: ReceiptRecord;
}> {
  const apiBase = (params.apiBaseUrl ?? `http://127.0.0.1:${config.port}`).replace(/\/$/, '');
  const auditActor = params.actor === 'agent-chat' ? 'agent-mcp' : params.actor;

  // 1. Fail-closed Policy Firewall evaluation BEFORE signing anything
  const check = evaluateAgentPolicy({
    serviceId: params.serviceId,
    target: params.target,
    amountCngn: params.amountCngn,
    consumeRateSlot: true,
  });

  if (!check.allowed) {
    appendAuditEntry({
      actor: auditActor,
      action: `vend_${params.kind}`,
      serviceId: params.serviceId,
      target: params.target,
      amountCngn: params.amountCngn,
      decision: check.code,
      reason: check.reason,
    });
    return {
      allowed: false,
      policyCode: check.code,
      policyReason: check.reason,
    };
  }

  const endpoint = `${apiBase}/api/vend/${params.kind}`;
  const body = {
    serviceId: params.serviceId,
    target: params.target,
    amount: params.amountCngn,
    ...(params.phone ? { phone: params.phone } : params.kind !== 'airtime' && params.kind !== 'data' ? { phone: '08011111111' } : {}),
    ...(params.variationCode ? { variationCode: params.variationCode } : {}),
    ...(params.variationName ? { variationName: params.variationName } : {}),
  };

  // 2. Request HTTP 402 Payment Required challenge
  const challengeRes = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (challengeRes.status !== 402) {
    throw new Error(`Expected HTTP 402 challenge, got ${challengeRes.status}`);
  }
  const challenge = (await challengeRes.json()) as {
    accepts: Array<{
      asset: string;
      assetContractId: string;
      payTo: string;
      escrowContractId?: string;
      escrowTtlLedgers?: number;
      maxAmountRequired: string;
      amountStroops: string;
      receiptRef: string;
      validUntilLedger: number;
    }>;
  };
  const req = challenge.accepts[0];
  const contractId = req.asset || req.assetContractId;
  const stroops = req.maxAmountRequired || req.amountStroops;

  // 3. Sign Soroban auth entry:
  //    - Preferred: On-chain Delegated Ed25519 Signer on user's Passkey Smart Account (C...)
  //      enforced by OpenZeppelin's SpendingLimitPolicy contract!
  //    - Fallback: Scoped G-account buyer keypair (for headless judges without Passkey).
  const state = await getTestnetState();
  const policyState = loadAgentPolicy();
  const delegation = policyState.delegation;
  const server = new rpc.Server(config.stellar.rpcUrl);
  const facilitatorAccount = await server.getAccount(req.payTo);
  const sac = new Contract(contractId);

  let signedAuthXdr: string;

  if (delegation && state.agentSecret) {
    const smartBal = Number(await getSacCngnBalance(delegation.smartAccountId));
    if (smartBal < params.amountCngn) {
      throw new Error(
        `Delegated Passkey Smart Account (${delegation.smartAccountId.slice(0, 6)}…) has ₦${smartBal.toFixed(2)} cNGN, needs ₦${params.amountCngn}.`,
      );
    }

    const simTx = new TransactionBuilder(facilitatorAccount, {
      fee: '100',
      networkPassphrase: config.stellar.passphrase,
    })
      .addOperation(
        sac.call(
          'transfer',
          new Address(delegation.smartAccountId).toScVal(),
          new Address(req.payTo).toScVal(),
          nativeToScVal(BigInt(stroops), { type: 'i128' }),
        ),
      )
      .setTimeout(60)
      .build();

    const sim = await server.simulateTransaction(simTx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Soroban simulation failed: ${sim.error}`);
    }

    const agentSigner = Ed25519Signer.fromSecret(state.agentSecret, ED25519_VERIFIER_TESTNET);
    signedAuthXdr = await signAuthEntryWithSigners(
      sim.result!.auth![0].toXDR('base64'),
      [agentSigner],
      {
        networkPassphrase: config.stellar.passphrase,
        authDigestScheme: 'preimage-v1',
        contextRuleIds: [delegation.contextRuleId],
        expiration: req.validUntilLedger,
      },
    );
  } else {
    const explicitAgentSecret = process.env.AGENT_SECRET_KEY || (config.stellar.demoMode ? state.buyerSecret : '');
    if (!explicitAgentSecret) {
      throw new Error(
        'No delegated Passkey Smart Account active. Open Meter402 → AI Agent → click "Delegate Agent on Passkey" to grant an on-chain Protocol 27 spending cap.',
      );
    }
    const agentKeypair = Keypair.fromSecret(explicitAgentSecret);
    const bal = Number(await getCngnBalance(agentKeypair.publicKey()));
    if (bal < params.amountCngn) {
      throw new Error(
        `Agent wallet (${agentKeypair.publicKey().slice(0, 6)}…) has ₦${bal.toFixed(2)} cNGN, needs ₦${params.amountCngn}. Delegate your Passkey Smart Account or fund your agent wallet.`,
      );
    }

    const useEscrow = Boolean(req.escrowContractId);
    const targetContract = new Contract(useEscrow ? req.escrowContractId! : contractId);
    const simTx = new TransactionBuilder(facilitatorAccount, {
      fee: '100',
      networkPassphrase: config.stellar.passphrase,
    })
      .addOperation(
        useEscrow
          ? targetContract.call(
              'lock',
              nativeToScVal(req.receiptRef, { type: 'string' }),
              new Address(agentKeypair.publicKey()).toScVal(),
              new Address(req.payTo).toScVal(),
              new Address(contractId).toScVal(),
              nativeToScVal(BigInt(stroops), { type: 'i128' }),
              nativeToScVal(req.escrowTtlLedgers ?? 60, { type: 'u32' }),
            )
          : targetContract.call(
              'transfer',
              new Address(agentKeypair.publicKey()).toScVal(),
              new Address(req.payTo).toScVal(),
              nativeToScVal(BigInt(stroops), { type: 'i128' }),
            ),
      )
      .setTimeout(60)
      .build();

    const sim = await server.simulateTransaction(simTx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Soroban simulation failed: ${sim.error}`);
    }

    const signedEntry = await authorizeEntry(
      sim.result!.auth![0],
      agentKeypair,
      req.validUntilLedger,
      config.stellar.passphrase,
    );
    signedAuthXdr = signedEntry.toXDR('base64');
  }

  // 4. Retry with standard PAYMENT-SIGNATURE header (also accepted as X-PAYMENT)
  const paymentProof = Buffer.from(
    JSON.stringify({
      x402Version: 1,
      scheme: 'exact',
      authEntryXdr: signedAuthXdr,
      receiptRef: req.receiptRef,
    }),
  ).toString('base64');

  const settleRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'PAYMENT-SIGNATURE': paymentProof,
    },
    body: JSON.stringify({ ...body, receiptRef: req.receiptRef }),
  });

  const data = (await settleRes.json()) as {
    ok?: boolean;
    receipt?: ReceiptRecord;
    error?: string;
    message?: string;
  };

  if (!data.receipt) {
    throw new Error(data.message || data.error || `Settlement failed (${settleRes.status})`);
  }

  appendAuditEntry({
    actor: auditActor,
    action: `vend_${params.kind}`,
    serviceId: params.serviceId,
    target: params.target,
    amountCngn: params.amountCngn,
    decision: 'ALLOWED',
    reason:
      data.receipt.status === 'settled'
        ? `Settled via x402 (${data.receipt.providerMode}) · ${data.receipt.token ?? data.receipt.providerMessage}`
        : `Settled then auto-refunded (${data.receipt.providerCode})`,
    txHash: data.receipt.txHash,
  });

  return {
    allowed: true,
    policyCode: 'ALLOWED',
    policyReason: check.reason,
    httpStatus: settleRes.status,
    receipt: data.receipt,
  };
}

export async function runWatchdogCycle(): Promise<{
  triggered: boolean;
  reason: string;
  meter: SmartMeterState;
  purchase?: Awaited<ReturnType<typeof executeAgentX402Purchase>>;
}> {
  const current = loadMeterState();
  current.lastCheckedAt = new Date().toISOString();

  if (current.remainingKwh > current.lowThresholdKwh) {
    current.lastAction = `No action needed (${current.remainingKwh} kWh > ${current.lowThresholdKwh} kWh threshold).`;
    saveMeterState(current);
    return {
      triggered: false,
      reason: current.lastAction,
      meter: current,
    };
  }

  const purchase = await executeAgentX402Purchase({
    actor: 'agent-watchdog',
    kind: 'electricity',
    serviceId: current.serviceId,
    target: current.meterNumber,
    amountCngn: current.rechargeAmountCngn,
  });

  if (!purchase.allowed) {
    current.lastAction = `Blocked by policy firewall (${purchase.policyCode}): ${purchase.policyReason}`;
    saveMeterState(current);
    return {
      triggered: false,
      reason: current.lastAction,
      meter: current,
      purchase,
    };
  }

  if (purchase.receipt?.status === 'settled') {
    const addedKwh = parseFloat(purchase.receipt.units ?? '') || 4.8;
    current.remainingKwh = Number((current.remainingKwh + addedKwh).toFixed(1));
    current.lastAction = `Auto-recharged +${addedKwh} kWh (${purchase.receipt.token ?? 'token issued'}) via Stellar Testnet x402.`;
  } else {
    current.lastAction = 'Recharge failed & auto-refunded on-chain.';
  }

  saveMeterState(current);
  return {
    triggered: true,
    reason: current.lastAction,
    meter: current,
    purchase,
  };
}

function detectServiceId(text: string, kind: VendKind): string {
  const lower = text.toLowerCase();
  if (kind === 'electricity') {
    if (lower.includes('eko') || lower.includes('ekedc')) return 'eko-electric';
    if (lower.includes('abuja') || lower.includes('aedc')) return 'abuja-electric';
    if (lower.includes('port') || lower.includes('phed')) return 'portharcourt-electric';
    if (lower.includes('ibadan') || lower.includes('ibedc')) return 'ibadan-electric';
    if (lower.includes('kano') || lower.includes('kedco')) return 'kano-electric';
    return 'ikeja-electric';
  }
  if (lower.includes('airtel')) return 'airtel';
  if (lower.includes('glo')) return 'glo';
  if (lower.includes('9mobile') || lower.includes('etisalat')) return 'etisalat';
  return 'mtn';
}

function extractAmount(text: string): number | null {
  // Match ₦1,000 / NGN 500 / 1000 naira / 500 cngn / standalone 3-6 digit amount
  const explicit = text.match(/(?:₦|ngn|naira|cngn)\s*([\d,]+(?:\.\d+)?)/i) ??
    text.match(/([\d,]+(?:\.\d+)?)\s*(?:ngn|naira|cngn)/i);
  if (explicit) {
    const val = Number(explicit[1].replace(/,/g, ''));
    if (val > 0) return val;
  }
  // Look for a small/medium number that isn't an 11-13 digit meter or phone number
  const nums = [...text.matchAll(/\b(\d{2,6})\b/g)].map((m) => Number(m[1]));
  return nums.find((n) => n >= 50 && n <= 200000) ?? null;
}

function extractMeterOrPhone(text: string, kind: VendKind): string {
  if (kind === 'airtime') {
    const phone = text.match(/\b(0[789]\d{9})\b/);
    return phone ? phone[1] : '08011111111';
  }
  const meter = text.match(/\b(\d{11,13})\b/);
  return meter ? meter[1] : '1111111111111';
}

/**
 * Consumer-facing natural-language agent built directly into Meter402.
 * Parses everyday requests ("Buy ₦500 IKEDC power", "Send ₦100 MTN airtime",
 * "Set max cap to ₦2000", "Verify meter 1111111111111") and executes real
 * policy-gated x402 transactions on Stellar Testnet + VTpass Sandbox.
 */
export async function runConsumerAgentChat(message: string): Promise<AgentChatResponse> {
  const text = message.trim();
  const lower = text.toLowerCase();
  const toolCalls: AgentChatToolTrace[] = [];

  // 1. Policy updates ("set cap to 2000", "pause agent", "resume agent")
  if (/(pause|stop|disable|kill)\s+(agent|spending|policy)/i.test(lower)) {
    const policy = updateAgentPolicy({ enabled: false });
    toolCalls.push({ tool: 'update_policy', status: 'ok', summary: 'Kill switch enabled' });
    return {
      reply: 'Kill switch is ON. All autonomous agent spending is now blocked until you resume it.',
      toolCalls,
      policy,
      meter: getSmartMeterState(),
    };
  }
  if (/(resume|enable|start)\s+(agent|spending|policy)/i.test(lower)) {
    const policy = updateAgentPolicy({ enabled: true });
    toolCalls.push({ tool: 'update_policy', status: 'ok', summary: 'Agent spending enabled' });
    return {
      reply: `Agent spending is active again (max ₦${policy.maxPerCallCngn.toLocaleString()}/call, ₦${policy.remainingDailyCngn.toLocaleString()} left today).`,
      toolCalls,
      policy,
      meter: getSmartMeterState(),
    };
  }
  if (/(set|change|update).*(cap|limit|budget)/i.test(lower)) {
    const amt = extractAmount(text);
    if (!amt) {
      return {
        reply: 'Tell me the exact Naira amount — for example: "Set max per call cap to ₦2000" or "Set daily cap to ₦10000".',
        toolCalls,
        policy: getPublicPolicySnapshot(),
        meter: getSmartMeterState(),
      };
    }
    const isDaily = /daily|24h|day/i.test(lower);
    const policy = updateAgentPolicy(isDaily ? { dailyCapCngn: amt } : { maxPerCallCngn: amt });
    toolCalls.push({
      tool: 'update_policy',
      status: 'ok',
      summary: isDaily ? `dailyCapCngn = ₦${amt}` : `maxPerCallCngn = ₦${amt}`,
    });
    return {
      reply: isDaily
        ? `Updated your 24h spend cap to ₦${amt.toLocaleString()} cNGN.`
        : `Updated your per-call cap to ₦${amt.toLocaleString()} cNGN.`,
      toolCalls,
      policy,
      meter: getSmartMeterState(),
    };
  }

  // 2. Verify meter
  if (/verify|check\s+meter|who\s+owns/i.test(lower)) {
    const serviceId = detectServiceId(text, 'electricity');
    const meterNumber = extractMeterOrPhone(text, 'electricity');
    const svc = SERVICE_CATALOG.find((s) => s.id === serviceId)!;
    const res = await verifyMeter(svc, meterNumber);
    toolCalls.push({
      tool: 'verify_meter',
      status: res.valid ? 'ok' : 'error',
      summary: res.valid ? `${res.customerName} (${res.providerMode})` : res.notice ?? 'Invalid meter',
    });
    return {
      reply: res.valid
        ? `Verified ${svc.shortName} meter ${meterNumber}: **${res.customerName}** (${res.address}).`
        : `Could not verify meter ${meterNumber}: ${res.notice ?? 'Invalid meter number.'}`,
      toolCalls,
      policy: getPublicPolicySnapshot(),
      meter: getSmartMeterState(),
    };
  }

  // 3. Check budget / balance / kWh
  if (/(budget|balance|status|kwh|how much)/i.test(lower) && !/(buy|pay|vend|send|top\s?up|recharge)/i.test(lower)) {
    const policy = getPublicPolicySnapshot();
    const meter = getSmartMeterState();
    let balanceLine = 'No Passkey wallet delegated yet';
    if (policy.delegation?.smartAccountId) {
      const smartBal = await getSacCngnBalance(policy.delegation.smartAccountId);
      balanceLine = `Delegated Passkey (${policy.delegation.smartAccountId.slice(0, 6)}…): ₦${smartBal} cNGN`;
    } else if (config.stellar.demoMode) {
      const state = await getTestnetState();
      const bal = await getCngnBalance(state.buyerPublic);
      balanceLine = `Demo wallet: ₦${bal} cNGN`;
    }
    toolCalls.push({ tool: 'get_agent_policy', status: 'ok', summary: `₦${policy.remainingDailyCngn} daily remaining` });
    return {
      reply: `${balanceLine} · 24h spend: ₦${policy.spentLast24hCngn.toLocaleString()} / ₦${policy.dailyCapCngn.toLocaleString()} (max ₦${policy.maxPerCallCngn.toLocaleString()}/call) · Meter ${meter.meterNumber}: ${meter.remainingKwh} kWh.`,
      toolCalls,
      policy,
      meter,
    };
  }

  // 4. Buy airtime
  if (/(airtime|mtn|airtel|glo|9mobile|vtu|credit)/i.test(lower)) {
    const serviceId = detectServiceId(text, 'airtime');
    const target = extractMeterOrPhone(text, 'airtime');
    const amountCngn = extractAmount(text) ?? 100;
    const res = await executeAgentX402Purchase({
      actor: 'agent-chat',
      kind: 'airtime',
      serviceId,
      target,
      amountCngn,
    });
    if (!res.allowed) {
      toolCalls.push({ tool: 'policy_firewall', status: 'blocked', summary: `${res.policyCode}` });
      return {
        reply: `Blocked by your Policy Firewall (${res.policyCode}): ${res.policyReason}`,
        toolCalls,
        policy: getPublicPolicySnapshot(),
        meter: getSmartMeterState(),
      };
    }
    toolCalls.push({ tool: 'policy_firewall', status: 'ok', summary: 'Allowed within caps' });
    toolCalls.push({
      tool: 'x402_vend_airtime',
      status: res.receipt?.status === 'settled' ? 'ok' : 'error',
      summary: `${res.receipt?.status} · tx ${res.receipt?.txHash.slice(0, 8)}…`,
    });
    return {
      reply:
        res.receipt?.status === 'settled'
          ? `Sent ₦${amountCngn.toLocaleString()} ${serviceId.toUpperCase()} airtime to ${target} via Stellar Testnet x402 (${res.receipt.providerMode}).`
          : `Airtime delivery failed — ₦${amountCngn.toLocaleString()} cNGN was automatically refunded on-chain.`,
      toolCalls,
      receipt: res.receipt,
      policy: getPublicPolicySnapshot(),
      meter: getSmartMeterState(),
    };
  }

  // 5. Buy electricity / power / top-up
  if (/(buy|pay|vend|top\s?up|recharge|power|electric|light|meter|ikedc|ekedc|aedc|phed|ibedc|kedco|try)/i.test(lower)) {
    const serviceId = detectServiceId(text, 'electricity');
    const target = extractMeterOrPhone(text, 'electricity');
    const amountCngn = extractAmount(text) ?? 500;
    const res = await executeAgentX402Purchase({
      actor: 'agent-chat',
      kind: 'electricity',
      serviceId,
      target,
      amountCngn,
    });
    if (!res.allowed) {
      toolCalls.push({ tool: 'policy_firewall', status: 'blocked', summary: `${res.policyCode}` });
      return {
        reply: `Blocked by your Policy Firewall (${res.policyCode}): ${res.policyReason}`,
        toolCalls,
        policy: getPublicPolicySnapshot(),
        meter: getSmartMeterState(),
      };
    }
    toolCalls.push({ tool: 'policy_firewall', status: 'ok', summary: 'Allowed within caps' });
    toolCalls.push({
      tool: 'x402_vend_electricity',
      status: res.receipt?.status === 'settled' ? 'ok' : 'error',
      summary: res.receipt?.token ? `Token ${res.receipt.token}` : `Status: ${res.receipt?.status}`,
    });
    return {
      reply:
        res.receipt?.status === 'settled'
          ? `Bought ₦${amountCngn.toLocaleString()} ${serviceId} power for ${target} (${res.receipt.units ?? ''}). Token: ${res.receipt.token ?? 'issued'} — settled on Stellar Testnet (${res.receipt.providerMode}).`
          : `Utility delivery failed — ₦${amountCngn.toLocaleString()} cNGN was automatically refunded on-chain.`,
      toolCalls,
      receipt: res.receipt,
      policy: getPublicPolicySnapshot(),
      meter: getSmartMeterState(),
    };
  }

  return {
    reply:
      'I can buy prepaid electricity, send airtime, verify meters, or update your spending caps. Try: "Buy ₦500 IKEDC power for 1111111111111", "Send ₦100 MTN airtime", or "Try ₦5000 power" to test the policy firewall.',
    toolCalls,
    policy: getPublicPolicySnapshot(),
    meter: getSmartMeterState(),
  };
}
