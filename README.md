# Meter402

**Bringing local Naira businesses into the global agentic economy on Stellar.**

AI agents are being wired to pay in USDC and EURC — leaving behind millions of local African vendors, electricity DISCOs, telcos, schools, and insurers who only accept local currency (Naira). **Meter402** is a non-custodial Stellar clearing rail that lets global agents, Passkey users, and Freighter/Varial wallets pay **23 live Nigerian billers** (Power, Airtime, Data, Cable TV, WAEC/JAMB PINs, and Motor Insurance) using official `cNGN` (issued by WrappedCBDC Limited under SEC Nigeria ARIP Approval-in-Principle), atomic SDEX `EURC → cNGN` swaps, a custom Soroban Rust `MeterEscrow` contract, and Remote Streamable HTTP MCP (`/mcp`).

Built for **Stellar Hacks: Full Orbit (2026)**.

---

## Live Demo & Remote MCP (Public HTTPS on Google Cloud Run)

- **Live Web App (Official `cNGN` Testnet + Live VTpass Sandbox):** https://meter402-633911421474.europe-west1.run.app
- **Live Remote MCP Endpoint (Claude.ai / ChatGPT Connectors / Cursor):** `https://meter402-633911421474.europe-west1.run.app/mcp`
- **Live x402 Discovery Manifest:** https://meter402-633911421474.europe-west1.run.app/.well-known/x402.json
- **GitHub Repository:** https://github.com/nimrid/meter402

---

## Why Meter402 Exists

The emerging agentic economy is almost entirely USD-denominated: AI agents hold global stablecoins and call USD-priced SaaS APIs, while everyday local businesses in Nigeria price and settle exclusively in **Naira (`₦`)** over local fiat rails. Meanwhile, legacy Nigerian bill-payment rails suffer from failed webhooks, debits without meter tokens, and slow manual refunds.

**Meter402** bridges local Naira service providers into the agentic economy using four Stellar-native primitives working together:
1. **Trustless Soroban Rust `MeterEscrow` (`contracts/meter-escrow`):** Before calling VTpass, the buyer's `cNGN` locks inside our deployed Soroban contract (`lock`, `soroban-sdk = "=27.0.6"`). Once VTpass confirms `code: "000"` + `delivered`, the merchant calls `settle(order_id, sha256(receipt))` to release funds and commit the immutable receipt hash on-chain. If VTpass fails or times out, `refund_by_merchant` returns `cNGN` immediately — and if the server crashes, the buyer can call `claim_expired_refund` permissionlessly on-chain after the 60-ledger (~5 min) TTL.
2. **Diaspora Atomic L1 SDEX Clearing (`EURC → exact cNGN`):** Freighter / Varial (`G…`) buyers sign a single-ledger Stellar L1 `pathPaymentStrictReceive` swapping up to `sendMax` `EURC` (**3% slippage bound, min €0.01 cushion**, priced via live `open.er-api.com` `EUR/NGN`) into **exact `cNGN`** delivered to the merchant — wrapped in a facilitator `FeeBumpTransaction` so the buyer pays **0 XLM gas**.
3. **Non-Custodial Passkey Smart Accounts & Freighter/Varial (`@stellar/varial-sdk`):**
   - **Passkey Smart Account (`C…`):** OpenZeppelin v0.8.0 Passkey Smart Account (`smart-account-kit@0.11.1`, built on Stellar Protocol 27 / `soroban-sdk 27.0.6`) deployed gaslessly via our rate-limited `/api/relayer`. Users can delegate a dedicated `Ed25519` Agent signer bounded **on-chain** by OpenZeppelin's `SpendingLimitPolicy` (`CC3CEY…YPA5`), with 1-click **Revoke**.
   - **Freighter / Varial (`G…`):** Official `@stellar/varial-sdk@7.0.0` extension wallet (zero `localStorage` private keys, zero server buyer secrets) supporting direct `MeterEscrow.lock` signing (`signAuthEntry`), 1-click `cNGN` / `EURC` trustlines, atomic SDEX swaps, and non-custodial `G… → C…` bridging into your Passkey Smart Account.
