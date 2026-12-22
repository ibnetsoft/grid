import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';
test('shared strategy controller, isolation, direct RPC denial and live version',async()=>{
 const db=new PGlite();const a='00000000-0000-4000-8000-000000000011',b='00000000-0000-4000-8000-000000000012',c='00000000-0000-4000-8000-000000000013';
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 for(const f of ['20261222053319_p01_baseline.sql','20261222053321_p01_r1_persistent_mock.sql','20261222075000_p01_shared_strategy.sql'])await db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'abakorea@gmail.com',now()),($2,'member@example.com',now()),($3,'unconfirmed@example.com',null)",[a,b,c]);
 const as=(id,sql,params=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,params)).rows[0]?.v});
 const config={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:10,lever:1,runType:'1'};
 await assert.rejects(as(b,'select public.airgrid_shared_publish($1) v',[config]),/CONTROLLER_REQUIRED/);
 await assert.rejects(as(c,'select public.airgrid_shared_state() v'),/AUTH_REQUIRED/);
 await assert.rejects(as(b,'select public.airgrid_shared_participate(100,true) v'),/STRATEGY_REQUIRED/);
 assert.equal((await as(a,'select public.airgrid_shared_publish($1) v',[config])).strategy.version,1);
 assert.equal((await as(b,'select public.airgrid_shared_participate(250,true) v')).participation.investment,250);
 assert.equal((await as(a,'select public.airgrid_shared_state() v')).participation.enabled,false);
 await as(a,'select public.airgrid_shared_publish($1) v',[{...config,gridNum:12}]);
 const member=await as(b,'select public.airgrid_shared_state() v');assert.equal(member.strategy.config.gridNum,12);assert.equal(member.participation.enabled,true);
 await assert.rejects(as(b,'select public.airgrid_mock_execute($1,$2,$3,null,true) v',['deny-1234','create',{...config,sz:100}]),/permission denied/);
 await assert.rejects(as(b,'select * from private.strategy_participation'),/permission denied/);
 await assert.rejects(as(b,'select public.airgrid_shared_participate(99999,true) v'),/INVALID_PARTICIPATION/);
 assert.equal((await as(b,'select public.airgrid_shared_participate(250,false) v')).participation.enabled,false);
 }finally{await db.close();}
});
