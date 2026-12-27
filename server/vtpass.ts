import crypto from 'node:crypto';
import { config } from './config.js';
import type { ServiceOption, ServiceVariation, VendKind } from './types.js';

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

export interface VendResult {
  success: boolean;
  providerMode: 'vtpass-sandbox';
  providerCode: string;
  providerMessage: string;
  token?: string;
  units?: string;
  notice?: string;
}

export function generateVtpassRequestId(): string {
  // VTpass requires WAT (UTC+1) YYYYMMDDHHII prefix + random suffix
  const now = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`;
  const suffix = crypto.randomBytes(4).toString('hex');
  return `${stamp}M402${suffix}`;
}

function formatStsToken(raw: string): string {
  const cleaned = raw.replace(/^Token\s*:\s*/i, '').replace(/[\s-]/g, '').trim();
  if (/^\d{20}$/.test(cleaned)) {
    return cleaned.replace(/(.{4})/g, '$1-').slice(0, -1);
  }
  return raw.replace(/^Token\s*:\s*/i, '').trim();
}

function isVtpassInvalidCredentials(status: number, rawData: unknown): boolean {
  if (status === 401) return true;
  if (!rawData || typeof rawData !== 'object') return true;
  const rec = rawData as { code?: string | number; message?: string };
  if (String(rec.code) === '087' || String(rec.code) === '87') return true;
  if (typeof rec.message === 'string' && rec.message.toLowerCase().includes('invalid credential')) {
    return true;
  }
  return false;
}

function hasVtpassKeys(): boolean {
  return Boolean(config.vtpass.apiKey && (config.vtpass.secretKey || config.vtpass.publicKey));
}

function authHeaders(useSecret: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'api-key': config.vtpass.apiKey,
  };
  if (useSecret && config.vtpass.secretKey) {
    headers['secret-key'] = config.vtpass.secretKey;
  } else if (config.vtpass.publicKey) {
    headers['public-key'] = config.vtpass.publicKey;
  }
  return headers;
}

let cachedStatus: {
  at: number;
  value: {
    configured: boolean;
    reachable: boolean;
    liveVariationsOk: boolean;
    mode: 'vtpass-sandbox' | 'vtpass-offline';
    note: string;
  };
} | null = null;

export async function checkVtpassStatus(): Promise<{
  configured: boolean;
  reachable: boolean;
  liveVariationsOk: boolean;
  mode: 'vtpass-sandbox' | 'vtpass-offline';
  note: string;
}> {
  if (!hasVtpassKeys()) {
    return {
      configured: false,
      reachable: false,
      liveVariationsOk: false,
      mode: 'vtpass-offline',
      note: 'VTPASS_API_KEY / VTPASS_PUBLIC_KEY / VTPASS_SECRET_KEY not set in .env.',
    };
  }

  if (cachedStatus && cachedStatus.value.mode === 'vtpass-sandbox' && Date.now() - cachedStatus.at < 30_000) {
    return cachedStatus.value;
  }

  try {
    // Per VTpass docs: GET requests use api-key + public-key
    const balRes = await fetch(`${config.vtpass.baseUrl}/balance`, {
      headers: authHeaders(false),
      signal: AbortSignal.timeout(10_000),
    });
    const balJson = await balRes.json().catch(() => null);
    const writeActive = balRes.ok && !isVtpassInvalidCredentials(balRes.status, balJson);

    if (writeActive) {
      const value = {
        configured: true,
        reachable: true,
        liveVariationsOk: true,
        mode: 'vtpass-sandbox' as const,
        note: 'Connected live to VTpass Sandbox API.',
      };
      cachedStatus = { at: Date.now(), value };
      return value;
    }

    const value = {
      configured: true,
      reachable: balRes.ok,
      liveVariationsOk: false,
      mode: 'vtpass-offline' as const,
      note: `VTpass Sandbox rejected credentials (HTTP ${balRes.status}). Check API keys & auth type in sandbox.vtpass.com.`,
    };
    cachedStatus = { at: Date.now(), value };
    return value;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Request timed out';
    return {
      configured: true,
      reachable: false,
      liveVariationsOk: false,
      mode: 'vtpass-offline',
      note: `VTpass Sandbox unreachable (${msg}). No simulator fallback — failed vends auto-refund via MeterEscrow.`,
    };
  }
}

const variationsCache = new Map<string, { at: number; items: ServiceVariation[] }>();

export async function fetchServiceVariations(serviceId: string): Promise<ServiceVariation[]> {
  const cached = variationsCache.get(serviceId);
  if (cached && Date.now() - cached.at < 60_000) {
    return cached.items;
  }
  if (!hasVtpassKeys()) return [];

  const res = await fetch(
    `${config.vtpass.baseUrl}/service-variations?serviceID=${encodeURIComponent(serviceId)}`,
    {
      headers: authHeaders(false),
      signal: AbortSignal.timeout(12_000),
    },
  );
  const raw = (await res.json().catch(() => null)) as {
    content?: {
      variations?: Array<{
        variation_code?: string;
        name?: string;
        variation_amount?: string | number;
        fixedPrice?: string;
      }>;
      varations?: Array<{
        variation_code?: string;
        name?: string;
        variation_amount?: string | number;
        fixedPrice?: string;
      }>;
    };
  } | null;

  const list = raw?.content?.variations ?? raw?.content?.varations ?? [];
  const items: ServiceVariation[] = list
    .filter((v) => v.variation_code && v.name)
    .map((v) => ({
      variationCode: String(v.variation_code),
      name: String(v.name),
      amount: Number(v.variation_amount ?? 0),
      fixedPrice: String(v.fixedPrice ?? 'Yes').toLowerCase() !== 'no',
    }));

  if (items.length > 0) {
    variationsCache.set(serviceId, { at: Date.now(), items });
  }
  return items;
}

export async function verifyMeter(
  service: ServiceOption,
  meterNumber: string,
  variationCode?: string,
): Promise<MeterVerificationResult> {
  const cleanMeter = meterNumber.trim();

  if (!hasVtpassKeys()) {
    return {
      valid: false,
      customerName: '',
      address: '',
      meterNumber: cleanMeter,
      meterType: 'prepaid',
      providerMode: 'vtpass-sandbox',
      providerCode: 'NO_KEYS',
      notice: 'VTpass Sandbox API keys are not configured in .env.',
    };
  }

  try {
    const verifyBody: Record<string, string> = {
      billersCode: cleanMeter,
      serviceID: service.id,
    };
    if (service.kind === 'electricity') {
      verifyBody.type = 'prepaid';
    } else if (service.id === 'jamb') {
      verifyBody.type = variationCode || 'utme-no-mock';
    }

    const res = await fetch(`${config.vtpass.baseUrl}/merchant-verify`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(verifyBody),
      signal: AbortSignal.timeout(15_000),
    });

    const rawData = await res.json().catch(() => null);
    if (isVtpassInvalidCredentials(res.status, rawData)) {
      return {
        valid: false,
        customerName: '',
        address: '',
        meterNumber: cleanMeter,
        meterType: 'prepaid',
        providerMode: 'vtpass-sandbox',
        providerCode: '087',
        notice: `VTpass Sandbox rejected credentials (HTTP ${res.status}).`,
      };
    }

    const data = rawData as {
      code?: string;
      message?: string;
      content?: {
        Customer_Name?: string;
        Address?: string;
        Meter_Number?: string;
        error?: string;
      };
    };

    if (data.code === '000' && data.content && !data.content.error) {
      return {
        valid: true,
        customerName: data.content.Customer_Name ?? 'Verified Customer',
        address: data.content.Address ?? 'Nigeria',
        meterNumber: data.content.Meter_Number ?? cleanMeter,
        meterType: 'prepaid',
        providerMode: 'vtpass-sandbox',
        providerCode: data.code,
      };
    }

    return {
      valid: false,
      customerName: '',
      address: '',
      meterNumber: cleanMeter,
      meterType: 'prepaid',
      providerMode: 'vtpass-sandbox',
      providerCode: data.code ?? 'ERR',
      notice: data.content?.error ?? data.message ?? 'Meter verification failed at VTpass Sandbox.',
    };
  } catch (err) {
    return {
      valid: false,
      customerName: '',
      address: '',
      meterNumber: cleanMeter,
      meterType: 'prepaid',
      providerMode: 'vtpass-sandbox',
      providerCode: 'TIMEOUT',
      notice: `VTpass Sandbox request failed: ${err instanceof Error ? err.message : 'network timeout'}`,
    };
  }
}

export async function vendUtility(params: {
  requestId: string;
  kind: VendKind;
  service: ServiceOption;
  target: string;
  amount: number;
  phone?: string;
  variationCode?: string;
  extra?: {
    insuredName?: string;
    vehicleMake?: string;
    vehicleModel?: string;
    vehicleColor?: string;
    chassisNumber?: string;
    email?: string;
  };
}): Promise<VendResult> {
  const { requestId, kind, service, target, amount, phone, variationCode, extra } = params;

  if (!hasVtpassKeys()) {
    return {
      success: false,
      providerMode: 'vtpass-sandbox',
      providerCode: 'NO_KEYS',
      providerMessage: 'VTpass Sandbox API keys are not configured in .env — triggering automatic escrow refund.',
    };
  }

  try {
    let payload: Record<string, unknown>;
    const cleanPhone = phone?.trim() || '08011111111';

    if (kind === 'electricity') {
      payload = {
        request_id: requestId,
        serviceID: service.id,
        billersCode: target,
        variation_code: 'prepaid',
        amount,
        phone: cleanPhone,
      };
    } else if (kind === 'airtime') {
      payload = {
        request_id: requestId,
        serviceID: service.id,
        amount,
        phone: target,
      };
    } else if (kind === 'data') {
      payload = {
        request_id: requestId,
        serviceID: service.id,
        billersCode: target,
        variation_code: variationCode || 'mtn-10mb-100',
        amount,
        phone: target,
      };
    } else if (kind === 'tv') {
      payload = {
        request_id: requestId,
        serviceID: service.id,
        billersCode: target,
        variation_code: variationCode || 'dstv-padi',
        amount,
        phone: cleanPhone,
        ...(service.id !== 'showmax' ? { subscription_type: 'change' } : {}),
      };
    } else if (kind === 'education') {
      payload = {
        request_id: requestId,
        serviceID: service.id,
        billersCode: target,
        variation_code: variationCode || (service.id === 'jamb' ? 'utme-no-mock' : 'waecdirect'),
        amount,
        phone: cleanPhone,
        quantity: 1,
      };
    } else {
      // Third-party motor insurance (ui-insure)
      payload = {
        request_id: requestId,
        serviceID: service.id,
        billersCode: target,
        variation_code: variationCode || '1',
        amount,
        phone: cleanPhone,
        Insured_Name: extra?.insuredName?.trim() || 'Meter402 Sandbox Driver',
        engine_capacity: '2.0L',
        Chasis_Number: extra?.chassisNumber?.trim() || 'CHS40299887766',
        Plate_Number: target,
        vehicle_make: extra?.vehicleMake?.trim() || 'Toyota',
        vehicle_color: extra?.vehicleColor?.trim() || 'Silver',
        vehicle_model: extra?.vehicleModel?.trim() || 'Corolla',
        YearofMake: '2020',
        state: 'Lagos',
        lga: 'Ikeja',
        email: extra?.email?.trim() || 'driver@meter402.test',
      };
    }

    const res = await fetch(`${config.vtpass.baseUrl}/pay`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25_000),
    });

    const rawData = await res.json().catch(() => null);
    if (isVtpassInvalidCredentials(res.status, rawData)) {
      return {
        success: false,
        providerMode: 'vtpass-sandbox',
        providerCode: '087',
        providerMessage: `VTpass Sandbox rejected credentials (HTTP ${res.status}) — triggering automatic escrow refund.`,
      };
    }

    const data = rawData as {
      code?: string;
      response_description?: string;
      message?: string;
      purchased_code?: string;
      token?: string;
      Pin?: string;
      certUrl?: string;
      cards?: Array<{ Serial?: string; Pin?: string }>;
      units?: string;
      content?: {
        transactions?: {
          status?: string;
        };
      };
    };

    const txStatus = data.content?.transactions?.status?.toLowerCase();
    const isDelivered = data.code === '000' && (!txStatus || txStatus === 'delivered');

    if (isDelivered) {
      const cardPin = data.cards?.[0]
        ? `PIN: ${data.cards[0].Pin ?? ''}${data.cards[0].Serial ? ` · SN: ${data.cards[0].Serial}` : ''}`
        : '';
      const rawToken = data.token ?? data.Pin ?? cardPin ?? data.certUrl ?? data.purchased_code ?? '';
      return {
        success: true,
        providerMode: 'vtpass-sandbox',
        providerCode: data.code ?? '000',
        providerMessage: data.response_description ?? 'TRANSACTION SUCCESSFUL',
        token:
          kind === 'electricity'
            ? rawToken
              ? formatStsToken(rawToken)
              : undefined
            : rawToken || undefined,
        units: kind === 'electricity' ? data.units : undefined,
      };
    }

    return {
      success: false,
      providerMode: 'vtpass-sandbox',
      providerCode: data.code ?? '016',
      providerMessage: data.response_description ?? data.message ?? `VTpass Sandbox status: ${txStatus ?? 'failed'}`,
    };
  } catch (err) {
    return {
      success: false,
      providerMode: 'vtpass-sandbox',
      providerCode: 'TIMEOUT',
      providerMessage: `VTpass Sandbox unreachable (${err instanceof Error ? err.message : 'timeout'}) — triggering automatic escrow refund.`,
    };
  }
}
