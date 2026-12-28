/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { boundMediaDeletion, deletionPermission, deletionRequest } from './deletions';
import { ensureProjects } from '@/integrations/schema';
import type { ProjectUser } from '@/integrations/authorization/http';
let mockDb:PGlite,mockTail:Promise<unknown>=Promise.resolve();
const mockQuery=async(text:string,params?:unknown[])=>{
  const result=!params&&text.trim().includes(';')?(await mockDb.exec(text)).at(-1)!:await mockDb.query(text,params);
  return {rows:result.rows,rowCount:result.rows.length||result.affectedRows||0};
};
jest.mock('@/platforms/postgres',()=>({query:(...args:[string,unknown[]?])=>mockQuery(...args),withPostgresTransaction:(callback:(client:unknown)=>Promise<unknown>)=>{
  const task=mockTail.catch(()=>undefined).then(async()=>{await mockDb.exec('BEGIN');try{const result=await callback({query:mockQuery});await mockDb.exec('COMMIT');return result;}catch(error){await mockDb.exec('ROLLBACK');throw error;}});mockTail=task;return task;
}}));
jest.mock('@/platforms/storage',()=>({storageTypeFromUrl:()=> 'drive',getStorageKeyFromUrl:(url:string)=>new URL(url).pathname.slice(1),
  getFileNamePartsFromStorageUrl:(url:string)=>({fileNameBase:new URL(url).pathname.split('/').at(-1)!.replace(/\.[^.]*$/,'')})}));
