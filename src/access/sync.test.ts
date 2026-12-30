/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { syncAccessMembership } from './sync';

let mockDb:PGlite;
let mockMethods:unknown;
let mockSnapshot: { members:{methods:string[]}[]; revision:string; authOptions?: unknown };
let mockOptionsVersion: number | undefined;
let mockMobileVersion: number | undefined;
let mockMemberMfaVersion: number | undefined;
let mockTagVersion: number | undefined;
let mockEnabled = true;
let mockRejectTag = false;
let mockEnrollmentReads = 0;
let mockCredential = 'key-one';
const mockRequests: { body: object; tag?: string }[] = [];
const mockTag = '"nf1-' + 'a'.repeat(64) + '"';
let mockValues: Record<string, string> = {};
jest.mock('@/configuration/runtime', () => ({ runtimeConfiguration: async () => mockValues }));
jest.mock('@/auth/passkey-http', () => ({
  passkeyConfiguration: () => ({ origin: 'https://panel.example', rpId: 'panel.example' }),
}));
let mockTail:Promise<unknown>=Promise.resolve();
const mockQuery=async(text:string,params?:unknown[])=>{
  const result=!params&&text.includes(';')?(await mockDb.exec(text)).at(-1)!:await mockDb.query(text,params);
  return {rows:result.rows.map((row:any)=>({...row,...('revision' in row?{revision:String(row.revision)}:{})})),rowCount:result.rows.length||result.affectedRows||0};
};
jest.mock('@/platforms/postgres',()=>({
  withPostgresTransaction:(callback:(client:unknown)=>Promise<unknown>)=>{
    const task=mockTail.catch(()=>undefined).then(async()=>{await mockDb.exec('BEGIN');try{const value=await callback({query:mockQuery});await mockDb.exec('COMMIT');return value;}catch(error){await mockDb.exec('ROLLBACK');throw error;}});
    mockTail=task;return task;
  },
}));
jest.mock('@/auth/users',()=>({ensureAuthTables:async()=>undefined}));
jest.mock('@/auth/passkeys',()=>({ensurePasskeyTables:async()=>undefined}));
jest.mock('@/auth/site-access',()=>({getSiteAccessSettingsForAuthorization:async()=>({loginVerificationRequired:true})}));
jest.mock('./config',()=>({getAccessBootstrapConfig:()=>null}));
jest.mock('./enrollment',()=>({getAccessConfig:async()=>({
  installationId:'panel',panel:'https://panel.example',dashboard:'https://dashboard.example',credential:mockCredential,
})}));
jest.mock('./settings',()=>({ensureConnectorSettingsTable:async()=>undefined,getConnectorSettings:async()=>({syncEnabled:true})}));
jest.mock('./request',()=>({
  readConnectorEnrollment:async()=>{
    mockEnrollmentReads++;
    return { enabled:mockEnabled,authMethods:mockMethods,authOptionsVersion:mockOptionsVersion,
      snapshotTagVersion:mockTagVersion,mobileSyncVersion:mockMobileVersion,memberMfaVersion:mockMemberMfaVersion };
  },
  accessRequest:async(_config:unknown,_endpoint:unknown,snapshot:typeof mockSnapshot,_timeout?:number,tag?:string)=>{
    mockRequests.push({ body: snapshot, tag });
    if (tag) return mockRejectTag ? new Response(null, { status: 412 })
      : Response.json({ ok: true, revision: snapshot.revision });
    mockSnapshot=snapshot;
    const allowed=['Password','Email','SMS','Google','Authenticator',...(Array.isArray(mockMethods)&&mockMethods.includes('Passkey')?['Passkey']:[])];
    const valid=snapshot.members.every(member=>member.methods.every(method=>allowed.includes(method)));
    return new Response(JSON.stringify({ok:valid,revision:snapshot.revision}),{
      status:valid?200:400,headers: { ETag: mockTag },
    });
  },
}));
beforeAll(async()=>{
  mockDb=new(globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await mockDb.exec(`CREATE TABLE auth_users(id uuid PRIMARY KEY,name text,first_name text,last_name text,username text,email text,email_verified boolean,role text,status text,google_linked boolean,google_sub text,password_hash text,mobile_verified boolean,totp_enabled boolean,two_factor_enabled boolean);
    ALTER TABLE auth_users ADD COLUMN mobile_number text, ADD COLUMN totp_secret text;
    CREATE TABLE auth_passkeys(user_id uuid,public_key text,rp_id text);`);
  const id=randomUUID();
  await mockDb.query(`INSERT INTO auth_users VALUES($1,'Test User','Test','User','test','test@example.test',true,'admin','active',false,null,'fixture',false,false,false)`,[id]);
  await mockDb.query("INSERT INTO auth_passkeys VALUES($1,'fixture-public-key','panel.example')",[id]);
},30000);
afterAll(async()=>{await mockTail.catch(()=>undefined);await mockDb.close();});
it('keeps only known capability labels and versions from dashboard enrollment', async () => {
  const { readConnectorEnrollment } = jest.requireActual<typeof import('./request')>('./request');
  const config = { installationId: 'panel', panel: 'https://panel.example', dashboard: 'https://dashboard.example', credential: 'fixture' };
  const mock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
    installationId: config.installationId, origin: config.panel, enabled: true,
    authMethods: ['Email', 'Passkey', 'unknown', 'Email', { env: 'fixture' }],
    authOptionsVersion: 1, snapshotTagVersion: 1, mobileSyncVersion: '1', memberMfaVersion: 1,
    env: { RESEND_API_KEY: 'fixture' }, DASHBOARD_GOOGLE_ID: 'fixture', otpEndpoint: 'https://dashboard.example/send',
  }));
  try {
    await expect(readConnectorEnrollment(config)).resolves.toStrictEqual({
      installationId: config.installationId, origin: config.panel, enabled: true,
      authMethods: ['Email', 'Passkey'], authOptionsVersion: 1, snapshotTagVersion: 1, mobileSyncVersion: undefined, memberMfaVersion: 1,
    });
  } finally {
    mock.mockRestore();
  }
});

