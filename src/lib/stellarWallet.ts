import {
  Address,
  Asset,
  Contract,
  Horizon,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import {
  getAddress,
  isConnected,
  requestAccess,
  signAuthEntry,
  signTransaction,
} from '@stellar/varial-sdk';
import type { X402PaymentRequirements } from './api';

const DEFAULT_HORIZON_URL = 'https://horizon-testnet.stellar.org';

export interface ExtensionWalletState {
  publicKey: string;
  cngnBalance: string;
  eurcBalance: string;
  xlmBalance: string;
  hasCngnTrustline: boolean;
  hasEurcTrustline: boolean;
  fundedOnTestnet: boolean;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function readAssetBalance(
  account: Horizon.AccountResponse,
  assetCode: string,
  assetIssuer?: string,
): string {
  const found = account.balances.find((b) => {
    if (assetCode === 'XLM') return b.asset_type === 'native';
    return (
      (b.asset_type === 'credit_alphanum4' || b.asset_type === 'credit_alphanum12') &&
      b.asset_code === assetCode &&
      (!assetIssuer || b.asset_issuer === assetIssuer)
    );
  });
  return found ? Number(found.balance).toFixed(2) : '0.00';
}

function checkTrustline(
  account: Horizon.AccountResponse,
  assetCode: string,
  assetIssuer: string,
): boolean {
  return account.balances.some(
    (b) =>
      (b.asset_type === 'credit_alphanum4' || b.asset_type === 'credit_alphanum12') &&
      b.asset_code === assetCode &&
      b.asset_issuer === assetIssuer,
  );
}

export async function detectExtensionWallet(): Promise<boolean> {
  try {
    const res = await isConnected();
    return Boolean(res.isConnected);
  } catch {
    return false;
  }
}

export async function fetchExtensionWalletState(params: {
  publicKey: string;
  cngnCode: string;
  cngnIssuer: string;
  eurcIssuer?: string;
  horizonUrl?: string;
}): Promise<ExtensionWalletState> {
  const horizon = new Horizon.Server(params.horizonUrl ?? DEFAULT_HORIZON_URL);
  try {
    const account = await horizon.loadAccount(params.publicKey);
    return {
      publicKey: params.publicKey,
      cngnBalance: readAssetBalance(account, params.cngnCode, params.cngnIssuer),
      eurcBalance: params.eurcIssuer ? readAssetBalance(account, 'EURC', params.eurcIssuer) : '0.00',
      xlmBalance: readAssetBalance(account, 'XLM'),
      hasCngnTrustline: checkTrustline(account, params.cngnCode, params.cngnIssuer),
      hasEurcTrustline: params.eurcIssuer ? checkTrustline(account, 'EURC', params.eurcIssuer) : false,
      fundedOnTestnet: true,
    };
  } catch {
    return {
      publicKey: params.publicKey,
      cngnBalance: '0.00',
      eurcBalance: '0.00',
      xlmBalance: '0.00',
      hasCngnTrustline: false,
      hasEurcTrustline: false,
      fundedOnTestnet: false,
    };
  }
}

export async function restoreExtensionWalletSession(params: {
  cngnCode: string;
  cngnIssuer: string;
  eurcIssuer?: string;
  horizonUrl?: string;
}): Promise<ExtensionWalletState | null> {
  try {
    const conn = await isConnected();
    if (!conn.isConnected) return null;
    const addr = await getAddress();
    if (!addr.address || addr.error) return null;
    return await fetchExtensionWalletState({ ...params, publicKey: addr.address });
  } catch {
    return null;
  }
}

export async function connectExtensionWallet(params: {
  cngnCode: string;
  cngnIssuer: string;
  eurcIssuer?: string;
  horizonUrl?: string;
}): Promise<ExtensionWalletState> {
  const conn = await isConnected();
  if (!conn.isConnected) {
    throw new Error(
      'Freighter / Varial browser wallet not detected. Install Freighter (freighter.app) or use Passkey Smart Account.',
    );
  }
  const access = await requestAccess();
  if (access.error || !access.address) {
    throw new Error(
      typeof access.error === 'string'
        ? access.error
        : access.error?.message || 'Wallet connection was rejected.',
    );
  }
  return await fetchExtensionWalletState({ ...params, publicKey: access.address });
}

/**
 * Adds the official cNGN trustline (and funds XLM via Testnet Friendbot if account is brand-new),
 * signed non-custodially inside Freighter / Varial.
 */
export async function addCngnTrustlineWithExtension(params: {
  publicKey: string;
  cngnCode: string;
  cngnIssuer: string;
  passphrase: string;
  horizonUrl?: string;
}): Promise<string> {
  const horizon = new Horizon.Server(params.horizonUrl ?? DEFAULT_HORIZON_URL);
  let account: Horizon.AccountResponse;
  try {
    account = await horizon.loadAccount(params.publicKey);
  } catch {
    const fb = await fetch(
      `https://friendbot.stellar.org/?addr=${encodeURIComponent(params.publicKey)}`,
    );
    if (!fb.ok) throw new Error('Account not funded on Stellar Testnet and Friendbot failed.');
    account = await horizon.loadAccount(params.publicKey);
  }

  const tx = new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: params.passphrase,
  })
    .addOperation(
      Operation.changeTrust({
        asset: new Asset(params.cngnCode, params.cngnIssuer),
      }),
    )
    .setTimeout(60)
    .build();

  const signed = await signTransaction(tx.toXDR(), {
    networkPassphrase: params.passphrase,
    address: params.publicKey,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string'
        ? signed.error
        : signed.error?.message || 'Trustline signature was rejected in wallet.',
    );
  }

  const submitted = await horizon.submitTransaction(
    TransactionBuilder.fromXDR(signed.signedTxXdr, params.passphrase),
  );
  return submitted.hash;
}

