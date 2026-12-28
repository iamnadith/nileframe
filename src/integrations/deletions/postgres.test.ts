/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { boundMediaDeletion } from './deletions';
import { ensureProjects } from '@/integrations/schema';
import type { ProjectUser } from '@/integrations/authorization/http';
import { integrationDeletionsSql } from '../../../workers/backend-orchestrator/src/integration-deletions.mjs';

let mockPool:Pool;
jest.mock('@/platforms/postgres',()=>({
  query:(text:string,params?:unknown[])=>mockPool.query(text,params),
  withPostgresTransaction:async(callback:(client:PoolClient)=>Promise<unknown>)=>{
    const client=await mockPool.connect();
    try{await client.query('BEGIN');const result=await callback(client);await client.query('COMMIT');return result;}
    catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  },
}));
jest.mock('@/platforms/storage',()=>({storageTypeFromUrl:()=> 'drive',getStorageKeyFromUrl:(url:string)=>new URL(url).pathname.slice(1),
  getFileNamePartsFromStorageUrl:(url:string)=>({fileNameBase:new URL(url).pathname.split('/').at(-1)!.replace(/\.[^.]*$/,'')})}));
jest.mock('@/access/uploads/jobs',()=>{
  const {z}=jest.requireActual('zod');
  return {UploadError:class extends Error{constructor(readonly status:number,readonly code:string,message:string){super(message);}},newUpload:z.object({id:z.uuid()})};
});

