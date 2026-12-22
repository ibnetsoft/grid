import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
export const PREVIEW_URL='https://wojvwcidgthubrbfmszc.supabase.co';
export const PREVIEW_BRANCH='codex/air-grid-p01-r3';
type Env=Record<string,string|undefined>;
export function previewEnabled(env:Env=process.env){
 return env.VERCEL==='1'&&env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF===PREVIEW_BRANCH&&env.AIR_GRID_MODE==='MOCK'&&env.AIR_GRID_PREVIEW_ENABLED==='1';
}
export function previewConfig(env:Env=process.env){
 if(!previewEnabled(env)||env.AIR_GRID_PREVIEW_SUPABASE_URL!==PREVIEW_URL)throw Error('Preview project not allowed');
 const key=env.AIR_GRID_PREVIEW_SUPABASE_PUBLISHABLE_KEY??'';
 let publicKey=/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key);
 if(!publicKey){const parts=key.split('.');if(parts.length===3&&parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p))){try{const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));publicKey=claims.role==='anon'&&claims.ref==='wojvwcidgthubrbfmszc';}catch{}}}
 if(!publicKey)throw Error('Preview publishable or matching legacy anon key required');
 const secret=env.AIR_GRID_PREVIEW_SESSION_KEY??'';
 if(!/^[A-Za-z0-9_-]{43}$/.test(secret)||Buffer.from(secret,'base64url').length!==32)throw Error('Preview session key required');
 if(!env.AIR_GRID_PREVIEW_QA_EMAILS?.trim())throw Error('Preview QA allowlist required');
 return {url:PREVIEW_URL,key,secret};
}
export function previewEmailAllowed(email:string,env:Env=process.env){
 return (env.AIR_GRID_PREVIEW_QA_EMAILS??'').split(',').map(e=>e.trim().toLowerCase()).filter(Boolean).includes(email.trim().toLowerCase());
}
export function previewHostAllowed(host:string,origin:string|null,env:Env=process.env){
 if(!previewEnabled(env)||!host||!host.endsWith('.vercel.app')||!([env.VERCEL_URL,env.VERCEL_BRANCH_URL].includes(host)))return false;
 return !origin||origin==='https://'+host;
}
export type PreviewSession={id:string;email:string;role:'user'|'admin';expires:number;accessToken:string};
const aad=Buffer.from('AIR-GRID-P01-R3-preview-session-v1');
export function sealPreviewSession(session:PreviewSession,secret:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(secret,'base64url'),iv);
 cipher.setAAD(aad);const body=Buffer.concat([cipher.update(JSON.stringify(session),'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),body].map(x=>x.toString('base64url')).join('.');
}
export function openPreviewSession(token:string|undefined,secret:string,now=Date.now()):PreviewSession|null{
 if(!token||token.length>3800)return null;
 try{const p=token.split('.');if(p.length!==3||p.some(x=>! /^[A-Za-z0-9_-]+$/.test(x)))return null;
 const [iv,tag,body]=p.map(x=>Buffer.from(x,'base64url'));if(iv.length!==12||tag.length!==16)return null;
 const decipher=createDecipheriv('aes-256-gcm',Buffer.from(secret,'base64url'),iv);decipher.setAAD(aad);decipher.setAuthTag(tag);
 const s=JSON.parse(Buffer.concat([decipher.update(body),decipher.final()]).toString('utf8')) as PreviewSession;
 if(typeof s.id!=='string'||typeof s.email!=='string'||typeof s.accessToken!=='string'||!['user','admin'].includes(s.role)||!Number.isFinite(s.expires)||s.expires<=now)return null;return s;
 }catch{return null;}
}
