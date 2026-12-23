begin;
-- User-entered preferences and notifications only: no exchange or Mock execution.
create table private.member_preferences (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 monthly_goal numeric check(monthly_goal between 0 and 1000 and monthly_goal=round(monthly_goal,2)),
 requested_investment numeric not null check(requested_investment between 30 and 5000),
 updated_at timestamptz not null default now()
);
create table private.member_bot_requests (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 action text not null check(action in ('start','stop')),
 monthly_goal numeric check(monthly_goal between 0 and 1000 and monthly_goal=round(monthly_goal,2)),
 requested_investment numeric not null check(requested_investment between 30 and 5000),
 status text not null default 'pending' check(status in ('pending','acknowledged','superseded')),
 created_at timestamptz not null default now(), acknowledged_at timestamptz, acknowledged_by uuid references auth.users(id) on delete set null
);
create unique index member_bot_request_one_pending on private.member_bot_requests(owner_id) where status='pending';
create index member_bot_request_recent on private.member_bot_requests(owner_id,created_at desc);
create index member_bot_request_admin_recent on private.member_bot_requests(status,created_at desc);
alter table private.member_preferences enable row level security;
alter table private.member_bot_requests enable row level security;
revoke all on private.member_preferences,private.member_bot_requests from public,anon,authenticated;

create function private.member_request_state() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from auth.users a where a.id=u and a.email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED' using errcode='42501';end if;
 return jsonb_build_object('monthlyGoal',(select monthly_goal from private.member_preferences where owner_id=u),
 'requestedInvestment',coalesce((select requested_investment from private.member_preferences where owner_id=u),(select investment from private.strategy_participation where owner_id=u),100),
 'latest',(select jsonb_build_object('id',id,'action',action,'status',status,'monthlyGoal',monthly_goal,'requestedInvestment',requested_investment,'createdAt',created_at,'acknowledgedAt',acknowledged_at) from private.member_bot_requests where owner_id=u order by created_at desc,id desc limit 1));
end $$;
create function private.member_preferences_save(p_goal numeric,p_investment numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 perform private.member_request_state();
 if (p_goal is not null and (p_goal not between 0 and 1000 or p_goal<>round(p_goal,2))) or p_investment is null or p_investment not between 30 and 5000 then raise exception 'INVALID_PREFERENCE' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,1864));
 insert into private.member_preferences(owner_id,monthly_goal,requested_investment) values(u,p_goal,p_investment)
 on conflict(owner_id) do update set monthly_goal=excluded.monthly_goal,requested_investment=excluded.requested_investment,updated_at=now();
 return private.member_request_state();
end $$;
create function private.member_request_submit(p_id uuid,p_action text,p_goal numeric,p_investment numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); prior private.member_bot_requests%rowtype; prefs jsonb;
begin
 perform private.member_request_state();
 if p_id is null or p_action is null or p_action not in ('start','stop') then raise exception 'INVALID_REQUEST' using errcode='22023';end if;
 if p_action='start' and p_goal is null then raise exception 'GOAL_REQUIRED' using errcode='22023';end if;
 if p_action='stop' and (p_goal is not null or p_investment is not null) then raise exception 'INVALID_REQUEST' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,1864));
 select * into prior from private.member_bot_requests where id=p_id;
 if found then
  if prior.owner_id<>u or prior.action<>p_action or (p_action='start' and (prior.monthly_goal is distinct from p_goal or prior.requested_investment is distinct from p_investment)) then raise exception 'REQUEST_CONFLICT' using errcode='23505';end if;
  return private.member_request_state();
 end if;
 select * into prior from private.member_bot_requests where owner_id=u and status='pending';
 if found and prior.action=p_action then return private.member_request_state();end if;
 if p_action='start' then prefs:=private.member_preferences_save(p_goal,p_investment);else prefs:=private.member_request_state();end if;
 update private.member_bot_requests set status='superseded' where owner_id=u and status='pending';
 insert into private.member_bot_requests(id,owner_id,action,monthly_goal,requested_investment) values(p_id,u,p_action,(prefs->>'monthlyGoal')::numeric,(prefs->>'requestedInvestment')::numeric);
 return private.member_request_state();
