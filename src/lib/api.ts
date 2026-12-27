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

export interface WalletSnapshot {
  network: string;
  passphrase: string;
  rpcUrl: string;
  assetCode: string;
  issuerPublic: string;
  sacContractId: string;
  contractExplorerUrl: string;
  merchantPublic: string;
  merchantCngnBalance: string;
  demoAsset: boolean;
  officialTestnetIssuer: string;
  officialMainnetIssuer: string;
  officialEurcTestnetIssuer?: string;
  eurcSacContractId?: string;
  eurcContractExplorerUrl?: string;
  passkeyConfig?: {
    accountWasmHash: string;
    webauthnVerifierAddress: string;
    ed25519VerifierAddress?: string;
    spendingLimitPolicyAddress?: string;
    agentPublicKey?: string;
    relayerUrl: string;
  };
  demoBuyer: {
    publicKey: string;
    testnetDemoSecret: string;
    cngnBalance: string;
    eurcBalance?: string;
    xlmBalance: string;
    explorerUrl: string;
  };
}

export interface FxQuote {
  pair: 'EUR/NGN';
  rate: number;
  source: 'open.er-api.com' | 'fallback-estimate';
  updatedAt: string;
}

export interface VtpassStatus {
  configured: boolean;
  reachable: boolean;
  liveVariationsOk: boolean;
  mode: 'vtpass-sandbox' | 'vtpass-offline';
  note: string;
}

export interface SystemStatus {
  ok: boolean;
  latestLedger: number;
  wallet: WalletSnapshot;
  vtpass: VtpassStatus;
  fx?: FxQuote;
  escrow?: {
    contractId: string;
    wasmHash: string;
    explorerUrl: string;
  };
}

export interface X402PaymentRequirements {
  x402Version: 1;
  scheme: 'exact' | 'soroban-auth-entry' | 'sdex-path-payment';
  settlementMode?: 'soroban-auth-entry' | 'sdex-path-payment';
  network: string;
  asset?: string;
  maxAmountRequired?: string;
  assetCode: string;
  assetIssuer: string;
  assetContractId: string;
  destAssetCode?: string;
  destAssetIssuer?: string;
  sendMax?: string;
  amountNgn?: string;
  fxRateEurNgn?: number;
  fxSource?: string;
  payTo: string;
  escrowContractId?: string;
  escrowTtlLedgers?: number;
  amount: string;
  amountStroops: string;
  receiptRef: string;
  resource: string;
  description: string;
  maxTimeoutSeconds: number;
  validUntilLedger: number;
  officialCngnTestnetIssuer: string;
  officialCngnMainnetIssuer: string;
  demoAsset: boolean;
}

export interface MeterVerificationResult {
  valid: boolean;
  customerName: string;
  address: string;
  meterNumber: string;
  meterType: 'prepaid' | 'postpaid';
  providerMode: 'vtpass-sandbox';
  providerCode: string;
  notice?: string;
}

