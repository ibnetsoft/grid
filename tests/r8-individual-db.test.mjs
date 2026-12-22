import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
test('independent admin member strategies, execution snapshots, replay, isolation and user OFF',async()=>{
 const db=new PGlite(),admin='00000000-0000-4000-8000-000000000011',a='00000000-0000-4000-8000-000000000012',b='00000000-0000-4000-8000-000000000013',pending='00000000-0000-4000-8000-000000000014';
 const cfg={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:10,lever:1,runType:'1'},other={...cfg,direction:'short',minPx:3400,gridNum:20};
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz,created_at timestamptz default now());create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 for(const f of ['20261222053319_p01_baseline.sql','20261222053321_p01_r1_persistent_mock.sql','20261222075000_p01_shared_strategy.sql','20261222080500_p01_member_directory.sql'])await db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'abakorea@gmail.com',now()),($2,'a@example.com',now()),($3,'b@example.com',now()),($4,'pending@example.com',null)",[admin,a,b,pending]);
 for(const f of ['20261222083000_p01_referral_network.sql','20261222085000_p01_individual_runs.sql'])await db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 const as=(id,sql,params=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,params)).rows[0]?.v});
 const control=(actor,id,action,inv,config,key=randomUUID())=>as(actor,'select public.airgrid_admin_member_control($1,$2,$3,$4,$5) v',[id,action,inv,config,key]);
 const state=id=>as(id,'select public.airgrid_shared_state() v');
 await assert.rejects(control(a,b,'start',100,cfg),/CONTROLLER_REQUIRED/);
 await assert.rejects(control(admin,pending,'start',100,cfg),/MEMBER_REQUIRED/);
 await assert.rejects(control(admin,a,'start',100,{...cfg,gridNum:1}),/INVALID_CONFIG/);
 const save=await control(admin,a,'save',120,cfg);assert.equal(save.run,null);assert.equal((await state(a)).participation.investment,120);
 const key=randomUUID();const first=await control(admin,a,'start',120,cfg,key);assert.ok(first.run.id);assert.equal(first.run.startedByAdmin,true);
 assert.equal((await control(admin,a,'start',120,cfg,key)).run.id,first.run.id);
 await assert.rejects(control(admin,a,'start',130,cfg,key),/REQUEST_CONFLICT/);
 const second=await control(admin,b,'start',230,other);assert.notEqual(second.run.id,first.run.id);assert.equal(second.run.config.direction,'short');
 await as(admin,'select public.airgrid_shared_publish($1) v',[{...cfg,gridNum:30}]);
 assert.equal((await state(a)).execution.run.config.gridNum,10);assert.equal((await state(b)).execution.run.config.gridNum,20);
 await assert.rejects(control(admin,a,'save',130,other),/STOP_BEFORE_CHANGE/);
 await assert.rejects(as(a,'select public.airgrid_shared_participate(130,true) v'),/STOP_BEFORE_CHANGE/);
 await assert.rejects(as(a,'select * from private.member_runs'),/permission denied/);
 await control(admin,a,'stop',null,null);assert.equal((await state(a)).participation.enabled,false);assert.equal((await state(b)).participation.enabled,true);
 await control(admin,a,'start',120,cfg,key);assert.equal((await state(a)).participation.enabled,false);
 const next=await as(a,'select public.airgrid_shared_participate(150,true) v');assert.notEqual(next.execution.run.id,first.run.id);assert.equal(next.execution.run.investment,150);
 assert.equal((await as(a,'select public.airgrid_shared_participate(150,false) v')).participation.enabled,false);
 const dir=await as(admin,'select public.airgrid_member_directory() v');assert.equal(dir.find(m=>m.id===b).execution.run.id,second.run.id);assert.equal(dir.find(m=>m.id===a).enabled,false);
 assert.equal((await db.query('select count(*)::int n from private.member_runs')).rows[0].n,3);
 }finally{await db.close();}
});
