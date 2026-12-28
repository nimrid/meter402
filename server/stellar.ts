import fs from 'node:fs';
import {
  Address,
  Asset,
  Contract,
  FeeBumpTransaction,
  Horizon,
  Keypair,
  Memo,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { config } from './config.js';
import { getEurNgnRate } from './fx.js';
import type { PaymentAsset, TestnetState } from './types.js';

export const OFFICIAL_EURC_TESTNET_ISSUER = 'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO';
export const SMART_ACCOUNT_WASM_HASH_V080 =
  'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
export const WEBAUTHN_VERIFIER_TESTNET =
  'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F';
export const ED25519_VERIFIER_TESTNET =
  'CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4';
export const SPENDING_LIMIT_POLICY_TESTNET =
  'CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5';

const horizon = new Horizon.Server(config.stellar.horizonUrl);
const sorobanRpc = new rpc.Server(config.stellar.rpcUrl);

let cachedState: TestnetState | null = null;
let initPromise: Promise<TestnetState> | null = null;

// In-process async mutex serializing all merchantSecret-signed submissions to prevent Stellar tx_bad_seq collisions
let merchantTxTail: Promise<void> = Promise.resolve();
async function withMerchantTxLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  const prev = merchantTxTail;
  merchantTxTail = prev.then(() => next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function ensureDataDir() {
  if (!fs.existsSync(config.paths.dataDir)) {
    fs.mkdirSync(config.paths.dataDir, { recursive: true });
  }
}

export function explorerTxUrl(txHash: string): string {
  const net = config.stellar.network === 'mainnet' ? 'public' : 'testnet';
  return `https://stellar.expert/explorer/${net}/tx/${txHash}`;
}

export function explorerAccountUrl(address: string): string {
  const net = config.stellar.network === 'mainnet' ? 'public' : 'testnet';
  return `https://stellar.expert/explorer/${net}/account/${address}`;
}

export function explorerContractUrl(contractId: string): string {
  const net = config.stellar.network === 'mainnet' ? 'public' : 'testnet';
  return `https://stellar.expert/explorer/${net}/contract/${contractId}`;
}

export function amountToStroops(amount: number | string): bigint {
  const num = typeof amount === 'string' ? Number(amount) : amount;
  return BigInt(Math.round(num * 1e7));
}

async function fundWithFriendbot(publicKey: string): Promise<void> {
  const url = `https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Friendbot funding failed for ${publicKey}: ${res.status} ${text}`);
  }
}

async function submitClassicTx(
  sourceKeypair: Keypair,
  operations: xdr.Operation[],
  memoText?: string,
): Promise<string> {
  const account = await horizon.loadAccount(sourceKeypair.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: '1000',
    networkPassphrase: config.stellar.passphrase,
  });
  for (const op of operations) {
    builder.addOperation(op);
  }
  if (memoText) {
    builder.addMemo(Memo.text(memoText.slice(0, 28)));
  }
  const tx = builder.setTimeout(60).build();
  tx.sign(sourceKeypair);
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}

