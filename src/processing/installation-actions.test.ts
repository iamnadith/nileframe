/** @jest-environment node */
import { createProcessorSetupAction, processorSetupStatusAction } from './installation-actions';
const mockAdmin = jest.fn(), mockTransport = jest.fn(), mockSupports = jest.fn(), mockOrigin = jest.fn();
const mockCreate = jest.fn(), mockStatus = jest.fn();
jest.mock('./github/security', () => ({ workerAdministrator: (...args: unknown[]) => mockAdmin(...args), managedPanelOrigin: () => mockOrigin() }));
jest.mock('./transport', () => ({ getProcessingTransport: () => mockTransport(), supportsProcessorDevices: (...args: unknown[]) => mockSupports(...args) }));
jest.mock('./server-devices', () => ({ createProcessorSetup: (...args: unknown[]) => mockCreate(...args), processorSetupStatus: (...args: unknown[]) => mockStatus(...args) }));
beforeEach(() => {
  jest.clearAllMocks(); mockAdmin.mockResolvedValue('admin-id'); mockOrigin.mockResolvedValue('https://panel.example.test');
  mockTransport.mockResolvedValue({ ready: true, settings: { videoProcessingEnabled: true } }); mockSupports.mockResolvedValue(true);
  mockCreate.mockResolvedValue({ code: 'opaque-code', instance: 'worker-id', expiresAt: 'fixture-expiry' });
});
it('requires integration administrator access before reading settings or issuing commands', async () => {
  mockAdmin.mockRejectedValue(new Error('Administrator access required.'));
  await expect(createProcessorSetupAction('Server')).rejects.toThrow('Administrator');
  expect(mockTransport).not.toHaveBeenCalled(); expect(mockCreate).not.toHaveBeenCalled();
});
it.each([
  [{ ready: true, settings: { videoProcessingEnabled: false } }, false],
  [{ ready: false, settings: { videoProcessingEnabled: true } }, false],
  [{ ready: true, settings: { videoProcessingEnabled: true } }, true],
])('does not issue commands when processing or the scoped transport is unavailable', async (transport, unsupported) => {
  mockTransport.mockResolvedValue(transport); mockSupports.mockResolvedValue(!unsupported);
  expect(await createProcessorSetupAction('Server')).toHaveProperty('error'); expect(mockCreate).not.toHaveBeenCalled();
});
it('binds a command to the authenticated owner and configured Panel URL', async () => {
  const result = await createProcessorSetupAction('Server');
  expect(mockCreate).toHaveBeenCalledWith('admin-id', 'Server');
  expect(result).toEqual({ code: 'opaque-code', instance: 'worker-id', expiresAt: 'fixture-expiry', panel: 'https://panel.example.test' });
  expect(result).not.toHaveProperty('credential');
});
it('scopes status polling to its authenticated owner', async () => {
  mockStatus.mockResolvedValue({ state: 'waiting' });
  await processorSetupStatusAction('opaque-code'); expect(mockStatus).toHaveBeenCalledWith('admin-id', 'opaque-code');
});
