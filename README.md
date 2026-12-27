# Meter402

**Bringing local Naira businesses into the global agentic economy on Stellar.**

AI agents are being wired to pay in USDC and EURC — leaving behind millions of local African vendors, electricity DISCOs, telcos, schools, and service providers who only accept local currency (Naira). **Meter402** is the Stellar clearing rail that lets global agents, Passkey users, and diaspora families pay **23 live Nigerian billers** (Power, Airtime, Data, Cable TV, WAEC/JAMB PINs, and Motor Insurance) using official `cNGN`, atomic SDEX `EURC → cNGN` swaps, Soroban `MeterEscrow`, and Remote MCP (`/mcp`).

Built for **Stellar Hacks: Full Orbit (2026)**.

---

## Why Meter402 Exists

The emerging agentic economy is almost entirely USD-denominated: AI agents hold global stablecoins and call USD-priced SaaS APIs, while everyday local businesses in Nigeria price and settle exclusively in **Naira (`₦`)** over local fiat rails. Meanwhile, legacy Nigerian bill-payment rails suffer from failed webhooks, debits without meter tokens, and slow manual refunds.

**Meter402** bridges local Naira service providers into the agentic economy using four Stellar-native primitives working together:
1. **Trustless Soroban Rust `MeterEscrow` (`contracts/meter-escrow`):** Before calling VTpass, the buyer's `cNGN` locks inside our deployed Soroban contract (`lock`). Once VTpass confirms `code: "000"` + `delivered`, the merchant calls `settle(order_id, sha256(receipt))` to release funds and commit the immutable receipt hash on-chain. If VTpass fails or times out, `refund_by_merchant` returns `cNGN` immediately — and if the server crashes, the buyer can call `claim_expired_refund` directly on-chain after the 60-ledger (~5 min) TTL.
2. **Diaspora Atomic SDEX Clearing (`EURC → exact cNGN`):** Diaspora buyers sign a single-ledger Stellar L1 `pathPaymentStrictReceive` swapping up to `sendMax` `EURC` (2% slippage bound priced via live `open.er-api.com` `EUR/NGN`) into **exact `cNGN`** delivered to the merchant — wrapped in a facilitator `FeeBumpTransaction` so the buyer pays **0 XLM gas**.
3. **OpenZeppelin v0.8.0 Passkey Smart Accounts + Protocol 27 `SpendingLimitPolicy`:** Users create a real `C...` smart account with Touch ID / Face ID via our self-hosted gasless relayer (`POST /api/relayer`), and can delegate a dedicated `Ed25519` Agent signer bounded **on-chain** by OpenZeppelin's `SpendingLimitPolicy` (`CC3CEY…YPA5`). Any spend over the 24h cap is reverted by Soroban itself (`HostError: Error(Auth, InvalidAction)`).
4. **Human, Chat, and Machine Interfaces (HTTP 402 + MCP):** Accessible via the web checkout, an in-app consumer Agent Chat (`POST /api/agent/chat`), an autonomous smart-meter watchdog, a standard `@x402/stellar` (`PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE` / `PAYMENT-RESPONSE`) API, and an MCP stdio server (`npm run mcp`).

---

## How Money Moves (Pre-Funded Float + On-Chain Escrow)

VTpass (like all Nigerian utility aggregators) operates on a pre-funded Naira float — it does not accept crypto directly:

```text
Buyer / Passkey Smart Account (cNGN or EURC)
        │  1. Lock exact cNGN in Soroban MeterEscrow (0 XLM buyer gas)
        ▼
MeterEscrow Contract (CC2GA76P…YULJ4)
        │  2. Meter402 calls live VTpass Sandbox POST /api/pay
        ▼
Operator VTpass Wallet (pre-funded NGN float; keeps 1.5%–3.5% merchant commission)
        │  3. DISCO / Telco issues 20-digit STS meter token or VTU airtime
        ├─ DELIVERED (code "000"):
        │     MeterEscrow.settle(order_id, sha256(receipt)) → releases cNGN to Stellar Treasury
        └─ FAILED / TIMEOUT / CRASH:
              MeterEscrow.refund_by_merchant(order_id) → immediate on-chain refund to buyer
              (or buyer calls claim_expired_refund(order_id) permissionlessly after 60 ledgers)
```

