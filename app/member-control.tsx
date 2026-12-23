'use client';
import {useState,useRef,useEffect} from 'react';
import type {MemberRow} from '../lib/member-profile';
import type {StrategyConfig} from '../lib/shared';
type Props={member:MemberRow;close:()=>void;refresh:()=>Promise<void>;call:(d?:unknown,q?:string)=>Promise<any>};
const sample:StrategyConfig={instId:'XAU-USDT-SWAP',direction:'long',minPx:3450,maxPx:3750,gridNum:10,lever:1,runType:'1',basePos:false};
export default function MemberControl({member,close,refresh,call}:Props){
 const ex=member.execution,active=ex.run&&!ex.run.stoppedAt;
 const [draft,setDraft]=useState<StrategyConfig>(ex.effectiveConfig??sample),[investment,setInvestment]=useState((member.requestedInvestment??member.investment)==null?'':String(member.requestedInvestment??member.investment)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false),attempt=useRef<{signature:string;id:string}|null>(null);
 useEffect(()=>{dialog.current?.showModal();},[]);
 const setN=(key:'minPx'|'maxPx'|'gridNum'|'lever'|'tpTriggerPx'|'slTriggerPx',v:string)=>setDraft(d=>({...d,[key]:v===''?undefined:Number(v)}));
 async function submit(action:'save'|'start'|'stop'){
  if(lock.current)return;
  if(action!=='save'&&!window.confirm(action==='start'?'이 회원의 Mock 봇만 시작하시겠습니까?':'이 회원의 Mock 봇만 종료하시겠습니까?'))return;
  if(action!=='stop'&&(!investment||!Number.isFinite(Number(investment))||Number(investment)<30||Number(investment)>5000)){setError('Mock 투자금은 30~5000 USDT 범위로 입력하세요.');return;}
  const payload={owner:member.id,action,...(action==='stop'?{}:{investment:Number(investment),config:draft})};
  const signature=JSON.stringify(payload);if(attempt.current?.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};
  lock.current=true;setBusy(true);setError('');
  try{await call({action:'admin_member_control',payload:{...payload,requestId:attempt.current.id}});await refresh();close();}
  catch(e){setError(e instanceof Error?e.message:'처리 실패');}
  finally{lock.current=false;setBusy(false);}
 }
 return <dialog ref={dialog} className="member-control" onCancel={e=>{e.preventDefault();if(!busy)close();}}><div className="heading"><div><h2>개별 봇 관리</h2><p>{member.name??member.email??'회원'}{member.name&&member.email?' · '+member.email:''}</p></div><button disabled={busy} onClick={close}>닫기</button></div>
 <p className="muted">회원 희망: 투자금 {member.requestedInvestment??'—'} USDT · 월 수익률 {member.monthlyGoal==null?'미입력':member.monthlyGoal+'%'}</p>{member.demoConnected&&<div className="panel"><b>OKX Demo 연결 성공</b><p>사용 가능 잔액: {member.demoAvailable??"—"} USDT</p>{!member.demoAccountClear&&<p className="blocked">Grid 조회 미확인. 실제 Demo 봇 명령은 아직 차단됩니다.</p>}</div>}{error&&<div role="alert" className="alert">{error}</div>}
 {active?<><div className="state running">실행 중 · Mock</div><dl><dt>실행 ID</dt><dd>{ex.run!.id.slice(0,12)}</dd><dt>시작 시각 (KST)</dt><dd>{new Date(ex.run!.startedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</dd><dt>투자금</dt><dd>{ex.run!.investment} USDT</dd><dt>방향</dt><dd>{ex.run!.config.direction.toUpperCase()}</dd><dt>구간</dt><dd>{ex.run!.config.minPx} – {ex.run!.config.maxPx}</dd><dt>Grid / 레버리지</dt><dd>{ex.run!.config.gridNum} / {ex.run!.config.lever}x</dd><dt>TP / SL</dt><dd>{ex.run!.config.tpTriggerPx??'—'} / {ex.run!.config.slTriggerPx??'—'}</dd></dl><button className="danger" disabled={busy} onClick={()=>submit('stop')}>■ 이 회원 봇 종료 (Mock)</button><p className="muted">설정 또는 투자금 변경은 종료 후 가능합니다. 다른 회원에게 영향이 없습니다.</p></>:<><p className="muted">{ex.overrideConfig?'회원별 저장 전략':ex.effectiveConfig?'공통 전략을 초기값으로 불러왔습니다.':'Mock 입력 예시입니다. 값을 확인 후 저장하세요.'}</p><label>거래 종목<input readOnly value="XAU/USDT Perpetual"/></label><label>거래 방향</label><div className="segments">{(['long','short','neutral'] as const).map(d=><button key={d} className={draft.direction===d?'chosen '+d:d} disabled={busy} onClick={()=>setDraft(v=>{const n={...v,direction:d};if(d==='neutral')delete n.basePos;return n;})}>{d.toUpperCase()}</button>)}</div><div className="fields">{([['minPx','하단 가격'],['maxPx','상단 가격'],['gridNum','Grid 개수'],['lever','레버리지 (x)'],['tpTriggerPx','TP 가격'],['slTriggerPx','SL 가격']] as const).map(([k,label])=><label key={k}>{label}<input type="number" step="any" value={draft[k]??''} disabled={busy} onChange={e=>setN(k,e.target.value)}/></label>)}<label>Grid 방식<select value={draft.runType} disabled={busy} onChange={e=>setDraft(v=>({...v,runType:e.target.value as '1'|'2'}))}><option value="1">등차</option><option value="2">등비</option></select></label><label>투자금 (USDT)<input type="number" min="30" max="5000" step="any" value={investment} disabled={busy} onChange={e=>setInvestment(e.target.value)}/></label></div>{draft.direction!=='neutral'&&<label className="check"><input type="checkbox" disabled={busy} checked={!!draft.basePos} onChange={e=>setDraft(v=>({...v,basePos:e.target.checked}))}/> 시작 시 포지션 열기 (Mock)</label>}<div className="member-actions"><button disabled={busy} onClick={()=>submit('save')}>설정만 저장</button><button className="primary" disabled={busy} onClick={()=>submit('start')}>▶ 저장하고 시작 (Mock)</button></div></>}
 <p className="muted">실제 OKX 주문·포지션·시작 체결 가격은 조회하거나 변경하지 않습니다.</p></dialog>;
}
