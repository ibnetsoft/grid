-- Per-member strategy and independent MOCK execution. No OKX network requests.
begin;
create table private.member_strategy (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 config jsonb not null, updated_at timestamptz not null default now()
);
create table private.member_runs (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 config jsonb not null, investment numeric not null check(investment between 30 and 5000),
 source text not null check(source in ('individual','common')),
 started_at timestamptz not null default now(),
 started_by uuid references auth.users(id) on delete set null,
 stopped_at timestamptz, stopped_by uuid references auth.users(id) on delete set null
);
create unique index member_one_active_run on private.member_runs(owner_id) where stopped_at is null;
create table private.member_run_commands (
 request_id uuid primary key, actor_id uuid not null references auth.users(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 request jsonb not null, created_at timestamptz not null default now()
);
alter table private.member_strategy enable row level security;
alter table private.member_runs enable row level security;
alter table private.member_run_commands enable row level security;
revoke all on private.member_strategy,private.member_runs,private.member_run_commands from public,anon,authenticated;
-- Old ON preferences had no execution identity or start time. Never fabricate a run.
insert into private.audit_events(owner_id,action,redacted) select owner_id,'legacy_mock_requires_restart',jsonb_build_object('mode','MOCK') from private.strategy_participation where enabled;
update private.strategy_participation set enabled=false where enabled;
create function private.validate_member_strategy(p_config jsonb) returns void language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(p_config) is distinct from 'object' or (p_config - array['instId','direction','minPx','maxPx','gridNum','lever','runType','basePos','tpTriggerPx','slTriggerPx']) <> '{}'::jsonb
 or not (p_config ?& array['instId','direction','minPx','maxPx','gridNum','lever','runType'])
 or p_config->>'instId' is distinct from 'XAU-USDT-SWAP' or not coalesce(p_config->>'direction' in ('long','short','neutral'),false) or not coalesce(p_config->>'runType' in ('1','2'),false)
 or exists(select 1 from unnest(array['minPx','maxPx','gridNum','lever']) k where jsonb_typeof(p_config->k) is distinct from 'number')
 or (p_config ? 'basePos' and (jsonb_typeof(p_config->'basePos') is distinct from 'boolean' or p_config->>'direction'='neutral'))
 or (p_config ? 'tpTriggerPx' and jsonb_typeof(p_config->'tpTriggerPx') is distinct from 'number') or (p_config ? 'slTriggerPx' and jsonb_typeof(p_config->'slTriggerPx') is distinct from 'number')
 then raise exception 'INVALID_CONFIG' using errcode='22023'; end if;
 if (p_config->>'minPx')::numeric<=0 or (p_config->>'maxPx')::numeric<=(p_config->>'minPx')::numeric or (p_config->>'maxPx')::numeric>1000000000
 or (p_config->>'gridNum')::numeric not between 2 and 100 or trunc((p_config->>'gridNum')::numeric)<>(p_config->>'gridNum')::numeric
 or (p_config->>'lever')::numeric not between 1 and 10 or trunc((p_config->>'lever')::numeric)<>(p_config->>'lever')::numeric
 or (p_config ? 'tpTriggerPx' and (p_config->>'tpTriggerPx')::numeric<=0) or (p_config ? 'slTriggerPx' and (p_config->>'slTriggerPx')::numeric<=0)
 then raise exception 'INVALID_CONFIG' using errcode='22023'; end if;
end $$;
create function private.member_execution(u uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'overrideConfig',(select config from private.member_strategy where owner_id=u),
 'effectiveConfig',coalesce((select config from private.member_strategy where owner_id=u),(select config from private.shared_strategy where singleton)),
 'run',(select jsonb_build_object('id',r.id,'config',r.config,'investment',r.investment,'source',r.source,'startedAt',r.started_at,'stoppedAt',r.stopped_at,'startedByAdmin',r.started_by is distinct from r.owner_id) from private.member_runs r where r.owner_id=u order by (r.stopped_at is null) desc,r.started_at desc,r.id desc limit 1)
 )
$$;
create or replace function private.shared_state() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 return jsonb_build_object('controller',private.shared_controller(),
 'strategy',(select jsonb_build_object('config',config,'version',version,'updatedAt',updated_at) from private.shared_strategy where singleton),
 'participation',jsonb_build_object('investment',coalesce((select investment from private.strategy_participation where owner_id=u),100),'enabled',exists(select 1 from private.member_runs where owner_id=u and stopped_at is null)),
 'execution',private.member_execution(u));
end $$;
-- Internal transition: caller is either the confirmed member or the dedicated controller.
-- Serialize by target and retain immutable start snapshots; no change of a running investment.
create function private.member_transition(u uuid,p_action text,p_investment numeric,p_config jsonb default null) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_admin boolean:=private.shared_controller(); active private.member_runs%rowtype; cfg jsonb; src text;
begin
 if actor is null or (actor<>u and not actor_admin) or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'MEMBER_REQUIRED' using errcode='42501'; end if;
 if p_action not in ('save','start','stop') or p_action is null or (not actor_admin and p_config is not null) then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,1578));
 select * into active from private.member_runs where owner_id=u and stopped_at is null for update;
 if p_action='stop' then
  if active.id is not null then
   update private.member_runs set stopped_at=now(),stopped_by=actor where id=active.id;
   update private.strategy_participation set enabled=false,updated_at=now() where owner_id=u;
   insert into private.audit_events(owner_id,action,target_id,redacted) values(actor,'member_mock_stop',u,jsonb_build_object('mode','MOCK','runId',active.id));
  end if;
  return;
 end if;
 if p_investment is null or p_investment not between 30 and 5000 then raise exception 'INVALID_INVESTMENT' using errcode='22023'; end if;
 if p_config is not null then perform private.validate_member_strategy(p_config);end if;
 if active.id is not null then
  if p_action='start' and p_investment=active.investment and (p_config is null or p_config=active.config) then return;end if;
  raise exception 'STOP_BEFORE_CHANGE' using errcode='55000';
 end if;
 if p_config is not null then insert into private.member_strategy as ms(owner_id,config) values(u,p_config) on conflict(owner_id) do update set config=excluded.config,updated_at=now();end if;
 select config into cfg from private.member_strategy where owner_id=u;
 src:='individual';
 if cfg is null then select config into cfg from private.shared_strategy where singleton;src:='common';end if;
 if p_action='start' and cfg is null then raise exception 'STRATEGY_REQUIRED' using errcode='55000';end if;
 insert into private.strategy_participation(owner_id,investment,enabled) values(u,p_investment,p_action='start') on conflict(owner_id) do update set investment=excluded.investment,enabled=excluded.enabled,updated_at=now();
 if p_action='start' then insert into private.member_runs(owner_id,config,investment,source,started_by) values(u,cfg,p_investment,src,actor);end if;
 insert into private.audit_events(owner_id,action,target_id,redacted) values(actor,'member_mock_'||p_action,u,jsonb_build_object('mode','MOCK','source',src));
