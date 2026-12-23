'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {demoReturnDisplay,demoSyncDisplay,MEMBER_REFRESH_MS} from '../lib/member-display';
import type {MemberRow} from '../lib/member-profile';
import MemberControl from './member-control';
import NativeControl from './native-control';
type Props={call:(d?:unknown,q?:string)=>Promise<any>;initialQuery?:string};
const money=(n:number|null)=>n==null?'미연동':n.toLocaleString('en-US',{maximumFractionDigits:2})+' USDT';
export default function MemberDirectory({call,initialQuery=''}:Props){
 const [rows,setRows]=useState<MemberRow[]>([]),[query,setQuery]=useState(initialQuery),[busy,setBusy]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState<MemberRow|null>(null),[native,setNative]=useState<MemberRow|null>(null),[lastRefresh,setLastRefresh]=useState<number|null>(null);
 const lifecycle=useRef({generation:0,inFlight:false,mounted:false});
 const refresh=useCallback(async (manual=false)=>{
  const ctx=lifecycle.current;
  if(!ctx.mounted||ctx.inFlight)return;
  ctx.inFlight=true;const request=++ctx.generation;
  if(manual)setBusy(true);
  try{
   const result=await call(undefined,'?view=members');
   if(!ctx.mounted||ctx.generation!==request)return;
   if(!Array.isArray(result.members))throw new Error('Invalid directory');
   setRows(result.members);setError('');setLastRefresh(Date.now());
  }catch{
   if(ctx.mounted&&ctx.generation===request)setError('회원 목록 갱신 실패 · 이전 조회값입니다. 잠시 후 다시 시도합니다.');
  }finally{
   if(ctx.mounted&&ctx.generation===request){ctx.inFlight=false;setBusy(false);}
  }
 },[call]);
 useEffect(()=>{
  const ctx=lifecycle.current;ctx.mounted=true;
  const initial=window.setTimeout(()=>void refresh(true),0);
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},MEMBER_REFRESH_MS);
  const onFocus=()=>{if(document.visibilityState==='visible')void refresh();};
  document.addEventListener('visibilitychange',onFocus);
  return()=>{ctx.mounted=false;ctx.generation++;ctx.inFlight=false;window.clearTimeout(initial);window.clearInterval(timer);document.removeEventListener('visibilitychange',onFocus);};
 },[refresh]);
 const managedNative=native?rows.find(row=>row.id===native.id):undefined;
 const activeNative=managedNative?{...managedNative,demoConnected:!error&&managedNative.demoConnected}:undefined;
 const shown=rows.filter(r=>[r.id,r.name,r.email,r.phone,r.okxUid,r.referrer,r.referralCode].some(v=>v?.toLowerCase().includes(query.toLowerCase())));
 return <><div className="heading"><div><h1>유저 목록</h1><p>가입 정보 및 회원별 투자 설정 · 관리자 전용</p></div><div className="member-refresh-status"><small role="status">{error?'갱신 지연':'30초 자동 갱신'} · 목록 조회: {demoSyncDisplay(lastRefresh)}</small><button disabled={busy} onClick={()=>void refresh(true)}>↻ 새로고침</button></div></div><div className="metrics member-metrics"><article><span>전체 회원</span><strong>{busy?'—':rows.length}</strong></article><article><span>이메일 인증</span><strong>{busy?'—':rows.filter(r=>r.confirmed).length}</strong></article><article><span>Demo 최근 실행 기록</span><strong>{busy?'—':rows.filter(r=>r.demoRunState==='running'&&r.demoConnected&&!error&&!['queued','claimed','unknown'].includes(r.demoCommandStatus??'')).length}</strong></article></div><section className="panel member-directory"><div className="panel-head"><h2>가입 회원 목록</h2><input aria-label="회원 검색" placeholder="이름, 폰번호, 이메일, OKX UID, 추천인 검색" value={query} onChange={e=>setQuery(e.target.value)}/></div>{error&&<p role="alert" className="alert">{error}</p>}<div className="table-wrap member-table-wrap"><table className="member-table" aria-label="가입 회원 목록"><colgroup><col style={{width:'8%'}}/><col style={{width:'5%'}}/><col style={{width:'7%'}}/><col style={{width:'12%'}}/><col style={{width:'7%'}}/><col style={{width:'7%'}}/><col style={{width:'7%'}}/><col style={{width:'8%'}}/><col style={{width:'7%'}}/><col style={{width:'5%'}}/><col style={{width:'8%'}}/><col style={{width:'5%'}}/><col style={{width:'6%'}}/><col style={{width:'8%'}}/></colgroup><thead><tr>{['가입일','이름','폰번호','이메일','밸런스 (초기)','투자금 / 희망수익률','현재 밸런스','사용 가능 잔액 (Demo)','OKX Demo 연결','잔액 증감률 (Demo)','추천코드','추천인','봇 상태 (Demo / Mock)','개별 봇 실행'].map(s=><th scope="col" key={s}>{s}</th>)}</tr></thead><tbody>{shown.map(r=><tr key={r.id}><td data-label="가입일">{r.registeredAt?new Date(r.registeredAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—'}</td><td data-label="이름">{r.name??'—'}</td><td data-label="폰번호">{r.phone??'—'}</td><td data-label="이메일">{r.email??'—'}<small>{r.confirmed?'인증 완료':'미인증'}</small><small>OKX UID: {r.okxUid??'미등록'}</small></td><td data-label="밸런스 (초기)">{money(r.balance)}</td><td data-label="투자금 / 희망수익률">{r.demoRunState==='running'?money(r.demoInvestment??null):r.demoRunState==='stopped'?'종료':'미연동'}<small>Mock 설정: {r.investment==null?'미설정':money(r.investment)}</small><small>희망 투자금: {money(r.requestedInvestment??null)}</small><small>월 희망: {r.monthlyGoal==null?'미입력':r.monthlyGoal+'%'}</small></td><td data-label="현재 밸런스">{money(r.currentBalance)}{error&&r.currentBalance!=null&&<small>이전 조회값</small>}</td><td data-label="사용 가능 잔액 (Demo)">{money(r.demoAvailable??null)}{error&&r.demoAvailable!=null&&<small>이전 조회값</small>}</td><td data-label="OKX Demo 연결"><span className={'state '+(r.demoConnected&&!error?'running':'stopped')}>{error?'조회 지연':r.demoConnected?'연결 성공':r.demoObservedAt?'갱신 대기':'미연결'}</span>{r.demoObservedAt&&<small>동기화 {demoSyncDisplay(r.demoObservedAt)}</small>}{r.demoConnected&&!r.demoAccountClear&&<small>기존 봇 또는 계정 상태 · 신규 생성 제한</small>}</td><td data-label="잔액 증감률 (Demo)"><span className={demoReturnDisplay(error?null:r.cumulativeReturn).className}>{demoReturnDisplay(error?null:r.cumulativeReturn).text}</span></td><td data-label="추천코드">{r.referralCode??'—'}</td><td data-label="추천인">{r.referrer??'—'}</td><td data-label="봇 상태 (Demo / Mock)"><span className={'state '+(!error&&r.demoConnected&&r.demoRunState==='running'&&!["queued","claimed","unknown"].includes(r.demoCommandStatus??"")?'running':'stopped')}>{error||!r.demoConnected?'Demo 미확인':["queued","claimed","unknown"].includes(r.demoCommandStatus??"")?'Demo 확인 대기':r.demoRunState==='running'?'Demo 실행 기록':r.demoRunState==='stopped'?'Demo 종료 확인':'Demo 기록 없음'}</span><small>Mock {r.enabled?'ON':'OFF'}</small>{r.execution?.run&&<small>{new Date(r.execution.run.startedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</small>}</td><td data-label="개별 봇 실행" className="member-control-cell"><button className={r.enabled?'danger':'play-button'} disabled={!r.confirmed||busy||!!error} aria-label={(r.enabled?'봇 관리 ':'봇 시작 ')+(r.email??r.id)} onClick={()=>setSelected(r)}>{r.enabled?'■ 관리 (Mock)':'▶ 실행 (Mock)'}</button><button disabled={!r.confirmed||busy||!!error} onClick={()=>setNative(r)}>OKX Demo 관리</button></td></tr>)}</tbody></table>{!shown.length&&<p className="empty">{busy?'조회 중…':'표시할 회원이 없습니다.'}</p>}</div><p className="muted">추천인은 가입 시 추천코드로 확정된 관계입니다. 잔액은 Demo Worker의 최근 확인값이며, 조회 불명 시 미연동으로 표시합니다. Demo 봇 상태는 마지막 거래소 확인 명령 기준입니다. 잔액 증감률은 최초 동기화된 USDT 잔액 대비 변화이며 입출금 및 타 거래가 포함될 수 있습니다. 봇 전용 수익률은 아닙니다.</p></section>{native&&activeNative&&<NativeControl member={activeNative} close={()=>{setNative(null);void refresh();}} call={call}/>} {selected&&<MemberControl key={selected.id} member={selected} close={()=>setSelected(null)} refresh={()=>refresh(true)} call={call}/>}</>;
}
