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
import { appendAuditEntry, evaluateAgentPolicy, loadAgentPolicy } from './policy.js';
import {
  ED25519_VERIFIER_TESTNET,
  getCngnBalance,
  getSacCngnBalance,
  getTestnetState,
} from './stellar.js';
import type { ReceiptRecord, VendKind } from './types.js';

/**
 * Executes a real end-to-end x402 purchase AS AN AGENT (MCP or Policy Firewall test),
 * gated by the fail-closed spending policy firewall BEFORE any Soroban auth entry is
 * signed or broadcast.
 *
 * Signing path:
 *  - Preferred (Non-Custodial): Delegated Ed25519 signer on the user's OpenZeppelin v0.8.0
 *    Passkey Smart Account (C...), bounded on-chain by SpendingLimitPolicy.
 *  - Headless CLI / Demo fallback: Explicit AGENT_SECRET_KEY (or demoBuyer only when CNGN_DEMO_MODE=true),
 *    locked into Soroban MeterEscrow.
 */
export async function executeAgentX402Purchase(params: {
  actor: 'agent-mcp' | 'agent-policy-test';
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

  // 1. Fail-closed Policy Firewall evaluation BEFORE signing anything
  const check = evaluateAgentPolicy({
    serviceId: params.serviceId,
    target: params.target,
    amountCngn: params.amountCngn,
    consumeRateSlot: true,
  });

  if (!check.allowed) {
    appendAuditEntry({
      actor: params.actor,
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
    ...(params.phone
      ? { phone: params.phone }
      : params.kind !== 'airtime' && params.kind !== 'data'
        ? { phone: '08011111111' }
        : {}),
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

  // 3. Sign Soroban auth entry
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

    const useEscrow = Boolean(req.escrowContractId && delegation.escrowContextRuleId !== undefined);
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
              new Address(delegation.smartAccountId).toScVal(),
              new Address(req.payTo).toScVal(),
              new Address(contractId).toScVal(),
              nativeToScVal(BigInt(stroops), { type: 'i128' }),
              nativeToScVal(req.escrowTtlLedgers ?? 60, { type: 'u32' }),
            )
          : sac.call(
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
    // OpenZeppelin v0.8.0 __check_auth matches contextRuleIds 1:1 with the auth tree:
    // [escrowContextRuleId (MeterEscrow.lock), contextRuleId (nested cNGN_SAC.transfer + SpendingLimitPolicy)]
    const contextRuleIds = useEscrow
      ? [delegation.escrowContextRuleId!, delegation.contextRuleId]
      : [delegation.contextRuleId];

    signedAuthXdr = await signAuthEntryWithSigners(
      sim.result!.auth![0].toXDR('base64'),
      [agentSigner],
      {
        networkPassphrase: config.stellar.passphrase,
        authDigestScheme: 'preimage-v1',
        contextRuleIds,
        expiration: req.validUntilLedger,
      },
    );
  } else {
    const explicitAgentSecret =
      process.env.AGENT_SECRET_KEY || (config.stellar.demoMode ? state.buyerSecret : '');
    if (!explicitAgentSecret) {
      throw new Error(
        'No delegated Passkey Smart Account active. Open Meter402 → AI Agents → click "Delegate Agent on Passkey" to grant an on-chain spending cap.',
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

  // 4. Retry with standard PAYMENT-SIGNATURE header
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

  const settleData = (await settleRes.json()) as {
    ok?: boolean;
    receipt?: ReceiptRecord;
    error?: string;
    message?: string;
  };

  if (!settleData.receipt) {
    const errMsg = settleData.message || settleData.error || `HTTP ${settleRes.status}`;
    appendAuditEntry({
      actor: params.actor,
      action: `vend_${params.kind}`,
      serviceId: params.serviceId,
      target: params.target,
      amountCngn: params.amountCngn,
      decision: 'EXCEEDS_DAILY_CAP',
      reason: `On-chain settlement rejected: ${errMsg}`,
    });
    throw new Error(errMsg);
  }

  appendAuditEntry({
    actor: params.actor,
    action: `vend_${params.kind}`,
    serviceId: params.serviceId,
    target: params.target,
    amountCngn: params.amountCngn,
    decision: 'ALLOWED',
    reason:
      settleData.receipt.status === 'settled'
        ? `Settled via x402 (${settleData.receipt.providerMode})${settleData.receipt.token ? ` · ${settleData.receipt.token}` : ''}`
        : `Utility failed & auto-refunded on-chain`,
    txHash: settleData.receipt.txHash,
  });

  return {
    allowed: true,
    policyCode: 'ALLOWED',
    policyReason: check.reason,
    httpStatus: settleRes.status,
    receipt: settleData.receipt,
  };
}
