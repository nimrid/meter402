#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env, String,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum EscrowError {
    OrderAlreadyExists = 1,
    OrderNotFound = 2,
    InvalidAmount = 3,
    OrderNotLocked = 4,
    NotExpiredYet = 5,
    InvalidDeadline = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OrderStatus {
    Locked,
    Settled,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowOrder {
    pub buyer: Address,
    pub merchant: Address,
    pub token: Address,
    pub amount: i128,
    pub expires_at_ledger: u32,
    pub status: OrderStatus,
    pub receipt_hash: Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Order(String),
}

#[contract]
pub struct MeterEscrow;

#[contractimpl]
impl MeterEscrow {
    /// Locks `amount` of SEP-41 `token` (e.g., official cNGN SAC) from `buyer` into escrow
    /// until `expires_at_ledger`. Supports both classic G-accounts and Passkey Smart Accounts (C...).
    pub fn lock(
        env: Env,
        order_id: String,
        buyer: Address,
        merchant: Address,
        token_addr: Address,
        amount: i128,
        ttl_ledgers: u32,
    ) -> Result<EscrowOrder, EscrowError> {
        if amount <= 0 {
            return Err(EscrowError::InvalidAmount);
        }
        if ttl_ledgers == 0 || ttl_ledgers > 17_280 {
            return Err(EscrowError::InvalidDeadline);
        }

        let key = DataKey::Order(order_id);
        if env.storage().persistent().has(&key) {
            return Err(EscrowError::OrderAlreadyExists);
        }

        buyer.require_auth();

        let client = token::Client::new(&env, &token_addr);
        client.transfer(&buyer, &env.current_contract_address(), &amount);

        let order = EscrowOrder {
            buyer,
            merchant,
            token: token_addr,
            amount,
            expires_at_ledger: env.ledger().sequence().saturating_add(ttl_ledgers),
            status: OrderStatus::Locked,
            receipt_hash: None,
        };

        env.storage().persistent().set(&key, &order);
        env.storage().persistent().extend_ttl(&key, 50_000, 100_000);
        Ok(order)
    }

    /// Releases escrowed funds to `merchant` once utility vending succeeds,
    /// committing `receipt_hash` (SHA-256 of VTpass requestId + STS token) on-chain.
    pub fn settle(
        env: Env,
        order_id: String,
        receipt_hash: BytesN<32>,
    ) -> Result<EscrowOrder, EscrowError> {
        let key = DataKey::Order(order_id);
        let mut order: EscrowOrder = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(EscrowError::OrderNotFound)?;

        if order.status != OrderStatus::Locked {
            return Err(EscrowError::OrderNotLocked);
        }

        order.merchant.require_auth();

        let client = token::Client::new(&env, &order.token);
        client.transfer(&env.current_contract_address(), &order.merchant, &order.amount);

        order.status = OrderStatus::Settled;
        order.receipt_hash = Some(receipt_hash);
        env.storage().persistent().set(&key, &order);
        Ok(order)
    }

    /// Immediate refund initiated by `merchant` when utility delivery fails.
    pub fn refund_by_merchant(env: Env, order_id: String) -> Result<EscrowOrder, EscrowError> {
        let key = DataKey::Order(order_id);
        let mut order: EscrowOrder = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(EscrowError::OrderNotFound)?;

        if order.status != OrderStatus::Locked {
            return Err(EscrowError::OrderNotLocked);
        }

        order.merchant.require_auth();

        let client = token::Client::new(&env, &order.token);
        client.transfer(&env.current_contract_address(), &order.buyer, &order.amount);

        order.status = OrderStatus::Refunded;
        env.storage().persistent().set(&key, &order);
        Ok(order)
    }

    /// Trustless buyer self-refund after `expires_at_ledger` — works even if the
    /// Meter402 backend is offline or crashed.
    pub fn claim_expired_refund(env: Env, order_id: String) -> Result<EscrowOrder, EscrowError> {
        let key = DataKey::Order(order_id);
        let mut order: EscrowOrder = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(EscrowError::OrderNotFound)?;

        if order.status != OrderStatus::Locked {
            return Err(EscrowError::OrderNotLocked);
        }
        if env.ledger().sequence() < order.expires_at_ledger {
            return Err(EscrowError::NotExpiredYet);
        }

        let client = token::Client::new(&env, &order.token);
        client.transfer(&env.current_contract_address(), &order.buyer, &order.amount);

        order.status = OrderStatus::Refunded;
        env.storage().persistent().set(&key, &order);
        Ok(order)
    }

    /// Read-only lookup for an escrow order and its on-chain receipt hash.
    pub fn get_order(env: Env, order_id: String) -> Option<EscrowOrder> {
        env.storage().persistent().get(&DataKey::Order(order_id))
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};

    fn setup_token<'a>(
        env: &'a Env,
        admin: &Address,
    ) -> (Address, token::Client<'a>, token::StellarAssetClient<'a>) {
        let sac = env.register_stellar_asset_contract_v2(admin.clone());
        let addr = sac.address();
        (
            addr.clone(),
            token::Client::new(env, &addr),
            token::StellarAssetClient::new(env, &addr),
        )
    }

    #[test]
    fn test_lock_and_settle_commits_receipt_hash() {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let buyer = Address::generate(&env);
        let merchant = Address::generate(&env);
        let (token_addr, token_client, token_admin) = setup_token(&env, &admin);
        token_admin.mint(&buyer, &5_000_0000000);

        let escrow_id = env.register(MeterEscrow, ());
        let escrow = MeterEscrowClient::new(&env, &escrow_id);

        let order_id = String::from_str(&env, "20261224M4020001");
        let locked = escrow.lock(&order_id, &buyer, &merchant, &token_addr, &1_000_0000000, &24);
        assert_eq!(locked.status, OrderStatus::Locked);
        assert_eq!(token_client.balance(&buyer), 4_000_0000000);
        assert_eq!(token_client.balance(&escrow_id), 1_000_0000000);

        let receipt_hash = BytesN::from_array(&env, &[7u8; 32]);
        let settled = escrow.settle(&order_id, &receipt_hash);
        assert_eq!(settled.status, OrderStatus::Settled);
        assert_eq!(settled.receipt_hash, Some(receipt_hash));
        assert_eq!(token_client.balance(&merchant), 1_000_0000000);
        assert_eq!(token_client.balance(&escrow_id), 0);
    }

    #[test]
    fn test_merchant_refund_on_utility_failure() {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let buyer = Address::generate(&env);
        let merchant = Address::generate(&env);
        let (token_addr, token_client, token_admin) = setup_token(&env, &admin);
        token_admin.mint(&buyer, &2_000_0000000);

        let escrow_id = env.register(MeterEscrow, ());
        let escrow = MeterEscrowClient::new(&env, &escrow_id);

        let order_id = String::from_str(&env, "20261224M402FAIL");
        escrow.lock(&order_id, &buyer, &merchant, &token_addr, &500_0000000, &24);

        let refunded = escrow.refund_by_merchant(&order_id);
        assert_eq!(refunded.status, OrderStatus::Refunded);
        assert_eq!(token_client.balance(&buyer), 2_000_0000000);
        assert_eq!(token_client.balance(&merchant), 0);
    }

    #[test]
    fn test_trustless_buyer_refund_after_expiry() {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let buyer = Address::generate(&env);
        let merchant = Address::generate(&env);
        let (token_addr, token_client, token_admin) = setup_token(&env, &admin);
        token_admin.mint(&buyer, &1_000_0000000);

        let escrow_id = env.register(MeterEscrow, ());
        let escrow = MeterEscrowClient::new(&env, &escrow_id);

        let order_id = String::from_str(&env, "20261224M402EXP");
        escrow.lock(&order_id, &buyer, &merchant, &token_addr, &500_0000000, &24);

        // Before expiry: claim_expired_refund must fail
        assert_eq!(
            escrow.try_claim_expired_refund(&order_id),
            Err(Ok(EscrowError::NotExpiredYet))
        );

        // Advance ledger past deadline -> buyer reclaims funds trustlessly with zero server cooperation!
        env.ledger().with_mut(|l| l.sequence_number += 25);
        let refunded = escrow.claim_expired_refund(&order_id);
        assert_eq!(refunded.status, OrderStatus::Refunded);
        assert_eq!(token_client.balance(&buyer), 1_000_0000000);
    }
}

