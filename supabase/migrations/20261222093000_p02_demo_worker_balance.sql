begin;
create table private.demo_worker_binding (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 token_hash text not null check(token_hash ~ '^[0-9a-f]{64}$'),
 enabled boolean not null default true
);
create table private.demo_worker_balance (
 owner_id uuid primary key references private.demo_worker_binding(owner_id) on delete cascade,
 initial_equity numeric not null,
 equity numeric not null, available numeric not null, total_equity_usd numeric not null,
 account_clear boolean not null default false,
 observed_at timestamptz not null, updated_at timestamptz not null default now()
);
alter table private.demo_worker_binding enable row level security;
alter table private.demo_worker_balance enable row level security;
revoke all on private.demo_worker_binding,private.demo_worker_balance from public,anon,authenticated;
create function private.demo_worker_report(p_token text,p_equity numeric,p_available numeric,p_total numeric,p_observed timestamptz,p_clear boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_token is null or p_token !~ '^[0-9a-f]{64}$'
 or not exists(select 1 from private.demo_worker_binding b join auth.users a on a.id=b.owner_id where b.owner_id=u and b.enabled and a.email_confirmed_at is not null and b.token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex'))
 or not exists(select 1 from private.demo_credential_vault v where v.owner_id=u) then raise exception 'WORKER_NOT_PAIRED' using errcode='42501'; end if;
 if p_equity is null or p_available is null or p_total is null or p_observed is null or p_clear is null
 or p_equity not between 0 and 1000000000000 or p_available not between 0 and 1000000000000 or p_total not between 0 and 1000000000000
 or p_observed < now()-interval '120 seconds' or p_observed > now()+interval '30 seconds'
 then raise exception 'INVALID_SNAPSHOT' using errcode='22023'; end if;
 insert into private.demo_worker_balance as b(owner_id,initial_equity,equity,available,total_equity_usd,account_clear,observed_at)
 values(u,p_equity,p_equity,p_available,p_total,p_clear,p_observed)
 on conflict(owner_id) do update set equity=excluded.equity,available=excluded.available,total_equity_usd=excluded.total_equity_usd,account_clear=excluded.account_clear,observed_at=excluded.observed_at,updated_at=now()
 where excluded.observed_at>b.observed_at;
 if not found then raise exception 'STALE_SNAPSHOT' using errcode='22023';end if;
 return jsonb_build_object('ok',true,'mode','DEMO_READ_ONLY');
end $$;
revoke all on function private.demo_worker_report(text,numeric,numeric,numeric,timestamptz,boolean) from public,anon,authenticated;
grant execute on function private.demo_worker_report(text,numeric,numeric,numeric,timestamptz,boolean) to authenticated;
create function public.airgrid_demo_worker_report(p_token text,p_equity numeric,p_available numeric,p_total numeric,p_observed timestamptz,p_clear boolean)
returns jsonb language sql security invoker set search_path='' as $$select private.demo_worker_report(p_token,p_equity,p_available,p_total,p_observed,p_clear)$$;
revoke all on function public.airgrid_demo_worker_report(text,numeric,numeric,numeric,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.airgrid_demo_worker_report(text,numeric,numeric,numeric,timestamptz,boolean) to authenticated;
create or replace function private.member_directory() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'member_directory_read',jsonb_build_object('mode','MOCK'));
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',u.id,'registeredAt',u.created_at,'email',u.email,'confirmed',u.email_confirmed_at is not null,
 'name',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_name')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),'') else null end,
 'phone',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_phone')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_phone'),24),'') else null end,
 'referrer',case when parent.id is not null then coalesce(nullif(left(trim(parent.raw_user_meta_data->>'airgrid_name'),60),''),parent.email) else null end,
 'referralCode',n.referral_code,'balance',w.initial_equity,'investment',p.investment,'currentBalance',case when w.updated_at>now()-interval '120 seconds' then w.equity else null end,'cumulativeReturn',null,'demoAvailable',case when w.updated_at>now()-interval '120 seconds' then w.available else null end,'demoObservedAt',w.updated_at,'demoConnected',coalesce(w.updated_at>now()-interval '120 seconds',false),'demoAccountClear',coalesce(w.account_clear and w.updated_at>now()-interval '120 seconds',false),'enabled',exists(select 1 from private.member_runs r where r.owner_id=u.id and r.stopped_at is null),'execution',private.member_execution(u.id)
 ) order by u.created_at desc,u.id) from auth.users u left join private.demo_worker_balance w on w.owner_id=u.id left join private.strategy_participation p on p.owner_id=u.id left join private.member_network n on n.user_id=u.id left join auth.users parent on parent.id=n.referrer_id),'[]'::jsonb);
end $$;
commit;