async function ensureSacDeployed(
  sponsorKeypair: Keypair,
  asset: Asset,
): Promise<string> {
  const contractId = asset.contractId(config.stellar.passphrase);
  try {
    await sorobanRpc.getContractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance());
    return contractId;
  } catch {
    // Contract not yet wrapped — deploy SAC via Soroban
  }

  const account = await sorobanRpc.getAccount(sponsorKeypair.publicKey());
  const rawTx = new TransactionBuilder(account, {
    fee: '10000',
    networkPassphrase: config.stellar.passphrase,
  })
    .addOperation(Operation.createStellarAssetContract({ asset }))
    .setTimeout(60)
    .build();

  const prepared = await sorobanRpc.prepareTransaction(rawTx);
  prepared.sign(sponsorKeypair);
  const sent = await sorobanRpc.sendTransaction(prepared);

  if (sent.status === 'ERROR') {
    throw new Error(`Failed to deploy cNGN SAC: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const status = await sorobanRpc.getTransaction(sent.hash);
    if (status.status === 'SUCCESS') return contractId;
    if (status.status === 'FAILED') {
      throw new Error(`SAC deployment tx failed: ${sent.hash}`);
    }
  }
  throw new Error('Timed out waiting for SAC deployment');
}

async function ensureSdexMaker(state: TestnetState): Promise<void> {
  if (state.makerPublic && state.makerSecret) return;
  console.log('[meter402] Seeding live SDEX EURC/CNGN market-maker offer on Stellar Testnet...');
  const maker = Keypair.random();
  await fundWithFriendbot(maker.publicKey());
  const cngnIssuer = Keypair.fromSecret(state.issuerSecret);
  const eurcIssuer = Keypair.fromSecret(state.eurcIssuerSecret!);
  const cngnAsset = new Asset(state.assetCode, state.issuerPublic);
  const eurcAsset = new Asset('EURC', state.eurcIssuerPublic!);
  await submitClassicTx(maker, [
    Operation.changeTrust({ asset: cngnAsset }),
    Operation.changeTrust({ asset: eurcAsset }),
  ]);
  await submitClassicTx(cngnIssuer, [
    Operation.payment({ destination: maker.publicKey(), asset: cngnAsset, amount: '500000' }),
  ]);
  await submitClassicTx(eurcIssuer, [
    Operation.payment({ destination: maker.publicKey(), asset: eurcAsset, amount: '500' }),
  ]);
  const fx = await getEurNgnRate();
  // Bid-ask spread: buy EURC @ 0.995*rate, sell EURC @ 1.005*rate (never self-crosses!)
  const priceCngnInEurc = (1 / (fx.rate * 0.995)).toFixed(7);
  const priceEurcInCngn = (fx.rate * 1.005).toFixed(7);
  await submitClassicTx(maker, [
    Operation.manageSellOffer({
      selling: cngnAsset,
      buying: eurcAsset,
      amount: '250000',
      price: priceCngnInEurc,
    }),
    Operation.manageSellOffer({
      selling: eurcAsset,
      buying: cngnAsset,
      amount: '250',
      price: priceEurcInCngn,
    }),
  ]);
  state.makerPublic = maker.publicKey();
  state.makerSecret = maker.secret();
  state.sdexRateEurNgn = fx.rate;

  fs.writeFileSync(config.paths.testnetStateFile, JSON.stringify(state, null, 2));
  console.log(`[meter402] SDEX Maker ready: ${maker.publicKey()} (bid ${priceCngnInEurc} / ask ${priceEurcInCngn})`);
}

async function bootstrapTestnetState(): Promise<TestnetState> {
  ensureDataDir();

  if (fs.existsSync(config.paths.testnetStateFile)) {
    const raw = fs.readFileSync(config.paths.testnetStateFile, 'utf8');
    const parsed = JSON.parse(raw) as TestnetState;
    // Verify merchant account still exists on testnet (handles quarterly testnet resets!)
    let merchantExists = false;
    try {
      await horizon.loadAccount(parsed.merchantPublic);
      merchantExists = true;
    } catch {
      console.log('[meter402] Previous testnet state expired (reset?). Re-bootstrapping...');
    }

    if (merchantExists) {
      // Seamlessly add EURC SAC if upgrading an existing testnet state file
      if (!parsed.eurcSacContractId || !parsed.eurcIssuerPublic || !parsed.eurcIssuerSecret) {
        console.log('[meter402] Upgrading testnet state with demo EURC SAC...');
        const merchant = Keypair.fromSecret(parsed.merchantSecret);
        const buyer = Keypair.fromSecret(parsed.buyerSecret);
        const eurcIssuer = Keypair.random();
        await fundWithFriendbot(eurcIssuer.publicKey());
        const eurcAsset = new Asset('EURC', eurcIssuer.publicKey());
        await submitClassicTx(merchant, [Operation.changeTrust({ asset: eurcAsset })]);
        await submitClassicTx(buyer, [Operation.changeTrust({ asset: eurcAsset })]);
        await submitClassicTx(eurcIssuer, [
          Operation.payment({ destination: buyer.publicKey(), asset: eurcAsset, amount: '500' }),
          Operation.payment({ destination: merchant.publicKey(), asset: eurcAsset, amount: '250' }),
        ]);
        const eurcSacContractId = await ensureSacDeployed(merchant, eurcAsset);
        parsed.eurcIssuerPublic = eurcIssuer.publicKey();
        parsed.eurcIssuerSecret = eurcIssuer.secret();
        parsed.eurcSacContractId = eurcSacContractId;
        fs.writeFileSync(config.paths.testnetStateFile, JSON.stringify(parsed, null, 2));
        console.log(`[meter402] Ready! EURC SAC: ${eurcSacContractId}`);
      }
      // Seamlessly seed a real SDEX EURC <-> CNGN orderbook maker on Stellar Testnet
      await ensureSdexMaker(parsed);
      // Ensure dedicated Agent Ed25519 keypair exists (External signer — needs 0 XLM)
      if (!parsed.agentPublic || !parsed.agentSecret) {
        const agentKp = process.env.AGENT_SECRET_KEY
    ? Keypair.fromSecret(process.env.AGENT_SECRET_KEY)
    : Keypair.random();
        parsed.agentPublic = agentKp.publicKey();
        parsed.agentSecret = agentKp.secret();
        fs.writeFileSync(config.paths.testnetStateFile, JSON.stringify(parsed, null, 2));
      }
      cachedState = parsed;
      return parsed;
    }
  }

  console.log('[meter402] Bootstrapping fresh Stellar Testnet accounts + cNGN SAC...');
  const issuer = Keypair.random();
  const merchant = process.env.MERCHANT_SECRET_KEY
    ? Keypair.fromSecret(process.env.MERCHANT_SECRET_KEY)
    : Keypair.random();
  const buyer = Keypair.random();

  await Promise.all([
    fundWithFriendbot(issuer.publicKey()),
    horizon.loadAccount(merchant.publicKey()).catch(() => fundWithFriendbot(merchant.publicKey())),
    fundWithFriendbot(buyer.publicKey()),
  ]);

  const cngnAsset = new Asset(config.stellar.assetCode, issuer.publicKey());
  const officialCngnAsset = new Asset(
    config.stellar.assetCode,
    config.stellar.officialTestnetIssuer,
  );

  // Establish trustlines for merchant (both demo & official cNGN so official cNGN SAC transfers never fail with Error #13) & buyer
  await submitClassicTx(merchant, [
    Operation.changeTrust({ asset: cngnAsset }),
    Operation.changeTrust({ asset: officialCngnAsset }),
  ]);
  await submitClassicTx(buyer, [
    Operation.changeTrust({ asset: cngnAsset }),
    Operation.changeTrust({ asset: officialCngnAsset }),
  ]);

  // Seed buyer with 250,000 cNGN and merchant with 50,000 cNGN (refund float)
  await submitClassicTx(issuer, [
    Operation.payment({
      destination: buyer.publicKey(),
      asset: cngnAsset,
      amount: '250000',
    }),
    Operation.payment({
      destination: merchant.publicKey(),
      asset: cngnAsset,
      amount: '50000',
    }),
  ]);

  // Wrap classic asset into a Soroban Stellar Asset Contract (SEP-41) for real x402 auth-entry transfers
  const sacContractId = await ensureSacDeployed(merchant, cngnAsset);

  // Also deploy a demo EURC SAC for Diaspora cross-currency clearing (EURC -> NGN/cNGN power)
  const eurcIssuer = Keypair.random();
  await fundWithFriendbot(eurcIssuer.publicKey());
  const eurcAsset = new Asset('EURC', eurcIssuer.publicKey());
  await submitClassicTx(merchant, [Operation.changeTrust({ asset: eurcAsset })]);
  await submitClassicTx(buyer, [Operation.changeTrust({ asset: eurcAsset })]);
  await submitClassicTx(eurcIssuer, [
    Operation.payment({ destination: buyer.publicKey(), asset: eurcAsset, amount: '500' }),
    Operation.payment({ destination: merchant.publicKey(), asset: eurcAsset, amount: '250' }),
  ]);
  const eurcSacContractId = await ensureSacDeployed(merchant, eurcAsset);

  const agentKp = process.env.AGENT_SECRET_KEY
    ? Keypair.fromSecret(process.env.AGENT_SECRET_KEY)
    : Keypair.random();
  const state: TestnetState = {
    network: config.stellar.network,
    assetCode: config.stellar.assetCode,
    issuerPublic: issuer.publicKey(),
    issuerSecret: issuer.secret(),
    merchantPublic: merchant.publicKey(),
    merchantSecret: merchant.secret(),
    buyerPublic: buyer.publicKey(),
    buyerSecret: buyer.secret(),
    sacContractId,
    eurcIssuerPublic: eurcIssuer.publicKey(),
    eurcIssuerSecret: eurcIssuer.secret(),
    eurcSacContractId,
    agentPublic: agentKp.publicKey(),
    agentSecret: agentKp.secret(),
    createdAt: new Date().toISOString(),
    demoAsset: true,
  };

  if (!config.stellar.demoMode) {
    // Ensure official cNGN SAC is also deployed and merchant has official cNGN trustline
    await ensureSacDeployed(merchant, officialCngnAsset).catch(() => undefined);
  }

  fs.writeFileSync(config.paths.testnetStateFile, JSON.stringify(state, null, 2));
  await ensureSdexMaker(state);
  cachedState = state;
  console.log(`[meter402] Ready! cNGN SAC: ${sacContractId}`);
  return state;
}

export async function getTestnetState(): Promise<TestnetState> {
  if (cachedState) return cachedState;
  if (!initPromise) {
    initPromise = bootstrapTestnetState().finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

export async function getLatestLedger(): Promise<number> {
  const latest = await sorobanRpc.getLatestLedger();
  return latest.sequence;
}

export async function getAssetBalance(
  publicKey: string,
  assetCode: string,
  assetIssuer: string,
): Promise<string> {
  try {
    const account = await horizon.loadAccount(publicKey);
    const line = account.balances.find(
      (b) =>
        b.asset_type !== 'native' &&
        'asset_code' in b &&
        b.asset_code === assetCode &&
        b.asset_issuer === assetIssuer,
    );
    return line && 'balance' in line ? Number(line.balance).toFixed(2) : '0.00';
  } catch {
    return '0.00';
  }
}

export function getActiveCngnConfig(state: TestnetState): {
  assetCode: string;
  issuerPublic: string;
  sacContractId: string;
  demoAsset: boolean;
} {
  if (!config.stellar.demoMode) {
    const officialAsset = new Asset(config.stellar.assetCode, config.stellar.officialTestnetIssuer);
    return {
      assetCode: config.stellar.assetCode,
      issuerPublic: config.stellar.officialTestnetIssuer,
      sacContractId: officialAsset.contractId(config.stellar.passphrase),
      demoAsset: false,
    };
  }
  return {
    assetCode: state.assetCode,
    issuerPublic: state.issuerPublic,
    sacContractId: state.sacContractId,
    demoAsset: true,
  };
}

export async function getCngnBalance(publicKey: string): Promise<string> {
  const state = await getTestnetState();
  const active = getActiveCngnConfig(state);
  return getAssetBalance(publicKey, active.assetCode, active.issuerPublic);
}

export async function getEurcBalance(publicKey: string): Promise<string> {
  const state = await getTestnetState();
  if (!state.eurcIssuerPublic) return '0.00';
  return getAssetBalance(publicKey, 'EURC', state.eurcIssuerPublic);
}

export async function getXlmBalance(publicKey: string): Promise<string> {
  try {
    const account = await horizon.loadAccount(publicKey);
    const line = account.balances.find((b) => b.asset_type === 'native');
    return line ? Number(line.balance).toFixed(2) : '0.00';
  } catch {
    return '0.00';
  }
}

export async function topUpDemoBuyer(amount = 25000): Promise<string> {
  const state = await getTestnetState();
  const active = getActiveCngnConfig(state);
  if (!active.demoAsset) {
    throw new Error(
      `Using official cNGN (${active.issuerPublic}). Claim 5,000 test cNGN at https://cngn.co/faucet for ${state.buyerPublic}.`,
    );
  }
  const issuer = Keypair.fromSecret(state.issuerSecret);
  const cngnAsset = new Asset(state.assetCode, state.issuerPublic);
  return submitClassicTx(issuer, [
    Operation.payment({
      destination: state.buyerPublic,
      asset: cngnAsset,
      amount: String(amount),
    }),
  ]);
}