4. **Human, HTTP 402 & Remote MCP Interfaces:** Accessible via the 3-tab web app (`Pay Bills`, `AI Agents`, `Receipts`), an x402-compatible HTTP 402 API (`x402Version: 1`, `PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE` / `PAYMENT-RESPONSE` headers + `/.well-known/x402.json`), and an **8-tool MCP server** exposed over both **Remote Streamable HTTP (`POST /mcp`)** and local stdio (`npm run mcp`).

---

## How Money Moves (Pre-Funded Naira Float + On-Chain Escrow)

VTpass (like all Nigerian utility aggregators) operates on a pre-funded Naira float — it does not accept crypto directly:

```text
cNGN MeterEscrow Flow (Passkey Smart Account C… or Freighter/Varial G…)
        │  1. Buyer signs MeterEscrow.lock (0 XLM buyer gas; sponsored by facilitator)
        ▼
MeterEscrow Contract (CC2GA76P…YULJ4)
        │  2. Meter402 calls live VTpass Sandbox POST /api/pay
        ▼
Operator VTpass Wallet (pre-funded NGN float; keeps 1.5%–3.5% merchant commission)
        │  3. DISCO / Telco / TV / Exam Board / Insurer delivers in real time
        ├─ DELIVERED (code "000"):
        │     MeterEscrow.settle(order_id, sha256(receipt)) → releases cNGN to Stellar Treasury
        └─ FAILED / TIMEOUT / CRASH:
              MeterEscrow.refund_by_merchant(order_id) → immediate on-chain refund to buyer
              (or buyer calls claim_expired_refund(order_id) permissionlessly after 60 ledgers)
```

- **All `cNGN` payment paths use `MeterEscrow`** — including direct Passkey Smart Accounts (`C…`), Freighter/Varial (`G…`), and **Delegated AI Agents** (`Ed25519` + dual Protocol 27 Context Rules: `CallContract(MeterEscrow)` + `CallContract(cNGN_SAC)` with OpenZeppelin `SpendingLimitPolicy`).
- **One non-escrow path (explicitly disclosed):**
  - **Diaspora `EURC` SDEX (`G…` Freighter/Varial only):** Settles directly via L1 `pathPaymentStrictReceive` (`EURC → exact cNGN`) and auto-refunds on failure via merchant-initiated reverse `pathPaymentStrictSend`.
- In production, the operator periodically batch-rebalances accumulated `cNGN` 1:1 back to Naira via regulated cNGN off-ramps to top up the VTpass NGN float — with zero Naira FX exposure.

---

## 6 Live Nigerian Bill Categories (23 Billers) & API Surface

| Category | Endpoints | Live Billers (`SERVICE_CATALOG`) |
|---|---|---|
| **Prepaid Power (6)** | `POST /api/verify-meter`, `POST /api/vend/electricity` | `ikeja-electric` (IKEDC), `eko-electric` (EKEDC), `abuja-electric` (AEDC), `portharcourt-electric` (PHED), `ibadan-electric` (IBEDC), `kano-electric` (KEDCO) |
| **Mobile Airtime (4)** | `POST /api/vend/airtime` | `mtn`, `airtel`, `glo`, `etisalat` (9mobile) |
| **Data Bundles (5)** | `GET /api/services/:id/variations`, `POST /api/vend/data` | `mtn-data`, `airtel-data`, `glo-data`, `etisalat-data`, `spectranet` |
| **Cable TV (4)** | `GET /api/services/:id/variations`, `POST /api/verify-meter`, `POST /api/vend/tv` | `dstv`, `gotv`, `startimes`, `showmax` |
| **Education PINs (3)** | `GET /api/services/:id/variations`, `POST /api/verify-meter`, `POST /api/vend/education` | `waec`, `waec-registration`, `jamb` |
| **Motor Insurance (1)** | `GET /api/services/:id/variations`, `POST /api/vend/insurance` | `ui-insure` (Universal Insurance Third-Party Motor) |

---

## Security & Anti-Abuse Architecture

