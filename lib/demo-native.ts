import {AppError,assertMock} from './mock';
import {localClient,type Session} from './auth';
import {memberAdmin} from './member-profile';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function client(s:Session){assertMock();if(!memberAdmin(s.email)||!s.accessToken)throw new AppError(403,'Demo 관리자 인증 필요');const c=localClient(s.accessToken);if(!c)throw new AppError(503,'Demo DB 연결 필요');return c;}
export async function nativeStatus(s:Session,owner:string){if(!uuid.test(owner))throw new AppError(400,'Invalid member');const r=await client(s).rpc('airgrid_demo_native_status',{p_owner:owner});if(r.error)throw new AppError(503,'Demo 상태 조회 실패');return r.data;}
export async function nativeCommand(s:Session,p:unknown){
 const c=client(s);if(!p||typeof p!=='object'||Array.isArray(p))throw new AppError(400,'Invalid command');
 const v=p as {owner:string;id:string;action:string;config:unknown;investment:number|null;topup:number|null};
 if(!uuid.test(v.owner)||!uuid.test(v.id)||!['start','amend_grid','amend_tpsl','stop'].includes(v.action))throw new AppError(400,'Invalid command');
 const r=await c.rpc('airgrid_demo_native_enqueue',{p_owner:v.owner,p_id:v.id,p_action:v.action,p_config:v.config??null,p_investment:v.investment??null,p_topup:v.topup??null});
 if(r.error){const map:Record<string,string>={ACCOUNT_NOT_CLEAR:'기존 Demo 봇/주문 상태가 불명확합니다.',WORKER_OFFLINE:'Worker가 연결되어 있지 않습니다.',NO_OWNED_RUN:'AIR GRID에서 시작한 실행 봇만 관리할 수 있습니다.',DEMO_LIMIT:'Demo 테스트 투자금·레버리지·Grid 제한을 확인하세요.',EXPLICIT_TOPUP_OR_CONFIG_REQUIRED:'가격 구간·Grid 개수 변경은 명시적 1 Demo USDT 추가 승인만 지원합니다.',TP_SL_ONLY:'TP/SL 외 설정은 별도 변경해 주세요.'};throw new AppError(409,map[r.error.message]??'Demo 명령이 차단되었습니다. 기존 명령 상태를 확인하세요.');}
 return r.data;
}
