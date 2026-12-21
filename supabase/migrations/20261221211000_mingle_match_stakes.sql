create table if not exists public.match_entries (
  match_id text not null,
  wallet text not null references public.wallet_points(wallet),
  stake bigint not null default 100 check (stake = 100),
  status text not null default 'staked' check (status in ('staked','refunded','settled')),
  created_at timestamptz not null default now(),
  primary key (match_id,wallet)
);

alter table public.match_entries enable row level security;
revoke all on public.match_entries from anon, authenticated;
grant select, insert, update on public.match_entries to service_role;

create or replace function public.mingle_stake_points(p_match_id text, p_wallet text)
returns bigint language plpgsql security invoker set search_path = ''
as $$
declare current_balance bigint;
begin
  if p_match_id is null or length(p_match_id) = 0 then raise exception 'Match ID is required'; end if;
  select balance into current_balance from public.wallet_points where wallet = p_wallet for update;
  if not found then raise exception 'Points account not found'; end if;
  if exists (select 1 from public.match_entries where match_id = p_match_id and wallet = p_wallet) then return current_balance; end if;
  if current_balance < 100 then raise exception 'Not enough Mingle Points'; end if;
  insert into public.match_entries(match_id,wallet,stake) values (p_match_id,p_wallet,100);
  update public.wallet_points set balance = balance - 100, updated_at = now() where wallet = p_wallet;
  return current_balance - 100;
end $$;
revoke all on function public.mingle_stake_points(text,text) from public, anon, authenticated;
grant execute on function public.mingle_stake_points(text,text) to service_role;

create or replace function public.mingle_refund_points(p_match_id text, p_wallet text)
returns bigint language plpgsql security invoker set search_path = ''
as $$
declare current_balance bigint; entry_status text;
begin
  select balance into current_balance from public.wallet_points where wallet = p_wallet for update;
  if not found then raise exception 'Points account not found'; end if;
  select status into entry_status from public.match_entries where match_id = p_match_id and wallet = p_wallet;
  if entry_status is null then raise exception 'Match entry not found'; end if;
  if entry_status = 'refunded' then return current_balance; end if;
  if entry_status <> 'staked' then raise exception 'Settled entry cannot be refunded'; end if;
  update public.match_entries set status = 'refunded' where match_id = p_match_id and wallet = p_wallet;
  update public.wallet_points set balance = balance + 100, updated_at = now() where wallet = p_wallet;
  return current_balance + 100;
end $$;
revoke all on function public.mingle_refund_points(text,text) from public, anon, authenticated;
grant execute on function public.mingle_refund_points(text,text) to service_role;
