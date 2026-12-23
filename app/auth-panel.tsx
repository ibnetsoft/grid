'use client';
import {useState} from 'react';
import {CONSENT_VERSION,MIN_PASSWORD_LENGTH,TERMS_SECTIONS,PRIVACY_SECTIONS} from '../lib/consent';
type Tab='login'|'signup'|'reset'|'new-password';
type Props={tab:Tab;setTab:(t:Tab)=>void;notice:string;setNotice:(s:string)=>void;busy:boolean;run:(f:()=>Promise<unknown>)=>void;call:(d?:unknown,q?:string)=>Promise<any>;onLogin:()=>Promise<unknown>;hosted:boolean;initialReferralCode:string};
export default function AuthPanel({tab,setTab,notice,setNotice,busy,run,call,onLogin,hosted,initialReferralCode}:Props){
 const [email,setEmail]=useState(hosted?'':'demo-a@airgrid.local'),[password,setPassword]=useState(hosted?'':'demo-only'),[confirm,setConfirm]=useState(''),[name,setName]=useState(''),[phone,setPhone]=useState(''),[referralCode,setReferralCode]=useState(initialReferralCode),[termsAccepted,setTermsAccepted]=useState(false),[privacyAccepted,setPrivacyAccepted]=useState(false);
 const switchTab=(t:Tab)=>{setTab(t);setNotice('');setPassword('');setConfirm('');setTermsAccepted(false);setPrivacyAccepted(false);};
 const title={login:'AIR GRID 로그인',signup:'회원가입',reset:'비밀번호 찾기','new-password':'새 비밀번호 설정'}[tab];
 return <main className="login"><section className="loginCard"><div className="brand"><i>◇</i> AIR<span>GRID</span></div><div className="tag">DEMO · MOCK</div><h1>{title}</h1>
 <p>{tab==='signup'?'이메일 인증 후 이용할 수 있습니다.':tab==='reset'?'가입하신 이메일로 재설정 링크를 보내드립니다.':tab==='new-password'?'새 비밀번호를 설정해 주세요.':'이메일과 비밀번호를 입력하세요.'}</p>
 <form onSubmit={e=>{e.preventDefault();run(async()=>{
 if(tab==='login'){await call({action:'login',email,password});await onLogin();return;}
 if(tab==='reset'){await call({action:'reset_request',email});setNotice('이메일 발송 요청 완료. 같은 브라우저에서 인증 링크를 열어주세요.');return;}
 if(password.length<MIN_PASSWORD_LENGTH||password!==confirm)throw Error('8자 이상이며 두 비밀번호가 일치해야 합니다.');
 if(tab==='signup'){await call({action:'signup',email,password,profile:{name,phone,referralCode,termsAccepted,privacyAccepted,termsVersion:CONSENT_VERSION,privacyVersion:CONSENT_VERSION}});setNotice('가입 요청 완료. 이메일의 인증 링크를 같은 브라우저에서 열어주세요.');setPassword('');setConfirm('');return;}
 await call({action:'reset_complete',password});switchTab('login');setNotice('비밀번호를 변경했습니다. 새 비밀번호로 로그인하세요.');
 });}}>
 {tab==='signup'&&<><label>이름<input autoComplete="name" required maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="이름"/></label><label>휴대폰 번호<input type="tel" autoComplete="tel" required maxLength={24} value={phone} onChange={e=>setPhone(e.target.value)} placeholder="010-1234-5678"/></label><label>추천코드 (필수)<input required minLength={4} maxLength={12} pattern="(?:[A-Za-z][0-9]{3}|[A-Fa-f0-9]{12})" value={referralCode} onChange={e=>setReferralCode(e.target.value.toUpperCase())} placeholder="예: A123"/><small>알파벳 1자 + 숫자 3자. 기존 추천코드도 이용 가능합니다.</small></label></>}
 {tab!=='new-password'&&<label>이메일<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>}
 {tab!=='reset'&&<label>{tab==='new-password'?'새 비밀번호':'비밀번호'}<input type="password" autoComplete={tab==='login'?'current-password':'new-password'} required minLength={tab==='login'?undefined:MIN_PASSWORD_LENGTH} value={password} onChange={e=>setPassword(e.target.value)} placeholder={tab==='login'?'비밀번호':'8자 이상'}/></label>}
 {(tab==='signup'||tab==='new-password')&&<label>비밀번호 확인<input type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>}
 {tab==='signup'&&<section className="consent-panel" aria-label="필수 동의"><div className="consent-doc"><details><summary>이용약관 (Demo 초안)</summary><div className="consent-body">{TERMS_SECTIONS.map(([title,body])=><div key={title}><strong>{title}</strong><p>{body}</p></div>)}</div></details><label className="check"><input type="checkbox" required checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)}/> 이용약관 및 봇 이용·손익 위험에 동의합니다 (필수)</label></div><div className="consent-doc"><details><summary>개인정보 처리방침 및 수집·이용 (Demo 초안)</summary><div className="consent-body">{PRIVACY_SECTIONS.map(([title,body])=><div key={title}><strong>{title}</strong><p>{body}</p></div>)}</div></details><label className="check"><input type="checkbox" required checked={privacyAccepted} onChange={e=>setPrivacyAccepted(e.target.checked)}/> 개인정보 수집·이용에 동의합니다 (필수)</label></div></section>}
 <button className="primary" disabled={busy||(tab==='signup'&&(!termsAccepted||!privacyAccepted))}>{tab==='login'?'로그인':tab==='signup'?'인증 메일 보내고 가입':tab==='reset'?'재설정 메일 보내기':'비밀번호 변경'}</button>
 </form><div className="auth-links">{tab==='login'?<><button onClick={()=>switchTab('signup')}>회원가입</button><button onClick={()=>switchTab('reset')}>비밀번호 찾기</button></>:<button onClick={()=>switchTab('login')}>로그인으로 돌아가기</button>}</div>
 {!hosted&&tab==='login'&&<div className="demochoices">{['demo-a','demo-b','admin','controller'].map(x=><button key={x} onClick={()=>{setEmail(x==='controller'?'abakorea@gmail.com':x+'@airgrid.local');setPassword('demo-only');}}>{x}</button>)}</div>}
 {hosted&&(tab==='signup'||tab==='reset')&&<p className="muted">인증 메일은 가입을 요청한 동일 브라우저에서 열어주세요. Preview 허용 이메일만 이용 가능합니다.</p>}
 {notice&&<div role="alert" className="alert">{notice}</div>}</section></main>;
}
