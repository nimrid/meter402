import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';

interface Args {
  api: string;
  kind: 'electricity' | 'airtime';
  serviceId: string;
  target: string;
  amount: number;
  phone: string;
}

function parseArgs(): Args {
  const raw = process.argv.slice(2);
  const get = (flag: string, fallback: string) => {
    const idx = raw.indexOf(flag);
    return idx >= 0 && raw[idx + 1] ? raw[idx + 1] : fallback;
  };
  const kind = get('--kind', 'electricity') === 'airtime' ? 'airtime' : 'electricity';
  return {
    api: get('--api', 'http://127.0.0.1:4020').replace(/\/$/, ''),
    kind,
    serviceId: get('--service', kind === 'electricity' ? 'ikeja-electric' : 'mtn'),
    target: get('--target', kind === 'electricity' ? '1111111111111' : '08011111111'),
    amount: Number(get('--amount', kind === 'electricity' ? '1000' : '100')),
    phone: get('--phone', '08011111111'),
  };
}

async function main() {
  const args = parseArgs();

  // 1. Discover Meter402 capabilities via /.well-known/x402.json
  const manifestRes = await fetch(`${args.api}/.well-known/x402.json`);
  if (!manifestRes.ok) throw new Error(`Failed to fetch x402 manifest (${manifestRes.status})`);
  const manifest = (await manifestRes.json()) as {
    name: string;
    network: string;
    scheme: string;
    asset: { code: string; contractId: string };
  };

  console.log(`[agent] Discovered ${manifest.name} (${manifest.network}, ${manifest.scheme}, ${manifest.asset.code})`);

  // Load headless agent keypair strictly from AGENT_SECRET_KEY env var (non-custodial; server never exposes buyer keys)
  const statusRes = await fetch(`${args.api}/api/status`);
  if (!statusRes.ok) throw new Error(`Failed to fetch /api/status (${statusRes.status})`);
  const status = (await statusRes.json()) as {
    wallet: { rpcUrl: string; passphrase: string };
  };

  const agentSecret = process.env.AGENT_SECRET_KEY;
  if (!agentSecret) {
    throw new Error(
      'Set AGENT_SECRET_KEY=S... in your environment to run the headless CLI agent (Meter402 never exposes private keys over HTTP).',
    );
  }
  const agentKeypair = Keypair.fromSecret(agentSecret);

  const payload = {
    serviceId: args.serviceId,
    target: args.target,
    amount: args.amount,
    ...(args.kind === 'electricity' ? { phone: args.phone } : {}),
  };

  // 2. Request resource -> expect HTTP 402 Payment Required
  const endpoint = `${args.api}/api/vend/${args.kind}`;
  console.log(`[agent] POST ${endpoint} (${args.serviceId}, ${args.target}, ₦${args.amount})`);
  const challengeRes = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (challengeRes.status !== 402) {
    throw new Error(`Expected HTTP 402 challenge, got ${challengeRes.status}: ${await challengeRes.text()}`);
  }

  const challengeBody = (await challengeRes.json()) as {
    accepts: Array<{
      assetContractId: string;
      payTo: string;
      escrowContractId?: string;
      escrowTtlLedgers?: number;
      amount: string;
      amountStroops: string;
      receiptRef: string;
      validUntilLedger: number;
    }>;
  };
  const req = challengeBody.accepts[0];
  console.log(`[agent] HTTP 402 received -> ${req.amount} ${manifest.asset.code} (ref ${req.receiptRef}, expires L${req.validUntilLedger})`);

  // 3. Simulate with facilitator (payTo) as outer sourceAccount & sign standalone Soroban auth entry
  const server = new rpc.Server(status.wallet.rpcUrl);
  const facilitatorAccount = await server.getAccount(req.payTo);
  const useEscrow = Boolean(req.escrowContractId);
  const targetContract = new Contract(useEscrow ? req.escrowContractId! : req.assetContractId);

  const simTx = new TransactionBuilder(facilitatorAccount, {
    fee: '100',
    networkPassphrase: status.wallet.passphrase,
  })
    .addOperation(
      useEscrow
        ? targetContract.call(
            'lock',
            nativeToScVal(req.receiptRef, { type: 'string' }),
            new Address(agentKeypair.publicKey()).toScVal(),
            new Address(req.payTo).toScVal(),
            new Address(req.assetContractId).toScVal(),
            nativeToScVal(BigInt(req.amountStroops), { type: 'i128' }),
            nativeToScVal(req.escrowTtlLedgers ?? 60, { type: 'u32' }),
          )
        : targetContract.call(
            'transfer',
            new Address(agentKeypair.publicKey()).toScVal(),
            new Address(req.payTo).toScVal(),
            nativeToScVal(BigInt(req.amountStroops), { type: 'i128' }),
          ),
    )
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(simTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }

  const signedEntry = await authorizeEntry(
    sim.result!.auth![0],
    agentKeypair,
    req.validUntilLedger,
    status.wallet.passphrase,
  );
  console.log(`[agent] Signed sorobanCredentialsAddress auth entry as ${agentKeypair.publicKey().slice(0, 8)}...`);

  // 4. Retry request with standard PAYMENT-SIGNATURE header
  const xPayment = Buffer.from(
    JSON.stringify({
      x402Version: 1,
      scheme: 'exact',
      authEntryXdr: signedEntry.toXDR('base64'),
      receiptRef: req.receiptRef,
    }),
  ).toString('base64');

  const settleRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'PAYMENT-SIGNATURE': xPayment,
    },
    body: JSON.stringify({ ...payload, receiptRef: req.receiptRef }),
  });

  const result = (await settleRes.json()) as {
    ok: boolean;
    refunded?: boolean;
    receipt?: Record<string, unknown>;
    error?: string;
    message?: string;
  };

  console.log(`\n[agent] HTTP ${settleRes.status} RESULT:`);
  console.log(JSON.stringify(result.receipt ?? result, null, 2));
}

main().catch((err) => {
  console.error('[agent] ERROR:', err instanceof Error ? err.message : err);
  process.exit(1);
});

