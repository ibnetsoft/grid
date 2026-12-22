import {AppError} from './mock';
export const ADMIN_EMAIL='abakorea@gmail.com';
export function memberAdmin(email:string){return email.trim().toLowerCase()===ADMIN_EMAIL;}
export function registrationProfile(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new AppError(400,'이름과 휴대폰 번호를 입력해 주세요.');
 const v=input as Record<string,unknown>;
 const name=typeof v.name==='string'?v.name.trim():'';
 const phone=typeof v.phone==='string'?v.phone.trim():'';
 const referrer=typeof v.referrer==='string'?v.referrer.trim():'';
 if(!name||name.length>60||/[\u0000-\u001f\u007f]/.test(name))throw new AppError(400,'이름은 1~60자로 입력해 주세요.');
 if(!/^\+?[0-9() -]{8,24}$/.test(phone)||phone.replace(/\D/g,'').length<8||phone.replace(/\D/g,'').length>15)throw new AppError(400,'휴대폰 번호를 확인해 주세요.');
 if(referrer.length>120||/[\u0000-\u001f\u007f]/.test(referrer))throw new AppError(400,'추천인은 120자 이하로 입력해 주세요.');
 return {airgrid_name:name,airgrid_phone:phone,airgrid_referrer:referrer};
}
export type MemberRow={id:string;registeredAt:string|null;name:string|null;phone:string|null;email:string|null;confirmed:boolean;balance:number|null;investment:number|null;currentBalance:number|null;cumulativeReturn:number|null;referrer:string|null;enabled:boolean};
