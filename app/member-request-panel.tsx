'use client';
import {useEffect,useRef,useState} from 'react';
import type {RequestState,RequestAction} from '../lib/member-requests';
type Props={call:(d?:unknown,q?:string)=>Promise<any>};
export default function MemberRequestPanel({call}:Props){
 const [state,setState]=useState<RequestState|null>(null),[goal,setGoal]=useState(''),[investment,setInvestment]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const lock=useRef(false),epoch=useRef(0),initial=useRef(false),attempt=useRef<{signature:string;id:string}|null>(null);
 useEffect(()=>{let active=true;let inFlight=false;const load=async()=>{if(inFlight||lock.current)return;inFlight=true;const generation=epoch.current;try{const data=(await call(undefined,'?view=member_requests')).requests as RequestState;if(!active||generation!==epoch.current)return;setState(data);setError('');if(!initial.current){initial.current=true;setGoal(data.monthlyGoal==null?'':String(data.monthlyGoal));setInvestment(String(data.requestedInvestment));}}catch{if(active&&generation===epoch.current)setError('요청 정보를 불러올 수 없습니다.');}finally{inFlight=false;}};void load();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load();},15000);return()=>{active=false;window.clearInterval(timer);};},[call]);
 async function submit(action:'save'|RequestAction){
  if(lock.current||!state)return;
  const monthlyGoal=goal.trim()===''?null:Number(goal),requestedInvestment=Number(investment);
  if(action!=='stop'&&((monthlyGoal!==null&&(!Number.isFinite(monthlyGoal)||monthlyGoal<0||monthlyGoal>1000||Math.abs(monthlyGoal*100-Math.round(monthlyGoal*100))>1e-8))||!Number.isFinite(requestedInvestment)||requestedInvestment<30||requestedInvestment>5000)){setError('희망수익률은 0~1000% (소수점 2자리), 희망 투자금은 30~5000 USDT입니다.');return;}
  if(action==='start'&&monthlyGoal===null){setError('월간 희망수익률을 입력해 주세요.');return;}
  lock.current=true;epoch.current++;setBusy(true);setNotice('');setError('');
  try{
   if(action==='save'){const d=(await call({action:'member_preferences_save',payload:{monthlyGoal,requestedInvestment}})).requests as RequestState;setState(d);setNotice('희망 설정을 저장했습니다.');}
   else{const payload=action==='start'?{action,monthlyGoal,requestedInvestment}:{action};const signature=JSON.stringify(payload);if(attempt.current?.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};const d=(await call({action:'member_request_submit',payload:{...payload,id:attempt.current.id}})).requests as RequestState;setState(d);attempt.current=null;setNotice('관리자에게 '+(action==='start'?'시작':'중지')+' 요청을 보냈습니다.');}
  }catch(e){setError(e instanceof Error?e.message:'요청 실패');}finally{lock.current=false;setBusy(false);}
 }
 return <section className="panel formpanel member-request-panel"><h2>희망 설정 및 봇 요청</h2><p className="muted">희망수익률은 목표를 전달하기 위한 정보이며 수익 보장이나 자동 전략 설정값이 아닙니다.</p>
 {error&&<div role="alert" className="alert">{error}</div>}{notice&&<div role="status" className="state running">{notice}</div>}
 <div className="fields"><label>월간 희망수익률 (%)<input type="number" min="0" max="1000" step="0.01" placeholder="희망 수익률 입력" value={goal} disabled={!state||busy} onChange={e=>setGoal(e.target.value)}/></label><label>희망 투자금 (USDT)<input type="number" min="30" max="5000" step="any" value={investment} disabled={!state||busy} onChange={e=>setInvestment(e.target.value)}/></label></div>
 <button disabled={!state||busy} onClick={()=>void submit('save')}>희망 설정 저장</button>
 <div className="member-actions"><button className="primary" disabled={!state||busy||state.latest?.status==='pending'&&state.latest.action==='start'} onClick={()=>void submit('start')}>▶ 봇 시작 요청</button><button className="danger" disabled={!state||busy||state.latest?.status==='pending'&&state.latest.action==='stop'} onClick={()=>void submit('stop')}>■ 봇 중지 요청</button></div>
 {state?.latest&&<div className="panel request-summary"><strong>최근 요청: {state.latest.action==='start'?'시작':'중지'}</strong><span className={'state '+(state.latest.status==='pending'?'running':'stopped')}>{state.latest.status==='pending'?'관리자 확인 대기':state.latest.status==='acknowledged'?'관리자 확인 완료':'새 요청으로 대체됨'}</span><small>{new Date(state.latest.createdAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</small></div>}
 <p className="muted">버튼은 관리자 알림만 생성합니다. 관리자가 개별 봇을 직접 실행·종료하며, 알림 확인은 실행 완료가 아닙니다.</p></section>;
}