end $$;
create function private.member_preferences_admin() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('owner',owner_id,'monthlyGoal',monthly_goal,'requestedInvestment',requested_investment)) from private.member_preferences),'[]'::jsonb);
end $$;
create function private.member_requests_admin() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 return jsonb_build_object('pendingCount',(select count(*) from private.member_bot_requests where status='pending'),
 'requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'owner',r.owner_id,'email',u.email,'name',nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),''),'action',r.action,'status',r.status,'monthlyGoal',r.monthly_goal,'requestedInvestment',r.requested_investment,'createdAt',r.created_at,'acknowledgedAt',r.acknowledged_at) order by (r.status='pending') desc,r.created_at desc,r.id desc)
 from (select * from private.member_bot_requests order by (status='pending') desc,created_at desc,id desc limit 100) r join auth.users u on u.id=r.owner_id),'[]'::jsonb));
end $$;
create function private.member_request_ack(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 update private.member_bot_requests set status='acknowledged',acknowledged_at=now(),acknowledged_by=auth.uid() where id=p_id and status='pending';
 if not found and not exists(select 1 from private.member_bot_requests where id=p_id) then raise exception 'REQUEST_NOT_FOUND' using errcode='22023';end if;
 return private.member_requests_admin();
end $$;
-- The legacy user-facing Mock switch must not be callable directly as an execution bypass.
-- Admin explicit per-member mock/native control remains unchanged.
revoke execute on function public.airgrid_shared_participate(numeric,boolean),private.shared_participate(numeric,boolean) from public,anon,authenticated;
create function public.airgrid_member_request_state() returns jsonb language sql security invoker set search_path='' as $$ select private.member_request_state() $$;
create function public.airgrid_member_preferences_save(p_goal numeric,p_investment numeric) returns jsonb language sql security invoker set search_path='' as $$ select private.member_preferences_save(p_goal,p_investment) $$;
create function public.airgrid_member_request_submit(p_id uuid,p_action text,p_goal numeric,p_investment numeric) returns jsonb language sql security invoker set search_path='' as $$ select private.member_request_submit(p_id,p_action,p_goal,p_investment) $$;
create function public.airgrid_member_preferences_admin() returns jsonb language sql security invoker set search_path='' as $$ select private.member_preferences_admin() $$;
create function public.airgrid_member_requests_admin() returns jsonb language sql security invoker set search_path='' as $$ select private.member_requests_admin() $$;
create function public.airgrid_member_request_ack(p_id uuid) returns jsonb language sql security invoker set search_path='' as $$ select private.member_request_ack(p_id) $$;
revoke all on function private.member_request_state(),private.member_preferences_save(numeric,numeric),private.member_request_submit(uuid,text,numeric,numeric),private.member_preferences_admin(),private.member_requests_admin(),private.member_request_ack(uuid),public.airgrid_member_request_state(),public.airgrid_member_preferences_save(numeric,numeric),public.airgrid_member_request_submit(uuid,text,numeric,numeric),public.airgrid_member_preferences_admin(),public.airgrid_member_requests_admin(),public.airgrid_member_request_ack(uuid) from public,anon,authenticated;
grant execute on function private.member_request_state(),private.member_preferences_save(numeric,numeric),private.member_request_submit(uuid,text,numeric,numeric),private.member_preferences_admin(),private.member_requests_admin(),private.member_request_ack(uuid),public.airgrid_member_request_state(),public.airgrid_member_preferences_save(numeric,numeric),public.airgrid_member_request_submit(uuid,text,numeric,numeric),public.airgrid_member_preferences_admin(),public.airgrid_member_requests_admin(),public.airgrid_member_request_ack(uuid) to authenticated;
commit;