function validateAuthEntryMatchesPayment(
  entry: xdr.SorobanAuthorizationEntry,
  expected: {
    sacContractId: string;
    payTo: string;
    amountStroops: bigint;
    latestLedger: number;
  },
): string {
  const credentials = entry.credentials;
  const addrCred =
    credentials.type === 'sorobanCredentialsAddress'
      ? credentials.address
      : credentials.type === 'sorobanCredentialsAddressV2'
        ? credentials.addressV2
        : null;

  if (!addrCred) {
    throw new Error(
      `Auth entry must use address credentials, got ${credentials.type}`,
    );
  }

  const fromAddress = Address.fromScAddress(addrCred.address).toString();
  if (addrCred.signatureExpirationLedger < expected.latestLedger) {
    throw new Error('Signed Soroban auth entry has expired');
  }

  const root = entry.rootInvocation;
  if (root.function.type !== 'sorobanAuthorizedFunctionTypeContractFn') {
    throw new Error('Auth entry must authorize a Soroban contract function');
  }

  const fn = root.function.contractFn;
  const invokedContractId = Address.fromScAddress(fn.contractAddress).toString();
  if (invokedContractId !== expected.sacContractId) {
    throw new Error(`Contract mismatch: expected ${expected.sacContractId}, got ${invokedContractId}`);
  }

  const fnName = fn.functionName.toString();
  if (fnName !== 'transfer') {
    throw new Error(`Function mismatch: expected transfer, got ${fnName}`);
  }

  const args = fn.args;
  if (args.length !== 3) {
    throw new Error(`Expected 3 transfer args (from, to, amount), got ${args.length}`);
  }

  const argFrom = String(scValToNative(args[0]));
  const argTo = String(scValToNative(args[1]));
  const argAmount = BigInt(scValToNative(args[2]));

  if (argFrom !== fromAddress) {
    throw new Error('Transfer "from" address does not match auth entry signer');
  }
  if (argTo !== expected.payTo) {
    throw new Error(`Recipient mismatch: expected ${expected.payTo}, got ${argTo}`);
  }
  if (argAmount !== expected.amountStroops) {
    throw new Error(`Amount mismatch: expected ${expected.amountStroops}, got ${argAmount}`);
  }

  return fromAddress;
}

export function inspectAuthEntryKind(authEntryXdr: string): 'escrow-lock' | 'sac-transfer' {
  try {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(authEntryXdr, 'base64');
    const root = entry.rootInvocation;
    if (root.function.type === 'sorobanAuthorizedFunctionTypeContractFn') {
      const fn = root.function.contractFn;
      const invokedContractId = Address.fromScAddress(fn.contractAddress).toString();
      const fnName = fn.functionName.toString();
      if (
        invokedContractId === config.stellar.meterEscrowContractId &&
        fnName === 'lock'
      ) {
        return 'escrow-lock';
      }
    }
  } catch {
    // Fall through to normal validation error in caller
  }
  return 'sac-transfer';
}

