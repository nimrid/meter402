import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import {
  IndexedDBStorage,
  LEDGERS_PER_DAY,
  SmartAccountKit,
  createCallContractContext,
  createEd25519Signer,
} from 'smart-account-kit';
import type { WalletSnapshot, X402PaymentRequirements } from './api';

let kitInstance: SmartAccountKit | null = null;
let cachedConfigKey = '';

export function getSmartAccountKit(wallet: WalletSnapshot): SmartAccountKit {
  const pk = wallet.passkeyConfig;
  if (!pk) {
    throw new Error('Passkey configuration missing from /api/status');
  }

  const originRelayerUrl = pk.relayerUrl.startsWith('http')
    ? pk.relayerUrl
    : `${window.location.origin}${pk.relayerUrl}`;
  const key = `${wallet.rpcUrl}:${pk.accountWasmHash}:${originRelayerUrl}`;

  if (kitInstance && cachedConfigKey === key) {
    return kitInstance;
  }

  kitInstance = new SmartAccountKit({
    rpcUrl: wallet.rpcUrl,
    networkPassphrase: wallet.passphrase,
    accountWasmHash: pk.accountWasmHash,
    webauthnVerifierAddress: pk.webauthnVerifierAddress,
    ed25519VerifierAddress: pk.ed25519VerifierAddress,
    relayerUrl: originRelayerUrl,
    storage: new IndexedDBStorage(),
    rpName: 'Meter402',
    indexerUrl: false, // Self-contained local/IndexedDB discovery (no external indexer dependency)
  });
  cachedConfigKey = key;
  return kitInstance;
}

export async function restorePasskeySession(wallet: WalletSnapshot): Promise<{
  contractId: string;
  credentialId: string;
} | null> {
  try {
    const kit = getSmartAccountKit(wallet);
    const restored = await kit.connectWallet();
    if (!restored) return null;
    return {
      contractId: restored.contractId,
      credentialId: restored.credentialId,
    };
  } catch {
    return null;
  }
}

export async function hasSavedPasskey(wallet: WalletSnapshot): Promise<boolean> {
  try {
    const kit = getSmartAccountKit(wallet);
    const creds = await kit.credentials.getAll();
    return creds.length > 0;
  } catch {
    return false;
  }
}

