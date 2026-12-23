begin;
create or replace function private.capture_referral() returns trigger language plpgsql security definer set search_path='' as $$
declare code text:=upper(trim(coalesce(new.raw_user_meta_data->>'airgrid_referral_code',''))); parent uuid; name text:=trim(coalesce(new.raw_user_meta_data->>'airgrid_name','')); phone text:=trim(coalesce(new.raw_user_meta_data->>'airgrid_phone',''));
begin
 if jsonb_typeof(new.raw_user_meta_data->'airgrid_name') is distinct from 'string' or char_length(name) not between 1 and 60 or name ~ '[[:cntrl:]]' or jsonb_typeof(new.raw_user_meta_data->'airgrid_phone') is distinct from 'string' or phone !~ '^\+?[0-9() -]{8,24}$' or char_length(regexp_replace(phone,'[^0-9]','','g')) not between 8 and 15 then raise exception 'REGISTRATION_PROFILE_REQUIRED' using errcode='22023'; end if;
 if jsonb_typeof(new.raw_user_meta_data->'airgrid_okx_uid') is distinct from 'string' or coalesce(new.raw_user_meta_data->>'airgrid_okx_uid','') !~ '^[0-9]{1,32}$' then raise exception 'OKX_UID_REQUIRED' using errcode='22023'; end if;
 if new.raw_user_meta_data->'airgrid_terms_accepted' is distinct from 'true'::jsonb or new.raw_user_meta_data->'airgrid_privacy_accepted' is distinct from 'true'::jsonb or new.raw_user_meta_data->>'airgrid_terms_version' is distinct from '2026-12-23-demo-v2' or new.raw_user_meta_data->>'airgrid_privacy_version' is distinct from '2026-12-23-demo-v2' then raise exception 'CONSENT_REQUIRED' using errcode='22023'; end if;
 if new.email is null or code !~ '^([A-Z][0-9]{3}|[A-F0-9]{12})$' then raise exception 'VALID_REFERRAL_REQUIRED' using errcode='22023'; end if;
 select n.user_id into parent from private.member_network n join auth.users u on u.id=n.user_id where (n.referral_code=code or n.legacy_referral_code=code) and u.email_confirmed_at is not null;
 if parent is null or parent=new.id then raise exception 'VALID_REFERRAL_REQUIRED' using errcode='22023'; end if;
 insert into private.member_network(user_id,referrer_id) values(new.id,parent);
 insert into private.member_consents(user_id,terms_version,privacy_version) values(new.id,'2026-12-23-demo-v2','2026-12-23-demo-v2');
 return new;
end $$;
revoke all on function private.capture_referral() from public,anon,authenticated;
create or replace function private.member_directory() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'member_directory_read',jsonb_build_object('mode','MOCK'));
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',u.id,'registeredAt',u.created_at,'email',u.email,'confirmed',u.email_confirmed_at is not null,
 'name',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_name')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),'') else null end,
 'phone',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_phone')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_phone'),24),'') else null end,
 'okxUid',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_okx_uid')='string' and u.raw_user_meta_data->>'airgrid_okx_uid' ~ '^[0-9]{1,32}$' then u.raw_user_meta_data->>'airgrid_okx_uid' else null end,
 'referrer',case when parent.id is not null then coalesce(nullif(left(trim(parent.raw_user_meta_data->>'airgrid_name'),60),''),parent.email) else null end,
 'referralCode',n.referral_code,'balance',w.initial_equity,'investment',p.investment,'currentBalance',case when w.updated_at>now()-interval '120 seconds' then w.equity else null end,'cumulativeReturn',case when w.updated_at>now()-interval '120 seconds' and w.initial_equity>0 then (w.equity-w.initial_equity)/w.initial_equity*100 else null end,'demoRunState',nr.state,'demoInvestment',nr.investment,'demoCommandStatus',(select c.status from private.demo_native_command c where c.owner_id=u.id order by c.created_at desc limit 1),'demoAvailable',case when w.updated_at>now()-interval '120 seconds' then w.available else null end,'demoObservedAt',w.updated_at,'demoConnected',coalesce(w.updated_at>now()-interval '120 seconds',false),'demoAccountClear',coalesce(w.account_clear and w.updated_at>now()-interval '120 seconds',false),'enabled',exists(select 1 from private.member_runs r where r.owner_id=u.id and r.stopped_at is null),'execution',private.member_execution(u.id)
 ) order by u.created_at desc,u.id) from auth.users u left join private.demo_worker_balance w on w.owner_id=u.id left join private.demo_native_run nr on nr.owner_id=u.id left join private.strategy_participation p on p.owner_id=u.id left join private.member_network n on n.user_id=u.id left join auth.users parent on parent.id=n.referrer_id),'[]'::jsonb);
end $$;
commit;