function validateEscrowLockAuthEntry(
  entry: xdr.SorobanAuthorizationEntry,
  expected: {
    escrowContractId: string;
    orderId: string;
    merchant: string;
    tokenContractId: string;
    amountStroops: bigint;
    ttlLedgers: number;
    latestLedger: number;
  },
): string {
  const credentials = entry.credentials;
  const addrCred =
    credentials.type === 'sorobanCredentialsAddress'
      ? credentials.address
      : credentials.type === 'sorobanCredentialsAddressV2'
        ? credentials.addressV2
        : null;
  if (!addrCred) {
    throw new Error(`Escrow auth entry must use address credentials, got ${credentials.type}`);
  }

  const buyerAddress = Address.fromScAddress(addrCred.address).toString();
  if (addrCred.signatureExpirationLedger < expected.latestLedger) {
    throw new Error('Signed MeterEscrow auth entry has expired');
  }

  const root = entry.rootInvocation;
  if (root.function.type !== 'sorobanAuthorizedFunctionTypeContractFn') {
    throw new Error('Escrow auth entry must authorize a Soroban contract function');
  }

  const fn = root.function.contractFn;
  const invokedContractId = Address.fromScAddress(fn.contractAddress).toString();
  if (invokedContractId !== expected.escrowContractId) {
    throw new Error(`Escrow contract mismatch: expected ${expected.escrowContractId}, got ${invokedContractId}`);
  }
  const fnName = fn.functionName.toString();
  if (fnName !== 'lock') {
    throw new Error(`Escrow function mismatch: expected lock, got ${fnName}`);
  }

  const args = fn.args;
  if (args.length !== 6) {
    throw new Error(`Expected 6 MeterEscrow.lock args, got ${args.length}`);
  }

  const argOrderId = String(scValToNative(args[0]));
  const argBuyer = String(scValToNative(args[1]));
  const argMerchant = String(scValToNative(args[2]));
  const argToken = String(scValToNative(args[3]));
  const argAmount = BigInt(scValToNative(args[4]));
  const argTtl = Number(scValToNative(args[5]));

  if (argOrderId !== expected.orderId) {
    throw new Error(`Escrow order_id mismatch: expected ${expected.orderId}, got ${argOrderId}`);
  }
  if (argBuyer !== buyerAddress) {
    throw new Error('Escrow buyer arg does not match auth entry signer');
  }
  if (argMerchant !== expected.merchant) {
    throw new Error(`Escrow merchant mismatch: expected ${expected.merchant}, got ${argMerchant}`);
  }
  if (argToken !== expected.tokenContractId) {
    throw new Error(`Escrow token mismatch: expected ${expected.tokenContractId}, got ${argToken}`);
  }
  if (argAmount !== expected.amountStroops) {
    throw new Error(`Escrow amount mismatch: expected ${expected.amountStroops}, got ${argAmount}`);
  }
  if (argTtl !== expected.ttlLedgers) {
    throw new Error(`Escrow ttl_ledgers mismatch: expected ${expected.ttlLedgers}, got ${argTtl}`);
  }

  return buyerAddress;
}

/**
 * Locks buyer cNGN into the deployed Soroban Rust MeterEscrow contract (`lock`).
 * Sponsored by the facilitator (0 XLM gas for buyer). Funds cannot move to the merchant
 * until `settleMeterEscrow` commits a utility receipt hash, and can be refunded either
 * immediately via `refundMeterEscrow` or permissionlessly by the buyer after TTL expiry.
 */
export async function lockMeterEscrowX402(params: {
  authEntryXdr: string;
  orderId: string;
  amountStroops: bigint;
  ttlLedgers?: number;
}): Promise<{ txHash: string; buyerAddress: string; explorerUrl: string; orderId: string }> {
  return withMerchantTxLock(async () => {
    const state = await getTestnetState();
  const latestLedger = await getLatestLedger();
  const activeCngn = getActiveCngnConfig(state);
  const escrowContractId = config.stellar.meterEscrowContractId;
  const ttlLedgers = params.ttlLedgers ?? 60;
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(params.authEntryXdr, 'base64');

  const buyerAddress = validateEscrowLockAuthEntry(entry, {
    escrowContractId,
    orderId: params.orderId,
    merchant: state.merchantPublic,
    tokenContractId: activeCngn.sacContractId,
    amountStroops: params.amountStroops,
    ttlLedgers,
    latestLedger,
  });

  const sponsor = Keypair.fromSecret(state.merchantSecret);
  const sponsorAccount = await sorobanRpc.getAccount(sponsor.publicKey());

  const lockOp = Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(escrowContractId).toScAddress(),
        functionName: 'lock',
        args: [
          nativeToScVal(params.orderId, { type: 'string' }),
          new Address(buyerAddress).toScVal(),
          new Address(state.merchantPublic).toScVal(),
          new Address(activeCngn.sacContractId).toScVal(),
          nativeToScVal(params.amountStroops, { type: 'i128' }),
          nativeToScVal(ttlLedgers, { type: 'u32' }),
        ],
      }),
    ),
    auth: [entry],
  });

  const rawTx = new TransactionBuilder(sponsorAccount, {
    fee: '100000',
    networkPassphrase: config.stellar.passphrase,
  })
    .addOperation(lockOp)
    .setTimeout(60)
    .build();

  const sim = await sorobanRpc.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`MeterEscrow.lock simulation failed: ${sim.error}`);
  }

  const envelopeTx = rpc.assembleTransaction(rawTx, sim).build();
  envelopeTx.sign(sponsor);

  const sent = await sorobanRpc.sendTransaction(envelopeTx);
  if (sent.status === 'ERROR') {
    throw new Error(`MeterEscrow.lock sendTransaction failed: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const status = await sorobanRpc.getTransaction(sent.hash);
    if (status.status === 'SUCCESS') {
      return {
        txHash: sent.hash,
        buyerAddress,
        explorerUrl: explorerTxUrl(sent.hash),
        orderId: params.orderId,
      };
    }
    if (status.status === 'FAILED') {
      throw new Error(`MeterEscrow.lock failed on-chain: ${sent.hash}`);
    }
  }

  throw new Error(`Timed out confirming MeterEscrow.lock tx ${sent.hash}`);
  });
}

/**
 * Releases locked cNGN from MeterEscrow to the merchant and commits the immutable
 * SHA-256 hash of the VTpass utility token receipt on-chain.
 */
export async function settleMeterEscrow(params: {
  orderId: string;
  receiptHashHex: string;
}): Promise<{ settleTxHash: string; settleExplorerUrl: string; receiptHashHex: string }> {
  return withMerchantTxLock(async () => {
    const state = await getTestnetState();
  const merchant = Keypair.fromSecret(state.merchantSecret);
  const merchantAccount = await sorobanRpc.getAccount(merchant.publicKey());
  const escrow = new Contract(config.stellar.meterEscrowContractId);
  const hashBytes = Buffer.from(params.receiptHashHex, 'hex');

  const rawTx = new TransactionBuilder(merchantAccount, {
    fee: '100000',
    networkPassphrase: config.stellar.passphrase,
  })
    .addOperation(
      escrow.call(
        'settle',
        nativeToScVal(params.orderId, { type: 'string' }),
        nativeToScVal(hashBytes, { type: 'bytes' }),
      ),
    )
    .setTimeout(60)
    .build();

  const prepared = await sorobanRpc.prepareTransaction(rawTx);
  prepared.sign(merchant);
  const sent = await sorobanRpc.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new Error(`MeterEscrow.settle failed: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const st = await sorobanRpc.getTransaction(sent.hash);
    if (st.status === 'SUCCESS') {
      return {
        settleTxHash: sent.hash,
        settleExplorerUrl: explorerTxUrl(sent.hash),
        receiptHashHex: params.receiptHashHex,
      };
    }
    if (st.status === 'FAILED') {
      throw new Error(`MeterEscrow.settle tx failed: ${sent.hash}`);
    }
  }
  throw new Error(`Timed out confirming MeterEscrow.settle ${sent.hash}`);
  });
}

