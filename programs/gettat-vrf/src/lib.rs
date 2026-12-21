use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::{
    anchor::{vrf, vrf_callback},
    vrf::{
        self,
        consts::program_identity_pubkey,
        instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
        types::SerializableAccountMeta,
    },
};

declare_id!("GrURURAtwz5kiHBiuXCrTTwsur7SizsZGNLW7okhUsBB");

pub const MATCH: &[u8] = b"gettat_match";
const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);

#[program]
pub mod gettat_vrf {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, match_id: [u8; 32]) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        state.match_id = match_id;
        state.authority = ctx.accounts.payer.key();
        state.pending_round = 0;
        state.pending_kind = 0;
        state.completed_round = 0;
        state.completed_lottery_round = 0;
        state.selected_size = 0;
        state.eligible_sizes = [0; 3];
        state.eligible_len = 0;
        state.randomness = [0; 32];
        state.lottery_randomness = [0; 32];
        state.frozen_requests_hash = [0; 32];
        state.callback_count = 0;
        Ok(())
    }

    pub fn request_group_size(
        ctx: Context<RequestGroupSize>,
        round: u8,
        caller_seed: [u8; 32],
        eligible_sizes: Vec<u8>,
    ) -> Result<()> {
        require!(round == 1 || round == 2, VrfError::InvalidRound);
        require!((1..=3).contains(&eligible_sizes.len()), VrfError::InvalidCandidates);
        require!(eligible_sizes.iter().all(|size| *size == 2 || *size == 3 || *size == 4), VrfError::InvalidCandidates);
        require!(eligible_sizes.windows(2).all(|window| window[0] < window[1]), VrfError::InvalidCandidates);
        let state = &mut ctx.accounts.match_state;
        require_keys_eq!(state.authority, ctx.accounts.payer.key(), VrfError::Unauthorized);
        require!(state.pending_kind == 0, VrfError::RequestPending);
        require!(round == state.completed_round + 1, VrfError::InvalidRound);
        require!(round == 1 || state.completed_lottery_round == 1, VrfError::InvalidRound);
        if round == 2 {
            require!(!eligible_sizes.contains(&state.selected_size), VrfError::RepeatedGroupSize);
        }
        state.pending_round = round;
        state.pending_kind = 1;
        state.eligible_len = eligible_sizes.len() as u8;
        state.eligible_sizes[..eligible_sizes.len()].copy_from_slice(&eligible_sizes);
        let ix = create_request_randomness_ix_const(RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: ID,
            callback_discriminator: instruction::CallbackGroupSize::DISCRIMINATOR.to_vec(),
            caller_seed,
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: ctx.accounts.match_state.key(),
                is_signer: false,
                is_writable: true,
            }]),
            callback_args: Some(vec![round]),
            ..Default::default()
        }, PROGRAM_IDENTITY);
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }

    pub fn callback_group_size(ctx: Context<CallbackGroupSize>, randomness: [u8; 32], round: u8) -> Result<()> {
        require!(round == ctx.accounts.match_state.pending_round, VrfError::InvalidRound);
        require!(ctx.accounts.match_state.pending_kind == 1, VrfError::InvalidCallback);
        let state = &mut ctx.accounts.match_state;
        let index = vrf::rnd::random_u8_with_range(&randomness, 0, state.eligible_len.saturating_sub(1));
        state.selected_size = state.eligible_sizes[index as usize];
        state.randomness = randomness;
        state.pending_round = 0;
        state.pending_kind = 0;
        state.completed_round = round;
        state.callback_count = state.callback_count.saturating_add(1);
        Ok(())
    }

    pub fn request_room_lottery(
        ctx: Context<RequestGroupSize>,
        round: u8,
        caller_seed: [u8; 32],
        frozen_requests_hash: [u8; 32],
    ) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require_keys_eq!(state.authority, ctx.accounts.payer.key(), VrfError::Unauthorized);
        require!(state.pending_kind == 0, VrfError::RequestPending);
        require!(round == state.completed_round && round == state.completed_lottery_round + 1, VrfError::InvalidRound);
        require!(frozen_requests_hash != [0; 32], VrfError::InvalidFrozenHash);
        state.pending_round = round;
        state.pending_kind = 2;
        state.frozen_requests_hash = frozen_requests_hash;
        let ix = create_request_randomness_ix_const(RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: ID,
            callback_discriminator: instruction::CallbackRoomLottery::DISCRIMINATOR.to_vec(),
            caller_seed,
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: ctx.accounts.match_state.key(),
                is_signer: false,
                is_writable: true,
            }]),
            callback_args: Some(vec![round]),
            ..Default::default()
        }, PROGRAM_IDENTITY);
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }

    pub fn callback_room_lottery(ctx: Context<CallbackGroupSize>, randomness: [u8; 32], round: u8) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.pending_kind == 2 && state.pending_round == round, VrfError::InvalidCallback);
        state.lottery_randomness = randomness;
        state.pending_round = 0;
        state.pending_kind = 0;
        state.completed_lottery_round = round;
        state.callback_count = state.callback_count.saturating_add(1);
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(match_id: [u8; 32])]
pub struct Initialize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + MatchVrf::SPACE, seeds = [MATCH, &match_id], bump)]
    pub match_state: Account<'info, MatchVrf>,
    pub system_program: Program<'info, System>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestGroupSize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub match_state: Account<'info, MatchVrf>,
    /// CHECK: The queue is constrained to MagicBlock's documented queues by the SDK macro and deployment configuration.
    #[account(mut)]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct CallbackGroupSize<'info> {
    #[account(mut)]
    pub match_state: Account<'info, MatchVrf>,
}

#[account]
pub struct MatchVrf {
    pub match_id: [u8; 32],
    pub authority: Pubkey,
    pub pending_round: u8,
    pub pending_kind: u8,
    pub completed_round: u8,
    pub completed_lottery_round: u8,
    pub selected_size: u8,
    pub eligible_sizes: [u8; 3],
    pub eligible_len: u8,
    pub randomness: [u8; 32],
    pub lottery_randomness: [u8; 32],
    pub frozen_requests_hash: [u8; 32],
    pub callback_count: u8,
}

impl MatchVrf { pub const SPACE: usize = 32 + 32 + 1 + 1 + 1 + 1 + 1 + 3 + 1 + 32 + 32 + 32 + 1; }

#[error_code]
pub enum VrfError {
    #[msg("Round must be 1 or 2")]
    InvalidRound,
    #[msg("Candidates must be sorted unique values from 2, 3, and 4")]
    InvalidCandidates,
    #[msg("A randomness request is already pending")]
    RequestPending,
    #[msg("Only the match authority may request randomness")]
    Unauthorized,
    #[msg("Round two must use a different group size")]
    RepeatedGroupSize,
    #[msg("Callback does not match the pending draw")]
    InvalidCallback,
    #[msg("Frozen requests hash is required")]
    InvalidFrozenHash,
}
