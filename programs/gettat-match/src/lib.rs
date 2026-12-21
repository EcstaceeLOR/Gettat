use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::{
    anchor::{commit, delegate, ephemeral},
    cpi::DelegateConfig,
    ephem::MagicIntentBundleBuilder,
};

// Scaffold ID: replace with the keypair generated for the deployed Mingle match program.
declare_id!("CGqLRQL9zxy3SMWtJRuP1prwRzHFFfq5rZQDxypd1qG2");

pub const MATCH: &[u8] = b"gettat_match";
pub const MAX_PLAYERS: usize = 11;
pub const MAX_ROOMS: usize = 6;
pub const MAX_GROUP_SIZE: usize = 4;

const GROUPING: u8 = 1;
const CLOSED: u8 = 2;
const COMMITTED: u8 = 3;

#[ephemeral]
#[program]
pub mod gettat_match {
    use super::*;

    pub fn initialize(
        ctx: Context<Initialize>,
        match_id: [u8; 32],
        round: u8,
        called_size: u8,
        active_players: Vec<Pubkey>,
        deadline_unix_seconds: i64,
    ) -> Result<()> {
        require!(round == 1 || round == 2, MatchError::InvalidRound);
        require!((2..=MAX_GROUP_SIZE as u8).contains(&called_size), MatchError::InvalidGroupSize);
        require!(!active_players.is_empty() && active_players.len() <= MAX_PLAYERS, MatchError::InvalidRoster);
        require!(active_players.len() >= called_size as usize, MatchError::InvalidRoster);
        require!(deadline_unix_seconds > Clock::get()?.unix_timestamp, MatchError::InvalidDeadline);
        for (index, player) in active_players.iter().enumerate() {
            require!(!active_players[..index].contains(player), MatchError::DuplicatePlayer);
        }
        let state = &mut ctx.accounts.match_state;
        state.match_id = match_id;
        state.authority = ctx.accounts.authority.key();
        state.round = round;
        state.called_size = called_size;
        state.deadline_unix_seconds = deadline_unix_seconds;
        state.status = GROUPING;
        state.player_count = active_players.len() as u8;
        state.active_players = [Pubkey::default(); MAX_PLAYERS];
        state.active_players[..active_players.len()].copy_from_slice(&active_players);
        state.rooms = [Room::default(); MAX_ROOMS];
        state.room_count = 0;
        state.ungrouped = [Pubkey::default(); MAX_PLAYERS];
        state.ungrouped_count = 0;
        Ok(())
    }

    /// Base-layer instruction. The delegated PDA is then writable in the ER session.
    pub fn delegate(ctx: Context<DelegateInput>, match_id: [u8; 32]) -> Result<()> {
        ctx.accounts.delegate_pda(
            &ctx.accounts.payer,
            &[MATCH, &match_id],
            DelegateConfig {
                validator: ctx.remaining_accounts.first().map(|account| account.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    /// Atomic room open/join. The delegated state account is the source of truth.
    pub fn join_room(ctx: Context<MutateGrouping>, room_id: [u8; 32]) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == GROUPING, MatchError::InvalidPhase);
        require!(Clock::get()?.unix_timestamp < state.deadline_unix_seconds, MatchError::DeadlinePassed);
        let player = ctx.accounts.player.key();
        require!(state.active_players[..state.player_count as usize].contains(&player), MatchError::NotActive);
        require!(!state.has_player(&player), MatchError::AlreadyGrouped);
        let room_index = if let Some(index) = state.find_room(&room_id) {
            index
        } else {
            require!((state.room_count as usize) < MAX_ROOMS, MatchError::TooManyRooms);
            let index = state.room_count as usize;
            state.rooms[index] = Room { id: room_id, members: [Pubkey::default(); MAX_GROUP_SIZE], member_count: 0, completed_at: 0 };
            state.room_count += 1;
            index
        };
        let room = &mut state.rooms[room_index];
        require!(room.member_count < state.called_size, MatchError::RoomFull);
        room.members[room.member_count as usize] = player;
        room.member_count += 1;
        if room.member_count == state.called_size { room.completed_at = Clock::get()?.unix_timestamp; }
        state.status = GROUPING;
        Ok(())
    }

    pub fn leave_room(ctx: Context<MutateGrouping>) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == GROUPING, MatchError::InvalidPhase);
        require!(Clock::get()?.unix_timestamp < state.deadline_unix_seconds, MatchError::DeadlinePassed);
        let player = ctx.accounts.player.key();
        let room_index = state.find_player_room(&player).ok_or(MatchError::NotGrouped)?;
        let room = &mut state.rooms[room_index];
        require!(room.completed_at == 0, MatchError::RoomLocked);
        let position = room.members[..room.member_count as usize].iter().position(|member| member == &player).ok_or(MatchError::NotGrouped)?;
        for index in position..room.member_count as usize - 1 { room.members[index] = room.members[index + 1]; }
        room.members[room.member_count as usize - 1] = Pubkey::default();
        room.member_count -= 1;
        Ok(())
    }

