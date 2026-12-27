# AGENTS.md — Meter402

## One-Command Start
```bash
cp .env.example .env && npm install && npm run dev
```

## Verification Checks
- Typecheck: `npm run typecheck`
- Production build: `npm run build`
- Testnet bootstrap check: `npm run setup:testnet`
- Headless agent purchase: `npm run agent:buy -- --kind electricity --service ikeja-electric --target 1111111111111 --amount 1000`
- MCP stdio server: `npm run mcp`

## Key Paths
- `server/stellar.ts` — Testnet bootstrap, official/demo `CNGN` SAC + `EURC` SAC, SDEX market-maker offer, Soroban `auth-entry` settlement, fee-bumped atomic `pathPaymentStrictReceive`, and automatic on-chain refund.
- `server/policy.ts` — Fail-closed spending policy firewall (kill switch, per-call cap, 24h cap, allowlists, rate limiter, SHA-256 anti-replay cache).
- `server/agent.ts` — Autonomous smart-meter watchdog & policy-gated x402 purchase runner.
- `server/mcp.ts` — Official `@modelcontextprotocol/sdk` stdio MCP server (6 tools).
- `server/vtpass.ts` — Live VTpass Sandbox client (`GET` public-key, `POST` secret-key, `delivered` status verification) with transparent simulator fallback.
- `server/fx.ts` — Live `EUR/NGN` FX feed (`open.er-api.com`, 5-minute cache).
- `server/index.ts` — Express 5 API + HTTP `402 Payment Required` + `/.well-known/x402.json` Bazaar manifest.
- `src/lib/stellarClient.ts` — Browser-side `SorobanAuthorizationEntry` and `pathPaymentStrictReceive` signers.

## Test Targets
- Electricity success: meter `1111111111111`
- Electricity auto-refund demo: meter `0000000000000`
- Airtime success: phone `08011111111`
- Airtime auto-refund demo: phone `08000000000`
