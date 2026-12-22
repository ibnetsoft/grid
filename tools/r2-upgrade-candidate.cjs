// Separate candidate only; no baseline or live server changes.
// Run: node tools/r2-upgrade-candidate.cjs --execute
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),target=path.resolve(root,'..','air-grid-r3-lts-candidate');
const next='16.5.2',react='19.3.0';
function npm(args,cwd=root,capture=false){const r=spawnSync('npm.cmd',args,{cwd,shell:true,encoding:'utf8',stdio:capture?'pipe':'inherit',env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'}});if(r.status!==0)throw Error('npm '+args[0]+' failed; no promotion');return r.stdout?.trim();}
function latest(name,major){const v=JSON.parse(npm(['view',name+'@'+major,'version','--json'],root,true));const list=Array.isArray(v)?v:[v];const stable=list.filter(x=>new RegExp('^'+major+'[.]\\d+[.]\\d+$').test(x));if(!stable.length)throw Error('No stable version: '+name);return stable.at(-1);}
if(!process.argv.includes('--execute')){console.log('PLAN ONLY: Next '+next+', React '+react+', isolated candidate, online audit, manual review.');process.exit(0);}
if(fs.existsSync(target))throw Error('Candidate already exists; inspect manually.');
for(const [n,v] of [['next',next],['eslint-config-next',next],['react',react],['react-dom',react]]){if(npm(['view',n+'@'+v,'version','--fetch-retries=0'],root,true)!==v)throw Error('Version unavailable: '+n);}
const typesReact=latest('@types/react',19),typesReactDom=latest('@types/react-dom',19),eslint=latest('eslint',9);
fs.mkdirSync(target);
function copySafe(src,dst){if(fs.statSync(src).isDirectory()){fs.mkdirSync(dst,{recursive:true}); for(const e of fs.readdirSync(src))copySafe(path.join(src,e),path.join(dst,e));}else{fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,fs.readFileSync(src));}}
for(const p of ['app','lib','tests','tools','supabase/migrations','supabase/config.toml','supabase/schema-p01.sql','.env.example','.gitignore','README.md','package.json','package-lock.json','tsconfig.json','next-env.d.ts','vercel.json'])copySafe(path.join(root,p),path.join(target,p));
const f=path.join(target,'package.json'),pkg=JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
Object.assign(pkg.dependencies,{next,react,'react-dom':react});Object.assign(pkg.devDependencies,{'eslint-config-next':next,eslint,'@types/react':typesReact,'@types/react-dom':typesReactDom});
pkg.scripts.build='next build --webpack';pkg.scripts.lint='eslint app lib';fs.writeFileSync(f,JSON.stringify(pkg,null,2)+'\n');
fs.writeFileSync(path.join(target,'next.config.mjs'),"export default {reactStrictMode:true, ...(process.env.AIR_GRID_R2_QA_BUILD==='1'?{distDir:'.next-r2'}:{}), experimental:{cpus:2},serverExternalPackages:['@electric-sql/pglite'],poweredByHeader:false,images:{unoptimized:true}};\n");
fs.writeFileSync(path.join(target,'eslint.config.mjs'),"import nextVitals from 'eslint-config-next/core-web-vitals';\nexport default [...nextVitals,{ignores:['.next/**','.next-r2/**','next-env.d.ts']}];\n");
npm(['install','--registry=https://registry.npmjs.org'],target);
for(const args of [['run','typecheck'],['run','lint'],['run','build'],['test'],['audit','--audit-level=high']])npm(args,target);
console.log('Candidate checks passed. Manual HTTP/browser/actual-Supabase QA and CTO review required; no promotion.');


