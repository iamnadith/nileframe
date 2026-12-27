/** @jest-environment node */
import { mediaReferenceCodesEnabled } from './reference-code-configuration';

let mockSettings: Record<string, string> = {};
jest.mock('@/configuration/runtime', () => ({ runtimeConfiguration: async () => mockSettings }));

it('keeps Reference hidden unless the setting is explicitly enabled', async () => {
  mockSettings = {};
  await expect(mediaReferenceCodesEnabled()).resolves.toBe(false);
  mockSettings = { PANEL_MEDIA_REFERENCE_CODES_ENABLED: '0' };
  await expect(mediaReferenceCodesEnabled()).resolves.toBe(false);
  mockSettings = { PANEL_MEDIA_REFERENCE_CODES_ENABLED: 'true' };
  await expect(mediaReferenceCodesEnabled()).resolves.toBe(false);
  mockSettings = { PANEL_MEDIA_REFERENCE_CODES_ENABLED: '1' };
  await expect(mediaReferenceCodesEnabled()).resolves.toBe(true);
});
