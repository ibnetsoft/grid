// Fail closed for any Vercel build outside the reviewed R3 Preview.
if(process.env.VERCEL){
 const e=process.env;
 const supported=require('next/package.json').version==='16.5.2';
 if(e.VERCEL!=='1'||e.VERCEL_ENV!=='preview'||e.VERCEL_GIT_COMMIT_REF!=='codex/air-grid-p01-r3'||e.AIR_GRID_MODE!=='MOCK'||e.AIR_GRID_PREVIEW_ENABLED!=='1'||!supported){
  console.error('AIR GRID R3: unapproved Vercel deployment or unverified Next version');process.exit(1);
 }
}
