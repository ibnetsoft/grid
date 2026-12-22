-- Member directory is accessible only to the verified strategy controller.
-- Personal fields are self-reported metadata, never authorization claims.
begin;
create function private.member_directory() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.shared_controller() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 insert into private.audit_events(owner_id,action,redacted) values(auth.uid(),'member_directory_read',jsonb_build_object('mode','MOCK'));
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',u.id,'registeredAt',u.created_at,'email',u.email,'confirmed',u.email_confirmed_at is not null,
 'name',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_name')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_name'),60),'') else null end,
 'phone',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_phone')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_phone'),24),'') else null end,
 'referrer',case when jsonb_typeof(u.raw_user_meta_data->'airgrid_referrer')='string' then nullif(left(trim(u.raw_user_meta_data->>'airgrid_referrer'),120),'') else null end,
 'balance',null,'investment',p.investment,'currentBalance',null,'cumulativeReturn',null,'enabled',coalesce(p.enabled,false)
 ) order by u.created_at desc,u.id) from auth.users u left join private.strategy_participation p on p.owner_id=u.id),'[]'::jsonb);
end $$;
revoke all on function private.member_directory() from public,anon,authenticated;
grant execute on function private.member_directory() to authenticated;
create function public.airgrid_member_directory() returns jsonb language sql security invoker set search_path='' as $$ select private.member_directory() $$;
revoke all on function public.airgrid_member_directory() from public,anon,authenticated;
grant execute on function public.airgrid_member_directory() to authenticated;
commit;
