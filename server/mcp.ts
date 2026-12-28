import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { executeAgentX402Purchase } from './agent.js';
import { config } from './config.js';
import { getPublicPolicySnapshot } from './policy.js';
import { loadReceipts } from './store.js';
import { SERVICE_CATALOG } from './types.js';
import { fetchServiceVariations, verifyMeter } from './vtpass.js';

/**
 * Industry-standard MCP (Model Context Protocol) server factory for Meter402.
 * Shared by both local stdio (`npm run mcp`) and Remote Streamable HTTP (`POST /mcp`)
 * so Claude, ChatGPT, Cursor, and Claude Code all invoke the exact same 8 tools.
 */
export function createMeter402McpServer(): McpServer {
  const server = new McpServer({
    name: 'meter402',
    version: '1.0.0',
  });

  server.tool(
    'list_utilities',
    'List all supported Nigerian electricity DISCOs and mobile airtime networks accepted over cNGN x402.',
    {},
    async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              network: config.stellar.network,
              scheme: 'exact',
              assetCode: config.stellar.assetCode,
              escrowContractId: config.stellar.meterEscrowContractId,
              services: SERVICE_CATALOG,
            },
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.tool(
    'get_service_plans',
    'Fetch live VTpass Sandbox plans, bouquets, exam PINs, or insurance tiers with exact Naira pricing (for data, tv, education, insurance).',
    {
      serviceId: z.string().describe('Biller service ID, e.g. mtn-data, dstv, gotv, waec, jamb, ui-insure'),
    },
    async ({ serviceId }) => {
      const svc = SERVICE_CATALOG.find((s) => s.id === serviceId);
      if (!svc) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Unsupported serviceId: ${serviceId}` }],
        };
      }
      const variations = await fetchServiceVariations(serviceId);
      return {
        content: [{ type: 'text', text: JSON.stringify({ serviceId, count: variations.length, variations }, null, 2) }],
      };
    },
  );

  server.tool(
    'get_agent_policy',
    'Read the active fail-closed spending policy firewall (per-call cap, 24h budget remaining, allowlists, rate limit, and recent audit trail).',
    {},
    async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(getPublicPolicySnapshot(), null, 2),
        },
      ],
    }),
  );

  server.tool(
    'verify_meter',
    'Verify a Nigerian prepaid electricity meter number via live VTpass Sandbox before spending cNGN.',
    {
      serviceId: z.string().describe('DISCO service ID, e.g. ikeja-electric'),
      meterNumber: z.string().min(6).describe('Prepaid meter number (sandbox valid test: 1111111111111)'),
    },
    async ({ serviceId, meterNumber }) => {
      const svc = SERVICE_CATALOG.find((s) => s.id === serviceId && s.kind === 'electricity');
      if (!svc) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Unsupported electricity serviceId: ${serviceId}` }],
        };
      }
      const result = await verifyMeter(svc, meterNumber);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.tool(
    'vend_electricity',
    'Purchase prepaid electricity via Meter402 HTTP 402 + cNGN on Stellar Testnet. Enforces the Policy Firewall and Protocol 27 on-chain SpendingLimitPolicy (or MeterEscrow for standalone agent keys) and auto-refunds on delivery failure.',
    {
      serviceId: z.string().default('ikeja-electric'),
      meterNumber: z.string().min(6).default('1111111111111'),
      amountCngn: z.number().positive().describe('Amount in cNGN (1:1 NGN)'),
      phone: z.string().optional().default('08011111111'),
    },
    async ({ serviceId, meterNumber, amountCngn, phone }) => {
      const res = await executeAgentX402Purchase({
        actor: 'agent-mcp',
        kind: 'electricity',
        serviceId,
        target: meterNumber,
        amountCngn,
        phone,
      });
      return {
        isError: !res.allowed || res.receipt?.status !== 'settled',
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    },
  );

  server.tool(
    'vend_airtime',
    'Purchase Nigerian mobile airtime VTU via Meter402 HTTP 402 + cNGN on Stellar Testnet. Enforces the Policy Firewall and Protocol 27 on-chain SpendingLimitPolicy (or MeterEscrow for standalone agent keys) and auto-refunds on delivery failure.',
    {
      serviceId: z.string().default('mtn'),
      phoneNumber: z.string().min(6).default('08011111111'),
      amountCngn: z.number().positive().describe('Amount in cNGN (1:1 NGN)'),
    },
    async ({ serviceId, phoneNumber, amountCngn }) => {
      const res = await executeAgentX402Purchase({
        actor: 'agent-mcp',
        kind: 'airtime',
        serviceId,
        target: phoneNumber,
        amountCngn,
      });
      return {
        isError: !res.allowed || res.receipt?.status !== 'settled',
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    },
  );

  server.tool(
    'vend_bill',
    'Pay Nigerian Data bundles, Cable TV (DStv/GOtv/StarTimes/Showmax), Education PINs (WAEC/JAMB), or Third-Party Motor Insurance via HTTP 402 + cNGN on Stellar Testnet. Gated by your Policy Firewall and Protocol 27 on-chain spending cap.',
    {
      kind: z.enum(['data', 'tv', 'education', 'insurance']).describe('Bill category'),
      serviceId: z.string().describe('Biller ID, e.g. mtn-data, dstv, gotv, waec, jamb, ui-insure'),
      target: z.string().min(5).describe('Recipient phone, smartcard/IUC, JAMB Profile ID, or vehicle plate number'),
      variationCode: z.string().describe('Plan/bouquet variation_code from get_service_plans'),
      variationName: z.string().optional().describe('Human-readable plan name'),
      amountCngn: z.number().positive().describe('Exact plan amount in cNGN (1:1 NGN)'),
      phone: z.string().optional().default('08011111111'),
    },
    async ({ kind, serviceId, target, variationCode, variationName, amountCngn, phone }) => {
      const res = await executeAgentX402Purchase({
        actor: 'agent-mcp',
        kind,
        serviceId,
        target,
        variationCode,
        variationName,
        amountCngn,
        phone,
      });
      return {
        isError: !res.allowed || res.receipt?.status !== 'settled',
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    },
  );

  server.tool(
    'get_recent_receipts',
    'Fetch recent settled and auto-refunded x402 utility receipts with Stellar Testnet transaction hashes.',
    {
      limit: z.number().int().min(1).max(20).optional().default(5),
    },
    async ({ limit }) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(loadReceipts().slice(0, limit), null, 2),
        },
      ],
    }),
  );

  return server;
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  const server = createMeter402McpServer();
  const transport = new StdioServerTransport();
  server.connect(transport).catch((err) => {
    console.error('[meter402-mcp] Fatal:', err);
    process.exit(1);
  });
}