export async function connectOrCreatePasskeyWallet(wallet: WalletSnapshot): Promise<{
  contractId: string;
  credentialId: string;
  mode: 'reconnected' | 'created';
  deployTxHash?: string;
}> {
  const kit = getSmartAccountKit(wallet);

  // 1. If a Passkey credential is already saved in IndexedDB, reconnect it instead of redeploying!
  const saved = await kit.credentials.getAll().catch(() => []);
  if (saved.length > 0) {
    const connected = await kit.connectWallet({ prompt: true });
    if (!connected) {
      throw new Error('Passkey sign-in was cancelled.');
    }
    return {
      contractId: connected.contractId,
      credentialId: connected.credentialId,
      mode: 'reconnected',
    };
  }

  // 2. Otherwise create & deploy a brand-new OpenZeppelin v0.8.0 Passkey Smart Account
  const label = `meter402-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
  const created = await kit.createWallet('Meter402', label, {
    autoSubmit: true,
  });

  if (created.submitResult && !created.submitResult.success) {
    throw new Error(
      created.submitResult.error?.message || 'Failed to deploy Passkey Smart Account on Stellar Testnet',
    );
  }

  return {
    contractId: created.contractId,
    credentialId: created.credentialId,
    mode: 'created',
    deployTxHash: created.submitResult?.hash,
  };
}

export async function disconnectPasskeyWallet(wallet: WalletSnapshot): Promise<void> {
  const kit = getSmartAccountKit(wallet);
  await kit.disconnect();
}

/**
 * Installs Protocol 27 Context Rules on the user's Passkey Smart Account (C...)
 * granting Meter402's dedicated Ed25519 Agent key permission to lock funds in MeterEscrow
 * with the nested cNGN SAC transfer bounded on-chain by OpenZeppelin's SpendingLimitPolicy.
 * Approved by the user via Touch ID / Face ID.
 */
export async function delegateAgentOnPasskeyWallet(params: {
  wallet: WalletSnapshot;
  limitCngn: number;
  escrowContractId?: string;
}): Promise<{ contextRuleId: number; escrowContextRuleId?: number; txHash?: string }> {
  const { wallet, limitCngn, escrowContractId } = params;
  const pk = wallet.passkeyConfig;
  if (!pk?.ed25519VerifierAddress || !pk.spendingLimitPolicyAddress || !pk.agentPublicKey) {
    throw new Error('Missing on-chain delegation configuration from /api/status');
  }

  const kit = getSmartAccountKit(wallet);
  const agentRawPub = Keypair.fromPublicKey(pk.agentPublicKey).rawPublicKey();
  const agentSigner = createEd25519Signer(pk.ed25519VerifierAddress, agentRawPub);
  const contextType = createCallContractContext(wallet.sacContractId);
  const limitStroops = BigInt(Math.round(limitCngn * 1e7));
  // Explicit Soroban ScMap with alphabetical keys + exact Rust types (period_ledgers: u32, spending_limit: i128)
  const installParamScVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('period_ledgers'),
      val: xdr.ScVal.scvU32(LEDGERS_PER_DAY),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('spending_limit'),
      val: nativeToScVal(limitStroops, { type: 'i128' }),
    }),
  ]);
  const policies = new Map<string, unknown>([
    [pk.spendingLimitPolicyAddress, installParamScVal],
  ]);

  // Rule 1: CallContract(cNGN_SAC) bounded on-chain by OpenZeppelin SpendingLimitPolicy
  const tx = await kit.rules.add(contextType, 'Meter402 Agent', [agentSigner], policies);
  const result = await kit.signAndSubmitAdmin(tx);
  if (!result.success) {
    throw new Error(result.error?.message || 'On-chain delegation transaction failed');
  }

  // Read the newly created cNGN SpendingLimitPolicy rule ID
  let rules = await kit.rules.list();
  const latestAgentRule = [...rules]
    .reverse()
    .find((r) => r.name === 'Meter402 Agent');
  const contextRuleId = latestAgentRule ? Number(latestAgentRule.id) : Math.max(1, (await kit.rules.count()) - 1);

  // Rule 2: CallContract(MeterEscrow) so delegated agent payments lock in MeterEscrow
  // while the nested cNGN_SAC.transfer sub-invocation is enforced by Rule 1's SpendingLimitPolicy.
  let escrowContextRuleId: number | undefined;
  if (escrowContractId) {
    const existingEscrowRule = [...rules]
      .reverse()
      .find(
        (r) =>
          r.name === 'Meter402 Escrow' &&
          r.context_type?.tag === 'CallContract' &&
          Array.isArray(r.context_type.values) &&
          r.context_type.values[0] === escrowContractId,
      );
    if (existingEscrowRule) {
      escrowContextRuleId = Number(existingEscrowRule.id);
    } else {
      const escrowTx = await kit.rules.add(
        createCallContractContext(escrowContractId),
        'Meter402 Escrow',
        [agentSigner],
        new Map(),
      );
      const escrowRes = await kit.signAndSubmitAdmin(escrowTx);
      if (!escrowRes.success) {
        throw new Error(escrowRes.error?.message || 'On-chain MeterEscrow rule approval failed');
      }
      rules = await kit.rules.list();
      const latestEscrowRule = [...rules]
        .reverse()
        .find((r) => r.name === 'Meter402 Escrow');
      escrowContextRuleId = latestEscrowRule
        ? Number(latestEscrowRule.id)
        : Math.max(1, (await kit.rules.count()) - 1);
    }
  }

  return {
    contextRuleId,
    escrowContextRuleId,
    txHash: result.hash,
  };
}

function countAuthContexts(inv: xdr.SorobanAuthorizedInvocation): number {
  const subs = inv.subInvocations ?? [];
  return 1 + subs.reduce((sum, sub) => sum + countAuthContexts(sub), 0);
}

/**
 * Signs a standalone SorobanAuthorizationEntry for MeterEscrow.lock (or cNGN SAC transfer)
 * using the user's WebAuthn Passkey (Touch ID / Face ID) via smart-account-kit.
 */
export async function signX402AuthEntryWithPasskey(params: {
  wallet: WalletSnapshot;
  contractId: string;
  requirements: X402PaymentRequirements;
}): Promise<{ authEntryXdr: string; signerPublicKey: string; expirationLedger: number }> {
  const { wallet, contractId, requirements } = params;
  const kit = getSmartAccountKit(wallet);
  const server = new rpc.Server(wallet.rpcUrl);

  const facilitatorAccount = await server.getAccount(requirements.payTo);
  const useEscrow = Boolean(requirements.escrowContractId);
  const targetContract = new Contract(
    useEscrow ? requirements.escrowContractId! : requirements.assetContractId,
  );

  const tx = new TransactionBuilder(facilitatorAccount, {
    fee: '100',
    networkPassphrase: wallet.passphrase,
  })
    .addOperation(
      useEscrow
        ? targetContract.call(
            'lock',
            nativeToScVal(requirements.receiptRef, { type: 'string' }),
            new Address(contractId).toScVal(),
            new Address(requirements.payTo).toScVal(),
            new Address(requirements.assetContractId).toScVal(),
            nativeToScVal(BigInt(requirements.amountStroops), { type: 'i128' }),
            nativeToScVal(requirements.escrowTtlLedgers ?? 60, { type: 'u32' }),
          )
        : targetContract.call(
            'transfer',
            new Address(contractId).toScVal(),
            new Address(requirements.payTo).toScVal(),
            nativeToScVal(BigInt(requirements.amountStroops), { type: 'i128' }),
          ),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Passkey simulation failed: ${sim.error}`);
  }

  const authEntries = sim.result?.auth;
  if (!authEntries || authEntries.length === 0) {
    throw new Error('No Soroban authorization entry returned for Passkey Smart Account');
  }

  // OpenZeppelin v0.8.0 Smart Account __check_auth requires one contextRuleId per invocation
  // in the auth tree (e.g. [0, 0] for MeterEscrow.lock + its cNGN SAC transfer sub-invocation).
  const contextCount = countAuthContexts(authEntries[0].rootInvocation);
  const contextRuleIds = Array.from({ length: contextCount }, () => 0);

  const expirationLedger = requirements.validUntilLedger;
  const signedAuthXdr = await kit.signAuthEntry(authEntries[0].toXDR('base64'), {
    expiration: expirationLedger,
    contextRuleIds,
  });

  return {
    authEntryXdr: signedAuthXdr,
    signerPublicKey: contractId,
    expirationLedger,
  };
}
