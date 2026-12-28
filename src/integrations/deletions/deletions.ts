import { createHash } from 'node:crypto';
import { z } from 'zod';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { UploadError } from '@/access/uploads/jobs';
import { bindingGuard, projectBinding } from '@/integrations/uploads/bindings';
import { receiptMediaState } from '@/integrations/uploads/receipt-media';
import type { ProjectUser } from '@/integrations/authorization/http';
import { enqueueMediaDeletion, ensureMediaDeletionQueueTable } from '@/media/deletion';
import type { Media } from '@/media';
import { integrationDeletionsSql } from '../../../workers/backend-orchestrator/src/integration-deletions.mjs';

export const deletionRequest = z.object({requestId:z.uuid(),expected:z.object({
  assetId:z.uuid(),workId:z.uuid(),mediaId:z.string().min(1).max(100),
  declaredSha256:z.string().regex(/^[a-f0-9]{64}$/),storage:z.string().min(1).max(40),objectKey:z.string().min(1).max(2048),
}).strict()}).strict();
type Receipt = z.infer<typeof deletionRequest>['expected'] & {
  requestId:string;uploadId:string;installationId:string;generation:number;
};
type Row={receipt:Receipt;state:'pending'|'completed'|'failed';error_code:string|null;input_hash:string};
const dto=(row:Row)=>({...row.receipt,state:row.state,errorCode:row.error_code});
let ready:Promise<unknown>|undefined;
const ensure=()=>ready??=query(integrationDeletionsSql).catch(error=>{ready=undefined;throw error;});

export async function deletionPermission(user:ProjectUser,uploadId:string,generation:number){
  await projectBinding(user,uploadId,generation);
  await withPostgresTransaction(async client=>{
    await client.query('SELECT id FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2 FOR UPDATE',[uploadId,user.id]);
    await bindingGuard(user,uploadId,generation,'media:delete')(client);
  });
  return {authorized:true,scope:'media:delete',uploadId,installationId:user.installationId,generation};
}

export async function boundMediaDeletion(user:ProjectUser,uploadId:string,generation:number,input?:z.infer<typeof deletionRequest>,requestId=input?.requestId){
  await ensure();await ensureMediaDeletionQueueTable();
  await projectBinding(user,uploadId,generation);
  return withPostgresTransaction(async client=>{
    // Shared upload -> binding/consent -> media order. Consent is rechecked even
    // for replay/read so a revoked grant cannot retrieve an old success.
    const {rows:[upload]}=await client.query<{status:string;media_id:string|null;storage:string;object_key:string|null;object_url:string|null}>(
      'SELECT status,media_id,storage,object_key,object_url FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2 FOR UPDATE',[uploadId,user.id]);
    await bindingGuard(user,uploadId,generation,'media:delete')(client);
    const {rows:[binding]}=await client.query<{asset_id:string;work_id:string;media_id:string|null;declared_sha256:string}>(
      'SELECT asset_id,work_id,media_id,declared_sha256 FROM nileframe_project_assets WHERE client_id=$1 AND upload_id=$2',[user.clientId,uploadId]);
    const {rows:[previous]}=await client.query<Row>('SELECT * FROM nileframe_project_deletions WHERE client_id=$1 AND upload_id=$2 AND request_id=$3',[user.clientId,uploadId,requestId]);
    const hash=input?createHash('sha256').update(JSON.stringify(input)).digest('hex'):null;
    if(previous){
      if(input&&previous.input_hash!==hash)throw new UploadError(409,'request_mismatch','This deletion request ID was used for a different binding.');
      return dto(previous);
    }
    if(!input)throw new UploadError(404,'deletion_unknown','This upload has no such deletion request.');
    if(!upload||upload.status!=='registered'||!upload.media_id)throw new UploadError(409,'not_registered','Only a registered upload can be deleted.');
    const actual={assetId:binding.asset_id,workId:binding.work_id,mediaId:upload.media_id,declaredSha256:binding.declared_sha256,storage:upload.storage,objectKey:upload.object_key};
    if((binding.media_id&&binding.media_id!==upload.media_id)||Object.entries(actual).some(([key,value])=>input.expected[key as keyof typeof input.expected]!==value))
      throw new UploadError(409,'deletion_binding_mismatch','The exact upload/media/object binding changed.');
    const execute=client.query.bind(client) as typeof query;
    if(await receiptMediaState(upload.media_id,upload,execute,true)!=='present')throw new UploadError(410,'media_removed','The bound media is already absent; no storage deletion was verified.');
    const {rows:[media]}=await client.query<{id:string;title:string;url:string;poster_url:string|null;preview_url:string|null}>(
      'SELECT id,title,url,poster_url,preview_url FROM media WHERE id=$1',[upload.media_id]);
    const {rows:[queued]}=await client.query<{status:string}>('SELECT status FROM media_deletion_queue WHERE media_id=$1 FOR UPDATE',[upload.media_id]);
    if(queued?.status==='failed')throw new UploadError(409,'deletion_failed','The native deletion failed; resolve it in Media Panel before submitting another request.');
    await enqueueMediaDeletion({id:media.id,title:media.title,url:media.url,posterUrl:media.poster_url,previewUrl:media.preview_url} as Media,execute,true);
    const receipt:Receipt={...input.expected,requestId:input.requestId,uploadId,installationId:user.installationId,generation};
    const {rows:[row]}=await client.query<Row>(`INSERT INTO nileframe_project_deletions(client_id,upload_id,request_id,media_id,input_hash,receipt)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[user.clientId,uploadId,input.requestId,upload.media_id,hash,JSON.stringify(receipt)]);
    return dto(row);
  });
}
