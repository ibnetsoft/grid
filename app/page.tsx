'use client';
import {useEffect,useState,useRef} from 'react';
import AuthPanel from './auth-panel';
import Settings from './settings';
import SharedPanel from './shared-panel';
import MemberDirectory from './member-directory';
import Organization from './organization';
import AdminNotificationCenter from './admin-notifications';
import type {Bot} from '../lib/mock';
import {REFERRAL_PATTERN} from '../lib/consent';
type User={id:string;email:string;role:'user'|'admin';memberAdmin:boolean};
const fmt=(n:number|null)=>n===null?'—':n.toLocaleString('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
const status=(s:Bot['state'])=>s==='running'?'실행 중':s==='stopped'?'종료':'포지션 유지';
async function call(data?:unknown,query=''){const res=await fetch('/api/control'+query,data?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});const result=await res.json();if(res.status===401&&(!data||query)){window.dispatchEvent(new Event('airgrid-session-expired'));}if(!res.ok)throw new Error(result.error??'요청 실패');return result;}
export default function Home(){const [user,setUser]=useState<User|null>(null),[bots,setBots]=useState<Bot[]>([]),[audit,setAudit]=useState<{action:string;botId:string;at:string}[]>([]),[view,setView]=useState('dashboard'),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[authTab,setAuthTab]=useState<'login'|'signup'|'reset'|'new-password'>('login'),[hosted,setHosted]=useState(false),[initialReferralCode,setInitialReferralCode]=useState(''),[summary,setSummary]=useState<Record<string,number>>({}),[memberQuery,setMemberQuery]=useState('');
 const callbackStarted=useRef(false);
 useEffect(()=>{const expired=()=>{setUser(null);setBots([]);setNotice('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');setAuthTab('login');};window.addEventListener('airgrid-session-expired',expired);return()=>window.removeEventListener('airgrid-session-expired',expired);},[]);
 const update=async()=>{const d=await call();setUser(d.user);setBots(d.bots);setAudit(d.audit);if(d.user.role==='admin'){const s=await call(undefined,'?view=admin');setSummary(s.summary);setView('admin');}return d.user as User;};
 useEffect(()=>{if(callbackStarted.current)return;let active=true;const params=new URLSearchParams(window.location.search);const code=params.get('code');const ref=params.get('ref');const isHosted=window.location.hostname.endsWith('.vercel.app');if(code){callbackStarted.current=true;window.history.replaceState({},'',window.location.pathname);call({action:'auth_callback',code}).then(d=>{setHosted(isHosted);setUser(null);setAuthTab(d.kind==='reset'?'new-password':'login');setNotice(d.kind==='signup'?'이메일 인증 완료. 로그인하세요.':'새 비밀번호를 설정하세요.');}).catch(()=>{setNotice('인증 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 다시 요청하세요.');}).finally(()=>setLoading(false));return;}call().then(async d=>{if(!active)return;setUser(d.user);if(d.user.memberAdmin)setView('members');setBots(d.bots);setAudit(d.audit);if(d.user.role==='admin'){const r=await call(undefined,'?view=admin');if(active){setSummary(r.summary);setView('admin');}}}).catch(()=>{}).finally(()=>{if(active){if(ref&&REFERRAL_PATTERN.test(ref)){setInitialReferralCode(ref.toUpperCase());setAuthTab('signup');}setHosted(isHosted);setLoading(false);}});return()=>{active=false;};},[]);

 async function run(fn:()=>Promise<unknown>){if(busy)return;setBusy(true);setNotice('');try{await fn();}catch(e){setNotice(e instanceof Error?e.message:'오류');}finally{setBusy(false);}}
 if(loading)return <main className="login"><div className="spin">AIR GRID · 로딩 중</div></main>;
 if(!user)return <AuthPanel tab={authTab} setTab={setAuthTab} notice={notice} setNotice={setNotice} busy={busy} run={run} call={call} hosted={hosted} initialReferralCode={initialReferralCode} onLogin={async()=>{const u=await update();setView(u.memberAdmin?'members':u.role==='admin'?'admin':'dashboard');}}/>;

 return <div className="shell top-shell"><header className="top-header"><div className="top-header-row"><div className="top-identity"><div className="brand"><i>▦</i> AIR<span>GRID</span></div><div className="environment-label"><span className="tag">{hosted?'VERCEL PREVIEW · OKX DEMO / MOCK':'LOCAL · MOCK'}</span><span className="muted">실거래 차단 · {user.memberAdmin||user.role==='admin'?'관리자':'워크스페이스'}</span></div></div><div className="account">{user.memberAdmin&&<AdminNotificationCenter key={user.id} call={call} onManage={q=>{setMemberQuery(q);setView('members');}}/>}<span>{user.email}</span><button onClick={()=>run(async()=>{await call({action:'logout'});setUser(null);setBots([]);setNotice('');})}>로그아웃</button></div></div><nav className="nav top-nav" aria-label="주 메뉴">{(user.memberAdmin?[['members','유저 목록'],['create','공통 전략 설정'],['dashboard','내 봇'],['organization','조직도'],['history','기존 봇 기록'],['audit','활동 기록'],['settings','마이페이지']]:user.role==='admin'?[['admin','관리자 현황']]:[['dashboard','대시보드'],['organization','조직도'],['history','기존 봇 기록'],['audit','활동 기록'],['settings','마이페이지']]).map(([id,label])=><button key={id} className={view===id?'active':''} aria-current={view===id?'page':undefined} onClick={()=>{setView(id);if(id==='members')setMemberQuery('');setNotice('');}}>{id==='dashboard'?'◫':id==='create'?'＋':id==='organization'?'♧':id==='members'?'▤':id==='audit'?'≡':id==='settings'?'⚙':'◇'} <span>{label}</span></button>)}</nav></header><main className="workspace"><div className="content">{notice&&<div role="status" className="alert">{notice}</div>}
 {view==='organization'&&<Organization call={call}/>}
 {view==='members'&&user.memberAdmin&&<MemberDirectory key={memberQuery} initialQuery={memberQuery} call={call}/>}
 {view==='dashboard'&&<SharedPanel call={call} editor={false}/>}
 {view==='create'&&user.email.toLowerCase()==='abakorea@gmail.com'&&<SharedPanel call={call} editor={true}/>}
 {view==='history'&&<section className="panel"><h1>기존 Mock 봇 기록</h1><p className="muted">이전 개별 봇은 기록으로만 보존됩니다. 공통 전략 설정과 별개입니다.</p><div className="table-wrap"><table><thead><tr><th>방향</th><th>기록 상태</th><th>가격 구간</th><th>투자금</th></tr></thead><tbody>{bots.map(b=><tr key={b.id}><td>{b.config.direction}</td><td>{status(b.state)}</td><td>{b.config.minPx} – {b.config.maxPx}</td><td>{fmt(b.investment)}</td></tr>)}</tbody></table></div></section>}
 {view==='settings'&&user.role==='user'&&<Settings email={user.email} call={call}/>}
 {view==='audit'&&<section className="panel"><h1>활동 기록</h1>{audit.length?audit.map((a,i)=><p key={i}>{new Date(a.at).toLocaleString()} · {a.action} · {a.botId?.slice(0,8)??'공통 전략'}</p>):<p className="muted">이 세션의 명령 기록이 없습니다.</p>}</section>}
 {view==='admin'&&user.role==='admin'&&<><div className="heading"><div><h1>관리자 현황</h1><p>Mock 통합 집계 · 거래 기능 없음</p></div><button onClick={()=>run(update)}>새로고침</button></div><div className="metrics">{[['accounts','계정'],['bots','봇'],['running','실행 중'],['actions','명령 기록']].map(([key,label])=><article key={key}><span>{label}</span><strong>{summary[key]??'—'}</strong></article>)}</div><section className="panel"><h2>운영 상태</h2><p>실제 거래 연결 차단 · 비밀키 미수집 · 모의 데이터만 사용</p></section></>}
 </div></main></div>;
}

