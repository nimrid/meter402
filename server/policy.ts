import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { loadReceipts } from './store.js';

export type PolicyDecisionCode =
  | 'ALLOWED'
  | 'POLICY_DISABLED'
  | 'EXCEEDS_PER_CALL_CAP'
  | 'EXCEEDS_DAILY_CAP'
  | 'SERVICE_NOT_ALLOWED'
  | 'TARGET_NOT_ALLOWED'
  | 'RATE_LIMITED'
  | 'REPLAY_BLOCKED';

export interface PolicyAuditEntry {
  id: string;
  timestamp: string;
  actor: 'agent-mcp' | 'agent-watchdog' | 'agent-policy-test' | 'x402-gateway';
  action: string;
  serviceId: string;
  target: string;
  amountCngn: number;
  decision: PolicyDecisionCode;
  reason: string;
  txHash?: string;
}

export interface AgentDelegationState {
  smartAccountId: string;
  contextRuleId: number;
  escrowContextRuleId?: number;
  onChainLimitCngn: number;
  policyContractId: string;
  agentPublicKey: string;
  txHash?: string;
  delegatedAt: string;
}

export interface AgentPolicyState {
  enabled: boolean;
  maxPerCallCngn: number;
  dailyCapCngn: number;
  maxRequestsPerMinute: number;
  allowedServices: string[];
  allowedTargets: string[];
  delegation?: AgentDelegationState;
  consumedAuthHashes: string[]; // SHA-256 anti-replay cache
  auditLog: PolicyAuditEntry[];
  updatedAt: string;
}

export interface PolicyEvaluation {
  allowed: boolean;
  code: PolicyDecisionCode;
  reason: string;
  spentLast24hCngn: number;
  remainingDailyCngn: number;
}

const POLICY_FILE = path.join(config.paths.dataDir, 'agent-policy.json');

// Sliding-window in-memory timestamps for rate limiting (per-minute)
const recentRequestTimestamps: number[] = [];

function ensureDataDir() {
  if (!fs.existsSync(config.paths.dataDir)) {
    fs.mkdirSync(config.paths.dataDir, { recursive: true });
  }
}

