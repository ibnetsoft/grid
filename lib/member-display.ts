export const MEMBER_REFRESH_MS=30_000;
export function demoReturnDisplay(value:number|null|undefined){
 if(typeof value!=='number'||!Number.isFinite(value))return {text:'미연동',className:'muted'};
 const rounded=Number(value.toFixed(4));
 return {text:(rounded>0?'+':'')+rounded.toFixed(4)+'%',className:rounded>0?'positive':rounded<0?'negative':'muted'};
}
export function demoSyncDisplay(value:string|number|null|undefined){
 if(value==null)return '—';
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return '—';
 return date.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
}