In production, the operator periodically batch-rebalances accumulated `cNGN` 1:1 back to Naira via regulated cNGN off-ramps to top up the VTpass NGN float — with zero Naira FX exposure.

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
| **Live Atomic SDEX `EURC → exact 1,000.00 cNGN` (0 XLM buyer gas)** | TX [`7ac5c9ae…d098d3`](https://stellar.expert/explorer/testnet/tx/7ac5c9ae12a7fd7a8e2a48b0977496a35386d123943ef1ca55961abeb5d098d3) (`0.6847 EURC → 1,000.00 cNGN`) |
| **OpenZeppelin v0.8.0 Passkey Smart Account Deployment** | Account `CCWRMKWJ7HZ7W7LUESORH5N4HFXKEGGPEACSRSS3PYQHTJAONOE5IRTB` · Deploy TX [`c5c5b8ce…e540c95`](https://stellar.expert/explorer/testnet/tx/c5c5b8ce45c0531f3b72f2950063783b5b5f8e2e89d650257e22c5574e540c95) |
| **Protocol 27 Context Rule `#1` + `SpendingLimitPolicy` (`₦300` 24h Cap)** | Policy `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` · Rule TX [`4c429d0d…0d2cf`](https://stellar.expert/explorer/testnet/tx/4c429d0d8f22f5f6d1365f44a8e07c5df66cf335d495149746b3b0952540d2cf) · Allowed Spend TX [`2ff48fc4…f9c4d`](https://stellar.expert/explorer/testnet/tx/2ff48fc4205b6b0f90bc2d06266b38554959c0b59c80200b7e92dc41784f9c4d) *(second `₦200` spend reverted on-chain by Soroban: `HostError: Error(Auth, InvalidAction)`)* |

---

## What's Finished vs. Explicit Scope & Limitations

Per the hackathon rules (*"anything the judges can't confirm counts as not done, so be upfront about what's finished"*):

| Component | Status | Honest Scope / Caveat |
|---|---|---|
| **Soroban Rust `MeterEscrow` contract** | **Finished & Deployed** | Built (`soroban-sdk 27.0.6`), 3/3 unit tests pass, deployed on Testnet (`CC2GA76P…YULJ4`), wired into live `/api/vend/*` for `CNGN` checkouts. |
| **Passkey Smart Accounts + Protocol 27 `SpendingLimitPolicy`** | **Finished & Live** | Uses OpenZeppelin v0.8.0 WASM + self-hosted `/api/relayer`. Note: Delegated Agent (`Ed25519` + `SpendingLimitPolicy`) settles via `cNGN_SAC.transfer` because OpenZeppelin's `SpendingLimitPolicy` is scoped to `CallContract(cNGN_SAC)`, whereas human Passkey & Demo Wallet checkouts route through `MeterEscrow`. |
| **VTpass Utility Integration** | **Live Sandbox Only (Zero Simulation)** | Connects strictly to `https://sandbox.vtpass.com/api` with **no simulator fallback and no fake STS tokens**. Requires free VTpass Sandbox API keys in `.env` (`API AUTHENTICATION TYPE = all` + whitelisted products). If keys are absent or `sandbox.vtpass.com` times out, Meter402 honestly reports `VTpass Offline` and triggers `MeterEscrow.refund_by_merchant` so buyers never lose `cNGN`. |
| **Official `cNGN` vs. Demo `cNGN`** | **Both Supported** | Official Testnet `cNGN` (`GBHN3O…QY43`) works live (`CNGN_DEMO_MODE=false`), but `https://cngn.co/faucet` requires a human CAPTCHA. `.env.example` defaults to `CNGN_DEMO_MODE=true` so judges can test immediately on a fresh clone without manual faucet steps. |
| **Atomic SDEX `EURC → cNGN` Swap** | **Finished & Live on Testnet** | Because no public `EURC/CNGN` orderbook exists on Testnet, Meter402 auto-seeds a testnet SDEX market maker with a 0.5% spread around the live `open.er-api.com` `EUR/NGN` rate (Reflector's Testnet Forex Oracle `CCSSO…V4W` was queried directly and does not list `NGN`). |
| **Smart-Meter Watchdog kWh Telemetry** | **Test Harness** | Physical Nigerian prepaid meters do not expose a public REST API; the UI's `Simulate Usage` drain button is an explicit test harness to trigger the real autonomous policy-checked x402 purchase flow. |
| **Mainnet / Fiat Off-Ramp Rebalancing** | **Not Implemented (Out of Hackathon Scope)** | Strictly Stellar Testnet + VTpass Sandbox. Production `cNGN → NGN` bank rebalancing is architectural only. |
| **Persistence** | **Local JSON** | Receipts, audit logs, and meter state persist to `data/*.json` (gitignored), suitable for single-node evaluation. |

---

## Judge Quickstart

Requires **Node.js `22.12+`** (and **Rust + `stellar-cli`** only if rebuilding the Soroban contract).

### 1. Run the App
```bash
cp .env.example .env
npm install
npm run dev
```
- Web UI: `http://localhost:5173`
- API & x402 Gateway: `http://127.0.0.1:4020`
- Machine discovery manifest: `GET http://127.0.0.1:4020/.well-known/x402.json`

### 2. Run the Soroban Rust Contract Unit Tests
```bash
cd contracts/meter-escrow
cargo test
```
Runs 3 unit tests proving `lock → settle(receipt_hash)`, `lock → refund_by_merchant`, and permissionless `claim_expired_refund` after TTL expiry.

### 3. Optional: Connect Live VTpass Sandbox & Official `cNGN`
1. Create a free account at `https://sandbox.vtpass.com`, set **API Authentication Type** to `all`, whitelist electricity/airtime products, and add `VTPASS_API_KEY`, `VTPASS_PUBLIC_KEY`, `VTPASS_SECRET_KEY` to `.env`.
2. For official `cNGN` (`GBHN3O…QY43`), set `CNGN_DEMO_MODE=false` in `.env` and claim test `cNGN` at `https://cngn.co/faucet`.

### 4. Run the MCP Server & Headless Agent CLI
```bash
# MCP stdio server (8 tools: list_utilities, get_service_plans, get_agent_policy, verify_meter, vend_electricity, vend_airtime, vend_bill, get_recent_receipts)
npm run mcp

# Headless agent CLI purchase (requires AGENT_SECRET_KEY=S...; policy-gated x402 flow)
AGENT_SECRET_KEY=S... npm run agent:buy -- --kind electricity --service ikeja-electric --target 1111111111111 --amount 1000
AGENT_SECRET_KEY=S... npm run agent:buy -- --kind airtime --service mtn --target 08011111111 --amount 100
```

---

## Environment Variables (No Secrets Committed)

See [.env.example](.env.example) (`PORT`, `STELLAR_*`, `CNGN_DEMO_MODE`, `METER_ESCROW_CONTRACT_ID`, and `VTPASS_*` sandbox keys).

## License

MIT
