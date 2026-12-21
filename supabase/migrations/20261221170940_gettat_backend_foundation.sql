create table public.lobby_state (
  id boolean primary key default true check (id),
  version bigint not null default 0,
  phase text not null default 'open' check (phase in ('open', 'portfolio-lock')),
  capacity integer not null default 11 check (capacity > 0),
  min_players integer not null default 6 check (min_players >= 2 and min_players <= capacity),
  eliminated_wallets text[] not null default '{}',
  start_price_snapshot jsonb,
  end_price_snapshot jsonb,
  updated_at timestamptz not null default now()
);

insert into public.lobby_state (id) values (true);

create table public.lobby_players (
  wallet text primary key,
  ready boolean not null default false,
  joined_at_ms bigint not null,
  deposit_signature text not null unique
);

create table public.lobby_lineups (
  wallet text primary key references public.lobby_players(wallet) on delete cascade,
  pair_ids jsonb not null
);

create table public.wallet_challenges (
  wallet text primary key,
  message text not null,
  expires_at bigint not null
);

create table public.wallet_sessions (
  token_hash text primary key,
  wallet text not null,
  expires_at bigint not null
);

alter table public.lobby_state enable row level security;
alter table public.lobby_players enable row level security;
alter table public.lobby_lineups enable row level security;
alter table public.wallet_challenges enable row level security;
alter table public.wallet_sessions enable row level security;
