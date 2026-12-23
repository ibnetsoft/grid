import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
test('member request inbox: goals, owner isolation, idempotency, supersede, admin ack, no bot execution',async()=>{
 const db=new PGlite(),admin=randomUUID(),alice=randomUUID(),bob=randomUUID(),pending=randomUUID();
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz,created_at timestamptz default now());create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 const load=async f=>db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 for(const f of ['20261222053319_p01_baseline.sql','20261222053321_p01_r1_persistent_mock.sql','20261222075000_p01_shared_strategy.sql','20261222080500_p01_member_directory.sql'])await load(f);
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'abakorea@gmail.com',now()),($2,'alice@example.test',now()),($3,'bob@example.test',now()),($4,'pending@example.test',null)",[admin,alice,bob,pending]);
 for(const f of ['20261222083000_p01_referral_network.sql','20261222085000_p01_individual_runs.sql'])await load(f);
 await load('20261223094818_p06_member_bot_requests.sql');
 const as=(id,sql,params=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,params)).rows[0]?.v});
 const own=id=>as(id,'select public.airgrid_member_request_state() v');
 const inbox=id=>as(id,'select public.airgrid_member_requests_admin() v');
 const save=(id,goal,amount)=>as(id,'select public.airgrid_member_preferences_save($1,$2) v',[goal,amount]);
 const submit=(id,req,action,goal=null,amount=null)=>as(id,'select public.airgrid_member_request_submit($1,$2,$3,$4) v',[req,action,goal,amount]);
 const ack=(id,req)=>as(id,'select public.airgrid_member_request_ack($1) v',[req]);
 assert.deepEqual(await own(alice),{latest:null,monthlyGoal:null,requestedInvestment:100});
 await assert.rejects(own(pending),/AUTH_REQUIRED/);
 await assert.rejects(inbox(bob),/ADMIN_REQUIRED/);
 await assert.rejects(as(bob,'select public.airgrid_member_preferences_admin() v'),/ADMIN_REQUIRED/);
 await assert.rejects(as(bob,'select * from private.member_preferences'),/permission denied/);
 await assert.rejects(as(bob,'select * from private.member_bot_requests'),/permission denied/);
 await assert.rejects(as(alice,'select public.airgrid_shared_participate(100,true) v'),/permission denied/);
 await assert.rejects(save(alice,5.123,80),/INVALID_PREFERENCE/);
 await assert.rejects(save(alice,-1,80),/INVALID_PREFERENCE/);
 await assert.rejects(save(alice,10,29),/INVALID_PREFERENCE/);
 await assert.rejects(submit(alice,randomUUID(),'start',null,80),/GOAL_REQUIRED/);
 assert.equal((await save(alice,7.25,80)).monthlyGoal,7.25);
 assert.equal((await own(bob)).monthlyGoal,null);
 const start=randomUUID(),stop=randomUUID();
 assert.equal((await submit(alice,start,'start',8.75,90)).latest.id,start);
 assert.equal((await submit(alice,start,'start',8.75,90)).latest.id,start);
 assert.equal((await submit(alice,randomUUID(),'start',8.75,90)).latest.id,start);
 await assert.rejects(submit(bob,start,'start',8.75,90),/REQUEST_CONFLICT/);
 await assert.rejects(submit(alice,start,'start',9,90),/REQUEST_CONFLICT/);
 assert.equal((await inbox(admin)).pendingCount,1);
 assert.equal((await inbox(admin)).requests[0].monthlyGoal,8.75);
 assert.equal((await as(admin,'select public.airgrid_member_preferences_admin() v'))[0].requestedInvestment,90);
 await assert.rejects(ack(bob,start),/ADMIN_REQUIRED/);
 assert.equal((await submit(alice,stop,'stop')).latest.id,stop);
 assert.equal((await inbox(admin)).requests.find(x=>x.id===start).status,'superseded');
 assert.equal((await inbox(admin)).pendingCount,1);
 assert.equal((await ack(admin,stop)).pendingCount,0);
 assert.equal((await own(alice)).latest.status,'acknowledged');
 assert.equal((await ack(admin,stop)).pendingCount,0);
 assert.equal((await own(bob)).latest,null);
 assert.equal((await db.query('select count(*)::int n from private.member_runs')).rows[0].n,0);
 // Admin-only individual settings and independent Mock execution remain available.
 const config={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:5,lever:1,runType:'1',basePos:false};
 await as(admin,'select public.airgrid_admin_member_control($1,$2,$3,$4,$5) v',[alice,'save',85,config,randomUUID()]);
 await as(admin,'select public.airgrid_admin_member_control($1,$2,$3,$4,$5) v',[alice,'start',85,config,randomUUID()]);
 assert.equal((await db.query('select count(*)::int n from private.member_runs where owner_id=$1 and stopped_at is null',[alice])).rows[0].n,1);
 await as(admin,'select public.airgrid_admin_member_control($1,$2,$3,$4,$5) v',[alice,'stop',null,null,randomUUID()]);
 assert.equal((await db.query('select count(*)::int n from private.member_runs where stopped_at is null')).rows[0].n,0);
 }finally{await db.close();}
});

