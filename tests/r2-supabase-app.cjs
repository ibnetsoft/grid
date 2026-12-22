// Actual local Auth + JWT/PostgREST plus Next BFF restart; no exchange calls.
const {spawn}=require('node:child_process'),{randomUUID}=require('node:crypto'),net=require('node:net'),assert=require('node:assert/strict');
const {createClient}=require('@supabase/supabase-js');
const port=3120,base='http://127.0.0.1:'+port,env={...process.env,AIR_GRID_MODE:'MOCK',AIR_GRID_PERSISTENT_MOCK:'0',NEXT_TELEMETRY_DISABLED:'1'};
const url=env.AIR_GRID_LOCAL_SUPABASE_URL,key=env.AIR_GRID_LOCAL_SUPABASE_PUBLISHABLE_KEY;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let child,count=0;
function ping(){return new Promise(resolve=>{const s=net.connect(port,'127.0.0.1');s.once('connect',()=>{s.destroy();resolve(true)});s.once('error',()=>resolve(false));s.setTimeout(500,()=>{s.destroy();resolve(false)});});}
async function start(){assert.equal(await ping(),false,'QA port occupied');child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{env,stdio:'inherit'});for(let i=0;i<40;i++){assert.equal(child.exitCode,null);if(await ping())return;await wait(500);}throw Error('QA server not ready');}
async function stop(){if(!child)return;const c=child;child=undefined;if(c.exitCode===null&&c.signalCode===null){const done=new Promise(r=>c.once('exit',r));c.kill();await done;}for(let i=0;i<20;i++){if(!await ping())return;await wait(250);}throw Error('QA port did not close');}
async function req(method='GET',body,cookie='',query=''){const r=await fetch(base+'/api/control'+query,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
async function login(u){const r=await req('POST',{action:'login',...u});assert.equal(r.status,200);assert.match(r.cookie,/^air_grid_session=/);return r.cookie;}
const user=()=>({email:'qa-'+randomUUID()+'@airgrid.local',password:'qa-'+randomUUID()});
const cfg={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:10,lever:1,sz:100,runType:'1',basePos:false};
const cmd={action:'create',key:'r2-'+randomUUID(),payload:cfg,confirm:true};
const check=async(label,fn)=>{await fn();console.log('R2 ACTUAL PASS',++count,label);};
(async()=>{try{
const {parseLocalSupabase}=await import('../lib/local-env.ts');assert.ok(parseLocalSupabase(url,key),'Actual local Auth required');
const ua=user(),ub=user(),make=()=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}),a=make(),b=make();
await start();let ca,cb,id;
await check('BFF signup and login A/B',async()=>{for(const u of [ua,ub])assert.equal((await req('POST',{action:'signup',...u})).status,200);ca=await login(ua);cb=await login(ub);assert.equal((await req('GET',undefined,ca)).data.storage,'supabase');});
await check('wrong password + anonymous rejected',async()=>{assert.equal((await req('POST',{action:'login',email:ua.email,password:'wrong-password'})).status,401);assert.equal((await req()).status,401);});
await check('create and repeat',async()=>{const r=await req('POST',cmd,ca);assert.equal(r.status,200);id=r.data.bot.id;assert.equal((await req('POST',cmd,ca)).data.bot.id,id);});
await check('BFF isolation and admin denial',async()=>{assert.equal((await req('GET',undefined,cb)).data.bots.length,0);assert.equal((await req('GET',undefined,cb,'?view=bot&id='+id)).status,404);assert.equal((await req('POST',{action:'stop_close',key:'r2-'+randomUUID(),payload:{},id,confirm:true},cb)).status,404);assert.equal((await req('GET',undefined,ca,'?view=admin')).status,403);});
await check('actual JWT and PostgREST RLS',async()=>{for(const [client,u] of [[a,ua],[b,ub]]){const r=await client.auth.signInWithPassword(u);assert.equal(r.error,null);assert.equal((await client.auth.getUser(r.data.session.access_token)).error,null);}const ar=await a.from('bot_views').select('bot_id').eq('bot_id',id),br=await b.from('bot_views').select('bot_id').eq('bot_id',id);assert.equal(ar.error,null);assert.equal(br.error,null);assert.equal(ar.data.length,1);assert.equal(br.data.length,0);assert.ok((await a.from('bot_views').update({investment:999}).eq('bot_id',id)).error);const token=(await a.auth.getSession()).data.session.access_token;const [h,p,s]=token.split('.');const forged=[h,p,(s[0]==='A'?'B':'A')+s.slice(1)].join('.');const r=await fetch(url+'/rest/v1/bot_views',{headers:{apikey:key,Authorization:'Bearer '+forged}});assert.ok([401,403].includes(r.status));});
await check('TP/SL through BFF',async()=>{const r=await req('POST',{action:'amend_tpsl',key:'r2-'+randomUUID(),payload:{tpTriggerPx:4000},id,confirm:true},ca);assert.equal(r.status,200);assert.equal(r.data.bot.config.tpTriggerPx,4000);});
await stop();await start();
await check('restart and fresh login persistent data',async()=>{assert.equal((await req('GET',undefined,ca)).status,401);ca=await login(ua);cb=await login(ub);const r=await req('GET',undefined,ca);assert.equal(r.status,200);assert.equal(r.data.storage,'supabase');assert.equal(r.data.bots.length,1);assert.equal(r.data.bots[0].id,id);assert.equal(r.data.bots[0].config.tpTriggerPx,4000);assert.equal(r.data.audit.length,2);assert.equal((await req('GET',undefined,cb)).data.bots.length,0);});
await check('persistent idempotency and stop',async()=>{assert.equal((await req('POST',cmd,ca)).data.bot.id,id);assert.equal((await req('POST',{...cmd,payload:{...cfg,sz:101}},ca)).status,409);const r=await req('POST',{action:'stop_close',key:'r2-'+randomUUID(),payload:{},id,confirm:true},ca);assert.equal(r.status,200);assert.equal(r.data.bot.state,'stopped');});
await check('logout invalidates BFF session',async()=>{assert.equal((await req('POST',{action:'logout'},ca)).status,200);assert.equal((await req('GET',undefined,ca)).status,401);});
console.log('R2 ACTUAL E2E '+count+'/9 PASS');
}catch(e){console.error('R2 ACTUAL E2E FAILED:',e.message);process.exitCode=1;}finally{await stop();}})();
