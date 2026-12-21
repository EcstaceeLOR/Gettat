create table if not exists public.wallet_points (
  wallet text primary key,
  balance bigint not null default 1000 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.wallet_points enable row level security;
revoke all on public.wallet_points from anon, authenticated;
grant select, insert, update on public.wallet_points to service_role;
