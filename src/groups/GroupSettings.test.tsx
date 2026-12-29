import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import GroupSettings from './GroupSettings';
import { BUILTIN_GROUPS } from '.';
import { saveGroupsAction } from './actions';
jest.mock('./actions', () => ({ saveGroupsAction: jest.fn() }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
beforeAll(() => { if (!window.PointerEvent) Object.defineProperty(window, 'PointerEvent', { value: window.MouseEvent, configurable: true }); });
beforeEach(() => jest.mocked(saveGroupsAction).mockReset().mockImplementation(async catalog => ({ catalog: { ...catalog, revision: catalog.revision + 1 } })));
it('locks built-in identity and allows independent media availability', async () => {
  render(<GroupSettings initialCatalog={{ revision: 0, groups: BUILTIN_GROUPS }} />);
  expect(screen.queryByRole('button', { name: 'Remove Tags' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tags' }));
  expect(((await screen.findByLabelText('Name')) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Videos', pressed: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));
  await waitFor(() => expect(saveGroupsAction).toHaveBeenCalledTimes(1));
  expect(jest.mocked(saveGroupsAction).mock.calls[0][0].groups.find(group => group.id === 'tags'))
    .toMatchObject({ label: 'Tags', scope: 'photo', enabled: true, removed: false });
});
it('keeps custom group identity controls available', async () => {
  render(<GroupSettings initialCatalog={{ revision: 0, groups: [...BUILTIN_GROUPS, {
    id: 'custom-test', slug: 'test', label: 'Test', source: 'custom', enabled: true, removed: false, scope: 'both',
  }] }} />);
  expect(screen.getByRole('button', { name: 'Remove Test' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Test' }));
  expect(((await screen.findByLabelText('Name')) as HTMLInputElement).disabled).toBe(false);
});

it('creates a video group and removes it without losing its identity', async () => {
  render(<GroupSettings initialCatalog={{ revision: 3, groups: BUILTIN_GROUPS }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add group' }));
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Directors' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));
  const remove = await screen.findByRole('button', { name: 'Remove Directors' });
  const group = jest.mocked(saveGroupsAction).mock.calls[0][0].groups.find(g => g.slug === 'directors');
  expect(group).toMatchObject({ source: 'custom', enabled: true, removed: false });
  await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(remove);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove group' }));
  await waitFor(() => expect(saveGroupsAction).toHaveBeenCalledTimes(2));
  const next = jest.mocked(saveGroupsAction).mock.calls[1][0];
  expect(next.revision).toBe(4);
  expect(next.groups.find(g => g.id === group?.id)).toMatchObject({ enabled: false, removed: true });
});
