import test from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFile} from 'node:fs/promises';
test('required referral signup, immutable graph, confirmed-only descendant privacy and admin directory',async()=>{
 const db=new PGlite(),root='00000000-0000-4000-8000-000000000011',outside='00000000-0000-4000-8000-000000000012',child='00000000-0000-4000-8000-000000000013',grand='00000000-0000-4000-8000-000000000014',pending='00000000-0000-4000-8000-000000000015',invalid='00000000-0000-4000-8000-000000000016';
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',email text,email_confirmed_at timestamptz,created_at timestamptz default now());create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;");
 for(const f of ['20261222053319_p01_baseline.sql','20261222053321_p01_r1_persistent_mock.sql','20261222075000_p01_shared_strategy.sql','20261222080500_p01_member_directory.sql'])await db.exec((await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'abakorea@gmail.com',now()),($2,'outside@example.com',now())",[root,outside]);
 await db.exec((await readFile(new URL('../supabase/migrations/20261222083000_p01_referral_network.sql',import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 await db.exec((await readFile(new URL('../supabase/migrations/20261223031000_p03_referral_consent.sql',import.meta.url),'utf8')).replace(/^\uFEFF/,''));
 const codes=Object.fromEntries((await db.query('select user_id,referral_code from private.member_network')).rows.map(r=>[r.user_id,r.referral_code]));
 const meta=code=>({airgrid_name:'Test Member',airgrid_phone:'010-0000-0000',airgrid_referral_code:code,airgrid_terms_accepted:true,airgrid_privacy_accepted:true,airgrid_terms_version:'2026-12-23-demo-v1',airgrid_privacy_version:'2026-12-23-demo-v1'});
 const add=(id,email,code,confirmed=true)=>db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,case when $3 then now() else null end,$4)',[id,email,confirmed,meta(code)]);
 await assert.rejects(add(invalid,'invalid@example.com','000000000000'),/VALID_REFERRAL_REQUIRED/);
 await assert.rejects(db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[invalid,'invalid@example.com',{airgrid_referral_code:codes[root]}]),/REGISTRATION_PROFILE_REQUIRED/);
 assert.match(codes[root],/^[A-Z][0-9]{3}$/);const legacy=(await db.query('select legacy_referral_code from private.member_network where user_id=$1',[root])).rows[0].legacy_referral_code;assert.match(legacy,/^[A-F0-9]{12}$/);
 await assert.rejects(db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[invalid,'invalid@example.com',{...meta(codes[root]),airgrid_privacy_accepted:false}]),/CONSENT_REQUIRED/);
 await add(child,'child@example.com',legacy);const childCode=(await db.query('select referral_code from private.member_network where user_id=$1',[child])).rows[0].referral_code;
 await add(grand,'grand@example.com',childCode);await add(pending,'pending@example.com',childCode,false);
 const pendingCode=(await db.query('select referral_code from private.member_network where user_id=$1',[pending])).rows[0].referral_code;await assert.rejects(add(invalid,'invalid@example.com',pendingCode),/VALID_REFERRAL_REQUIRED/);
 await db.query('update auth.users set raw_user_meta_data=$1 where id=$2',[meta(codes[outside]),child]);
 const as=(id,sql,params=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,params)).rows[0]?.v});
 const tree=await as(root,'select public.airgrid_referral_tree(null,3) v');assert.equal(tree.nodes.length,3);assert.equal(tree.nodes.find(n=>n.id===child).parentId,root);assert.equal(tree.nodes.find(n=>n.id===grand).parentId,child);assert.equal(tree.roots.length,2);assert.ok(!JSON.stringify(tree).includes('010-0000-0000'));assert.ok(!JSON.stringify(tree).includes('child@example.com'));
 assert.equal((await as(child,'select public.airgrid_referral_tree(null,3) v')).nodes.length,2);await assert.rejects(as(outside,'select public.airgrid_referral_tree($1,3) v',[child]),/OUTSIDE_NETWORK/);await assert.rejects(as(child,'select public.airgrid_referral_tree($1,3) v',[root]),/OUTSIDE_NETWORK/);await assert.rejects(as(pending,'select public.airgrid_referral_tree(null,3) v'),/AUTH_REQUIRED/);await assert.rejects(as(child,'select * from private.member_network'),/permission denied/);
 assert.equal((await as(root,'select public.airgrid_member_directory() v')).find(n=>n.id===child).referrer,'abakorea@gmail.com');
 assert.equal((await as(root,'select public.airgrid_referral_tree(null,1) v')).truncated,true);
 assert.equal((await db.query('select count(*)::int as n from private.member_consents')).rows[0].n,3);
 const shortCodes=(await db.query('select referral_code from private.member_network')).rows.map(x=>x.referral_code);assert.equal(shortCodes.length,5);assert.ok(shortCodes.every(x=>/^[A-Z][0-9]{3}$/.test(x)));assert.equal(new Set(shortCodes).size,5);
 await assert.rejects(as(child,'select * from private.member_consents'),/permission denied/);
 }finally{await db.close();}
});
