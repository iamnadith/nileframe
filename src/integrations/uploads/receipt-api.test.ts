/** @jest-environment node */
import { integrationRequest } from '@/integrations/api';
import { projectUser } from '@/integrations/authorization/http';
import { assetReceipt } from './bindings';
import { UploadError } from '@/access/uploads/jobs';

jest.mock('@/integrations/authorization/http', () => ({ projectUser: jest.fn() }));
jest.mock('./bindings', () => ({ assetReceipt: jest.fn() }));
jest.mock('@/integrations/groups/groups', () => ({}));
jest.mock('@/integrations/deletions/deletions', () => ({}));
jest.mock('@/integrations/tracking/events', () => ({}));
jest.mock('@/integrations/metadata/metadata', () => ({ metadataLimits: {} }));
jest.mock('@/platforms/postgres', () => ({}));
jest.mock('@/media/cache', () => ({}));
jest.mock('@/processing/orchestrator', () => ({}));
jest.mock('@/media/reference-code', () => ({ referenceCodeActionError: () => undefined }));
jest.mock('@/access/uploads/jobs', () => ({
  UploadError: class extends Error {
    constructor(readonly status: number, readonly code: string, message: string) { super(message); }
  },
}));
const id = '741b7263-b4c7-4d48-9f6a-c6d5e4e8999a';
const actor = { id: 'owner', clientId: 'client', grantId: 'grant', installationId: 'panel',
  dashboard: 'https://dashboard.example.test', name: 'Flow' };
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(projectUser).mockResolvedValue(actor);
});
const request = () => new Request(`https://panel.example.test/api/v1/integrations/uploads/${id}`);

it('advertises the additive three-state receipt field without reading private assets', async () => {
  const result = await integrationRequest(new Request('https://panel.example.test/api/v1/integrations/capabilities'), ['capabilities']);
  expect(result.status).toBe(200);
  expect((await result.json()).assetReceipt).toEqual({ mediaState: ['present', 'deleted', null] });
  expect(projectUser).not.toHaveBeenCalled(); expect(assetReceipt).not.toHaveBeenCalled();
});

it.each(['present', 'deleted', null] as const)('returns %s through the authenticated, uncached receipt route', async mediaState => {
  const receipt = { mediaId: mediaState === null ? null : '123456789012', mediaState,
    assetId: 'asset', workId: 'work', uploadId: id, installationId: 'panel', generation: 3,
    declaredSha256: 'a'.repeat(64), objectKey: 'desktop/original.mp4', storage: 'drive' };
  jest.mocked(assetReceipt).mockResolvedValue(receipt as Awaited<ReturnType<typeof assetReceipt>>);
  const req = request(), result = await integrationRequest(req, ['uploads', id]);
  expect(projectUser).toHaveBeenCalledWith(req, 'media:upload');
  expect(assetReceipt).toHaveBeenCalledWith(actor, id);
  expect(result.status).toBe(200); expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual(receipt);
});

it.each([401, 403, 404, 409, 428])('does not inspect or expose receipts after authorization fails (%s)', async status => {
  jest.mocked(projectUser).mockRejectedValue(new UploadError(status, 'access_revoked', 'Denied'));
  const result = await integrationRequest(request(), ['uploads', id]);
  expect(result.status).toBe(status); expect(assetReceipt).not.toHaveBeenCalled();
  expect(await result.json()).not.toHaveProperty('mediaState');
});

it.each([[404, 'asset_unknown'], [409, 'receipt_mismatch'], [409, 'receipt_source_mismatch']] as const)
('preserves %s binding errors instead of reporting deletion', async (status, code) => {
  jest.mocked(assetReceipt).mockRejectedValue(new UploadError(status, code, 'Receipt unavailable'));
  const result = await integrationRequest(request(), ['uploads', id]);
  expect(result.status).toBe(status); expect(await result.json()).toEqual({ code, error: 'Receipt unavailable' });
});

it('keeps backend query errors distinct from deletion', async () => {
  jest.mocked(assetReceipt).mockRejectedValue(new Error('Fixture database unavailable'));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const result = await integrationRequest(request(), ['uploads', id]);
    expect(result.status).toBe(503); expect(await result.json()).not.toHaveProperty('mediaState');
  } finally { warn.mockRestore(); }
});