- **Zero Client/Server Custody Leaks:** Zero private keys in `localStorage`; zero buyer private keys returned by `/api/status`; `POST /api/passkey/fund` and `POST /api/wallet/topup` return `403 Forbidden` whenever `CNGN_DEMO_MODE=false`.
- **Hardened Gas-Sponsoring Relayer (`POST /api/relayer`):** Strictly pins `CreateContractV2` to OpenZeppelin's `SMART_ACCOUNT_WASM_HASH_V080` (`c514d35e…4b9e1`), restricts `InvokeContract` to an 11-function allowlist (Smart Account admin ops + `MeterEscrow` `lock`/`claim_expired_refund`), and enforces an IP sliding-window rate limit (`12` req / 10 min → `429`).
- **Concurrency & Replay Protection:** All merchant-signed Stellar submissions serialize through `withMerchantTxLock` (preventing `tx_bad_seq` collisions); signed x402 payloads are guarded by both an in-flight TOCTOU lock and a persisted SHA-256 anti-replay cache (`409` on replay).
- **Checks-Effects-Interactions (CEI) in `MeterEscrow`:** State transitions (`Settled` / `Refunded`) persist before external `token::Client::transfer` calls; `settle` retries on transient RPC errors.

---

## Verifiable On-Chain Proofs (Stellar Testnet)

Every item below was executed live on Stellar Testnet and can be independently inspected on Stellar Expert / Stellar Lab:

