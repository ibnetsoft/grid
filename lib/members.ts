import {AppError,assertMock} from './mock';
import {localClient,demoAccounts,type Session} from './auth';
import {memberAdmin,type MemberRow} from './member-profile';
import {pgCall} from './store';
import {sharedState} from './shared';
export async function members(s:Session):Promise<MemberRow[]>{
 assertMock();if(!memberAdmin(s.email))throw new AppError(403,'관리자 권한 필요');
 if(s.accessToken){const c=localClient(s.accessToken);if(!c)throw new AppError(401,'Auth required');const r=await c.rpc('airgrid_member_directory');if(r.error)throw new AppError(r.error.code==='42501'?403:503,'회원 목록을 불러올 수 없습니다.');return r.data as MemberRow[];}
 if(process.env.AIR_GRID_PERSISTENT_MOCK==='1')return (await pgCall<{v:MemberRow[]}>(s,'select public.airgrid_member_directory() v'))[0].v;
 if(process.env.VERCEL)throw new AppError(401,'Auth required');
 return Promise.all(demoAccounts.map(async a=>{const state=await sharedState({...a,expires:Date.now()+1000});const p=state.participation;return {id:a.id,registeredAt:null,name:null,phone:null,email:a.email,confirmed:true,balance:null,investment:p.investment,currentBalance:null,cumulativeReturn:null,referrer:null,enabled:p.enabled,execution:state.execution};}));
}