/**
 * Immediately returns locked cNGN from MeterEscrow back to the buyer if VTpass fails.
 */
export async function refundMeterEscrow(params: {
  orderId: string;
}): Promise<{ refundTxHash: string; refundExplorerUrl: string }> {
  return withMerchantTxLock(async () => {
    const state = await getTestnetState();
  const merchant = Keypair.fromSecret(state.merchantSecret);
  const merchantAccount = await sorobanRpc.getAccount(merchant.publicKey());
  const escrow = new Contract(config.stellar.meterEscrowContractId);

  const rawTx = new TransactionBuilder(merchantAccount, {
    fee: '100000',
    networkPassphrase: config.stellar.passphrase,
  })
    .addOperation(
      escrow.call(
        'refund_by_merchant',
        nativeToScVal(params.orderId, { type: 'string' }),
      ),
    )
    .setTimeout(60)
    .build();

  const prepared = await sorobanRpc.prepareTransaction(rawTx);
  prepared.sign(merchant);
  const sent = await sorobanRpc.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new Error(`MeterEscrow.refund_by_merchant failed: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const st = await sorobanRpc.getTransaction(sent.hash);
    if (st.status === 'SUCCESS') {
      return {
        refundTxHash: sent.hash,
        refundExplorerUrl: explorerTxUrl(sent.hash),
      };
    }
    if (st.status === 'FAILED') {
      throw new Error(`MeterEscrow.refund_by_merchant tx failed: ${sent.hash}`);
    }
  }
  throw new Error(`Timed out confirming MeterEscrow.refund_by_merchant ${sent.hash}`);
  });
}

export async function settleX402AuthEntry(params: {
  authEntryXdr: string;
  amountStroops: bigint;
  paymentAsset?: PaymentAsset;
}): Promise<{ txHash: string; buyerAddress: string; explorerUrl: string }> {
  const state = await getTestnetState();
  const latestLedger = await getLatestLedger();
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(params.authEntryXdr, 'base64');

  const isEurc = params.paymentAsset === 'EURC';
  const activeCngn = getActiveCngnConfig(state);
  const expectedContractId = isEurc ? state.eurcSacContractId : activeCngn.sacContractId;
  if (!expectedContractId) {
    throw new Error(`SAC contract not initialized for ${params.paymentAsset ?? 'CNGN'}`);
  }

  const buyerAddress = validateAuthEntryMatchesPayment(entry, {
    sacContractId: expectedContractId,
    payTo: state.merchantPublic,
    amountStroops: params.amountStroops,
    latestLedger,
  });

  // Facilitator (merchant keypair) sponsors transaction fees and submits the user-signed auth entry
  const sponsor = Keypair.fromSecret(state.merchantSecret);
  const sponsorAccount = await sorobanRpc.getAccount(sponsor.publicKey());
  // Build InvokeHostFunction with the buyer's signed SorobanAuthorizationEntry ALREADY attached
  const transferOp = Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(expectedContractId).toScAddress(),
        functionName: 'transfer',
        args: [
          new Address(buyerAddress).toScVal(),
          new Address(state.merchantPublic).toScVal(),
          nativeToScVal(params.amountStroops, { type: 'i128' }),
        ],
      }),
    ),
    auth: [entry],
  });

  const rawTx = new TransactionBuilder(sponsorAccount, {
    fee: '100000',
    networkPassphrase: config.stellar.passphrase,
  })
    .addOperation(transferOp)
    .setTimeout(60)
    .build();

  const sim = await sorobanRpc.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Soroban simulation failed: ${sim.error}`);
  }

  // Reassemble preserving the buyer's exact signed auth entry + simulated sorobanData/resourceFee
  const envelopeTx = rpc.assembleTransaction(rawTx, sim).build();
  envelopeTx.sign(sponsor);

  const sent = await sorobanRpc.sendTransaction(envelopeTx);
  if (sent.status === 'ERROR') {
    throw new Error(`Soroban sendTransaction failed: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const status = await sorobanRpc.getTransaction(sent.hash);
    if (status.status === 'SUCCESS') {
      return {
        txHash: sent.hash,
        buyerAddress,
        explorerUrl: explorerTxUrl(sent.hash),
      };
    }
    if (status.status === 'FAILED') {
      throw new Error(`On-chain x402 settlement failed: ${sent.hash}`);
    }
  }

  throw new Error(`Timed out confirming tx ${sent.hash}`);
}

export async function refundCngnOnFailure(params: {
  buyerAddress: string;
  amountDecimal: string;
  paymentAsset?: PaymentAsset;
}): Promise<{ refundTxHash: string; refundExplorerUrl: string }> {
  const state = await getTestnetState();
  const activeCngn = getActiveCngnConfig(state);
  const merchant = Keypair.fromSecret(state.merchantSecret);
  const isEurc = params.paymentAsset === 'EURC';

  // Soroban C-addresses (Passkey Smart Accounts) must receive refunds via SEP-41 SAC transfer
  if (params.buyerAddress.startsWith('C')) {
    const contractId = isEurc ? state.eurcSacContractId! : activeCngn.sacContractId;
    const txHash = await transferSacFromKeypair({
      fromKeypair: merchant,
      toAddress: params.buyerAddress,
      contractId,
      amountDecimal: params.amountDecimal,
    });
    return {
      refundTxHash: txHash,
      refundExplorerUrl: explorerTxUrl(txHash),
    };
  }

  const refundAsset = isEurc
    ? new Asset('EURC', state.eurcIssuerPublic!)
    : new Asset(activeCngn.assetCode, activeCngn.issuerPublic);

  const hash = await submitClassicTx(merchant, [
    Operation.payment({
      destination: params.buyerAddress,
      asset: refundAsset,
      amount: params.amountDecimal,
    }),
  ]);

  return {
    refundTxHash: hash,
    refundExplorerUrl: explorerTxUrl(hash),
  };
}

/**
 * Transfers a SEP-41 Stellar Asset Contract token from a G-account keypair
 * to any G- or C-address (used to fund or refund Passkey Smart Accounts).
 */
export async function transferSacFromKeypair(params: {
  fromKeypair: Keypair;
  toAddress: string;
  contractId: string;
  amountDecimal: string;
}): Promise<string> {
  const fromAccount = await sorobanRpc.getAccount(params.fromKeypair.publicKey());
  const sac = new Contract(params.contractId);
  const rawTx = new TransactionBuilder(fromAccount, {
    fee: '100000',
    networkPassphrase: config.stellar.passphrase,
  })
    .addOperation(
      sac.call(
        'transfer',
        new Address(params.fromKeypair.publicKey()).toScVal(),
        new Address(params.toAddress).toScVal(),
        nativeToScVal(amountToStroops(params.amountDecimal), { type: 'i128' }),
      ),
    )
    .setTimeout(60)
    .build();

  const prepared = await sorobanRpc.prepareTransaction(rawTx);
  prepared.sign(params.fromKeypair);
  const sent = await sorobanRpc.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    throw new Error(`SAC transfer failed: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const st = await sorobanRpc.getTransaction(sent.hash);
    if (st.status === 'SUCCESS') return sent.hash;
    if (st.status === 'FAILED') throw new Error(`SAC transfer tx failed: ${sent.hash}`);
  }
  throw new Error(`Timed out confirming SAC transfer ${sent.hash}`);
}

/**
 * Reads SEP-41 cNGN SAC balance for any Soroban address (including C-address Passkey Smart Accounts).
 */
export async function getSacCngnBalance(address: string): Promise<string> {
  const state = await getTestnetState();
  const activeCngn = getActiveCngnConfig(state);
  try {
    const readerAccount = await sorobanRpc.getAccount(state.merchantPublic);
    const sac = new Contract(activeCngn.sacContractId);
    const tx = new TransactionBuilder(readerAccount, {
      fee: '100',
      networkPassphrase: config.stellar.passphrase,
    })
      .addOperation(sac.call('balance', new Address(address).toScVal()))
      .setTimeout(30)
      .build();
    const sim = await sorobanRpc.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) {
      return '0.00';
    }
    const stroops = BigInt(scValToNative(sim.result.retval));
    return (Number(stroops) / 1e7).toFixed(2);
  } catch {
    return '0.00';
  }
}

/**
 * Funds a Passkey Smart Account (C...) with cNGN from the demo buyer wallet
 * via a real on-chain SEP-41 SAC transfer so passkey users can immediately pay.
 */
export async function fundPasskeySmartAccount(contractId: string, amountCngn = 1000): Promise<{
  txHash: string;
  explorerUrl: string;
  balance: string;
}> {
  if (!contractId.startsWith('C') || contractId.length !== 56) {
    throw new Error('Invalid Soroban smart account contract ID (expected 56-char C... address)');
  }
  const state = await getTestnetState();
  const activeCngn = getActiveCngnConfig(state);
  const [buyerBal, merchantBal] = await Promise.all([
    getCngnBalance(state.buyerPublic),
    getCngnBalance(state.merchantPublic),
  ]);

  let sourceKeypair: Keypair | null = null;
  if (Number(buyerBal) >= amountCngn) {
    sourceKeypair = Keypair.fromSecret(state.buyerSecret);
  } else if (Number(merchantBal) >= amountCngn) {
    sourceKeypair = Keypair.fromSecret(state.merchantSecret);
  }

  if (!sourceKeypair) {
    throw new Error(
      `Insufficient ${activeCngn.assetCode} float to auto-fund (buyer: ${buyerBal}, merchant: ${merchantBal}). Claim 5,000 official cNGN at https://cngn.co/faucet.`,
    );
  }

  const txHash = await transferSacFromKeypair({
    fromKeypair: sourceKeypair,
    toAddress: contractId,
    contractId: activeCngn.sacContractId,
    amountDecimal: amountCngn.toFixed(2),
  });
  const balance = await getSacCngnBalance(contractId);
  return { txHash, explorerUrl: explorerTxUrl(txHash), balance };
}

const ALLOWED_RELAY_INVOKE_FNS = new Set([
  'add_context_rule',
  'remove_context_rule',
  'update_context_rule_name',
  'update_context_rule_valid_until',
  'add_signer',
  'remove_signer',
  'add_policy',
  'remove_policy',
  'update_policy',
  'lock',
  'claim_expired_refund',
]);

function assertAllowedRelayHostFunction(hostFn: xdr.HostFunction): void {
  if (hostFn.type === 'hostFunctionTypeCreateContractV2') {
    const exec = hostFn.createContractV2.executable;
    if (exec.type !== 'contractExecutableWasm') {
      throw new Error('Relayer only sponsors WASM smart-account deployments');
    }
    const wasmHex = Buffer.from(exec.wasmHash as unknown as Uint8Array).toString('hex');
    if (wasmHex !== SMART_ACCOUNT_WASM_HASH_V080) {
      throw new Error(`Relayer rejected unauthorized WASM hash (${wasmHex.slice(0, 12)}…)`);
    }
    return;
  }
  if (hostFn.type === 'hostFunctionTypeInvokeContract') {
    const fnName = hostFn.invokeContract.functionName.toString();
    if (!ALLOWED_RELAY_INVOKE_FNS.has(fnName)) {
      throw new Error(`Relayer rejected unauthorized contract function "${fnName}"`);
    }
    return;
  }
  throw new Error(`Relayer rejected unauthorized HostFunction type "${hostFn.type}"`);
}

/**
 * Self-hosted fee-sponsoring relayer endpoint compatible with smart-account-kit's
 * RelayerClient.send(func, auth). Strictly whitelists OpenZeppelin v0.8.0 smart-account
 * deployments and admin/escrow calls, serialized via merchant tx lock.
 */
export async function relayHostFunction(params: {
  func: string;
  auth: string[];
}): Promise<{ success: boolean; hash?: string; status?: string; error?: string }> {
  return withMerchantTxLock(async () => {
    try {
      const hostFn = xdr.HostFunction.fromXDR(params.func, 'base64');
      assertAllowedRelayHostFunction(hostFn);

      const state = await getTestnetState();
      const sponsor = Keypair.fromSecret(state.merchantSecret);
      const sponsorAccount = await sorobanRpc.getAccount(sponsor.publicKey());

      const authEntries = (params.auth ?? []).map((a) =>
        xdr.SorobanAuthorizationEntry.fromXDR(a, 'base64'),
      );

    const rawTx = new TransactionBuilder(sponsorAccount, {
      fee: '200000',
      networkPassphrase: config.stellar.passphrase,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: hostFn,
          auth: authEntries,
        }),
      )
      .setTimeout(60)
      .build();

    const sim = await sorobanRpc.simulateTransaction(rawTx);
    if (rpc.Api.isSimulationError(sim)) {
      return { success: false, error: `Relayer simulation failed: ${sim.error}` };
    }

    const assembled = rpc.assembleTransaction(rawTx, sim).build();
    assembled.sign(sponsor);

    const sent = await sorobanRpc.sendTransaction(assembled);
    if (sent.status === 'ERROR') {
      return { success: false, error: `Relayer send failed: ${JSON.stringify(sent.errorResult)}` };
    }

    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1200));
      const st = await sorobanRpc.getTransaction(sent.hash);
      if (st.status === 'SUCCESS') {
        return { success: true, hash: sent.hash, status: 'SUCCESS' };
      }
      if (st.status === 'FAILED') {
        return { success: false, hash: sent.hash, status: 'FAILED', error: 'On-chain transaction failed' };
      }
    }
    return { success: false, hash: sent.hash, error: 'Timed out waiting for relayer confirmation' };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Relayer submission failed',
    };
    }
  });
}

