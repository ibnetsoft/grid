begin;
create table private.demo_native_run (
 owner_id uuid primary key references private.demo_worker_binding(owner_id),
 algo_id text not null check(algo_id ~ '^[0-9]{1,32}$'),
 client_id text not null check(client_id ~ '^AG[0-9a-f]{30}$'),
 config jsonb not null, investment numeric not null,
 state text not null check(state in ('running','stopped')),
 updated_at timestamptz not null default now()
);
create table private.demo_native_command (
 id uuid primary key, owner_id uuid not null references private.demo_worker_binding(owner_id),
 actor_id uuid not null references auth.users(id), action text not null check(action in ('start','amend_grid','amend_tpsl','stop')),
 config jsonb, investment numeric, topup numeric, status text not null default 'queued' check(status in ('queued','claimed','succeeded','blocked','unknown')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 result text
);
create unique index demo_native_one_pending on private.demo_native_command(owner_id) where status in ('queued','claimed','unknown');
alter table private.demo_native_run enable row level security; alter table private.demo_native_command enable row level security;
revoke all on private.demo_native_run,private.demo_native_command from public,anon,authenticated;
create function private.demo_native_worker(p_token text) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or p_token !~ '^[0-9a-f]{64}$' or not exists(select 1 from private.demo_worker_binding b join auth.users a on a.id=b.owner_id join private.demo_credential_vault v on v.owner_id=b.owner_id where b.owner_id=u and b.enabled and a.email_confirmed_at is not null and b.token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')) then raise exception 'WORKER_NOT_PAIRED' using errcode='42501';end if; return u;
end $$;
create function private.demo_native_enqueue(p_owner uuid,p_id uuid,p_action text,p_config jsonb,p_investment numeric,p_topup numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare b private.demo_worker_balance%rowtype; r private.demo_native_run%rowtype; prior private.demo_native_command%rowtype;
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 if p_owner is null or p_id is null or p_action not in ('start','amend_grid','amend_tpsl','stop') then raise exception 'INVALID_COMMAND';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,7722));
 select * into prior from private.demo_native_command where id=p_id;
 if found then
 if prior.owner_id<>p_owner or prior.action<>p_action or prior.config is distinct from p_config or prior.investment is distinct from p_investment or prior.topup is distinct from p_topup then raise exception 'REQUEST_CONFLICT';end if;
 return jsonb_build_object('id',prior.id,'status',prior.status);end if;
 select * into b from private.demo_worker_balance where owner_id=p_owner and updated_at>now()-interval '120 seconds';
 if not found or not exists(select 1 from private.demo_worker_binding where owner_id=p_owner and enabled) then raise exception 'WORKER_OFFLINE';end if;
 select * into r from private.demo_native_run where owner_id=p_owner;
 if p_action='start' then
  if not b.account_clear or r.state='running' then raise exception 'ACCOUNT_NOT_CLEAR';end if;
  perform private.validate_member_strategy(p_config);
  if p_investment is null or p_investment not between 30 and 100 or p_investment>b.available or p_topup is not null or (p_config->>'lever')::int<>1 or (p_config->>'gridNum')::int>10 then raise exception 'DEMO_LIMIT';end if;
 elsif p_action='stop' then
  if r.state is distinct from 'running' or p_config is not null or p_investment is not null or p_topup is not null then raise exception 'NO_OWNED_RUN';end if;
 else
  if r.state is distinct from 'running' or p_investment is not null then raise exception 'NO_OWNED_RUN';end if;
  perform private.validate_member_strategy(p_config);
  if p_action='amend_grid' then
   if p_topup is distinct from 1::numeric or p_topup>b.available or (p_config->>'gridNum')::int>10 or (p_config-array['minPx','maxPx','gridNum'])<>(r.config-array['minPx','maxPx','gridNum']) then raise exception 'EXPLICIT_TOPUP_OR_CONFIG_REQUIRED';end if;
  else
   if p_topup is not null or (p_config-array['tpTriggerPx','slTriggerPx'])<>(r.config-array['tpTriggerPx','slTriggerPx']) then raise exception 'TP_SL_ONLY';end if;
  end if;
 end if;
 update private.demo_native_command set status='blocked',result='QUEUE_EXPIRED',updated_at=now() where owner_id=p_owner and status='queued' and created_at<now()-interval '90 seconds';
 insert into private.demo_native_command(id,owner_id,actor_id,action,config,investment,topup) values(p_id,p_owner,auth.uid(),p_action,p_config,p_investment,p_topup);
 return jsonb_build_object('id',p_id,'status','queued');
end $$;
create function private.demo_native_claim(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.demo_native_worker(p_token); c private.demo_native_command%rowtype; r private.demo_native_run%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(u::text,7722));
 update private.demo_native_command set status='blocked',result='QUEUE_EXPIRED',updated_at=now() where owner_id=u and status='queued' and created_at<now()-interval '90 seconds';
 select * into c from private.demo_native_command where owner_id=u and status='queued' for update;
 if not found then return null;end if;
 select * into r from private.demo_native_run where owner_id=u;
 update private.demo_native_command set status='claimed',updated_at=now() where id=c.id;
 return jsonb_build_object('id',c.id,'action',c.action,'config',c.config,'investment',c.investment,'topup',c.topup,'run',case when r.state='running' then jsonb_build_object('algoId',r.algo_id,'clientId',r.client_id,'config',r.config,'investment',r.investment) else null end);
end $$;
create function private.demo_native_finish(p_token text,p_id uuid,p_status text,p_result text,p_algo text,p_client text,p_observed_investment numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.demo_native_worker(p_token); c private.demo_native_command%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(u::text,7722));
 select * into c from private.demo_native_command where owner_id=u and id=p_id for update;
 if not found or c.status<>'claimed' or p_status not in ('succeeded','blocked','unknown') or p_result !~ '^[A-Z0-9_]{1,80}$' then raise exception 'INVALID_FINISH';end if;
 if p_status='succeeded' then
  if c.action='start' then
   if p_observed_investment is distinct from c.investment or p_algo !~ '^[0-9]{1,32}$' or p_client is distinct from ('AG'||left(replace(c.id::text,'-',''),30)) then raise exception 'INVALID_BOT_ID';end if;
   insert into private.demo_native_run(owner_id,algo_id,client_id,config,investment,state) values(u,p_algo,p_client,c.config,p_observed_investment,'running') on conflict(owner_id) do update set algo_id=excluded.algo_id,client_id=excluded.client_id,config=excluded.config,investment=excluded.investment,state='running',updated_at=now();
  elsif c.action='stop' then update private.demo_native_run set state='stopped',updated_at=now() where owner_id=u and algo_id=p_algo and client_id=p_client and state='running';
  else update private.demo_native_run set config=c.config,investment=p_observed_investment,updated_at=now() where owner_id=u and algo_id=p_algo and client_id=p_client and state='running' and p_observed_investment between investment and investment+coalesce(c.topup,0);end if;
  if not found then raise exception 'RUN_MISMATCH';end if;
 end if;
 update private.demo_native_command set status=p_status,result=p_result,updated_at=now() where id=p_id;
 return jsonb_build_object('ok',true,'status',p_status);
end $$;
create function private.demo_native_status(p_owner uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 return jsonb_build_object('run',(select jsonb_build_object('state',state,'config',config,'investment',investment,'updatedAt',updated_at) from private.demo_native_run where owner_id=p_owner),'command',(select jsonb_build_object('id',id,'action',action,'status',status,'result',result,'updatedAt',updated_at) from private.demo_native_command where owner_id=p_owner order by created_at desc limit 1));
end $$;
revoke all on function private.demo_native_worker(text),private.demo_native_enqueue(uuid,uuid,text,jsonb,numeric,numeric),private.demo_native_claim(text),private.demo_native_finish(text,uuid,text,text,text,text,numeric),private.demo_native_status(uuid) from public,anon,authenticated;
grant execute on function private.demo_native_enqueue(uuid,uuid,text,jsonb,numeric,numeric),private.demo_native_claim(text),private.demo_native_finish(text,uuid,text,text,text,text,numeric),private.demo_native_status(uuid) to authenticated;
create function public.airgrid_demo_native_enqueue(p_owner uuid,p_id uuid,p_action text,p_config jsonb,p_investment numeric,p_topup numeric) returns jsonb language sql security invoker set search_path='' as $$select private.demo_native_enqueue(p_owner,p_id,p_action,p_config,p_investment,p_topup)$$;
create function public.airgrid_demo_native_claim(p_token text) returns jsonb language sql security invoker set search_path='' as $$select private.demo_native_claim(p_token)$$;
create function public.airgrid_demo_native_finish(p_token text,p_id uuid,p_status text,p_result text,p_algo text,p_client text,p_observed_investment numeric) returns jsonb language sql security invoker set search_path='' as $$select private.demo_native_finish(p_token,p_id,p_status,p_result,p_algo,p_client,p_observed_investment)$$;
create function public.airgrid_demo_native_status(p_owner uuid) returns jsonb language sql security invoker set search_path='' as $$select private.demo_native_status(p_owner)$$;
revoke all on function public.airgrid_demo_native_enqueue(uuid,uuid,text,jsonb,numeric,numeric),public.airgrid_demo_native_claim(text),public.airgrid_demo_native_finish(text,uuid,text,text,text,text,numeric),public.airgrid_demo_native_status(uuid) from public,anon,authenticated;
grant execute on function public.airgrid_demo_native_enqueue(uuid,uuid,text,jsonb,numeric,numeric),public.airgrid_demo_native_claim(text),public.airgrid_demo_native_finish(text,uuid,text,text,text,text,numeric),public.airgrid_demo_native_status(uuid) to authenticated;
commit;

