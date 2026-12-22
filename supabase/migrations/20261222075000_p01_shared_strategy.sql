-- Shared strategy control. No exchange execution; legacy records are preserved read-only.
begin;
create table private.shared_strategy (
 singleton boolean primary key default true check(singleton),
 config jsonb not null, version integer not null default 1, updated_at timestamptz not null default now()
);
create table private.strategy_participation (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 investment numeric not null check(investment between 30 and 5000),
 enabled boolean not null default false, updated_at timestamptz not null default now()
);
alter table private.shared_strategy enable row level security;
alter table private.strategy_participation enable row level security;
revoke all on private.shared_strategy,private.strategy_participation from public,anon,authenticated;
-- Stop bypass through the old endpoint. Existing records and earlier test migrations remain intact.
revoke execute on function public.airgrid_mock_execute(text,text,jsonb,uuid,boolean) from public,anon,authenticated;
revoke execute on function private.mock_execute(text,text,jsonb,uuid,boolean) from public,anon,authenticated;
create function private.shared_controller() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=auth.uid() and lower(email)='abakorea@gmail.com' and email_confirmed_at is not null)
$$;
create function private.shared_state() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 return jsonb_build_object('controller',private.shared_controller(),
 'strategy',(select jsonb_build_object('config',config,'version',version,'updatedAt',updated_at) from private.shared_strategy where singleton),
 'participation',coalesce((select jsonb_build_object('investment',investment,'enabled',enabled) from private.strategy_participation where owner_id=u),jsonb_build_object('investment',100,'enabled',false)));
end $$;
create function private.shared_publish(p_config jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'CONTROLLER_REQUIRED' using errcode='42501'; end if;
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
 insert into private.shared_strategy as s(singleton,config) values(true,p_config)
 on conflict(singleton) do update set config=excluded.config,version=s.version+1,updated_at=now() where s.config is distinct from excluded.config;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'strategy_publish',jsonb_build_object('mode','MOCK'));
 return private.shared_state();
end $$;
create function private.shared_participate(p_investment numeric,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 perform private.shared_state();
 if p_investment is null or p_investment not between 30 and 5000 or p_enabled is null then raise exception 'INVALID_PARTICIPATION' using errcode='22023'; end if;
 if p_enabled and not exists(select 1 from private.shared_strategy) then raise exception 'STRATEGY_REQUIRED' using errcode='55000'; end if;
 insert into private.strategy_participation(owner_id,investment,enabled) values(u,p_investment,p_enabled)
 on conflict(owner_id) do update set investment=excluded.investment,enabled=excluded.enabled,updated_at=now();
 insert into private.audit_events(owner_id,action,redacted) values(u,'strategy_participation',jsonb_build_object('mode','MOCK','enabled',p_enabled));
 return private.shared_state();
end $$;
revoke all on function private.shared_controller(),private.shared_state(),private.shared_publish(jsonb),private.shared_participate(numeric,boolean) from public,anon,authenticated;
grant execute on function private.shared_state(),private.shared_publish(jsonb),private.shared_participate(numeric,boolean) to authenticated;
create function public.airgrid_shared_state() returns jsonb language sql security invoker set search_path='' as $$ select private.shared_state() $$;
create function public.airgrid_shared_publish(p_config jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.shared_publish(p_config) $$;
create function public.airgrid_shared_participate(p_investment numeric,p_enabled boolean) returns jsonb language sql security invoker set search_path='' as $$ select private.shared_participate(p_investment,p_enabled) $$;
revoke all on function public.airgrid_shared_state(),public.airgrid_shared_publish(jsonb),public.airgrid_shared_participate(numeric,boolean) from public,anon,authenticated;
grant execute on function public.airgrid_shared_state(),public.airgrid_shared_publish(jsonb),public.airgrid_shared_participate(numeric,boolean) to authenticated;
commit;
