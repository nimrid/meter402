import {
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import type { X402PaymentRequirements } from './api';

/**
 * Signs a single-ledger atomic SDEX pathPaymentStrictReceive transaction
 * swapping buyer's EURC -> exact CNGN delivered to the merchant (with slippage bound).
 * Wrapped in a facilitator FeeBumpTransaction server-side so buyer pays 0 XLM.
 */
export async function signAtomicPathPaymentTx(params: {
  requirements: X402PaymentRequirements;
  buyerSecret: string;
  passphrase: string;
  horizonUrl?: string;
}): Promise<{ innerTxXdr: string; signerPublicKey: string }> {
  const { requirements, buyerSecret, passphrase } = params;
  if (!requirements.destAssetCode || !requirements.destAssetIssuer || !requirements.sendMax || !requirements.amountNgn) {
    throw new Error('Missing SDEX path payment parameters in 402 challenge');
  }
  const buyerKeypair = Keypair.fromSecret(buyerSecret);
  const horizon = new Horizon.Server(params.horizonUrl ?? 'https://horizon-testnet.stellar.org');
  const buyerAccount = await horizon.loadAccount(buyerKeypair.publicKey());

  const sendAsset = new Asset(requirements.assetCode, requirements.assetIssuer);
  const destAsset = new Asset(requirements.destAssetCode, requirements.destAssetIssuer);

  const tx = new TransactionBuilder(buyerAccount, {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset,
        sendMax: requirements.sendMax,
        destination: requirements.payTo,
        destAsset,
        destAmount: requirements.amountNgn,
        path: [],
      }),
    )
    .setTimeout(120)
    .build();

  tx.sign(buyerKeypair);
  return {
    innerTxXdr: tx.toXDR(),
    signerPublicKey: buyerKeypair.publicKey(),
  };
}

/**
 * Builds and signs a genuine SorobanAuthorizationEntry client-side.
 * Only the signed auth entry is sent in the X-PAYMENT HTTP header —
 * the buyer's secret key never leaves the browser.
 */
export async function signSorobanX402AuthEntry(params: {
  requirements: X402PaymentRequirements;
  buyerSecret: string;
  rpcUrl: string;
  passphrase: string;
}): Promise<{ authEntryXdr: string; signerPublicKey: string; expirationLedger: number }> {
  const { requirements, buyerSecret, rpcUrl, passphrase } = params;
  const buyerKeypair = Keypair.fromSecret(buyerSecret);
  const server = new rpc.Server(rpcUrl);

  // Simulate with the facilitator/merchant (payTo) as outer sourceAccount so Soroban
  // emits a standalone `sorobanCredentialsAddress` auth entry for the buyer.
  // The buyer NEVER signs the outer transaction envelope or pays gas fees.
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
            new Address(buyerKeypair.publicKey()).toScVal(),
            new Address(requirements.payTo).toScVal(),
            new Address(requirements.assetContractId).toScVal(),
            nativeToScVal(BigInt(requirements.amountStroops), { type: 'i128' }),
            nativeToScVal(requirements.escrowTtlLedgers ?? 60, { type: 'u32' }),
          )
        : targetContract.call(
            'transfer',
            new Address(buyerKeypair.publicKey()).toScVal(),
            new Address(requirements.payTo).toScVal(),
            nativeToScVal(BigInt(requirements.amountStroops), { type: 'i128' }),
          ),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }

  const authEntries = sim.result?.auth;
  if (!authEntries || authEntries.length === 0) {
    throw new Error('No Soroban authorization entry returned by simulation');
  }

  const expirationLedger = requirements.validUntilLedger;
  const signedEntry = await authorizeEntry(
    authEntries[0],
    buyerKeypair,
    expirationLedger,
    passphrase,
  );

  return {
    authEntryXdr: signedEntry.toXDR('base64'),
    signerPublicKey: buyerKeypair.publicKey(),
    expirationLedger,
  };
}

