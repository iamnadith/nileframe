import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {Pool} from 'pg';
import {ensureMediaDeletionQueueTable,processMediaDeletion} from '../src/index.ts';

const url=process.env.NILEFRAME_DELETION_TEST_DATABASE_URL;
test('native deletion verifies storage before atomically completing bound receipts',{skip:!url},async()=>{
  const parsed=new URL(url);assert.equal(parsed.hostname,'127.0.0.1');assert.match(parsed.pathname,/^\/nfdeletion_[a-f0-9]+$/);
  const pool=new Pool({connectionString:url}),q=(text,params)=>pool.query(text,params);
  const env={POSTGRES_URL:url,DISABLE_POSTGRES_SSL:'1',R2_ACCOUNT_ID:'fixture',R2_BUCKET:'fixture',R2_ACCESS_KEY_ID:'fixture',R2_SECRET_ACCESS_KEY:'fixture',R2_PUBLIC_BASE_URL:'https://media.example.test',PANEL_REVALIDATE:async()=>{}};
  const originalFetch=globalThis.fetch,objects=new Set(),requests=[];let persistDeletes=false;
  globalThis.fetch=async(input,options)=>{
    const request=input instanceof Request?input:null,u=new URL(request?.url??String(input)),method=options?.method??request?.method??'GET';
    assert.equal(u.hostname,'fixture.r2.cloudflarestorage.com','Native test must not contact any real storage');
    const key=decodeURIComponent(u.pathname.replace(/^\/fixture\//,''));requests.push({method,key});
    if(method==='GET'&&u.searchParams.get('list-type')==='2'){
      const prefix=u.searchParams.get('prefix')??'';
      const rows=[...objects].filter(value=>value.startsWith(prefix)).map(value=>`<Contents><Key>${value}</Key></Contents>`).join('');
      return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${rows}</ListBucketResult>`);
    }
    if(method==='DELETE'){if(!persistDeletes)objects.delete(key);return new Response(null,{status:204});}
    if(method==='HEAD')return new Response(null,{status:objects.has(key)?200:404,headers:objects.has(key)?{'content-length':'6'}:{}});
    throw new Error('Unexpected fixture storage operation');
  };
  try{
    await q('CREATE TABLE media(id varchar(12) PRIMARY KEY,url text UNIQUE,title text,poster_url text,preview_url text,media_type text,extension text)');
    await ensureMediaDeletionQueueTable(env);
    for(const fails of [false,true]){
      await q('TRUNCATE media,media_deletion_queue,nileframe_project_deletions');objects.clear();requests.length=0;persistDeletes=fails;
      const id=fails?'123456789013':'123456789012',source='desktop/file.mp4',poster='desktop/file-poster.webp',sibling='unrelated/file.mp4';
      for(const key of [source,poster,sibling])objects.add(key);
      await q("INSERT INTO media VALUES($1,$2,'Fixture',$3,NULL,'video','mp4')",[id,env.R2_PUBLIC_BASE_URL+'/'+source,env.R2_PUBLIC_BASE_URL+'/'+poster]);
      await q("INSERT INTO media_deletion_queue(media_id,title,urls,prefixes,status,attempts) VALUES($1,'Fixture',$2,$3,'processing',1)",[id,JSON.stringify([env.R2_PUBLIC_BASE_URL+'/'+source,env.R2_PUBLIC_BASE_URL+'/'+poster]),JSON.stringify(['file'])]);
      await q("INSERT INTO nileframe_project_deletions(client_id,upload_id,request_id,media_id,input_hash,receipt) VALUES('client',$1,$2,$3,'fixture','{}')",[randomUUID(),randomUUID(),id]);
      const row=(await q('SELECT * FROM media_deletion_queue WHERE media_id=$1',[id])).rows[0];
      const result=await processMediaDeletion(env,row);assert.equal(result,!fails);
      const receipt=(await q('SELECT state,error_code FROM nileframe_project_deletions')).rows[0];
      assert.equal(receipt.state,fails?'failed':'completed');assert.equal(receipt.error_code,fails?'native_deletion_failed':null);
      assert.equal((await q('SELECT * FROM media WHERE id=$1',[id])).rowCount,fails?1:0);
      assert.equal((await q('SELECT * FROM media_deletion_queue WHERE media_id=$1',[id])).rowCount,fails?1:0);
      assert.ok(objects.has(sibling),'A sibling basename in another directory is never deleted');
      assert.ok(requests.some(row=>row.method==='HEAD'&&row.key===source),'Explicit original object absence is verified');
      if(!fails){assert.ok(!objects.has(source));assert.ok(!objects.has(poster));}
    }
  }finally{globalThis.fetch=originalFetch;await pool.end();}
});
