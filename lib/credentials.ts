import {randomBytes} from 'node:crypto';
import {localClient,type Session} from './auth';
import {AppError,assertMock} from './mock';
import {sealCredential,validateCredentialInput,REQUESTED_IP} from './credential-crypto';
const memory=new Map<string,{envelope:string;updatedAt:string}>();
const testKey=randomBytes(32).toString('base64url');
type Meta={configured:boolean;updatedAt?:string;verified:false;ip:string};
function owner(s:Session){assertMock();if(s.role!=='user')throw new AppError(403,'사용자 전용 설정입니다.');if(process.env.VERCEL&&!s.accessToken)throw new AppError(401,'인증 필요');}
async function rpc(s:Session,action:string,args:Record<string,unknown>={}){const c=localClient(s.accessToken);if(!c)throw new AppError(503,'저장소 연결 필요');const r=await c.rpc(action,args);if(r.error)throw new AppError(503,'API 설정 저장소를 확인하세요.');return r.data as Meta;}
export async function credentialStatus(s:Session):Promise<Meta>{owner(s);if(s.accessToken)return rpc(s,'airgrid_demo_credential_status');const v=memory.get(s.id);return {configured:!!v,updatedAt:v?.updatedAt,verified:false,ip:REQUESTED_IP};}
export async function credentialSave(s:Session,input:unknown){owner(s);let envelope:string;try{envelope=sealCredential(validateCredentialInput(input),s.id,process.env.VERCEL?(process.env.AIR_GRID_API_VAULT_KEY??''):testKey);}catch{throw new AppError(400,'Demo 전용 API 세 항목과 권한 확인이 필요합니다.');}if(s.accessToken)return rpc(s,'airgrid_demo_credential_save',{p_envelope:envelope});memory.set(s.id,{envelope,updatedAt:new Date().toISOString()});return credentialStatus(s);}
export async function credentialDelete(s:Session){owner(s);if(s.accessToken)return rpc(s,'airgrid_demo_credential_delete');memory.delete(s.id);return credentialStatus(s);}