| Capability | Proof / Contract / Transaction |
|---|---|
| **Custom Rust `MeterEscrow` Contract** (`6,239 B` WASM, 3/3 `cargo test` passing) | Contract [`CC2GA76PXR6362PZBVVZWP3DF6BFVAWORI7FBVBMOFL7ME2PS2UYULJ4`](https://lab.stellar.org/r/testnet/contract/CC2GA76PXR6362PZBVVZWP3DF6BFVAWORI7FBVBMOFL7ME2PS2UYULJ4) · Deploy TX [`9a07ca0b…20a0e0a`](https://stellar.expert/explorer/testnet/tx/9a07ca0b6c87e71399d5f33f721b83a98a0fe3185638a8146065c7b4120a0e0a) |
| **Live `MeterEscrow` Lock → Settle (`sha256` receipt committed on-chain)** | Lock [`7ef1bbe1…31cacc1`](https://stellar.expert/explorer/testnet/tx/7ef1bbe1ba85db10fc05c114b24ebfb39201ef700a81c3e09864030b331cacc1) → Settle [`644b1e1d…e34ce43`](https://stellar.expert/explorer/testnet/tx/644b1e1d9c734ebe02a912ad29e8df9605bdb929c865730f97d411e3fe34ce43) |
| **Live `MeterEscrow` Lock → Auto-Refund on VTpass Timeout/Failure** | Lock [`f1385c9e…9a3e56a8`](https://stellar.expert/explorer/testnet/tx/f1385c9eaa15588448689e7b3fb5b358bc697c59190bfc7546e2e20e9a3e56a8) → Refund [`e152585a…0a613b`](https://stellar.expert/explorer/testnet/tx/e152585aa3c31f280ca3cf71ed8309c9ae50c5a13e817411915cfffb7f0a613b) |
| **Official `cNGN` Testnet Asset & SAC** | Issuer `GBHN3ODJZO6M5IEFHQLWL57GOHSDVEZAKNW2W3PWTKSGKU3NNVU5QY43` · SAC [`CDVJJY5FE36A53U7SUK6W3YBIKJYQOU46VE6W4GKTIG43LOFAZAZU4OQ`](https://stellar.expert/explorer/testnet/contract/CDVJJY5FE36A53U7SUK6W3YBIKJYQOU46VE6W4GKTIG43LOFAZAZU4OQ) |
| **Live Official `cNGN` → Live VTpass Sandbox IKEDC Token (`79.9 kWh`)** | TX [`4f5e21fc…5eaa9c5`](https://stellar.expert/explorer/testnet/tx/4f5e21fcc395b78c99879203b022dec6b78bbbdf112aeb890715302e65eaa9c5) |
| **Live Atomic SDEX `EURC → exact 1,000.00 cNGN` (0 XLM buyer gas, testnet pair)** | TX [`7ac5c9ae…d098d3`](https://stellar.expert/explorer/testnet/tx/7ac5c9ae12a7fd7a8e2a48b0977496a35386d123943ef1ca55961abeb5d098d3) (`0.6847 EURC → 1,000.00 cNGN`) |
| **OpenZeppelin v0.8.0 Passkey Smart Account Deployment** | Account `CCWRMKWJ7HZ7W7LUESORH5N4HFXKEGGPEACSRSS3PYQHTJAONOE5IRTB` · Deploy TX [`c5c5b8ce…e540c95`](https://stellar.expert/explorer/testnet/tx/c5c5b8ce45c0531f3b72f2950063783b5b5f8e2e89d650257e22c5574e540c95) |
| **OpenZeppelin `SpendingLimitPolicy` + `MeterEscrow` Dual-Rule Agent (`₦250` 24h Cap)** | Policy `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` · Rules [`73d420ae…79b9`](https://stellar.expert/explorer/testnet/tx/73d420aee205985840cdd5e39e6b18e453b8ecdf028ee98620d53c15b45579b9) + [`9db497e8…85e5`](https://stellar.expert/explorer/testnet/tx/9db497e81f53c6e935b4fc7f1b57059a6eb87195dc25efe969fd277aa24b85e5) · Agent `MeterEscrow.lock → settle` (`₦150`): [`87c95f12…53c8e`](https://stellar.expert/explorer/testnet/tx/87c95f12af27796e96917052fb37e03cbce005bbd26dbaaef956d7b61ee53c8e) → [`369fef0c…8b915`](https://stellar.expert/explorer/testnet/tx/369fef0c9f4ae10d7ac5e2ad6c91041e7bb73c186180f6c9f5d1241533a8b915) *(second `₦150` lock reverted on-chain by Soroban: `HostError: Error(Auth, InvalidAction)`)* |

---

## What's Finished vs. Explicit Scope & Limitations

Per the hackathon rules (*"anything the judges can't confirm counts as not done, so be upfront about what's finished"*):

| Component | Status | Honest Scope / Caveat |
|---|---|---|
| **Soroban Rust `MeterEscrow` contract** | **Finished & Deployed** | Built (`soroban-sdk = "=27.0.6"`), 3/3 unit tests pass, deployed on Testnet (`CC2GA76P…YULJ4`), wired into live `/api/vend/*` for `CNGN` checkouts. (`claim_expired_refund` is tested in `cargo test` and callable via Stellar CLI / Soroban RPC; no dedicated UI button yet.) |
| **Non-Custodial Wallets (Passkey + Freighter/Varial)** | **Finished & Live** | OpenZeppelin v0.8.0 Passkey Smart Account (`C…`) + `@stellar/varial-sdk@7.0.0` (`G…`) with zero `localStorage` private keys. All `cNGN` checkouts — direct Passkey, Freighter, and Delegated AI Agents (via dual Context Rules `MeterEscrow` + `SpendingLimitPolicy`) — route through `MeterEscrow`. |
| **VTpass Utility Integration** | **Live Sandbox Only (Zero Simulation)** | Connects strictly to `https://sandbox.vtpass.com/api` with **no simulator fallback and no fake STS tokens**. Live Cloud Run deployment has VTpass Sandbox keys preconfigured; local clones require free VTpass Sandbox API keys (`API AUTHENTICATION TYPE = all` + whitelisted products across electricity, airtime, data, TV, education, insurance). On any failure/timeout, `MeterEscrow.refund_by_merchant` auto-refunds `cNGN`. |
| **Official `cNGN` vs. Demo `cNGN`** | **Both Supported** | Live Cloud Run runs `CNGN_DEMO_MODE=false` (official Testnet `cNGN` `GBHN3O…QY43`). Because `https://cngn.co/faucet` requires a human CAPTCHA and only drips to `G…` trustline accounts, `.env.example` defaults to `CNGN_DEMO_MODE=true` for frictionless local clones (with 1-click Demo Passkey funding). |
| **Testnet Atomic SDEX `EURC → cNGN`** | **Finished & Live (Testnet Pair)** | Because Circle's official Testnet `EURC` (`GB3Q6Q…ZTVO`) and official Testnet `cNGN` (`GBHN3O…QY43`) have no public Testnet SDEX orderbook, Testnet SDEX swaps use a self-issued testnet `EURC` + demo `cNGN` pair seeded by `ensureSdexMaker()` around the live `open.er-api.com` `EUR/NGN` rate (with a 1-click `POST /api/eurc/faucet` for Freighter testers). Reflector's Testnet Forex Oracle (`CCSSO…V4W`) was queried directly and does not list `NGN`. |
| **External AI Agents via Remote MCP (`/mcp`)** | **Finished & Live** | Connects **Claude, ChatGPT, and Cursor** directly to 8 policy-gated tools over Streamable HTTP (`POST /mcp`) + a 2-button in-app **Live Firewall & x402 Test** (`₦100 Allowed` vs `₦5,000 Blocked`) for zero-setup judge testing. No fake in-app chatbot or simulated meter telemetry. |
| **Mainnet / Fiat Off-Ramp & Persistence** | **Out of Hackathon Scope** | Strictly Stellar Testnet + VTpass Sandbox. Receipts, policy, and audit logs persist to local JSON (`data/*.json`, single-tenant demo scope). Optional `MERCHANT_SECRET_KEY` and `AGENT_SECRET_KEY` env vars allow deterministic Cloud Run keys across cold starts. |

---

## Judge Quickstart

Requires **Node.js `22.12+`** (and **Rust + `stellar-cli`** only if rebuilding the Soroban contract).

### 1. Run Locally
```bash
cp .env.example .env
npm install
npm run dev
```
- Web UI: `http://localhost:5173`
- API & x402 Gateway: `http://127.0.0.1:4020`
- Remote Streamable HTTP MCP: `POST http://127.0.0.1:4020/mcp` (`GET /mcp` for discovery)
- Machine discovery manifest: `GET http://127.0.0.1:4020/.well-known/x402.json`
- Production build & typecheck: `npm run typecheck && npm run build && npm start`

### 2. Run the Soroban Rust Contract Unit Tests
```bash
cd contracts/meter-escrow
cargo test
```
Runs 3 unit tests proving `lock → settle(receipt_hash)`, `lock → refund_by_merchant`, and permissionless `claim_expired_refund` after TTL expiry.

### 3. Connect Claude, ChatGPT, or Cursor via Remote MCP (`8 Tools`)
Add `https://meter402-633911421474.europe-west1.run.app/mcp` in **Claude** (*Settings → Connectors → Add custom connector*) or **ChatGPT** (*Settings → Apps & Connectors*), or in Cursor `mcp.json`:
```json
{
  "mcpServers": {
    "meter402": {
      "url": "https://meter402-633911421474.europe-west1.run.app/mcp"
    }
  }
}
```
Exposed tools: `list_utilities`, `get_service_plans`, `get_agent_policy`, `verify_meter`, `vend_electricity`, `vend_airtime`, `vend_bill`, `get_recent_receipts`.

### 4. Local Stdio MCP & Direct x402 CLI
```bash
# Local stdio MCP server (8 tools)
npm run mcp

# Direct x402 CLI purchase (electricity & airtime; requires AGENT_SECRET_KEY=S...;
# bypasses server Policy Firewall — use MCP or Agent Chat for policy-gated purchases)
AGENT_SECRET_KEY=S... npm run agent:buy -- --kind electricity --service ikeja-electric --target 1111111111111 --amount 1000
AGENT_SECRET_KEY=S... npm run agent:buy -- --kind airtime --service mtn --target 08011111111 --amount 100
```

---

## Environment Variables (No Secrets Committed)

See [.env.example](.env.example) (`PORT`, `STELLAR_*`, `CNGN_DEMO_MODE`, `METER_ESCROW_CONTRACT_ID`, optional `MERCHANT_SECRET_KEY` / `AGENT_SECRET_KEY`, and `VTPASS_*` sandbox keys).

## License

MIT