it.each([undefined,[],['Password','Email'],'malformed'])('preserves sync with legacy/unknown method capabilities %j',async methods=>{
  mockMethods=methods;
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockSnapshot.members[0].methods).toEqual(['Password','Email']);
  expect(mockSnapshot).not.toHaveProperty('authOptions');
});
it('syncs only the passkey method label after the dashboard advertises support',async()=>{
  mockMethods=['Password','Email','Passkey'];
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockSnapshot.members[0].methods).toEqual(['Password','Email','Passkey']);
  expect(JSON.stringify(mockSnapshot)).not.toContain('fixture-public-key');
  expect(JSON.stringify(mockSnapshot)).not.toContain('public_key');
});

it('reports configured providers without sharing credentials or passkeys registered on a different host', async () => {
  mockMethods = ['Password','Google','Passkey'];
  mockOptionsVersion = 1;
  mockValues = {
    PANEL_GOOGLE_ENABLED: '1', AUTH_GOOGLE_ID: 'fixture-client', AUTH_GOOGLE_SECRET: 'fixture-secret',
    PANEL_EMAIL_ENABLED: '1', RESEND_API_KEY: 'fixture-resend',
    PANEL_SMS_ENABLED: '1', TEXTLK_API_TOKEN: 'fixture-sms',
    AUTH_SECRET: 'fixture-auth', DATABASE_URL: 'fixture-database', DASHBOARD_RESEND_KEY: 'fixture-other-service',
  };
  await mockDb.exec(`UPDATE auth_passkeys SET rp_id='former.example';
    UPDATE auth_users SET google_linked=true,mobile_verified=true,mobile_number='private-number',
      totp_enabled=true,totp_secret='private-seed';`);
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockSnapshot.members[0].methods).toEqual(['Password','Google','Email','SMS','Authenticator']);
  expect(mockSnapshot.authOptions).toEqual({
    version:1, signInMethods:['Password','Google','Passkey'], loginVerificationRequired:true,
    verificationMethods:['Email','SMS','Authenticator','Passkey'],
  });
  expect(JSON.stringify(mockSnapshot)).not.toMatch(/fixture|private-number|private-seed|public_key|totp_secret/);
  mockValues = { ...mockValues, AUTH_GOOGLE_SECRET: 'replace-with-secret', TEXTLK_API_TOKEN: ' ', PANEL_EMAIL_ENABLED: '0' };
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockSnapshot.authOptions).toEqual({
    version:1, signInMethods:['Password','Passkey'], loginVerificationRequired:true,
    verificationMethods:['Authenticator','Passkey'],
  });
  expect(JSON.stringify(mockSnapshot)).not.toMatch(/fixture|private-number|private-seed|public_key|totp_secret/);
});