export interface ReceiptRecord {
  id: string;
  requestId: string;
  kind: VendKind;
  serviceId: string;
  serviceName: string;
  variationCode?: string;
  variationName?: string;
  target: string;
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
  token?: string;
  units?: string;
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

export async function fetchStatus(): Promise<SystemStatus> {
  const res = await fetch('/api/status');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load system status');
  return data;
}

export async function fetchServices(): Promise<ServiceOption[]> {
  const res = await fetch('/api/services');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load services');
  return data.services;
}

export async function fetchServiceVariationsApi(serviceId: string): Promise<ServiceVariation[]> {
  const res = await fetch(`/api/services/${encodeURIComponent(serviceId)}/variations`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load plans');
  return data.variations ?? [];
}

export interface PolicyAuditEntry {
  id: string;
  timestamp: string;
  actor: 'agent-mcp' | 'agent-watchdog' | 'agent-policy-test' | 'x402-gateway';
  action: string;
  serviceId: string;
  target: string;
  amountCngn: number;
  decision: string;
  reason: string;
  txHash?: string;
}

export interface AgentDelegationState {
  smartAccountId: string;
  contextRuleId: number;
  onChainLimitCngn: number;
  policyContractId: string;
  agentPublicKey: string;
  txHash?: string;
  delegatedAt: string;
}

export interface AgentPolicySnapshot {
  enabled: boolean;
  maxPerCallCngn: number;
  dailyCapCngn: number;
  maxRequestsPerMinute: number;
  allowedServices: string[];
  allowedTargets: string[];
  spentLast24hCngn: number;
  remainingDailyCngn: number;
  consumedAuthCount: number;
  delegation: AgentDelegationState | null;
  auditLog: PolicyAuditEntry[];
  updatedAt: string;
}

export interface SmartMeterState {
  meterNumber: string;
  serviceId: string;
  remainingKwh: number;
  lowThresholdKwh: number;
  rechargeAmountCngn: number;
  autoWatchdogEnabled?: boolean;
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
  policy: AgentPolicySnapshot;
  meter: SmartMeterState;
}

export async function sendAgentChatApi(message: string): Promise<AgentChatResponse> {
  const res = await fetch('/api/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Agent chat request failed');
  return data;
}

export async function registerAgentDelegationApi(payload: {
  smartAccountId: string;
  contextRuleId: number;
  onChainLimitCngn: number;
  txHash?: string;
}): Promise<AgentPolicySnapshot> {
  const res = await fetch('/api/agent/delegate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to register delegation');
  return data.policy;
}

export async function clearAgentDelegationApi(): Promise<AgentPolicySnapshot> {
  const res = await fetch('/api/agent/delegate', { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to revoke local delegation');
  return data.policy;
}

export async function toggleAutoWatchdogApi(enabled: boolean): Promise<SmartMeterState> {
  const res = await fetch('/api/agent/watchdog/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to toggle watchdog');
  return data.meter;
}

export async function fetchAgentState(): Promise<{
  policy: AgentPolicySnapshot;
  meter: SmartMeterState;
}> {
  const res = await fetch('/api/agent/policy');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load agent policy');
  return data;
}

export async function updateAgentPolicyApi(patch: {
  enabled?: boolean;
  maxPerCallCngn?: number;
  dailyCapCngn?: number;
}): Promise<AgentPolicySnapshot> {
  const res = await fetch('/api/agent/policy', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update policy');
  return data.policy;
}

export async function testAgentPolicyApi(payload: {
  serviceId: string;
  target: string;
  amountCngn: number;
}): Promise<{ allowed: boolean; code: string; reason: string; policy: AgentPolicySnapshot }> {
  const res = await fetch('/api/agent/policy-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.policy) throw new Error(data.error || 'Policy test failed');
  return data;
}

export async function drainMeterApi(): Promise<SmartMeterState> {
  const res = await fetch('/api/agent/meter/drain', { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to simulate meter drain');
  return data.meter;
}

export async function runWatchdogApi(): Promise<{
  triggered: boolean;
  reason: string;
  meter: SmartMeterState;
  policy: AgentPolicySnapshot;
  purchase?: {
    allowed: boolean;
    policyCode: string;
    policyReason: string;
    receipt?: ReceiptRecord;
  };
}> {
  const res = await fetch('/api/agent/watchdog/run', { method: 'POST' });
  const data = await res.json();
  if (!data.meter) throw new Error(data.error || 'Watchdog cycle failed');
  return data;
}

export async function fetchReceipts(): Promise<ReceiptRecord[]> {
  const res = await fetch('/api/receipts');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load receipts');
  return data.receipts;
}

export async function fetchPasskeyBalance(contractId: string): Promise<string> {
  const res = await fetch(`/api/passkey/balance/${encodeURIComponent(contractId)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to read passkey balance');
  return data.balance;
}

export async function fundPasskeyWalletApi(
  contractId: string,
  amount = 1500,
): Promise<{ txHash: string; explorerUrl: string; balance: string }> {
  const res = await fetch('/api/passkey/fund', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contractId, amount }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to fund Passkey Smart Account');
  return data;
}

export async function topUpWallet(): Promise<{ txHash: string; wallet: WalletSnapshot }> {
  const res = await fetch('/api/wallet/topup', { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Top-up failed');
  return data;
}

export async function verifyMeterApi(
  serviceId: string,
  meterNumber: string,
  variationCode?: string,
): Promise<MeterVerificationResult> {
  const res = await fetch('/api/verify-meter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ serviceId, meterNumber, variationCode }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Verification failed');
  return data;
}

export interface VendExtraFields {
  insuredName?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  chassisNumber?: string;
  email?: string;
}

export async function requestX402Challenge(
  kind: VendKind,
  payload: {
    serviceId: string;
    target: string;
    amount: number;
    paymentAsset?: PaymentAsset;
    phone?: string;
    customerName?: string;
    variationCode?: string;
    variationName?: string;
    extra?: VendExtraFields;
  },
): Promise<{ status: number; requirements: X402PaymentRequirements; rawHeader: string | null }> {
  const res = await fetch(`/api/vend/${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (res.status !== 402 || !data.accepts?.[0]) {
    throw new Error(data.message || data.error || `Expected HTTP 402 challenge, got ${res.status}`);
  }
  return {
    status: 402,
    requirements: data.accepts[0] as X402PaymentRequirements,
    rawHeader: res.headers.get('X-PAYMENT-REQUIRED'),
  };
}

export async function submitX402Payment(
  kind: VendKind,
  payload: {
    serviceId: string;
    target: string;
    amount: number;
    paymentAsset?: PaymentAsset;
    phone?: string;
    customerName?: string;
    variationCode?: string;
    variationName?: string;
    extra?: VendExtraFields;
    receiptRef: string;
  },
  proof: { authEntryXdr?: string; innerTxXdr?: string; scheme: 'soroban-auth-entry' | 'sdex-path-payment' },
): Promise<{ httpStatus: number; ok: boolean; refunded?: boolean; receipt: ReceiptRecord }> {
  const paymentPayload = btoa(
    JSON.stringify({
      x402Version: 1,
      scheme: proof.scheme,
      ...(proof.authEntryXdr ? { authEntryXdr: proof.authEntryXdr } : {}),
      ...(proof.innerTxXdr ? { innerTxXdr: proof.innerTxXdr } : {}),
      receiptRef: payload.receiptRef,
    }),
  );

  const res = await fetch(`/api/vend/${kind}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-PAYMENT': paymentPayload,
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!data.receipt) {
    throw new Error(data.message || data.error || 'Payment settlement failed');
  }
  return {
    httpStatus: res.status,
    ok: Boolean(data.ok),
    refunded: Boolean(data.refunded),
    receipt: data.receipt as ReceiptRecord,
  };
}

