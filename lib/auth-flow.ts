import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {previewEnabled,previewConfig,previewEmailAllowed} from './preview-env';
import {AppError} from './mock';
import {registrationProfile} from './member-profile';
import {MIN_PASSWORD_LENGTH} from './consent';
type Kind='signup'|'reset';
type Flow={kind:Kind;email:string;expires:number;values:Record<string,string>};
type Reset={kind:'reset';email:string;expires:number;access:string;refresh:string};
const aad=Buffer.from('air-grid-mail-flow-v1');
const safeError=()=>new AppError(400,'이메일 링크 또는 인증 요청을 확인하세요.');
function seal(obj:Flow|Reset){const key=Buffer.from(previewConfig().secret,'base64url'),iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);const b=Buffer.concat([c.update(JSON.stringify(obj),'utf8'),c.final()]);const token=[iv,c.getAuthTag(),b].map(x=>x.toString('base64url')).join('.');if(token.length>3800)throw safeError();return token;}
function open(token?:string){try{if(!token||token.length>3800)throw 0;const [iv,tag,b]=token.split('.').map(x=>Buffer.from(x,'base64url'));const d=createDecipheriv('aes-256-gcm',Buffer.from(previewConfig().secret,'base64url'),iv);d.setAAD(aad);d.setAuthTag(tag);const x=JSON.parse(Buffer.concat([d.update(b),d.final()]).toString()) as Flow|Reset;if(!['reset','signup'].includes(x.kind)||!Number.isFinite(x.expires)||x.expires<=Date.now()||!previewEmailAllowed(x.email))throw 0;return x;}catch{throw safeError();}}
function sdk(values:Record<string,string>={}){const c=previewConfig();return createClient(c.url,c.key,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,storage:{getItem:k=>values[k]??null,setItem:(k,v)=>{values[k]=v;},removeItem:k=>{delete values[k];}}}});}
function passwordOK(p:unknown):p is string{return typeof p==='string'&&p.length>=MIN_PASSWORD_LENGTH&&p.length<=128;}
export function stableOrigin(){const host=process.env.VERCEL_BRANCH_URL;if(!previewEnabled()||!host||!host.endsWith('.vercel.app'))throw new AppError(503,'이메일 인증은 Preview 브랜치 주소에서 가능합니다.');return 'https://'+host;}
export async function startMail(kind:Kind,email:unknown,password:unknown,host:string,profile?:unknown){
 if(!previewEnabled()||stableOrigin()!=='https://'+host)throw new AppError(400,'이메일 인증은 브랜치 Preview 주소에서 진행하세요.');
 if(typeof email!=='string'||email.length>254||!previewEmailAllowed(email)||(kind==='signup'&&!passwordOK(password)))throw safeError();
 const values:Record<string,string>={},c=sdk(values),redirectTo=stableOrigin()+'/';
 const r=kind==='signup'?await c.auth.signUp({email,password:password as string,options:{emailRedirectTo:redirectTo,data:registrationProfile(profile)}}):await c.auth.resetPasswordForEmail(email,{redirectTo});
 if(r.error)throw new AppError(400,'이메일 발송 요청을 처리할 수 없습니다. 이메일 및 Supabase 발송 설정을 확인하세요.');
 // Do not create an app session from signup; login requires confirmed email.
 const verifier=Object.fromEntries(Object.entries(values).filter(([k])=>k.endsWith('-code-verifier')));
 if(!Object.keys(verifier).length)throw new AppError(503,'인증 코드 요청을 확인할 수 없습니다.');
 return seal({kind,email:email.trim().toLowerCase(),expires:Date.now()+20*60_000,values:verifier});
}
export async function exchangeMail(code:unknown,token?:string){
 if(typeof code!=='string'||code.length<1||code.length>512)throw safeError();
 const f=open(token);if(!('values' in f))throw safeError();
 const c=sdk(f.values),r=await c.auth.exchangeCodeForSession(code);
 if(r.error||!r.data.session||!r.data.user||r.data.user.email?.toLowerCase()!==f.email||!r.data.user.email_confirmed_at)throw safeError();
 if(f.kind==='signup'){await c.auth.signOut({scope:'local'});return {kind:'signup' as const};}
 return {kind:'reset' as const,token:seal({kind:'reset',email:f.email,expires:Date.now()+5*60_000,access:r.data.session.access_token,refresh:r.data.session.refresh_token})};
}
export async function finishReset(password:unknown,token?:string){
 if(!passwordOK(password))throw safeError();
 const f=open(token);if(!('access' in f)||f.kind!=='reset')throw safeError();
 const c=sdk(),s=await c.auth.setSession({access_token:f.access,refresh_token:f.refresh});
 if(s.error||s.data.user?.email?.toLowerCase()!==f.email)throw safeError();
 const r=await c.auth.updateUser({password});if(r.error)throw safeError();await c.auth.signOut({scope:'global'});
}