function defaultPolicy(): AgentPolicyState {
  return {
    enabled: true,
    maxPerCallCngn: 2500,
    dailyCapCngn: 10000,
    maxRequestsPerMinute: 6,
    allowedServices: [
      'ikeja-electric',
      'eko-electric',
      'abuja-electric',
      'mtn',
      'airtel',
      'mtn-data',
      'airtel-data',
      'dstv',
      'gotv',
      'waec',
      'jamb',
      'ui-insure',
    ],
    allowedTargets: ['1111111111111', '08011111111', '0000000000000', '1212121212', '0123456789'],
    consumedAuthHashes: [],
    auditLog: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadAgentPolicy(): AgentPolicyState {
  ensureDataDir();
  if (!fs.existsSync(POLICY_FILE)) {
    const fresh = defaultPolicy();
    fs.writeFileSync(POLICY_FILE, JSON.stringify(fresh, null, 2));
    return fresh;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(POLICY_FILE, 'utf8')) as Partial<AgentPolicyState>;
    return {
      ...defaultPolicy(),
      ...parsed,
      allowedServices: Array.isArray(parsed.allowedServices) ? parsed.allowedServices : defaultPolicy().allowedServices,
      allowedTargets: Array.isArray(parsed.allowedTargets) ? parsed.allowedTargets : defaultPolicy().allowedTargets,
      consumedAuthHashes: Array.isArray(parsed.consumedAuthHashes) ? parsed.consumedAuthHashes : [],
      auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return defaultPolicy();
  }
}

export function saveAgentPolicy(policy: AgentPolicyState): AgentPolicyState {
  ensureDataDir();
  const next: AgentPolicyState = {
    ...policy,
    consumedAuthHashes: policy.consumedAuthHashes.slice(-200),
    auditLog: policy.auditLog.slice(0, 60),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(POLICY_FILE, JSON.stringify(next, null, 2));
  return next;
}

export function hashAuthEntry(authEntryXdr: string): string {
  return crypto.createHash('sha256').update(authEntryXdr).digest('hex');
}

export function isAuthEntryReplayed(authEntryXdr: string): boolean {
  const hash = hashAuthEntry(authEntryXdr);
  return loadAgentPolicy().consumedAuthHashes.includes(hash);
}

export function markAuthEntryConsumed(authEntryXdr: string): void {
  const policy = loadAgentPolicy();
  const hash = hashAuthEntry(authEntryXdr);
  if (!policy.consumedAuthHashes.includes(hash)) {
    policy.consumedAuthHashes.push(hash);
    saveAgentPolicy(policy);
  }
}

export function getSpentLast24hCngn(): number {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return loadReceipts()
    .filter((r) => r.status === 'settled' && new Date(r.createdAt).getTime() >= cutoff)
    .reduce((sum, r) => sum + (Number(r.amountCngn) || 0), 0);
}

export function appendAuditEntry(entry: Omit<PolicyAuditEntry, 'id' | 'timestamp'>): PolicyAuditEntry {
  const policy = loadAgentPolicy();
  const full: PolicyAuditEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  policy.auditLog = [full, ...policy.auditLog].slice(0, 60);
  saveAgentPolicy(policy);
  return full;
}

export function evaluateAgentPolicy(params: {
  serviceId: string;
  target: string;
  amountCngn: number;
  authEntryXdr?: string;
  consumeRateSlot?: boolean;
}): PolicyEvaluation {
  const policy = loadAgentPolicy();
  const spentLast24hCngn = getSpentLast24hCngn();
  const remainingDailyCngn = Math.max(0, policy.dailyCapCngn - spentLast24hCngn);
  const targetClean = params.target.trim();

  // 1. Kill switch (fail-closed)
  if (!policy.enabled) {
    return {
      allowed: false,
      code: 'POLICY_DISABLED',
      reason: 'Agent spending is paused (kill switch active).',
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  // 2. Anti-replay check on signed Soroban auth entry
  if (params.authEntryXdr && policy.consumedAuthHashes.includes(hashAuthEntry(params.authEntryXdr))) {
    return {
      allowed: false,
      code: 'REPLAY_BLOCKED',
      reason: 'Signed Soroban auth entry was already consumed (anti-replay firewall).',
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  // 3. Sliding-window rate limit (protects against runaway recursive agent loops)
  const oneMinAgo = Date.now() - 60_000;
  while (recentRequestTimestamps.length > 0 && recentRequestTimestamps[0] < oneMinAgo) {
    recentRequestTimestamps.shift();
  }
  if (recentRequestTimestamps.length >= policy.maxRequestsPerMinute) {
    return {
      allowed: false,
      code: 'RATE_LIMITED',
      reason: `Rate limit hit (${policy.maxRequestsPerMinute}/min) — protects against runaway agent loops.`,
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  // 4. Service allowlist
  if (!policy.allowedServices.includes(params.serviceId)) {
    return {
      allowed: false,
      code: 'SERVICE_NOT_ALLOWED',
      reason: `Service "${params.serviceId}" is not in agent allowlist.`,
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  // 5. Target allowlist (fail-closed: empty list denies all!)
  if (
    policy.allowedTargets.length === 0 ||
    (!policy.allowedTargets.includes('*') && !policy.allowedTargets.includes(targetClean))
  ) {
    return {
      allowed: false,
      code: 'TARGET_NOT_ALLOWED',
      reason: `Target "${targetClean}" is not allowlisted for autonomous spending.`,
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  // 6. Per-call ceiling
  if (params.amountCngn > policy.maxPerCallCngn) {
    return {
      allowed: false,
      code: 'EXCEEDS_PER_CALL_CAP',
      reason: `₦${params.amountCngn.toLocaleString()} exceeds per-call cap of ₦${policy.maxPerCallCngn.toLocaleString()} cNGN.`,
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  // 7. Rolling 24h cumulative budget cap
  if (spentLast24hCngn + params.amountCngn > policy.dailyCapCngn) {
    return {
      allowed: false,
      code: 'EXCEEDS_DAILY_CAP',
      reason: `Would bring 24h spend to ₦${(spentLast24hCngn + params.amountCngn).toLocaleString()} (cap: ₦${policy.dailyCapCngn.toLocaleString()} cNGN).`,
      spentLast24hCngn,
      remainingDailyCngn,
    };
  }

  if (params.consumeRateSlot) {
    recentRequestTimestamps.push(Date.now());
  }

  return {
    allowed: true,
    code: 'ALLOWED',
    reason: 'Within per-call cap, 24h budget, allowlists, rate limit, and anti-replay checks.',
    spentLast24hCngn,
    remainingDailyCngn,
  };
}

export function getPublicPolicySnapshot() {
  const policy = loadAgentPolicy();
  const spentLast24hCngn = getSpentLast24hCngn();
  return {
    enabled: policy.enabled,
    maxPerCallCngn: policy.maxPerCallCngn,
    dailyCapCngn: policy.dailyCapCngn,
    maxRequestsPerMinute: policy.maxRequestsPerMinute,
    allowedServices: policy.allowedServices,
    allowedTargets: policy.allowedTargets,
    spentLast24hCngn,
    remainingDailyCngn: Math.max(0, policy.dailyCapCngn - spentLast24hCngn),
    consumedAuthCount: policy.consumedAuthHashes.length,
    delegation: policy.delegation ?? null,
    auditLog: policy.auditLog,
    updatedAt: policy.updatedAt,
  };
}

export function setAgentDelegation(delegation: AgentDelegationState) {
  const current = loadAgentPolicy();
  current.delegation = delegation;
  saveAgentPolicy(current);
  return getPublicPolicySnapshot();
}

export function clearAgentDelegation() {
  const current = loadAgentPolicy();
  delete current.delegation;
  saveAgentPolicy(current);
  return getPublicPolicySnapshot();
}

export function updateAgentPolicy(patch: {
  enabled?: boolean;
  maxPerCallCngn?: number;
  dailyCapCngn?: number;
  maxRequestsPerMinute?: number;
  allowedServices?: string[];
  allowedTargets?: string[];
}) {
  const current = loadAgentPolicy();
  const next: AgentPolicyState = {
    ...current,
    ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
    ...(typeof patch.maxPerCallCngn === 'number' && patch.maxPerCallCngn >= 0
      ? { maxPerCallCngn: patch.maxPerCallCngn }
      : {}),
    ...(typeof patch.dailyCapCngn === 'number' && patch.dailyCapCngn >= 0
      ? { dailyCapCngn: patch.dailyCapCngn }
      : {}),
    ...(typeof patch.maxRequestsPerMinute === 'number' && patch.maxRequestsPerMinute >= 1
      ? { maxRequestsPerMinute: Math.min(60, Math.round(patch.maxRequestsPerMinute)) }
      : {}),
    ...(Array.isArray(patch.allowedServices) ? { allowedServices: patch.allowedServices } : {}),
    ...(Array.isArray(patch.allowedTargets) ? { allowedTargets: patch.allowedTargets } : {}),
  };
  saveAgentPolicy(next);
  return getPublicPolicySnapshot();
}

