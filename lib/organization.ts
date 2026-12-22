import {AppError,assertMock} from './mock';
import {localClient,demoAccounts,type Session} from './auth';
import {pgCall} from './store';
export type OrgNode={id:string;name:string;code:string;joinedAt:string|null;parentId:string|null;depth:number;hasChildren:boolean};
export type OrganizationData={viewer:string;root:string;code:string;nodes:OrgNode[];roots:{id:string;name:string}[];truncated:boolean};
export async function organization(s:Session,root:string|null,depth:number):Promise<OrganizationData>{
 assertMock();if(!Number.isInteger(depth)||depth<1||depth>10)throw new AppError(400,'Invalid depth');
 if(root&&s.accessToken&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(root))throw new AppError(400,'Invalid root');
 if(s.accessToken){const c=localClient(s.accessToken);if(!c)throw new AppError(401,'Auth required');const r=await c.rpc('airgrid_referral_tree',{p_root:root,p_depth:depth});if(r.error)throw new AppError(r.error.code==='42501'?403:503,'조직도를 불러올 수 없습니다.');return r.data as OrganizationData;}
 if(process.env.AIR_GRID_PERSISTENT_MOCK==='1')return (await pgCall<{v:OrganizationData}>(s,'select public.airgrid_referral_tree($1::uuid,$2) v',[root,depth]))[0].v;
 if(process.env.VERCEL)throw new AppError(401,'Auth required');
 if(root&&root!==s.id)throw new AppError(403,'내 조직만 조회할 수 있습니다.');
 const code=(demoAccounts.findIndex(a=>a.id===s.id)+1).toString(16).toUpperCase().padStart(12,'0');
 return {viewer:s.id,root:s.id,code,roots:[],truncated:false,nodes:[{id:s.id,name:s.email.split('@')[0],code,joinedAt:null,parentId:null,depth:0,hasChildren:false}]};
}