jest.mock('@/access/uploads/jobs',()=>{
  const {z}=jest.requireActual('zod');
  return {UploadError:class extends Error{constructor(readonly status:number,readonly code:string,message:string){super(message);}},newUpload:z.object({id:z.uuid()})};
});
const user:ProjectUser={id:randomUUID(),clientId:'nf_client_'+'a'.repeat(32),installationId:randomUUID(),dashboard:'https://dashboard.test',grantId:randomUUID(),name:'Flow'};
const uploadId=randomUUID(),assetId=randomUUID(),workId=randomUUID(),mediaId='123456789012',objectKey=`desktop/${uploadId}/file.mp4`,url='https://storage.test/'+objectKey;
const input=()=>({requestId:randomUUID(),expected:{assetId,workId,mediaId,declaredSha256:'a'.repeat(64),storage:'drive',objectKey}});
const run=(body=input(),actor=user,generation=3)=>boundMediaDeletion(actor,uploadId,generation,body);
beforeAll(async()=>{
  mockDb=new(globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await mockDb.exec(`CREATE TABLE nileframe_desktop_uploads(id uuid PRIMARY KEY,owner uuid,status text,media_id text,storage text,object_key text,object_url text);
    CREATE TABLE auth_users(id uuid PRIMARY KEY,status text,role text,email_verified boolean,registration_approval text DEFAULT 'approved');
    CREATE TABLE nileframe_connector_settings(id boolean PRIMARY KEY,sync_enabled boolean);
    INSERT INTO nileframe_connector_settings VALUES(true,true);
    CREATE TABLE media(id text PRIMARY KEY,url text,title text,poster_url text,preview_url text);`);
  await ensureProjects();
  await run().catch(()=>undefined); // Install receipt and queue schema before fixture resets.
},30000);
beforeEach(async()=>{
  await mockDb.exec('TRUNCATE nileframe_project_assets,nileframe_project_approvals,nileframe_project_consents,nileframe_desktop_uploads,media,auth_users,nileframe_project_deletions,media_deletion_queue;DROP TABLE IF EXISTS registered_upload_file_map');
  await mockQuery("INSERT INTO auth_users VALUES($1,'active','superadmin',true,'approved')",[user.id]);
  await mockQuery("INSERT INTO nileframe_desktop_uploads VALUES($1,$2,'registered',$3,'drive',$4,$5)",[uploadId,user.id,mediaId,objectKey,url]);
  await mockQuery(`INSERT INTO nileframe_project_assets(client_id,asset_id,work_id,upload_id,owner,installation_id,generation,declared_sha256,input,media_id)
    VALUES($1,$2,$3,$4,$5,$6,3,$7,'{}',$8)`,[user.clientId,assetId,workId,uploadId,user.id,user.installationId,'a'.repeat(64),mediaId]);
  await mockQuery("INSERT INTO nileframe_project_approvals(id,client_id,client_name,owner,grant_id,scopes,approved_at,expires_at,dashboard_origin,installation_id) VALUES($1,$2,'Flow',$3,$4,ARRAY['media:delete'],now(),now()+interval '1 day',$5,$6)",[randomUUID(),user.clientId,user.id,user.grantId,user.dashboard,user.installationId]);
  await mockQuery("INSERT INTO nileframe_project_consents(dashboard_origin,installation_id,client_id,owner,scopes,approved_at) VALUES($1,$2,$3,$4,ARRAY['media:delete'],now())",[user.dashboard,user.installationId,user.clientId,user.id]);
  await mockQuery('INSERT INTO media VALUES($1,$2,\'Source\',NULL,NULL)',[mediaId,url]);
});
afterAll(async()=>{await mockTail.catch(()=>undefined);await mockDb.close();});
it('queues once and returns a durable pending exact binding; retry does not reset an active claim',async()=>{
  const body=input(),first=await run(body);
  expect(first).toEqual({...body.expected,requestId:body.requestId,uploadId,installationId:user.installationId,generation:3,state:'pending',errorCode:null});
  await mockQuery("UPDATE media_deletion_queue SET status='processing',claimed_at=now(),attempts=7");
  const before=(await mockQuery('SELECT * FROM media_deletion_queue')).rows;
  expect(await run(body)).toEqual(first);
  expect((await mockQuery('SELECT * FROM media_deletion_queue')).rows).toEqual(before);
});
it('serial concurrent retries create one receipt and one queue row',async()=>{
  const body=input(),results=await Promise.all(Array.from({length:8},()=>run(body)));
  expect(results.every(value=>JSON.stringify(value)===JSON.stringify(results[0]))).toBe(true);
  expect((await mockQuery('SELECT * FROM nileframe_project_deletions')).rows).toHaveLength(1);
  expect((await mockQuery('SELECT * FROM media_deletion_queue')).rows).toHaveLength(1);
});
it('rejects changed payload on replay',async()=>{const body=input();await run(body);await expect(run({...body,expected:{...body.expected,objectKey:'other'}})).rejects.toMatchObject({code:'request_mismatch'});});
it.each(['assetId','workId','mediaId','declaredSha256','storage','objectKey'] as const)('rejects substituted %s',async field=>{
  const body=input();(body.expected as Record<string,string>)[field]='substituted';await expect(run(body)).rejects.toMatchObject({code:'deletion_binding_mismatch'});
  expect((await mockQuery('SELECT * FROM media_deletion_queue')).rows).toHaveLength(0);
});
it('rejects reused media source and rolls back enqueue',async()=>{await mockQuery("UPDATE media SET url='https://storage.test/other.mp4'");await expect(run()).rejects.toMatchObject({code:'receipt_source_mismatch'});expect((await mockQuery('SELECT * FROM nileframe_project_deletions')).rows).toHaveLength(0);});
it('accepts only exact canonical map source and destination',async()=>{
  await mockDb.exec('CREATE TABLE registered_upload_file_map(media_id text,source_url text,stored_url text)');
  const converted='https://storage.test/converted.mp4';await mockQuery('UPDATE media SET url=$1',[converted]);
  await mockQuery('INSERT INTO registered_upload_file_map VALUES($1,$2,$3)',[mediaId,url,converted]);
  expect((await run()).state).toBe('pending');
});
it('does not turn missing media into verified deletion',async()=>{await mockQuery('DELETE FROM media');await expect(run()).rejects.toMatchObject({code:'media_removed'});});
it.each(["UPDATE auth_users SET role='admin'","UPDATE auth_users SET status='disabled'","UPDATE nileframe_project_consents SET revoked_at=now()","UPDATE nileframe_project_approvals SET scopes='{}'"])
('rechecks current authorization on successful replay: %s',async sql=>{const body=input();await run(body);await mockQuery(sql);await expect(run(body)).rejects.toMatchObject({code:'access_revoked'});});
it('requires current installation and generation on read',async()=>{const body=input();await run(body);await expect(boundMediaDeletion(user,uploadId,2,undefined,body.requestId)).rejects.toMatchObject({code:'stale_worker'});await expect(boundMediaDeletion({...user,installationId:randomUUID()},uploadId,3,undefined,body.requestId)).rejects.toMatchObject({code:'asset_unknown'});});
it('reads persisted completion after media removal without re-enqueue',async()=>{const body=input();await run(body);await mockQuery("UPDATE nileframe_project_deletions SET state='completed'");await mockQuery('DELETE FROM media;DELETE FROM media_deletion_queue');expect((await boundMediaDeletion(user,uploadId,3,undefined,body.requestId)).state).toBe('completed');expect((await mockQuery('SELECT * FROM media_deletion_queue')).rows).toHaveLength(0);});
it('permission probe authenticates without creating a request',async()=>{expect(await deletionPermission(user,uploadId,3)).toMatchObject({authorized:true,scope:'media:delete'});expect((await mockQuery('SELECT * FROM nileframe_project_deletions')).rows).toHaveLength(0);});
it('fences source substitution while queued but permits metadata edits',async()=>{await run();await expect(mockQuery("UPDATE media SET url='https://storage.test/substitute.mp4'")).rejects.toMatchObject({code:'23514'});await mockQuery("UPDATE media SET title='Edited'");expect((await mockQuery('SELECT title FROM media')).rows[0]).toEqual({title:'Edited'});});
it('rejects unknown request, malformed schema and unregistered uploads',async()=>{await expect(boundMediaDeletion(user,uploadId,3,undefined,randomUUID())).rejects.toMatchObject({code:'deletion_unknown'});expect(deletionRequest.safeParse({...input(),extra:true}).success).toBe(false);await mockQuery("UPDATE nileframe_desktop_uploads SET status='pending'");await expect(run()).rejects.toMatchObject({code:'not_registered'});});
