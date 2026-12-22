-- P01 reviewable schema, not applied to any hosted project. No exchange credentials.
begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '', created_at timestamptz not null default now()
);
create table private.okx_connections (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
  environment text not null default 'DEMO' check(environment='DEMO'), status text not null default 'mock' check(status='mock'),
  unique(owner_id,environment,id)
);
create table private.bots (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, connection_id uuid not null,
  environment text not null check(environment='DEMO'), inst_id text not null check(inst_id='XAU-USDT-SWAP'),
  algo_id text, algo_cl_ord_id text not null, state text not null check(state in ('draft','running','stopped','no_close_position','unknown')),
  unique(owner_id,environment,connection_id,id), unique(connection_id,environment,algo_id), unique(connection_id,environment,algo_cl_ord_id),
  foreign key(owner_id,environment,connection_id) references private.okx_connections(owner_id,environment,id) on delete cascade
);
create table private.bot_configs (
  bot_id uuid not null references private.bots(id) on delete cascade, version integer not null check(version>0), config jsonb not null,
  config_hash text not null, created_at timestamptz not null default now(), primary key(bot_id,version)
);
create table private.commands (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, environment text not null check(environment='DEMO'), connection_id uuid not null, bot_id uuid not null,
  action text not null check(action in ('create','amend_tpsl','stop_close','stop_keep','close_residual')),
  idempotency_key text not null, payload_hash text not null, state text not null check(state in ('approved','dispatching','acknowledged','verified','rejected','unknown')),
  created_at timestamptz not null default now(), unique(owner_id,connection_id,environment,idempotency_key),
  foreign key(owner_id,environment,connection_id,bot_id) references private.bots(owner_id,environment,connection_id,id) on delete cascade
);
create table private.execution_locks (
  owner_id uuid not null, connection_id uuid not null, environment text not null check(environment='DEMO'), inst_id text not null,
  lock_state text not null check(lock_state in ('locked','unknown')), primary key(connection_id,environment,inst_id),
  foreign key(owner_id,environment,connection_id) references private.okx_connections(owner_id,environment,id) on delete cascade
);
create table private.bot_snapshots (id uuid primary key default gen_random_uuid(), bot_id uuid not null references private.bots(id) on delete cascade, detail jsonb not null, collected_at timestamptz not null default now());
create table private.audit_events (id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id), action text not null, target_id uuid, redacted jsonb not null default '{}', created_at timestamptz not null default now());
create table private.mcp_recommendations (id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id), proposal jsonb not null, expires_at timestamptz not null);
-- Read model only. No user can insert or update simulated exchange records directly.
create table public.bot_views (
  bot_id uuid primary key, owner_id uuid not null, connection_id uuid not null, environment text not null check(environment='DEMO'),
  inst_id text not null, state text not null, direction text not null check(direction in ('long','short','neutral')),
  min_px numeric not null check(min_px>0), max_px numeric not null check(max_px>min_px), grid_num integer not null check(grid_num>=2),
  investment numeric not null check(investment>=0), grid_profit numeric, total_pnl numeric, collected_at timestamptz not null default now(),
  foreign key(owner_id,environment,connection_id,bot_id) references private.bots(owner_id,environment,connection_id,id) on delete cascade
);
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.bot_views enable row level security;
alter table public.bot_views force row level security;
revoke all on public.profiles,public.bot_views from public,anon,authenticated;
grant select on public.profiles,public.bot_views to authenticated;
create policy owner_profile_read on public.profiles for select to authenticated using(id=(select auth.uid()));
create policy owner_bot_read on public.bot_views for select to authenticated using(owner_id=(select auth.uid()));
create index bot_views_owner ON public.bot_views(owner_id);
alter table private.okx_connections enable row level security;
alter table private.bots enable row level security;
alter table private.bot_configs enable row level security;
alter table private.commands enable row level security;
alter table private.execution_locks enable row level security;
alter table private.bot_snapshots enable row level security;
alter table private.audit_events enable row level security;
alter table private.mcp_recommendations enable row level security;
revoke all on all tables in schema private from public,anon,authenticated;
commit;
