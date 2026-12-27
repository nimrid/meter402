export type VendKind = 'electricity' | 'airtime' | 'data' | 'tv' | 'education' | 'insurance';
export type PaymentAsset = 'CNGN' | 'EURC';

export interface ServiceVariation {
  variationCode: string;
  name: string;
  amount: number;
  fixedPrice: boolean;
}

export interface ServiceOption {
  id: string;
  name: string;
  shortName: string;
  kind: VendKind;
  minAmount: number;
  maxAmount: number;
  tariffNote: string;
  sandboxTestId: string;
  sandboxHint: string;
}

export interface X402PaymentRequirements {
  x402Version: 1;
  scheme: 'exact' | 'soroban-auth-entry' | 'sdex-path-payment';
  settlementMode?: 'soroban-auth-entry' | 'sdex-path-payment';
  network: 'stellar:testnet' | 'stellar:pubnet';
  asset: string; // Standard @x402/stellar field (SEP-41 SAC contract ID)
  maxAmountRequired: string; // Standard @x402/stellar field (stroops)
  assetCode: string;
  assetIssuer: string;
  assetContractId: string;
  destAssetCode?: string;
  destAssetIssuer?: string;
  sendMax?: string;
  payTo: string;
  escrowContractId?: string;
  escrowTtlLedgers?: number;
  amount: string; // Decimal string in cNGN, e.g. "1250.00"
  amountStroops: string; // 7-decimal stroops string
  receiptRef: string;
  resource: string;
  description: string;
  maxTimeoutSeconds: number;
  validUntilLedger: number;
  amountNgn?: string; // Equivalent utility value in NGN / cNGN
  fxRateEurNgn?: number;
  fxSource?: string;
  officialCngnTestnetIssuer: string;
  officialCngnMainnetIssuer: string;
  officialEurcTestnetIssuer?: string;
  demoAsset: boolean;
}

export interface ReceiptRecord {
  id: string;
  requestId: string;
  kind: VendKind;
  serviceId: string;
  serviceName: string;
  variationCode?: string;
  variationName?: string;
  target: string; // Meter number, phone, smartcard, profile ID, or plate number
  customerName?: string;
  amountCngn: string;
  paymentAsset?: PaymentAsset;
  paidAmount?: string;
  settlementScheme?: 'soroban-auth-entry' | 'sdex-path-payment';
  fxRateEurNgn?: number;
  fxSource?: string;
  status: 'settled' | 'refunded' | 'failed';
  providerMode: 'vtpass-sandbox';
  providerCode: string;
  providerMessage: string;
  token?: string; // 20-digit STS electricity token
  units?: string; // kWh string
  buyerAddress: string;
  merchantAddress: string;
  txHash: string;
  refundTxHash?: string;
  explorerUrl: string;
  refundExplorerUrl?: string;
  escrowContractId?: string;
  escrowOrderId?: string;
  escrowLockTxHash?: string;
  escrowLockExplorerUrl?: string;
  escrowReceiptHash?: string;
  createdAt: string;
}

export interface TestnetState {
  network: string;
  assetCode: string;
  issuerPublic: string;
  issuerSecret: string;
  merchantPublic: string;
  merchantSecret: string;
  buyerPublic: string;
  buyerSecret: string;
  sacContractId: string;
  eurcIssuerPublic?: string;
  eurcIssuerSecret?: string;
  eurcSacContractId?: string;
  makerPublic?: string;
  makerSecret?: string;
  sdexOfferId?: string;
  sdexRateEurNgn?: number;
  agentPublic?: string;
  agentSecret?: string;
  createdAt: string;
  demoAsset: boolean;
}