end $$;
create or replace function private.shared_participate(p_investment numeric,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); running boolean;
begin
 perform private.shared_state();
 if p_investment is null or p_investment not between 30 and 5000 or p_enabled is null then raise exception 'INVALID_PARTICIPATION' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,1578));
 select exists(select 1 from private.member_runs where owner_id=u and stopped_at is null) into running;
 if p_enabled then perform private.member_transition(u,'start',p_investment);
 elsif running then perform private.member_transition(u,'stop',null);
 else perform private.member_transition(u,'save',p_investment);end if;
 return private.shared_state();
end $$;
create function private.admin_member_control(p_owner uuid,p_action text,p_investment numeric,p_config jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.member_run_commands%rowtype; req jsonb:=jsonb_build_object('action',p_action,'investment',p_investment,'config',p_config);
begin
 if not private.shared_controller() then raise exception 'CONTROLLER_REQUIRED' using errcode='42501';end if;
 if p_owner is null or p_request_id is null then raise exception 'INVALID_REQUEST' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,1578));
 insert into private.member_run_commands(request_id,actor_id,owner_id,request) values(p_request_id,actor,p_owner,req) on conflict(request_id) do nothing;
 if not found then
  select * into prior from private.member_run_commands where request_id=p_request_id;
  if prior.actor_id is distinct from actor or prior.owner_id is distinct from p_owner or prior.request is distinct from req then raise exception 'REQUEST_CONFLICT' using errcode='23505';end if;
  return private.member_execution(p_owner);
 end if;
 perform private.member_transition(p_owner,p_action,p_investment,p_config);
 return private.member_execution(p_owner);
end $$;
revoke all on function private.validate_member_strategy(jsonb),private.member_execution(uuid),private.member_transition(uuid,text,numeric,jsonb),private.admin_member_control(uuid,text,numeric,jsonb,uuid) from public,anon,authenticated;
grant execute on function private.admin_member_control(uuid,text,numeric,jsonb,uuid) to authenticated;
create function public.airgrid_admin_member_control(p_owner uuid,p_action text,p_investment numeric,p_config jsonb,p_request_id uuid) returns jsonb language sql security invoker set search_path='' as $$ select private.admin_member_control(p_owner,p_action,p_investment,p_config,p_request_id) $$;
revoke all on function public.airgrid_admin_member_control(uuid,text,numeric,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.airgrid_admin_member_control(uuid,text,numeric,jsonb,uuid) to authenticated;
create or replace function private.member_directory() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'member_directory_read',jsonb_build_object('mode','MOCK'));
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',u.id,'registeredAt',u.created_at,'email',u.email,'confirmed',u.email_confirmed_at is not null,
 'name',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_name')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),'') else null end,
 'phone',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_phone')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_phone'),24),'') else null end,
 'referrer',case when parent.id is not null then coalesce(nullif(left(trim(parent.raw_user_meta_data->>'airgrid_name'),60),''),parent.email) else null end,
 'referralCode',n.referral_code,'balance',null,'investment',p.investment,'currentBalance',null,'cumulativeReturn',null,'enabled',exists(select 1 from private.member_runs r where r.owner_id=u.id and r.stopped_at is null),'execution',private.member_execution(u.id)
 ) order by u.created_at desc,u.id) from auth.users u left join private.strategy_participation p on p.owner_id=u.id left join private.member_network n on n.user_id=u.id left join auth.users parent on parent.id=n.referrer_id),'[]'::jsonb);
end $$;
commit;
