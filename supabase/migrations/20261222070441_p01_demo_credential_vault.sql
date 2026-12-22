begin;
create table private.demo_credential_vault (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 envelope text not null check(octet_length(envelope) between 40 and 4096),
 updated_at timestamptz not null default now()
);
alter table private.demo_credential_vault enable row level security;
revoke all on private.demo_credential_vault from public,anon,authenticated;
create function private.demo_credential_owner() returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from auth.users where id=u and coalesce(raw_app_meta_data->>'role','user')<>'admin') then raise exception 'USER_REQUIRED' using errcode='42501'; end if;
 return u;
end $$;
revoke all on function private.demo_credential_owner() from public,anon,authenticated;
create function private.demo_credential_status() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.demo_credential_owner(); t timestamptz;
begin
 select updated_at into t from private.demo_credential_vault where owner_id=u;
 return jsonb_build_object('configured',t is not null,'updatedAt',t,'verified',false,'ip','14.39.52.22');
end $$;
create function private.demo_credential_save(p_envelope text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.demo_credential_owner();
begin
 if p_envelope is null or octet_length(p_envelope) not between 40 and 4096 or p_envelope !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$' then raise exception 'INVALID_ENVELOPE' using errcode='22023'; end if;
 insert into private.demo_credential_vault(owner_id,envelope) values(u,p_envelope) on conflict(owner_id) do update set envelope=excluded.envelope,updated_at=now();
 return private.demo_credential_status();
end $$;
create function private.demo_credential_delete() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=private.demo_credential_owner();
begin
 delete from private.demo_credential_vault where owner_id=u;
 return private.demo_credential_status();
end $$;
revoke all on function private.demo_credential_status(),private.demo_credential_save(text),private.demo_credential_delete() from public,anon,authenticated;
grant execute on function private.demo_credential_status(),private.demo_credential_save(text),private.demo_credential_delete() to authenticated;
create function public.airgrid_demo_credential_status() returns jsonb language sql security invoker set search_path='' as $$select private.demo_credential_status()$$;
create function public.airgrid_demo_credential_save(p_envelope text) returns jsonb language sql security invoker set search_path='' as $$select private.demo_credential_save(p_envelope)$$;
create function public.airgrid_demo_credential_delete() returns jsonb language sql security invoker set search_path='' as $$select private.demo_credential_delete()$$;
revoke all on function public.airgrid_demo_credential_status(),public.airgrid_demo_credential_save(text),public.airgrid_demo_credential_delete() from public,anon,authenticated;
grant execute on function public.airgrid_demo_credential_status(),public.airgrid_demo_credential_save(text),public.airgrid_demo_credential_delete() to authenticated;
commit;
