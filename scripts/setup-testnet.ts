import { getPublicWalletSnapshot } from '../server/stellar.js';

async function main() {
  console.log('Setting up Meter402 on Stellar Testnet...');
  const snap = await getPublicWalletSnapshot();
  console.log('\n✅ Meter402 Testnet Ready');
  console.log('─────────────────────────────────────────');
  console.log(`cNGN Asset:      ${snap.assetCode}`);
  console.log(`Demo Issuer:     ${snap.issuerPublic}`);
  console.log(`SAC Contract ID: ${snap.sacContractId}`);
  console.log(`Merchant:        ${snap.merchantPublic} (${snap.merchantCngnBalance} cNGN)`);
  console.log(`Demo Buyer:      ${snap.demoBuyer.publicKey} (${snap.demoBuyer.cngnBalance} cNGN)`);
  console.log(`Explorer:        ${snap.contractExplorerUrl}`);
  console.log('─────────────────────────────────────────\n');
}

main().catch((err) => {
  console.error('Setup failed:', err);
  process.exit(1);
});