export async function getSdexOrderbookSummary(): Promise<{
  makerPublic?: string;
  seededRateEurNgn?: number;
  bids: Array<{ price: string; amount: string }>;
  asks: Array<{ price: string; amount: string }>;
}> {
  const state = await getTestnetState();
  if (!state.eurcIssuerPublic) {
    return { bids: [], asks: [] };
  }
  const cngnAsset = new Asset(state.assetCode, state.issuerPublic);
  const eurcAsset = new Asset('EURC', state.eurcIssuerPublic);
  try {
    const ob = await horizon.orderbook(cngnAsset, eurcAsset).call();
    return {
      makerPublic: state.makerPublic,
      seededRateEurNgn: state.sdexRateEurNgn,
      bids: ob.bids.slice(0, 3).map((b) => ({ price: b.price, amount: b.amount })),
      asks: ob.asks.slice(0, 3).map((a) => ({ price: a.price, amount: a.amount })),
    };
  } catch {
    return { makerPublic: state.makerPublic, seededRateEurNgn: state.sdexRateEurNgn, bids: [], asks: [] };
  }
}

/**
 * Settles a buyer-signed inner transaction containing an atomic SDEX
 * `pathPaymentStrictReceive` (EURC -> exact CNGN delivered to merchant),
 * wrapped in a facilitator-sponsored fee-bump transaction so the buyer pays 0 XLM gas.
 */