/**
 * Adds the Testnet EURC trustline inside Freighter / Varial so the user can
 * receive Testnet EURC and run atomic SDEX EURC -> exact cNGN swaps.
 */
export async function addEurcTrustlineWithExtension(params: {
  publicKey: string;
  eurcIssuer: string;
  passphrase: string;
  horizonUrl?: string;
}): Promise<string> {
  const horizon = new Horizon.Server(params.horizonUrl ?? DEFAULT_HORIZON_URL);
  const account = await horizon.loadAccount(params.publicKey);
  const tx = new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: params.passphrase,
  })
    .addOperation(
      Operation.changeTrust({
        asset: new Asset('EURC', params.eurcIssuer),
      }),
    )
    .setTimeout(60)
    .build();

  const signed = await signTransaction(tx.toXDR(), {
    networkPassphrase: params.passphrase,
    address: params.publicKey,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string'
        ? signed.error
        : signed.error?.message || 'EURC trustline signature was rejected in wallet.',
    );
  }
  const submitted = await horizon.submitTransaction(
    TransactionBuilder.fromXDR(signed.signedTxXdr, params.passphrase),
  );
  return submitted.hash;
}

/**
 * Signs a MeterEscrow.lock (or cNGN SAC transfer) SorobanAuthorizationEntry using Freighter / Varial.
 * Zero private keys ever touch localStorage or the server.
 */
