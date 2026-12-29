import Page from '../../app/admin/(system)/settings/page';
import { getGroupCatalog } from './server';

let mockRole: string | undefined;
jest.mock('@/auth/server', () => ({ auth: async () => ({ user: { role: mockRole } }) }));
jest.mock('@/groups/server', () => ({ getGroupCatalog: jest.fn(async () => ({ revision: 1, groups: [] })) }));
jest.mock('@/groups/GroupSettings', () => () => null);
jest.mock('@/admin/config/AdminAppConfiguration', () => () => null);
jest.mock('@/components/AppGrid', () => () => null);
jest.mock('@/admin/AdminInfoContentReady', () => () => null);
jest.mock('@/admin/config/AdminAppConfigurationSidebar', () => () => null);
jest.mock('@/app/config', () => ({ APP_CONFIGURATION: {} }));
jest.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found'); } }));

const visit = () => Page({ searchParams: Promise.resolve({ section: 'library-groups' }) });
it.each([undefined, 'user', 'admin'])('protects the group shortcut for role %s', async role => {
  jest.clearAllMocks();
  mockRole = role;
  await expect(visit()).rejects.toThrow('not found');
  expect(getGroupCatalog).not.toHaveBeenCalled();
});
it('loads library groups with panel configuration permission', async () => {
  mockRole = 'superadmin';
  await visit();
  expect(getGroupCatalog).toHaveBeenCalledTimes(1);
});
