-- Demo membership: short codes, old aliases and immutable consent receipts.
begin;
alter table private.member_network add column legacy_referral_code text unique check(legacy_referral_code ~ '^[A-F0-9]{12}$');
alter table private.member_network drop constraint member_network_referral_code_check;
alter table private.member_network alter column referral_code drop default;
create sequence private.member_referral_code_seq as integer minvalue 0 maxvalue 25999 start 0 no cycle;
revoke all on sequence private.member_referral_code_seq from public,anon,authenticated;
create function private.next_member_referral_code() returns text language plpgsql volatile set search_path='' as $$
declare n integer:=nextval('private.member_referral_code_seq'::regclass);
begin
 return chr(65+n/1000)||lpad((n%1000)::text,3,'0');
end $$;
revoke all on function private.next_member_referral_code() from public,anon,authenticated;
update private.member_network set legacy_referral_code=referral_code,referral_code=private.next_member_referral_code();
alter table private.member_network alter column referral_code set default private.next_member_referral_code();
alter table private.member_network add constraint member_network_referral_code_check check(referral_code ~ '^[A-Z][0-9]{3}$');
create table private.member_consents(
 user_id uuid primary key references auth.users(id) on delete cascade,
 terms_version text not null,
 privacy_version text not null,
 accepted_at timestamptz not null default now()
);
alter table private.member_consents enable row level security;
revoke all on private.member_consents from public,anon,authenticated;
create or replace function private.capture_referral() returns trigger language plpgsql security definer set search_path='' as $$
declare code text:=upper(trim(coalesce(new.raw_user_meta_data->>'airgrid_referral_code',''))); parent uuid; name text:=trim(coalesce(new.raw_user_meta_data->>'airgrid_name','')); phone text:=trim(coalesce(new.raw_user_meta_data->>'airgrid_phone',''));
begin
 if jsonb_typeof(new.raw_user_meta_data->'airgrid_name') is distinct from 'string' or char_length(name) not between 1 and 60 or name ~ '[[:cntrl:]]' or jsonb_typeof(new.raw_user_meta_data->'airgrid_phone') is distinct from 'string' or phone !~ '^\+?[0-9() -]{8,24}$' or char_length(regexp_replace(phone,'[^0-9]','','g')) not between 8 and 15 then raise exception 'REGISTRATION_PROFILE_REQUIRED' using errcode='22023'; end if;
 if new.raw_user_meta_data->'airgrid_terms_accepted' is distinct from 'true'::jsonb or new.raw_user_meta_data->'airgrid_privacy_accepted' is distinct from 'true'::jsonb or new.raw_user_meta_data->>'airgrid_terms_version' is distinct from '2026-12-23-demo-v1' or new.raw_user_meta_data->>'airgrid_privacy_version' is distinct from '2026-12-23-demo-v1' then raise exception 'CONSENT_REQUIRED' using errcode='22023'; end if;
 if new.email is null or code !~ '^([A-Z][0-9]{3}|[A-F0-9]{12})$' then raise exception 'VALID_REFERRAL_REQUIRED' using errcode='22023'; end if;
 select n.user_id into parent from private.member_network n join auth.users u on u.id=n.user_id where (n.referral_code=code or n.legacy_referral_code=code) and u.email_confirmed_at is not null;
 if parent is null or parent=new.id then raise exception 'VALID_REFERRAL_REQUIRED' using errcode='22023'; end if;
 insert into private.member_network(user_id,referrer_id) values(new.id,parent);
 insert into private.member_consents(user_id,terms_version,privacy_version) values(new.id,'2026-12-23-demo-v1','2026-12-23-demo-v1');
 return new;
end $$;
revoke all on function private.capture_referral() from public,anon,authenticated;
commit;
