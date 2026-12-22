import { randomUUID } from 'node:crypto';

export type Direction = 'long'|'short'|'neutral';
export type Config = {instId:string;direction:Direction;minPx:number;maxPx:number;gridNum:number;lever:number;sz:number;runType:'1'|'2';basePos?:boolean;tpTriggerPx?:number;slTriggerPx?:number};
export type Bot = {id:string;owner:string;algoId:string;config:Config;state:'running'|'stopped'|'no_close_position';investment:number;gridProfit:number|null;pnl:number|null;createdAt:string;updatedAt:string};
export type Action = 'create'|'amend_tpsl'|'stop_close'|'stop_keep'|'close_residual';
export class AppError extends Error { status:number; constructor(status:number,message:string){super(message);this.status=status;} }
export function assertMock(){if(process.env.AIR_GRID_MODE && process.env.AIR_GRID_MODE!=='MOCK') throw new AppError(503,'MOCK 모드만 허용됩니다.');if(process.env.VERCEL && !(process.env.VERCEL==='1' && process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='codex/air-grid-p01-r3' && process.env.AIR_GRID_MODE==='MOCK' && process.env.AIR_GRID_PREVIEW_ENABLED==='1')) throw new AppError(503,'P01 클라우드 실행 금지');}
const n=(x:unknown)=>typeof x==='number'&&Number.isFinite(x);
export function validate(input:unknown):Config{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError(400,'설정이 필요합니다.');
 const c=input as Config;
 if(Object.keys(c).some(k=>!['instId','direction','minPx','maxPx','gridNum','lever','sz','runType','basePos','tpTriggerPx','slTriggerPx'].includes(k)))throw new AppError(400,'미지원 필드');
 if(c.instId!=='XAU-USDT-SWAP'||!['long','short','neutral'].includes(c.direction)||!['1','2'].includes(c.runType))throw new AppError(400,'지원 종목, 방향, Grid 방식을 확인하세요.');
 if(!n(c.minPx)||!n(c.maxPx)||c.minPx<=0||c.maxPx<=c.minPx||!Number.isInteger(c.gridNum)||c.gridNum<2||c.gridNum>100||!Number.isInteger(c.lever)||c.lever<1||c.lever>10||!n(c.sz)||c.sz<30||c.sz>5000)throw new AppError(400,'Mock 검증 범위: 가격 순서, Grid 2~100, 레버리지 1~10, 30~5000 USDT.');
 if(c.basePos!==undefined&&(typeof c.basePos!=='boolean'||c.direction==='neutral'))throw new AppError(400,'Neutral에는 basePos를 전송할 수 없습니다.');
 for(const p of [c.tpTriggerPx,c.slTriggerPx])if(p!==undefined&&(!n(p)||p<=0))throw new AppError(400,'TP/SL 가격을 확인하세요.');
 return {...c};
}
type Audit={owner:string;action:Action;botId:string;at:string};
type Command={fingerprint:string;result:Bot};
export const sampleConfig:Config={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:10,lever:1,sz:100,runType:'1',basePos:false};
export class MockAdapter {
 private bots=new Map<string,Bot>(); private commands=new Map<string,Command>();private audits:Audit[]=[];
 constructor(seed=false){if(seed){for(const [owner,direction,index,pnl] of [['demo-a','long',1,3.4],['demo-a','neutral',2,-1.1],['demo-b','short',3,2.2]] as const){ const date='2026-12-22T02:00:00.000Z';const config={...sampleConfig,direction};if(direction==='neutral')delete config.basePos;this.bots.set(`sample-${index}`,{id:`sample-${index}`,owner,algoId:`MOCK-${index}`,config,state:'running',investment:100,gridProfit:1.2,pnl,createdAt:date,updatedAt:date});}}}
 list(owner:string){return Array.from(this.bots.values()).filter(b=>b.owner===owner).map(b=>structuredClone(b));}
 get(owner:string,id:string){const b=this.bots.get(id);if(!b||b.owner!==owner)throw new AppError(404,'봇을 찾을 수 없습니다.');return structuredClone(b);}
 audit(owner:string){return this.audits.filter(a=>a.owner===owner).map(a=>({...a}));}
 adminSummary(){return {bots:this.bots.size,running:[...this.bots.values()].filter(b=>b.state==='running').length,actions:this.audits.length,accounts:new Set([...this.bots.values()].map(b=>b.owner)).size};}
 execute(owner:string,key:string,action:Action,payload:unknown,id?:string):Bot{
  assertMock(); if(!/^[a-zA-Z0-9-]{8,80}$/.test(key))throw new AppError(400,'유효한 요청 ID가 필요합니다.');
  if(!['create','amend_tpsl','stop_close','stop_keep','close_residual'].includes(action))throw new AppError(403,'P01 미지원 명령');
  const sort=(value:unknown):unknown=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,sort(v)])):value;
  const fingerprint=JSON.stringify(sort({action,id,payload}));const slot=JSON.stringify([owner,key]);const prior=this.commands.get(slot);if(prior){if(prior.fingerprint!==fingerprint)throw new AppError(409,'동일 요청 ID의 내용이 다릅니다.');return structuredClone(prior.result);}
  const now=new Date().toISOString();let b:Bot;
  if(action==='create'){const config=validate(payload);b={id:randomUUID(),owner,algoId:'MOCK-'+randomUUID(),config,state:'running',investment:config.sz,gridProfit:null,pnl:null,createdAt:now,updatedAt:now};}
  else{b=this.get(owner,id??'');if(action==='close_residual'){if(b.state!=='no_close_position')throw new AppError(409,'유지된 포지션 상태가 아닙니다.');b.state='stopped';}
   else{if(b.state!=='running')throw new AppError(409,'실행 중인 봇만 변경/종료 가능합니다.');if(action==='amend_tpsl'){if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).some(k=>!['tpTriggerPx','slTriggerPx'].includes(k)))throw new AppError(400,'TP/SL만 변경 가능합니다.');b.config=validate({...b.config,...payload});}else b.state=action==='stop_keep'?'no_close_position':'stopped';}b.updatedAt=now;}
  this.bots.set(b.id,structuredClone(b));this.commands.set(slot,{fingerprint,result:structuredClone(b)});this.audits.push({owner,action,botId:b.id,at:now});return structuredClone(b);
 }
}
const g=globalThis as typeof globalThis & {__airGridMock?:MockAdapter};
export const adapter=g.__airGridMock??(g.__airGridMock=new MockAdapter(true));
