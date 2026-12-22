import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';
test('directory returns self-reported fields only to confirmed owner, no secrets or invented balance',async()=>{
 const db=new PGlite(),admin='00000000-0000-4000-8000-000000000011',user='00000000-0000-4000-8000-000000000012',pending='00000000-0000-4000-8000-000000000013';
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz,created_at timestamptz default now());create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 for(const f of ['20261222053319_p01_baseline.sql','20261222053321_p01_r1_persistent_mock.sql','20261222075000_p01_shared_strategy.sql','20261222080500_p01_member_directory.sql'])await db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 await db.query("insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,'abakorea@gmail.com',now(),'{}'),($2,'member@example.com',now(),$4),($3,'unconfirmed@example.com',null,'{}')",[admin,user,pending,{airgrid_name:'Test User',airgrid_phone:'010-0000-0000',airgrid_referrer:'Referrer',role:'admin',email:'abakorea@gmail.com',secret:'not-returned'}]);
 const as=(id,sql,params=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,params)).rows[0]?.v});
 await assert.rejects(as(user,'select public.airgrid_member_directory() v'),/ADMIN_REQUIRED/);
 await assert.rejects(as(pending,'select public.airgrid_member_directory() v'),/ADMIN_REQUIRED/);
 await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role anon');return tx.query('select public.airgrid_member_directory()')}),/permission denied/);
 await assert.rejects(as(user,'select * from auth.users'),/permission denied/);
 await as(user,'select public.airgrid_shared_participate(350,false) v');
 const rows=await as(admin,'select public.airgrid_member_directory() v');assert.equal(rows.length,3);const u=rows.find(x=>x.id===user);assert.equal(u.name,'Test User');assert.equal(u.phone,'010-0000-0000');assert.equal(u.email,'member@example.com');assert.equal(u.referrer,'Referrer');assert.equal(u.investment,350);assert.equal(u.balance,null);assert.equal(u.currentBalance,null);assert.equal(u.cumulativeReturn,null);assert.equal(rows.find(x=>x.id===admin).investment,null);assert.ok(!JSON.stringify(rows).includes('not-returned'));assert.equal((await db.query("select count(*)::int n from private.audit_events where action='member_directory_read'")).rows[0].n,1);
 }finally{await db.close();}
});
