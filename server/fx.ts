export interface FxQuote {
  pair: 'EUR/NGN';
  rate: number;
  source: 'open.er-api.com' | 'fallback-estimate';
  updatedAt: string;
}

const FALLBACK_EUR_NGN = 1468;
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedQuote: FxQuote | null = null;
let cachedAt = 0;

export async function getEurNgnRate(): Promise<FxQuote> {
  if (cachedQuote && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedQuote;
  }

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/EUR', {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      result?: string;
      time_last_update_utc?: string;
      rates?: { NGN?: number };
    };
    const rate = data.rates?.NGN;
    if (data.result === 'success' && typeof rate === 'number' && rate > 100) {
      cachedQuote = {
        pair: 'EUR/NGN',
        rate: Number(rate.toFixed(2)),
        source: 'open.er-api.com',
        updatedAt: data.time_last_update_utc ?? new Date().toISOString(),
      };
      cachedAt = Date.now();
      return cachedQuote;
    }
  } catch {
    // Fall through to honest disclosed estimate
  }

  return (
    cachedQuote ?? {
      pair: 'EUR/NGN',
      rate: FALLBACK_EUR_NGN,
      source: 'fallback-estimate',
      updatedAt: new Date().toISOString(),
    }
  );
}

export function ngnToEurc(amountNgn: number, eurNgnRate: number): string {
  // Enforce a sensible minimum of 0.01 EURC
  return Math.max(0.01, amountNgn / eurNgnRate).toFixed(2);
}

