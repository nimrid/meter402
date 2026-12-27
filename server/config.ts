import 'dotenv/config';
import path from 'node:path';

export const config = {
  port: Number(process.env.PORT ?? 4020),
  stellar: {
    network: process.env.STELLAR_NETWORK ?? 'testnet',
    horizonUrl: process.env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org',
    rpcUrl: process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org',
    passphrase: process.env.STELLAR_NETWORK_PASSPHRASE ?? 'Test SDF Network ; September 2015',
    demoMode: (process.env.CNGN_DEMO_MODE ?? 'true').toLowerCase() !== 'false',
    assetCode: process.env.CNGN_CODE ?? 'CNGN',
    officialTestnetIssuer:
      process.env.CNGN_OFFICIAL_TESTNET_ISSUER ?? 'GBHN3ODJZO6M5IEFHQLWL57GOHSDVEZAKNW2W3PWTKSGKU3NNVU5QY43',
    officialMainnetIssuer:
      process.env.CNGN_OFFICIAL_MAINNET_ISSUER ?? 'GCDDBNX6SIZSQPJ6V6C2J4QV5ZF5M4APYHVPWY5HGL6333REPJ6B6LKY',
    meterEscrowContractId:
      process.env.METER_ESCROW_CONTRACT_ID ?? 'CC2GA76PXR6362PZBVVZWP3DF6BFVAWORI7FBVBMOFL7ME2PS2UYULJ4',
  },
  vtpass: {
    baseUrl: (process.env.VTPASS_BASE_URL ?? 'https://sandbox.vtpass.com/api').replace(/\/$/, ''),
    apiKey: process.env.VTPASS_API_KEY ?? '',
    publicKey: process.env.VTPASS_PUBLIC_KEY ?? '',
    secretKey: process.env.VTPASS_SECRET_KEY ?? '',
  },
  paths: {
    dataDir: path.resolve(process.cwd(), 'data'),
    receiptsFile: path.resolve(process.cwd(), 'data', 'receipts.json'),
    testnetStateFile: path.resolve(process.cwd(), 'data', 'testnet-state.json'),
  },
};