const runPg=process.env.NILEFRAME_DELETION_TEST_DATABASE_URL?describe:describe.skip;
runPg('bound media deletion with real PostgreSQL transactions',()=>{
  const user:ProjectUser={id:randomUUID(),clientId:'nf_client_'+'c'.repeat(32),installationId:randomUUID(),dashboard:'https://hub.test',grantId:randomUUID(),name:'Flow'};
  const uploadId=randomUUID(),assetId=randomUUID(),workId=randomUUID(),mediaId='123456789012',objectKey=`desktop/${uploadId}/file.mp4`,source='https://storage.test/'+objectKey;
  const input=()=>({requestId:randomUUID(),expected:{assetId,workId,mediaId,declaredSha256:'a'.repeat(64),storage:'drive',objectKey}});
  const run=(body=input())=>boundMediaDeletion(user,uploadId,3,body);
  const query=(text:string,values?:unknown[])=>mockPool.query(text,values);
  async function blockedBy(pid:number){
    const end=Date.now()+6000;
    while(Date.now()<end){
      if((await query('SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',[pid])).rowCount)return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw new Error('The expected real PostgreSQL row lock was not observed');
  }
  beforeAll(async()=>{
    const url=new URL(process.env.NILEFRAME_DELETION_TEST_DATABASE_URL!);
    expect(url.hostname).toBe('127.0.0.1');expect(url.pathname).toMatch(/^\/nfdeletion_[a-f0-9]+$/);
    mockPool=new Pool({connectionString:url.href,max:12});
    await query(`CREATE TABLE nileframe_desktop_uploads(id uuid PRIMARY KEY,owner uuid,status text,media_id text,storage text,object_key text,object_url text);
      CREATE TABLE auth_users(id uuid PRIMARY KEY,status text,role text,email_verified boolean,registration_approval text DEFAULT 'approved');
      CREATE TABLE nileframe_connector_settings(id boolean PRIMARY KEY,sync_enabled boolean);
      INSERT INTO nileframe_connector_settings VALUES(true,true);
      CREATE TABLE media(id text PRIMARY KEY,url text,title text,poster_url text,preview_url text);
      CREATE TABLE registered_upload_file_map(media_id text PRIMARY KEY,source_url text,stored_url text);`);
    await ensureProjects();await run().catch(()=>undefined);
  });
  beforeEach(async()=>{
    await query(`TRUNCATE auth_users,nileframe_project_assets,nileframe_project_approvals,nileframe_project_consents,nileframe_desktop_uploads,media,nileframe_project_deletions,media_deletion_queue,registered_upload_file_map;
      DROP TRIGGER IF EXISTS fixture_hold_receipt ON nileframe_project_deletions;`);
    await query("INSERT INTO auth_users VALUES($1,'active','superadmin',true,'approved')",[user.id]);
    await query("INSERT INTO nileframe_desktop_uploads VALUES($1,$2,'registered',$3,'drive',$4,$5)",[uploadId,user.id,mediaId,objectKey,source]);
    await query(`INSERT INTO nileframe_project_assets(client_id,asset_id,work_id,upload_id,owner,installation_id,generation,declared_sha256,input,media_id)
      VALUES($1,$2,$3,$4,$5,$6,3,$7,'{}',$8)`,[user.clientId,assetId,workId,uploadId,user.id,user.installationId,'a'.repeat(64),mediaId]);
    await query("INSERT INTO nileframe_project_approvals(id,client_id,client_name,owner,grant_id,scopes,approved_at,expires_at,dashboard_origin,installation_id) VALUES($1,$2,'Flow',$3,$4,ARRAY['media:delete'],now(),now()+interval '1 day',$5,$6)",[randomUUID(),user.clientId,user.id,user.grantId,user.dashboard,user.installationId]);
    await query("INSERT INTO nileframe_project_consents(dashboard_origin,installation_id,client_id,owner,scopes,approved_at) VALUES($1,$2,$3,$4,ARRAY['media:delete'],now())",[user.dashboard,user.installationId,user.clientId,user.id]);
    await query("INSERT INTO media VALUES($1,$2,'Source',NULL,NULL)",[mediaId,source]);
  });
  afterAll(async()=>{await mockPool?.end();});

  it('eight genuinely concurrent retries create one journal and preserve the one native claim',async()=>{
    const body=input(),receipts=await Promise.all(Array.from({length:8},()=>run(body)));
    expect(receipts.every(receipt=>JSON.stringify(receipt)===JSON.stringify(receipts[0]))).toBe(true);
    expect((await query('SELECT * FROM nileframe_project_deletions')).rowCount).toBe(1);
    expect((await query('SELECT * FROM media_deletion_queue')).rowCount).toBe(1);
    await query("UPDATE media_deletion_queue SET status='processing',claimed_at=now(),attempts=4");
    await Promise.all(Array.from({length:4},()=>run(body)));
    expect((await query('SELECT status,attempts FROM media_deletion_queue')).rows[0]).toEqual({status:'processing',attempts:4});
  });
  it('concurrent different request IDs share one native queue without resetting it',async()=>{
    await Promise.all(Array.from({length:6},()=>run()));
    expect((await query('SELECT * FROM nileframe_project_deletions')).rowCount).toBe(6);
    expect((await query('SELECT * FROM media_deletion_queue')).rowCount).toBe(1);
  });
  it('a canonical conversion that commits first is re-read under the exact media row lock',async()=>{
    const blocker=await mockPool.connect(),converted='https://storage.test/converted.mp4';
    let pending:ReturnType<typeof run>|undefined;
    try{
      await blocker.query('BEGIN');await blocker.query('UPDATE media SET url=$1 WHERE id=$2',[converted,mediaId]);
      await blocker.query('INSERT INTO registered_upload_file_map VALUES($1,$2,$3)',[mediaId,source,converted]);
      pending=run();await blockedBy(Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid));
      await blocker.query('COMMIT');expect((await pending).state).toBe('pending');
      expect((await query('SELECT urls FROM media_deletion_queue')).rows[0].urls).toEqual(expect.arrayContaining([source,converted]));
    }finally{await blocker.query('ROLLBACK');blocker.release();await pending?.catch(()=>undefined);}
  });
  it('deletion acceptance that commits first fences a concurrent source replacement',async()=>{
    const blocker=await mockPool.connect();let accepted:ReturnType<typeof run>|undefined,replacement:Promise<unknown>|undefined;
    await query(`CREATE OR REPLACE FUNCTION fixture_hold_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(91234,1);RETURN NEW;END $$;
      CREATE TRIGGER fixture_hold_receipt BEFORE INSERT ON nileframe_project_deletions FOR EACH ROW EXECUTE FUNCTION fixture_hold_receipt();`);
    try{
      await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(91234,1)');
      accepted=run();await blockedBy(Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid));
      replacement=query("UPDATE media SET url='https://storage.test/substitute.mp4' WHERE id=$1",[mediaId]);
      const rejected=expect(replacement).rejects.toMatchObject({code:'23514'});
      await blocker.query('COMMIT');expect((await accepted).state).toBe('pending');await rejected;
      expect((await query('SELECT url FROM media')).rows[0].url).toBe(source);
    }finally{await blocker.query('ROLLBACK');blocker.release();await accepted?.catch(()=>undefined);await replacement?.catch(()=>undefined);}
  });
  it('a consent revocation committing before the guard rejects deletion without a queue',async()=>{
    const blocker=await mockPool.connect();let pending:ReturnType<typeof run>|undefined;
    try{
      await blocker.query('BEGIN');await blocker.query('UPDATE nileframe_project_consents SET revoked_at=now()');
      pending=run();const rejected=expect(pending).rejects.toMatchObject({code:'access_revoked'});
      await blockedBy(Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid));
      await blocker.query('COMMIT');await rejected;
      expect((await query('SELECT * FROM media_deletion_queue')).rowCount).toBe(0);
    }finally{await blocker.query('ROLLBACK');blocker.release();await pending?.catch(()=>undefined);}
  });
  it('never turns missing media or an inaccessible receipt into successful deletion',async()=>{
    await query('DELETE FROM media');await expect(run()).rejects.toMatchObject({code:'media_removed'});
    expect((await query('SELECT * FROM nileframe_project_deletions')).rowCount).toBe(0);
  });
  it('secures retained receipts from public database API roles',async()=>{
    await query("CREATE ROLE anon;CREATE ROLE authenticated;GRANT ALL ON nileframe_project_deletions TO anon,authenticated");
    await query(integrationDeletionsSql);
    const row=(await query("SELECT relrowsecurity,has_table_privilege('anon','nileframe_project_deletions','SELECT') AS anon_select,has_table_privilege('authenticated','nileframe_project_deletions','UPDATE') AS auth_update FROM pg_class WHERE oid='nileframe_project_deletions'::regclass")).rows[0];
    expect(row).toEqual({relrowsecurity:true,anon_select:false,auth_update:false});
  });
});
