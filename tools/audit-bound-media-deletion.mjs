import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),require=createRequire(join(root,'package.json'));
const {Pool}=require('pg'),folder=join(root,'scratch','bound-deletion-audit-'+randomUUID()),cluster=join(folder,'pg');
const bin=process.env.NILEFRAME_TEST_PG_BIN;assert.ok(bin,'Set NILEFRAME_TEST_PG_BIN to disposable PostgreSQL binaries');
await mkdir(folder,{recursive:true});
const probe=createServer().listen(0,'127.0.0.1');await once(probe,'listening');
const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const password=randomBytes(32).toString('base64url'),passwordFile=join(folder,'password');
const database='nfdeletion_'+randomUUID().replaceAll('-','');
const url=`postgres://sample:${password}@127.0.0.1:${port}/${database}?sslmode=disable`;
let started=false;
async function run(command,args,options={}){
  const child=spawn(command,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],...options});
  let output='';child.stdout?.on('data',part=>{output+=part;});child.stderr?.on('data',part=>{output+=part;});
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  return {code,output:output.replaceAll(password,'[redacted]').replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g,'[compiled fixture module]')};
}
async function pg(name,args){
  const result=await run(join(bin,name+(process.platform==='win32'?'.exe':'')),args,name==='pg_ctl'?{stdio:'ignore'}:{});
  assert.equal(result.code,0,name+' failed; inspect only this disposable cluster log');
}
try{
  await writeFile(passwordFile,password+'\n',{mode:0o600,flag:'wx'});
  try{await pg('initdb',['-D',cluster,'-U','sample','--auth=scram-sha-256','--pwfile='+passwordFile,'-E','UTF8','--locale=C','--no-sync']);}
  finally{await unlink(passwordFile);}
  await pg('pg_ctl',['-D',cluster,'-o',`-h 127.0.0.1 -p ${port} -c shared_buffers=16MB -c max_connections=24`,'-l',join(folder,'postgres.log'),'-w','start']);started=true;
  const admin=new Pool({connectionString:url.replace('/'+database+'?','/postgres?')});
  try{await admin.query('CREATE DATABASE '+database);}finally{await admin.end();}
  const scripts=['src/integrations/deletions/postgres.test.ts','src/integrations/deletions/deletions.test.ts','src/integrations/deletions/api.test.ts','src/integrations/authorization/consent.test.ts'];
  const enrollmentOnly=process.argv.includes('--enrollment-only');
  if(!enrollmentOnly){
  const tests=await run(process.execPath,[require.resolve('jest/bin/jest'),...scripts,'--runInBand'],{env:{...process.env,NILEFRAME_DELETION_TEST_DATABASE_URL:url}});
  await writeFile(join(folder,'tests.log'),tests.output);console.log(tests.output);assert.equal(tests.code,0,'Scoped deletion tests failed');
  const nativeDatabase='nfdeletion_'+randomUUID().replaceAll('-','');
  const nativeAdmin=new Pool({connectionString:url.replace('/'+database+'?','/postgres?')});
  try{await nativeAdmin.query('CREATE DATABASE '+nativeDatabase);}finally{await nativeAdmin.end();}
  const nativeUrl=url.replace('/'+database+'?','/'+nativeDatabase+'?');
  const native=await run(process.execPath,['--experimental-strip-types','--test','workers/backend-orchestrator/test/bound-deletion.integration.test.mjs'],{env:{...process.env,NILEFRAME_DELETION_TEST_DATABASE_URL:nativeUrl}});
  await writeFile(join(folder,'native.log'),native.output);console.log(native.output);assert.equal(native.code,0,'Native deletion proof failed');
  }
  const enrollmentDatabase='nfdeletion_'+randomUUID().replaceAll('-','');
  const enrollmentAdmin=new Pool({connectionString:url.replace('/'+database+'?','/postgres?')});
  try{await enrollmentAdmin.query('CREATE DATABASE '+enrollmentDatabase);}finally{await enrollmentAdmin.end();}
  const enrollment=await run(process.execPath,['--experimental-strip-types','--test','test/oauth-permissions.test.mjs','test/project-enrollment-upgrade.test.mjs'],{
    cwd:resolve(root,'../nileframe-dashboard'),env:{...process.env,NILEFRAME_ENROLLMENT_TEST_DATABASE_URL:url.replace('/'+database+'?','/'+enrollmentDatabase+'?')},
  });
  await writeFile(join(folder,'enrollment.log'),enrollment.output);console.log(enrollment.output);assert.equal(enrollment.code,0,'Dashboard shared-client permission upgrade proof failed');
  const dockerignore=await readFile(join(root,'.dockerignore'),'utf8');
  assert.ok(dockerignore.split(/\r?\n/).includes('!workers/backend-orchestrator/src/integration-deletions.mjs'),'The shared deletion module must enter the Docker build context');
  await writeFile(join(folder,'result.json'),JSON.stringify({passed:true,artifact:folder,tests:enrollmentOnly?[]:scripts,nativeVerified:!enrollmentOnly,enrollmentVerified:true,dockerSharedModuleIncluded:true},null,2));
  console.log(JSON.stringify({passed:true,artifact:folder}));
}finally{if(started)await pg('pg_ctl',['-D',cluster,'-m','fast','-w','stop']);}
