import fs from 'node:fs';
import { config } from './config.js';
import type { ReceiptRecord } from './types.js';

function ensureDataDir() {
  if (!fs.existsSync(config.paths.dataDir)) {
    fs.mkdirSync(config.paths.dataDir, { recursive: true });
  }
}

export function loadReceipts(): ReceiptRecord[] {
  ensureDataDir();
  if (!fs.existsSync(config.paths.receiptsFile)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(config.paths.receiptsFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveReceipt(record: ReceiptRecord): ReceiptRecord[] {
  ensureDataDir();
  const current = loadReceipts();
  const filtered = current.filter((r) => r.requestId !== record.requestId);
  const next = [record, ...filtered].slice(0, 50);
  fs.writeFileSync(config.paths.receiptsFile, JSON.stringify(next, null, 2));
  return next;
}

export function findReceiptByRequestId(requestId: string): ReceiptRecord | undefined {
  return loadReceipts().find((r) => r.requestId === requestId);
}

