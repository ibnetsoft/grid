'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {AdminRequests} from '../lib/member-requests';
type Props={call:(d?:unknown,q?:string)=>Promise<any>;onManage:(query:string)=>void};
export default function AdminNotificationCenter({call,onManage}:Props){
 const [data,setData]=useState<AdminRequests|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const load=useCallback(async()=>{if(lock.current)return;lock.current=true;try{setData((await call(undefined,'?view=admin_requests')).notifications);setError('');}catch{setError('알림 갱신 실패');}finally{lock.current=false;}},[call]);
 useEffect(()=>{const initial=window.setTimeout(()=>void load(),0);const t=window.setInterval(()=>{if(document.visibilityState==='visible')void load();},15000);const visible=()=>{if(document.visibilityState==='visible')void load();};document.addEventListener('visibilitychange',visible);return()=>{window.clearTimeout(initial);window.clearInterval(t);document.removeEventListener('visibilitychange',visible);};},[load]);
 async function ack(id:string){if(lock.current)return;lock.current=true;setBusy(true);try{setData((await call({action:'member_request_ack',payload:{id}})).notifications);setError('');}catch(e){setError(e instanceof Error?e.message:'확인 처리 실패');}finally{lock.current=false;setBusy(false);}}
 return <><button className={'admin-bell '+(data?.pendingCount?'has-notifications':'')} aria-label={'봇 요청 알림 '+(data?.pendingCount??'미확인')} onClick={()=>{dialog.current?.showModal();void load();}}>🔔 <span>알림</span> <b aria-live="polite">{error?'!':data?.pendingCount??'—'}</b></button>
 <dialog ref={dialog} className="member-control request-inbox"><div className="heading"><div><h2>회원 봇 요청 알림</h2><p>확인 대기 {data?.pendingCount??'—'}건 · 15초 자동 갱신</p></div><button onClick={()=>dialog.current?.close()}>닫기</button></div>
 {error&&<p role="alert" className="alert">{error}</p>}
 <p className="muted">회원 요청을 확인한 후 해당 회원의 개별 봇 설정·실행을 결정하세요. 알림 확인만으로 봇이 실행되거나 종료되지 않습니다.</p>
 {!data?<p>조회 중…</p>:!data.requests.length?<p className="empty">아직 접수된 요청이 없습니다.</p>:<div className="request-list">{data.requests.map(r=><article key={r.id} className="panel request-item"><div className="heading"><strong>{r.action==='start'?'▶ 시작 요청':'■ 중지 요청'}</strong><span className={'state '+(r.status==='pending'?'running':'stopped')}>{r.status==='pending'?'확인 대기':r.status==='acknowledged'?'확인 완료':'대체됨'}</span></div><p>{r.name??r.email??'회원'}{r.name&&r.email?' · '+r.email:''}</p><dl><dt>희망 투자금</dt><dd>{r.requestedInvestment} USDT</dd><dt>월간 희망수익률</dt><dd>{r.monthlyGoal==null?'미입력':r.monthlyGoal+'%'}</dd><dt>요청 시각</dt><dd>{new Date(r.createdAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</dd></dl><div className="member-actions"><button onClick={()=>{dialog.current?.close();onManage(r.email??r.owner);}}>회원 봇 관리</button>{r.status==='pending'&&<button className="primary" disabled={busy} onClick={()=>void ack(r.id)}>알림 확인</button>}</div></article>)}</div>}</dialog></>;
}

