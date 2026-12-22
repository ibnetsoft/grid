import {AppError,assertMock,validate,type Config} from './mock';
import {localClient,type Session} from './auth';
import {pgCall} from './store';
export type StrategyConfig=Omit<Config,'sz'>;
export type SharedState={controller:boolean;strategy:{config:StrategyConfig;version:number;updatedAt:string}|null;participation:{investment:number;enabled:boolean}};
const isController=(s:Session)=>s.email.toLowerCase()==='abakorea@gmail.com';
const g=globalThis as typeof globalThis & {__airGridShared?:{strategy:SharedState['strategy'];members:Map<string,SharedState['participation']>}};
const mock=g.__airGridShared??(g.__airGridShared={strategy:null,members:new Map()});
async function rpc(s:Session,name:string,args:Record<string,unknown>={}):Promise<SharedState>{
 const c=localClient(s.accessToken);if(!c||!s.accessToken)throw new AppError(401,'Auth required');
 const r=await c.rpc(name,args);if(r.error)throw new AppError(r.error.code==='42501'?403:r.error.code==='22023'?400:r.error.code==='55000'?409:503,'Shared strategy request failed');
 return r.data as SharedState;
}
export async function sharedState(s:Session):Promise<SharedState>{assertMock();if(s.accessToken)return rpc(s,'airgrid_shared_state');if(process.env.AIR_GRID_PERSISTENT_MOCK==='1')return (await pgCall<{v:SharedState}>(s,'select public.airgrid_shared_state() v'))[0].v;return {controller:isController(s),strategy:mock.strategy,participation:mock.members.get(s.id)??{investment:100,enabled:false}};}
export async function publish(s:Session,payload:unknown){assertMock();if(!isController(s))throw new AppError(403,'Strategy controller only');if(!payload||typeof payload!=='object'||Array.isArray(payload)||'sz' in payload)throw new AppError(400,'Invalid strategy');const validated=validate({...payload,sz:100});const {sz:_,...config}=validated;void _;
 if(s.accessToken)return rpc(s,'airgrid_shared_publish',{p_config:config});if(process.env.AIR_GRID_PERSISTENT_MOCK==='1')return (await pgCall<{v:SharedState}>(s,'select public.airgrid_shared_publish($1::jsonb) v',[JSON.stringify(config)]))[0].v;if(JSON.stringify(mock.strategy?.config)!==JSON.stringify(config))mock.strategy={config,version:(mock.strategy?.version??0)+1,updatedAt:new Date().toISOString()};return sharedState(s);}
export async function participate(s:Session,payload:unknown){assertMock();if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new AppError(400,'Invalid participation');const p=payload as {investment:number;enabled:boolean};if(Object.keys(p).some(k=>!['investment','enabled'].includes(k))||typeof p.investment!=='number'||!Number.isFinite(p.investment)||p.investment<30||p.investment>5000||typeof p.enabled!=='boolean')throw new AppError(400,'Mock investment: 30–5000 USDT');
 if(s.accessToken)return rpc(s,'airgrid_shared_participate',{p_investment:p.investment,p_enabled:p.enabled});if(process.env.AIR_GRID_PERSISTENT_MOCK==='1')return (await pgCall<{v:SharedState}>(s,'select public.airgrid_shared_participate($1,$2) v',[p.investment,p.enabled]))[0].v;if(p.enabled&&!mock.strategy)throw new AppError(409,'Publish strategy first');mock.members.set(s.id,{investment:p.investment,enabled:p.enabled});return sharedState(s);}
