-- P01-R1: persistence for native bot MOCK only; no exchange access path.
begin;
alter table public.bot_views add column algo_id text, add column config jsonb, add column created_at timestamptz not null default now();
alter table private.commands add column result jsonb;
create unique index mock_connection_per_owner on private.okx_connections(owner_id,environment);

-- The public wrapper is invoker; the narrowly scoped private definer performs
-- atomic writes to the otherwise inaccessible command and read-model tables.
create function private.mock_execute(p_key text,p_action text,p_payload jsonb,p_bot uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid:=auth.uid(); c uuid; b uuid; cfg jsonb; st text; aid text; t timestamptz:=now(); result_row jsonb; previous_row private.commands%rowtype; h text; ver integer; created timestamptz; role_name text;
begin
  if u is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  select coalesce(raw_app_meta_data->>'role','user') into role_name from auth.users where id=u;
  if not found or role_name='admin' then raise exception 'USER_REQUIRED' using errcode='42501'; end if;
  if not coalesce(p_confirm,false) or p_key is null or p_key !~ '^[A-Za-z0-9-]{8,80}$' or p_action is null or p_action not in ('create','amend_tpsl','stop_close','stop_keep','close_residual') or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'INVALID_REQUEST' using errcode='22023'; end if;
  if (p_action='create' and p_bot is not null) or (p_action<>'create' and p_bot is null) then raise exception 'INVALID_TARGET' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
  insert into private.okx_connections(owner_id,environment,status) values(u,'DEMO','mock') on conflict(owner_id,environment) do nothing;
  select id into strict c from private.okx_connections where owner_id=u and environment='DEMO';
  h:=encode(sha256(convert_to(jsonb_build_object('action',p_action,'bot',p_bot,'payload',p_payload)::text,'UTF8')),'hex');
  select * into previous_row from private.commands where owner_id=u and connection_id=c and environment='DEMO' and idempotency_key=p_key;
  if found then
    if previous_row.payload_hash<>h then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='23505'; end if;
    if previous_row.state<>'verified' or previous_row.result is null then raise exception 'COMMAND_UNKNOWN' using errcode='55000'; end if;
    return previous_row.result;
  end if;
  if p_action='create' then cfg:=p_payload; st:='running'; b:=gen_random_uuid(); aid:='MOCK-'||gen_random_uuid()::text; created:=t;
  else
    select v.config,v.state,v.algo_id,v.created_at into cfg,st,aid,created from public.bot_views v where v.owner_id=u and v.connection_id=c and v.environment='DEMO' and v.bot_id=p_bot for update;
    if not found then raise exception 'BOT_NOT_FOUND' using errcode='P0002'; end if;
    b:=p_bot;
    if p_action='close_residual' then
      if st<>'no_close_position' then raise exception 'STATE_CONFLICT' using errcode='55000'; end if; st:='stopped';
    else
      if st<>'running' then raise exception 'STATE_CONFLICT' using errcode='55000'; end if;
      if p_action='amend_tpsl' then
        if p_payload='{}'::jsonb or (p_payload - array['tpTriggerPx','slTriggerPx']) <> '{}'::jsonb then raise exception 'INVALID_TPSL' using errcode='22023'; end if;
        cfg:=cfg||p_payload;
      elsif p_action='stop_keep' then st:='no_close_position'; else st:='stopped'; end if;
    end if;
  end if;
  if (cfg - array['instId','direction','minPx','maxPx','gridNum','lever','sz','runType','basePos','tpTriggerPx','slTriggerPx'])<>'{}'::jsonb
    or not (cfg ?& array['instId','direction','minPx','maxPx','gridNum','lever','sz','runType'])
    or cfg->>'instId' is distinct from 'XAU-USDT-SWAP' or not coalesce(cfg->>'direction' in ('long','short','neutral'),false) or not coalesce(cfg->>'runType' in ('1','2'),false)
    or jsonb_typeof(cfg->'minPx') is distinct from 'number' or jsonb_typeof(cfg->'maxPx') is distinct from 'number'
    or jsonb_typeof(cfg->'gridNum') is distinct from 'number' or jsonb_typeof(cfg->'lever') is distinct from 'number' or jsonb_typeof(cfg->'sz') is distinct from 'number'
    or (cfg ? 'basePos' and (jsonb_typeof(cfg->'basePos') is distinct from 'boolean' or cfg->>'direction'='neutral'))
    or (cfg ? 'tpTriggerPx' and jsonb_typeof(cfg->'tpTriggerPx') is distinct from 'number') or (cfg ? 'slTriggerPx' and jsonb_typeof(cfg->'slTriggerPx') is distinct from 'number')
  then raise exception 'INVALID_CONFIG' using errcode='22023'; end if;
  if (cfg->>'minPx')::numeric<=0 or (cfg->>'maxPx')::numeric<=(cfg->>'minPx')::numeric or (cfg->>'maxPx')::numeric>1000000000
    or (cfg->>'gridNum')::numeric not between 2 and 100 or trunc((cfg->>'gridNum')::numeric)<>(cfg->>'gridNum')::numeric
    or (cfg->>'lever')::numeric not between 1 and 10 or trunc((cfg->>'lever')::numeric)<>(cfg->>'lever')::numeric
    or (cfg->>'sz')::numeric not between 30 and 5000
    or (cfg ? 'tpTriggerPx' and (cfg->>'tpTriggerPx')::numeric<=0) or (cfg ? 'slTriggerPx' and (cfg->>'slTriggerPx')::numeric<=0)
  then raise exception 'INVALID_CONFIG' using errcode='22023'; end if;
  if p_action='create' then
    insert into private.bots(id,owner_id,connection_id,environment,inst_id,algo_id,algo_cl_ord_id,state) values(b,u,c,'DEMO',cfg->>'instId',aid,replace(b::text,'-',''),st);
    insert into public.bot_views(bot_id,owner_id,connection_id,environment,inst_id,state,direction,min_px,max_px,grid_num,investment,algo_id,config,created_at,collected_at)
    values(b,u,c,'DEMO',cfg->>'instId',st,cfg->>'direction',(cfg->>'minPx')::numeric,(cfg->>'maxPx')::numeric,(cfg->>'gridNum')::integer,(cfg->>'sz')::numeric,aid,cfg,created,t);
  else
    update private.bots set state=st where id=b and owner_id=u;
    update public.bot_views set state=st,config=cfg,collected_at=t where bot_id=b and owner_id=u;
  end if;
  if p_action in ('create','amend_tpsl') then
    select coalesce(max(version),0)+1 into ver from private.bot_configs where bot_id=b;
    insert into private.bot_configs(bot_id,version,config,config_hash) values(b,ver,cfg,encode(sha256(convert_to(cfg::text,'UTF8')),'hex'));
  end if;
  result_row:=jsonb_build_object('id',b,'owner',u,'algoId',aid,'config',cfg,'state',st,'investment',(cfg->>'sz')::numeric,'pnl',null,'gridProfit',null,'createdAt',created,'updatedAt',t);
  insert into private.commands(owner_id,environment,connection_id,bot_id,action,idempotency_key,payload_hash,state,result) values(u,'DEMO',c,b,p_action,p_key,h,'verified',result_row);
  insert into private.audit_events(owner_id,action,target_id,redacted) values(u,p_action,b,jsonb_build_object('mode','MOCK'));
  return result_row;
end $$;
revoke all on function private.mock_execute(text,text,jsonb,uuid,boolean) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.mock_execute(text,text,jsonb,uuid,boolean) to authenticated;
create function public.airgrid_mock_execute(p_key text,p_action text,p_payload jsonb,p_bot uuid,p_confirm boolean) returns jsonb language sql security invoker set search_path='' as $$ select private.mock_execute(p_key,p_action,p_payload,p_bot,p_confirm) $$;
revoke all on function public.airgrid_mock_execute(text,text,jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function public.airgrid_mock_execute(text,text,jsonb,uuid,boolean) to authenticated;

create function private.mock_audit() returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('owner',owner_id,'action',action,'botId',target_id,'at',created_at) order by created_at desc) from private.audit_events where owner_id=auth.uid()),'[]'::jsonb);
end $$;
create function private.mock_admin_summary() returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and raw_app_meta_data->>'role'='admin') then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  return jsonb_build_object('accounts',(select count(*) from auth.users),'bots',(select count(*) from private.bots),'running',(select count(*) from private.bots where state='running'),'actions',(select count(*) from private.audit_events));
end $$;
revoke all on function private.mock_audit(),private.mock_admin_summary() from public,anon,authenticated;
grant execute on function private.mock_audit(),private.mock_admin_summary() to authenticated;
create function public.airgrid_mock_audit() returns jsonb language sql security invoker set search_path='' as $$ select private.mock_audit() $$;
create function public.airgrid_mock_admin_summary() returns jsonb language sql security invoker set search_path='' as $$ select private.mock_admin_summary() $$;
revoke all on function public.airgrid_mock_audit(),public.airgrid_mock_admin_summary() from public,anon,authenticated;
grant execute on function public.airgrid_mock_audit(),public.airgrid_mock_admin_summary() to authenticated;
commit;
