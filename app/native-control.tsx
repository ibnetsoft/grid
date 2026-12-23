'use client';
import {useState,useEffect,useRef} from 'react';
import type {MemberRow} from '../lib/member-profile';
import type {StrategyConfig} from '../lib/shared';
type Cmd={id:string;action:string;status:string;result?:string};
type Run={state:string;config:StrategyConfig;investment:number};
const sample:StrategyConfig={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:5,lever:1,runType:'1',basePos:false};
export default function NativeControl({member,close,call}:{member:MemberRow;close:()=>void;call:(d?:unknown,q?:string)=>Promise<any>}){
 const [run,setRun]=useState<Run|null>(null),[command,setCommand]=useState<Cmd|null>(null),[draft,setDraft]=useState<StrategyConfig>({...member.execution.effectiveConfig??sample,lever:1,gridNum:Math.min(10,(member.execution.effectiveConfig??sample).gridNum)}),[investment,setInvestment]=useState(String(member.requestedInvestment??100)),[busy,setBusy]=useState(true),[notice,setNotice]=useState(''),[loaded,setLoaded]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),initialized=useRef(false),lock=useRef(false);
 useEffect(()=>{dialog.current?.showModal();let active=true;const load=async()=>{try{const d=(await call(undefined,'?view=native&owner='+encodeURIComponent(member.id))).native;if(!active)return;setRun(d.run);setCommand(d.command);setLoaded(true);if(d.run?.state==='running'&&!initialized.current){setDraft(d.run.config);setInvestment(String(d.run.investment));}initialized.current=true;}catch{if(active){setLoaded(false);setNotice('Demo 상태를 확인할 수 없습니다.');}}finally{if(active)setBusy(false);}};void load();const t=setInterval(load,5000);return()=>{active=false;clearInterval(t);};},[call,member.id]);
 const running=run?.state==='running',pending=!!command&&['queued','claimed','unknown'].includes(command.status),disabled=busy||!loaded||pending||!member.demoConnected;
 const setN=(key:'minPx'|'maxPx'|'gridNum'|'tpTriggerPx'|'slTriggerPx',v:string)=>setDraft(d=>{const n={...d};if(v==='')delete (n as Partial<StrategyConfig>)[key];else n[key]=Number(v);return n;});
 async function submit(action:'start'|'amend_tpsl'|'stop'){
  if(lock.current||disabled)return;
  const msg=action==='stop'?'이 AIR GRID Demo 봇을 종료하고 가상 포지션을 청산하시겠습니까?':'실제 OKX Demo 요청을 승인하시겠습니까? 운영 거래는 수행하지 않습니다.';
  if(!window.confirm(msg))return;
  if(action==='start'&&(!member.demoAccountClear||!Number.isFinite(Number(investment))||Number(investment)<30||Number(investment)>Math.min(100,member.demoAvailable??0))){setNotice('계정 상태 또는 Demo 투자금 제한을 확인하세요.');return;}
  let config:StrategyConfig|null=action==='stop'?null:draft;
  
  if(action==='amend_tpsl'&&run){config={...run.config};delete config.tpTriggerPx;delete config.slTriggerPx;if(draft.tpTriggerPx!==undefined)config.tpTriggerPx=draft.tpTriggerPx;if(draft.slTriggerPx!==undefined)config.slTriggerPx=draft.slTriggerPx;}
  lock.current=true;setBusy(true);setNotice('');
  try{const r=await call({action:'demo_native_command',payload:{owner:member.id,id:crypto.randomUUID(),action,config,investment:action==='start'?Number(investment):null,topup:null}});setCommand({...r.command,action});setNotice('Worker 대기열에 접수됐습니다. PC에서 승인 후 실제 Demo 결과를 확인하세요.');}catch(e){setNotice(e instanceof Error?e.message:'Demo 요청 실패');}finally{lock.current=false;setBusy(false);}
 }
 return <dialog ref={dialog} className="member-control" onCancel={e=>{e.preventDefault();close();}}><div className="heading"><div><h2>OKX 실제 Demo 봇 관리</h2><p>{member.email}</p></div><button onClick={close}>닫기</button></div>
 <p className="muted">회원 희망: 투자금 {member.requestedInvestment??'—'} USDT · 월 수익률 {member.monthlyGoal==null?'미입력':member.monthlyGoal+'%'}</p><div className="panel"><b>사용 가능 잔액: {member.demoAvailable??'—'} USDT</b><p>{member.demoConnected?'Worker 연결':'Worker 미연결'} · {member.demoAccountClear?'신규 생성 사전조건 확인':'기존 봇 또는 계정 상태 확인 필요'}</p>{run&&<p>최근 확인된 Native Bot: {run.state} · {run.investment} USDT</p>}{command&&<p>최근 명령: {command.action} / {command.status} {command.result??''}</p>}</div>
 {(command?.status==='succeeded'||notice)&&<div className="alert" role="status">{loaded&&command?.status==='succeeded'&&(!notice||notice.startsWith('Worker 대기열'))?(command.action==='stop'?'Demo 봇 종료 및 청산 완료 · 잔여 주문/포지션 없음':command.action==='amend_tpsl'?'TP/SL 변경 완료 · OKX 상세 확인':'Demo 봇 시작 완료 · OKX 상세 확인'):notice}</div>}{pending&&<p className="blocked">명령 결과가 확인될 때까지 추가 실행은 차단됩니다.</p>}
 <label>거래 방향<select disabled={disabled||running} value={draft.direction} onChange={e=>setDraft(d=>{const n={...d,direction:e.target.value as StrategyConfig['direction']};if(n.direction==='neutral')delete n.basePos;return n;})}><option value="long">LONG</option><option value="short">SHORT</option><option value="neutral">NEUTRAL</option></select></label>
 <div className="fields">{([['minPx','하단 가격'],['maxPx','상단 가격'],['gridNum','Grid 개수'],['tpTriggerPx','TP 가격'],['slTriggerPx','SL 가격']] as const).map(([k,label])=><label key={k}>{label}<input type="number" step="any" value={draft[k]??''} disabled={disabled||(running&&['minPx','maxPx','gridNum'].includes(k))} onChange={e=>setN(k,e.target.value)}/></label>)}<label>투자금 (Demo USDT)<input type="number" min="30" max="100" value={investment} disabled={disabled||running} onChange={e=>setInvestment(e.target.value)}/></label></div>
 <p className="muted">검증 한도: XAU-USDT-SWAP, 1x, 2–10 Grid, 최대 100 Demo USDT. PC 현장 승인 필수.</p>
 {running?<div className="member-actions"><button disabled={disabled} onClick={()=>submit('amend_tpsl')}>TP/SL 변경</button><button className="danger" disabled={disabled} onClick={()=>submit('stop')}>■ Demo 종료 및 청산</button></div>:<button className="primary" disabled={disabled||!member.demoAccountClear} onClick={()=>submit('start')}>▶ 실제 Demo 생성 및 시작</button>}
 </dialog>;
}
