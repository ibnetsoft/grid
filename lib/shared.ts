import {randomUUID} from 'node:crypto';
import {AppError,assertMock,validate,type Config} from './mock';
import {localClient,demoAccounts,type Session} from './auth';
import {pgCall} from './store';
export type StrategyConfig=Omit<Config,'sz'>;
export type MemberRun={id:string;config:StrategyConfig;investment:number;source:'individual'|'common';startedAt:string;stoppedAt:string|null;startedByAdmin:boolean};
export type MemberExecution={overrideConfig:StrategyConfig|null;effectiveConfig:StrategyConfig|null;run:MemberRun|null};
export type SharedState={controller:boolean;strategy:{config:StrategyConfig;version:number;updatedAt:string}|null;participation:{investment:number;enabled:boolean};execution:MemberExecution};
const isController=(s:Session)=>s.email.toLowerCase()==='abakorea@gmail.com';
type Memory={strategy:SharedState['strategy'];members:Map<string,SharedState['participation']>;overrides:Map<string,StrategyConfig>;runs:Map<string,MemberRun>;commands:Map<string,string>};
const g=globalThis as typeof globalThis & {__airGridIndividual?:Memory};
const mock=g.__airGridIndividual??(g.__airGridIndividual={strategy:null,members:new Map(),overrides:new Map(),runs:new Map(),commands:new Map()});
const persistent=()=>process.env.AIR_GRID_PERSISTENT_MOCK==='1';
async function rpc<T>(s:Session,name:string,args:Record<string,unknown>={}):Promise<T>{
 const c=localClient(s.accessToken);if(!c||!s.accessToken)throw new AppError(401,'Auth required');
 const r=await c.rpc(name,args);if(r.error)throw new AppError(r.error.code==='42501'?403:r.error.code==='22023'?400:['55000','23505'].includes(r.error.code)?409:503,'봇 요청을 처리할 수 없습니다. 권한·설정·실행 상태를 확인해 주세요.');
 return r.data as T;
}
function normalized(input:unknown):StrategyConfig{
 if(!input||typeof input!=='object'||Array.isArray(input)||'sz' in input)throw new AppError(400,'Invalid strategy');
 const validated=validate({...input,sz:100});const {sz:_,...config}=validated;void _;return config;
}
function execution(id:string):MemberExecution{return {overrideConfig:mock.overrides.get(id)??null,effectiveConfig:mock.overrides.get(id)??mock.strategy?.config??null,run:mock.runs.get(id)??null};}
function isActive(run:MemberRun|null){return !!run&&!run.stoppedAt;}
function amount(n:unknown):n is number{return typeof n==='number'&&Number.isFinite(n)&&n>=30&&n<=5000;}
function transition(actor:string,id:string,action:'save'|'start'|'stop',investment:number|null,config:StrategyConfig|null){
 const before=execution(id),active=isActive(before.run);
 if(action==='stop'){if(active){mock.runs.set(id,{...before.run!,stoppedAt:new Date().toISOString()});mock.members.set(id,{investment:before.run!.investment,enabled:false});}return execution(id);}
 if(!amount(investment))throw new AppError(400,'Mock investment: 30–5000 USDT');
 if(active){if(action==='start'&&investment===before.run!.investment&&(!config||JSON.stringify(config)===JSON.stringify(before.run!.config)))return before;throw new AppError(409,'봇 종료 후 변경할 수 있습니다.');}
 const cfg=config??before.effectiveConfig;if(action==='start'&&!cfg)throw new AppError(409,'먼저 전략을 저장하세요.');
 if(config)mock.overrides.set(id,config);
 mock.members.set(id,{investment,enabled:action==='start'});
 if(action==='start')mock.runs.set(id,{id:randomUUID(),config:structuredClone(cfg!),investment,source:mock.overrides.has(id)?'individual':'common',startedAt:new Date().toISOString(),stoppedAt:null,startedByAdmin:actor!==id});
 return execution(id);
}
export async function sharedState(s:Session):Promise<SharedState>{assertMock();if(s.accessToken)return rpc(s,'airgrid_shared_state');if(persistent())return (await pgCall<{v:SharedState}>(s,'select public.airgrid_shared_state() v'))[0].v;return {controller:isController(s),strategy:mock.strategy,participation:mock.members.get(s.id)??{investment:100,enabled:false},execution:execution(s.id)};}
export async function publish(s:Session,payload:unknown){assertMock();if(!isController(s))throw new AppError(403,'Strategy controller only');const config=normalized(payload);
 if(s.accessToken)return rpc<SharedState>(s,'airgrid_shared_publish',{p_config:config});if(persistent())return (await pgCall<{v:SharedState}>(s,'select public.airgrid_shared_publish($1::jsonb) v',[JSON.stringify(config)]))[0].v;if(JSON.stringify(mock.strategy?.config)!==JSON.stringify(config))mock.strategy={config,version:(mock.strategy?.version??0)+1,updatedAt:new Date().toISOString()};return sharedState(s);}
export async function participate(s:Session,payload:unknown){assertMock();if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new AppError(400,'Invalid participation');const p=payload as {investment:number;enabled:boolean};if(Object.keys(p).some(k=>!['investment','enabled'].includes(k))||!amount(p.investment)||typeof p.enabled!=='boolean')throw new AppError(400,'Mock investment: 30–5000 USDT');
 if(s.accessToken)return rpc<SharedState>(s,'airgrid_shared_participate',{p_investment:p.investment,p_enabled:p.enabled});if(persistent())return (await pgCall<{v:SharedState}>(s,'select public.airgrid_shared_participate($1,$2) v',[p.investment,p.enabled]))[0].v;transition(s.id,s.id,p.enabled?'start':isActive(execution(s.id).run)?'stop':'save',p.investment,null);return sharedState(s);}
export async function adminMemberControl(s:Session,input:unknown):Promise<MemberExecution>{
 assertMock();if(!isController(s))throw new AppError(403,'관리자 권한 필요');if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError(400,'Invalid request');
 const p=input as {owner:string;action:'save'|'start'|'stop';investment?:number;config?:unknown;requestId:string};
 if(Object.keys(p).some(k=>!['owner','action','investment','config','requestId'].includes(k))||typeof p.owner!=='string'||!['save','start','stop'].includes(p.action)||typeof p.requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.requestId))throw new AppError(400,'Invalid request');
 const inv=p.action==='stop'?null:p.investment;if(p.action!=='stop'&&!amount(inv))throw new AppError(400,'Mock investment: 30–5000 USDT');
 const config=p.action==='stop'?null:normalized(p.config);
 if(s.accessToken||persistent()){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.owner))throw new AppError(400,'Invalid member');}
 if(s.accessToken)return rpc(s,'airgrid_admin_member_control',{p_owner:p.owner,p_action:p.action,p_investment:inv,p_config:config,p_request_id:p.requestId});
 if(persistent())return (await pgCall<{v:MemberExecution}>(s,'select public.airgrid_admin_member_control($1::uuid,$2,$3,$4::jsonb,$5::uuid) v',[p.owner,p.action,inv,config?JSON.stringify(config):null,p.requestId]))[0].v;
 if(!demoAccounts.some(a=>a.id===p.owner))throw new AppError(404,'Member not found');
 const fingerprint=JSON.stringify({owner:p.owner,action:p.action,inv,config}),prior=mock.commands.get(p.requestId);if(prior){if(prior!==fingerprint)throw new AppError(409,'Request conflict');return execution(p.owner);}
 const result=transition(s.id,p.owner,p.action,inv??null,config);mock.commands.set(p.requestId,fingerprint);return result;
}
