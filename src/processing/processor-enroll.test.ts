/** @jest-environment node */
import { POST } from '../../app/api/v1/processor/enroll/route';
const mockRedeem = jest.fn();
let mockEnabled = true;
jest.mock('./server-devices', () => ({ redeemProcessorSetup: (...args: unknown[]) => mockRedeem(...args) }));
jest.mock('./settings', () => ({ getProcessingSettings: async () => ({ videoProcessingEnabled: mockEnabled }) }));
const payload = { code: 'c'.repeat(43), credential: 'k'.repeat(43), instance: '11111111-1111-4111-8111-111111111111' };
const request = (body: string) => new Request('https://panel.example.test/api/v1/processor/enroll', { method: 'POST', body });
beforeEach(() => { mockEnabled = true; mockRedeem.mockReset(); mockRedeem.mockResolvedValue({ processorId: payload.instance }); });
it('binds the opaque code, installer credential and exact instance without browser cookies', async () => {
  const response = await POST(request(JSON.stringify(payload)));
  expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('no-store');
  expect(mockRedeem).toHaveBeenCalledWith(payload.code, payload.credential, payload.instance);
  expect(await response.json()).toEqual({ processorId: payload.instance });
});
it('does not enroll while video processing is disabled', async () => {
  mockEnabled = false;
  expect((await POST(request(JSON.stringify(payload)))).status).toBe(409);
  expect(mockRedeem).not.toHaveBeenCalled();
});
it.each(['{', '{}', 'null', JSON.stringify({ code: 'test', credential: 5 })])('rejects malformed setup input %s', async body => {
  expect((await POST(request(body))).status).toBe(400); expect(mockRedeem).not.toHaveBeenCalled();
});
it('limits UTF-8 bytes even without Content-Length', async () => {
  const response = await POST(request(JSON.stringify({ ...payload, padding: 'x'.repeat(1024) })));
  expect(response.status).toBe(413); expect(mockRedeem).not.toHaveBeenCalled();
});
it('rejects an expired or replayed command', async () => {
  mockRedeem.mockResolvedValue(null);
  expect((await POST(request(JSON.stringify(payload)))).status).toBe(401);
});
it('does not disclose internal errors or credentials', async () => {
  mockRedeem.mockRejectedValue(new Error('private-database-connection-and-credential'));
  const response = await POST(request(JSON.stringify(payload)));
  expect(response.status).toBe(503); expect(await response.text()).not.toContain('private-database');
});
