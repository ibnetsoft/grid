import {AppError,assertMock} from './mock';
import {localClient,type Session} from './auth';
import {memberAdmin} from './member-profile';
import {pgCall} from './store';
import {sharedState} from './shared';

export type RequestAction='start'|'stop';
export type RequestStatus='pending'|'acknowledged'|'superseded';
export type MemberPreference={owner:string;monthlyGoal:number|null;requestedInvestment:number};
export type BotRequest={id:string;action:RequestAction;status:RequestStatus;monthlyGoal:number|null;requestedInvestment:number;createdAt:string;acknowledgedAt:string|null};
export type AdminRequest=BotRequest&{owner:string;email:string|null;name:string|null};
export type RequestState={monthlyGoal:number|null;requestedInvestment:number;latest:BotRequest|null};
export type AdminRequests={pendingCount:number;requests:AdminRequest[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const g=globalThis as typeof globalThis & {__airGridRequests?:{prefs:Map<string,MemberPreference>;requests:Map<string,AdminRequest>}};
const mem=g.__airGridRequests??(g.__airGridRequests={prefs:new Map(),requests:new Map()});
const persistent=()=>process.env.AIR_GRID_PERSISTENT_MOCK==='1';
function mode(s:Session){assertMock();if(s.accessToken)return 'supabase';if(process.env.VERCEL)throw new AppError(401,'회원 인증 필요');return persistent()?'pg':'memory';}
function admin(s:Session){if(!memberAdmin(s.email))throw new AppError(403,'관리자 권한 필요');}
async function rpc<T>(s:Session,name:string,args:Record<string,unknown>={},sql='') {
 const m=mode(s);
 if(m==='pg')return (await pgCall<{v:T}>(s,'select public.'+name+'('+sql+') v',Object.values(args)))[0].v;
 const c=localClient(s.accessToken);if(!c||!s.accessToken)throw new AppError(401,'회원 인증 필요');
 const r=await c.rpc(name,args);if(r.error)throw new AppError(r.error.code==='42501'?403:r.error.code==='22023'?400:r.error.code==='23505'?409:503,'요청을 처리하지 못했습니다. 입력 및 상태를 확인해 주세요.');
 return r.data as T;
}
function parsePref(p:unknown):{monthlyGoal:number|null;requestedInvestment:number}{
 if(!p||typeof p!=='object'||Array.isArray(p))throw new AppError(400,'잘못된 입력');
 const v=p as Record<string,unknown>,goal=v.monthlyGoal,amount=v.requestedInvestment;
 if(goal!==null&&(typeof goal!=='number'||!Number.isFinite(goal)||goal<0||goal>1000||Math.abs(goal*100-Math.round(goal*100))>1e-8))throw new AppError(400,'월간 희망수익률은 0~1000%, 소수점 2자리까지 입력하세요.');
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<30||amount>5000)throw new AppError(400,'희망 투자금은 30~5000 USDT 범위입니다.');
 return {monthlyGoal:goal as number|null,requestedInvestment:amount};
}
function latest(owner:string){return [...mem.requests.values()].reverse().find(r=>r.owner===owner)??null;}
export async function requestState(s:Session):Promise<RequestState>{
 if(mode(s)!=='memory')return rpc<RequestState>(s,'airgrid_member_request_state');
 const p=mem.prefs.get(s.id),r=latest(s.id);let own:BotRequest|null=null;
 if(r){const {owner:_,email:__,name:___,...rest}=r;void _;void __;void ___;own=rest;}
 return {monthlyGoal:p?.monthlyGoal??null,requestedInvestment:p?.requestedInvestment??(await sharedState(s)).participation.investment,latest:own};
}
export async function savePreferences(s:Session,p:unknown):Promise<RequestState>{
 const v=parsePref(p);
 if(mode(s)!=='memory')return rpc(s,'airgrid_member_preferences_save',{p_goal:v.monthlyGoal,p_investment:v.requestedInvestment},'$1,$2');
 mem.prefs.set(s.id,{owner:s.id,...v});return requestState(s);
}
export async function submitRequest(s:Session,input:unknown):Promise<RequestState>{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError(400,'잘못된 요청');
 const p=input as Record<string,unknown>,action=p.action,id=p.id;
 if(typeof id!=='string'||!uuid.test(id)||(action!=='start'&&action!=='stop'))throw new AppError(400,'잘못된 요청');
 const v=action==='start'?parsePref(p):null;
 if(v&&v.monthlyGoal===null)throw new AppError(400,'월간 희망수익률을 입력하세요.');
 if(mode(s)!=='memory')return rpc(s,'airgrid_member_request_submit',{p_id:id,p_action:action,p_goal:v?.monthlyGoal??null,p_investment:v?.requestedInvestment??null},'$1::uuid,$2,$3,$4');
 const prior=mem.requests.get(id);if(prior){if(prior.owner!==s.id||prior.action!==action||(v&&(prior.monthlyGoal!==v.monthlyGoal||prior.requestedInvestment!==v.requestedInvestment)))throw new AppError(409,'요청 충돌');return requestState(s);}
 const pending=latest(s.id);if(pending?.status==='pending'&&pending.action===action)return requestState(s);
 if(v)mem.prefs.set(s.id,{owner:s.id,...v});
 const prefs=await requestState(s);
 if(pending?.status==='pending')pending.status='superseded';
 mem.requests.set(id,{id,owner:s.id,email:s.email,name:null,action,status:'pending',monthlyGoal:prefs.monthlyGoal,requestedInvestment:prefs.requestedInvestment,createdAt:new Date().toISOString(),acknowledgedAt:null});
 return requestState(s);
}
export async function adminPreferences(s:Session):Promise<MemberPreference[]>{
 admin(s);if(mode(s)!=='memory')return rpc(s,'airgrid_member_preferences_admin');return [...mem.prefs.values()];
}
export async function adminRequests(s:Session):Promise<AdminRequests>{
 admin(s);if(mode(s)!=='memory')return rpc(s,'airgrid_member_requests_admin');
 const rows=[...mem.requests.values()].reverse();return {pendingCount:rows.filter(r=>r.status==='pending').length,requests:rows.sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')).slice(0,100)};
}
export async function acknowledgeRequest(s:Session,input:unknown):Promise<AdminRequests>{
 admin(s);const id=(input as {id?:unknown}|null)?.id;
 if(typeof id!=='string'||!uuid.test(id))throw new AppError(400,'잘못된 요청');
 if(mode(s)!=='memory')return rpc(s,'airgrid_member_request_ack',{p_id:id},'$1::uuid');
 const r=mem.requests.get(id);if(!r)throw new AppError(404,'요청 없음');
 if(r.status==='pending'){r.status='acknowledged';r.acknowledgedAt=new Date().toISOString();}
 return adminRequests(s);
}