export async function mintTestnetEurcToAddress(
  destinationPublic: string,
  amount = 50,
): Promise<{ txHash: string; explorerUrl: string }> {
  if (config.stellar.network !== 'testnet') {
    throw new Error('Testnet EURC faucet is only available on Stellar Testnet.');
  }
  if (!destinationPublic.startsWith('G') || destinationPublic.length !== 56) {
    throw new Error('Expected a valid 56-character Stellar G… public key.');
  }
  const state = await getTestnetState();
  if (!state.eurcIssuerSecret || !state.eurcIssuerPublic) {
    throw new Error('Testnet EURC issuer not initialized.');
  }
  const eurcIssuer = Keypair.fromSecret(state.eurcIssuerSecret);
  const eurcAsset = new Asset('EURC', state.eurcIssuerPublic);
  const hash = await submitClassicTx(eurcIssuer, [
    Operation.payment({
      destination: destinationPublic,
      asset: eurcAsset,
      amount: amount.toFixed(2),
    }),
  ]);
  return { txHash: hash, explorerUrl: explorerTxUrl(hash) };
}

export async function settleAtomicPathPayment(params: {
  innerTxXdr: string;
  expectedDestAmount: string;
  expectedSendMax: string;
}): Promise<{
  txHash: string;
  buyerAddress: string;
  explorerUrl: string;
  sourceAmountPaid: string;
  destAmountReceived: string;
}> {
  return withMerchantTxLock(async () => {
    const state = await getTestnetState();
    if (!state.eurcIssuerPublic) {
      throw new Error('EURC asset not initialized on testnet');
    }

  const innerTx = TransactionBuilder.fromXDR(params.innerTxXdr, config.stellar.passphrase);
  if (innerTx instanceof FeeBumpTransaction || innerTx.operations.length !== 1) {
    throw new Error('Inner atomic swap transaction must be a regular Transaction with exactly 1 operation');
  }

  const op = innerTx.operations[0];
  if (op.type !== 'pathPaymentStrictReceive') {
    throw new Error(`Expected pathPaymentStrictReceive, got ${op.type}`);
  }
  if (op.destination !== state.merchantPublic) {
    throw new Error(`Destination mismatch: expected ${state.merchantPublic}, got ${op.destination}`);
  }
  if (op.sendAsset.getCode() !== 'EURC' || op.sendAsset.getIssuer() !== state.eurcIssuerPublic) {
    throw new Error('sendAsset must be the configured EURC asset');
  }
  if (op.destAsset.getCode() !== state.assetCode || op.destAsset.getIssuer() !== state.issuerPublic) {
    throw new Error('destAsset must be the configured CNGN asset');
  }
  if (Number(op.destAmount) !== Number(params.expectedDestAmount)) {
    throw new Error(`destAmount mismatch: expected ${params.expectedDestAmount}, got ${op.destAmount}`);
  }
  if (Number(op.sendMax) > Number(params.expectedSendMax) * 1.05) {
    throw new Error('sendMax exceeds acceptable slippage bound');
  }

  const buyerAddress = innerTx.source;
  const sponsor = Keypair.fromSecret(state.merchantSecret);

  // Wrap in a FeeBumpTransaction so the merchant/facilitator pays network fees (buyer pays 0 XLM)
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(
    sponsor,
    '10000',
    innerTx as Parameters<typeof TransactionBuilder.buildFeeBumpTransaction>[2],
    config.stellar.passphrase,
  );
  feeBump.sign(sponsor);

  let submitted: Awaited<ReturnType<typeof horizon.submitTransaction>>;
  try {
    submitted = await horizon.submitTransaction(feeBump);
  } catch (err: unknown) {
    const codes = (
      err as { response?: { data?: { extras?: { result_codes?: { transaction?: string; operations?: string[]; inner_transaction?: string } } } } }
    )?.response?.data?.extras?.result_codes;
    if (codes) {
      const opCodes = (codes.operations ?? []).join(', ');
      if (opCodes.includes('op_no_trust') || opCodes.includes('op_underfunded')) {
        throw new Error(
          `Atomic EURC swap failed (${opCodes}): your Freighter wallet needs a Testnet EURC trustline and balance. Click "Get €50 Testnet EURC" in the top-right Wallet menu.`,
        );
      }
      throw new Error(
        `Stellar Horizon rejected atomic EURC swap (${codes.transaction ?? 'tx_failed'}${opCodes ? `: ${opCodes}` : ''}).`,
      );
    }
    throw err;
  }

  // Read the exact confirmed EURC paid from Horizon operation effects (zero guesswork!)
  let sourceAmountPaid = op.sendMax;
  let destAmountReceived = op.destAmount;
  try {
    const ops = await horizon.operations().forTransaction(submitted.hash).call();
    const pp = ops.records.find((r) => r.type === 'path_payment_strict_receive') as
      | { source_amount?: string; amount?: string }
      | undefined;
    if (pp?.source_amount) sourceAmountPaid = Number(pp.source_amount).toFixed(4);
    if (pp?.amount) destAmountReceived = Number(pp.amount).toFixed(2);
  } catch {
    // Keep op amounts if Horizon effect lookup lags momentarily
  }

  return {
    txHash: submitted.hash,
    buyerAddress,
    explorerUrl: explorerTxUrl(submitted.hash),
    sourceAmountPaid,
    destAmountReceived,
  };
  });
}

