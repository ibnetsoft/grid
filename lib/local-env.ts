// Fail closed before constructing the SDK. This checks key *shape*, not signature.
// The dedicated local Auth/PostgREST service still verifies all credentials.
export function parseLocalSupabase(url?:string,key?:string):{url:string;key:string}|null {
 if(!url&&!key)return null;
 if(url!=='http://127.0.0.1:55431'||!key)throw new Error('AIR GRID 전용 로컬 Supabase 주소와 공개 키가 필요합니다.');
 if(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key))return {url,key};
 // Legacy Supabase anon JWT; explicitly reject service_role even on loopback.
 const parts=key.split('.');
 if(parts.length===3&&parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p))){
  try{const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));if(claims.role==='anon')return {url,key};}catch{}
 }
 throw new Error('로컬 publishable/anon 키만 허용됩니다. Secret/service_role 키는 금지됩니다.');
}
