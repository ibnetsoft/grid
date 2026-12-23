begin;
create or replace function private.member_directory() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'member_directory_read',jsonb_build_object('mode','MOCK'));
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',u.id,'registeredAt',u.created_at,'email',u.email,'confirmed',u.email_confirmed_at is not null,
 'name',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_name')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),'') else null end,
 'phone',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_phone')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_phone'),24),'') else null end,
 'referrer',case when parent.id is not null then coalesce(nullif(left(trim(parent.raw_user_meta_data->>'airgrid_name'),60),''),parent.email) else null end,
 'referralCode',n.referral_code,'balance',w.initial_equity,'investment',p.investment,'currentBalance',case when w.updated_at>now()-interval '120 seconds' then w.equity else null end,'cumulativeReturn',case when w.updated_at>now()-interval '120 seconds' and w.initial_equity>0 then (w.equity-w.initial_equity)/w.initial_equity*100 else null end,'demoRunState',nr.state,'demoInvestment',nr.investment,'demoCommandStatus',(select c.status from private.demo_native_command c where c.owner_id=u.id order by c.created_at desc limit 1),'demoAvailable',case when w.updated_at>now()-interval '120 seconds' then w.available else null end,'demoObservedAt',w.updated_at,'demoConnected',coalesce(w.updated_at>now()-interval '120 seconds',false),'demoAccountClear',coalesce(w.account_clear and w.updated_at>now()-interval '120 seconds',false),'enabled',exists(select 1 from private.member_runs r where r.owner_id=u.id and r.stopped_at is null),'execution',private.member_execution(u.id)
 ) order by u.created_at desc,u.id) from auth.users u left join private.demo_worker_balance w on w.owner_id=u.id left join private.demo_native_run nr on nr.owner_id=u.id left join private.strategy_participation p on p.owner_id=u.id left join private.member_network n on n.user_id=u.id left join auth.users parent on parent.id=n.referrer_id),'[]'::jsonb);
end $$;
create or replace function private.demo_native_enqueue(p_owner uuid,p_id uuid,p_action text,p_config jsonb,p_investment numeric,p_topup numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare b private.demo_worker_balance%rowtype; r private.demo_native_run%rowtype; prior private.demo_native_command%rowtype;
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 if p_owner is null or p_id is null or p_action not in ('start','amend_tpsl','stop') then raise exception 'INVALID_COMMAND';end if;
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
  if p_topup is not null or (p_config-array['tpTriggerPx','slTriggerPx'])<>(r.config-array['tpTriggerPx','slTriggerPx']) then raise exception 'TP_SL_ONLY';end if;
 end if;
 update private.demo_native_command set status='blocked',result='QUEUE_EXPIRED',updated_at=now() where owner_id=p_owner and status='queued' and created_at<now()-interval '90 seconds';
 insert into private.demo_native_command(id,owner_id,actor_id,action,config,investment,topup) values(p_id,p_owner,auth.uid(),p_action,p_config,p_investment,p_topup);
 return jsonb_build_object('id',p_id,'status','queued');
end $$;

commit;