export async function signX402AuthEntryWithExtension(params: {
  requirements: X402PaymentRequirements;
  publicKey: string;
  rpcUrl: string;
  passphrase: string;
}): Promise<{ authEntryXdr: string; signerPublicKey: string; expirationLedger: number }> {
  const { requirements, publicKey, rpcUrl, passphrase } = params;
  const server = new rpc.Server(rpcUrl);
  const facilitatorAccount = await server.getAccount(requirements.payTo);
  const useEscrow = Boolean(requirements.escrowContractId);
  const targetContract = new Contract(
    useEscrow ? requirements.escrowContractId! : requirements.assetContractId,
  );

  const tx = new TransactionBuilder(facilitatorAccount, {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      useEscrow
        ? targetContract.call(
            'lock',
            nativeToScVal(requirements.receiptRef, { type: 'string' }),
            new Address(publicKey).toScVal(),
            new Address(requirements.payTo).toScVal(),
            new Address(requirements.assetContractId).toScVal(),
            nativeToScVal(BigInt(requirements.amountStroops), { type: 'i128' }),
            nativeToScVal(requirements.escrowTtlLedgers ?? 60, { type: 'u32' }),
          )
        : targetContract.call(
            'transfer',
            new Address(publicKey).toScVal(),
            new Address(requirements.payTo).toScVal(),
            nativeToScVal(BigInt(requirements.amountStroops), { type: 'i128' }),
          ),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Soroban simulation failed: ${sim.error}`);
  }
  const authEntries = sim.result?.auth;
  if (!authEntries || authEntries.length === 0) {
    throw new Error('No Soroban authorization entry returned by simulation');
  }

  const expirationLedger = requirements.validUntilLedger;
  const signedEntry = await authorizeEntry(
    authEntries[0],
    async (preimage: xdr.HashIdPreimage) => {
      const res = await signAuthEntry(preimage.toXDR('base64'), {
        networkPassphrase: passphrase,
        address: publicKey,
      });
      if (res.error || !res.signedAuthEntry) {
        throw new Error(
          typeof res.error === 'string'
            ? res.error
            : res.error?.message || 'Auth entry signature was rejected in wallet.',
        );
      }
      return base64ToUint8Array(res.signedAuthEntry);
    },
    expirationLedger,
    passphrase,
  );

  return {
    authEntryXdr: signedEntry.toXDR('base64'),
    signerPublicKey: publicKey,
    expirationLedger,
  };
}

/**
 * Signs an atomic SDEX pathPaymentStrictReceive (EURC -> exact cNGN) inside Freighter / Varial.
 */
export async function signAtomicPathPaymentWithExtension(params: {
  requirements: X402PaymentRequirements;
  publicKey: string;
  passphrase: string;
  horizonUrl?: string;
}): Promise<{ innerTxXdr: string; signerPublicKey: string }> {
  const { requirements, publicKey, passphrase } = params;
  if (
    !requirements.destAssetCode ||
    !requirements.destAssetIssuer ||
    !requirements.sendMax ||
    !requirements.amountNgn
  ) {
    throw new Error('Missing SDEX path payment parameters in 402 challenge');
  }
  const horizon = new Horizon.Server(params.horizonUrl ?? DEFAULT_HORIZON_URL);
  const buyerAccount = await horizon.loadAccount(publicKey);

  const tx = new TransactionBuilder(buyerAccount, {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: new Asset(requirements.assetCode, requirements.assetIssuer),
        sendMax: requirements.sendMax,
        destination: requirements.payTo,
        destAsset: new Asset(requirements.destAssetCode, requirements.destAssetIssuer),
        destAmount: requirements.amountNgn,
        path: [],
      }),
    )
    .setTimeout(120)
    .build();

  const signed = await signTransaction(tx.toXDR(), {
    networkPassphrase: passphrase,
    address: publicKey,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string'
        ? signed.error
        : signed.error?.message || 'Swap signature was rejected in wallet.',
    );
  }
  return {
    innerTxXdr: signed.signedTxXdr,
    signerPublicKey: publicKey,
  };
}

/**
 * Non-custodial SEP-41 SAC transfer from the user's Freighter / Varial G-wallet
 * directly into their Passkey Smart Account (C...). Signed in the wallet extension.
 */
export async function bridgeExtensionWalletToPasskey(params: {
  fromPublicKey: string;
  passkeyContractId: string;
  sacContractId: string;
  amountCngn: number;
  rpcUrl: string;
  passphrase: string;
}): Promise<{ txHash: string; explorerUrl: string }> {
  const server = new rpc.Server(params.rpcUrl);
  const sourceAccount = await server.getAccount(params.fromPublicKey);
  const sac = new Contract(params.sacContractId);
  const stroops = BigInt(Math.round(params.amountCngn * 1e7));

  const rawTx = new TransactionBuilder(sourceAccount, {
    fee: '100000',
    networkPassphrase: params.passphrase,
  })
    .addOperation(
      sac.call(
        'transfer',
        new Address(params.fromPublicKey).toScVal(),
        new Address(params.passkeyContractId).toScVal(),
        nativeToScVal(stroops, { type: 'i128' }),
      ),
    )
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(rawTx);
  const signed = await signTransaction(prepared.toXDR(), {
    networkPassphrase: params.passphrase,
    address: params.fromPublicKey,
  });
  if (signed.error || !signed.signedTxXdr) {
    throw new Error(
      typeof signed.error === 'string'
        ? signed.error
        : signed.error?.message || 'Bridge transfer was rejected in wallet.',
    );
  }

  const sent = await server.sendTransaction(
    TransactionBuilder.fromXDR(signed.signedTxXdr, params.passphrase),
  );
  if (sent.status === 'ERROR') {
    throw new Error(`Bridge transfer failed: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const st = await server.getTransaction(sent.hash);
    if (st.status === 'SUCCESS') {
      return {
        txHash: sent.hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
      };
    }
    if (st.status === 'FAILED') {
      throw new Error(`Bridge transaction failed on-chain: ${sent.hash}`);
    }
  }
  throw new Error(`Timed out confirming bridge tx ${sent.hash}`);
}