    /// Server-authorized deadline close. Incomplete rooms are not trusted as survivors.
    pub fn close_round(ctx: Context<CloseRound>) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == GROUPING, MatchError::InvalidPhase);
        require!(Clock::get()?.unix_timestamp >= state.deadline_unix_seconds, MatchError::DeadlineNotReached);
        state.ungrouped = [Pubkey::default(); MAX_PLAYERS];
        state.ungrouped_count = 0;
        for player in state.active_players[..state.player_count as usize].iter() {
            let survived = state.rooms[..state.room_count as usize].iter().any(|room| room.member_count == state.called_size && room.members[..room.member_count as usize].contains(player));
            if !survived {
                state.ungrouped[state.ungrouped_count as usize] = *player;
                state.ungrouped_count += 1;
            }
        }
        state.status = CLOSED;
        Ok(())
    }

    /// ER instruction: commit complete rooms and eliminations, then return ownership to Solana.
    pub fn commit_and_undelegate(ctx: Context<CommitAndUndelegate>) -> Result<()> {
        let state = &mut ctx.accounts.match_state;
        require!(state.status == CLOSED, MatchError::InvalidPhase);
        state.status = COMMITTED;
        state.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.match_state.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(match_id: [u8; 32])]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + MatchState::SPACE, seeds = [MATCH, &match_id], bump)]
    pub match_state: Account<'info, MatchState>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateInput<'info> {
    pub payer: Signer<'info>,
    /// CHECK: The PDA being delegated to the selected MagicBlock validator.
    #[account(mut, del)]
    pub pda: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct MutateGrouping<'info> {
    #[account(mut, seeds = [MATCH, &match_state.match_id], bump)]
    pub match_state: Account<'info, MatchState>,
    pub player: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseRound<'info> {
    #[account(mut, has_one = authority, seeds = [MATCH, &match_state.match_id], bump)]
    pub match_state: Account<'info, MatchState>,
    pub authority: Signer<'info>,
}

#[commit]
#[derive(Accounts)]
pub struct CommitAndUndelegate<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH, &match_state.match_id], bump)]
    pub match_state: Account<'info, MatchState>,
    /// CHECK: MagicBlock runtime context account.
    pub magic_context: AccountInfo<'info>,
    /// CHECK: MagicBlock runtime program account.
    pub magic_program: AccountInfo<'info>,
}

#[account]
pub struct MatchState {
    pub match_id: [u8; 32],
    pub authority: Pubkey,
    pub round: u8,
    pub called_size: u8,
    pub deadline_unix_seconds: i64,
    pub status: u8,
    pub player_count: u8,
    pub active_players: [Pubkey; MAX_PLAYERS],
    pub room_count: u8,
    pub rooms: [Room; MAX_ROOMS],
    pub ungrouped_count: u8,
    pub ungrouped: [Pubkey; MAX_PLAYERS],
}

impl MatchState {
    pub const SPACE: usize = 32 + 32 + 1 + 1 + 8 + 1 + 1 + (32 * MAX_PLAYERS) + 1 + (32 + (32 * MAX_GROUP_SIZE) + 1 + 8) * MAX_ROOMS + 1 + (32 * MAX_PLAYERS);

    fn has_player(&self, player: &Pubkey) -> bool {
        self.rooms[..self.room_count as usize].iter().any(|room| room.members[..room.member_count as usize].contains(player))
    }

    fn find_room(&self, room_id: &[u8; 32]) -> Option<usize> {
        self.rooms[..self.room_count as usize].iter().position(|room| &room.id == room_id)
    }

    fn find_player_room(&self, player: &Pubkey) -> Option<usize> {
        self.rooms[..self.room_count as usize].iter().position(|room| room.members[..room.member_count as usize].contains(player))
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default)]
pub struct Room {
    pub id: [u8; 32],
    pub members: [Pubkey; MAX_GROUP_SIZE],
    pub member_count: u8,
    pub completed_at: i64,
}

#[error_code]
pub enum MatchError {
    #[msg("Round must be 1 or 2")]
    InvalidRound,
    #[msg("Group size must be 2, 3, or 4")]
    InvalidGroupSize,
    #[msg("Invalid active roster")]
    InvalidRoster,
    #[msg("The roster contains a duplicate wallet")]
    DuplicatePlayer,
    #[msg("Deadline must be in the future")]
    InvalidDeadline,
    #[msg("Grouping is not in the expected phase")]
    InvalidPhase,
    #[msg("The grouping deadline has passed")]
    DeadlinePassed,
    #[msg("The grouping deadline has not passed")]
    DeadlineNotReached,
    #[msg("Player is not active in this round")]
    NotActive,
    #[msg("Player already belongs to a room")]
    AlreadyGrouped,
    #[msg("Room is full")]
    RoomFull,
    #[msg("Player is not in a room")]
    NotGrouped,
    #[msg("A complete room cannot be left")]
    RoomLocked,
    #[msg("The round has too many open rooms")]
    TooManyRooms,
}
