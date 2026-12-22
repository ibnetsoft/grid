-- Referral-only network; no sponsorship placement, payouts or trading.
begin;
create table private.member_network(
 user_id uuid primary key references auth.users(id) on delete cascade,
 referral_code text not null unique default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)) check(referral_code ~ '^[A-F0-9]{12}$'),
 referrer_id uuid references auth.users(id) on delete set null,
 check(referrer_id is distinct from user_id)
);
create index member_network_referrer on private.member_network(referrer_id);
alter table private.member_network enable row level security;
revoke all on private.member_network from public,anon,authenticated;
-- Preserve preexisting accounts as roots; do not infer links from free-text metadata.
insert into private.member_network(user_id) select id from auth.users on conflict(user_id) do nothing;
create function private.capture_referral() returns trigger language plpgsql security definer set search_path='' as $$
declare code text:=upper(trim(coalesce(new.raw_user_meta_data->>'airgrid_referral_code',''))); parent uuid; name text:=trim(coalesce(new.raw_user_meta_data->>'airgrid_name','')); phone text:=trim(coalesce(new.raw_user_meta_data->>'airgrid_phone',''));
begin
 if jsonb_typeof(new.raw_user_meta_data->'airgrid_name') is distinct from 'string' or char_length(name) not between 1 and 60 or name ~ '[[:cntrl:]]' or jsonb_typeof(new.raw_user_meta_data->'airgrid_phone') is distinct from 'string' or phone !~ '^\+?[0-9() -]{8,24}$' or char_length(regexp_replace(phone,'[^0-9]','','g')) not between 8 and 15 then raise exception 'REGISTRATION_PROFILE_REQUIRED' using errcode='22023'; end if;
 if new.email is null or code !~ '^[A-F0-9]{12}$' then raise exception 'VALID_REFERRAL_REQUIRED' using errcode='22023'; end if;
 select n.user_id into parent from private.member_network n join auth.users u on u.id=n.user_id where n.referral_code=code and u.email_confirmed_at is not null;
 if parent is null or parent=new.id then raise exception 'VALID_REFERRAL_REQUIRED' using errcode='22023'; end if;
 insert into private.member_network(user_id,referrer_id) values(new.id,parent);
 return new;
end $$;
revoke all on function private.capture_referral() from public,anon,authenticated;
create trigger airgrid_capture_referral after insert on auth.users for each row execute function private.capture_referral();
create function private.referral_tree(p_root uuid,p_depth integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); root uuid:=coalesce(p_root,viewer); own_code text; is_admin boolean; result_nodes jsonb:='[]'::jsonb; root_choices jsonb:='[]'::jsonb; frontier uuid[]; next_frontier uuid[]; batch jsonb; remaining integer; lvl integer; cut boolean:=false;
begin
 if viewer is null or not exists(select 1 from auth.users where id=viewer and email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 if p_depth is null or p_depth not between 1 and 10 then raise exception 'INVALID_DEPTH' using errcode='22023'; end if;
 is_admin:=private.shared_controller();
 if not exists(select 1 from auth.users where id=root and email_confirmed_at is not null) then raise exception 'OUTSIDE_NETWORK' using errcode='42501'; end if;
 if not is_admin and not exists(with recursive ancestors as (
  select user_id,referrer_id from private.member_network where user_id=root union
  select n.user_id,n.referrer_id from private.member_network n join ancestors a on n.user_id=a.referrer_id
 ) select 1 from ancestors where user_id=viewer) then raise exception 'OUTSIDE_NETWORK' using errcode='42501'; end if;
 select referral_code into own_code from private.member_network where user_id=viewer;
 if own_code is null then raise exception 'NETWORK_REQUIRED' using errcode='55000'; end if;
 if is_admin then
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name) order by r.created_at,r.id),'[]'::jsonb) into root_choices from
  (select u.id,coalesce(nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),''),'회원 '||left(n.referral_code,6)) name,u.created_at
   from private.member_network n join auth.users u on u.id=n.user_id where n.referrer_id is null and u.email_confirmed_at is not null order by u.created_at,u.id limit 500) r;
 end if;
 frontier:=array[root];
 for lvl in 0..p_depth loop
  remaining:=500-jsonb_array_length(result_nodes);
  if remaining<=0 then cut:=true;exit; end if;
  select coalesce(jsonb_agg(r.item order by r.joined,r.id),'[]'::jsonb) into batch from (
   select u.id,u.created_at joined,jsonb_build_object('id',u.id,'name',coalesce(nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),''),'회원 '||left(n.referral_code,6)),
    'code',n.referral_code,'joinedAt',u.created_at,'parentId',case when lvl=0 then null else n.referrer_id end,'depth',lvl,
    'hasChildren',exists(select 1 from private.member_network c join auth.users cu on cu.id=c.user_id where c.referrer_id=n.user_id and cu.email_confirmed_at is not null)) item
   from private.member_network n join auth.users u on u.id=n.user_id
   where n.user_id=any(frontier) and u.email_confirmed_at is not null order by u.created_at,u.id limit remaining) r;
  result_nodes:=result_nodes||batch;
  select array_agg((item->>'id')::uuid) into frontier from jsonb_array_elements(batch) item;
  if coalesce(cardinality(frontier),0)=0 then exit; end if;
  select array_agg(q.user_id) into next_frontier from (
    select n.user_id from private.member_network n join auth.users u on u.id=n.user_id where n.referrer_id=any(frontier) and u.email_confirmed_at is not null order by u.created_at,n.user_id limit 501) q;
  if coalesce(cardinality(next_frontier),0)=0 then exit; end if;
  if lvl=p_depth or cardinality(next_frontier)>500-jsonb_array_length(result_nodes) then cut:=true;end if;
  frontier:=next_frontier;
 end loop;
 return jsonb_build_object('viewer',viewer,'code',own_code,'root',root,'nodes',result_nodes,'roots',root_choices,'truncated',cut);
end $$;
revoke all on function private.referral_tree(uuid,integer) from public,anon,authenticated;
grant execute on function private.referral_tree(uuid,integer) to authenticated;
create function public.airgrid_referral_tree(p_root uuid default null,p_depth integer default 3) returns jsonb language sql security invoker set search_path='' as $$ select private.referral_tree(p_root,p_depth) $$;
revoke all on function public.airgrid_referral_tree(uuid,integer) from public,anon,authenticated;
grant execute on function public.airgrid_referral_tree(uuid,integer) to authenticated;
-- The admin directory now reads the immutable relationship, not editable metadata.
create or replace function private.member_directory() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'member_directory_read',jsonb_build_object('mode','MOCK'));
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',u.id,'registeredAt',u.created_at,'email',u.email,'confirmed',u.email_confirmed_at is not null,
 'name',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_name')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),'') else null end,
 'phone',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_phone')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_phone'),24),'') else null end,
 'referrer',case when parent.id is not null then coalesce(nullif(left(trim(parent.raw_user_meta_data->>'airgrid_name'),60),''),parent.email) else null end,
 'referralCode',n.referral_code,'balance',null,'investment',p.investment,'currentBalance',null,'cumulativeReturn',null,'enabled',coalesce(p.enabled,false)
 ) order by u.created_at desc,u.id) from auth.users u left join private.strategy_participation p on p.owner_id=u.id left join private.member_network n on n.user_id=u.id left join auth.users parent on parent.id=n.referrer_id),'[]'::jsonb);
end $$;
commit;