export const SERVICE_CATALOG: ServiceOption[] = [
  {
    id: 'ikeja-electric',
    name: 'Ikeja Electric (IKEDC)',
    shortName: 'IKEDC',
    kind: 'electricity',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: '₦209.50 / kWh · Band A est.',
    sandboxTestId: '1111111111111',
    sandboxHint: 'Test prepaid meter: 1111111111111',
  },
  {
    id: 'eko-electric',
    name: 'Eko Electricity (EKEDC)',
    shortName: 'EKEDC',
    kind: 'electricity',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: '₦209.50 / kWh · Band A est.',
    sandboxTestId: '1111111111111',
    sandboxHint: 'Test prepaid meter: 1111111111111',
  },
  {
    id: 'abuja-electric',
    name: 'Abuja Electricity (AEDC)',
    shortName: 'AEDC',
    kind: 'electricity',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: '₦206.80 / kWh · Band A est.',
    sandboxTestId: '1111111111111',
    sandboxHint: 'Test prepaid meter: 1111111111111',
  },
  {
    id: 'portharcourt-electric',
    name: 'Port Harcourt Electric (PHED)',
    shortName: 'PHED',
    kind: 'electricity',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: '₦206.00 / kWh · Band A est.',
    sandboxTestId: '1111111111111',
    sandboxHint: 'Test prepaid meter: 1111111111111',
  },
  {
    id: 'ibadan-electric',
    name: 'Ibadan Electricity (IBEDC)',
    shortName: 'IBEDC',
    kind: 'electricity',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: '₦205.50 / kWh · Band A est.',
    sandboxTestId: '1111111111111',
    sandboxHint: 'Test prepaid meter: 1111111111111',
  },
  {
    id: 'kano-electric',
    name: 'Kano Electricity (KEDCO)',
    shortName: 'KEDCO',
    kind: 'electricity',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: '₦205.00 / kWh · Band A est.',
    sandboxTestId: '1111111111111',
    sandboxHint: 'Test prepaid meter: 1111111111111',
  },
  {
    id: 'mtn',
    name: 'MTN Nigeria',
    shortName: 'MTN',
    kind: 'airtime',
    minAmount: 50,
    maxAmount: 50000,
    tariffNote: 'Instant VTU · 0% fee',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'airtel',
    name: 'Airtel Nigeria',
    shortName: 'Airtel',
    kind: 'airtime',
    minAmount: 50,
    maxAmount: 50000,
    tariffNote: 'Instant VTU · 0% fee',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'glo',
    name: 'Globacom (Glo)',
    shortName: 'Glo',
    kind: 'airtime',
    minAmount: 50,
    maxAmount: 50000,
    tariffNote: 'Instant VTU · 0% fee',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'etisalat',
    name: '9mobile',
    shortName: '9mobile',
    kind: 'airtime',
    minAmount: 50,
    maxAmount: 50000,
    tariffNote: 'Instant VTU · 0% fee',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  // Data Bundles
  {
    id: 'mtn-data',
    name: 'MTN Data Bundles',
    shortName: 'MTN Data',
    kind: 'data',
    minAmount: 50,
    maxAmount: 100000,
    tariffNote: 'Live VTpass data plans',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'airtel-data',
    name: 'Airtel Data Bundles',
    shortName: 'Airtel Data',
    kind: 'data',
    minAmount: 50,
    maxAmount: 100000,
    tariffNote: 'Live VTpass data plans',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'glo-data',
    name: 'Glo Data Bundles',
    shortName: 'Glo Data',
    kind: 'data',
    minAmount: 50,
    maxAmount: 100000,
    tariffNote: 'Live VTpass data plans',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'etisalat-data',
    name: '9mobile Data Bundles',
    shortName: '9mobile Data',
    kind: 'data',
    minAmount: 50,
    maxAmount: 100000,
    tariffNote: 'Live VTpass data plans',
    sandboxTestId: '08011111111',
    sandboxHint: 'Success test phone: 08011111111',
  },
  {
    id: 'spectranet',
    name: 'Spectranet Internet',
    shortName: 'Spectranet',
    kind: 'data',
    minAmount: 500,
    maxAmount: 100000,
    tariffNote: 'Broadband PIN / refill',
    sandboxTestId: '08011111111',
    sandboxHint: 'Test phone: 08011111111',
  },
  // Cable TV Subscriptions
  {
    id: 'dstv',
    name: 'DStv Subscription',
    shortName: 'DStv',
    kind: 'tv',
    minAmount: 500,
    maxAmount: 200000,
    tariffNote: 'Live DStv bouquets',
    sandboxTestId: '1212121212',
    sandboxHint: 'Sandbox test smartcard: 1212121212',
  },
  {
    id: 'gotv',
    name: 'GOtv Subscription',
    shortName: 'GOtv',
    kind: 'tv',
    minAmount: 400,
    maxAmount: 100000,
    tariffNote: 'Live GOtv bouquets',
    sandboxTestId: '1212121212',
    sandboxHint: 'Sandbox test IUC: 1212121212',
  },
  {
    id: 'startimes',
    name: 'StarTimes TV',
    shortName: 'StarTimes',
    kind: 'tv',
    minAmount: 400,
    maxAmount: 100000,
    tariffNote: 'Live StarTimes bouquets',
    sandboxTestId: '1212121212',
    sandboxHint: 'Sandbox test smartcard: 1212121212',
  },
  {
    id: 'showmax',
    name: 'Showmax Streaming',
    shortName: 'Showmax',
    kind: 'tv',
    minAmount: 1000,
    maxAmount: 100000,
    tariffNote: 'Mobile & Full streaming plans',
    sandboxTestId: '08011111111',
    sandboxHint: 'Test phone: 08011111111',
  },
  // Education Exam PINs
  {
    id: 'waec',
    name: 'WAEC Result Checker PIN',
    shortName: 'WAEC Result',
    kind: 'education',
    minAmount: 500,
    maxAmount: 50000,
    tariffNote: 'Instant WAEC scratch card PIN',
    sandboxTestId: '08011111111',
    sandboxHint: 'Recipient phone: 08011111111',
  },
  {
    id: 'waec-registration',
    name: 'WAEC Registration PIN',
    shortName: 'WAEC Reg',
    kind: 'education',
    minAmount: 5000,
    maxAmount: 100000,
    tariffNote: 'WASSCE registration token',
    sandboxTestId: '08011111111',
    sandboxHint: 'Recipient phone: 08011111111',
  },
  {
    id: 'jamb',
    name: 'JAMB UTME / DE PIN',
    shortName: 'JAMB PIN',
    kind: 'education',
    minAmount: 3000,
    maxAmount: 50000,
    tariffNote: 'Profile ID verified via VTpass',
    sandboxTestId: '0123456789',
    sandboxHint: 'Sandbox JAMB Profile ID: 0123456789',
  },
  // Insurance
  {
    id: 'ui-insure',
    name: 'Third-Party Motor Insurance',
    shortName: 'Motor Insure',
    kind: 'insurance',
    minAmount: 2000,
    maxAmount: 100000,
    tariffNote: 'Universal Insurance (NIID)',
    sandboxTestId: 'ABC123DE',
    sandboxHint: 'Vehicle plate number, e.g. ABC123DE',
  },
];

