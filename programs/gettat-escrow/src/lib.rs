use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

// Scaffold ID: replace with the keypair generated for the deployed Mingle escrow program.
declare_id!("DJQK2DcvsYyZUK5m3iNVu3mc6F2xR7PxgSSZFoFGhsZQ");

pub const MATCH: &[u8] = b"gettat_match";
pub const VAULT: &[u8] = b"gettat_vault";
pub const DEPOSIT: &[u8] = b"gettat_deposit";
pub const MAX_PLAYERS: usize = 11;
pub const MAX_WINNERS: usize = 4;

const OPEN: u8 = 0;
const SETTLEMENT_PENDING: u8 = 1;
const SETTLED: u8 = 2;
const REFUND_PENDING: u8 = 3;
const REFUNDED: u8 = 4;

#[program]
pub mod gettat_escrow {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, match_id: [u8; 32], stake_amount: u64, max_players: u8) -> Result<()> {
        require!(stake_amount > 0, EscrowError::InvalidStake);
        require!((2..=MAX_PLAYERS as u8).contains(&max_players), EscrowError::InvalidPlayerLimit);
        let state = &mut ctx.accounts.match_state;
        state.match_id = match_id;
        state.authority = ctx.accounts.authority.key();
        state.mint = ctx.accounts.mint.key();
        state.vault = ctx.accounts.vault.key();
        state.stake_amount = stake_amount;
        state.max_players = max_players;
        state.status = OPEN;
        state.players = [Pubkey::default(); MAX_PLAYERS];
        state.winner_wallets = [Pubkey::default(); MAX_WINNERS];
        state.payout_amounts = [0; MAX_WINNERS];
        state.paid_flags = [false; MAX_WINNERS];
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, deposit_signature: [u8; 64]) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == OPEN, EscrowError::EscrowClosed);
        require!(state.player_count < state.max_players, EscrowError::LobbyFull);
        let index = state.player_count as usize;
        let amount = state.stake_amount;
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.depositor_tokens.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
            authority: ctx.accounts.depositor.to_account_info(),
        };
        token::transfer_checked(CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts), amount, ctx.accounts.mint.decimals)?;
        state.players[index] = ctx.accounts.depositor.key();
        state.player_count = state.player_count.checked_add(1).ok_or(EscrowError::ArithmeticOverflow)?;
        state.pot_amount = state.pot_amount.checked_add(amount).ok_or(EscrowError::ArithmeticOverflow)?;
        let receipt = &mut ctx.accounts.receipt;
        receipt.wallet = ctx.accounts.depositor.key();
        receipt.amount = amount;
        receipt.deposit_signature = deposit_signature;
        receipt.deposited_at = Clock::get()?.unix_timestamp;
        Ok(())
    }

    pub fn commit_settlement(
        ctx: Context<CommitSettlement>,
        settlement_id: [u8; 32],
        score_commitment: [u8; 32],
        winner_wallets: Vec<Pubkey>,
        payout_amounts: Vec<u64>,
    ) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == OPEN, EscrowError::SettlementAlreadyCommitted);
        require!((2..=MAX_WINNERS).contains(&winner_wallets.len()), EscrowError::InvalidWinnerCount);
        require!(winner_wallets.len() == payout_amounts.len(), EscrowError::InvalidPayoutPlan);
        let mut total = 0u64;
        for (index, winner) in winner_wallets.iter().enumerate() {
            require!(state.players[..state.player_count as usize].contains(winner), EscrowError::UnknownWinner);
            require!(!winner_wallets[..index].contains(winner), EscrowError::DuplicateWinner);
            require!(payout_amounts[index] > 0, EscrowError::InvalidPayoutPlan);
            total = total.checked_add(payout_amounts[index]).ok_or(EscrowError::ArithmeticOverflow)?;
        }
        require!(total == state.pot_amount, EscrowError::PotMismatch);
        state.settlement_id = settlement_id;
        state.score_commitment = score_commitment;
        state.winner_count = winner_wallets.len() as u8;
        state.winner_wallets = [Pubkey::default(); MAX_WINNERS];
        state.payout_amounts = [0; MAX_WINNERS];
        state.paid_flags = [false; MAX_WINNERS];
        for (index, winner) in winner_wallets.iter().enumerate() {
            state.winner_wallets[index] = *winner;
            state.payout_amounts[index] = payout_amounts[index];
        }
        state.status = SETTLEMENT_PENDING;
        Ok(())
    }

    pub fn pay_winner(ctx: Context<PayWinner>, index: u8) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == SETTLEMENT_PENDING, EscrowError::SettlementNotPending);
        let index = index as usize;
        require!(index < state.winner_count as usize, EscrowError::InvalidWinnerIndex);
        require!(!state.paid_flags[index], EscrowError::TransferAlreadyRecorded);
        let winner = state.winner_wallets[index];
        require!(ctx.accounts.destination.owner == winner, EscrowError::UnauthorizedRecipient);
        require!(ctx.accounts.destination.mint == state.mint, EscrowError::WrongMint);
        let amount = state.payout_amounts[index];
        let match_id = state.match_id;
        let bump = ctx.bumps.match_state;
        let signer_seeds: &[&[u8]] = &[MATCH, &match_id, &[bump]];
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.destination.to_account_info(),
            authority: ctx.accounts.match_state.to_account_info(),
        };
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), cpi_accounts, &[signer_seeds]), amount, ctx.accounts.mint.decimals)?;
        state.paid_flags[index] = true;
        state.paid_amount = state.paid_amount.checked_add(amount).ok_or(EscrowError::ArithmeticOverflow)?;
        if state.paid_amount == state.pot_amount { state.status = SETTLED; }
        Ok(())
    }

    pub fn commit_refund(ctx: Context<CommitRefund>, refund_id: [u8; 32]) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == OPEN, EscrowError::EscrowClosed);
        state.refund_id = refund_id;
        state.status = REFUND_PENDING;
        Ok(())
    }

    pub fn refund_deposit(ctx: Context<RefundDeposit>) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == REFUND_PENDING, EscrowError::RefundNotPending);
        let receipt = &mut ctx.accounts.receipt;
        require!(!receipt.refunded, EscrowError::TransferAlreadyRecorded);
        require!(ctx.accounts.destination.owner == receipt.wallet, EscrowError::UnauthorizedRecipient);
        require!(ctx.accounts.destination.mint == state.mint, EscrowError::WrongMint);
        let amount = receipt.amount;
        let match_id = state.match_id;
        let bump = ctx.bumps.match_state;
        let signer_seeds: &[&[u8]] = &[MATCH, &match_id, &[bump]];
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.destination.to_account_info(),
            authority: ctx.accounts.match_state.to_account_info(),
        };
        token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), cpi_accounts, &[signer_seeds]), amount, ctx.accounts.mint.decimals)?;
        receipt.refunded = true;
        state.refunded_amount = state.refunded_amount.checked_add(amount).ok_or(EscrowError::ArithmeticOverflow)?;
        if state.refunded_amount == state.pot_amount { state.status = REFUNDED; }
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(match_id: [u8; 32])]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + MatchEscrow::SPACE, seeds = [MATCH, &match_id], bump)]
    pub match_state: Account<'info, MatchEscrow>,
    pub mint: Account<'info, Mint>,
    #[account(init, payer = authority, seeds = [VAULT, match_state.key().as_ref()], bump, token::mint = mint, token::authority = match_state)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut, has_one = mint, has_one = vault)]
    pub match_state: Account<'info, MatchEscrow>,
    #[account(init, payer = depositor, space = 8 + DepositReceipt::SPACE, seeds = [DEPOSIT, match_state.key().as_ref(), depositor.key().as_ref()], bump)]
    pub receipt: Account<'info, DepositReceipt>,
    #[account(mut)]
    pub depositor: Signer<'info>,
    #[account(mut, constraint = depositor_tokens.owner == depositor.key() @ EscrowError::UnauthorizedDepositor, constraint = depositor_tokens.mint == mint.key() @ EscrowError::WrongMint)]
    pub depositor_tokens: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    #[account(mut, address = match_state.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CommitSettlement<'info> {
    #[account(mut, has_one = authority)]
    pub match_state: Account<'info, MatchEscrow>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct PayWinner<'info> {
    #[account(mut, has_one = vault, has_one = mint)]
    pub match_state: Account<'info, MatchEscrow>,
    #[account(mut, address = match_state.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    #[account(mut)]
    pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CommitRefund<'info> {
    #[account(mut, has_one = authority)]
    pub match_state: Account<'info, MatchEscrow>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct RefundDeposit<'info> {
    #[account(mut, has_one = vault, has_one = mint)]
    pub match_state: Account<'info, MatchEscrow>,
    #[account(mut, seeds = [DEPOSIT, match_state.key().as_ref(), receipt.wallet.as_ref()], bump)]
    pub receipt: Account<'info, DepositReceipt>,
    #[account(mut, address = match_state.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    #[account(mut)]
    pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
pub struct MatchEscrow {
    pub match_id: [u8; 32],
    pub authority: Pubkey,
    pub mint: Pubkey,
    pub vault: Pubkey,
    pub stake_amount: u64,
    pub max_players: u8,
    pub status: u8,
    pub player_count: u8,
    pub players: [Pubkey; MAX_PLAYERS],
    pub pot_amount: u64,
    pub paid_amount: u64,
    pub refunded_amount: u64,
    pub settlement_id: [u8; 32],
    pub score_commitment: [u8; 32],
    pub winner_count: u8,
    pub winner_wallets: [Pubkey; MAX_WINNERS],
    pub payout_amounts: [u64; MAX_WINNERS],
    pub paid_flags: [bool; MAX_WINNERS],
    pub refund_id: [u8; 32],
}

impl MatchEscrow { pub const SPACE: usize = 32 + 32 + 32 + 32 + 8 + 1 + 1 + 1 + (32 * MAX_PLAYERS) + 8 + 8 + 8 + 32 + 32 + 1 + (32 * MAX_WINNERS) + (8 * MAX_WINNERS) + MAX_WINNERS + 32; }

#[account]
pub struct DepositReceipt {
    pub wallet: Pubkey,
    pub amount: u64,
    pub deposit_signature: [u8; 64],
    pub deposited_at: i64,
    pub refunded: bool,
}

impl DepositReceipt { pub const SPACE: usize = 32 + 8 + 64 + 8 + 1; }

#[error_code]
pub enum EscrowError {
    #[msg("Stake amount must be positive")]
    InvalidStake,
    #[msg("Player limit must be between two and eleven")]
    InvalidPlayerLimit,
    #[msg("Escrow is closed")]
    EscrowClosed,
    #[msg("Lobby has reached its player limit")]
    LobbyFull,
    #[msg("Arithmetic overflow")]
    ArithmeticOverflow,
    #[msg("Settlement has already been committed")]
    SettlementAlreadyCommitted,
    #[msg("Winning team must contain two to four wallets")]
    InvalidWinnerCount,
    #[msg("Payout plan has mismatched entries")]
    InvalidPayoutPlan,
    #[msg("Wallet is not a deposited player")]
    UnknownWinner,
    #[msg("Winner wallets must be unique")]
    DuplicateWinner,
    #[msg("Payouts must account for the complete pot")]
    PotMismatch,
    #[msg("Settlement is not awaiting payouts")]
    SettlementNotPending,
    #[msg("Invalid winner index")]
    InvalidWinnerIndex,
    #[msg("Transfer was already recorded")]
    TransferAlreadyRecorded,
    #[msg("Destination is not owned by the recorded recipient")]
    UnauthorizedRecipient,
    #[msg("Token mint does not match the escrow mint")]
    WrongMint,
    #[msg("Only the depositor can fund this receipt")]
    UnauthorizedDepositor,
    #[msg("Refund is not awaiting transfers")]
    RefundNotPending,
}
