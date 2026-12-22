create table if not exists public.mingle_matches (
  id text primary key,
  phase text not null check (phase in ('entry','round-1','round-2','final','cancelled')),
  round integer not null default 0 check (round in (0,1,2)),
  called_size integer check (called_size in (2,3,4)),
  eligible_wallets text[] not null default '{}',
  deadline_ms bigint,
  version bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mingle_match_players (
  match_id text not null references public.mingle_matches(id) on delete cascade,
  wallet text not null references public.wallet_points(wallet),
  lineup jsonb not null,
  status text not null default 'active' check (status in ('active','eliminated','winner')),
  joined_at timestamptz not null default now(),
  primary key (match_id, wallet)
);

create table if not exists public.mingle_room_requests (
  match_id text not null references public.mingle_matches(id) on delete cascade,
  round integer not null check (round in (1,2)),
  wallet text not null,
  room_id text not null,
  created_at timestamptz not null default now(),
  primary key (match_id, round, wallet),
  foreign key (match_id, wallet) references public.mingle_match_players(match_id, wallet) on delete cascade
);

create table if not exists public.mingle_match_rounds (
  match_id text not null references public.mingle_matches(id) on delete cascade,
  round integer not null check (round in (1,2)),
  called_size integer not null check (called_size in (2,3,4)),
  eligible_wallets text[] not null,
  request_hash text,
  randomness_hex text,
  rooms jsonb,
  eliminated_wallets text[] not null default '{}',
  survivors text[] not null default '{}',
  closed_at timestamptz,
  primary key (match_id, round)
);

create table if not exists public.mingle_match_results (
  match_id text primary key references public.mingle_matches(id) on delete cascade,
  winner_wallets text[] not null default '{}',
  winner_room_id text,
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.mingle_matches enable row level security;
alter table public.mingle_match_players enable row level security;
alter table public.mingle_room_requests enable row level security;
alter table public.mingle_match_rounds enable row level security;
alter table public.mingle_match_results enable row level security;
revoke all on public.mingle_matches, public.mingle_match_players, public.mingle_room_requests, public.mingle_match_rounds, public.mingle_match_results from anon, authenticated;
grant all on public.mingle_matches, public.mingle_match_players, public.mingle_room_requests, public.mingle_match_rounds, public.mingle_match_results to service_role;

create or replace function public.mingle_settle_points(p_match_id text, p_payouts jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  pot bigint;
  paid bigint;
  item jsonb;
  wallet_id text;
  amount bigint;
begin
  select coalesce(sum(stake), 0) into pot from public.match_entries where match_id = p_match_id;
  if pot = 0 then raise exception 'Match has no staked points'; end if;
  if exists (select 1 from public.match_entries where match_id = p_match_id and status = 'settled') then return; end if;
  paid := 0;
  for item in select * from jsonb_array_elements(p_payouts) loop
    wallet_id := item->>'wallet';
    amount := (item->>'points')::bigint;
    if amount < 0 then raise exception 'Invalid payout'; end if;
    update public.wallet_points set balance = balance + amount, updated_at = now() where wallet = wallet_id;
    if not found then raise exception 'Payout wallet not found'; end if;
    paid := paid + amount;
  end loop;
  if paid <> pot then raise exception 'Payouts must conserve the pot'; end if;
  update public.match_entries set status = 'settled' where match_id = p_match_id and status = 'staked';
end $$;
revoke all on function public.mingle_settle_points(text,jsonb) from public, anon, authenticated;
grant execute on function public.mingle_settle_points(text,jsonb) to service_role;