export async function refundAtomicCngnToEurc(params: {
  buyerAddress: string;
  cngnAmount: string;
  eurcMinReceive?: string;
}): Promise<{ refundTxHash: string; refundExplorerUrl: string }> {
  const state = await getTestnetState();
  const merchant = Keypair.fromSecret(state.merchantSecret);
  const cngnAsset = new Asset(state.assetCode, state.issuerPublic);
  const eurcAsset = new Asset('EURC', state.eurcIssuerPublic!);

  const hash = await submitClassicTx(merchant, [
    Operation.pathPaymentStrictSend({
      sendAsset: cngnAsset,
      sendAmount: params.cngnAmount,
      destination: params.buyerAddress,
      destAsset: eurcAsset,
      destMin: params.eurcMinReceive ?? '0.01',
      path: [],
    }),
  ]);

  return {
    refundTxHash: hash,
    refundExplorerUrl: explorerTxUrl(hash),
  };
}

export async function getPublicWalletSnapshot() {
  const state = await getTestnetState();
  const activeCngn = getActiveCngnConfig(state);
  const [buyerCngn, buyerEurc, buyerXlm, merchantCngn] = await Promise.all([
    getCngnBalance(state.buyerPublic),
    getEurcBalance(state.buyerPublic),
    getXlmBalance(state.buyerPublic),
    getCngnBalance(state.merchantPublic),
  ]);

  return {
    network: config.stellar.network,
    passphrase: config.stellar.passphrase,
    rpcUrl: config.stellar.rpcUrl,
    assetCode: activeCngn.assetCode,
    issuerPublic: activeCngn.issuerPublic,
    sacContractId: activeCngn.sacContractId,
    contractExplorerUrl: explorerContractUrl(activeCngn.sacContractId),
    eurcIssuerPublic: state.eurcIssuerPublic,
    eurcSacContractId: state.eurcSacContractId,
    eurcContractExplorerUrl: state.eurcSacContractId ? explorerContractUrl(state.eurcSacContractId) : undefined,
    makerPublic: state.makerPublic,
    sdexRateEurNgn: state.sdexRateEurNgn,
    officialEurcTestnetIssuer: OFFICIAL_EURC_TESTNET_ISSUER,
    merchantPublic: state.merchantPublic,
    merchantCngnBalance: merchantCngn,
    demoAsset: activeCngn.demoAsset,
    officialTestnetIssuer: config.stellar.officialTestnetIssuer,
    officialMainnetIssuer: config.stellar.officialMainnetIssuer,
    passkeyConfig: {
      accountWasmHash: SMART_ACCOUNT_WASM_HASH_V080,
      webauthnVerifierAddress: WEBAUTHN_VERIFIER_TESTNET,
      ed25519VerifierAddress: ED25519_VERIFIER_TESTNET,
      spendingLimitPolicyAddress: SPENDING_LIMIT_POLICY_TESTNET,
      agentPublicKey: state.agentPublic,
      relayerUrl: '/api/relayer',
    },
    demoBuyer: {
      publicKey: state.buyerPublic,
      cngnBalance: buyerCngn,
      eurcBalance: buyerEurc,
      xlmBalance: buyerXlm,
      explorerUrl: explorerAccountUrl(state.buyerPublic),
    },
  };
}

