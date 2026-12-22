import {createCipheriv,randomBytes} from 'node:crypto';
export const REQUESTED_IP='14.39.52.22';
export type CredentialInput={apiKey:string;secretKey:string;passphrase:string;demo:boolean;read:boolean;trade:boolean;withdraw:boolean;ip:string};
export function validateCredentialInput(value:unknown):CredentialInput{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('설정을 확인하세요.');
 const v=value as CredentialInput;
 if(v.demo!==true||v.read!==true||v.trade!==true||v.withdraw!==false||v.ip!==REQUESTED_IP)throw Error('Demo, Read, Trade, 출금 금지 및 IP 확인이 필요합니다.');
 for(const k of ['apiKey','secretKey','passphrase'] as const){if(typeof v[k]!=='string'||v[k].trim()!==v[k]||v[k].length<1||v[k].length>256||/[\x00-\x1f\x7f]/.test(v[k]))throw Error('API 정보 3개를 올바르게 입력하세요.');}
 return v;
}
export function sealCredential(v:CredentialInput,owner:string,key:string){
 if(!/^[A-Za-z0-9_-]{43}$/.test(key)||Buffer.from(key,'base64url').length!==32)throw Error('Credential vault unavailable');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'base64url'),iv);
 cipher.setAAD(Buffer.from('air-grid-demo-vault-v1:'+owner));
 const encrypted=Buffer.concat([cipher.update(JSON.stringify({apiKey:v.apiKey,secretKey:v.secretKey,passphrase:v.passphrase}),'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
