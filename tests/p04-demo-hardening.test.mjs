import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
test('Demo directory reflects actual run, mock separation, stale balance and amendment denial',async()=>{
 const db=new PGlite();const admin=randomUUID(),member=randomUUID();
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz,created_at timestamptz default now());create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 const load=async f=>db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 for(const f of ['20261222053319_p01_baseline.sql','20261222053321_p01_r1_persistent_mock.sql','20261222075000_p01_shared_strategy.sql','20261222080500_p01_member_directory.sql'])await load(f);
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'abakorea@gmail.com',now()),($2,'member@example.test',now())",[admin,member]);
 for(const f of ['20261222083000_p01_referral_network.sql','20261222085000_p01_individual_runs.sql'])await load(f);
 // Minimal copies of private worker schemas: no live API or key material.
 await db.exec("create table private.demo_worker_binding(owner_id uuid primary key,enabled boolean);create table private.demo_worker_balance(owner_id uuid primary key,initial_equity numeric,equity numeric,available numeric,account_clear boolean,updated_at timestamptz);create table private.demo_native_run(owner_id uuid primary key,state text,investment numeric,config jsonb);create table private.demo_native_command(id uuid primary key,owner_id uuid,actor_id uuid,action text,config jsonb,investment numeric,topup numeric,status text default 'queued',created_at timestamptz default now(),updated_at timestamptz default now(),result text);");
 await load('20261223052000_p04_demo_admin_hardening.sql');
 await db.exec("grant execute on function private.demo_native_enqueue(uuid,uuid,text,jsonb,numeric,numeric) to authenticated;");
 await db.query("insert into private.demo_worker_balance values($1,5000,5050,4970,false,now());",[member]);
 await db.query("insert into private.demo_native_run values($1,'running',80,'{}');",[member]);
 const as=(id,sql,params=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,params)).rows[0]?.v});
 const rows=await as(admin,'select public.airgrid_member_directory() v');const row=rows.find(x=>x.id===member);assert.equal(row.demoRunState,'running');assert.equal(row.demoInvestment,80);assert.equal(row.cumulativeReturn,1);assert.equal(row.enabled,false);
 await assert.rejects(as(member,'select public.airgrid_member_directory() v'),/ADMIN_REQUIRED/);
 await assert.rejects(as(admin,"select private.demo_native_enqueue($1,$2,'amend_grid',null,null,1) v",[member,randomUUID()]),/INVALID_COMMAND/);
 await db.query("update private.demo_worker_balance set updated_at=now()-interval '3 minutes' where owner_id=$1",[member]);
 const stale=(await as(admin,'select public.airgrid_member_directory() v')).find(x=>x.id===member);assert.equal(stale.cumulativeReturn,null);assert.equal(stale.demoConnected,false);
 // New registrations require a self-reported OKX UID; legacy accounts remain readable.
 await load('20261223031000_p03_referral_consent.sql');
 await load('20261223062519_p05_okx_uid_signup.sql');
 const code=(await db.query('select referral_code from private.member_network where user_id=$1',[admin])).rows[0].referral_code;
 const id=randomUUID(),meta={airgrid_name:'UID Test',airgrid_phone:'010-0000-0000',airgrid_referral_code:code,airgrid_terms_accepted:true,airgrid_privacy_accepted:true,airgrid_terms_version:'2026-12-23-demo-v2',airgrid_privacy_version:'2026-12-23-demo-v2'};
 const add=(value)=>db.query("insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,'uid-test@example.test',now(),$2)",[id,value]);
 await assert.rejects(add(meta),/OKX_UID_REQUIRED/);
 await assert.rejects(add({...meta,airgrid_okx_uid:'abc'}),/OKX_UID_REQUIRED/);
 await assert.rejects(add({...meta,airgrid_okx_uid:12345}),/OKX_UID_REQUIRED/);
 await add({...meta,airgrid_okx_uid:'0012345678901234567890'});
 const updated=await as(admin,'select public.airgrid_member_directory() v');
 assert.equal(updated.find(x=>x.id===id).okxUid,'0012345678901234567890');
 assert.equal(updated.find(x=>x.id===member).okxUid,null);
 await assert.rejects(as(id,'select public.airgrid_member_directory() v'),/ADMIN_REQUIRED/);
 assert.equal((await db.query('select privacy_version from private.member_consents where user_id=$1',[id])).rows[0].privacy_version,'2026-12-23-demo-v2');
 }finally{await db.close();}
});