it('keeps personal MFA separate only when both panel options and member flags are supported', async () => {
  const previous = mockOptionsVersion;
  try {
    for (const [options, member, effective] of [
      [1, undefined, true], [undefined, 1, true], [1, 2, true], [1, 1, false],
    ] as const) {
      mockOptionsVersion = options;
      mockMemberMfaVersion = member;
      await expect(syncAccessMembership()).resolves.toBe('synced');
      expect(mockSnapshot.members[0]).toHaveProperty('mfa_required', effective);
      if (options) expect(mockSnapshot.authOptions).toHaveProperty('loginVerificationRequired', true);
    }
    await mockDb.exec('UPDATE auth_users SET two_factor_enabled=true');
    await expect(syncAccessMembership()).resolves.toBe('synced');
    expect(mockSnapshot.members[0]).toHaveProperty('mfa_required', true);
  } finally {
    await mockDb.exec('UPDATE auth_users SET two_factor_enabled=false');
    mockOptionsVersion = previous;
    mockMemberMfaVersion = undefined;
  }
});

it('shares a mobile suggestion only with operator consent and a trusted dashboard for verified accounts', async () => {
  const previous = process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE;
  try {
    await mockDb.exec("UPDATE auth_users SET mobile_number='0771000182',mobile_verified=true");
    process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE = '1';
    await expect(syncAccessMembership()).resolves.toBe('synced');
    expect(mockSnapshot.members[0]).not.toHaveProperty('mobile_number');
    mockMobileVersion = 1;
    delete process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE;
    await expect(syncAccessMembership()).resolves.toBe('synced');
    expect(mockSnapshot.members[0]).not.toHaveProperty('mobile_number');
    process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE = '1';
    await expect(syncAccessMembership()).resolves.toBe('synced');
    expect(mockSnapshot.members[0]).toMatchObject({mobile_number:'0771000182',mobile_verified:true});
    expect(JSON.stringify(mockSnapshot)).not.toMatch(/private-seed|public_key|totp_secret|fixture/);
    for (const change of ["status='disabled'", "status='active',email_verified=false", 'email_verified=true,mobile_verified=false']) {
      await mockDb.exec('UPDATE auth_users SET ' + change);
      await expect(syncAccessMembership()).resolves.toBe('synced');
      expect(mockSnapshot.members[0]).toMatchObject({mobile_number:null,mobile_verified:false});
    }
  } finally {
    await mockDb.exec("UPDATE auth_users SET status='active',email_verified=true,mobile_verified=true");
    mockMobileVersion = undefined;
    if (previous === undefined) delete process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE;
    else process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE = previous;
  }
});

it('sends only a conditional heartbeat for unchanged snapshots and verifies enrollment before full retries', async () => {
  mockTagVersion = 1;
  mockMethods = ['Password','Passkey'];
  mockOptionsVersion = 1;
  mockValues = {};
  mockRequests.length = 0;
  mockEnrollmentReads = 0;
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockRequests.at(-1)?.body).toHaveProperty('members');
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockEnrollmentReads).toBe(1);
  expect(mockRequests.at(-1)).toEqual({
    body: { origin: 'https://panel.example', revision: expect.any(String) }, tag: mockTag,
  });
  await mockDb.exec("UPDATE auth_users SET username='changed'");
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockRequests.at(-1)?.body).toHaveProperty('members.0.username','changed');
  expect(mockEnrollmentReads).toBe(2);
  mockValues = { PANEL_EMAIL_ENABLED: '1', RESEND_API_KEY: 'fixture-resend' };
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockRequests.at(-1)?.body).toHaveProperty('authOptions.verificationMethods.0','Email');
  expect(mockEnrollmentReads).toBe(3);
  mockRejectTag = true;
  mockMemberMfaVersion = 1;
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockRequests.at(-2)?.tag).toBe(mockTag);
  expect(mockRequests.at(-1)?.body).toHaveProperty('members.0.mfa_required', false);
  expect(mockEnrollmentReads).toBe(4);
  mockRejectTag = false;
  mockCredential = 'rotated-key';
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockRequests.at(-1)?.body).toHaveProperty('members');
  expect(mockEnrollmentReads).toBe(5);
  mockEnabled = false;
  mockRejectTag = true;
  await expect(syncAccessMembership()).resolves.toBe('paused-by-dashboard');
  expect(mockRequests.at(-1)?.tag).toBe(mockTag);
  expect(mockEnrollmentReads).toBe(6);
});
